import React, { useEffect, useId, useMemo, useState } from 'react';
import { listCalendarEvents } from './metabloomCalendarApiClient';
import { eventIntervalMs, isIsoDate, sanitizeUntrustedCalendarText } from './metabloomCalendarProtocol';

// Home's calendar widget: today, what's next, and this month at a glance. The
// whole card is one link to /calendar; nothing inside it is separately
// interactive. Event titles are untrusted text and render as plain text.
const MAX_UPCOMING = 3;
const UPCOMING_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const pad = value => String(value).padStart(2, '0');
const localIso = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const localDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

// The query covers the visible month and the upcoming window, in the browser's
// own zone (the person's), well inside the API's 90-day bound.
export function calendarWidgetWindow(now = new Date()) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const upcomingEnd = addDays(startOfDay(now), UPCOMING_DAYS + 1);
  return { start: monthStart, end: upcomingEnd > monthEnd ? upcomingEnd : monthEnd };
}

// Local calendar days an event touches (all-day ends are inclusive dates).
function eventDays(event) {
  if (event.allDay) {
    if (!isIsoDate(event.start) || !isIsoDate(event.end)) return [];
    const days = [];
    for (let day = localDate(event.start); localIso(day) <= event.end && days.length < 62; day = addDays(day, 1)) days.push(localIso(day));
    return days;
  }
  const interval = eventIntervalMs(event);
  if (!interval) return [];
  const days = [];
  for (let day = startOfDay(new Date(interval.startMs)); day.getTime() < interval.endMs && days.length < 62; day = addDays(day, 1)) {
    days.push(localIso(day));
  }
  return days;
}

export function summarizeCalendarEvents(events, now = new Date()) {
  const valid = (Array.isArray(events) ? events : []).flatMap(event => {
    // All-day dates are local days; timed events are absolute instants.
    const interval = event?.allDay
      ? (isIsoDate(event.start) && isIsoDate(event.end) && event.end >= event.start
        ? { startMs: localDate(event.start).getTime(), endMs: addDays(localDate(event.end), 1).getTime() } : null)
      : eventIntervalMs(event);
    if (!interval) return [];
    const title = sanitizeUntrustedCalendarText(event.title || '', 200) || '(Untitled)';
    return [{ id: event.id, title, allDay: Boolean(event.allDay), startMs: interval.startMs, endMs: interval.endMs, days: eventDays(event) }];
  });
  const busyDays = new Set(valid.flatMap(event => event.days));
  const nowMs = now.getTime();
  const horizon = addDays(startOfDay(now), UPCOMING_DAYS + 1).getTime();
  const upcoming = valid.filter(event => event.endMs > nowMs && event.startMs < horizon)
    .sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title))
    .slice(0, MAX_UPCOMING);
  return { busyDays, upcoming };
}

function dayLabel(ms, now) {
  const today = startOfDay(now).getTime();
  const day = startOfDay(new Date(ms)).getTime();
  if (day <= today) return 'Today';
  if (day === today + MS_PER_DAY) return 'Tomorrow';
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(ms));
}
const timeLabel = (event, now) => event.allDay ? 'All day'
  : event.startMs < startOfDay(now).getTime() ? 'Ongoing'
    : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(event.startMs));

function monthCells(now) {
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const gridStart = addDays(first, -first.getDay());
  const weeks = Math.ceil((first.getDay() + new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()) / 7);
  return Array.from({ length: weeks * 7 }, (_, index) => addDays(gridStart, index));
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function HomeCalendarWidget({ now: fixedNow = null, listEvents = listCalendarEvents }) {
  const id = useId();
  const [state, setState] = useState({ status: 'loading', events: [] });
  // "Today" follows the clock; re-read it whenever the page becomes visible.
  const [now, setNow] = useState(() => fixedNow || new Date());
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (fixedNow) return undefined;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      setNow(new Date());
      setRevision(value => value + 1);
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [fixedNow]);

  useEffect(() => {
    const controller = new AbortController();
    const range = calendarWidgetWindow(now);
    let timeZone;
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { timeZone = undefined; }
    listEvents({ start: range.start.toISOString(), end: range.end.toISOString(), timeZone, limit: 200, signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        if (result?.enabled === false) setState({ status: 'disabled', events: [] });
        else if (result?.connected === false) setState({ status: 'disconnected', events: [] });
        else setState({ status: 'ready', events: Array.isArray(result?.events) ? result.events : [] });
      })
      .catch(error => {
        if (controller.signal.aborted || error?.code === 'cancelled') return;
        const disconnected = ['google_not_connected', 'calendar_google_not_connected', 'google_auth_expired'].includes(error?.code);
        setState(previous => ({ status: disconnected ? 'disconnected' : 'unavailable', events: previous.events }));
      });
    return () => controller.abort();
    // `now` changes only on an explicit refresh, so the date key is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listEvents, revision, localIso(now)]);

  const summary = useMemo(() => summarizeCalendarEvents(state.events, now), [state.events, now]);
  const cells = useMemo(() => monthCells(now), [now]);
  const todayIso = localIso(now);
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(now);
  const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(now);
  const fullDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(now);

  const upcomingText = summary.upcoming.map(event => `${event.title}, ${dayLabel(event.startMs, now)} ${timeLabel(event, now)}`);
  const description = state.status === 'loading' ? `Today is ${fullDate}. Loading your schedule.`
    : state.status === 'disconnected' ? `Today is ${fullDate}. Connect Google Calendar to see your events.`
      : state.status === 'unavailable' && !summary.upcoming.length ? `Today is ${fullDate}. Your schedule could not be loaded here.`
        : summary.upcoming.length ? `Today is ${fullDate}. Up next: ${upcomingText.join('; ')}.`
          : `Today is ${fullDate}. Nothing scheduled in the next two weeks.`;

  return <a className="aetheris-card home-tool home-tool--calendar home-calendar" href="/calendar"
    aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} data-status={state.status}>
    <div className="home-tool-top">
      <span>Schedule &amp; planning</span>
      <span className="home-calendar-month" aria-hidden="true">{month}</span>
    </div>
    <h2 id={`${id}-title`} className="home-calendar-sr">Calendar</h2>
    <p id={`${id}-description`} className="home-calendar-sr">{description}</p>
    <div className="home-calendar-body" aria-hidden="true">
      <div className="home-calendar-agenda">
        <p className="home-calendar-weekday">{weekday}</p>
        <p className="home-calendar-day">{now.getDate()}</p>
        <div className="home-calendar-next">
          <p className="home-calendar-label">Up next</p>
          {state.status === 'loading' && <p className="home-calendar-note">Loading your schedule…</p>}
          {state.status === 'disconnected' && <p className="home-calendar-note">Connect Google Calendar to see events.</p>}
          {state.status !== 'loading' && state.status !== 'disconnected' && !summary.upcoming.length
            && <p className="home-calendar-note">{state.status === 'unavailable' ? 'Open your calendar to see events.' : 'Nothing scheduled.'}</p>}
          {!!summary.upcoming.length && <ul className="home-calendar-events">
            {summary.upcoming.map(event => <li key={`${event.id}-${event.startMs}`}>
              <span className="home-calendar-when">{dayLabel(event.startMs, now)} · {timeLabel(event, now)}</span>
              <span className="home-calendar-title">{event.title}</span>
            </li>)}
          </ul>}
        </div>
      </div>
      <div className="home-calendar-month-grid">
        {WEEKDAYS.map((day, index) => <span key={`h-${index}`} className="home-calendar-head">{day}</span>)}
        {cells.map(day => {
          const iso = localIso(day);
          return <span key={iso} className="home-calendar-cell"
            data-outside={day.getMonth() !== now.getMonth() ? 'true' : undefined}
            data-today={iso === todayIso ? 'true' : undefined}
            data-busy={summary.busyDays.has(iso) ? 'true' : undefined}>{day.getDate()}</span>;
        })}
      </div>
    </div>
    <span className="home-tool-action" aria-hidden="true">Open calendar<span>→</span></span>
  </a>;
}

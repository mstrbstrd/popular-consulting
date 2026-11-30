import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import HomeCalendarWidget, { calendarWidgetWindow, summarizeCalendarEvents } from './HomeCalendarWidget';

expect.extend(toHaveNoViolations);

// Local wall-clock instants in the test runner's zone.
const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const event = (id, title, start, end, extra = {}) => ({ id, title, start: start.toISOString(), end: end.toISOString(),
  allDay: false, timeZone: 'UTC', ...extra });
const NOW = at(2026, 11, 30, 10, 9);
const flights = [
  event('evt_return', 'Flight YVR → YLW', at(2026, 12, 4, 17, 40), at(2026, 12, 4, 18, 38)),
  event('evt_outbound', 'Flight YLW → YVR', at(2026, 12, 2, 12, 40), at(2026, 12, 2, 13, 44)),
  event('evt_past', 'Already over', at(2026, 11, 29, 9), at(2026, 11, 29, 10)),
  { id: 'evt_allday', title: 'Planning day', start: '2026-11-30', end: '2026-11-30', allDay: true, timeZone: 'UTC' },
];
const mount = async (listEvents, now = NOW) => {
  let view;
  await act(async () => { view = render(<HomeCalendarWidget now={now} listEvents={listEvents} />); });
  return view;
};

test('the query covers this month and the next two weeks, inside the 90-day API bound', () => {
  const { start, end } = calendarWidgetWindow(NOW);
  expect(start).toEqual(at(2026, 11, 1));
  expect(end).toEqual(at(2026, 12, 15));
  expect(end - start).toBeLessThanOrEqual(90 * 24 * 3600 * 1000);
});

test('upcoming events are sorted, past ones dropped, and busy days marked', () => {
  const { upcoming, busyDays } = summarizeCalendarEvents(flights, NOW);
  expect(upcoming.map(item => item.title)).toEqual(['Planning day', 'Flight YLW → YVR', 'Flight YVR → YLW']);
  expect([...busyDays].sort()).toEqual(['2026-11-29', '2026-11-30', '2026-12-02', '2026-12-04']);
  expect(summarizeCalendarEvents([{ id: 'x', title: 'Broken', start: 'nope', end: 'nope' }], NOW).upcoming).toEqual([]);
});

test('the whole card is one accessible link to the calendar with today and what is next', async () => {
  const listEvents = jest.fn().mockResolvedValue({ enabled: true, events: flights, version: 3 });
  const { container } = await mount(listEvents);
  const link = screen.getByRole('link', { name: 'Calendar' });
  expect(link).toHaveAttribute('href', '/calendar');
  expect(container.querySelectorAll('a, button, input')).toHaveLength(1);
  expect(link).toHaveAccessibleDescription(/Today is Monday, November 30\. Up next: Planning day, Today All day; Flight YLW → YVR, Wed, Dec 2 /);
  expect(container.querySelector('.home-calendar-day')).toHaveTextContent('30');
  expect(container.querySelector('[data-today="true"]')).toHaveTextContent('30');
  expect(container.querySelectorAll('.home-calendar-events li')).toHaveLength(3);
  const query = listEvents.mock.calls[0][0];
  expect(query.start).toBe(at(2026, 11, 1).toISOString());
  expect(query.signal).toBeInstanceOf(AbortSignal);
  expect(await axe(container)).toHaveNoViolations();
});

test('event titles render as text, never markup', async () => {
  const { container } = await mount(jest.fn().mockResolvedValue({ events: [
    event('evt_x', '<img src=x onerror=alert(1)>', at(2026, 12, 1, 9), at(2026, 12, 1, 10))] }));
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
});

test.each([
  [{ enabled: true, connected: false, events: [] }, /Connect Google Calendar/],
  [{ enabled: true, events: [] }, /Nothing scheduled/],
])('states are explained: %j', async (result, text) => {
  await mount(jest.fn().mockResolvedValue(result));
  expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAccessibleDescription(text);
});

test('a failed load still shows today and links to the calendar', async () => {
  await mount(jest.fn().mockRejectedValue(Object.assign(new Error('down'), { code: 'calendar_unavailable' })));
  const link = screen.getByRole('link', { name: 'Calendar' });
  expect(link).toHaveAccessibleDescription(/could not be loaded/);
  expect(link).toHaveAttribute('href', '/calendar');
});

test('unmounting cancels the request', async () => {
  let signal;
  const view = await mount(jest.fn(options => { signal = options.signal; return new Promise(() => {}); }));
  view.unmount();
  expect(signal.aborted).toBe(true);
});

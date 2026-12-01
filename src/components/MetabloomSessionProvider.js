import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import { metabloomCalendarBridge } from './metabloomCalendarBridge';

const MetabloomAssistantHost = React.lazy(() => import('./MetabloomAssistantHost'));
export const MetabloomSessionContext = React.createContext(null);
const isOrbRoute = pathname => /^\/orb(?:\/index\.html)?\/?$/.test(pathname || '');
const isInvoiceRoute = pathname => /^\/invoice-generator(?:\/index\.html)?\/?$/.test(pathname || '');
const isCalendarRoute = pathname => /^\/calendar(?:\/index\.html)?\/?$/.test(pathname || '');

// The companion loads its own chunks beside the route, outside the shell's
// route boundary. If one fails to load (a deploy in flight, a dropped
// connection), only the companion is missing: the page keeps working, and the
// full /orb screen, which is the companion, offers a reload instead.
class AssistantLoadBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailed?.(); }
  render() {
    if (!this.state.failed) return this.props.children;
    if (!this.props.full) return null;
    return <main className="app-route-error" tabIndex={-1}><h1>This screen could not open.</h1>
      <p>Your connection or an application update may have interrupted loading.</p>
      <button type="button" onClick={() => window.location.reload()}>Reload this screen</button>
      <a href="/" data-document-navigation="true">Return to Popular Consulting</a></main>;
  }
}

// Route changes change presentation, not the identity of the actual chat tree.
// Signed in, the assistant is available on every page: it mounts once the
// first non-Welcome screen shows and is only hidden (never unmounted) while a
// Welcome screen is up. Authentication remains the boundary: losing it removes
// the tree and aborts its live work.
export default function MetabloomSessionProvider({ navigation, onReady, children, welcome = false }) {
  const auth = useAuth();
  const enabled = process.env.REACT_APP_METABLOOM_COMPANION_ENABLED !== '0';
  const calendarEnabled = process.env.REACT_APP_METABLOOM_CALENDAR_ENABLED !== '0';
  const pathname = navigation?.pathname;
  const navigate = navigation?.navigate;
  const full = isOrbRoute(pathname);
  const invoice = isInvoiceRoute(pathname);
  const calendar = calendarEnabled && isCalendarRoute(pathname);
  const dockedWorkspace = invoice || calendar;
  const identity = `${auth.user?.id}:${auth.logoutRevision}`;
  const [startedFor, setStartedFor] = React.useState(full ? identity : null);
  const [open, setOpen] = React.useState(false);
  const [hidden, setHidden] = React.useState(false);
  const [session, setSession] = React.useState({ busy: false, bubbleText: '', statusText: '', providerLabel: '' });
  const controls = React.useRef(null);
  const signedIn = auth.status === 'authenticated' && ['admin', 'customer'].includes(auth.user?.role);
  const autoStart = enabled && signedIn && !welcome;
  React.useEffect(() => { if ((full || autoStart) && signedIn) setStartedFor(identity); }, [full, autoStart, identity, signedIn]);
  const started = startedFor === identity || autoStart;
  // The Welcome screen keeps the page to itself; the live chat waits, unchanged.
  const away = welcome && !full;
  React.useEffect(() => {
    metabloomCalendarBridge.configure({ auth, pathname, navigate });
  }, [auth, pathname, navigate]);
  const report = React.useCallback(value => {
    controls.current = value;
    const next = { identity, busy: value.busy, bubbleText: value.bubbleText, statusText: value.statusText, providerLabel: value.providerLabel };
    setSession(previous => Object.keys(next).every(key => previous[key] === next[key]) ? previous : next);
  }, [identity]);
  const toggle = React.useCallback(() => { setHidden(false); setOpen(value => !value); }, []);
  const collapse = React.useCallback(() => setOpen(false), []);
  const hide = React.useCallback(() => { setHidden(true); setOpen(false); }, []);
  const show = React.useCallback(() => { setHidden(false); setOpen(true); }, []);
  const stop = React.useCallback(() => controls.current?.stop?.(), []);
  const expand = React.useCallback(() => navigation?.navigate('/orb'), [navigation]);
  const value = React.useMemo(() => enabled ? { persistent: true, full, open, hidden, away,
    ...(session.identity === identity ? session : { busy: false, bubbleText: '', statusText: '', providerLabel: '' }),
    report, toggle, collapse, hide, show, stop, expand } : null,
  [enabled, identity, full, open, hidden, away, session, report, toggle, collapse, hide, show, stop, expand]);
  React.useEffect(() => {
    if (!enabled || !dockedWorkspace) return undefined;
    document.body.dataset.metabloomCompanion = invoice ? 'invoice' : 'calendar';
    const previous = document.documentElement.style.scrollPaddingBottom;
    document.documentElement.style.scrollPaddingBottom = '140px';
    return () => {
      delete document.body.dataset.metabloomCompanion;
      document.documentElement.style.scrollPaddingBottom = previous;
    };
  }, [enabled, dockedWorkspace, invoice]);
  return <MetabloomSessionContext.Provider value={value}>
    {children}
    {enabled && (started || full) && signedIn &&
      <AssistantLoadBoundary key={`${auth.user?.id}:${auth.logoutRevision}`} full={full} onFailed={full ? onReady : undefined}>
        <React.Suspense fallback={null}>
          <MetabloomAssistantHost onReady={full ? onReady : undefined} />
        </React.Suspense>
      </AssistantLoadBoundary>}
  </MetabloomSessionContext.Provider>;
}

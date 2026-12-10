import React from 'react';
import { act, fireEvent, render, screen, cleanup } from '@testing-library/react';
import ApplicationShell from './ApplicationShell';
import { ThemeProvider } from '../contexts/ThemeContext';
import { navigateInApp } from '../contexts/AppNavigationContext';

let mockAuth = { status: 'authenticated', user: { id: 'a'.repeat(64) }, logoutRevision: 0 };
const mockLifecycle = [];
const mockSceneLifecycle = [];
let mockRestoreEnabled = false;
let mockDelayReady = false;
let mockRouteReady;
let mockNavigation;
const mockRestoreScroll = jest.fn();
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('./ImmersiveBackground', () => function MockScene({ pathname, transitionPhase }) {
  const ReactModule = require('react');
  ReactModule.useEffect(() => { mockSceneLifecycle.push('mount'); return () => mockSceneLifecycle.push('dispose'); }, []);
  return <div data-testid="shared-scene" data-scene-path={pathname} data-transition-phase={transitionPhase}><canvas /></div>;
});
jest.mock('./BlackHoleBackground', () => () => null);
jest.mock('./MetabloomSessionProvider', () => ({ children }) => children);
jest.mock('../utils/privateInvoiceLoader', () => ({ syncPrivateInvoiceSession: jest.fn() }));
jest.mock('../SiteRouter', () => ({ __esModule: true, preloadSiteRoute: async () => {}, default: function MockRouter({ pathname, onReady }) {
  const ReactModule = require('react');
  const { useThemeMode: useTheme } = require('../contexts/ThemeContext');
  const { useAppNavigation: useNavigation } = require('../contexts/AppNavigationContext');
  const navigation = useNavigation();
  mockNavigation = navigation;
  const [draft, setDraft] = ReactModule.useState(() => navigation.getToolState('mockDraft') || '');
  const retained = ReactModule.useRef(draft); retained.current = draft;
  ReactModule.useEffect(() => () => navigation.saveToolState('mockDraft', retained.current), [navigation.saveToolState]);
  const theme = useTheme();
  ReactModule.useEffect(() => {
    mockLifecycle.push(`mount:${pathname}`);
    return () => mockLifecycle.push(`dispose:${pathname}`);
  }, [pathname]);
  ReactModule.useEffect(() => {
    if (mockRestoreEnabled && pathname === '/work') return navigation.setRouteScrollRestoration(mockRestoreScroll);
    return undefined;
  }, [navigation.setRouteScrollRestoration, pathname]);
  mockRouteReady = onReady;
  ReactModule.useEffect(() => { if (!mockDelayReady) onReady(); }, [onReady]);
  return <main><h1>{pathname}</h1><a href="/orb">Orb</a><a href="/popcan">Popcan</a><a href="/work">Work</a><a href="/home">Home</a>
    <a href="/#section-2">Services</a><a href="/dither-canvas">Canvas</a><button onClick={theme.toggleTheme}>Theme</button>
    {pathname.startsWith('/orb') && <button type="button" onClick={() => navigation.setOrbBackgroundEnabled(!navigation.orbBackgroundEnabled)}>Background</button>}
    {pathname.startsWith('/popcan') && <button type="button" aria-label="Popcan background" onClick={() => navigation.setPopcanBackgroundEnabled(!navigation.popcanBackgroundEnabled)}>Background</button>}
    <input aria-label="Draft" value={draft} onChange={event => { setDraft(event.target.value); navigation.saveToolState('mockDraft', event.target.value); }} /></main>;
} }));
const advance = ms => act(() => { jest.advanceTimersByTime(ms); });
const complete = () => { advance(720); advance(32); advance(360); };
beforeEach(() => {
  jest.useFakeTimers(); mockLifecycle.length = 0; mockSceneLifecycle.length = 0;
  mockRestoreEnabled = false; mockRestoreScroll.mockClear();
  mockDelayReady = false; mockRouteReady = undefined;
  mockNavigation = undefined;
  mockAuth = { status: 'authenticated', user: { id: 'a'.repeat(64) }, logoutRevision: 0 };
  window.history.replaceState({}, '', '/home'); localStorage.clear();
  window.scrollTo = jest.fn();
});
afterEach(() => { cleanup(); jest.useRealTimers(); });

test('lets scroll-driven scenes restore their position and releases the callback on exit', () => {
  mockRestoreEnabled = true;
  render(<ApplicationShell />); advance(360);
  fireEvent.click(screen.getByText('Work')); complete();
  expect(mockRestoreScroll).toHaveBeenCalledTimes(1);
  expect(window.scrollTo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Home')); complete();
  expect(mockRestoreScroll).toHaveBeenCalledTimes(1);
  expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
});

test('changes screens in one document, disposes the old scene first, and moves focus', () => {
  render(<ThemeProvider enableBackground={false}><ApplicationShell /></ThemeProvider>); advance(360);
  fireEvent.click(screen.getByText('Orb'));
  expect(document.querySelector('.app-outlet')).toHaveAttribute('inert');
  expect(screen.getByRole('heading', { name: '/home' })).toBeInTheDocument();
  complete();
  expect(window.location.pathname).toBe('/orb');
  expect(mockLifecycle).toEqual(['mount:/home', 'dispose:/home', 'mount:/orb']);
  expect(document.activeElement).toBe(screen.getByRole('main'));
  expect(document.querySelector('.app-outlet')).not.toHaveAttribute('inert');
  expect(document.querySelector('link[href*="work-typography"]')).toBeNull();
});
test('preserves the shared theme through a route change and loads scoped route styles', () => {
  render(<ThemeProvider enableBackground={false}><ApplicationShell /></ThemeProvider>); advance(360);
  fireEvent.click(screen.getByText('Theme'));
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  fireEvent.click(screen.getByText('Work')); complete();
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(document.querySelector('link[href*="work-typography"]')).not.toBeNull();
  fireEvent.click(screen.getByText('Orb')); complete();
  expect(document.querySelector('link[href*="work-typography"]')).toBeNull();
});
test('handles replace navigation and popstate without adding a history entry', () => {
  render(<ApplicationShell />); advance(360);
  const length = window.history.length;
  act(() => navigateInApp('/orb', { replace: true })); complete();
  expect(window.history.length).toBe(length);
  act(() => { window.history.replaceState({}, '', '/home'); window.dispatchEvent(new PopStateEvent('popstate')); }); complete();
  expect(screen.getByRole('heading', { name: '/home' })).toBeInTheDocument();
  expect(window.history.length).toBe(length);
});
test('cancels stale navigation when back returns before the outgoing screen has changed', () => {
  render(<ApplicationShell />); advance(360);
  fireEvent.click(screen.getByText('Orb'));
  act(() => window.dispatchEvent(new PopStateEvent('popstate')));
  advance(1000);
  expect(window.location.pathname).toBe('/home');
  expect(screen.getByRole('heading', { name: '/home' })).toBeInTheDocument();
  expect(document.querySelector('.app-outlet')).not.toHaveAttribute('inert');
});
test('keeps browser commands and native same-page hash links intact', () => {
  render(<ApplicationShell />); advance(360);
  fireEvent.click(screen.getByText('Orb'), { ctrlKey: true });
  advance(1000); expect(mockLifecycle).toEqual(['mount:/home']);
});

test.each(['explicit logout', 'account switch'])('retains tool state across screens and rejects stale saves after %s', change => {
  const { rerender } = render(<ApplicationShell />); advance(360);
  const visualSnapshot = { version: 1, records: [{ id: 'a'.repeat(48), title: 'Account-owned result' }], lastInteractedId: null };
  act(() => mockNavigation.saveToolState('orbVisuals', visualSnapshot));
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Unfinished thought' } });
  fireEvent.click(screen.getByText('Orb')); complete();
  expect(screen.getByLabelText('Draft')).toHaveValue('Unfinished thought');
  expect(mockNavigation.getToolState('orbVisuals')).toBe(visualSnapshot);
  const saveFromPreviousAccount = mockNavigation.saveToolState;
  mockAuth = change === 'explicit logout'
    ? { status: 'anonymous', user: null, logoutRevision: 1 }
    : { status: 'authenticated', user: { id: 'b'.repeat(64) }, logoutRevision: 0 };
  rerender(<ApplicationShell />);
  expect(mockNavigation.getToolState('orbVisuals')).toBeUndefined();
  act(() => {
    saveFromPreviousAccount('orbVisuals', visualSnapshot);
    saveFromPreviousAccount('mockDraft', 'A late cleanup from the previous account');
  });
  fireEvent.click(screen.getByText('Home')); complete();
  expect(screen.getByLabelText('Draft')).toHaveValue('');
  expect(mockNavigation.getToolState('orbVisuals')).toBeUndefined();
});


test('retains one scene between index, Home, Orb and Popcan, then disposes it for another tool', () => {
  window.history.replaceState({}, '', '/');
  const { unmount } = render(<ApplicationShell />); advance(360);
  const scene = screen.getByTestId('shared-scene');
  const canvas = scene.querySelector('canvas');
  fireEvent.click(screen.getByText('Home'));
  expect(document.querySelector('.app-route-curtain')).toHaveAttribute('data-continuous-scene', 'true');
  expect(canvas.isConnected).toBe(true);
  complete();
  expect(screen.getByTestId('shared-scene')).toBe(scene);
  expect(scene.querySelector('canvas')).toBe(canvas);
  fireEvent.click(screen.getByText('Services')); complete();
  expect(screen.getByTestId('shared-scene')).toBe(scene);
  expect(mockSceneLifecycle).toEqual(['mount']);
  fireEvent.click(screen.getByText('Orb')); complete();
  expect(screen.getByTestId('shared-scene')).toBe(scene);
  expect(scene.querySelector('canvas')).toBe(canvas);
  expect(mockSceneLifecycle).toEqual(['mount']);
  fireEvent.click(screen.getByText('Popcan')); complete();
  expect(screen.getByTestId('shared-scene')).toBe(scene);
  expect(scene.querySelector('canvas')).toBe(canvas);
  expect(mockSceneLifecycle).toEqual(['mount']);
  fireEvent.click(screen.getByText('Work')); complete();
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  expect(mockSceneLifecycle).toEqual(['mount', 'dispose']);
  unmount();
});

test('releases the outgoing renderer before the incoming tool starts, including delayed loads', () => {
  render(<ThemeProvider enableBackground={false}><ApplicationShell /></ThemeProvider>); advance(360);
  fireEvent.click(screen.getByText('Theme'));
  const scene = screen.getByTestId('shared-scene');
  const canvas = scene.querySelector('canvas');
  mockDelayReady = true;
  fireEvent.click(screen.getByText('Work'));
  expect(scene).toHaveAttribute('data-transition-phase', 'covering');
  expect(canvas.isConnected).toBe(true);
  advance(720);
  expect(document.querySelector('.app-outlet')).toHaveAttribute('data-phase', 'loading');
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  expect(canvas.isConnected).toBe(false);
  expect(document.querySelector('.app-route-backdrop')).toHaveAttribute('data-route', '/work');
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  advance(12000);
  expect(screen.getByRole('alert')).toHaveTextContent('taking longer');
  expect(document.querySelector('.app-outlet')).toHaveAttribute('inert');
  act(() => mockRouteReady()); advance(32);
  expect(document.querySelector('.app-outlet')).toHaveAttribute('data-phase', 'revealing');
  advance(360);
  expect(mockSceneLifecycle).toEqual(['mount', 'dispose']);
  expect(document.querySelector('.app-outlet')).not.toHaveAttribute('inert');
  expect(document.activeElement).toBe(screen.getByRole('main'));
});

test.each(['/work', '/dither-canvas'])('never mounts the index scene on direct %s or tool-to-tool loading', path => {
  window.history.replaceState({}, '', path);
  mockDelayReady = true;
  render(<ApplicationShell />);
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  expect(document.querySelector('.app-route-backdrop')).not.toBeNull();
  expect(document.querySelector('.app-outlet')).toHaveAttribute('data-phase', 'loading');
  act(() => mockRouteReady()); advance(360);
  fireEvent.click(screen.getByText(path === '/work' ? 'Canvas' : 'Work')); advance(720);
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  expect(document.querySelector('.app-outlet')).toHaveAttribute('data-phase', 'loading');
  act(() => mockRouteReady()); advance(32); advance(360);
  expect(mockSceneLifecycle).toEqual([]);
});

test.each(['/orb', '/orb/index.html', '/popcan', '/popcan/index.html', '/homepagepreview', '/homepagepreview/', '/homepagepreview/index.html'])('reuses the shared scene on direct %s loads', path => {
  window.history.replaceState({}, '', path);
  render(<ApplicationShell />); advance(360);
  expect(screen.getByTestId('shared-scene')).toHaveAttribute('data-scene-path', path);
});

test('the Orb background switch releases and restores its renderer without remounting the conversation', () => {
  window.history.replaceState({}, '', '/orb');
  render(<ApplicationShell />); advance(360);
  const orb = screen.getByRole('heading', { name: '/orb' });
  expect(screen.getByTestId('shared-scene')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Background' }));
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  expect(localStorage.getItem('popcon-orb-background')).toBe('off');
  expect(orb).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Background' }));
  expect(screen.getByTestId('shared-scene')).toBeInTheDocument();
  expect(localStorage.getItem('popcon-orb-background')).toBe('on');
  expect(orb).toBeInTheDocument();
});

test('remembered Orb background off never suppresses the index or workspace scenes', () => {
  localStorage.setItem('popcon-orb-background', 'off');
  window.history.replaceState({}, '', '/orb');
  render(<ApplicationShell />); advance(360);
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  fireEvent.click(screen.getByText('Home')); complete();
  expect(screen.getByTestId('shared-scene')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Orb')); complete();
  expect(screen.queryByTestId('shared-scene')).toBeNull();
});

test('Popcan background toggle releases and restores only the decorative renderer', () => {
  window.history.replaceState({}, '', '/popcan');
  render(<ApplicationShell />); advance(360);
  const editor = screen.getByRole('heading', { name: '/popcan' });
  const scene = screen.getByTestId('shared-scene');
  fireEvent.click(screen.getByRole('button', { name: 'Popcan background' }));
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  expect(localStorage.getItem('popcon-popcan-background')).toBe('off');
  expect(editor).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Popcan background' }));
  expect(screen.getByTestId('shared-scene')).not.toBe(scene);
  expect(localStorage.getItem('popcon-popcan-background')).toBe('on');
  expect(editor).toBeInTheDocument();
});

test('Popcan, Orb, and Home background preferences remain independent', () => {
  localStorage.setItem('popcon-popcan-background', 'off');
  window.history.replaceState({}, '', '/popcan');
  render(<ApplicationShell />); advance(360);
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  fireEvent.click(screen.getByText('Home')); complete();
  expect(screen.getByTestId('shared-scene')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Orb')); complete();
  expect(screen.getByTestId('shared-scene')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Popcan')); complete();
  expect(screen.queryByTestId('shared-scene')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Popcan background' }));
  expect(localStorage.getItem('popcon-popcan-background')).toBe('on');
  expect(localStorage.getItem('popcon-orb-background')).toBe('on');
  fireEvent.click(screen.getByText('Orb')); complete();
  expect(screen.getByTestId('shared-scene')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Background' }));
  expect(localStorage.getItem('popcon-orb-background')).toBe('off');
  fireEvent.click(screen.getByText('Popcan')); complete();
  expect(screen.getByTestId('shared-scene')).toBeInTheDocument();
});

test('holds the native exit while the next immersive route loads, without remounting', () => {
  window.history.replaceState({}, '', '/');
  render(<ApplicationShell />); advance(360);
  const scene = screen.getByTestId('shared-scene');
  mockDelayReady = true;
  fireEvent.click(screen.getByText('Home')); advance(720);
  expect(screen.getByTestId('shared-scene')).toBe(scene);
  expect(scene).toHaveAttribute('data-transition-phase', 'covered');
  advance(1000);
  expect(scene).toHaveAttribute('data-transition-phase', 'covered');
  act(() => { mockRouteReady(); mockRouteReady(); }); advance(32);
  expect(scene).toHaveAttribute('data-transition-phase', 'revealing');
  advance(360);
  expect(mockSceneLifecycle).toEqual(['mount']);
  expect(scene).toHaveAttribute('data-transition-phase', 'idle');
});


test.each(['/popcan', '/dither-canvas', '/calendar', '/orb'])('customer switching clears %s before the next account can use its state', path => {
  window.history.replaceState({}, '', path);
  mockAuth = { status: 'authenticated', user: { id: 'a'.repeat(64), role: 'customer' }, logoutRevision: 0 };
  const { rerender } = render(<ApplicationShell />); advance(360);
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Private customer A work' } });
  const oldSave = mockNavigation.saveToolState;
  mockAuth = { ...mockAuth, user: { id: 'b'.repeat(64), role: 'customer' } };
  rerender(<ApplicationShell />);
  expect(screen.getByLabelText('Draft')).toHaveValue('');
  act(() => oldSave('mockDraft', 'Late customer A work'));
  expect(mockNavigation.getToolState('mockDraft')).toBeUndefined();
});

test('anonymous creative work is not inherited by a newly signed-in customer', () => {
  window.history.replaceState({}, '', '/popcan');
  mockAuth = { status: 'anonymous', user: null, logoutRevision: 0 };
  const { rerender } = render(<ApplicationShell />); advance(360);
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Shared browser work' } });
  mockAuth = { status: 'authenticated', user: { id: 'b'.repeat(64), role: 'customer' }, logoutRevision: 0 };
  rerender(<ApplicationShell />);
  expect(screen.getByLabelText('Draft')).toHaveValue('');
});


test.each(['anonymous', 'unavailable', 'loading'])('a %s session cannot inherit or repopulate customer snapshots', status => {
  window.history.replaceState({}, '', '/popcan');
  mockAuth = { status: 'authenticated', user: { id: 'a'.repeat(64), role: 'customer' }, logoutRevision: 0 };
  const { rerender } = render(<ApplicationShell />); advance(360);
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Private customer work' } });
  const oldSave = mockNavigation.saveToolState;
  mockAuth = { status, user: null, logoutRevision: 0 };
  rerender(<ApplicationShell />);
  expect(screen.getByLabelText('Draft')).toHaveValue('');
  act(() => oldSave('mockDraft', 'Late private save'));
  expect(mockNavigation.getToolState('mockDraft')).toBeUndefined();
});

test('invoice memory is retained through expiry but discarded for the next customer', () => {
  window.history.replaceState({}, '', '/invoice-generator');
  mockAuth = { status: 'authenticated', user: { id: 'a'.repeat(64), role: 'customer' }, logoutRevision: 0 };
  const { rerender } = render(<ApplicationShell />); advance(360);
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Unfinished private invoice' } });
  mockAuth = { status: 'anonymous', user: null, logoutRevision: 0 };
  rerender(<ApplicationShell />);
  // The real invoice guard locks this editor; the shell keeps its memory only.
  expect(screen.getByLabelText('Draft')).toHaveValue('Unfinished private invoice');
  mockAuth = { status: 'authenticated', user: { id: 'b'.repeat(64), role: 'customer' }, logoutRevision: 0 };
  rerender(<ApplicationShell />);
  expect(screen.getByLabelText('Draft')).toHaveValue('');
});

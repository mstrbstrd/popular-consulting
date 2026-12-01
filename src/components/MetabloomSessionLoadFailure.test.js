import React from 'react';
import { act, render, screen, cleanup } from '@testing-library/react';
import MetabloomSessionProvider from './MetabloomSessionProvider';

// A companion chunk that fails to load (here: its module throws on import, as
// a 404 during a deploy does) must never blank the page it sits beside.
let mockAuth;
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('./metabloomCalendarBridge', () => ({ metabloomCalendarBridge: { configure: () => {} } }));
jest.mock('./MetabloomAssistantHost', () => { throw new Error('Loading chunk 123 failed.'); });

beforeEach(() => {
  mockAuth = { status: 'authenticated', user: { id: 'a'.repeat(64), role: 'admin' }, logoutRevision: 0 };
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); console.error.mockRestore(); });

const view = (pathname, onReady) => {
  const navigation = { pathname, navigate: jest.fn() };
  return <MetabloomSessionProvider navigation={navigation} onReady={onReady}>
    <main><h1>Your workspace</h1></main>
  </MetabloomSessionProvider>;
};

test('a page keeps rendering when the companion chunk fails to load', async () => {
  render(view('/home'));
  expect(await screen.findByRole('heading', { name: 'Your workspace' })).toBeInTheDocument();
  // Let the lazy companion import reject and React settle the error.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(screen.getByRole('heading', { name: 'Your workspace' })).toBeInTheDocument();
  expect(screen.queryByText('This screen could not open.')).toBeNull();
});

test('the full Orb screen offers a reload and still reports ready', async () => {
  const onReady = jest.fn();
  render(view('/orb', onReady));
  expect(await screen.findByText('This screen could not open.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reload this screen' })).toBeInTheDocument();
  expect(onReady).toHaveBeenCalled();
});

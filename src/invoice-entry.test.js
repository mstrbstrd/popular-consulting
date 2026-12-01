import React from 'react';
import { act } from '@testing-library/react';
import { TextEncoder } from 'util';
import { syncSession, stageChatInvoice, getWorkspaceStatus, mountInvoice } from './invoice-entry';
import { invoiceChatDraft } from './testHelpers/invoiceChatFixtures';

let mockEditor;
jest.mock('./components/RequireAdmin', () => ({ __esModule: true, default: ({ children }) => children }));
jest.mock('./components/InvoiceGeneratorPage', () => ({ InvoiceGeneratorContent: props => {
  mockEditor = props;
  return <div>{props.initialWorkspace?.invoice?.companyName || 'Empty workspace'}</div>;
} }));
const session = (id, revision = 0) => ({ status: 'authenticated', user: { id: id.repeat(64), role: 'customer' }, logoutRevision: revision });
const a = session('a'), b = session('b');
const originalEncoder = global.TextEncoder;
beforeAll(() => { global.TextEncoder = TextEncoder; });
afterAll(() => { global.TextEncoder = originalEncoder; });
beforeEach(() => { syncSession(session('f', 100)); syncSession(a); });

test('switching customers clears tab work and rejects the former account', () => {
  expect(stageChatInvoice(invoiceChatDraft(), a)).toEqual({ status: 'ready' });
  expect(getWorkspaceStatus(a).exists).toBe(true);
  syncSession(b);
  expect(getWorkspaceStatus(b).exists).toBe(false);
  expect(() => getWorkspaceStatus(a)).toThrow(/Sign in/);
  expect(() => stageChatInvoice(invoiceChatDraft(), a)).toThrow(/Sign in/);
  syncSession(a);
  expect(getWorkspaceStatus(a).exists).toBe(false);
});

test('a late editor write from the old customer cannot repopulate the new workspace', () => {
  const host = document.createElement('div'); document.body.appendChild(host);
  let mounted;
  act(() => { mounted = mountInvoice(host, { auth: a, theme: {}, navigation: {} }); });
  const staleWriter = mockEditor.onWorkspaceChange;
  act(() => { mounted.update({ auth: b, theme: {}, navigation: {} }); });
  expect(host).toHaveTextContent('Empty workspace');
  staleWriter({ invoice: { companyName: 'OLD CUSTOMER DATA' }, dirty: true });
  expect(getWorkspaceStatus(b).exists).toBe(false);
  expect(mockEditor.isWorkspaceAuthorized()).toBe(true);
  act(() => mounted.dispose()); host.remove();
});

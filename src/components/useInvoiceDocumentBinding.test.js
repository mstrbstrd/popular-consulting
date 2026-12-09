import React from 'react';
import { act, render } from '@testing-library/react';
import useInvoiceDocumentBinding from './useInvoiceDocumentBinding';
import { createInvoiceWorkspaceController } from '../utils/invoiceWorkspaceController';
import { applyInvoiceOperations, createInvoiceDocument, documentToEditorInvoice } from '../utils/invoiceDocument';
import { webcrypto } from 'crypto';

beforeAll(() => { Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }); });
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const lineId = 'a'.repeat(16);
const serverDocument = () => applyInvoiceOperations(createInvoiceDocument({ id: 'b'.repeat(32), invoiceNumber: 'INV-B', now: 1 }), {
  baseRevision: 0, ops: [{ path: 'fields.clientName', value: 'Fictional' },
    { path: 'lines.+', value: { id: lineId, description: 'Work', qty: '2', cost: '50', gst: false, pst: false, date: '2026-12-01' } }] }).doc;

function Harness({ controller, request, bridge }) {
  useInvoiceDocumentBinding({ controller, document: { id: 'b'.repeat(32), revision: 1 }, workspaceBridge: bridge, request });
  return null;
}

test('local edits are pushed as path operations and remote changes land without overwriting typing', async () => {
  let server = serverDocument();
  const controller = createInvoiceWorkspaceController({ invoice: documentToEditorInvoice(server), assistance: { lineIds: [lineId] } });
  controller.setActive(true);
  const calls = [];
  const request = jest.fn(async body => {
    calls.push(body);
    if (body.action === 'patch') {
      const outcome = applyInvoiceOperations(server, { baseRevision: body.baseRevision, ops: body.ops, source: 'editor' });
      if (outcome.doc) server = outcome.doc;
      return { document: server, problems: outcome.problems, conflicts: outcome.conflicts, applied: outcome.applied, changed: Boolean(outcome.doc) };
    }
    return { document: server, problems: [], conflicts: [], applied: [], changed: true };
  });
  let binding = null;
  const bridge = { bindDocument: value => { binding = value; return () => {}; } };
  render(<Harness controller={controller} request={request} bridge={bridge} />);
  await act(async () => { await Promise.resolve(); });
  act(() => { controller.setField('notes', 'Thanks'); });
  await act(async () => { jest.advanceTimersByTime(700); await binding.flush(); });
  const patch = calls.find(call => call.action === 'patch');
  expect(patch.ops).toEqual([{ path: 'fields.notes', value: 'Thanks' }]);
  expect(server.fields.notes).toBe('Thanks');
  // Chat changes the quantity while the user is typing the client name.
  server = applyInvoiceOperations(server, { baseRevision: server.revision, ops: [{ path: `lines.${lineId}.qty`, value: '3' }] }).doc;
  act(() => { controller.setField('clientName', 'Fictional Pu'); });
  await act(async () => { await binding.refresh(server.revision); });
  expect(controller.getInvoice().items[0].qty).toBe('3');
  expect(controller.getInvoice().clientName).toBe('Fictional Pu');
});

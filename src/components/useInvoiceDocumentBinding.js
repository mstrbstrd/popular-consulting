import { useEffect, useRef } from 'react';
import { applyEditorOperations, documentToEditorInvoice, editorOperations } from '../utils/invoiceDocument';
import { newInvoiceOperationId, requestInvoiceDocuments } from '../utils/invoiceDocumentsApiClient';

// Keeps the private editor and an account invoice document in step.
//
// Local edits are sent as path operations (debounced, and flushed when chat
// sends a message). Values others changed come back and are applied only where
// the editor still shows what it last synced, so typing is never overwritten.
// A value the server rejected (an unfinished number, say) stays on screen and
// is sent again with the next edit.
const PUSH_DELAY_MS = 600;
const copy = value => JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const editorKey = path => {
  const [kind, name, field] = path.split('.');
  if (kind === 'fields') return name;
  if (name === '+') return 'items';
  return field ? `item-${name}-${field}` : 'items';
};

export default function useInvoiceDocumentBinding({ controller, document, workspaceBridge, enabled = true,
  request = requestInvoiceDocuments, onStatus, onRevision }) {
  const callbacks = useRef({ onStatus, onRevision });
  callbacks.current = { onStatus, onRevision };
  const api = useRef(null);
  const documentId = document?.id || null;
  const initialRevision = document?.revision ?? 0;

  useEffect(() => {
    if (!documentId || !enabled) { api.current = null; return undefined; }
    let disposed = false, timer = null, chain = Promise.resolve();
    let synced = { invoice: copy(controller.getInvoice()), ids: controller.getLineIds(), revision: initialRevision };
    const report = (status, message = '') => { try { callbacks.current.onStatus?.({ status, message }); } catch { /* view only */ } };

    // Brings server state in: remote values land where the editor still shows
    // the last synced value; local-only edits and rejected values are kept.
    const adopt = (serverDocument, keepPaths = new Set()) => {
      const logo = controller.getInvoice().logoDataUrl || '';
      const server = documentToEditorInvoice(serverDocument, logo);
      const serverIds = serverDocument.lines.map(line => line.id);
      const remote = editorOperations(synced.invoice, synced.ids, server, serverIds).filter(op => !keepPaths.has(op.path));
      const current = controller.getInvoice(), currentIds = controller.getLineIds();
      const untouched = remote.filter(op => {
        const [kind, name, field] = op.path.split('.');
        if (kind === 'fields') return same(current[name], synced.invoice[name]);
        if (name === '+') return true;
        const before = synced.ids.indexOf(name), now = currentIds.indexOf(name);
        if (field === undefined) return before >= 0 && now >= 0 && same(current.items[now], synced.invoice.items[before]);
        return before >= 0 && now >= 0 && same(current.items[now][field], synced.invoice.items[before][field]);
      });
      synced = { invoice: { ...server, logoDataUrl: logo }, ids: serverIds, revision: serverDocument.revision };
      try { callbacks.current.onRevision?.(serverDocument.revision); } catch { /* view only */ }
      if (!untouched.length) return 0;
      const next = applyEditorOperations(current, currentIds, untouched);
      controller.syncDocument({ ...next.invoice, logoDataUrl: logo }, next.ids, [...new Set(untouched.map(op => editorKey(op.path)))]);
      // syncDocument notifies subscribers; the scheduled push finds nothing new.
      return untouched.length;
    };

    const push = () => {
      window.clearTimeout(timer); timer = null;
      chain = chain.then(async () => {
        if (disposed) return;
        const invoice = controller.getInvoice(), ids = controller.getLineIds();
        const ops = editorOperations(synced.invoice, synced.ids, invoice, ids);
        if (!ops.length) return;
        report('saving');
        try {
          const result = await request({ action: 'patch', id: documentId, baseRevision: synced.revision, ops, operationId: newInvoiceOperationId() });
          if (disposed) return;
          // Ops the server applied are now synced; rejected ones stay local.
          const rejected = new Set(result.problems.map(item => item.path));
          const conflicted = new Set(result.conflicts.map(item => item.path));
          const sent = editorOperations(synced.invoice, synced.ids, invoice, ids);
          const kept = new Set(sent.filter(op => rejected.has(op.path)).map(op => op.path));
          adopt(result.document, kept);
          if (conflicted.size) report('conflict', `${result.conflicts.map(item => item.label).join(', ')} changed in chat while you were editing; the newer value is shown.`);
          else if (kept.size) report('pending', 'Some values are not complete yet; they will save when valid.');
          else report('saved');
        } catch (error) {
          if (!disposed) report(error.code === 'invoice_not_found' ? 'deleted' : 'error', error.code === 'invoice_not_found'
            ? 'This invoice was deleted from your account. What you see stays in this browser.' : error.message);
        }
      });
      return chain;
    };
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(push, PUSH_DELAY_MS); };
    const refresh = revision => {
      chain = chain.then(async () => {
        if (disposed || (Number.isSafeInteger(revision) && revision <= synced.revision)) return;
        try {
          const result = await request({ action: 'get', id: documentId });
          if (!disposed && result.document.revision > synced.revision) {
            const count = adopt(result.document);
            if (count) report('updated', 'Updated from chat.');
          }
        } catch (error) {
          if (!disposed) report(error.code === 'invoice_not_found' ? 'deleted' : 'error', error.code === 'invoice_not_found'
            ? 'This invoice was deleted from your account. What you see stays in this browser.' : error.message);
        }
      });
      return chain;
    };
    const undo = async () => {
      await push();
      try {
        const result = await request({ action: 'undo', id: documentId, operationId: newInvoiceOperationId() });
        if (disposed) return result;
        if (result.changed) { adopt(result.document); report('updated', 'Undid the last change.'); }
        else report('error', result.problems[0]?.hint || 'Nothing to undo.');
        return result;
      } catch (error) { report('error', error.message); return null; }
    };
    api.current = { push, refresh, undo };
    const unsubscribe = controller.subscribe(() => {
      const invoice = controller.getInvoice(), ids = controller.getLineIds();
      if (editorOperations(synced.invoice, synced.ids, invoice, ids).length) schedule();
    });
    const unbind = workspaceBridge?.bindDocument?.({ invoiceId: documentId, flush: push, refresh });
    // Catch up on anything chat changed while the editor was closed.
    refresh();
    return () => {
      unsubscribe(); unbind?.();
      if (timer) {
        // Leaving the page: send what is pending without waiting for a reply.
        const ops = editorOperations(synced.invoice, synced.ids, controller.getInvoice(), controller.getLineIds());
        if (ops.length) request({ action: 'patch', id: documentId, baseRevision: synced.revision, ops,
          operationId: newInvoiceOperationId() }).catch(() => {});
      }
      disposed = true; window.clearTimeout(timer); api.current = null;
    };
    // initialRevision is read once per binding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, documentId, enabled, request, workspaceBridge]);

  return api;
}

import { parseInvoiceDocument, parseInvoiceCard } from './invoiceDocument';

// Browser client for /api/metabloom-invoices. Also bundled into the private
// invoice editor (it carries no private data of its own).
export const INVOICE_DOCUMENT_ERRORS = Object.freeze({
  invoice_invalid: 'That invoice change could not be saved in its current form.',
  invoice_authentication: 'Sign in again to use this invoice.',
  invoice_forbidden: 'This session cannot use saved invoices.',
  invoice_not_found: 'That invoice no longer exists. It may have expired.',
  invoice_conflict: 'The invoice changed at the same time. Reload it and try again.',
  invoice_corrupt: 'The invoice could not be read.',
  invoice_unavailable: 'Saved invoices are temporarily unavailable. Please retry.',
  invoice_timeout: 'The invoice took too long to respond. Please retry.',
  invoice_cancelled: 'The invoice request was cancelled.',
});
const failure = code => Object.assign(new Error(INVOICE_DOCUMENT_ERRORS[code] || INVOICE_DOCUMENT_ERRORS.invoice_unavailable),
  { code: Object.prototype.hasOwnProperty.call(INVOICE_DOCUMENT_ERRORS, code) ? code : 'invoice_unavailable' });
const MAX_RESPONSE_BYTES = 600 * 1024;

export const newInvoiceOperationId = () => {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return `op-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
};

const readDocument = value => {
  if (!value || typeof value !== 'object') return null;
  const { canUndo, ...document } = value;
  const parsed = parseInvoiceDocument(document);
  return parsed ? { document: parsed, canUndo: canUndo === true } : null;
};

export async function requestInvoiceDocuments(body, { signal, fetchImpl = globalThis.fetch } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; abort(); }, 20000);
  try {
    const response = await fetchImpl('/api/metabloom-invoices', { method: 'POST', credentials: 'same-origin',
      redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers?.get?.('content-type') || '')) throw failure('invoice_unavailable');
    const text = await response.text();
    if (text.length > MAX_RESPONSE_BYTES) throw failure('invoice_invalid');
    const value = JSON.parse(text);
    if (!response.ok) throw failure(value?.code);
    if (body.action === 'delete') {
      if (value?.deleted !== true || value.id !== body.id) throw failure('invoice_corrupt');
      return { deleted: true, id: body.id };
    }
    if (body.action === 'list') {
      if (!Array.isArray(value?.invoices)) throw failure('invoice_corrupt');
      return { invoices: value.invoices };
    }
    const read = readDocument(value?.document);
    if (!read) throw failure('invoice_corrupt');
    return { ...read, applied: Array.isArray(value.applied) ? value.applied : [], conflicts: Array.isArray(value.conflicts) ? value.conflicts : [],
      problems: Array.isArray(value.problems) ? value.problems : [], changed: value.changed !== false,
      card: value.card ? parseInvoiceCard(value.card) : null };
  } catch (error) {
    if (controller.signal.aborted) throw failure(timedOut ? 'invoice_timeout' : 'invoice_cancelled');
    if (error?.code && INVOICE_DOCUMENT_ERRORS[error.code] === error.message) throw error;
    throw failure('invoice_unavailable');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

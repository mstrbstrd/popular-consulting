import { parseInvoiceClientsRequest, parseInvoiceClientsResponse } from './invoiceClientProfiles';

export const INVOICE_CLIENT_ERRORS = Object.freeze({
  clients_invalid: 'That client profile could not be saved in its current form. Check the highlighted details.',
  clients_authentication: 'Sign in again to use your client profiles.',
  clients_forbidden: 'This session cannot use client profiles.',
  clients_not_found: 'That client profile no longer exists. It may have been deleted in another tab.',
  clients_conflict: 'That client profile changed in another tab. Reload your profiles and try again.',
  clients_limit: 'You have reached the limit of 100 client profiles. Delete one to add another.',
  clients_corrupt: 'Your client profiles could not be read. Your invoice is unchanged.',
  clients_unavailable: 'Client profiles are temporarily unavailable. Your invoice is unchanged; please retry.',
  clients_timeout: 'Client profiles took too long to respond. Please retry.',
  clients_cancelled: 'The client profile request was cancelled.',
});
const failure = code => Object.assign(new Error(INVOICE_CLIENT_ERRORS[code] || INVOICE_CLIENT_ERRORS.clients_unavailable),
  { code: Object.prototype.hasOwnProperty.call(INVOICE_CLIENT_ERRORS, code) ? code : 'clients_unavailable' });

const MAX_RESPONSE_BYTES = 600 * 1024;

export async function requestInvoiceClients(input, { signal, fetchImpl = globalThis.fetch } = {}) {
  const request = parseInvoiceClientsRequest(input);
  if (!request) throw failure('clients_invalid');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; abort(); }, 20000);
  try {
    const response = await fetchImpl('/api/invoice-clients', { method: 'POST', credentials: 'same-origin',
      redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(request) });
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers?.get?.('content-type') || '')) throw failure('clients_unavailable');
    const text = await response.text();
    if (text.length > MAX_RESPONSE_BYTES) throw failure('clients_invalid');
    const value = JSON.parse(text);
    if (!response.ok) throw failure(value?.code);
    const parsed = parseInvoiceClientsResponse(request, value);
    if (!parsed) throw failure('clients_corrupt');
    return parsed;
  } catch (error) {
    if (controller.signal.aborted) throw failure(timedOut ? 'clients_timeout' : 'clients_cancelled');
    if (error?.code && INVOICE_CLIENT_ERRORS[error.code] === error.message) throw error;
    throw failure('clients_unavailable');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

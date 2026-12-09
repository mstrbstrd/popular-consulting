import { parseInvoiceSendersRequest, parseInvoiceSendersResponse } from './invoiceSenderProfiles';

export const INVOICE_SENDER_ERRORS = Object.freeze({
  senders_invalid: 'That sender profile could not be saved in its current form. Check the highlighted details.',
  senders_authentication: 'Sign in again to use your sender profiles.',
  senders_forbidden: 'This session cannot use sender profiles.',
  senders_not_found: 'That sender profile no longer exists. It may have been deleted in another tab.',
  senders_conflict: 'That sender profile changed in another tab. Reload your profiles and try again.',
  senders_limit: 'You have reached the limit of 20 sender profiles. Delete one to add another.',
  senders_corrupt: 'Your sender profiles could not be read. Your invoice is unchanged.',
  senders_unavailable: 'Sender profiles are temporarily unavailable. Your invoice is unchanged; please retry.',
  senders_timeout: 'Sender profiles took too long to respond. Please retry.',
  senders_cancelled: 'The sender profile request was cancelled.',
});
const failure = code => Object.assign(new Error(INVOICE_SENDER_ERRORS[code] || INVOICE_SENDER_ERRORS.senders_unavailable),
  { code: Object.prototype.hasOwnProperty.call(INVOICE_SENDER_ERRORS, code) ? code : 'senders_unavailable' });

const MAX_RESPONSE_BYTES = 160 * 1024;

export async function requestInvoiceSenders(input, { signal, fetchImpl = globalThis.fetch } = {}) {
  const request = parseInvoiceSendersRequest(input);
  if (!request) throw failure('senders_invalid');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; abort(); }, 20000);
  try {
    const response = await fetchImpl('/api/invoice-senders', { method: 'POST', credentials: 'same-origin',
      redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(request) });
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers?.get?.('content-type') || '')) throw failure('senders_unavailable');
    const text = await response.text();
    if (text.length > MAX_RESPONSE_BYTES) throw failure('senders_invalid');
    const value = JSON.parse(text);
    if (!response.ok) throw failure(value?.code);
    const parsed = parseInvoiceSendersResponse(request, value);
    if (!parsed) throw failure('senders_corrupt');
    return parsed;
  } catch (error) {
    if (controller.signal.aborted) throw failure(timedOut ? 'senders_timeout' : 'senders_cancelled');
    if (error?.code && INVOICE_SENDER_ERRORS[error.code] === error.message) throw error;
    throw failure('senders_unavailable');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

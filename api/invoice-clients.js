const { randomBytes } = require('node:crypto');
const auth = require('../server/metabloomAuth');
const { getMetabloomSavedWorkDatabase } = require('../server/metabloomSavedWorkDatabase');
const { createInvoiceClientsStore, clientsError, isClientsError } = require('../server/invoiceClientsStore');
const { parseInvoiceClientsRequest, parseInvoiceClientsResponse, MAX_CLIENT_PROFILES_BYTES } = require('../src/utils/invoiceClientProfiles');

// Invoice client profiles for the signed-in administrator. POST only, same
// origin, account-scoped by the server; the browser never names an owner.
const DEADLINE_MS = 15000;
const MAX_REQUEST_BYTES = 16 * 1024;
const send = (response, status, value) => {
  if (response.destroyed || response.writableEnded) return;
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(value));
};
const { invoiceClientSeedsFor } = require('../server/invoiceClientSeeds');

const defaultStore = () => createInvoiceClientsStore({ ...getMetabloomSavedWorkDatabase(), seedProfiles: invoiceClientSeedsFor });

function createInvoiceClientsHandler({ getStore = defaultStore, authenticate = auth.requireMetabloomSession } = {}) {
  return async function handler(request, response) {
    for (const [key, value] of Object.entries({ 'Cache-Control': 'private, no-store, no-transform',
      'CDN-Cache-Control': 'no-store', 'Vercel-CDN-Cache-Control': 'no-store', Vary: 'Cookie',
      'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow, noarchive' })) response.setHeader(key, value);
    let accountIdentity, denial;
    try {
      denial = await authenticate(request, { onAccountIdentity: value => { accountIdentity = value; } });
    } catch { return send(response, 503, { code: 'clients_unavailable' }); }
    if (denial || !accountIdentity) {
      const status = [401, 403, 503].includes(denial?.status) ? denial.status : 401;
      return send(response, status, { code: status === 401 ? 'clients_authentication'
        : status === 403 ? 'clients_forbidden' : 'clients_unavailable' });
    }
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return send(response, 405, { code: 'clients_invalid' });
    }
    const requestRef = randomBytes(6).toString('hex');
    response.setHeader('X-Request-Ref', requestRef);
    let body;
    try {
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers?.['content-type'] || '')) throw new Error();
      const length = request.headers?.['content-length'];
      if (length !== undefined && (!/^\d+$/.test(String(length)) || Number(length) > MAX_REQUEST_BYTES)) throw new Error();
      const raw = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
      if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BYTES) throw new Error();
      body = parseInvoiceClientsRequest(JSON.parse(raw));
      if (!body) throw new Error();
    } catch { return send(response, 400, { code: 'clients_invalid', requestRef }); }

    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, DEADLINE_MS);
    const closed = () => { if (!response.writableEnded) controller.abort(); };
    response.on?.('close', closed);
    try {
      controller.signal.throwIfAborted();
      const store = getStore(), options = { signal: controller.signal };
      const { action, ...input } = body;
      const result = action === 'list' ? await store.list(accountIdentity, options) : await store[action](accountIdentity, input, options);
      if (!parseInvoiceClientsResponse(body, result)
        || Buffer.byteLength(JSON.stringify(result), 'utf8') > MAX_CLIENT_PROFILES_BYTES + 4096) throw clientsError('clients_corrupt');
      return send(response, 200, result);
    } catch (error) {
      const code = controller.signal.aborted ? (timedOut ? 'clients_timeout' : 'clients_cancelled')
        : isClientsError(error) ? error.code : 'clients_unavailable';
      const status = code === 'clients_timeout' ? 504 : code === 'clients_cancelled' ? 499 : clientsError(code).status;
      return send(response, status, { code, requestRef });
    } finally {
      clearTimeout(timeout);
      response.off?.('close', closed);
      controller.abort();
    }
  };
}

module.exports = createInvoiceClientsHandler();
module.exports.createInvoiceClientsHandler = createInvoiceClientsHandler;

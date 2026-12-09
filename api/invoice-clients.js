const { randomBytes } = require('node:crypto');
const auth = require('../server/metabloomAuth');
const { getMetabloomSavedWorkDatabase } = require('../server/metabloomSavedWorkDatabase');
const { createInvoiceClientsStore, createInvoiceSendersStore, profilesError, CLIENT_ERROR_STATUSES,
  SENDER_ERROR_STATUSES } = require('../server/invoiceClientsStore');
const { parseInvoiceClientsRequest, parseInvoiceClientsResponse, MAX_CLIENT_PROFILES_BYTES } = require('../src/utils/invoiceClientProfiles');
const { parseInvoiceSendersRequest, parseInvoiceSendersResponse, MAX_SENDER_PROFILES_BYTES } = require('../src/utils/invoiceSenderProfiles');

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
const { invoiceClientSeedsFor, invoiceSenderSeedsFor } = require('../server/invoiceClientSeeds');

const KINDS = {
  clients: { parseRequest: parseInvoiceClientsRequest, parseResponse: parseInvoiceClientsResponse, maxBytes: MAX_CLIENT_PROFILES_BYTES,
    store: () => createInvoiceClientsStore({ ...getMetabloomSavedWorkDatabase(), seedProfiles: invoiceClientSeedsFor }) },
  senders: { parseRequest: parseInvoiceSendersRequest, parseResponse: parseInvoiceSendersResponse, maxBytes: MAX_SENDER_PROFILES_BYTES,
    store: () => createInvoiceSendersStore({ ...getMetabloomSavedWorkDatabase(), seedProfiles: invoiceSenderSeedsFor }) },
};

// One handler shape for both profile kinds. Error codes carry the kind's prefix.
function createInvoiceProfilesHandler({ kind: kindName = 'clients', getStore, authenticate = auth.requireMetabloomSession } = {}) {
  const kind = KINDS[kindName];
  const prefix = kindName;
  getStore = getStore || kind.store;
  const clientsError = (code = `${prefix}_unavailable`) => profilesError(code);
  const statuses = prefix === 'senders' ? SENDER_ERROR_STATUSES : CLIENT_ERROR_STATUSES;
  const isClientsError = error => Boolean(error) && Object.prototype.hasOwnProperty.call(statuses, error.code);
  return async function handler(request, response) {
    for (const [key, value] of Object.entries({ 'Cache-Control': 'private, no-store, no-transform',
      'CDN-Cache-Control': 'no-store', 'Vercel-CDN-Cache-Control': 'no-store', Vary: 'Cookie',
      'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow, noarchive' })) response.setHeader(key, value);
    let accountIdentity, denial;
    try {
      denial = await authenticate(request, { onAccountIdentity: value => { accountIdentity = value; } });
    } catch { return send(response, 503, { code: `${prefix}_unavailable` }); }
    if (denial || !accountIdentity) {
      const status = [401, 403, 503].includes(denial?.status) ? denial.status : 401;
      return send(response, status, { code: status === 401 ? `${prefix}_authentication`
        : status === 403 ? `${prefix}_forbidden` : `${prefix}_unavailable` });
    }
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return send(response, 405, { code: `${prefix}_invalid` });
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
      body = kind.parseRequest(JSON.parse(raw));
      if (!body) throw new Error();
    } catch { return send(response, 400, { code: `${prefix}_invalid`, requestRef }); }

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
      if (!kind.parseResponse(body, result)
        || Buffer.byteLength(JSON.stringify(result), 'utf8') > kind.maxBytes + 4096) throw clientsError(`${prefix}_corrupt`);
      return send(response, 200, result);
    } catch (error) {
      const code = controller.signal.aborted ? (timedOut ? `${prefix}_timeout` : `${prefix}_cancelled`)
        : isClientsError(error) ? error.code : `${prefix}_unavailable`;
      const status = code === `${prefix}_timeout` ? 504 : code === `${prefix}_cancelled` ? 499 : clientsError(code).status;
      return send(response, status, { code, requestRef });
    } finally {
      clearTimeout(timeout);
      response.off?.('close', closed);
      controller.abort();
    }
  };
}

const createInvoiceClientsHandler = (options = {}) => createInvoiceProfilesHandler({ ...options, kind: 'clients' });
module.exports = createInvoiceClientsHandler();
module.exports.createInvoiceClientsHandler = createInvoiceClientsHandler;
module.exports.createInvoiceProfilesHandler = createInvoiceProfilesHandler;

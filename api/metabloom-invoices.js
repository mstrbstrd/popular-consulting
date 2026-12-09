const { randomBytes } = require('node:crypto');
const auth = require('../server/metabloomAuth');
const { createMetabloomInvoiceStore, invoiceError, isInvoiceError } = require('../server/metabloomInvoiceStore');
const { isMetabloomInvoicesV2Enabled } = require('../server/metabloomInvoiceTools');
const { isInvoiceDocumentId, parseInvoiceDocument, buildInvoiceCard, MAX_OPS, applyInvoiceOperations, editorOperations,
  documentToEditorInvoice } = require('../src/utils/invoiceDocument');
const { normalizeInvoiceDraft } = require('../src/utils/invoiceCore');

// Invoice documents for the signed-in account: the editor's view of the same
// invoice chat edits. POST only, same origin, account-scoped by the server.
// Actions: get, patch, undo, push (Use in chat), list, delete (permanent).
const DEADLINE_MS = 15000;
const MAX_REQUEST_BYTES = 256 * 1024;
const send = (response, status, value) => {
  if (response.destroyed || response.writableEnded) return;
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(value));
};
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const operationIdOk = value => typeof value === 'string' && /^[a-zA-Z0-9-]{8,160}$/.test(value);
const isThreadId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
// The browser receives the document without its undo history.
const publicDocument = doc => ({ ...doc, undo: [], canUndo: doc.undo.length > 0 });

function parseRequest(value) {
  if (!plain(value) || typeof value.action !== 'string') return null;
  const keys = Object.keys(value).sort().join(',');
  if (value.action === 'get' || value.action === 'delete') return keys === 'action,id' && isInvoiceDocumentId(value.id) ? value : null;
  if (value.action === 'list') return keys === 'action,conversationId' && (value.conversationId === null || isThreadId(value.conversationId)) ? value : null;
  if (value.action === 'undo') return keys === 'action,id,operationId' && isInvoiceDocumentId(value.id) && operationIdOk(value.operationId) ? value : null;
  if (value.action === 'patch') {
    return keys === 'action,baseRevision,id,operationId,ops' && isInvoiceDocumentId(value.id) && operationIdOk(value.operationId)
      && Number.isSafeInteger(value.baseRevision) && value.baseRevision >= 0 && Array.isArray(value.ops) && value.ops.length <= MAX_OPS
      && value.ops.every(op => plain(op) && Object.keys(op).sort().join(',') === 'path,value' && typeof op.path === 'string'
        && !op.path.startsWith('profiles.')) ? value : null;
  }
  if (value.action === 'push') {
    return keys === 'action,conversationId,invoice,lineIds,operationId' && operationIdOk(value.operationId)
      && (value.conversationId === null || isThreadId(value.conversationId)) && plain(value.invoice)
      && Array.isArray(value.lineIds) && value.lineIds.every(id => typeof id === 'string' && /^[a-f0-9]{16}$/.test(id)) ? value : null;
  }
  return null;
}

function createInvoiceDocumentsHandler({ getStore = () => createMetabloomInvoiceStore(), authenticate = auth.requireMetabloomSession } = {}) {
  return async function handler(request, response) {
    for (const [key, value] of Object.entries({ 'Cache-Control': 'private, no-store, no-transform',
      'CDN-Cache-Control': 'no-store', 'Vercel-CDN-Cache-Control': 'no-store', Vary: 'Cookie',
      'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow, noarchive' })) response.setHeader(key, value);
    if (!isMetabloomInvoicesV2Enabled()) return send(response, 404, { code: 'invoice_unavailable' });
    let accountIdentity, denial;
    try {
      denial = await authenticate(request, { onAccountIdentity: value => { accountIdentity = value; } });
    } catch { return send(response, 503, { code: 'invoice_unavailable' }); }
    if (denial || !accountIdentity) {
      const status = [401, 403, 503].includes(denial?.status) ? denial.status : 401;
      return send(response, status, { code: status === 401 ? 'invoice_authentication' : status === 403 ? 'invoice_forbidden' : 'invoice_unavailable' });
    }
    if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); return send(response, 405, { code: 'invoice_invalid' }); }
    const requestRef = randomBytes(6).toString('hex');
    response.setHeader('X-Request-Ref', requestRef);
    let body;
    try {
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers?.['content-type'] || '')) throw new Error();
      const raw = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
      if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BYTES) throw new Error();
      body = parseRequest(JSON.parse(raw));
      if (!body) throw new Error();
    } catch { return send(response, 400, { code: 'invoice_invalid', requestRef }); }

    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, DEADLINE_MS);
    const closed = () => { if (!response.writableEnded) controller.abort(); };
    response.on?.('close', closed);
    try {
      const store = getStore(), options = { signal: controller.signal };
      if (body.action === 'list') {
        const invoices = await store.list(accountIdentity, { conversationId: body.conversationId, limit: 50 }, options);
        return send(response, 200, { invoices });
      }
      if (body.action === 'delete') {
        await store.delete(accountIdentity, body.id, options);
        return send(response, 200, { deleted: true, id: body.id });
      }
      if (body.action === 'get') {
        const doc = await store.read(accountIdentity, body.id, options);
        if (!doc) throw invoiceError('invoice_not_found');
        return send(response, 200, { document: publicDocument(doc) });
      }
      if (body.action === 'push') {
        // "Use in chat": a manual editor invoice becomes an account document.
        let invoice;
        try { invoice = normalizeInvoiceDraft({ ...body.invoice, logoDataUrl: '' }); } catch { throw invoiceError('invoice_invalid'); }
        if (body.lineIds.length !== invoice.items.length || new Set(body.lineIds).size !== body.lineIds.length) throw invoiceError('invoice_invalid');
        const created = await store.create(accountIdentity, { conversationId: body.conversationId, operationId: body.operationId, prepare: async base => {
          const empty = { ...documentToEditorInvoice(base), items: [] };
          const ops = editorOperations(empty, [], invoice, body.lineIds).filter(op => op.path !== 'fields.invoiceNumber' || op.value);
          const outcome = applyInvoiceOperations(base, { baseRevision: 0, ops, source: 'editor', undo: false });
          return { doc: outcome.doc ? { ...outcome.doc, undo: [] } : base, problems: outcome.problems };
        } }, options);
        return send(response, 200, { document: publicDocument(created.doc), problems: created.problems || [] });
      }
      const outcome = body.action === 'undo'
        ? await store.undo(accountIdentity, body.id, { operationId: body.operationId }, options)
        : await store.patch(accountIdentity, body.id, { baseRevision: body.baseRevision, ops: body.ops, source: 'editor', operationId: body.operationId }, options);
      if (!parseInvoiceDocument(outcome.doc)) throw invoiceError('invoice_corrupt');
      const card = body.action === 'undo' && !outcome.doc0 ? buildInvoiceCard(outcome.doc, { action: 'undone', applied: outcome.applied }) : null;
      return send(response, 200, { document: publicDocument(outcome.doc), applied: outcome.applied || [], conflicts: outcome.conflicts || [],
        problems: outcome.problems || [], changed: !outcome.doc0, ...(card ? { card } : {}) });
    } catch (error) {
      const code = controller.signal.aborted ? (timedOut ? 'invoice_timeout' : 'invoice_cancelled') : isInvoiceError(error) ? error.code : 'invoice_unavailable';
      const status = code === 'invoice_timeout' ? 504 : code === 'invoice_cancelled' ? 499 : invoiceError(code).status;
      return send(response, status, { code, requestRef });
    } finally {
      clearTimeout(timeout);
      response.off?.('close', closed);
      controller.abort();
    }
  };
}

module.exports = createInvoiceDocumentsHandler();
module.exports.createInvoiceDocumentsHandler = createInvoiceDocumentsHandler;

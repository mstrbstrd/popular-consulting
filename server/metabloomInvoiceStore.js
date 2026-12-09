const { createHash, randomBytes } = require('node:crypto');
const { getMetabloomSavedWorkDatabase } = require('./metabloomSavedWorkDatabase');
const { createInvoiceDocument, parseInvoiceDocument, applyInvoiceOperations, undoInvoiceChange, summarizeInvoiceDocument,
  isInvoiceDocumentId } = require('../src/utils/invoiceDocument');

// Invoice documents (v2), saved to the account. One Redis string per invoice
// plus one hash per account indexing them. Every write is a compare-and-set on
// the revision that was read, with an operation receipt so an exact retry
// returns the original result instead of applying twice. Invoices expire
// INVOICE_TTL_SECONDS after they were last read or changed.
// Same shape as the editor's numbers: INV-YYYYMMDD-XXXXXXXXXXXX.
const generateInvoiceNumber = date => `INV-${date.replace(/-/g, '')}-${randomBytes(6).toString('hex').toUpperCase()}`;
const INVOICE_TTL_SECONDS = 180 * 24 * 60 * 60;
const RECEIPT_TTL_SECONDS = 24 * 60 * 60;
const MAX_INDEX_ENTRIES = 200;
const INVOICE_ERROR_STATUSES = Object.freeze({ invoice_invalid: 400, invoice_not_found: 404, invoice_conflict: 409,
  invoice_corrupt: 500, invoice_unavailable: 503 });
const invoiceError = (code = 'invoice_unavailable', extra = {}) => Object.assign(new Error(code),
  { code, status: INVOICE_ERROR_STATUSES[code] || 503, ...extra });
const isInvoiceError = error => Boolean(error) && Object.hasOwn(INVOICE_ERROR_STATUSES, error.code || '');

// KEYS: doc. ARGV: ttl. Reads and refreshes the expiry.
const READ_INVOICE_SCRIPT = `local value=redis.call('GET',KEYS[1])
if value then redis.call('EXPIRE',KEYS[1],tonumber(ARGV[1])) end
return value`;
// KEYS: doc, index, receipt. ARGV: expected revision (-1 when new), next doc,
// index id, index entry, ttl, receipt value, receipt ttl, payload hash.
const COMMIT_INVOICE_SCRIPT = `local prior=redis.call('GET',KEYS[3])
if prior then
  local saved=cjson.decode(prior)
  if saved.hash~=ARGV[8] then return {'conflict'} end
  return {'duplicate',saved.result}
end
local current=redis.call('GET',KEYS[1])
local revision=-1
if current then revision=cjson.decode(current).revision end
if revision~=tonumber(ARGV[1]) then return {'stale'} end
redis.call('SET',KEYS[1],ARGV[2],'EX',tonumber(ARGV[5]))
redis.call('HSET',KEYS[2],ARGV[3],ARGV[4])
redis.call('EXPIRE',KEYS[2],tonumber(ARGV[5]))
redis.call('SET',KEYS[3],ARGV[6],'EX',tonumber(ARGV[7]))
return {'ok'}`;
const LIST_INDEX_SCRIPT = "return redis.call('HGETALL',KEYS[1])";
// KEYS: doc, index. ARGV: id. Deletes the invoice and its index entry.
const DELETE_INVOICE_SCRIPT = "local existed=redis.call('DEL',KEYS[1]) redis.call('HDEL',KEYS[2],ARGV[1]) return existed";
const PRUNE_INDEX_SCRIPT = "for i=1,#ARGV do redis.call('HDEL',KEYS[1],ARGV[i]) end return #ARGV";

const indexEntry = doc => {
  const summary = summarizeInvoiceDocument(doc);
  return { id: doc.id, invoiceNumber: doc.fields.invoiceNumber, clientName: doc.fields.clientName,
    clientProfileId: doc.clientProfileId, invoiceDate: doc.fields.invoiceDate, currency: doc.fields.currency,
    total: summary.totals ? summary.totals.total : null, items: doc.lines.slice(0, 4).map(line => (line.description || '').slice(0, 80)).filter(Boolean),
    conversationId: doc.conversationId, updatedAt: doc.updatedAt,
    lastTaxes: doc.lines.length ? { gst: doc.lines.every(line => line.gst === true) ? true : doc.lines.every(line => line.gst === false) ? false : null,
      pst: doc.lines.every(line => line.pst === true) ? true : doc.lines.every(line => line.pst === false) ? false : null } : null };
};

function createMetabloomInvoiceStore(database = getMetabloomSavedWorkDatabase(), { now = Date.now, newId = () => randomBytes(16).toString('hex'),
  newLineId = () => randomBytes(8).toString('hex') } = {}) {
  const scope = database?.config?.scope;
  const owner = identity => {
    if (!/^[a-f0-9]{64}$/.test(identity?.accountKey || '') || !/^[a-f0-9]{64}$/.test(scope || '')) throw invoiceError('invoice_invalid');
    return identity.accountKey;
  };
  const docKey = (account, id) => `metabloom:invoice:v2:${scope}:${account}:${id}`;
  const indexKey = account => `metabloom:invoice-index:v2:${scope}:${account}`;
  const run = async (args, options) => {
    options?.signal?.throwIfAborted();
    try { return await database.command(args, options); } catch (error) {
      options?.signal?.throwIfAborted();
      throw isInvoiceError(error) ? error : invoiceError();
    }
  };
  const decode = raw => {
    let value;
    try { value = typeof raw === 'string' ? JSON.parse(raw) : null; } catch { throw invoiceError('invoice_corrupt'); }
    const doc = parseInvoiceDocument(value);
    if (!doc) throw invoiceError('invoice_corrupt');
    return doc;
  };
  const read = async (identity, id, options) => {
    if (!isInvoiceDocumentId(id)) throw invoiceError('invoice_invalid');
    const raw = await run(['EVAL', READ_INVOICE_SCRIPT, '1', docKey(owner(identity), id), String(INVOICE_TTL_SECONDS)], options);
    if (raw === null || raw === undefined || raw === false) return null;
    return decode(raw);
  };
  // Commits next over the revision that was read. A receipt for the same
  // operation returns the original result; the same id with another payload
  // is a conflict. A stale revision tells the caller to re-read and re-apply.
  const commit = async (identity, previousRevision, next, { operationId, payload, result }, options) => {
    const account = owner(identity);
    const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    const receiptKey = `${docKey(account, next.id)}:op:${operationId}`;
    const outcome = await run(['EVAL', COMMIT_INVOICE_SCRIPT, '3', docKey(account, next.id), indexKey(account), receiptKey,
      String(previousRevision), JSON.stringify(next), next.id, JSON.stringify(indexEntry(next)), String(INVOICE_TTL_SECONDS),
      JSON.stringify({ hash, result: JSON.stringify(result) }), String(RECEIPT_TTL_SECONDS), hash], options);
    if (!Array.isArray(outcome)) throw invoiceError();
    if (outcome[0] === 'ok') return { status: 'ok' };
    if (outcome[0] === 'duplicate') { try { return { status: 'duplicate', result: JSON.parse(outcome[1]) }; } catch { throw invoiceError('invoice_corrupt'); } }
    if (outcome[0] === 'stale') return { status: 'stale' };
    throw invoiceError('invoice_conflict');
  };
  const operationIdOk = value => typeof value === 'string' && /^[a-zA-Z0-9-]{8,160}$/.test(value);

  const store = {
    read,
    async create(identity, { conversationId = null, operationId, prepare }, options = {}) {
      if (!operationIdOk(operationId) || typeof prepare !== 'function') throw invoiceError('invoice_invalid');
      const timestamp = now();
      const id = createHash('sha256').update(`${owner(identity)}:${operationId}:create`).digest('hex').slice(0, 32);
      const existing = await read(identity, id, options);
      if (existing) return { doc: existing, applied: [], conflicts: [], problems: [], duplicate: true };
      const base = createInvoiceDocument({ id, conversationId, invoiceNumber: generateInvoiceNumber(new Date(timestamp).toISOString().slice(0, 10)), now: timestamp });
      const prepared = await prepare(base);
      const outcome = prepared.doc || base;
      // A new invoice always commits (revision 1 at least), even if empty.
      const doc = outcome.revision === 0 ? { ...outcome, revision: 1 } : outcome;
      const result = { invoiceId: doc.id, revision: doc.revision };
      const committed = await commit(identity, -1, doc, { operationId, payload: { create: true, conversationId }, result }, options);
      if (committed.status === 'stale' || committed.status === 'duplicate') {
        const current = await read(identity, id, options);
        if (!current) throw invoiceError();
        return { doc: current, applied: [], conflicts: [], problems: [], duplicate: true };
      }
      return { doc, applied: prepared.applied || [], conflicts: prepared.conflicts || [], problems: prepared.problems || [] };
    },
    // Applies operations against baseRevision with per-path merging; retries a
    // stale compare-and-set by re-reading (paths others changed still conflict).
    async patch(identity, id, { baseRevision, ops, source = 'chat', operationId }, options = {}) {
      if (!operationIdOk(operationId)) throw invoiceError('invoice_invalid');
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const current = await read(identity, id, options);
        if (!current) throw invoiceError('invoice_not_found');
        if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 || baseRevision > current.revision) throw invoiceError('invoice_invalid');
        const outcome = applyInvoiceOperations(current, { baseRevision, ops, source, newLineId, now: now() });
        if (!outcome.doc) return { ...outcome, doc: current, doc0: true };
        const result = { invoiceId: id, revision: outcome.doc.revision };
        const committed = await commit(identity, current.revision, outcome.doc, { operationId, payload: { id, baseRevision, ops, source }, result }, options);
        if (committed.status === 'ok') return outcome;
        if (committed.status === 'duplicate') {
          const latest = await read(identity, id, options);
          return { doc: latest || outcome.doc, applied: [], conflicts: [], problems: [], duplicate: true };
        }
      }
      throw invoiceError('invoice_conflict');
    },
    async undo(identity, id, { operationId, source = null }, options = {}) {
      if (!operationIdOk(operationId)) throw invoiceError('invoice_invalid');
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const current = await read(identity, id, options);
        if (!current) throw invoiceError('invoice_not_found');
        const outcome = undoInvoiceChange(current, { now: now(), source });
        if (!outcome.doc) return { ...outcome, doc: current, doc0: true };
        const committed = await commit(identity, current.revision, outcome.doc, { operationId, payload: { id, undo: true, source },
          result: { invoiceId: id, revision: outcome.doc.revision } }, options);
        if (committed.status === 'ok') return outcome;
        if (committed.status === 'duplicate') return { doc: (await read(identity, id, options)) || outcome.doc, applied: [], conflicts: [], problems: [], duplicate: true };
      }
      throw invoiceError('invoice_conflict');
    },
    // Permanent: the invoice and its index entry go. Receipts expire on their own.
    async delete(identity, id, options = {}) {
      if (!isInvoiceDocumentId(id)) throw invoiceError('invoice_invalid');
      const account = owner(identity);
      const removed = await run(['EVAL', DELETE_INVOICE_SCRIPT, '2', docKey(account, id), indexKey(account), id], options);
      if (Number(removed) !== 1) throw invoiceError('invoice_not_found');
      return { deleted: true };
    },
    async list(identity, { conversationId = null, clientName = null, limit = 20 } = {}, options = {}) {
      const account = owner(identity);
      const raw = await run(['EVAL', LIST_INDEX_SCRIPT, '1', indexKey(account)], options);
      const entries = [];
      if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) {
        try { const entry = JSON.parse(raw[i + 1]); if (entry && isInvoiceDocumentId(entry.id)) entries.push(entry); } catch { /* skip */ }
      } else if (raw && typeof raw === 'object') {
        for (const value of Object.values(raw)) { try { const entry = JSON.parse(value); if (entry && isInvoiceDocumentId(entry.id)) entries.push(entry); } catch { /* skip */ } }
      }
      entries.sort((a, b) => b.updatedAt - a.updatedAt);
      if (entries.length > MAX_INDEX_ENTRIES) {
        const stale = entries.slice(MAX_INDEX_ENTRIES).map(entry => entry.id);
        try { await run(['EVAL', PRUNE_INDEX_SCRIPT, '1', indexKey(account), ...stale], options); } catch { /* best effort */ }
      }
      const name = clientName?.trim().toLowerCase();
      return entries.slice(0, MAX_INDEX_ENTRIES)
        .filter(entry => !conversationId || entry.conversationId === conversationId)
        .filter(entry => !name || (entry.clientName || '').toLowerCase().includes(name))
        .slice(0, Math.max(1, Math.min(limit, 50)));
    },
  };
  return store;
}

module.exports = { createMetabloomInvoiceStore, invoiceError, isInvoiceError, INVOICE_ERROR_STATUSES, INVOICE_TTL_SECONDS,
  READ_INVOICE_SCRIPT, COMMIT_INVOICE_SCRIPT, LIST_INDEX_SCRIPT, DELETE_INVOICE_SCRIPT };

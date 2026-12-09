// Invoice documents (v2): one invoice that chat and the private editor both
// edit. Data-only and shared by the server store, the chat tools, the chat card
// and the private editor binding. Money is always calculated by invoiceCore.
//
// Every change is a list of path operations applied against the revision the
// writer last saw. An operation conflicts only when someone else changed that
// same path since then, so chat and the page can edit different values at once.
const { calculateInvoice, formatInvoiceMoney } = require('./invoiceCore');
const { INVOICE_FIELDS, INVOICE_LINE_FIELDS, emptyInvoiceChatFields, normalizeInvoiceChatValue,
  invoiceDraftView } = require('../components/metabloomInvoiceDraft');

const INVOICE_DOCUMENT_VERSION = 2;
const MAX_DOCUMENT_LINES = 100;
const MAX_DOCUMENT_BYTES = 240000;
const MAX_UNDO_ENTRIES = 20;
const MAX_UNDO_BYTES = 48000;
const MAX_OPS = 400;
const DOCUMENT_FIELDS = Object.freeze(Object.keys(INVOICE_FIELDS));
const LINE_FIELDS = Object.freeze(Object.keys(INVOICE_LINE_FIELDS));
const SOURCES = Object.freeze(['chat', 'editor', 'default', 'profile:client', 'profile:sender']);
const DOCUMENT_KEYS = ['version', 'id', 'conversationId', 'revision', 'createdAt', 'updatedAt', 'senderProfileId',
  'clientProfileId', 'fields', 'lines', 'provenance', 'fieldRevisions', 'undo'];
const LINE_KEYS = ['id', ...LINE_FIELDS];

const isInvoiceDocumentId = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const isInvoiceLineId = value => typeof value === 'string' && /^[a-f0-9]{16}$/.test(value);
const isProfileId = value => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const isThreadId = value => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exact = (value, keys) => plain(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const integer = (value, minimum, maximum) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = value => JSON.parse(JSON.stringify(value));
// UTF-8 length without TextEncoder (absent in some test environments).
const bytes = value => { let total = 0; for (const char of JSON.stringify(value)) { const code = char.codePointAt(0);
  total += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4; } return total; };
const emptyLine = id => ({ id, date: null, description: null, qty: null, cost: null, discount: '0', gst: null, pst: null });
const validValue = (field, value, line) => { try { normalizeInvoiceChatValue(field, value, line); return true; } catch { return false; } };

function createInvoiceDocument({ id, conversationId = null, invoiceNumber, now = Date.now() }) {
  const fields = { ...emptyInvoiceChatFields(), invoiceNumber };
  return { version: INVOICE_DOCUMENT_VERSION, id, conversationId, revision: 0, createdAt: now, updatedAt: now,
    senderProfileId: null, clientProfileId: null, fields, lines: [], provenance: { 'fields.invoiceNumber': 'default' },
    fieldRevisions: {}, undo: [] };
}

const validPath = (path, lineIds) => {
  if (typeof path !== 'string' || path.length > 64) return false;
  const [kind, name, field, extra] = path.split('.');
  if (extra !== undefined) return false;
  if (kind === 'fields') return field === undefined && DOCUMENT_FIELDS.includes(name);
  if (kind === 'lines') return lineIds.has(name) && (field === undefined || LINE_FIELDS.includes(field));
  return false;
};

function parseInvoiceDocument(value) {
  try {
    if (!exact(value, DOCUMENT_KEYS) || value.version !== INVOICE_DOCUMENT_VERSION || !isInvoiceDocumentId(value.id)
      || (value.conversationId !== null && !isThreadId(value.conversationId)) || !integer(value.revision, 0, Number.MAX_SAFE_INTEGER - 1)
      || !integer(value.createdAt, 1, 253402300799999) || !integer(value.updatedAt, value.createdAt, 253402300799999)
      || (value.senderProfileId !== null && !isProfileId(value.senderProfileId))
      || (value.clientProfileId !== null && !isProfileId(value.clientProfileId))
      || !exact(value.fields, DOCUMENT_FIELDS) || !Array.isArray(value.lines) || value.lines.length > MAX_DOCUMENT_LINES
      || !plain(value.provenance) || !plain(value.fieldRevisions) || !Array.isArray(value.undo) || value.undo.length > MAX_UNDO_ENTRIES) return null;
    for (const field of DOCUMENT_FIELDS) if (!validValue(field, value.fields[field], false)) return null;
    const ids = new Set();
    for (const line of value.lines) {
      if (!exact(line, LINE_KEYS) || !isInvoiceLineId(line.id) || ids.has(line.id)) return null;
      ids.add(line.id);
      for (const field of LINE_FIELDS) if (line[field] !== null && !validValue(field, line[field], true)) return null;
    }
    for (const [path, source] of Object.entries(value.provenance)) if (!validPath(path, ids) || !SOURCES.includes(source)) return null;
    for (const [path, revision] of Object.entries(value.fieldRevisions)) {
      if (!validPath(path, ids) || !integer(revision, 1, value.revision)) return null;
    }
    for (const entry of value.undo) {
      if (!exact(entry, ['revision', 'source', 'patches']) || !integer(entry.revision, 1, value.revision)
        || !['chat', 'editor'].includes(entry.source) || !Array.isArray(entry.patches) || !entry.patches.length) return null;
      for (const patch of entry.patches) {
        if (!plain(patch) || typeof patch.path !== 'string' || patch.path.length > 64 || !Object.hasOwn(patch, 'before')
          || !Object.hasOwn(patch, 'after') || (Object.hasOwn(patch, 'index') && !integer(patch.index, 0, MAX_DOCUMENT_LINES))
          || Object.keys(patch).some(key => !['path', 'before', 'after', 'index'].includes(key))) return null;
      }
    }
    if (bytes(value) > MAX_DOCUMENT_BYTES || bytes(value.undo) > MAX_UNDO_BYTES * 2) return null;
    return copy(value);
  } catch { return null; }
}

// Labels for diffs and model summaries: "Due date", "Item 2 quantity".
const FIELD_LABELS = Object.freeze(Object.fromEntries(Object.entries(INVOICE_FIELDS)
  .map(([field, rule]) => [field, rule.label.replace(/ \((?:YYYY-MM-DD|CAD or USD)\)$/, '')])));
const LINE_LABELS = Object.freeze({ date: 'service date', description: 'description', qty: 'quantity', cost: 'unit price',
  discount: 'discount %', gst: 'GST', pst: 'PST' });
function labelFor(doc, path) {
  const [kind, name, field] = path.split('.');
  if (kind === 'fields') return FIELD_LABELS[name] || name;
  const index = doc.lines.findIndex(line => line.id === name);
  const item = index >= 0 ? `Item ${index + 1}` : 'Removed item';
  return field ? `${item} ${LINE_LABELS[field]}` : item;
}
const readPath = (doc, path) => {
  const [kind, name, field] = path.split('.');
  if (kind === 'fields') return doc.fields[name];
  const line = doc.lines.find(candidate => candidate.id === name);
  if (!line) return null;
  return field ? line[field] : { ...line };
};
const forgetLine = (doc, id) => {
  for (const map of [doc.provenance, doc.fieldRevisions]) {
    for (const key of Object.keys(map)) if (key === `lines.${id}` || key.startsWith(`lines.${id}.`)) delete map[key];
  }
};
const lineChangedSince = (doc, id, baseRevision) => Object.entries(doc.fieldRevisions)
  .some(([key, revision]) => (key === `lines.${id}` || key.startsWith(`lines.${id}.`)) && revision > baseRevision);

const problem = (path, code, hint) => ({ path: String(path || '').slice(0, 64), code, hint });
const HINTS = Object.freeze({
  path_invalid: 'Use fields.<name>, lines.<id>.<field>, lines.<id> (value null removes it) or lines.+ (add).',
  value_invalid: 'Use the documented format: dates YYYY-MM-DD, decimals as strings like "95" or "1.5", currency CAD or USD, GST/PST true or false.',
  line_missing: 'That line id is not on the invoice. Use an id from the current invoice.',
  line_limit: `Invoices hold at most ${MAX_DOCUMENT_LINES} lines.`,
  amount_limit: 'The combined amounts exceed the supported limits. Check quantities and prices.',
  required: 'This field is required and cannot be cleared.',
});

// Applies operations. Returns { doc, applied, conflicts, problems }; doc is
// null when nothing could be applied. Operations: { path, value, source? }
// with path fields.<name>, lines.<id>.<field>, lines.<id> (value null removes)
// or lines.+ (value: partial line, optional index); profiles.sender/client.
function applyInvoiceOperations(document, { baseRevision, ops, source = 'chat', newLineId, now = Date.now(), undo = true } = {}) {
  const doc = copy(document);
  const applied = [], conflicts = [], problems = [], patches = [];
  const addedNow = new Set();
  if (!Array.isArray(ops) || ops.length > MAX_OPS || !integer(baseRevision, 0, doc.revision)) {
    return { doc: null, applied, conflicts, problems: [problem('', 'path_invalid', 'Send at most 400 operations against the current revision.')] };
  }
  const revision = doc.revision + 1;
  const touch = (path, before, after, opSource, index) => {
    doc.fieldRevisions[path] = revision;
    if (after !== null && opSource) doc.provenance[path] = opSource;
    else delete doc.provenance[path];
    patches.push({ path, before, after, ...(index === undefined ? {} : { index }) });
  };
  for (const op of ops) {
    const opSource = SOURCES.includes(op?.source) ? op.source : source;
    // Host-computed operations (profile defaults) are based on the current revision.
    const opBase = integer(op?.baseRevision, 0, doc.revision) ? op.baseRevision : baseRevision;
    if (!plain(op) || typeof op.path !== 'string' || !Object.hasOwn(op, 'value')) { problems.push(problem(op?.path, 'path_invalid', HINTS.path_invalid)); continue; }
    const [kind, name, field, extra] = op.path.split('.');
    if (extra !== undefined) { problems.push(problem(op.path, 'path_invalid', HINTS.path_invalid)); continue; }
    if (kind === 'profiles' && ['sender', 'client'].includes(name) && field === undefined) {
      if (op.value !== null && !isProfileId(op.value)) { problems.push(problem(op.path, 'value_invalid', 'Use a profile id or null.')); continue; }
      doc[name === 'sender' ? 'senderProfileId' : 'clientProfileId'] = op.value;
      continue;
    }
    if (kind === 'fields' && DOCUMENT_FIELDS.includes(name) && field === undefined) {
      const before = doc.fields[name];
      let value = op.value === '' && (INVOICE_FIELDS[name].required || ['gstRate', 'pstRate'].includes(name)) ? null : op.value;
      if (typeof value === 'string') value = value.trim();
      if (!validValue(name, value, false)) { problems.push(problem(op.path, INVOICE_FIELDS[name].required && !value ? 'required' : 'value_invalid', HINTS[INVOICE_FIELDS[name].required && !value ? 'required' : 'value_invalid'])); continue; }
      if (same(before, value)) continue;
      if ((doc.fieldRevisions[op.path] || 0) > opBase) { conflicts.push({ path: op.path, label: labelFor(doc, op.path), current: before, proposed: value }); continue; }
      doc.fields[name] = value;
      touch(op.path, before, value, opSource);
      continue;
    }
    if (kind === 'lines' && name === '+' && field === undefined) {
      if (doc.lines.length >= MAX_DOCUMENT_LINES) { problems.push(problem(op.path, 'line_limit', HINTS.line_limit)); continue; }
      const value = plain(op.value) ? op.value : null;
      const id = value && isInvoiceLineId(value.id) && !doc.lines.some(line => line.id === value.id) ? value.id : newLineId?.();
      if (!value || !isInvoiceLineId(id) || doc.lines.some(line => line.id === id)
        || Object.keys(value).some(key => !['id', 'index', ...LINE_FIELDS].includes(key))) { problems.push(problem(op.path, 'value_invalid', HINTS.value_invalid)); continue; }
      const line = emptyLine(id);
      let bad = false;
      for (const key of LINE_FIELDS) {
        if (!Object.hasOwn(value, key)) continue;
        let item = value[key] === '' ? (key === 'discount' ? '0' : null) : value[key];
        if (typeof item === 'string') item = item.trim();
        if (item !== null && !validValue(key, item, true)) { bad = true; problems.push(problem(`lines.+.${key}`, 'value_invalid', HINTS.value_invalid)); break; }
        line[key] = item;
      }
      if (bad) continue;
      const index = integer(value.index, 0, doc.lines.length) ? value.index : doc.lines.length;
      doc.lines.splice(index, 0, line);
      touch(`lines.${id}`, null, { ...line }, opSource, index);
      for (const key of LINE_FIELDS) if (line[key] !== null && !(key === 'discount' && line[key] === '0' && !Object.hasOwn(value, key))) {
        doc.fieldRevisions[`lines.${id}.${key}`] = revision; doc.provenance[`lines.${id}.${key}`] = opSource;
      }
      applied.push({ path: `lines.${id}`, kind: 'add', before: null, after: { ...line } });
      addedNow.add(id);
      continue;
    }
    if (kind === 'lines' && isInvoiceLineId(name)) {
      const index = doc.lines.findIndex(line => line.id === name);
      if (index < 0) { problems.push(problem(op.path, 'line_missing', HINTS.line_missing)); continue; }
      if (field === undefined) {
        if (op.value !== null) { problems.push(problem(op.path, 'path_invalid', 'To remove a line send value null; to change it use lines.<id>.<field>.')); continue; }
        if (lineChangedSince(doc, name, opBase)) { conflicts.push({ path: op.path, label: labelFor(doc, op.path), current: { ...doc.lines[index] }, proposed: null }); continue; }
        const before = { ...doc.lines[index] };
        applied.push({ path: op.path, kind: 'remove', label: labelFor(doc, op.path), before, after: null });
        doc.lines.splice(index, 1);
        forgetLine(doc, name);
        patches.push({ path: op.path, before, after: null, index });
        doc.fieldRevisions[op.path] = revision;
        continue;
      }
      if (!LINE_FIELDS.includes(field)) { problems.push(problem(op.path, 'path_invalid', HINTS.path_invalid)); continue; }
      let value = op.value === '' ? (field === 'discount' ? '0' : null) : op.value;
      if (typeof value === 'string') value = value.trim();
      if (value !== null && !validValue(field, value, true)) { problems.push(problem(op.path, 'value_invalid', HINTS.value_invalid)); continue; }
      const before = doc.lines[index][field];
      if (same(before, value)) continue;
      if ((doc.fieldRevisions[op.path] || 0) > opBase) { conflicts.push({ path: op.path, label: labelFor(doc, op.path), current: before, proposed: value }); continue; }
      doc.lines[index][field] = value;
      touch(op.path, before, value, opSource);
      continue;
    }
    problems.push(problem(op.path, 'path_invalid', HINTS.path_invalid));
  }
  // Label field changes against the final line order.
  for (const patch of patches) {
    if (patch.index !== undefined || (patch.after === null && patch.path.split('.').length === 2)) continue;
    // Defaults filled into a line added in this same change belong to its "added" entry.
    if (addedNow.has(patch.path.split('.')[1])) continue;
    applied.push({ path: patch.path, kind: 'change', before: patch.before, after: patch.after });
  }
  const labelled = applied.map(entry => ({ ...entry, label: entry.label || labelFor(doc, entry.path) }));
  if (!patches.length && document.senderProfileId === doc.senderProfileId && document.clientProfileId === doc.clientProfileId) {
    return { doc: null, applied: [], conflicts, problems };
  }
  // Never commit an invoice whose combined amounts overflow the engine.
  if (doc.lines.length && doc.lines.every(line => line.qty && line.cost && typeof line.gst === 'boolean' && typeof line.pst === 'boolean')) {
    try {
      calculateInvoice({ ...doc.fields, gstRate: doc.fields.gstRate || '0', pstRate: doc.fields.pstRate || '0',
        items: doc.lines.map(line => ({ ...line, discount: line.discount || '0' })) });
    } catch { return { doc: null, applied: [], conflicts, problems: [...problems, problem('', 'amount_limit', HINTS.amount_limit)] }; }
  }
  if (patches.length) doc.revision = revision;
  doc.updatedAt = Math.max(now, doc.createdAt);
  if (undo && patches.length) {
    doc.undo.push({ revision: doc.revision, source: source === 'editor' ? 'editor' : 'chat', patches });
    while (doc.undo.length > MAX_UNDO_ENTRIES || bytes(doc.undo) > MAX_UNDO_BYTES) doc.undo.shift();
  }
  if (bytes(doc) > MAX_DOCUMENT_BYTES) return { doc: null, applied: [], conflicts, problems: [...problems, problem('', 'line_limit', 'The invoice is too large. Shorten descriptions or notes.')] };
  return { doc, applied: labelled, conflicts, problems };
}

// Undoes the most recent change (optionally only one made by a given source).
// A path edited since then keeps its newer value and is reported as a conflict.
function undoInvoiceChange(document, { now = Date.now(), source = null } = {}) {
  const doc = copy(document);
  let position = doc.undo.length - 1;
  if (source) while (position >= 0 && doc.undo[position].source !== source) position -= 1;
  if (position < 0) return { doc: null, applied: [], conflicts: [], problems: [problem('', 'nothing_to_undo', 'There is no change to undo.')] };
  const entry = doc.undo[position];
  const revision = doc.revision + 1, applied = [];
  // Revert newest-first, checking each value still holds what the change set.
  for (const patch of [...entry.patches].reverse()) {
    const current = readPath(doc, patch.path);
    if (!same(current, patch.after)) {
      return { doc: null, applied: [], conflicts: [{ path: patch.path, label: labelFor(document, patch.path), current, proposed: patch.before }],
        problems: [problem('', 'undo_conflict', 'Those values were edited after that change, so the newer edits were kept.')] };
    }
    const [, name, field] = patch.path.split('.');
    if (patch.path.startsWith('fields.')) doc.fields[name] = patch.before;
    else if (field) { const line = doc.lines.find(candidate => candidate.id === name); if (line) line[field] = patch.before; }
    else if (patch.before === null) { doc.lines = doc.lines.filter(line => line.id !== name); forgetLine(doc, name); }
    else doc.lines.splice(Math.min(patch.index ?? doc.lines.length, doc.lines.length), 0, { ...patch.before });
    if (doc.lines.some(line => line.id === name) || patch.path.startsWith('fields.') || patch.before !== null) doc.fieldRevisions[patch.path] = revision;
    applied.push({ path: patch.path, kind: 'undo', before: patch.after, after: patch.before });
  }
  doc.undo.splice(position, 1);
  doc.revision = revision; doc.updatedAt = Math.max(now, doc.createdAt);
  return { doc, applied: applied.map(entry => ({ ...entry, label: labelFor(doc, entry.path) })), conflicts: [], problems: [] };
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------
function invoiceDocumentView(doc) {
  const view = invoiceDraftView({ revision: doc.revision, fields: doc.fields, items: doc.lines });
  return { missing: view.missing, ready: view.ready, calculation: view.calculation };
}
const centsText = cents => (cents / 100).toFixed(2);

// Compact, model-facing summary. Money is the engine's, as plain decimals.
function summarizeInvoiceDocument(doc) {
  const view = invoiceDocumentView(doc);
  const currency = doc.fields.currency || 'CAD';
  let partial = null;
  if (!view.calculation && doc.lines.some(line => line.qty && line.cost)) {
    // Totals of the lines whose amounts are known, so chat can talk about them.
    const known = doc.lines.filter(line => line.qty && line.cost);
    try {
      partial = calculateInvoice({ ...doc.fields, gstRate: doc.fields.gstRate || '0', pstRate: doc.fields.pstRate || '0',
        items: known.map(line => ({ ...line, discount: line.discount || '0', gst: line.gst === true, pst: line.pst === true })) });
    } catch { partial = null; }
  }
  const calc = view.calculation || partial;
  const lineTotal = id => {
    if (!calc) return null;
    const pool = view.calculation ? doc.lines : doc.lines.filter(line => line.qty && line.cost);
    const index = pool.findIndex(line => line.id === id);
    return index >= 0 ? centsText(calc.lines[index].total) : null;
  };
  return {
    invoiceId: doc.id, revision: doc.revision, invoiceNumber: doc.fields.invoiceNumber,
    from: doc.fields.companyName, billTo: doc.fields.clientName, invoiceDate: doc.fields.invoiceDate, dueDate: doc.fields.dueDate || null,
    currency: doc.fields.currency, gstRate: doc.fields.gstRate, pstRate: doc.fields.pstRate,
    fields: doc.fields,
    lines: doc.lines.map((line, index) => ({ item: index + 1, ...line, lineTotal: lineTotal(line.id) })),
    totals: calc ? { subtotal: centsText(calc.net), gst: centsText(calc.gst), pst: centsText(calc.pst), total: centsText(calc.total),
      formattedTotal: formatInvoiceMoney(calc.total, currency), complete: Boolean(view.calculation) } : null,
    missing: view.missing.slice(0, 20), ready: view.ready,
  };
}

// The editor's invoice shape (no logo: logos stay on the device).
function documentToEditorInvoice(doc, logoDataUrl = '') {
  return { version: 1, ...Object.fromEntries(DOCUMENT_FIELDS.map(field => [field, doc.fields[field] ?? ''])), logoDataUrl,
    items: doc.lines.map(line => ({ date: line.date ?? '', description: line.description ?? '', qty: line.qty ?? '', cost: line.cost ?? '',
      discount: line.discount ?? '0', gst: line.gst, pst: line.pst })) };
}
const editorFieldValue = (field, value) => (value === '' && (INVOICE_FIELDS[field].required || ['gstRate', 'pstRate'].includes(field)) ? null : value);
const editorLineValue = (field, value) => (value === '' ? (field === 'discount' ? '0' : null) : value === undefined ? null : value);

// Operations that turn the editor's previous state into its current state.
function editorOperations(previous, previousIds, next, nextIds) {
  const ops = [];
  for (const field of DOCUMENT_FIELDS) {
    if (previous[field] !== next[field]) ops.push({ path: `fields.${field}`, value: editorFieldValue(field, next[field] ?? '') });
  }
  const before = new Map(previousIds.map((id, index) => [id, previous.items[index]]));
  const after = new Set(nextIds);
  for (const id of previousIds) if (!after.has(id)) ops.push({ path: `lines.${id}`, value: null });
  nextIds.forEach((id, index) => {
    const item = next.items[index];
    if (!before.has(id)) {
      ops.push({ path: 'lines.+', value: { id, index, ...Object.fromEntries(LINE_FIELDS.map(field => [field, editorLineValue(field, item[field])])) } });
      return;
    }
    const old = before.get(id);
    for (const field of LINE_FIELDS) if (!same(old[field], item[field])) ops.push({ path: `lines.${id}.${field}`, value: editorLineValue(field, item[field]) });
  });
  return ops;
}


// Applies document operations to the editor's invoice and line ids (used to
// bring remote changes into the editor without touching local-only edits).
function applyEditorOperations(invoice, ids, ops) {
  const next = { ...invoice, items: invoice.items.map(item => ({ ...item })) };
  const nextIds = [...ids];
  const toEditor = (field, value) => (value === null && !['gst', 'pst'].includes(field) ? (field === 'discount' ? '0' : '') : value);
  for (const op of ops) {
    const [kind, name, field] = op.path.split('.');
    if (kind === 'fields' && DOCUMENT_FIELDS.includes(name)) { next[name] = op.value === null ? '' : op.value; continue; }
    if (kind !== 'lines') continue;
    if (name === '+') {
      const value = op.value || {};
      if (!isInvoiceLineId(value.id) || nextIds.includes(value.id)) continue;
      const item = Object.fromEntries(LINE_FIELDS.map(key => [key, toEditor(key, value[key] ?? null)]));
      const index = Number.isInteger(value.index) ? Math.min(Math.max(value.index, 0), next.items.length) : next.items.length;
      next.items.splice(index, 0, item); nextIds.splice(index, 0, value.id);
      continue;
    }
    const index = nextIds.indexOf(name);
    if (index < 0) continue;
    if (field === undefined) { if (op.value === null) { next.items.splice(index, 1); nextIds.splice(index, 1); } continue; }
    if (LINE_FIELDS.includes(field)) next.items[index][field] = toEditor(field, op.value);
  }
  return { invoice: next, ids: nextIds };
}

// ---------------------------------------------------------------------------
// Chat card: a snapshot of one committed revision plus what this turn changed.
// ---------------------------------------------------------------------------
const MAX_CARD_BYTES = 120000;
const CARD_KEYS = ['version', 'invoiceId', 'revision', 'action', 'fields', 'lines', 'provenance', 'diff', 'missing', 'totals', 'currency', 'conflicts', 'canUndo'];
const ACTIONS = ['created', 'updated', 'undone', 'viewed'];
const shortValue = value => value === null || value === undefined ? null : typeof value === 'boolean' ? value
  : typeof value === 'string' ? value.slice(0, 200) : plain(value) ? (value.description || 'line').toString().slice(0, 200) : null;

function buildInvoiceCard(doc, { action = 'updated', applied = [], conflicts = [] } = {}) {
  const view = invoiceDocumentView(doc);
  const summary = summarizeInvoiceDocument(doc);
  const card = {
    version: 1, invoiceId: doc.id, revision: doc.revision, action, fields: { ...doc.fields },
    lines: doc.lines.map(line => ({ ...line, lineTotal: summary.lines.find(item => item.id === line.id)?.lineTotal ?? null })),
    provenance: Object.fromEntries(Object.entries(doc.provenance).filter(([, source]) => source !== 'chat' && source !== 'editor')),
    diff: applied.slice(0, 40).map(entry => ({ path: entry.path, label: String(entry.label || entry.path).slice(0, 80), kind: entry.kind,
      before: shortValue(entry.before), after: shortValue(entry.after) })),
    missing: view.missing.slice(0, 20),
    totals: summary.totals ? { subtotal: summary.totals.subtotal, gst: summary.totals.gst, pst: summary.totals.pst,
      total: summary.totals.total, complete: summary.totals.complete } : null,
    currency: ['CAD', 'USD'].includes(doc.fields.currency) ? doc.fields.currency : null,
    conflicts: conflicts.slice(0, 20).map(entry => ({ path: entry.path, label: String(entry.label || entry.path).slice(0, 80) })),
    canUndo: doc.undo.length > 0,
  };
  return parseInvoiceCard(card);
}

const cardText = (value, max) => value === null || (typeof value === 'string' && value.length <= max);
const money = value => value === null || (typeof value === 'string' && /^\d{1,16}\.\d{2}$/.test(value));
function parseInvoiceCard(value) {
  try {
    if (!exact(value, CARD_KEYS) || value.version !== 1 || !isInvoiceDocumentId(value.invoiceId) || !integer(value.revision, 0, Number.MAX_SAFE_INTEGER - 1)
      || !ACTIONS.includes(value.action) || !exact(value.fields, DOCUMENT_FIELDS) || !Array.isArray(value.lines) || value.lines.length > MAX_DOCUMENT_LINES
      || !plain(value.provenance) || !Array.isArray(value.diff) || value.diff.length > 40 || !Array.isArray(value.missing) || value.missing.length > 20
      || !Array.isArray(value.conflicts) || value.conflicts.length > 20 || typeof value.canUndo !== 'boolean'
      || (value.currency !== null && !['CAD', 'USD'].includes(value.currency))) return null;
    for (const field of DOCUMENT_FIELDS) if (!validValue(field, value.fields[field], false)) return null;
    const ids = new Set();
    for (const line of value.lines) {
      if (!exact(line, [...LINE_KEYS, 'lineTotal']) || !isInvoiceLineId(line.id) || ids.has(line.id) || !money(line.lineTotal)) return null;
      ids.add(line.id);
      for (const field of LINE_FIELDS) if (line[field] !== null && !validValue(field, line[field], true)) return null;
    }
    for (const [path, source] of Object.entries(value.provenance)) if (!validPath(path, ids) || !SOURCES.includes(source)) return null;
    for (const entry of value.diff) {
      if (!exact(entry, ['path', 'label', 'kind', 'before', 'after']) || !cardText(entry.path, 64) || !cardText(entry.label, 80)
        || !['add', 'remove', 'change', 'undo'].includes(entry.kind)
        || ![entry.before, entry.after].every(item => item === null || typeof item === 'boolean' || cardText(item, 200))) return null;
    }
    if (value.missing.some(item => !cardText(item, 500) || item === null)) return null;
    if (value.conflicts.some(entry => !exact(entry, ['path', 'label']) || !cardText(entry.path, 64) || !cardText(entry.label, 80))) return null;
    if (value.totals !== null && (!exact(value.totals, ['subtotal', 'gst', 'pst', 'total', 'complete'])
      || !['subtotal', 'gst', 'pst', 'total'].every(key => money(value.totals[key])) || typeof value.totals.complete !== 'boolean')) return null;
    if (bytes(value) > MAX_CARD_BYTES) return null;
    return copy(value);
  } catch { return null; }
}

// Every amount a reply may state: the engine's numbers and the stored prices.
function invoiceAmountsOf(summary) {
  const amounts = new Set();
  const add = text => { if (typeof text === 'string' && /^\d+(?:\.\d+)?$/.test(text)) amounts.add(Math.round(Number(text) * 100)); };
  if (summary?.totals) for (const key of ['subtotal', 'gst', 'pst', 'total']) add(summary.totals[key]);
  for (const line of summary?.lines || []) { add(line.cost); add(line.lineTotal); }
  return amounts;
}

module.exports = {
  INVOICE_DOCUMENT_VERSION, MAX_DOCUMENT_LINES, MAX_OPS, DOCUMENT_FIELDS, LINE_FIELDS, SOURCES,
  isInvoiceDocumentId, isInvoiceLineId, createInvoiceDocument, parseInvoiceDocument, applyInvoiceOperations,
  undoInvoiceChange, invoiceDocumentView, summarizeInvoiceDocument, documentToEditorInvoice, editorOperations, applyEditorOperations,
  buildInvoiceCard, parseInvoiceCard, invoiceAmountsOf, labelFor,
};

const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { INVOICE_FIELDS } = require('../src/components/metabloomInvoiceDraft');
const { LINE_FIELDS, summarizeInvoiceDocument, buildInvoiceCard, applyInvoiceOperations, documentToEditorInvoice,
  editorOperations, isInvoiceDocumentId, isInvoiceLineId, invoiceAmountsOf } = require('../src/utils/invoiceDocument');
const { applyClientProfile, parseClientProfileInput, emptyClientProfileInput, PROFILE_INPUT_FIELDS } = require('../src/utils/invoiceClientProfiles');
const { applySenderProfile, parseSenderProfileInput, emptySenderProfileInput, SENDER_INPUT_FIELDS, defaultSenderProfile,
  senderProfileInputFromInvoice } = require('../src/utils/invoiceSenderProfiles');
const { createMetabloomInvoiceStore } = require('./metabloomInvoiceStore');
const { createInvoiceClientsStore, createInvoiceSendersStore } = require('./invoiceClientsStore');
const { getMetabloomSavedWorkDatabase } = require('./metabloomSavedWorkDatabase');
const { invoiceClientSeedsFor, invoiceSenderSeedsFor } = require('./invoiceClientSeeds');

// Native chat invoices (v2). The model resolves meaning (dates from the
// trusted clock, which line, which profile); the server validates every value,
// applies defaults from profiles and computes all money with invoiceCore.
// Each mutation commits to the account's invoice document and returns a card.
const isMetabloomInvoicesV2Enabled = (env = process.env) => !['0', 'false'].includes(env.METABLOOM_INVOICES_V2);
const MAX_INVOICE_MUTATIONS_PER_TURN = 3;
const HEADER_FIELDS = Object.keys(INVOICE_FIELDS);
const fail = (code, hint) => Object.assign(new Error(code), { code, ...(hint ? { hint } : {}) });
// Quantities, rates and dates have their own fields; a description that
// repeats them ("Travel — 1 hour", "Diagnostics (6 hrs @ $95/hr)") goes stale
// when they change. Only a trailing restatement is removed.
const UNIT = '(?:hours?|hrs?|h|days?|weeks?|months?|units?|items?|pcs?|x)';
const DESCRIPTION_SUFFIX = new RegExp(`\\s*(?:[—–\\-:,]\\s*|\\(\\s*)(?:x\\s*)?\\d+(?:\\.\\d+)?\\s*${UNIT}\\b(?:\\s*(?:@|at|×|x)\\s*\\$?\\d+(?:\\.\\d+)?(?:\\s*\\/\\s*\\w+)?)?\\s*\\)?\\s*$`, 'i');
const cleanDescription = value => {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace(DESCRIPTION_SUFFIX, '').trim();
  return cleaned.length >= 2 ? cleaned : value.trim();
};

const nullable = schema => ({ anyOf: [schema, { type: 'null' }] });
const text = max => ({ type: 'string', maxLength: max });
const setSchema = { type: 'array', maxItems: HEADER_FIELDS.length, items: { type: 'object', additionalProperties: false,
  required: ['field', 'value'], properties: { field: { type: 'string', enum: HEADER_FIELDS }, value: nullable(text(1500)) } } };
const lineSchema = { type: 'array', maxItems: 25, items: { type: 'object', additionalProperties: false,
  required: ['op', 'id', 'date', 'description', 'qty', 'cost', 'discount', 'gst', 'pst', 'position', 'clear'], properties: {
    op: { type: 'string', enum: ['add', 'update', 'remove'] }, id: nullable(text(16)),
    date: nullable(text(10)), description: nullable(text(500)), qty: nullable(text(24)), cost: nullable(text(24)),
    discount: nullable(text(24)), gst: nullable({ type: 'boolean' }), pst: nullable({ type: 'boolean' }),
    position: nullable({ type: 'integer', minimum: 1, maximum: 100 }),
    clear: { type: 'array', maxItems: 7, items: { type: 'string', enum: ['date', 'description', 'qty', 'cost', 'discount', 'gst', 'pst'] } },
  } } };
const define = (name, description, properties) => ({ type: 'function', name, description, strict: true,
  parameters: { type: 'object', additionalProperties: false, properties, required: Object.keys(properties) } });
const invoiceId = { type: 'string', minLength: 32, maxLength: 32 };

const METABLOOM_INVOICE_V2_TOOLS = Object.freeze([
  define('list_invoices', 'List invoices: this chat\'s (scope "chat") or your account\'s recent ones (scope "recent"), optionally filtered by client name.', {
    scope: { type: 'string', enum: ['chat', 'recent'] }, client: nullable(text(120)) }),
  define('get_invoice', 'Read one invoice with its line ids, calculated totals and what is still missing.', { invoiceId }),
  define('create_invoice', 'Start a new invoice. The host fills sender details from the named or default sender profile, the client from a matching client profile (address, rate, terms, taxes, currency), the invoice date (today) and a number. Supply only what the user said; null means not stated. copyFrom duplicates an existing invoice\'s client and lines.', {
    client: nullable(text(120)), sender: nullable(text(120)), copyFrom: nullable(invoiceId), set: setSchema, lines: lineSchema }),
  define('update_invoice', 'Change an invoice: header fields (set), lines (add/update/remove by id), or switch client/sender profile by name. baseRevision is the revision you last saw. Lines: null fields in an update mean unchanged; list fields to blank in clear.', {
    invoiceId, baseRevision: { type: 'integer', minimum: 0 }, client: nullable(text(120)), sender: nullable(text(120)), set: setSchema, lines: lineSchema }),
  define('undo_invoice_change', 'Undo the most recent change to an invoice (from chat or the editor). Newer edits to the same values are kept.', { invoiceId }),
  define('delete_invoice', 'Permanently delete one saved invoice. Only when the user explicitly asks to delete that invoice and it is unambiguous which one; it cannot be undone. Never delete to "start over" on a change.', { invoiceId }),
  define('open_invoice_in_editor', 'Open an invoice in the invoice editor page so the user can review, print or save a PDF. Only when the user asks to open, view or print it.', { invoiceId }),
  define('list_invoice_profiles', 'List saved client or sender profiles, optionally filtered by name.', {
    kind: { type: 'string', enum: ['client', 'sender'] }, query: nullable(text(120)) }),
  define('save_invoice_profile', 'Create or update a saved client or sender profile when the user asks to save one. profile names an existing profile to update (null creates). fromInvoiceId prefills from an invoice. Client fields: name, contactName, email, phone, address, currency, rate, rateUnit (hour|day|week|month|item|project), gst, pst ("true"/"false"), paymentTermsDays, defaultDescription, invoiceNotes. Sender fields: label, companyName, email, phone, address, website, businessNumber, taxNumber, currency, gstRate, pstRate, invoiceNotes, isDefault ("true"/"false").', {
    kind: { type: 'string', enum: ['client', 'sender'] }, profile: nullable(text(120)), fromInvoiceId: nullable(invoiceId),
    values: { type: 'array', maxItems: 16, items: { type: 'object', additionalProperties: false, required: ['field', 'value'],
      properties: { field: text(40), value: nullable(text(1500)) } } } }),
]);

const METABLOOM_INVOICE_V2_PROMPT = 'Invoices are documents saved to the user\'s account and shown as a live card in chat; they work from any page. '
  + 'Use create_invoice to start one, update_invoice for any change, undo_invoice_change to revert, get_invoice to read one, list_invoices to find others, open_invoice_in_editor only when asked to open/view/print it, and list_invoice_profiles/save_invoice_profile for saved clients and senders. '
  + 'Understand natural requests ("invoice DY for 6 hours on the 4th", "make it 7", "no tax on the parts", "bill Kelowna Pump Works instead"). Resolve relative dates with the trusted clock and send YYYY-MM-DD. Decimal quantities, prices and percentages are strings like "6", "95", "1.5". '
  + 'Pass client and sender as the name the user used; the host matches saved profiles and applies their address, rate, payment terms, taxes and currency. Do not restate profile values yourself. '
  + 'Do not ask needless questions: a day without a month ("the 4th") is the most recent such date not after today, since work is billed after it happens; a name that matches one saved profile is that profile; leave sender null to use the default sender. '
  + 'Line descriptions name the work only ("Pump diagnostics"); never put the quantity, rate or date in the description, since those have their own fields and change. '
  + 'Target lines by their id from the current invoice. If a request could mean several lines or invoices, ask. Never invent a quantity, price or tax choice: leave it null and the host applies a saved rate or asks. '
  + 'Prefer one update_invoice call per request; you may make up to three invoice changes in a turn. The tool result is the committed invoice: when status is applied you may say it was updated. Read problems and conflicts: fix your own mistakes and retry once, explain conflicts (the user or the editor changed the same value) and ask. '
  + 'Afterwards answer briefly in your own words: what changed and anything still missing. State money only as returned by the tools (lineTotal, totals); never compute or invent amounts. The card shows the full invoice, so do not list every line. '
  + 'delete_invoice permanently deletes; use it only when the user explicitly asks to delete a specific invoice, and say which one you deleted. '
  + 'You cannot send, issue, email, mark paid, save to the device or print an invoice; the user prints or saves a PDF from the editor. Do not use calculate, create_visual, price books or boom requests for invoices.';

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------
const words = value => String(value || '').toLowerCase().replace(/[^a-z0-9\s&]/g, ' ').split(/\s+/).filter(Boolean);
function resolveProfile(profiles, query, nameOf) {
  if (!query) return { profile: null };
  const q = String(query).trim();
  const byId = profiles.find(profile => profile.id === q);
  if (byId) return { profile: byId };
  const lower = q.toLowerCase();
  const exactName = profiles.filter(profile => nameOf(profile).toLowerCase() === lower);
  if (exactName.length === 1) return { profile: exactName[0] };
  const prefix = profiles.filter(profile => nameOf(profile).toLowerCase().startsWith(lower));
  if (prefix.length === 1) return { profile: prefix[0] };
  const tokens = words(q).filter(token => !['inc', 'ltd', 'llc', 'corp', 'co', 'the'].includes(token));
  if (tokens.length) {
    const tokenMatches = profiles.filter(profile => { const name = words(nameOf(profile)); return tokens.every(token => name.some(word => word.startsWith(token))); });
    if (tokenMatches.length === 1) return { profile: tokenMatches[0] };
    if (tokenMatches.length > 1) return { ambiguous: tokenMatches.slice(0, 6).map(nameOf) };
  }
  if (prefix.length > 1) return { ambiguous: prefix.slice(0, 6).map(nameOf) };
  return { profile: null, unknown: true };
}

// The ops that apply a client or sender profile to a document, computed with
// the same pure apply rules the editor uses.
function profileOperations(doc, kind, profile, previous) {
  const before = documentToEditorInvoice(doc);
  const ids = doc.lines.map(line => line.id);
  const { invoice: after } = kind === 'client' ? applyClientProfile(before, profile, previous) : applySenderProfile(before, profile, previous);
  if (kind === 'client' && !profile.rate) {
    // An empty rate never clears a price the user gave.
    after.items = after.items.map((item, index) => ({ ...item, cost: before.items[index].cost }));
  }
  const ops = editorOperations(before, ids, after, ids).map(op => ({ ...op, source: kind === 'client' ? 'profile:client' : 'profile:sender', baseRevision: doc.revision }));
  ops.push({ path: kind === 'client' ? 'profiles.client' : 'profiles.sender', value: profile.id, baseRevision: doc.revision });
  return ops;
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------
function createInvoiceToolContext({ accountIdentity, conversationId, requestId, today, signal, invoiceStore, clientsStore, sendersStore, identity }) {
  const database = () => getMetabloomSavedWorkDatabase();
  const store = invoiceStore || createMetabloomInvoiceStore();
  const clients = clientsStore || createInvoiceClientsStore({ ...database(), seedProfiles: invoiceClientSeedsFor });
  const senders = sendersStore || createInvoiceSendersStore({ ...database(), seedProfiles: invoiceSenderSeedsFor });
  let clientList = null, senderList = null, mutations = 0, sequence = 0;
  const cards = [];
  const deleted = [];
  const amounts = new Set();
  const options = { signal };
  const loadClients = async () => { if (!clientList) clientList = (await clients.list(accountIdentity, options)).profiles; return clientList; };
  const loadSenders = async () => { if (!senderList) senderList = (await senders.list(accountIdentity, options)).profiles; return senderList; };
  const operationId = label => createHash('sha256').update(`${requestId}:invoice:${label}:${++sequence}`).digest('hex').slice(0, 48);
  const record = (doc, action, outcome) => {
    const summary = summarizeInvoiceDocument(doc);
    for (const amount of invoiceAmountsOf(summary)) amounts.add(amount);
    const card = buildInvoiceCard(doc, { action, applied: outcome?.applied || [], conflicts: outcome?.conflicts || [] });
    if (card) {
      const index = cards.findIndex(item => item.invoiceId === card.invoiceId);
      if (index >= 0) cards[index] = card; else cards.push(card);
    }
    return summary;
  };
  const profileOutcome = async (kind, query) => {
    if (!query) return { profile: null };
    // "my default sender", "me", "my studio": the default sender profile.
    if (kind === 'sender' && /^(?:(?:my|the|our)\s+)?(?:default|usual|own|me|myself|mine|studio|business|company)(?:\s+(?:sender|profile|studio|business|company|details))*$/i.test(query.trim())) {
      const profile = defaultSenderProfile(await loadSenders());
      return profile ? { profile } : { profile: null, unknown: true };
    }
    const list = kind === 'client' ? await loadClients() : await loadSenders();
    return resolveProfile(list, query, kind === 'client' ? profile => profile.name : profile => profile.label);
  };

  // Lines from the tool become operations. New lines take defaults in order:
  // service date = invoice date; price = the client profile's rate; taxes =
  // the client profile's choices, else this invoice's or the client's last
  // invoice's consistent choice. Unknowns stay unknown (and are asked for).
  const lineOperations = (doc, lines, { clientProfile, lastTaxes }) => {
    const ops = [], problems = [];
    const known = doc.lines;
    const consistent = tax => known.length && known.every(line => line[tax] === known[0][tax]) && typeof known[0][tax] === 'boolean' ? known[0][tax] : null;
    for (const line of lines || []) {
      if (line.op === 'add') {
        const id = randomBytes(8).toString('hex');
        const value = { id };
        for (const field of LINE_FIELDS) if (line[field] !== null && line[field] !== undefined) value[field] = typeof line[field] === 'string' ? line[field].trim() : line[field];
        if (value.description) value.description = cleanDescription(value.description);
        if (line.position) value.index = Math.min(line.position - 1, known.length);
        ops.push({ path: 'lines.+', value, source: 'chat' });
        const defaults = [];
        if (value.date === undefined && doc.fields.invoiceDate) defaults.push(['date', doc.fields.invoiceDate, 'default']);
        if (value.cost === undefined && clientProfile?.rate) defaults.push(['cost', clientProfile.rate, 'profile:client']);
        if (value.description === undefined && clientProfile?.defaultDescription) defaults.push(['description', clientProfile.defaultDescription, 'profile:client']);
        for (const tax of ['gst', 'pst']) {
          if (value[tax] !== undefined) continue;
          if (clientProfile) defaults.push([tax, clientProfile[tax], 'profile:client']);
          else if (consistent(tax) !== null) defaults.push([tax, consistent(tax), 'default']);
          else if (typeof lastTaxes?.[tax] === 'boolean') defaults.push([tax, lastTaxes[tax], 'default']);
        }
        for (const [field, item, source] of defaults) ops.push({ path: `lines.${id}.${field}`, value: item, source });
      } else if (line.op === 'update' || line.op === 'remove') {
        if (!isInvoiceLineId(line.id) || !known.some(item => item.id === line.id)) {
          problems.push({ path: `lines.${line.id || '?'}`, code: 'line_missing', hint: 'Use a line id from the current invoice (get_invoice lists them).' });
          continue;
        }
        if (line.op === 'remove') { ops.push({ path: `lines.${line.id}`, value: null }); continue; }
        for (const field of LINE_FIELDS) if (line[field] !== null && line[field] !== undefined) ops.push({ path: `lines.${line.id}.${field}`,
          value: field === 'description' ? cleanDescription(line[field]) : line[field] });
        for (const field of line.clear || []) ops.push({ path: `lines.${line.id}.${field}`, value: field === 'discount' ? '0' : null });
      }
    }
    return { ops, problems };
  };
  const headerOperations = set => (set || []).map(({ field, value }) => ({ path: `fields.${field}`, value: value === null ? '' : value }));
  const lastTaxesFor = async clientName => {
    if (!clientName) return null;
    try { return (await store.list(accountIdentity, { clientName, limit: 5 }, options)).find(entry => entry.lastTaxes)?.lastTaxes || null; }
    catch { return null; }
  };
  const result = (doc, outcome, status) => ({
    status, invoice: record(doc, status === 'created' ? 'created' : outcome?.applied?.some(entry => entry.kind === 'undo') ? 'undone' : 'updated', outcome),
    changed: (outcome?.applied || []).map(entry => ({ label: entry.label, before: entry.before, after: entry.after })).slice(0, 30),
    conflicts: (outcome?.conflicts || []).map(entry => ({ label: entry.label, current: entry.current, yours: entry.proposed })),
    problems: outcome?.problems || [],
  });
  const checkMutation = () => {
    if (mutations >= MAX_INVOICE_MUTATIONS_PER_TURN) throw fail('invoice_limit', `At most ${MAX_INVOICE_MUTATIONS_PER_TURN} invoice changes per reply. Tell the user what was done and offer to continue.`);
    mutations += 1;
  };

  async function execute(name, args) {
    if (name === 'list_invoices') {
      const entries = await store.list(accountIdentity, { conversationId: args.scope === 'chat' ? conversationId : null, clientName: args.client, limit: 20 }, options);
      return { status: 'complete', invoices: entries.map(entry => ({ invoiceId: entry.id, invoiceNumber: entry.invoiceNumber, client: entry.clientName,
        invoiceDate: entry.invoiceDate, total: entry.total, currency: entry.currency, items: entry.items || [],
        inThisChat: entry.conversationId === conversationId })) };
    }
    if (name === 'list_invoice_profiles') {
      const list = args.kind === 'client' ? await loadClients() : await loadSenders();
      const nameOf = args.kind === 'client' ? profile => profile.name : profile => profile.label;
      const matches = args.query ? list.filter(profile => words(nameOf(profile)).some(word => words(args.query).some(token => word.startsWith(token)))) : list;
      return { status: 'complete', profiles: matches.slice(0, 20).map(profile => args.kind === 'client'
        ? { id: profile.id, name: profile.name, rate: profile.rate || null, rateUnit: profile.rateUnit, currency: profile.currency,
          gst: profile.gst, pst: profile.pst, paymentTermsDays: profile.paymentTermsDays }
        : { id: profile.id, label: profile.label, companyName: profile.companyName, isDefault: profile.isDefault, currency: profile.currency,
          gstRate: profile.gstRate || null, pstRate: profile.pstRate || null }) };
    }
    if (name === 'get_invoice') {
      if (!isInvoiceDocumentId(args.invoiceId)) throw fail('invoice_invalid', 'Use an invoiceId from list_invoices or the invoices in context.');
      const doc = await store.read(accountIdentity, args.invoiceId, options);
      if (!doc) throw fail('invoice_not_found', 'That invoice does not exist or has expired. Use list_invoices.');
      return { status: 'complete', invoice: record(doc, 'viewed') };
    }
    if (name === 'open_invoice_in_editor') {
      if (!isInvoiceDocumentId(args.invoiceId)) throw fail('invoice_invalid', 'Use an invoiceId from the invoices in context.');
      const doc = await store.read(accountIdentity, args.invoiceId, options);
      if (!doc) throw fail('invoice_not_found', 'That invoice does not exist or has expired.');
      record(doc, 'viewed');
      return { status: 'requested', invoiceId: doc.id, note: 'The browser opens the editor and reports whether it opened. Do not claim it is open yet.', open: doc.id };
    }
    if (name === 'delete_invoice') {
      if (!isInvoiceDocumentId(args.invoiceId)) throw fail('invoice_invalid', 'Use an invoiceId from the invoices in context or list_invoices.');
      checkMutation();
      const doc = await store.read(accountIdentity, args.invoiceId, options);
      if (!doc) throw fail('invoice_not_found', 'That invoice does not exist or was already deleted.');
      await store.delete(accountIdentity, args.invoiceId, options);
      deleted.push(args.invoiceId);
      const index = cards.findIndex(card => card.invoiceId === args.invoiceId);
      if (index >= 0) cards.splice(index, 1);
      return { status: 'deleted', invoiceNumber: doc.fields.invoiceNumber, client: doc.fields.clientName };
    }
    if (name === 'undo_invoice_change') {
      if (!isInvoiceDocumentId(args.invoiceId)) throw fail('invoice_invalid', 'Use an invoiceId from the invoices in context.');
      checkMutation();
      const outcome = await store.undo(accountIdentity, args.invoiceId, { operationId: operationId('undo') }, options);
      return result(outcome.doc, outcome, outcome.doc0 ? (outcome.conflicts.length ? 'conflict' : 'nothing_to_undo') : 'applied');
    }
    if (name === 'create_invoice') {
      checkMutation();
      const problems = [];
      const [senderMatch, clientMatch] = await Promise.all([profileOutcome('sender', args.sender), profileOutcome('client', args.client)]);
      if (senderMatch.ambiguous) problems.push({ path: 'sender', code: 'profile_ambiguous', hint: `Several senders match: ${senderMatch.ambiguous.join(', ')}. Ask which one.` });
      if (clientMatch.ambiguous) problems.push({ path: 'client', code: 'profile_ambiguous', hint: `Several clients match: ${clientMatch.ambiguous.join(', ')}. Ask which one.` });
      if (senderMatch.unknown) problems.push({ path: 'sender', code: 'profile_unknown', hint: 'No saved sender matched that name, so the default sender was used. Mention it.' });
      const sender = senderMatch.profile || (!senderMatch.ambiguous ? defaultSenderProfile(await loadSenders()) : null);
      const clientProfile = clientMatch.profile || null;
      let source = null;
      if (args.copyFrom) {
        source = isInvoiceDocumentId(args.copyFrom) ? await store.read(accountIdentity, args.copyFrom, options) : null;
        if (!source) problems.push({ path: 'copyFrom', code: 'invoice_not_found', hint: 'That invoice could not be found; it was not copied.' });
      }
      const lastTaxes = clientProfile ? null : await lastTaxesFor(args.client);
      const created = await store.create(accountIdentity, { conversationId, operationId: operationId('create'), prepare: async base => {
        let doc = base; const applied = [], conflicts = [];
        const step = ops => {
          if (!ops.length) return;
          const outcome = applyInvoiceOperations(doc, { baseRevision: doc.revision, ops, source: 'chat', newLineId: () => randomBytes(8).toString('hex'), undo: false });
          problems.push(...outcome.problems); conflicts.push(...outcome.conflicts);
          if (outcome.doc) { doc = outcome.doc; applied.push(...outcome.applied); }
        };
        if (sender) step(profileOperations(doc, 'sender', sender, null));
        step([{ path: 'fields.invoiceDate', value: today, source: 'default' }]);
        if (source) {
          // Copy the client and lines, not the number, dates or notes' history.
          step(['clientName', 'clientAddress', 'currency', 'description', 'notes', 'gstRate', 'pstRate']
            .filter(field => source.fields[field]).map(field => ({ path: `fields.${field}`, value: source.fields[field], source: 'default' })));
          step(source.lines.map(line => ({ path: 'lines.+', value: { ...Object.fromEntries(LINE_FIELDS.map(field => [field, line[field]])), id: randomBytes(8).toString('hex'), date: today }, source: 'default' })));
        }
        if (clientProfile) step(profileOperations(doc, 'client', clientProfile, null));
        else if (args.client && !clientMatch.ambiguous) step([{ path: 'fields.clientName', value: args.client, source: 'chat' }]);
        if (!doc.fields.currency) step([{ path: 'fields.currency', value: sender?.currency || 'CAD', source: 'default' }]);
        const rateDefaults = [];
        if (doc.fields.gstRate === null) rateDefaults.push({ path: 'fields.gstRate', value: '5', source: 'default' });
        if (doc.fields.pstRate === null) rateDefaults.push({ path: 'fields.pstRate', value: '7', source: 'default' });
        step(rateDefaults);
        step(headerOperations(args.set));
        const lines = lineOperations(doc, (args.lines || []).filter(line => line.op === 'add'), { clientProfile, lastTaxes });
        problems.push(...lines.problems);
        step(lines.ops);
        return { doc: { ...doc, undo: [] }, applied, conflicts, problems };
      } }, options);
      if (created.duplicate) return result(created.doc, null, 'created');
      return result(created.doc, { applied: created.applied, conflicts: created.conflicts, problems }, 'created');
    }
    if (name === 'update_invoice') {
      if (!isInvoiceDocumentId(args.invoiceId)) throw fail('invoice_invalid', 'Use an invoiceId from the invoices in context.');
      checkMutation();
      const current = await store.read(accountIdentity, args.invoiceId, options);
      if (!current) throw fail('invoice_not_found', 'That invoice does not exist or has expired.');
      const problems = [];
      const [senderMatch, clientMatch] = await Promise.all([profileOutcome('sender', args.sender), profileOutcome('client', args.client)]);
      for (const [kind, match] of [['sender', senderMatch], ['client', clientMatch]]) {
        if (match.ambiguous) problems.push({ path: kind, code: 'profile_ambiguous', hint: `Several ${kind}s match: ${match.ambiguous.join(', ')}. Ask which one.` });
        if (match.unknown && kind === 'sender') problems.push({ path: kind, code: 'profile_unknown', hint: 'No saved sender matches. Ask, or set the company fields directly.' });
      }
      let working = current;
      const ops = [];
      const previousClient = current.clientProfileId ? (await loadClients()).find(profile => profile.id === current.clientProfileId) || null : null;
      const previousSender = current.senderProfileId ? (await loadSenders()).find(profile => profile.id === current.senderProfileId) || null : null;
      if (senderMatch.profile) ops.push(...profileOperations(working, 'sender', senderMatch.profile, previousSender));
      if (clientMatch.profile) ops.push(...profileOperations(working, 'client', clientMatch.profile, previousClient));
      else if (args.client && clientMatch.unknown) ops.push({ path: 'fields.clientName', value: args.client }, { path: 'profiles.client', value: null, baseRevision: current.revision });
      ops.push(...headerOperations(args.set));
      const activeClient = clientMatch.profile || previousClient;
      const lines = lineOperations(working, args.lines, { clientProfile: activeClient,
        lastTaxes: activeClient ? null : await lastTaxesFor(working.fields.clientName) });
      problems.push(...lines.problems);
      ops.push(...lines.ops);
      if (!ops.length) return { status: problems.length ? 'invalid' : 'unchanged', invoice: record(working, 'viewed'), changed: [], conflicts: [], problems };
      const outcome = await store.patch(accountIdentity, args.invoiceId, { baseRevision: Math.min(args.baseRevision, current.revision), ops, source: 'chat',
        operationId: operationId('update') }, options);
      const merged = { ...outcome, problems: [...problems, ...(outcome.problems || [])] };
      const status = outcome.doc0 ? (outcome.conflicts?.length ? 'conflict' : 'invalid') : outcome.conflicts?.length || merged.problems.length ? 'partial' : 'applied';
      return result(outcome.doc, merged, status);
    }
    if (name === 'save_invoice_profile') {
      checkMutation();
      const kind = args.kind;
      const list = kind === 'client' ? await loadClients() : await loadSenders();
      const match = args.profile ? resolveProfile(list, args.profile, kind === 'client' ? profile => profile.name : profile => profile.label) : { profile: null };
      if (match.ambiguous) return { status: 'invalid', problems: [{ path: 'profile', code: 'profile_ambiguous', hint: `Several match: ${match.ambiguous.join(', ')}. Ask which one.` }] };
      const existing = match.profile;
      const fields = kind === 'client' ? PROFILE_INPUT_FIELDS : SENDER_INPUT_FIELDS;
      let input = existing ? Object.fromEntries(fields.map(field => [field, existing[field]])) : kind === 'client' ? emptyClientProfileInput() : emptySenderProfileInput();
      if (!existing && args.fromInvoiceId && isInvoiceDocumentId(args.fromInvoiceId)) {
        const doc = await store.read(accountIdentity, args.fromInvoiceId, options);
        if (doc) {
          const invoice = documentToEditorInvoice(doc);
          if (kind === 'sender') input = senderProfileInputFromInvoice(invoice);
          else {
            const priced = doc.lines.find(line => line.cost);
            input = { ...input, name: doc.fields.clientName || '', address: doc.fields.clientAddress || '', currency: doc.fields.currency || 'CAD',
              rate: priced?.cost || '', gst: priced?.gst === true, pst: priced?.pst === true };
          }
        }
      }
      const problems = [];
      for (const { field, value } of args.values || []) {
        if (!fields.includes(field)) { problems.push({ path: field, code: 'field_unknown', hint: `Unknown ${kind} profile field.` }); continue; }
        const current = input[field];
        if (typeof current === 'boolean') input[field] = value === 'true' || value === 'yes';
        else if (field === 'paymentTermsDays') input[field] = value === null || value === '' ? null : /^\d+$/.test(value) ? Number(value) : NaN;
        else input[field] = value === null ? '' : value;
      }
      const parsed = kind === 'client' ? parseClientProfileInput(input) : parseSenderProfileInput(input);
      if (parsed.errors) return { status: 'invalid', problems: [...problems, ...parsed.errors.map(error => ({ path: 'values', code: 'value_invalid', hint: error }))] };
      const target = kind === 'client' ? clients : senders;
      const saved = await target.save(accountIdentity, { profileId: existing?.id || randomUUID(), expectedVersion: existing?.version || 0, profile: parsed.profile }, options);
      if (kind === 'client') clientList = null; else senderList = null;
      const changed = fields.filter(field => existing?.[field] !== saved.profile[field]).map(field => ({ field, before: existing ? existing[field] : null, after: saved.profile[field] }));
      return { status: existing ? 'updated' : 'created', profile: { id: saved.profile.id, name: saved.profile.name || saved.profile.label }, changed, problems };
    }
    throw fail('invoice_invalid');
  }
  return { execute, cards, deleted, amounts };
}

// The invoices this chat already has, for the instructions (no extra round).
async function readInvoiceContext({ accountIdentity, conversationId, focusId = null, invoiceStore, clientsStore, sendersStore, signal }) {
  const store = invoiceStore || createMetabloomInvoiceStore();
  const options = { signal };
  const database = () => getMetabloomSavedWorkDatabase();
  const clients = clientsStore || createInvoiceClientsStore({ ...database(), seedProfiles: invoiceClientSeedsFor });
  const senders = sendersStore || createInvoiceSendersStore({ ...database(), seedProfiles: invoiceSenderSeedsFor });
  const [entries, clientProfiles, senderProfiles] = await Promise.all([
    store.list(accountIdentity, { limit: 20 }, options).catch(() => []),
    clients.list(accountIdentity, options).then(value => value.profiles).catch(() => null),
    senders.list(accountIdentity, options).then(value => value.profiles).catch(() => null),
  ]);
  // The invoice open in the editor first, then this chat's, then the newest.
  const ids = [];
  if (isInvoiceDocumentId(focusId)) ids.push(focusId);
  for (const entry of entries.filter(item => item.conversationId === conversationId)) if (!ids.includes(entry.id)) ids.push(entry.id);
  for (const entry of entries) if (!ids.includes(entry.id)) ids.push(entry.id);
  const invoices = [];
  for (const id of ids.slice(0, 4)) {
    const doc = await store.read(accountIdentity, id, options).catch(() => null);
    if (!doc) continue;
    const summary = summarizeInvoiceDocument(doc);
    const marks = { inThisChat: doc.conversationId === conversationId, ...(doc.id === focusId ? { openInEditor: true } : {}) };
    invoices.push(!invoices.length ? { ...summary, ...marks } : { invoiceId: summary.invoiceId, revision: summary.revision,
      invoiceNumber: summary.invoiceNumber, billTo: summary.billTo, invoiceDate: summary.invoiceDate, totals: summary.totals,
      items: summary.lines.slice(0, 4).map(line => line.description).filter(Boolean), lineCount: summary.lines.length, ...marks });
  }
  return {
    invoices,
    amounts: new Set(invoices.flatMap(summary => [...invoiceAmountsOf(summary)])),
    clients: clientProfiles ? clientProfiles.slice(0, 100).map(profile => profile.name) : null,
    senders: senderProfiles ? senderProfiles.map(profile => `${profile.label}${profile.isDefault ? ' (default)' : ''}`) : null,
  };
}

// Money a reply states must come from the invoice tools (or the user's own
// message). Returns false when the answer states any other amount.
function invoiceAnswerAmountsValid(answerText, allowed, userMessage = '') {
  const found = [];
  const pattern = /(?:\$|\bCAD\s?\$?|\bUSD\s?\$?)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/gi;
  const userAmounts = new Set();
  for (const match of String(userMessage).matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/g)) {
    userAmounts.add(Math.round(Number(`${match[1].replace(/,/g, '')}.${(match[2] || '0').padEnd(2, '0')}`) * 100));
  }
  for (const match of String(answerText).matchAll(pattern)) {
    found.push(Math.round(Number(`${match[1].replace(/,/g, '')}.${(match[2] || '0').padEnd(2, '0')}`) * 100));
  }
  return found.every(amount => allowed.has(amount) || userAmounts.has(amount));
}

const METABLOOM_INVOICE_V2_TOOL_NAMES = new Set(METABLOOM_INVOICE_V2_TOOLS.map(tool => tool.name));
const METABLOOM_INVOICE_V2_MUTATIONS = new Set(['create_invoice', 'update_invoice', 'undo_invoice_change', 'save_invoice_profile', 'delete_invoice']);

module.exports = { METABLOOM_INVOICE_V2_TOOLS, METABLOOM_INVOICE_V2_PROMPT, METABLOOM_INVOICE_V2_TOOL_NAMES, METABLOOM_INVOICE_V2_MUTATIONS,
  MAX_INVOICE_MUTATIONS_PER_TURN, isMetabloomInvoicesV2Enabled, createInvoiceToolContext, readInvoiceContext, resolveProfile,
  profileOperations, invoiceAnswerAmountsValid, cleanDescription };

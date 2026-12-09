const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createMetabloomInvoiceStore, READ_INVOICE_SCRIPT, COMMIT_INVOICE_SCRIPT, LIST_INDEX_SCRIPT, DELETE_INVOICE_SCRIPT } = require('../server/metabloomInvoiceStore');
const { createInvoiceClientsStore, createInvoiceSendersStore, READ_CLIENTS_SCRIPT, COMMIT_CLIENTS_SCRIPT,
  READ_SENDERS_SCRIPT, COMMIT_SENDERS_SCRIPT } = require('../server/invoiceClientsStore');
const { createInvoiceToolContext, resolveProfile, invoiceAnswerAmountsValid } = require('../server/metabloomInvoiceTools');
const { readMetabloomSavedWorkConfig } = require('../server/metabloomSavedWorkDatabase');
const { emptyClientProfileInput } = require('../src/utils/invoiceClientProfiles');
const { emptySenderProfileInput, applySenderProfile, parseSenderProfileInput } = require('../src/utils/invoiceSenderProfiles');
const { createInvoiceDocument, applyInvoiceOperations, undoInvoiceChange, parseInvoiceDocument, buildInvoiceCard, parseInvoiceCard,
  editorOperations, applyEditorOperations, documentToEditorInvoice, summarizeInvoiceDocument } = require('../src/utils/invoiceDocument');
const { runMetabloomAgent } = require('../server/metabloomAgent');
const { createInvoiceDocumentsHandler } = require('../api/metabloom-invoices');
const { createInvoiceSendersHandler } = require('../api/invoice-senders');
const { OWNER_SENDER_SEEDS } = require('../server/invoiceClientSeeds');
const { redisRuntime, startDisposableRedis } = require('./fixtures/metabloom-saved-work-redis.cjs');

// Fictional businesses and amounts only.
const identity = { accountKey: 'e'.repeat(64) };
const other = { accountKey: 'f'.repeat(64) };
const conversationId = '11111111-1111-4111-8111-111111111111';
const config = () => readMetabloomSavedWorkConfig({ AUTH_ENVIRONMENT: 'development',
  AUTH_APP_ORIGIN: `https://${randomUUID()}.invoices-fixture.example`,
  AUTH_REDIS_REST_URL: 'https://redis-fixture.example', AUTH_REDIS_REST_TOKEN: 'fictional-invoices-token' });

// A Map with Redis semantics for exactly the scripts these stores run, so the
// store logic is verified everywhere; the native suite below verifies Lua.
function memoryCommand() {
  const values = new Map(), hashes = new Map();
  return async ([verb, script, count, ...rest]) => {
    assert.equal(verb, 'EVAL');
    const keys = rest.slice(0, Number(count)), argv = rest.slice(Number(count));
    if (script === READ_INVOICE_SCRIPT) return values.has(keys[0]) ? values.get(keys[0]) : null;
    if (script === LIST_INDEX_SCRIPT) return [...(hashes.get(keys[0]) || new Map()).entries()].flat();
    if (script === COMMIT_INVOICE_SCRIPT) {
      const prior = values.get(keys[2]);
      if (prior) { const saved = JSON.parse(prior); return saved.hash !== argv[7] ? ['conflict'] : ['duplicate', saved.result]; }
      const current = values.get(keys[0]);
      const revision = current ? JSON.parse(current).revision : -1;
      if (revision !== Number(argv[0])) return ['stale'];
      values.set(keys[0], argv[1]);
      if (!hashes.has(keys[1])) hashes.set(keys[1], new Map());
      hashes.get(keys[1]).set(argv[2], argv[3]);
      values.set(keys[2], argv[5]);
      return ['ok'];
    }
    if ([READ_CLIENTS_SCRIPT, READ_SENDERS_SCRIPT].includes(script)) return values.has(keys[0]) ? values.get(keys[0]) : null;
    if ([COMMIT_CLIENTS_SCRIPT, COMMIT_SENDERS_SCRIPT].includes(script)) {
      if ((values.get(keys[0]) || '') !== argv[0]) return ['error', script === COMMIT_CLIENTS_SCRIPT ? 'clients_conflict' : 'senders_conflict'];
      values.set(keys[0], argv[1]); return ['ok'];
    }
    if (script === DELETE_INVOICE_SCRIPT) {
      const existed = values.delete(keys[0]) ? 1 : 0;
      hashes.get(keys[1])?.delete(argv[0]);
      return existed;
    }
    if (script.includes("HDEL")) return 0;
    throw new Error('Unexpected fixture script');
  };
}

const clientInput = (overrides = {}) => ({ ...emptyClientProfileInput(), name: 'Fictional Pumps Inc.', address: '1 Fixture Way',
  currency: 'CAD', rate: '95', rateUnit: 'hour', gst: true, pst: false, paymentTermsDays: 30, ...overrides });
const senderInput = (overrides = {}) => ({ ...emptySenderProfileInput(), label: 'Example Studio', companyName: 'Example Studio',
  email: 'billing@studio.example', currency: 'CAD', gstRate: '5', pstRate: '7', isDefault: true, ...overrides });

async function setup(command = memoryCommand()) {
  const cfg = config();
  const database = { config: cfg, command };
  const invoiceStore = createMetabloomInvoiceStore(database);
  const clientsStore = createInvoiceClientsStore(database);
  const sendersStore = createInvoiceSendersStore(database);
  await clientsStore.save(identity, { profileId: randomUUID(), expectedVersion: 0, profile: clientInput() });
  await clientsStore.save(identity, { profileId: randomUUID(), expectedVersion: 0, profile: clientInput({ name: 'Kelowna Pump Works', rate: '110', paymentTermsDays: 15 }) });
  await clientsStore.save(identity, { profileId: randomUUID(), expectedVersion: 0, profile: clientInput({ name: 'Kelowna Concrete Co.', rate: '80' }) });
  await sendersStore.save(identity, { profileId: randomUUID(), expectedVersion: 0, profile: senderInput() });
  const tools = (requestId = `req-${randomUUID()}`) => createInvoiceToolContext({ accountIdentity: identity, conversationId, requestId,
    today: '2026-12-09', invoiceStore, clientsStore, sendersStore });
  return { database, invoiceStore, clientsStore, sendersStore, tools };
}

const add = (values) => ({ op: 'add', id: null, date: null, description: null, qty: null, cost: null, discount: null, gst: null, pst: null,
  position: null, clear: [], ...values });
const update = (id, values) => ({ ...add(values), op: 'update', id });

test('document engine: per-path merge, conflicts, undo that keeps newer edits, and card schema', () => {
  let ids = 0;
  const newLineId = () => (++ids).toString(16).padStart(16, '0');
  const doc = createInvoiceDocument({ id: 'a'.repeat(32), invoiceNumber: 'INV-FIXTURE', now: 1 });
  const first = applyInvoiceOperations(doc, { baseRevision: 0, newLineId, now: 2, ops: [
    { path: 'fields.clientName', value: 'Fictional Pumps Inc.' }, { path: 'fields.currency', value: 'CAD' }, { path: 'fields.gstRate', value: '5' },
    { path: 'lines.+', value: { description: 'Diagnostics', qty: '6', cost: '95', gst: true, pst: false, date: '2026-12-04' } }] });
  assert.equal(first.doc.revision, 1);
  assert.equal(summarizeInvoiceDocument(first.doc).totals.total, '598.50');
  const line = first.doc.lines[0].id;
  // Chat changes quantity; the editor, still at revision 1... edits notes (merges)
  // and quantity (conflicts: chat changed that path after revision 1).
  const chat = applyInvoiceOperations(first.doc, { baseRevision: 1, now: 3, ops: [{ path: `lines.${line}.qty`, value: '7' }] });
  const editor = applyInvoiceOperations(chat.doc, { baseRevision: 1, source: 'editor', now: 4, ops: [
    { path: `lines.${line}.qty`, value: '9' }, { path: 'fields.notes', value: 'Thanks' }] });
  assert.deepEqual(editor.conflicts.map(entry => entry.path), [`lines.${line}.qty`]);
  assert.equal(editor.doc.lines[0].qty, '7'); assert.equal(editor.doc.fields.notes, 'Thanks');
  // Invalid values are rejected per path, never coerced.
  const invalid = applyInvoiceOperations(editor.doc, { baseRevision: editor.doc.revision, ops: [{ path: 'fields.invoiceDate', value: 'Dec 4' },
    { path: `lines.${line}.qty`, value: '0' }, { path: 'fields.total', value: '1' }] });
  assert.equal(invalid.doc, null); assert.equal(invalid.problems.length, 3);
  // Undo the chat quantity change while notes (a later edit) stay.
  const undoneEditor = undoInvoiceChange(editor.doc, { now: 5 });
  assert.equal(undoneEditor.doc.fields.notes, '');
  const edited = applyInvoiceOperations(undoneEditor.doc, { baseRevision: undoneEditor.doc.revision, source: 'editor', ops: [{ path: `lines.${line}.qty`, value: '8' }] });
  const blocked = undoInvoiceChange(edited.doc, { source: 'chat' });
  assert.equal(blocked.doc, null); assert.equal(blocked.conflicts[0].path, `lines.${line}.qty`);
  assert(parseInvoiceDocument(edited.doc));
  const card = buildInvoiceCard(edited.doc, { applied: edited.applied });
  assert(parseInvoiceCard(card)); assert.equal(card.totals.total, '798.00');
  assert.equal(parseInvoiceCard({ ...card, totals: { ...card.totals, total: 'free' } }), null);
  assert.equal(parseInvoiceCard({ ...card, fields: { ...card.fields, currency: 'EUR' } }), null);
  // Amount overflow cannot commit.
  const overflow = applyInvoiceOperations(edited.doc, { baseRevision: edited.doc.revision, ops: [{ path: `lines.${line}.qty`, value: '1000000' },
    { path: `lines.${line}.cost`, value: '1000000' }] });
  assert.equal(overflow.doc, null); assert(overflow.problems.some(entry => entry.code === 'amount_limit'));
});

test('editor operations round-trip and remote changes apply without touching local-only edits', () => {
  const doc = applyInvoiceOperations(createInvoiceDocument({ id: 'b'.repeat(32), invoiceNumber: 'INV-2', now: 1 }), { baseRevision: 0, ops: [
    { path: 'lines.+', value: { id: '0'.repeat(15) + '1', description: 'A', qty: '1', cost: '10', gst: false, pst: false, date: '2026-12-01' } }] }).doc;
  const editor = documentToEditorInvoice(doc);
  const ids = doc.lines.map(line => line.id);
  const next = { ...editor, clientName: 'Fictional', items: [...editor.items, { date: '', description: 'B', qty: '2', cost: '', discount: '0', gst: null, pst: null }] };
  const ops = editorOperations(editor, ids, next, [...ids, '0'.repeat(15) + '2']);
  assert.deepEqual(ops.map(op => op.path), ['fields.clientName', 'lines.+']);
  const applied = applyEditorOperations(editor, ids, ops);
  assert.equal(applied.invoice.clientName, 'Fictional'); assert.equal(applied.ids.length, 2); assert.equal(applied.invoice.items[1].cost, '');
});

test('sender profiles: protocol, one default, apply rules and owner seed', async () => {
  assert.deepEqual(parseSenderProfileInput(senderInput({ gstRate: 'five' })).errors, ['GST rate: Use a non-negative number with at most 2 decimal places.']);
  assert(OWNER_SENDER_SEEDS[0].profile.isDefault);
  const { sendersStore } = await setup();
  const second = await sendersStore.save(identity, { profileId: randomUUID(), expectedVersion: 0, profile: senderInput({ label: 'Personal', companyName: 'Shae Example' }) });
  let { profiles } = await sendersStore.list(identity);
  assert.equal(profiles.filter(profile => profile.isDefault).length, 1);
  assert.equal(profiles[0].label, 'Personal');
  assert.equal(second.profile.isDefault, true);
  assert.deepEqual((await sendersStore.list(other)).profiles, []);
  const previous = profiles.find(profile => profile.label === 'Example Studio');
  const invoice = { companyName: 'Old', companyEmail: '', companyPhone: '', companyAddress: '', companyWebsite: '', businessNumber: '', taxNumber: '',
    gstRate: '5', pstRate: '7', notes: '', items: [] };
  const applied = applySenderProfile(invoice, profiles[0], previous);
  assert.equal(applied.invoice.companyName, 'Shae Example');
  ({ profiles } = await sendersStore.list(identity));
  assert.equal(profiles.length, 2);
});

test('chat tools: natural create with profile defaults, refinement, undo, ambiguity and isolation', async () => {
  const { tools, invoiceStore } = await setup();
  const turn1 = tools();
  const created = await turn1.execute('create_invoice', { client: 'fictional pumps', sender: null, copyFrom: null, set: [],
    lines: [add({ description: 'Pump diagnostics', qty: '6', date: '2026-12-04' })] });
  assert.equal(created.status, 'created');
  const invoice = created.invoice;
  assert.equal(invoice.from, 'Example Studio'); assert.equal(invoice.billTo, 'Fictional Pumps Inc.');
  assert.equal(invoice.invoiceDate, '2026-12-09'); assert.equal(invoice.dueDate, '2027-01-08');
  assert.equal(invoice.lines[0].cost, '95'); assert.equal(invoice.lines[0].gst, true); assert.equal(invoice.lines[0].pst, false);
  assert.equal(invoice.totals.total, '598.50'); assert.equal(invoice.ready, true);
  assert.equal(turn1.cards.length, 1); assert.equal(turn1.cards[0].provenance[`lines.${invoice.lines[0].id}.cost`], 'profile:client');
  // "make it 7 and add $40 for parts, no tax on the parts"
  const turn2 = tools();
  const changed = await turn2.execute('update_invoice', { invoiceId: invoice.invoiceId, baseRevision: invoice.revision, client: null, sender: null, set: [],
    lines: [update(invoice.lines[0].id, { qty: '7' }), add({ description: 'Parts', qty: '1', cost: '40', gst: false, pst: false })] });
  assert.equal(changed.status, 'applied'); assert.equal(changed.invoice.totals.total, '738.25');
  assert.deepEqual(changed.changed.map(entry => entry.label), ['Item 2', 'Item 1 quantity']);
  // A new line with no price takes the client's rate; an unknown client never guesses one.
  const undone = await tools().execute('undo_invoice_change', { invoiceId: invoice.invoiceId });
  assert.equal(undone.status, 'applied'); assert.equal(undone.invoice.totals.total, '598.50');
  const ambiguous = await tools().execute('update_invoice', { invoiceId: invoice.invoiceId, baseRevision: undone.invoice.revision, client: 'Kelowna',
    sender: null, set: [], lines: [] });
  assert(ambiguous.problems.some(entry => entry.code === 'profile_ambiguous'));
  const switched = await tools().execute('update_invoice', { invoiceId: invoice.invoiceId, baseRevision: undone.invoice.revision, client: 'Kelowna Pump',
    sender: null, set: [{ field: 'notes', value: 'E-transfer to billing@studio.example' }], lines: [] });
  assert.equal(switched.invoice.billTo, 'Kelowna Pump Works'); assert.equal(switched.invoice.lines[0].cost, '110');
  assert.equal(switched.invoice.dueDate, '2026-12-24');
  const unknown = await tools().execute('create_invoice', { client: 'Brand New Client', sender: null, copyFrom: null, set: [],
    lines: [add({ description: 'Consulting', qty: '2' })] });
  assert.equal(unknown.invoice.lines[0].cost, null); assert.equal(unknown.invoice.ready, false);
  assert(unknown.invoice.missing.some(item => /Unit price/.test(item)));
  // Mutation budget per turn, and another account sees nothing.
  const busy = tools();
  for (let index = 0; index < 3; index++) await busy.execute('update_invoice', { invoiceId: invoice.invoiceId, baseRevision: 0, client: null, sender: null,
    set: [{ field: 'description', value: `Pass ${index}` }], lines: [] });
  await assert.rejects(busy.execute('undo_invoice_change', { invoiceId: invoice.invoiceId }), { code: 'invoice_limit' });
  assert.equal(await invoiceStore.read(other, invoice.invoiceId), null);
  assert.equal((await tools().execute('list_invoices', { scope: 'chat', client: null })).invoices.length, 2);
  // "my default sender" (or an unknown sender name) uses the default sender.
  const mine = await tools().execute('create_invoice', { client: 'fictional pumps', sender: 'my default sender', copyFrom: null, set: [], lines: [] });
  assert.equal(mine.invoice.from, 'Example Studio');
  const typo = await tools().execute('create_invoice', { client: 'fictional pumps', sender: 'Exampel Stoodio', copyFrom: null, set: [], lines: [] });
  assert.equal(typo.invoice.from, 'Example Studio'); assert(typo.problems.some(entry => entry.code === 'profile_unknown'));
  // Saving a profile from chat.
  const saved = await tools().execute('save_invoice_profile', { kind: 'client', profile: null, fromInvoiceId: null,
    values: [{ field: 'name', value: 'Fresh Client Ltd.' }, { field: 'rate', value: '125' }, { field: 'paymentTermsDays', value: '15' }] });
  assert.equal(saved.status, 'created');
  assert.equal(resolveProfile([{ id: 'x', name: 'DY Concrete Pumps Inc.' }], 'DY', profile => profile.name).profile.id, 'x');
});

test('descriptions drop restated quantities; deleting removes the invoice and its index entry', async () => {
  const { tools, invoiceStore } = await setup();
  const turn = tools();
  const created = await turn.execute('create_invoice', { client: 'fictional pumps', sender: null, copyFrom: null, set: [],
    lines: [add({ description: 'Travel — 1 hour', qty: '1' }), add({ description: 'Diagnostics (6 hrs @ $95/hr)', qty: '6' }),
      add({ description: '2x4 lumber', qty: '3', cost: '4' })] });
  assert.deepEqual(created.invoice.lines.map(line => line.description), ['Travel', 'Diagnostics', '2x4 lumber']);
  const renamed = await tools().execute('update_invoice', { invoiceId: created.invoice.invoiceId, baseRevision: created.invoice.revision,
    client: null, sender: null, set: [], lines: [update(created.invoice.lines[0].id, { description: 'Travel - 2 hours' })] });
  assert.equal(renamed.invoice.lines[0].description, 'Travel');
  const removing = tools();
  const removed = await removing.execute('delete_invoice', { invoiceId: created.invoice.invoiceId });
  assert.equal(removed.status, 'deleted'); assert.deepEqual(removing.deleted, [created.invoice.invoiceId]);
  assert.equal(await invoiceStore.read(identity, created.invoice.invoiceId), null);
  assert(!(await invoiceStore.list(identity)).some(entry => entry.id === created.invoice.invoiceId));
  await assert.rejects(tools().execute('delete_invoice', { invoiceId: created.invoice.invoiceId }), { code: 'invoice_not_found' });
});

test('money in replies must come from the tools or the user', () => {
  const allowed = new Set([59850, 9500]);
  assert(invoiceAnswerAmountsValid('Total is CAD $598.50 at $95/hour.', allowed));
  assert(!invoiceAnswerAmountsValid('Total is $600.00.', allowed));
  assert(invoiceAnswerAmountsValid('Added $40 for parts.', allowed, 'add $40 for parts'));
});

const call = (name, args, id) => ({ type: 'function_call', name, call_id: id, arguments: JSON.stringify(args), status: 'completed' });
const answer = text => ({ status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed',
  content: [{ type: 'output_text', text: JSON.stringify({ version: '2.0.0', segments: [{ response: text }] }) }] }] });

test('agent: invoice tools from any page, a card per invoice, model prose checked for invented amounts', async () => {
  const saved = { OPENAI_API_KEY: process.env.OPENAI_API_KEY };
  process.env.OPENAI_API_KEY = 'fictional';
  try {
    const { invoiceStore, clientsStore, sendersStore } = await setup();
    const base = { history: [], accountIdentity: identity, identity: { owner: 'test' }, conversationId, invoicesV2Enabled: true,
      invoiceDocumentStore: invoiceStore, invoiceClientsStore: clientsStore, invoiceSendersStore: sendersStore, timeZone: 'America/Vancouver' };
    const rounds = [];
    const first = await runMetabloomAgent({ ...base, requestId: 'invoice-v2-a', message: 'invoice fictional pumps for 6 hours of pump diagnostics on the 4th',
      fetchImpl: async (_url, options) => {
        const payload = JSON.parse(options.body); rounds.push(payload);
        assert(payload.tools.some(tool => tool.name === 'create_invoice'));
        assert(!payload.tools.some(tool => ['open_invoice_workspace', 'create_invoice_draft'].includes(tool.name)));
        assert.match(payload.instructions, /Trusted current local time/);
        return Response.json(rounds.length === 1 ? { status: 'completed', output: [call('create_invoice', { client: 'fictional pumps', sender: null,
          copyFrom: null, set: [], lines: [add({ description: 'Pump diagnostics', qty: '6', date: '2026-12-04' })] }, 'c1')] }
          : answer('Started the invoice for Fictional Pumps Inc.: 6 hours at $95.00, total CAD $598.50.'));
      } });
    assert.equal(rounds.length, 2);
    assert.equal(first.invoiceCards.length, 1); assert.equal(first.invoiceCards[0].totals.total, '598.50');
    assert.match(first.reply.segments[0].response, /598\.50/);
    // Next turn: the invoice is in context with its line ids; an invented amount is replaced.
    const card = first.invoiceCards[0];
    let seen = 0;
    const second = await runMetabloomAgent({ ...base, requestId: 'invoice-v2-b', message: 'make it 7 hours',
      fetchImpl: async (_url, options) => {
        const payload = JSON.parse(options.body); seen++;
        if (seen === 1) {
          assert.match(payload.instructions, new RegExp(card.lines[0].id));
          return Response.json({ status: 'completed', output: [call('update_invoice', { invoiceId: card.invoiceId, baseRevision: card.revision,
            client: null, sender: null, set: [], lines: [update(card.lines[0].id, { qty: '7' })] }, 'u1')] });
        }
        return Response.json(answer('Updated to 7 hours. New total is $700.00.'));
      } });
    assert.equal(second.invoiceCards[0].totals.total, '698.25');
    assert.doesNotMatch(second.reply.segments[0].response, /700/);
    // "Start an invoice" alone needs no model round.
    const started = await runMetabloomAgent({ ...base, requestId: 'invoice-v2-c', message: 'Start an invoice.',
      fetchImpl: async () => Response.json(answer('Who is it for?')) });
    assert.equal(started.invoiceCards[0].action, 'created');
    // The invoice open in the editor is in context even from another chat.
    await runMetabloomAgent({ ...base, conversationId: '22222222-2222-4222-8222-222222222222', invoiceFocus: card.invoiceId,
      requestId: 'invoice-v2-e', message: 'add an hour of travel to this invoice', fetchImpl: async (_url, options) => {
        const payload = JSON.parse(options.body);
        assert.match(payload.instructions, new RegExp(`"invoiceId":"${card.invoiceId}"[^]*"openInEditor":true`));
        assert.match(payload.instructions, new RegExp(card.lines[0].id));
        return Response.json(answer('Which rate should travel use?'));
      } });
    // Without negotiation the v2 tools are absent.
    await runMetabloomAgent({ ...base, invoicesV2Enabled: false, requestId: 'invoice-v2-d', message: 'hello', fetchImpl: async (_url, options) => {
      assert(!JSON.parse(options.body).tools.some(tool => tool.name === 'create_invoice'));
      return Response.json(answer('Hello.'));
    } });
  } finally {
    if (saved.OPENAI_API_KEY === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = saved.OPENAI_API_KEY;
  }
});

function fakeResponse() {
  const headers = {};
  return { headers, statusCode: 0, body: '', writableEnded: false, setHeader(key, value) { headers[key] = value; },
    end(text) { this.body = text; this.writableEnded = true; }, on() {}, off() {} };
}
const post = body => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('documents API: account-scoped get, editor patch with merge, undo and push', async () => {
  const { invoiceStore, tools } = await setup();
  const created = await tools().execute('create_invoice', { client: 'fictional pumps', sender: null, copyFrom: null, set: [],
    lines: [add({ description: 'Pump diagnostics', qty: '6', date: '2026-12-04' })] });
  const handler = createInvoiceDocumentsHandler({ getStore: () => invoiceStore,
    authenticate: async (_request, { onAccountIdentity }) => { onAccountIdentity(identity); return null; } });
  const send = async body => { const response = fakeResponse(); await handler(post(body), response); return { status: response.statusCode, value: JSON.parse(response.body) }; };
  const read = await send({ action: 'get', id: created.invoice.invoiceId });
  assert.equal(read.status, 200); assert.deepEqual(read.value.document.undo, []);
  const line = read.value.document.lines[0].id;
  const patched = await send({ action: 'patch', id: created.invoice.invoiceId, baseRevision: read.value.document.revision,
    ops: [{ path: `lines.${line}.qty`, value: '8' }, { path: 'fields.notes', value: 'Net 30' }], operationId: 'op-editor-1' });
  assert.equal(patched.status, 200); assert.equal(patched.value.document.lines[0].qty, '8');
  const retried = await send({ action: 'patch', id: created.invoice.invoiceId, baseRevision: read.value.document.revision,
    ops: [{ path: `lines.${line}.qty`, value: '8' }, { path: 'fields.notes', value: 'Net 30' }], operationId: 'op-editor-1' });
  assert.equal(retried.value.document.revision, patched.value.document.revision);
  assert.equal((await send({ action: 'patch', id: created.invoice.invoiceId, baseRevision: 0, ops: [{ path: 'profiles.client', value: null }], operationId: 'op-editor-2' })).status, 400);
  const undone = await send({ action: 'undo', id: created.invoice.invoiceId, operationId: 'op-editor-3' });
  assert.equal(undone.value.document.lines[0].qty, '6'); assert(parseInvoiceCard(undone.value.card));
  const pushed = await send({ action: 'push', conversationId, operationId: 'op-push-1', lineIds: ['1'.repeat(16)], invoice: {
    version: 1, invoiceNumber: 'INV-MANUAL', invoiceDate: '2026-12-09', dueDate: '', currency: 'CAD', businessNumber: '', taxNumber: '',
    companyName: 'Example Studio', companyEmail: '', companyAddress: '', companyWebsite: '', companyPhone: '', clientName: 'Manual Client',
    clientAddress: '', description: '', notes: '', gstRate: '5', pstRate: '7', logoDataUrl: '',
    items: [{ date: '2026-12-09', description: 'Work', qty: '1', cost: '50', discount: '0', gst: false, pst: false }] } });
  assert.equal(pushed.status, 200); assert.equal(pushed.value.document.lines[0].id, '1'.repeat(16));
  assert.equal(pushed.value.document.fields.invoiceNumber, 'INV-MANUAL');
  const deleted = await send({ action: 'delete', id: pushed.value.document.id });
  assert.equal(deleted.status, 200); assert.equal(deleted.value.deleted, true);
  assert.equal((await send({ action: 'get', id: pushed.value.document.id })).status, 404);
  assert.equal((await send({ action: 'delete', id: pushed.value.document.id })).status, 404);
  const foreign = createInvoiceDocumentsHandler({ getStore: () => invoiceStore,
    authenticate: async (_request, { onAccountIdentity }) => { onAccountIdentity(other); return null; } });
  const response = fakeResponse(); await foreign(post({ action: 'get', id: created.invoice.invoiceId }), response);
  assert.equal(response.statusCode, 404);
  const unauthenticated = createInvoiceDocumentsHandler({ getStore: () => invoiceStore, authenticate: async () => ({ status: 401 }) });
  const denied = fakeResponse(); await unauthenticated(post({ action: 'get', id: created.invoice.invoiceId }), denied);
  assert.equal(denied.statusCode, 401);
});

test('sender profiles API shares the client contract with senders_ codes', async () => {
  const { sendersStore } = await setup();
  const handler = createInvoiceSendersHandler({ getStore: () => sendersStore,
    authenticate: async (_request, { onAccountIdentity }) => { onAccountIdentity(identity); return null; } });
  const response = fakeResponse(); await handler(post({ action: 'list' }), response);
  assert.equal(response.statusCode, 200); assert.equal(JSON.parse(response.body).profiles.length, 1);
  const bad = fakeResponse(); await handler(post({ action: 'save' }), bad);
  assert.equal(bad.statusCode, 400); assert.equal(JSON.parse(bad.body).code, 'senders_invalid');
});

const runtime = redisRuntime();
test('invoice documents against native Redis', {
  skip: !runtime.available && !runtime.required ? 'redis-server unavailable' : false,
}, async t => {
  const redis = await startDisposableRedis(runtime);
  t.after(() => redis.dispose());
  const command = async (args, options) => {
    if (args[0] === 'EVAL') for (const key of args.slice(3, 3 + Number(args[2]))) redis.registerKey(key);
    return redis.command(args, options);
  };
  const { tools, invoiceStore } = await setup(command);
  const created = await tools().execute('create_invoice', { client: 'fictional pumps', sender: null, copyFrom: null, set: [],
    lines: [add({ description: 'Pump diagnostics', qty: '6', date: '2026-12-04' })] });
  assert.equal(created.invoice.totals.total, '598.50');
  const id = created.invoice.invoiceId;
  const doc = await invoiceStore.read(identity, id);
  const line = doc.lines[0].id;
  const first = await invoiceStore.patch(identity, id, { baseRevision: doc.revision, ops: [{ path: `lines.${line}.qty`, value: '7' }], operationId: 'op-native-1' });
  const again = await invoiceStore.patch(identity, id, { baseRevision: doc.revision, ops: [{ path: `lines.${line}.qty`, value: '7' }], operationId: 'op-native-1' });
  // An exact retry changes nothing (the values already hold).
  assert.equal(again.doc.revision, first.doc.revision); assert.deepEqual(again.applied, []);
  // The same operation id with another payload is refused.
  await assert.rejects(invoiceStore.patch(identity, id, { baseRevision: first.doc.revision, ops: [{ path: 'fields.description', value: 'Other' }], operationId: 'op-native-1' }),
    { code: 'invoice_conflict' });
  const stale = await invoiceStore.patch(identity, id, { baseRevision: doc.revision, ops: [{ path: `lines.${line}.qty`, value: '9' },
    { path: 'fields.notes', value: 'merged' }], operationId: 'op-native-2' });
  assert.equal(stale.doc.lines[0].qty, '7'); assert.equal(stale.doc.fields.notes, 'merged'); assert.equal(stale.conflicts.length, 1);
  assert((await invoiceStore.list(identity, { conversationId })).some(entry => entry.id === id));
  assert.deepEqual(await invoiceStore.delete(identity, id), { deleted: true });
  assert.equal(await invoiceStore.read(identity, id), null);
  assert(!(await invoiceStore.list(identity)).some(entry => entry.id === id));
  await assert.rejects(invoiceStore.delete(identity, id), { code: 'invoice_not_found' });
});

test('stream bridge and thread snapshots accept only validated invoice cards in order', async () => {
  const { createMetabloomInvoiceStreamBridge } = require('../src/components/metabloomAgentTools');
  const { tools } = await setup();
  const turn = tools();
  await turn.execute('create_invoice', { client: 'fictional pumps', sender: null, copyFrom: null, set: [],
    lines: [add({ description: 'Pump diagnostics', qty: '6', date: '2026-12-04' })] });
  const card = turn.cards[0];
  const base = () => { const lines = []; return { lines, push: line => { lines.push(line); return true; },
    finish: () => ({ ok: true, value: { version: '2.0.0', segments: [{ response: 'Done.' }] } }) }; };
  const accepted = [];
  const bridge = createMetabloomInvoiceStreamBridge(base(), { allowInvoices: true, onInvoiceCards: cards => accepted.push(...cards) });
  assert(bridge.push(`${JSON.stringify({ type: 'text_complete' })}\n${JSON.stringify({ type: 'invoice_card', card })}\n`
    + `${JSON.stringify({ type: 'invoice_open', invoiceId: card.invoiceId })}\n${JSON.stringify({ type: 'done' })}\n`));
  const finished = bridge.finish();
  assert.equal(finished.value.invoiceCards[0].invoiceId, card.invoiceId); assert.equal(finished.value.invoiceOpen, card.invoiceId);
  assert.equal(accepted.length, 1);
  const removedIds = [];
  const deleting = createMetabloomInvoiceStreamBridge(base(), { allowInvoices: true, onInvoiceDeleted: ids => removedIds.push(...ids) });
  assert(deleting.push(`${JSON.stringify({ type: 'text_complete' })}\n${JSON.stringify({ type: 'invoice_deleted', invoiceIds: [card.invoiceId] })}\n`));
  assert.deepEqual(deleting.finish().value.invoiceDeleted, [card.invoiceId]); assert.deepEqual(removedIds, [card.invoiceId]);
  // Before text_complete, when not negotiated, or with a tampered total: the stream fails.
  for (const [options, lines] of [[{ allowInvoices: true }, [{ type: 'invoice_card', card }]],
    [{ allowInvoices: false }, [{ type: 'text_complete' }, { type: 'invoice_card', card }]],
    [{ allowInvoices: true }, [{ type: 'text_complete' }, { type: 'invoice_card', card: { ...card, totals: { ...card.totals, total: 'x' } } }]]]) {
    const rejected = createMetabloomInvoiceStreamBridge(base(), options);
    assert.equal(rejected.push(lines.map(line => JSON.stringify(line)).join('\n') + '\n'), false);
  }
});

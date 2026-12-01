const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createInvoiceClientsStore, clientsError, READ_CLIENTS_SCRIPT, COMMIT_CLIENTS_SCRIPT } = require('../server/invoiceClientsStore');
const { readMetabloomSavedWorkConfig } = require('../server/metabloomSavedWorkDatabase');
const { createInvoiceClientsHandler } = require('../api/invoice-clients');
const { emptyClientProfileInput, MAX_CLIENT_PROFILES } = require('../src/utils/invoiceClientProfiles');
const { OWNER_CLIENT_SEEDS, invoiceClientSeedsFor } = require('../server/invoiceClientSeeds');
const { createMetabloomAccountIdentity } = require('../server/metabloomAccountIdentity');
const apiFixture = require('./fixtures/metabloom-saved-work-api.cjs');
const { redisRuntime, startDisposableRedis } = require('./fixtures/metabloom-saved-work-redis.cjs');

// Fictional clients only.
const primary = { accountKey: 'c'.repeat(64) }, other = { accountKey: 'd'.repeat(64) };
const profile = (overrides = {}) => ({ ...emptyClientProfileInput(), name: 'Fictional Pumps Ltd.', contactName: 'Accounts',
  email: 'ap@fictional.example', address: '1 Fixture Way\nKelowna, BC', currency: 'CAD', rate: '120', rateUnit: 'hour',
  gst: true, pst: false, paymentTermsDays: 30, defaultDescription: 'Development', invoiceNotes: '', ...overrides });
const config = () => readMetabloomSavedWorkConfig({ AUTH_ENVIRONMENT: 'development',
  AUTH_APP_ORIGIN: `https://${randomUUID()}.clients-fixture.example`,
  AUTH_REDIS_REST_URL: 'https://redis-fixture.example', AUTH_REDIS_REST_TOKEN: 'fictional-clients-token' });

// Executes the two store scripts against a Map with Redis's semantics, so the
// store's logic is verified everywhere; the native suite below verifies Lua.
function memoryCommand() {
  const values = new Map();
  const command = async ([verb, script, , key, ...argv]) => {
    assert.equal(verb, 'EVAL');
    if (script === READ_CLIENTS_SCRIPT) return values.has(key) ? values.get(key) : null;
    assert.equal(script, COMMIT_CLIENTS_SCRIPT);
    if ((values.get(key) ?? '') !== argv[0]) return ['error', 'clients_conflict'];
    values.set(key, argv[1]);
    return ['ok'];
  };
  return { values, command };
}

async function exerciseStore(t, command, values, registerKey = () => {}) {
  const cfg = config(), clock = { value: Date.parse('2026-11-30T21:00:00.000Z') };
  const store = createInvoiceClientsStore({ config: cfg, command, now: () => clock.value });
  const key = identity => { const name = `invoice:clients:v1:{${cfg.scope}:${identity.accountKey}}`; registerKey(name); return name; };
  key(primary); key(other);

  await t.test('empty accounts list nothing and write nothing', async () => {
    assert.deepEqual(await store.list(primary), { profiles: [] });
    assert.equal(await values(key(primary)), null);
  });

  const id = randomUUID();
  await t.test('save creates, an exact retry returns the same receipt, owners are isolated', async () => {
    const created = await store.save(primary, { profileId: id, expectedVersion: 0, profile: profile() });
    assert.equal(created.profile.version, 1);
    assert.equal(created.profile.createdAt, '2026-11-30T21:00:00.000Z');
    clock.value += 1000;
    assert.deepEqual(await store.save(primary, { profileId: id, expectedVersion: 0, profile: profile() }), created);
    assert.deepEqual(await store.list(other), { profiles: [] });
    assert.deepEqual((await store.list(primary)).profiles, [created.profile]);
    await assert.rejects(store.save(primary, { profileId: id, expectedVersion: 0, profile: profile({ rate: '130' }) }),
      { code: 'clients_conflict' });
  });

  await t.test('replace requires the version you saw and keeps createdAt', async () => {
    const replaced = await store.save(primary, { profileId: id, expectedVersion: 1, profile: profile({ rate: '135.50' }) });
    assert.equal(replaced.profile.version, 2);
    assert.equal(replaced.profile.rate, '135.50');
    assert.equal(replaced.profile.createdAt, '2026-11-30T21:00:00.000Z');
    assert.equal(replaced.profile.updatedAt, '2026-11-30T21:00:01.000Z');
    await assert.rejects(store.save(primary, { profileId: id, expectedVersion: 1, profile: profile({ rate: '1' }) }),
      { code: 'clients_conflict' });
    await assert.rejects(store.save(primary, { profileId: randomUUID(), expectedVersion: 4, profile: profile() }),
      { code: 'clients_not_found' });
    await assert.rejects(store.save(primary, { profileId: id, expectedVersion: 2, profile: profile({ name: '' }) }),
      { code: 'clients_invalid' });
  });

  await t.test('profiles list by name', async () => {
    await store.save(primary, { profileId: randomUUID(), expectedVersion: 0, profile: profile({ name: 'Acme Fixtures' }) });
    assert.deepEqual((await store.list(primary)).profiles.map(item => item.name), ['Acme Fixtures', 'Fictional Pumps Ltd.']);
  });

  await t.test('delete requires the current version and is idempotent once gone', async () => {
    await assert.rejects(store.delete(primary, { profileId: id, expectedVersion: 1 }), { code: 'clients_conflict' });
    assert.deepEqual(await store.delete(other, { profileId: id, expectedVersion: 2 }), { profileId: id, deleted: true });
    assert.equal((await store.list(primary)).profiles.length, 2, 'another account cannot delete it');
    assert.deepEqual(await store.delete(primary, { profileId: id, expectedVersion: 2 }), { profileId: id, deleted: true });
    assert.deepEqual(await store.delete(primary, { profileId: id, expectedVersion: 2 }), { profileId: id, deleted: true });
    assert.deepEqual((await store.list(primary)).profiles.map(item => item.name), ['Acme Fixtures']);
  });

  await t.test('a record that does not belong to the account is reported as corrupt, never trusted', async () => {
    const raw = await values(key(primary));
    await values(key(other), raw);
    await assert.rejects(store.list(other), { code: 'clients_corrupt' });
  });

  await t.test('the profile limit is enforced', async () => {
    const owner = { accountKey: 'f'.repeat(64) };
    key(owner);
    for (let index = 0; index < MAX_CLIENT_PROFILES; index += 1) {
      await store.save(owner, { profileId: randomUUID(), expectedVersion: 0, profile: profile({ name: `Client ${index}` }) });
    }
    await assert.rejects(store.save(owner, { profileId: randomUUID(), expectedVersion: 0, profile: profile() }),
      { code: 'clients_limit' });
  });
}

test('client profile store logic (portable script emulation)', async t => {
  const memory = memoryCommand();
  await exerciseStore(t, memory.command, async (key, value) => {
    if (value !== undefined) { memory.values.set(key, value); return undefined; }
    return memory.values.has(key) ? memory.values.get(key) : null;
  });
});

test('client profile store concurrent writers never lose a profile (portable)', async () => {
  const memory = memoryCommand();
  const store = createInvoiceClientsStore({ config: config(), command: memory.command });
  await Promise.all(Array.from({ length: 3 }, (_, index) =>
    store.save(primary, { profileId: randomUUID(), expectedVersion: 0, profile: profile({ name: `Writer ${index}` }) })));
  assert.equal((await store.list(primary)).profiles.length, 3);
});

// The owner's former default client is added once, as a saved profile.
async function exerciseSeeds(t, command, values, registerKey = () => {}) {
  const cfg = config(), owner = { accountKey: 'a'.repeat(64) }, customer = { accountKey: 'b'.repeat(64) };
  const seedProfiles = identity => (identity.accountKey === owner.accountKey ? OWNER_CLIENT_SEEDS : []);
  const store = createInvoiceClientsStore({ config: cfg, command, seedProfiles });
  const key = identity => { const name = `invoice:clients:v1:{${cfg.scope}:${identity.accountKey}}`; registerKey(name); return name; };
  key(owner); key(customer);

  await t.test('the owner finds DY saved on first open; customers get nothing', async () => {
    const { profiles } = await store.list(owner);
    assert.equal(profiles.length, 1);
    assert.deepEqual({ ...profiles[0], id: 'x', createdAt: 'x', updatedAt: 'x' },
      { id: 'x', version: 1, createdAt: 'x', updatedAt: 'x', ...OWNER_CLIENT_SEEDS[0].profile });
    assert.equal(profiles[0].name, 'DY Concrete Pumps Inc.');
    assert.equal(profiles[0].address, '10720-48St. SE, Calgary, Alberta, Canada T2C 3E1');
    assert.deepEqual(JSON.parse(await values(key(owner))).seeds, ['dy-concrete-pumps']);
    assert.deepEqual(await store.list(owner), { profiles }, 'listing again never duplicates it');
    assert.deepEqual(await store.list(customer), { profiles: [] });
    assert.equal(await values(key(customer)), null, 'a customer list writes nothing');
  });

  await t.test('DY behaves like any profile and stays deleted once deleted', async () => {
    const [dy] = (await store.list(owner)).profiles;
    const replaced = await store.save(owner, { profileId: dy.id, expectedVersion: 1,
      profile: { ...OWNER_CLIENT_SEEDS[0].profile, rate: '85', gst: true } });
    assert.equal(replaced.profile.version, 2);
    assert.deepEqual(JSON.parse(await values(key(owner))).seeds, ['dy-concrete-pumps'], 'writes keep the seed record');
    await store.delete(owner, { profileId: dy.id, expectedVersion: 2 });
    assert.deepEqual(await store.list(owner), { profiles: [] });
    assert.deepEqual(JSON.parse(await values(key(owner))).seeds, ['dy-concrete-pumps']);
  });

  await t.test('an owner who already saved clients keeps them; a same-named DY is never duplicated', async () => {
    const other = randomUUID(), base = { version: 1, createdAt: '2026-11-30T21:00:00.000Z', updatedAt: '2026-11-30T21:00:00.000Z' };
    const legacy = (profiles) => JSON.stringify({ accountKey: owner.accountKey, profiles, schemaVersion: 1, scope: cfg.scope });
    await values(key(owner), legacy([{ id: other, ...base, ...profile({ name: 'Acme Fixtures' }) }]));
    assert.deepEqual((await store.list(owner)).profiles.map(item => item.name), ['Acme Fixtures', 'DY Concrete Pumps Inc.']);

    const mine = randomUUID();
    await values(key(owner), legacy([{ id: mine, ...base, ...profile({ name: 'dy concrete pumps inc.', rate: '90' }) }]));
    const { profiles } = await store.list(owner);
    assert.deepEqual(profiles.map(item => [item.id, item.rate]), [[mine, '90']]);
    assert.deepEqual(JSON.parse(await values(key(owner))).seeds, ['dy-concrete-pumps']);
  });

  await t.test('records without seeds keep their original shape', async () => {
    const plainOwner = { accountKey: 'e'.repeat(64) };
    key(plainOwner);
    await store.save(plainOwner, { profileId: randomUUID(), expectedVersion: 0, profile: profile() });
    assert.deepEqual(Object.keys(JSON.parse(await values(key(plainOwner)))).sort(), ['accountKey', 'profiles', 'schemaVersion', 'scope']);
    await values(key(plainOwner), JSON.stringify({ ...JSON.parse(await values(key(plainOwner))), seeds: [] }));
    await assert.rejects(store.list(plainOwner), { code: 'clients_corrupt' }, 'an empty seed list is never written');
  });
}

test('owner client seeds (portable script emulation)', async t => {
  const memory = memoryCommand();
  await exerciseSeeds(t, memory.command, async (key, value) => {
    if (value !== undefined) { memory.values.set(key, value); return undefined; }
    return memory.values.has(key) ? memory.values.get(key) : null;
  });
});

test('owner client seeds follow the configured administrator only', () => {
  const env = { AUTH_ADMIN_SUBJECTS: '["auth0|fictional-owner"]', AUTH0_ISSUER: 'https://fictional.auth.example/' };
  const ownerIdentity = createMetabloomAccountIdentity({ issuer: 'https://fictional.auth.example/', subject: 'auth0|fictional-owner' });
  const customerIdentity = createMetabloomAccountIdentity({ issuer: 'https://fictional.auth.example/', subject: 'auth0|fictional-customer' });
  assert.equal(invoiceClientSeedsFor(ownerIdentity, env), OWNER_CLIENT_SEEDS);
  assert.deepEqual(invoiceClientSeedsFor(customerIdentity, env), []);
  assert.deepEqual(invoiceClientSeedsFor(ownerIdentity, {}), [], 'an unconfigured owner seeds nothing');
  assert.equal(OWNER_CLIENT_SEEDS.length, 1);
  assert.equal(OWNER_CLIENT_SEEDS[0].profile.name, 'DY Concrete Pumps Inc.');
});

const runtime = redisRuntime();
test('client profile store against native Redis', {
  skip: !runtime.available && !runtime.required ? 'redis-server unavailable; set METABLOOM_SAVED_WORK_TEST_REQUIRE_REDIS=1 to require native verification' : false,
}, async t => {
  const redis = await startDisposableRedis(runtime);
  t.after(() => redis.dispose());
  await exerciseStore(t, redis.command, async (key, value) => {
    if (value !== undefined) { await redis.command(['SET', key, value]); return undefined; }
    return redis.command(['GET', key]);
  }, key => redis.registerKey(key));
  await t.test('owner client seeds', async seedTest => {
    await exerciseSeeds(seedTest, redis.command, async (key, value) => {
      if (value !== undefined) { await redis.command(['SET', key, value]); return undefined; }
      return redis.command(['GET', key]);
    }, key => redis.registerKey(key));
  });
  await t.test('records are permanent strings; expiring or foreign types are corrupt', async () => {
    const cfg = config(), store = createInvoiceClientsStore({ config: cfg, command: redis.command });
    const key = `invoice:clients:v1:{${cfg.scope}:${primary.accountKey}}`;
    redis.registerKey(key);
    await store.save(primary, { profileId: randomUUID(), expectedVersion: 0, profile: profile() });
    assert.equal(await redis.command(['PTTL', key]), -1);
    await redis.command(['PEXPIRE', key, '60000']);
    await assert.rejects(store.list(primary), { code: 'clients_corrupt' });
    await redis.command(['DEL', key]);
    await redis.command(['HSET', key, 'a', 'b']);
    await assert.rejects(store.list(primary), { code: 'clients_corrupt' });
    await assert.rejects(store.save(primary, { profileId: randomUUID(), expectedVersion: 0, profile: profile() }),
      { code: 'clients_corrupt' });
  });
});

test('client profiles API: authentication, method, validation and receipts', async () => {
  const calls = [];
  const saved = { id: randomUUID(), version: 1, createdAt: '2026-11-30T21:00:00.000Z', updatedAt: '2026-11-30T21:00:00.000Z', ...profile() };
  const store = {
    async list(identity) { calls.push(['list', identity]); return { profiles: [saved] }; },
    async save(identity, input) { calls.push(['save', identity, input]); return { profile: { ...saved, id: input.profileId } }; },
    async delete(identity, input) {
      calls.push(['delete', identity, input]);
      if (input.expectedVersion === 9) throw clientsError('clients_conflict');
      return { profileId: input.profileId, deleted: true };
    },
  };
  const signedIn = async (_request, options) => { options.onAccountIdentity(primary); return null; };
  const handler = createInvoiceClientsHandler({ getStore: () => store, authenticate: signedIn });
  const invoke = async (body, { method = 'POST', headers, auth = handler } = {}) => {
    const response = apiFixture.response(), request = apiFixture.request(body);
    request.method = method;
    if (headers) Object.assign(request.headers, headers);
    await auth(request, response);
    return { status: response.statusCode, body: JSON.parse(response.body), headers: response.headers };
  };

  const listed = await invoke({ action: 'list' });
  assert.equal(listed.status, 200);
  assert.equal(listed.headers['cache-control'], 'private, no-store, no-transform');
  assert.deepEqual(listed.body.profiles, [saved]);
  assert.deepEqual(calls.at(-1), ['list', primary]);

  const profileId = randomUUID();
  const created = await invoke({ action: 'save', profileId, expectedVersion: 0, profile: profile() });
  assert.equal(created.status, 200);
  assert.equal(created.body.profile.id, profileId);
  assert.deepEqual(calls.at(-1)[2], { profileId, expectedVersion: 0, profile: profile() });

  assert.equal((await invoke({ action: 'delete', profileId, expectedVersion: 1 })).body.deleted, true);
  const conflict = await invoke({ action: 'delete', profileId, expectedVersion: 9 });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, 'clients_conflict');
  assert.match(conflict.body.requestRef, /^[a-f0-9]{12}$/);

  // The browser never names an owner, and malformed or oversized input is refused before the store.
  const before = calls.length;
  for (const body of [{ action: 'list', accountKey: other.accountKey }, { action: 'save', profileId, expectedVersion: 0,
    profile: profile({ name: '' }) }, { action: 'delete', profileId: 'nope', expectedVersion: 1 }, { action: 'drop' },
  { action: 'save', profileId, expectedVersion: 0, profile: profile({ invoiceNotes: 'x'.repeat(20000) }) }]) {
    const refused = await invoke(body);
    assert.equal(refused.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(refused.body.code, 'clients_invalid');
  }
  assert.equal((await invoke({ action: 'list' }, { headers: { 'content-type': 'text/plain' } })).status, 400);
  assert.equal((await invoke({ action: 'list' }, { method: 'GET' })).status, 405);
  assert.equal(calls.length, before);

  const signedOut = createInvoiceClientsHandler({ getStore: () => store, authenticate: async () => ({ status: 401 }) });
  assert.deepEqual((await invoke({ action: 'list' }, { auth: signedOut })).body, { code: 'clients_authentication' });
  const notAdmin = createInvoiceClientsHandler({ getStore: () => store, authenticate: async () => ({ status: 403 }) });
  assert.equal((await invoke({ action: 'list' }, { auth: notAdmin })).status, 403);
  assert.equal(calls.length, before);

  // A store answer that does not match the request is never forwarded.
  const lying = createInvoiceClientsHandler({ authenticate: signedIn, getStore: () => ({
    async save() { return { profile: { ...saved, version: 7 } }; } }) });
  const corrupt = await invoke({ action: 'save', profileId: saved.id, expectedVersion: 0, profile: profile() }, { auth: lying });
  assert.equal(corrupt.status, 500);
  assert.equal(corrupt.body.code, 'clients_corrupt');
});

test('client profiles API seeds DY for the configured owner through the real store', async () => {
  const env = { AUTH_ADMIN_SUBJECTS: '["auth0|fictional-owner"]', AUTH0_ISSUER: 'https://fictional.auth.example/' };
  const ownerIdentity = createMetabloomAccountIdentity({ issuer: 'https://fictional.auth.example/', subject: 'auth0|fictional-owner' });
  const customerIdentity = createMetabloomAccountIdentity({ issuer: 'https://fictional.auth.example/', subject: 'auth0|fictional-customer' });
  const memory = memoryCommand();
  const store = createInvoiceClientsStore({ config: config(), command: memory.command, seedProfiles: identity => invoiceClientSeedsFor(identity, env) });
  const as = identity => createInvoiceClientsHandler({ getStore: () => store,
    authenticate: async (_request, options) => { options.onAccountIdentity({ accountKey: identity.accountKey }); return null; } });
  const list = async identity => {
    const response = apiFixture.response(), request = apiFixture.request({ action: 'list' });
    request.method = 'POST';
    await as(identity)(request, response);
    return { status: response.statusCode, body: JSON.parse(response.body) };
  };
  const owner = await list(ownerIdentity);
  assert.equal(owner.status, 200);
  assert.deepEqual(owner.body.profiles.map(item => [item.name, item.address, item.currency, item.rate]),
    [['DY Concrete Pumps Inc.', '10720-48St. SE, Calgary, Alberta, Canada T2C 3E1', 'CAD', '']]);
  assert.deepEqual((await list(customerIdentity)).body, { profiles: [] });
});

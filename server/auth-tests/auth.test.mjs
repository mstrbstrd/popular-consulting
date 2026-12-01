import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import * as oidc from 'openid-client';
import passkeyAction from '../../auth0/actions/passkey-proof.js';
import { createAuthHandler } from '../auth-handler.mjs';
import { readAuthConfig, readAccountSession, readAdminSession, protectInvoiceRequest, createAuthStore, cookie,
  randomToken, SESSION_COOKIE, LOGIN_COOKIE, SESSION_SECONDS, isPrivatePath, digest, PASSKEY_CLAIM, SESSION_VERSION } from '../auth-session.mjs';

const env = Object.freeze({ AUTH_APP_ORIGIN: 'https://site.example.test', AUTH0_ISSUER: 'https://identity.example.test/',
  AUTH0_CLIENT_ID: 'fixture-client', AUTH0_CLIENT_SECRET: 'fixture-secret-not-a-credential',
  AUTH_ADMIN_SUBJECTS: '["auth0|owner"]', AUTH_REDIS_REST_URL: 'https://redis.example.test',
  AUTH_REDIS_REST_TOKEN: 'fixture-redis-not-a-credential', AUTH_SESSION_NAMESPACE: 'test',
  AUTH_SESSION_EPOCH: 'fixture-epoch-123456789', AUTH_ENVIRONMENT: 'preview', VERCEL_ENV: 'preview' });
const config = readAuthConfig(env);
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey: wrongKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
const request = (path, { method = 'GET', cookies = '', csrf, origin = config.origin, headers = {} } = {}) => new Request(`${config.origin}${path}`, {
  method, headers: { cookie: cookies, ...(method === 'POST' ? { Origin: origin, 'sec-fetch-site': 'same-origin' } : {}), ...(csrf ? { 'x-csrf-token': csrf } : {}), ...headers },
});
const cookieValue = (response, name) => response.headers.getSetCookie().find(value => value.startsWith(`${name}=`))?.split(';')[0] || '';
function fixture({ claims = {}, signingKey = privateKey, expiredTransaction = false, methods, omitAction = false, authEnv = env } = {}) {
  const records = new Map(); let transaction; let tokenRequests = 0; let failedStore = false;
  const store = {
    put: async (kind, token, value) => { if (failedStore) throw new Error('offline'); records.set(`${kind}:${token}`, structuredClone(value)); },
    get: async (kind, token, consume) => {
      if (failedStore) throw new Error('offline');
      const value = records.get(`${kind}:${token}`) || null;
      if (consume) records.delete(`${kind}:${token}`);
      return value;
    },
    remove: async (kind, token) => { if (failedStore) throw new Error('offline'); records.delete(`${kind}:${token}`); },
    allowLogin: async () => true,
  };
  const client = new oidc.Configuration({ issuer: config.issuer, authorization_endpoint: `${config.issuer}authorize`,
    token_endpoint: `${config.issuer}oauth/token`, jwks_uri: `${config.issuer}.well-known/jwks.json` }, config.clientId,
    { client_secret: config.clientSecret, id_token_signed_response_alg: 'RS256' }, oidc.ClientSecretPost(config.clientSecret));
  oidc.enableNonRepudiationChecks(client);
  client[oidc.customFetch] = async (url, options) => {
    if (url.endsWith('/jwks.json')) return Response.json({ keys: [jwk] });
    assert.equal(url, `${config.issuer}oauth/token`);
    const body = new URLSearchParams(options.body);
    assert.equal(body.get('grant_type'), 'authorization_code');
    assert.equal(body.get('code_verifier'), transaction.verifier);
    assert.equal(body.get('redirect_uri'), `${config.origin}/api/auth/callback`);
    assert.equal(body.get('client_secret'), config.clientSecret);
    tokenRequests++;
    const seconds = Math.floor(Date.now() / 1000);
    const actionClaims = {};
    if (!omitAction) await passkeyAction.onExecutePostLogin({
      secrets: { AUTH0_CLIENT_ID: config.clientId }, client: { client_id: config.clientId },
      connection: { strategy: 'auth0' }, transaction: { protocol: 'oidc-basic-profile' },
      authentication: { methods: methods ? methods(seconds) : [{ name: 'passkey', timestamp: new Date(seconds * 1000).toISOString() }] },
    }, { idToken: { setCustomClaim: (key, value) => { actionClaims[key] = value; } } });
    // Exercise the exact Action file, then sign its claims and verify through the
    // real OIDC library. No MFA/amr claim is needed for this passkey release.
    const payload = { iss: config.issuer, aud: config.clientId, sub: 'auth0|owner', nonce: transaction.nonce,
      auth_time: seconds, iat: seconds, exp: seconds + 300, name: 'Fixture admin', ...actionClaims, ...claims };
    const encoded = `${Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-key' })).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
    const id_token = `${encoded}.${sign('RSA-SHA256', Buffer.from(encoded), signingKey).toString('base64url')}`;
    return Response.json({ token_type: 'Bearer', access_token: 'fixture-not-retained', expires_in: 300, id_token });
  };
  const handler = createAuthHandler({ env: authEnv, storeFactory: () => store, getOidcConfig: async () => client });
  const begin = async () => {
    const response = await handler(request('/api/auth/login', { method: 'POST' }));
    assert.equal(response.status, 200);
    const loginCookie = cookieValue(response, LOGIN_COOKIE);
    transaction = records.get(`login:${loginCookie.split('=')[1]}`);
    if (expiredTransaction) transaction.createdAt = Date.now() - 601000;
    return { response, loginCookie, url: new URL((await response.json()).authorizationUrl), transaction };
  };
  const finish = (login, query = `code=fixture-code&state=${login.transaction.state}`) => handler(request(`/api/auth/callback?${query}`, { cookies: login.loginCookie }));
  return { handler, store, records, begin, finish, tokenRequests: () => tokenRequests, failStore: () => { failedStore = true; } };
}

test('configuration fails closed without an explicit single administrator and environment', async () => {
  for (const invalid of [{}, { ...env, AUTH_ADMIN_SUBJECTS: '[]' }, { ...env, AUTH_ADMIN_SUBJECTS: '["owner", "other"]' },
    { ...env, AUTH_APP_ORIGIN: 'http://site.example.test' }, { ...env, AUTH_APP_ORIGIN: 'https://site.example.test/redirect' },
    { ...env, AUTH_SESSION_EPOCH: 'short' }, { ...env, VERCEL_ENV: 'production' }]) assert.throws(() => readAuthConfig(invalid));
  assert.equal((await createAuthHandler({ env: {} })(request('/api/auth/session'))).status, 503);
  assert.equal(await protectInvoiceRequest(request('/work'), { env: {} }), null);
  assert.equal((await protectInvoiceRequest(request('/invoice-generator'), { env: {} })).status, 503);
  assert.equal((await protectInvoiceRequest(request('/home'), { env: {} })).status, 503);
});

test('real OIDC exchange verifies PKCE, nonce, signature and admin passkey proof, then logout revokes access', async () => {
  const f = fixture(); const login = await f.begin();
  assert.equal(login.url.origin, config.issuer.slice(0, -1));
  assert.equal(login.url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(login.url.searchParams.get('code_challenge'), await oidc.calculatePKCECodeChallenge(login.transaction.verifier));
  assert.equal(login.url.searchParams.get('prompt'), 'login');
  assert.equal(login.url.searchParams.get('max_age'), '300');
  assert.equal(login.url.searchParams.has('acr_values'), false);
  assert.match(cookieValue(login.response, LOGIN_COOKIE), /^__Host-popcon-login=[0-9a-f]{64}$/);
  const callback = await f.finish(login);
  assert.equal(callback.status, 303); assert.equal(callback.headers.get('location'), `${config.origin}/home?signed-in=1`);
  const sessionCookie = cookieValue(callback, SESSION_COOKIE);
  assert.ok(sessionCookie);
  const fullCookie = callback.headers.getSetCookie().find(value => value.startsWith(SESSION_COOKIE));
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=28800']) assert.ok(fullCookie.includes(flag));
  assert.ok(!fullCookie.includes('Domain='));
  const response = await f.handler(request('/api/auth/session', { cookies: sessionCookie }));
  const session = await response.json(); assert.equal(session.user.role, 'admin');
  assert.match(session.user.id, /^[0-9a-f]{64}$/);
  assert.equal(await protectInvoiceRequest(request('/invoice-generator/index.html', { cookies: sessionCookie }), { env, storeFactory: () => f.store }), null);
  assert.equal(await protectInvoiceRequest(request('/home', { cookies: sessionCookie }), { env, storeFactory: () => f.store }), null);
  assert.equal(await protectInvoiceRequest(request('/_private/invoice/app-test.js', { cookies: sessionCookie }), { env, storeFactory: () => f.store }), null);
  const record = [...f.records.values()][0];
  assert.equal(record.expiresAt - record.issuedAt, SESSION_SECONDS * 1000);
  assert.equal(record.version, SESSION_VERSION); assert.equal(record.authenticationMethod, 'passkey');
  assert.ok(Number.isSafeInteger(record.authenticatedAt)); assert.ok(!('mfa' in record));
  assert.ok(!JSON.stringify(record).includes('access_token')); assert.ok(!JSON.stringify(record).includes('fixture-not-retained'));
  assert.equal((await f.handler(request('/api/auth/logout', { method: 'POST', cookies: sessionCookie }))).status, 403);
  const logout = await f.handler(request('/api/auth/logout', { method: 'POST', cookies: sessionCookie, csrf: session.csrfToken }));
  assert.equal(logout.status, 200); assert.equal((await logout.json()).loggedOut, true);
  assert.equal((await f.handler(request('/api/auth/session', { cookies: sessionCookie })).then(r => r.json())).authenticated, false);
  assert.equal((await protectInvoiceRequest(request('/_private/invoice/app-test.js', { cookies: sessionCookie }), { env, storeFactory: () => f.store })).status, 401);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
});

for (const [name, claims] of Object.entries({ nonAdmin: { sub: 'auth0|other' },
  forgedRole: { sub: 'auth0|other', role: 'admin' }, wrongIssuer: { iss: 'https://attacker.example.test/' },
  wrongAudience: { aud: 'other-client' }, wrongNonce: { nonce: 'wrong' }, expired: { exp: 1 }, staleAuthentication: { auth_time: 1 } })) {
  test(`OIDC refuses ${name}`, async () => {
    const f = fixture({ claims }); const login = await f.begin(); const response = await f.finish(login);
    assert.match(response.headers.get('location'), /error=denied$/);
    assert.equal(cookieValue(response, SESSION_COOKIE), ''); assert.equal(f.records.size, 0);
  });
}
test('a correctly shaped ID token signed by an unknown key is refused', async () => {
  const f = fixture({ signingKey: wrongKey }); const response = await f.finish(await f.begin());
  assert.match(response.headers.get('location'), /error=denied$/); assert.equal(f.records.size, 0);
});
test('transaction is one-use, browser-bound, expires, and rejects mismatched state before exchange', async () => {
  const f = fixture(); const login = await f.begin();
  const otherBrowser = await f.handler(request(`/api/auth/callback?code=x&state=${login.transaction.state}`));
  assert.match(otherBrowser.headers.get('location'), /denied$/); assert.equal(f.tokenRequests(), 0);
  const badState = await f.finish(login, 'code=x&state=bad');
  assert.match(badState.headers.get('location'), /denied$/); assert.equal(f.tokenRequests(), 0);
  const replay = await f.finish(login); assert.match(replay.headers.get('location'), /denied$/); assert.equal(f.tokenRequests(), 0);
  const expired = fixture({ expiredTransaction: true }); const response = await expired.finish(await expired.begin());
  assert.match(response.headers.get('location'), /denied$/); assert.equal(expired.tokenRequests(), 0);
  const good = fixture(); const valid = await good.begin(); await good.finish(valid); await good.finish(valid); assert.equal(good.tokenRequests(), 1);
});
test('cross-origin and GET state changes are rejected, independent of a browser role flag', async () => {
  const f = fixture();
  for (const action of ['login', 'logout']) {
    assert.equal((await f.handler(request(`/api/auth/${action}`))).status, 405);
    assert.equal((await f.handler(request(`/api/auth/${action}`, { method: 'POST', origin: 'https://attacker.example.test', headers: { role: 'admin' } }))).status, 403);
  }
  assert.equal((await f.handler(new Request('https://evil.example.test/api/auth/session'))).status, 403);
  assert.equal((await f.handler(request('/api/auth/login', { method: 'POST', headers: { 'content-length': '513' } }))).status, 413);
  f.store.allowLogin = async () => false;
  assert.equal((await f.handler(request('/api/auth/login', { method: 'POST' }))).status, 429);
});
test('forged, expired, removed-admin and duplicate-cookie sessions cannot open the editor', async () => {
  const f = fixture(); const login = await f.begin(); const done = await f.finish(login);
  const cookies = cookieValue(done, SESSION_COOKIE); const token = cookies.split('=')[1];
  const sessionRequest = request('/invoice-generator', { cookies });
  assert.ok(await readAdminSession(sessionRequest, config, f.store));
  assert.equal(await readAdminSession(sessionRequest, { ...config, adminSubjects: ['other'] }, f.store), null);
  assert.equal(await readAdminSession(sessionRequest, config, f.store, Date.now() + SESSION_SECONDS * 1000 + 1000), null);
  assert.equal(await readAdminSession(request('/invoice-generator', { cookies: `${cookies}; ${cookies}` }), config, f.store), null);
  f.records.get(`session:${token}`).authenticationMethod = 'pwd';
  assert.equal(await readAdminSession(sessionRequest, config, f.store), null);
  assert.equal(await readAdminSession(request('/invoice-generator', { cookies: `${SESSION_COOKIE}=admin` }), config, f.store), null);
});
test('store outage does not authorize a page or report successful logout', async () => {
  const f = fixture(); const done = await f.finish(await f.begin()); const cookies = cookieValue(done, SESSION_COOKIE);
  f.failStore();
  const denied = await protectInvoiceRequest(request('/invoice-generator', { cookies }), { env, storeFactory: () => f.store });
  assert.equal(denied.status, 503);
  const logout = await f.handler(request('/api/auth/logout', { method: 'POST', cookies }));
  assert.equal(logout.status, 503); assert.deepEqual(logout.headers.getSetCookie(), []);
});
test('all private URL aliases are gated and public routes remain independent of auth configuration', async () => {
  for (const path of ['/invoice-generator', '/invoice-generator/', '/invoice-generator/index.html', '/invoice-generator/other',
    '/orb', '/orb/', '/orb/index.html', '/%6frb',
    '/home', '/home/', '/home/index.html', '/home/other', '/%68ome', '/%2568ome/index.html', '/static%2f..%2fhome/index.html', '/HOME', '/home;other',
    '/_private/invoice/app.js', '/%69nvoice-generator/index.html', '/%5Fprivate/invoice/app.js', '/%255Fprivate/invoice/app.js', '/static/..%2f_private/invoice/app.js', '//_private/invoice/app.js', '/static%2f..%2finvoice-generator/index.html']) {
    assert.equal(isPrivatePath(path), true, path);
    const result = await protectInvoiceRequest(request(path), { env, storeFactory: () => fixture().store });
    assert.ok([401, 303].includes(result.status), path);
    assert.match(result.headers.get('Cache-Control'), /no-store/);
  }
  for (const path of ['/', '/work', '/engineering', '/login', '/popcan', '/dither-canvas', '/homepage', '/static/js/public.js']) assert.equal(await protectInvoiceRequest(request(path), { env: {} }), null);
});
test('home GET/HEAD requests require a live session, canonical origin and available store', async () => {
  const f = fixture(); const done = await f.finish(await f.begin()); const cookies = cookieValue(done, SESSION_COOKIE);
  const options = { env, storeFactory: () => f.store };
  for (const method of ['GET', 'HEAD']) {
    for (const path of ['/home', '/home/', '/home/index.html']) {
      const denied = await protectInvoiceRequest(request(path, { method }), options);
      assert.equal(denied.status, 303);
      assert.equal(denied.headers.get('location'), `${config.origin}/login`);
      assert.match(denied.headers.get('Cache-Control'), /private, no-store/);
      assert.equal(await protectInvoiceRequest(request(path, { method, cookies }), options), null);
      assert.equal((await protectInvoiceRequest(request(path, { method, cookies }), { ...options, now: Date.now() + SESSION_SECONDS * 1000 + 1000 })).status, 303);
    }
  }
  assert.equal((await protectInvoiceRequest(new Request('https://alias.example.test/home', { headers: { cookie: cookies } }), options)).status, 403);
  assert.equal((await protectInvoiceRequest(request('/home', { method: 'POST', cookies }), options)).status, 405);
  f.failStore();
  assert.equal((await protectInvoiceRequest(request('/home', { cookies }), options)).status, 503);
});
test('Redis adapter hashes opaque keys, namespaces sessions and uses atomic one-use transactions', async () => {
  const calls = []; let result = 'OK';
  const store = createAuthStore(config, async (_url, options) => { calls.push(JSON.parse(options.body)); return Response.json({ result }); });
  const token = randomToken(); await store.put('session', token, { fixture: true }, 60);
  assert.equal(calls[0][0], 'SET'); assert.ok(calls[0][1].endsWith(await digest(token))); assert.ok(!calls[0][1].includes(token));
  assert.deepEqual(calls[0].slice(-3), ['EX', 60, 'NX']);
  result = null; await store.get('login', token, true); assert.equal(calls[1][0], 'GETDEL');
  result = 1; await store.remove('session', token); assert.equal(calls[2][0], 'DEL');
  await store.allowLogin('127.0.0.1'); assert.equal(calls[3][0], 'EVAL'); assert.ok(!JSON.stringify(calls[3]).includes('127.0.0.1'));
  const unavailable = createAuthStore(config, async () => Response.json({ error: 'oops' }));
  await assert.rejects(unavailable.get('session', token));
  assert.throws(() => cookie(SESSION_COOKIE, 'injection;admin=true', 1));
});


const methodsAt = (name, seconds) => [{ name, timestamp: new Date(seconds * 1000).toISOString() }];
for (const name of ['pwd', 'mfa', 'federated', 'email', 'mock']) {
  test(`a real signed ${name} login without a passkey cannot create an admin session`, async () => {
    const f = fixture({ methods: seconds => methodsAt(name, seconds) });
    const response = await f.finish(await f.begin());
    assert.equal(response.headers.get('location'), `${config.origin}/login?error=passkey_required`);
    assert.equal(cookieValue(response, SESSION_COOKIE), ''); assert.equal(f.records.size, 0);
  });
}
test('a missing Action is not replaced by amr, role, enrollment metadata or browser flags', async () => {
  const f = fixture({ omitAction: true, claims: {
    amr: ['phr', 'mfa'], role: 'admin', passkey: true, user_metadata: { passkey: true },
    authentication_methods: [{ type: 'passkey', confirmed: true }],
  } });
  const login = await f.begin();
  const response = await f.finish(login, `code=x&state=${login.transaction.state}&passkey=true&role=admin`);
  assert.equal(response.headers.get('location'), `${config.origin}/login?error=passkey_required`);
  assert.equal(cookieValue(response, SESSION_COOKIE), ''); assert.equal(f.records.size, 0);
});
for (const [name, proof] of Object.entries({
  absent: undefined, null: null, boolean: true, string: 'passkey', array: [],
  malformed: { version: 1, method: 'passkey' },
  stringTimestamp: { version: 1, method: 'passkey', authenticatedAt: '123' },
  oldProof: { version: 1, method: 'passkey', authenticatedAt: 1 },
  wrongVersion: { version: 2, method: 'passkey', authenticatedAt: 1 },
  password: { version: 1, method: 'pwd', authenticatedAt: 1 },
  extraKey: { version: 1, method: 'passkey', authenticatedAt: 1, admin: true },
})) {
  test(`signed ${name} passkey proof still fails closed`, async () => {
    const f = fixture({ claims: { [PASSKEY_CLAIM]: proof } });
    const response = await f.finish(await f.begin());
    assert.equal(response.headers.get('location'), `${config.origin}/login?error=passkey_required`);
    assert.equal(cookieValue(response, SESSION_COOKIE), ''); assert.equal(f.records.size, 0);
  });
}
test('a newer password login cannot reuse a passkey from the same Auth0 session', async () => {
  const f = fixture({ methods: seconds => [...methodsAt('passkey', seconds - 1), ...methodsAt('pwd', seconds)] });
  const response = await f.finish(await f.begin());
  assert.equal(response.headers.get('location'), `${config.origin}/login?error=passkey_required`);
  assert.equal(f.records.size, 0);
});
test('enrollment/password callback grants nothing; a subsequent passkey login can succeed', async () => {
  let enrolled = false;
  const f = fixture({ methods: seconds => methodsAt(enrolled ? 'passkey' : 'pwd', seconds) });
  const first = await f.begin(); const response = await f.finish(first);
  assert.equal(cookieValue(response, SESSION_COOKIE), ''); assert.equal(f.records.size, 0);
  enrolled = true;
  const callback = await f.finish(await f.begin());
  const cookies = cookieValue(callback, SESSION_COOKIE);
  assert.ok(cookies);
  assert.equal(await protectInvoiceRequest(request('/invoice-generator', { cookies }), { env, storeFactory: () => f.store }), null);
  assert.equal(cookieValue(await f.finish(first), SESSION_COOKIE), '');
});
test('session schema never upgrades old MFA or password sessions into passkey access', async () => {
  const f = fixture(); const response = await f.finish(await f.begin());
  const cookies = cookieValue(response, SESSION_COOKIE); const token = cookies.split('=')[1];
  const original = structuredClone(f.records.get(`session:${token}`));
  for (const patch of [{ version: 1, mfa: true }, { authenticationMethod: 'mfa', mfa: true },
    { authenticationMethod: 'pwd' }, { authenticatedAt: '123' }, { authenticatedAt: 1 },
    { authenticatedAt: Math.floor(original.issuedAt / 1000) + 31 }]) {
    f.records.set(`session:${token}`, { ...original, ...patch });
    assert.equal(await readAdminSession(request('/invoice-generator', { cookies }), config, f.store), null);
    assert.equal((await protectInvoiceRequest(request('/_private/invoice/app.js', { cookies }), { env, storeFactory: () => f.store })).status, 401);
  }
});


test('customer membership is optional, bounded, unique and separate from administrator configuration', () => {
  assert.deepEqual(readAuthConfig(env).customerSubjects, []);
  const customers = readAuthConfig({ ...env, AUTH_CUSTOMER_SUBJECTS: '["auth0|alice", "auth0|bob"]' });
  assert.deepEqual(customers.customerSubjects, ['auth0|alice', 'auth0|bob']);
  assert.ok(Object.isFrozen(customers.customerSubjects));
  for (const value of ['', 'null', '{}', '"auth0|alice"', '["auth0|alice", "auth0|alice"]',
    '["auth0|owner"]', '[""]', '["auth0| alice"]', '[null]', JSON.stringify(['x'.repeat(201)]),
    JSON.stringify(Array.from({ length: 101 }, (_, index) => `auth0|${index}`))]) {
    assert.throws(() => readAuthConfig({ ...env, AUTH_CUSTOMER_SUBJECTS: value }));
  }
});

test('approved customer completes verified OIDC login, opens tools, and cannot become administrator', async () => {
  const authEnv = { ...env, AUTH_CUSTOMER_SUBJECTS: '["auth0|alice", "auth0|bob"]' };
  const customerConfig = readAuthConfig(authEnv);
  const f = fixture({ authEnv, claims: { sub: 'auth0|alice', name: 'Alice', role: 'admin',
    user_metadata: { role: 'admin' } } });
  const done = await f.finish(await f.begin());
  const cookies = cookieValue(done, SESSION_COOKIE);
  assert.ok(cookies);
  const req = request('/api/auth/session', { cookies, headers: { role: 'admin', 'x-account-key': 'forged' } });
  const data = await (await f.handler(req)).json();
  assert.equal(data.authenticated, true);
  assert.equal(data.user.role, 'customer');
  assert.equal(data.user.id, await digest(`${config.issuer}\nauth0|alice`));
  assert.equal(await readAdminSession(req, customerConfig, f.store), null);
  assert.equal((await readAccountSession(req, customerConfig, f.store)).role, 'customer');
  const token = cookies.split('=')[1];
  const record = f.records.get(`session:${token}`);
  assert.equal(Object.hasOwn(record, 'role'), false, 'Roles are not persisted as authority');
  record.role = 'admin';
  assert.equal((await readAccountSession(req, customerConfig, f.store)).role, 'customer');
  assert.equal(await readAdminSession(req, customerConfig, f.store), null);
  for (const path of ['/home', '/orb', '/calendar', '/invoice-generator', '/_private/invoice/app.js']) {
    assert.equal(await protectInvoiceRequest(request(path, { cookies }), { env: authEnv, storeFactory: () => f.store }), null, path);
  }
  assert.equal((await f.handler(request('/api/auth/logout', { method: 'POST', cookies }))).status, 403);
  assert.equal((await f.handler(request('/api/auth/logout', { method: 'POST', cookies, csrf: data.csrfToken }))).status, 200);
  assert.equal(await readAccountSession(req, customerConfig, f.store), null);
});

test('customer removal revokes a live session without disturbing the existing administrator', async () => {
  const authEnv = { ...env, AUTH_CUSTOMER_SUBJECTS: '["auth0|alice"]' };
  const f = fixture({ authEnv, claims: { sub: 'auth0|alice' } });
  const cookies = cookieValue(await f.finish(await f.begin()), SESSION_COOKIE);
  const req = request('/api/auth/session', { cookies });
  assert.equal((await (await f.handler(req)).json()).user.role, 'customer');
  authEnv.AUTH_CUSTOMER_SUBJECTS = '[]';
  assert.deepEqual(await (await f.handler(req)).json(), { authenticated: false });
  assert.equal((await protectInvoiceRequest(request('/home', { cookies }), { env: authEnv, storeFactory: () => f.store })).status, 303);
  const owner = fixture();
  const ownerCookies = cookieValue(await owner.finish(await owner.begin()), SESSION_COOKIE);
  assert.equal((await readAccountSession(request('/home', { cookies: ownerCookies }), config, owner.store)).role, 'admin');
  assert.ok(await readAdminSession(request('/home', { cookies: ownerCookies }), config, owner.store));
});

test('customers still require a valid fresh passkey and an explicit current invitation', async () => {
  for (const options of [
    { claims: { sub: 'auth0|alice', role: 'customer' } },
    { authEnv: { ...env, AUTH_CUSTOMER_SUBJECTS: '["auth0|bob"]' }, claims: { sub: 'auth0|alice', role: 'admin' } },
    { authEnv: { ...env, AUTH_CUSTOMER_SUBJECTS: '["auth0|alice"]' }, claims: { sub: 'auth0|alice' }, omitAction: true },
    { authEnv: { ...env, AUTH_CUSTOMER_SUBJECTS: '["auth0|alice"]' }, claims: { sub: 'auth0|alice' }, methods: seconds => methodsAt('pwd', seconds) },
  ]) {
    const f = fixture(options);
    const done = await f.finish(await f.begin());
    assert.match(done.headers.get('location'), /error=(denied|passkey_required)$/);
    assert.equal(cookieValue(done, SESSION_COOKIE), '');
    assert.equal(f.records.size, 0);
  }
});

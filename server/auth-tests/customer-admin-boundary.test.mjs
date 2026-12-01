import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { SESSION_COOKIE, SESSION_VERSION, SESSION_SECONDS } from '../auth-session.mjs';

const require = createRequire(import.meta.url);
const { createSmsConsentHandler } = require('../../api/sms-consent');
const fixture = {
  AUTH_APP_ORIGIN: 'https://site.example.test', AUTH0_ISSUER: 'https://identity.example.test/',
  AUTH0_CLIENT_ID: 'fixture-client', AUTH0_CLIENT_SECRET: 'fixture-secret-not-a-credential',
  AUTH_ADMIN_SUBJECTS: '["auth0|owner"]', AUTH_CUSTOMER_SUBJECTS: '["auth0|customer"]',
  AUTH_REDIS_REST_URL: 'https://redis.example.test', AUTH_REDIS_REST_TOKEN: 'fixture-redis-not-a-credential',
  AUTH_SESSION_NAMESPACE: 'admin-boundary', AUTH_SESSION_EPOCH: 'fixture-epoch-123456789',
  AUTH_ENVIRONMENT: 'preview', VERCEL_ENV: 'preview',
};

// Exercise the API's real administrator guard, not an injected authentication result.
test('approved customer cannot read or change owner SMS consent even with a forged admin role', async () => {
  const previousEnv = { ...process.env };
  const originalFetch = globalThis.fetch;
  let storeCalls = 0;
  let sessionReads = 0;
  const issuedAt = Date.now() - 1000;
  const record = { version: SESSION_VERSION, issuer: fixture.AUTH0_ISSUER, subject: 'auth0|customer',
    role: 'admin', authenticationMethod: 'passkey', authenticatedAt: Math.floor(issuedAt / 1000),
    csrf: 'c'.repeat(64), name: 'Fixture', issuedAt, expiresAt: issuedAt + SESSION_SECONDS * 1000 };
  try {
    Object.assign(process.env, fixture);
    globalThis.fetch = async (url, options) => {
      assert.equal(String(url), fixture.AUTH_REDIS_REST_URL);
      assert.equal(JSON.parse(options.body)[0], 'GET');
      sessionReads++;
      return Response.json({ result: JSON.stringify(record) });
    };
    const handler = createSmsConsentHandler({ getStore: () => {
      storeCalls++;
      return async () => ({ record: null });
    } });
    for (const method of ['GET', 'POST']) {
      const request = { method, headers: { host: 'site.example.test', origin: fixture.AUTH_APP_ORIGIN,
        cookie: `${SESSION_COOKIE}=${'a'.repeat(64)}`, 'sec-fetch-site': 'same-origin',
        'x-csrf-token': record.csrf, role: 'admin' } };
      Object.defineProperty(request, 'body', { get: () => assert.fail('Customer body must not be read') });
      const response = { headers: {}, setHeader(name, value) { this.headers[name] = value; },
        end(body) { this.body = JSON.parse(body); } };
      await handler(request, response);
      assert.equal(response.statusCode, 401, method);
      assert.deepEqual(response.body, { error: 'authentication_required' });
      assert.match(response.headers['Cache-Control'], /no-store/);
    }
    assert.equal(sessionReads, 2);
    assert.equal(storeCalls, 0, 'Customer cannot reach owner consent storage');

    record.subject = 'auth0|owner';
    const response = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
    await handler({ method: 'GET', headers: { host: 'site.example.test',
      cookie: `${SESSION_COOKIE}=${'a'.repeat(64)}` } }, response);
    assert.equal(response.statusCode, 200, 'Existing owner retains access');
    assert.equal(storeCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(fixture)) {
      if (previousEnv[key] === undefined) delete process.env[key]; else process.env[key] = previousEnv[key];
    }
  }
});

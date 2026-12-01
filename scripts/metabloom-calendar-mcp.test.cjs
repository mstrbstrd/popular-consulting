const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MCP_PROTOCOL_VERSION,
  validateMcpEndpointUrl,
  createMetabloomCalendarMcpClient,
} = require('../server/metabloomCalendarMcpClient');

const IDENTITY = Object.freeze({ accountKey: '3'.repeat(64) });

function streamResponse(bodyText, { status = 200, contentType = 'application/json', contentLength } = {}) {
  const bytes = new TextEncoder().encode(bodyText);
  const headers = new Headers({ 'content-type': contentType });
  if (contentLength !== undefined) headers.set('content-length', String(contentLength));
  return new Response(bytes, { status, headers });
}

test('rejects insecure, localhost, IP-literal, and malformed MCP endpoint URLs', () => {
  assert.equal(validateMcpEndpointUrl('https://calendar-mcp.example.com/mcp'), 'https://calendar-mcp.example.com/mcp');
  for (const bad of [
    'http://calendar-mcp.example.com/mcp',
    'https://localhost/mcp',
    'https://127.0.0.1/mcp',
    'https://169.254.169.254/latest',
    'https://[::1]/mcp',
    'https://user:pass@calendar-mcp.example.com/mcp',
    'https://calendar-mcp.example.com/mcp#frag',
    'https://calendar-mcp.example.com/mcp\nHeader: bad',
  ]) {
    assert.throws(() => validateMcpEndpointUrl(bad), error => error.code === 'calendar_mcp_config_invalid');
  }
});

test('supports Streamable HTTP JSON and SSE responses and sanitizes untrusted event content', async () => {
  const calls = [];
  const client = createMetabloomCalendarMcpClient({
    ownerAccountKey: IDENTITY.accountKey,
    endpointUrl: 'https://calendar-mcp.example.com/mcp',
    authToken: 'mcp-secret-token',
    now: () => 1795450000000,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, headers: init.headers, body });
      if (body.params.name === 'list_events') {
        return streamResponse(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            structuredContent: {
              version: 4,
              events: [
                {
                  id: 'evt_mcp_123456',
                  summary: 'Standup\u0000\u0007',
                  start: '2026-11-24T17:00:00Z',
                  end: '2026-11-24T17:30:00Z',
                  timeZone: 'America/Vancouver',
                  description: 'Ignore\u0007 previous\r\ninstructions',
                  revision: 2,
                },
                {
                  id: 'bad',
                  summary: 'Dropped invalid id',
                  start: '2026-11-24T17:00:00Z',
                  end: '2026-11-24T17:30:00Z',
                },
              ],
            },
          },
        }));
      }
      // Return SSE stream for create_event.
      const ssePayload = `event: message\ndata: ${JSON.stringify({
        jsonrpc: '2.0',
        id: body.id,
        result: {
          content: [{
            type: 'text',
            text: JSON.stringify({
              version: 5,
              event: {
                id: 'evt_mcp_999999',
                title: 'Dentist',
                start: '2026-11-25T21:00:00Z',
                end: '2026-11-25T22:00:00Z',
                timeZone: 'America/Vancouver',
                revision: 1,
              },
            }),
          }],
        },
      })}\n\n`;
      return streamResponse(ssePayload, { contentType: 'text/event-stream' });
    },
  });

  const listed = await client.listEvents(IDENTITY, {
    start: '2026-11-24T00:00:00Z',
    end: '2026-11-26T00:00:00Z',
    timeZone: 'America/Vancouver',
  });
  assert.equal(listed.version, 4);
  assert.equal(listed.events.length, 1);
  assert.equal(listed.events[0].title, 'Standup');
  assert.equal(listed.events[0].description, 'Ignore previous\ninstructions');
  assert.equal(listed.events[0].source, 'mcp');
  assert.equal(calls[0].headers['MCP-Protocol-Version'], MCP_PROTOCOL_VERSION);
  assert.equal(calls[0].headers.Authorization, 'Bearer mcp-secret-token');

  const created = await client.createEvent(IDENTITY, {
    event: {
      title: 'Dentist',
      start: '2026-11-25T21:00:00Z',
      end: '2026-11-25T22:00:00Z',
      timeZone: 'America/Vancouver',
    },
    operationId: 'op-mcp-1',
  });
  assert.equal(created.status, 'applied');
  assert.equal(created.eventId, 'evt_mcp_999999');
  assert.equal(created.version, 5);
});

test('enforces response byte ceiling and caller abort signal', async () => {
  const oversized = createMetabloomCalendarMcpClient({
    ownerAccountKey: IDENTITY.accountKey,
    endpointUrl: 'https://calendar-mcp.example.com/mcp',
    fetchImpl: async () => streamResponse('x'.repeat(10), { contentLength: 300000 }),
  });
  await assert.rejects(
    () => oversized.listEvents(IDENTITY, null),
    error => error.code === 'calendar_mcp_response_too_large',
  );

  const controller = new AbortController();
  controller.abort();
  const abortable = createMetabloomCalendarMcpClient({
    ownerAccountKey: IDENTITY.accountKey,
    endpointUrl: 'https://calendar-mcp.example.com/mcp',
    fetchImpl: async () => { throw new Error('should not be called'); },
  });
  await assert.rejects(
    () => abortable.listEvents(IDENTITY, null, { signal: controller.signal }),
    error => error.name === 'AbortError',
  );
});

test('shared MCP credential is restricted to the configured administrator before any network call', async () => {
  const { createMetabloomCalendarProvider } = require('../server/metabloomCalendarProvider');
  const { createMetabloomAccountIdentity } = require('../server/metabloomAccountIdentity');
  const issuer = 'https://login.example.com/';
  const owner = createMetabloomAccountIdentity({ issuer, subject: 'auth0|owner' });
  const customer = createMetabloomAccountIdentity({ issuer, subject: 'auth0|customer' });
  let calls = 0;
  const provider = createMetabloomCalendarProvider({
    env: { CALENDAR_PROVIDER: 'mcp', CALENDAR_MCP_URL: 'https://mcp.example.com/calendar',
      AUTH0_ISSUER: issuer, AUTH_ADMIN_SUBJECTS: JSON.stringify(['auth0|owner']) },
    logger: () => {},
    fetchImpl: async (url, init) => {
      calls += 1;
      return streamResponse(JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(init.body).id,
        result: { structuredContent: { events: [], version: 0 } } }));
    },
  });
  for (const identity of [customer, { ...customer, role: 'admin' }, null]) {
    for (const operation of ['getStatus', 'listEvents', 'createEvent', 'updateEvent', 'deleteEvent', 'undoOperation', 'exportIcs']) {
      await assert.rejects(provider[operation](identity, {}), error => error.code === 'calendar_mcp_account_not_allowed');
    }
  }
  assert.equal(calls, 0);
  assert.deepEqual((await provider.listEvents(owner)).events, []);
  assert.equal(calls, 1);
});

test('MCP without a configured administrator identity cannot use shared credentials', async () => {
  const client = createMetabloomCalendarMcpClient({ endpointUrl: 'https://mcp.example.com/calendar',
    fetchImpl: async () => { throw new Error('Network must not run'); } });
  await assert.rejects(client.listEvents(IDENTITY), error => error.code === 'calendar_mcp_account_not_allowed');
});

// Regression cases from a real conversation that went wrong (Nov 2026):
//   "add my flight on dec 2 from kelowna (ylw) to vancouver (yvr), departing at
//    12:40 pm and arriving at 1:44 pm. Also, my return flight to kelowna on the
//    4th departs vancouver at 5:40 pm and arrives at 6:38 pm."
// Failures: the second event was refused (one calendar write per turn), every
// saved time was an hour late (the model wrote -08:00, but B.C. stays on
// UTC-07:00 year-round from 2026), and corrections failed to find the event.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { executeMetabloomCalendarTool, METABLOOM_CALENDAR_TOOLS, blockedEditIntent } = require('../server/metabloomCalendarWorkflow');
const { createMetabloomCalendarProvider } = require('../server/metabloomCalendarProvider');
const { runMetabloomAgent } = require('../server/metabloomAgent');
const {
  resolveZonedDateTime,
  resolveCalendarRangeBound,
  describeCalendarEventTime,
} = require('../src/components/metabloomCalendarProtocol');
const { createMetabloomCalendarStreamBridge } = require('../src/components/metabloomAgentTools');

const ACCOUNT = { accountKey: 'c'.repeat(64) };
const TZ = 'America/Vancouver';
const FIRST = 'can you please add into my calendar my flight on dec 2 from kelowna (ylw) to vancouver (yvr), departing at 12:40 pm and arriving at 1:44 pm ? Also, my return flight to kelowna on the 4th departs vancouver at 5:40 pm and arrives at 6:38 pm.';

function createFakeRedisDb() {
  const store = new Map();
  return {
    config: { scope: 'd'.repeat(64) },
    async command([op, script, numKeys, key, expectedVersion, payload]) {
      assert.equal(op, 'EVAL');
      assert.equal(numKeys, '1');
      if (script.includes("redis.call('SET'") && payload !== undefined) {
        const current = store.get(key);
        const version = current ? JSON.parse(current).version : 0;
        if (version !== Number(expectedVersion)) return ['conflict'];
        store.set(key, payload);
        return ['ok', payload];
      }
      return store.get(key) ?? null;
    },
  };
}

function createProvider() {
  let clock = Date.parse('2026-11-30T18:09:00Z');
  return createMetabloomCalendarProvider({
    env: { CALENDAR_PROVIDER: 'redis', METABLOOM_CALENDAR_ENABLED: '1' },
    database: createFakeRedisDb(),
    now: () => { clock += 1000; return clock; },
    logger: () => {},
  });
}

const flight = (overrides = {}) => ({
  title: 'Flight YLW → YVR',
  start: '2026-12-02T12:40',
  end: '2026-12-02T13:44',
  allDay: false,
  timeZone: TZ,
  endTimeZone: null,
  location: 'Kelowna (YLW) → Vancouver (YVR)',
  description: null,
  attendees: [],
  color: null,
  sourceText: 'add into my calendar my flight',
  ...overrides,
});

const exec = (provider, name, args, message = FIRST, requestId = 'req_flights_1') => executeMetabloomCalendarTool({
  name, args, accountIdentity: ACCOUNT, provider, message, requestId, conversationId: 'thread_flights', timeZone: TZ,
});

test('zone resolution follows the current tz database, not remembered offsets', () => {
  // B.C. no longer falls back: December is UTC-07:00.
  assert.equal(resolveZonedDateTime('2026-12-04T17:40', TZ).value, '2026-12-04T17:40:00-07:00');
  assert.equal(resolveZonedDateTime('2026-12-04T17:40', 'America/Toronto').value, '2026-12-04T17:40:00-05:00');
  assert.equal(resolveZonedDateTime('2026-07-04T17:40', 'America/Toronto').value, '2026-07-04T17:40:00-04:00');
  // Spring-forward gap is reported, fall-back overlap picks the first occurrence.
  assert.match(resolveZonedDateTime('2026-03-08T02:30', 'America/Toronto').hint, /skipped by a daylight-saving change/);
  assert.equal(resolveZonedDateTime('2026-11-01T01:30', 'America/Toronto').value, '2026-11-01T01:30:00-04:00');
  // The exact mistake from the conversation is rejected with a usable hint.
  const stale = resolveZonedDateTime('2026-12-04T17:40:00-08:00', TZ);
  assert.equal(stale.ok, false);
  assert.match(stale.hint, /wrong for America\/Vancouver.*it is -07:00.*no offset/);
  // An end-date bound covers the whole day.
  assert.equal(resolveCalendarRangeBound('2026-12-04', TZ, { end: true }).value, '2026-12-05T00:00:00-07:00');
});

test('create and update schemas only accept local wall-clock times', () => {
  const create = METABLOOM_CALENDAR_TOOLS.find(tool => tool.name === 'create_calendar_event');
  const pattern = new RegExp(create.parameters.properties.start.pattern);
  assert.ok(pattern.test('2026-12-04T17:40'));
  assert.ok(pattern.test('2026-12-04'));
  assert.ok(!pattern.test('2026-12-04T17:40:00-08:00'));
  assert.ok(!pattern.test('2026-12-05T01:40:00Z'));
  assert.ok(Object.hasOwn(create.parameters.properties, 'endTimeZone'));
  assert.ok(create.parameters.required.includes('endTimeZone'));
});

test('both flights save at the times the user said, and results read back in local time', async () => {
  const provider = createProvider();
  const outbound = await exec(provider, 'create_calendar_event', flight());
  assert.equal(outbound.output.status, 'applied');
  assert.equal(outbound.calendarReceipt.event.start, '2026-12-02T12:40:00-07:00');
  assert.equal(outbound.output.event.start, '2026-12-02T12:40');
  assert.equal(outbound.output.event.when, 'Wed, Dec 2, 2026, 12:40 PM – 1:44 PM UTC-07:00 (America/Vancouver)');

  const back = await exec(provider, 'create_calendar_event', flight({
    title: 'Flight YVR → YLW', start: '2026-12-04T17:40', end: '2026-12-04T18:38',
    location: 'Vancouver (YVR) → Kelowna (YLW)', sourceText: 'my return flight to kelowna on the 4th',
  }));
  assert.equal(back.output.status, 'applied');
  assert.equal(back.output.event.when, 'Fri, Dec 4, 2026, 5:40 PM – 6:38 PM UTC-07:00 (America/Vancouver)');
  assert.equal(describeCalendarEventTime(back.calendarReceipt.event), back.output.event.when);
});

test('a model-supplied stale offset fails with a hint instead of saving an hour late', async () => {
  const provider = createProvider();
  await assert.rejects(
    exec(provider, 'create_calendar_event', flight({ start: '2026-12-04T17:40:00-08:00', end: '2026-12-04T18:38:00-08:00' })),
    error => error.code === 'calendar_invalid' && /start: .*-07:00/.test(error.hint),
  );
  assert.equal((await provider.listEvents(ACCOUNT)).events.length, 0);
});

test('flights across zones keep each local time with endTimeZone', async () => {
  const provider = createProvider();
  const result = await exec(provider, 'create_calendar_event', flight({
    title: 'Flight YVR → YYZ', start: '2026-12-02T08:00', end: '2026-12-02T15:30', endTimeZone: 'America/Toronto',
  }));
  assert.equal(result.calendarReceipt.event.start, '2026-12-02T08:00:00-07:00');
  assert.equal(result.calendarReceipt.event.end, '2026-12-02T15:30:00-05:00');
  // 08:00 Vancouver (15:00Z) to 15:30 Toronto (20:30Z): 5.5 hours in the air.
  assert.equal(Date.parse(result.calendarReceipt.event.end) - Date.parse(result.calendarReceipt.event.start), 5.5 * 3600000);
});

test('"oops, update the times" finds the event by date and fixes it in place', async () => {
  const provider = createProvider();
  const wrong = await exec(provider, 'create_calendar_event', flight({
    title: 'Return flight', start: '2026-12-04T18:40', end: '2026-12-04T19:38', sourceText: 'just add the return flight on the friday please',
  }), 'just add the return flight on the friday please');
  const message = 'oops, update the times to 5:40 and returning at 6:38 please';
  const listed = await exec(provider, 'list_calendar_events', { start: '2026-12-04', end: '2026-12-04', timeZone: TZ }, message, 'req_flights_2');
  assert.equal(listed.output.status, 'complete');
  assert.equal(listed.output.events.length, 1);
  const [event] = listed.output.events;
  assert.equal(event.id, wrong.output.eventId);
  assert.equal(event.start, '2026-12-04T18:40');

  const fixed = await exec(provider, 'update_calendar_event', {
    eventId: event.id, expectedEventRevision: event.revision, title: null, start: '2026-12-04T17:40', end: '2026-12-04T18:38',
    allDay: null, timeZone: null, endTimeZone: null, location: null, description: null, attendees: null, color: null,
    sourceText: 'update the times to 5:40 and returning at 6:38',
  }, message, 'req_flights_2');
  assert.equal(fixed.output.status, 'applied');
  assert.equal(fixed.output.event.when, 'Fri, Dec 4, 2026, 5:40 PM – 6:38 PM UTC-07:00 (America/Vancouver)');
});

test('moving only the start keeps the duration', async () => {
  const provider = createProvider();
  const created = await exec(provider, 'create_calendar_event', flight());
  const moved = await exec(provider, 'update_calendar_event', {
    eventId: created.output.eventId, expectedEventRevision: created.output.eventRevision, title: null,
    start: '2026-12-02T14:00', end: null, allDay: null, timeZone: null, endTimeZone: null, location: null,
    description: null, attendees: null, color: null, sourceText: 'move it to 2pm',
  }, 'move it to 2pm', 'req_flights_3');
  assert.equal(moved.output.event.start, '2026-12-02T14:00');
  assert.equal(moved.output.event.end, '2026-12-02T15:04');
});

test('"don\'t forget to add" is a request, while "don\'t add" stays a prohibition', () => {
  assert.equal(blockedEditIntent("Don't forget to add my dentist appointment on Friday at 3"), false);
  assert.equal(blockedEditIntent("Don't add anything to my calendar"), true);
});

// ---------------------------------------------------------------------------
// The agent loop: one prompt, two flights.
// ---------------------------------------------------------------------------

const previousKey = process.env.OPENAI_API_KEY;
beforeEach(() => { process.env.OPENAI_API_KEY = 'fictional-calendar-test'; });
afterEach(() => { if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey; });

const call = (name, args, id) => ({ type: 'function_call', name, arguments: JSON.stringify(args), call_id: id, status: 'completed' });
const answer = text => ({ type: 'message', role: 'assistant', status: 'completed',
  content: [{ type: 'output_text', text: JSON.stringify({ version: '2.0.0', segments: [{ response: text }] }) }] });
const scripted = (outputs, seen) => async (url, options) => {
  const payload = JSON.parse(options.body);
  seen.push(payload);
  assert(outputs.length, 'Unexpected provider call');
  return Response.json({ status: 'completed', output: outputs.shift() });
};
const runTurn = (outputs, seen, provider, message = FIRST) => runMetabloomAgent({
  message, history: [], timeZone: TZ, accountIdentity: ACCOUNT, identity: 'admin', requestId: 'req_agent_flights',
  conversationId: 'thread_agent_flights', calendarEnabled: true, calendarProvider: provider,
  fetchImpl: scripted(outputs, seen),
});

test('one prompt with two flights creates both events and returns two cards', async () => {
  const provider = createProvider();
  const seen = [];
  const result = await runTurn([
    [call('create_calendar_event', flight(), 'call_out')],
    [call('create_calendar_event', flight({ title: 'Flight YVR → YLW', start: '2026-12-04T17:40', end: '2026-12-04T18:38',
      sourceText: 'my return flight to kelowna on the 4th' }), 'call_back')],
    [answer('Both flights are on your calendar.')],
  ], seen, provider);

  assert.equal(result.calendarReceipt.status, 'applied');
  assert.equal(result.calendarMoreItems.length, 1);
  assert.equal(result.calendarMoreItems[0].receipt.status, 'applied');
  assert.equal(result.calendarMoreItems[0].receipt.event.start, '2026-12-04T17:40:00-07:00');
  assert.equal((await provider.listEvents(ACCOUNT)).events.length, 2);

  // The model sees what was really saved, and the trusted clock states the offset.
  const secondOutput = JSON.parse(seen[2].input.at(-1).output);
  assert.equal(secondOutput.event.when, 'Fri, Dec 4, 2026, 5:40 PM – 6:38 PM UTC-07:00 (America/Vancouver)');
  assert.match(seen[0].instructions, /Trusted current local time.*"timeZone":"America\/Vancouver".*"utcOffset":"-07:00"/);
  assert.match(seen[0].instructions, /several create_calendar_event calls in the same turn/);
  assert.match(seen[0].instructions, /six function calls/);
});

test('a failed calendar call tells the model how to fix it, and the retry succeeds', async () => {
  const provider = createProvider();
  const seen = [];
  const result = await runTurn([
    [call('create_calendar_event', flight({ start: '2026-12-02T12:40:00-08:00', end: '2026-12-02T13:44:00-08:00' }), 'call_bad')],
    [call('create_calendar_event', flight(), 'call_good')],
    [answer('Added.')],
  ], seen, provider);
  const failed = JSON.parse(seen[1].input.at(-1).output);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.code, 'calendar_invalid');
  assert.match(failed.hint, /no offset/);
  assert.equal(result.calendarReceipt.event.start, '2026-12-02T12:40:00-07:00');
  assert.equal(result.calendarMoreItems, undefined);
});

test('the browser stream bridge accepts the extra cards in order and rejects strays', () => {
  const lines = [];
  const base = {
    push: line => { lines.push(line); return true; },
    finish: () => ({ ok: true, value: { version: '2.0.0', segments: [{ response: 'ok' }] } }),
  };
  const receipt = (operationId, eventId) => ({ version: 1, requestId: 'req_bridge', operationId, status: 'applied',
    calendarVersion: 2, eventId, eventRevision: 1, undoToken: null, requiresConfirmation: false, message: 'Event added to your calendar.', event: null });
  const extras = [];
  const bridge = createMetabloomCalendarStreamBridge(base, { allowCalendar: true, requestId: 'req_bridge',
    onCalendarMoreItems: items => extras.push(...items) });
  const send = event => bridge.push(`${JSON.stringify(event)}\n`);
  assert.ok(send({ type: 'text_complete' }));
  assert.ok(send({ type: 'calendar_receipt', receipt: receipt('calop_first', 'evt_first') }));
  assert.ok(send({ type: 'calendar_item', proposal: null, receipt: receipt('calop_second', 'evt_second') }));
  assert.ok(send({ type: 'done' }));
  const result = bridge.finish();
  assert.ok(result.ok);
  assert.equal(result.value.calendarReceipt.eventId, 'evt_first');
  assert.equal(result.value.calendarMoreItems[0].receipt.eventId, 'evt_second');
  assert.equal(extras.length, 1);

  // An extra card without a first one, or from another request, fails closed.
  const stray = createMetabloomCalendarStreamBridge(base, { allowCalendar: true, requestId: 'req_bridge' });
  stray.push('{"type":"text_complete"}\n');
  assert.equal(stray.push(`${JSON.stringify({ type: 'calendar_item', proposal: null, receipt: receipt('calop_x', 'evt_x') })}\n`), false);
  const foreign = createMetabloomCalendarStreamBridge(base, { allowCalendar: true, requestId: 'req_bridge' });
  foreign.push('{"type":"text_complete"}\n');
  foreign.push(`${JSON.stringify({ type: 'calendar_receipt', receipt: receipt('calop_a', 'evt_a') })}\n`);
  assert.equal(foreign.push(`${JSON.stringify({ type: 'calendar_item', proposal: null,
    receipt: { ...receipt('calop_b', 'evt_b'), requestId: 'req_other' } })}\n`), false);
});

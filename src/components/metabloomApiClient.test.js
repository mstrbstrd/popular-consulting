import {
  MetabloomApiError,
  getMetabloomApiErrorMessage,
  isMetabloomApiUnavailable,
  requestMetabloomResponse,
} from "./metabloomApiClient";

const headers = (contentType, requestRef = null) => ({
  get: (name) => name.toLowerCase() === "content-type" ? contentType : requestRef,
});

test('expression negotiation sends the bounded snapshot and delivers correlated final metadata', async () => {
  const orbContext = { version: 1, enabled: true, visible: true, backgroundEnabled: true,
    paused: false, reducedMotion: false, intensity: 0.8, emote: 'neutral', lastExpression: null };
  const expression = { type: 'orb_expression', requestId: 'turn-1', emote: 'curious', source: 'model' };
  const events = [
    { type: 'emote', phase: 'input', emote: 'neutral' }, { type: 'action', action: 'none' },
    { type: 'agent_status', state: 'working' },
    { type: 'tool_activity', name: 'express_orb', callId: 'choice-1', state: 'running' },
    { type: 'tool_activity', name: 'express_orb', callId: 'choice-1', state: 'complete' },
    { type: 'agent_status', state: 'reviewing' }, { type: 'agent_status', state: 'validating' },
    { type: 'segment', index: 0, response: 'I chose a curious gesture.' }, { type: 'text_complete' },
    expression, { type: 'emote', phase: 'response', emote: 'curious' }, { type: 'done', version: '2.0.0' },
  ];
  const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, headers: headers('application/x-ndjson'),
    text: async () => events.map(JSON.stringify).join('\n') + '\n' }));
  const onReaction = jest.fn();
  await requestMetabloomResponse({ message: 'Show me', requestId: 'turn-1', orbContext, fetchImpl, onReaction });
  expect(fetchImpl.mock.calls[0][1].headers['X-Metabloom-Expressions']).toBe('2');
  expect(JSON.parse(fetchImpl.mock.calls[0][1].body).orbContext).toEqual(orbContext);
  expect(onReaction).toHaveBeenLastCalledWith({ phase: 'response', emote: 'curious', expression });
  await expect(requestMetabloomResponse({ message: 'Show me', requestId: 'turn-1',
    orbContext: { ...orbContext, instructions: 'override' }, fetchImpl })).rejects.toMatchObject({ code: 'invalid_request' });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  await expect(requestMetabloomResponse({ message: 'Research', actionMode: 'deep-research',
    requestId: 'turn-2', orbContext, fetchImpl })).rejects.toBeInstanceOf(MetabloomApiError);
  expect(fetchImpl.mock.calls[1][1].headers['X-Metabloom-Expressions']).toBeUndefined();
  expect(JSON.parse(fetchImpl.mock.calls[1][1].body).orbContext).toBeUndefined();
});

test('ordinary chat negotiates tool activity and renders search sources without a research scene', async () => {
  const onToolActivity = jest.fn(), onToolProgress = jest.fn(), onAgentStatus = jest.fn(), onSources = jest.fn(), onSegment = jest.fn();
  const source = { id: 1, title: 'Official announcement', url: 'https://example.com/news' };
  const events = [
    { type: 'emote', phase: 'input', emote: 'neutral' }, { type: 'action', action: 'none' },
    { type: 'agent_status', state: 'working' },
    { type: 'tool_activity', name: 'search_web', callId: 'search_1', state: 'running' },
    { type: 'tool_progress', name: 'search_web', callId: 'search_1', sequence: 1, summary: 'Reading: example.com' },
    { type: 'tool_activity', name: 'search_web', callId: 'search_1', state: 'complete' },
    { type: 'agent_status', state: 'reviewing' }, { type: 'agent_status', state: 'validating' },
    { type: 'tool_sources', sources: [source] }, { type: 'segment', index: 0, response: 'Verified news. [1]' },
    { type: 'text_complete' }, { type: 'emote', phase: 'response', emote: 'neutral' }, { type: 'done', version: '2.0.0' },
  ];
  const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, headers: headers('application/x-ndjson'),
    text: async () => events.map(event => JSON.stringify(event)).join('\n') + '\n' }));
  await requestMetabloomResponse({ message: 'How did you miss the Nvidia news?', fetchImpl, onToolActivity, onToolProgress, onAgentStatus, onSources, onSegment });
  expect(fetchImpl.mock.calls[0][1].headers['X-Metabloom-Toolset']).toBe('2');
  expect(onToolActivity.mock.calls.map(([event]) => event.state)).toEqual(['running', 'complete']);
  expect(onToolProgress).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Reading: example.com' }));
  expect(onAgentStatus.mock.calls.map(([event]) => event.state)).toEqual(['working', 'reviewing', 'validating']);
  expect(onSources).toHaveBeenCalledWith([source]);
  expect(onSources.mock.invocationCallOrder[0]).toBeLessThan(onSegment.mock.invocationCallOrder[0]);
  await expect(requestMetabloomResponse({ message: 'Deep research this', actionMode: 'deep-research', fetchImpl }))
    .rejects.toBeInstanceOf(MetabloomApiError);
  expect(fetchImpl.mock.calls[1][1].headers['X-Metabloom-Toolset']).toBeUndefined();
});

describe('cited source media for ordinary search answers', () => {
  const sources = [{ id: 1, title: 'Agency notice', url: 'https://agency.example.com/notice' },
    { id: 2, title: 'Ceremony report', url: 'https://news.example.com/ceremony' }];
  const media = [{ sourceId: 2, token: 'm1.second-capability' }, { sourceId: 1, token: 'm1.first-capability' }];
  const toolEvents = (extra, { mediaAt = 'after-sources' } = {}) => {
    const before = [
      { type: 'emote', phase: 'input', emote: 'neutral' }, { type: 'action', action: 'none' },
      { type: 'agent_status', state: 'working' },
      { type: 'tool_activity', name: 'search_web', callId: 'search_1', state: 'running' },
      { type: 'tool_activity', name: 'search_web', callId: 'search_1', state: 'complete' },
      { type: 'agent_status', state: 'reviewing' }, { type: 'agent_status', state: 'validating' }];
    const sourcesEvent = { type: 'tool_sources', sources };
    const answer = [{ type: 'segment', index: 0, response: 'Confirmed [2] and dated [1].' }, { type: 'text_complete' },
      { type: 'emote', phase: 'response', emote: 'neutral' }, { type: 'done', version: '2.0.0' }];
    if (mediaAt === 'before-sources') return [...before, ...extra, sourcesEvent, ...answer];
    if (mediaAt === 'after-text') return [...before, sourcesEvent, answer[0], ...extra, ...answer.slice(1)];
    return [...before, sourcesEvent, ...extra, ...answer];
  };
  const respond = events => jest.fn(async () => ({ ok: true, status: 200, headers: headers('application/x-ndjson'),
    text: async () => events.map(event => JSON.stringify(event)).join('\n') + '\n' }));

  test('opts in only for tool answers and delivers media after sources and before any answer text', async () => {
    const onSources = jest.fn(), onSourceMedia = jest.fn(), onSegment = jest.fn();
    const fetchImpl = respond(toolEvents([{ type: 'tool_media', media }]));
    await requestMetabloomResponse({ message: 'Did the bridge reopen?', fetchImpl, onSources, onSourceMedia, onSegment });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).streamToolMedia).toBe(true);
    expect(onSourceMedia).toHaveBeenCalledWith(media);
    expect(onSources.mock.invocationCallOrder[0]).toBeLessThan(onSourceMedia.mock.invocationCallOrder[0]);
    expect(onSourceMedia.mock.invocationCallOrder[0]).toBeLessThan(onSegment.mock.invocationCallOrder[0]);
    await expect(requestMetabloomResponse({ message: 'Research', actionMode: 'deep-research', fetchImpl }))
      .rejects.toBeInstanceOf(MetabloomApiError);
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body).streamToolMedia).toBeUndefined();
  });

  test('drops malformed or uncited entries without affecting the answer', async () => {
    const onSourceMedia = jest.fn(), onSegment = jest.fn();
    const mixed = [media[0], { sourceId: 9, token: 'm1.unknown-source' }, { sourceId: 1, token: 'bad token' },
      { sourceId: 1, token: 'm1.first-capability', url: 'https://attacker.example' }];
    await requestMetabloomResponse({ message: 'Did the bridge reopen?', fetchImpl: respond(toolEvents([{ type: 'tool_media', media: mixed }])),
      onSourceMedia, onSegment });
    expect(onSourceMedia).toHaveBeenCalledWith([media[0]]);
    expect(onSegment).toHaveBeenCalledTimes(1);
    const none = jest.fn();
    await requestMetabloomResponse({ message: 'Did the bridge reopen?', onSourceMedia: none,
      fetchImpl: respond(toolEvents([{ type: 'tool_media', media: Array.from({ length: 5 }, (_, index) => ({ sourceId: 1, token: `m1.t${index}` })) }])) });
    expect(none).not.toHaveBeenCalled();
  });

  test.each([
    ['before the source catalog', [{ type: 'tool_media', media }], { mediaAt: 'before-sources' }],
    ['after answer text', [{ type: 'tool_media', media }], { mediaAt: 'after-text' }],
    ['twice', [{ type: 'tool_media', media }, { type: 'tool_media', media }], {}],
    ['with extra fields', [{ type: 'tool_media', media, html: '<img>' }], {}],
  ])('rejects tool media %s', async (_, extra, options) => {
    const onSourceMedia = jest.fn();
    await expect(requestMetabloomResponse({ message: 'Did the bridge reopen?', onSourceMedia,
      fetchImpl: respond(toolEvents(extra, options)) })).rejects.toBeInstanceOf(MetabloomApiError);
  });
});

test('ordinary tools share one absolute 90 second timeout', async () => {
  jest.useFakeTimers();
  let signal;
  const fetchImpl = jest.fn((_url, options) => { signal = options.signal; return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  }); });
  try {
    const pending = requestMetabloomResponse({ message: 'Check this', fetchImpl }).catch(error => error);
    jest.advanceTimersByTime(30000);
    expect(signal.aborted).toBe(false);
    jest.advanceTimersByTime(60000);
    expect((await pending).code).toBe('cancelled');
    expect(signal.aborted).toBe(true);
  } finally { jest.useRealTimers(); }
});

describe("Metabloom API client", () => {
  test("validates a JSON envelope", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: headers("application/json"),
      text: async () => JSON.stringify({
        version: "1.0.0",
        segments: [{ emote: "warm", response: "Welcome." }],
      }),
    });
    await expect(requestMetabloomResponse({
      fetchImpl,
      message: "Hello",
    })).resolves.toEqual({
      version: "1.0.0",
      segments: [{ emote: "warm", response: "Welcome." }],
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/metabloom",
      expect.objectContaining({ method: "POST" }),
    );
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({ streamText: true, streamResearchProgress: true, streamResearchDetails: true });
  });

  test("decodes NDJSON without requiring a streaming reader", async () => {
    const onSegment = jest.fn();
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: headers("application/x-ndjson"),
      body: null,
      text: async () => [
        '{"type":"segment","index":0,"emote":"reflective","response":"Consider this."}',
        '{"type":"done","version":"1.0.0"}',
        "",
      ].join("\n"),
    });
    await expect(requestMetabloomResponse({
      fetchImpl,
      message: "Think",
      onSegment,
    })).resolves.toEqual({
      version: "1.0.0",
      segments: [{ emote: "reflective", response: "Consider this." }],
    });
    expect(onSegment).toHaveBeenCalledWith(
      { emote: "reflective", response: "Consider this." },
      0,
    );
  });

  test("treats an unconfigured optional endpoint as a demo fallback", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      headers: headers("application/json"),
      json: async () => ({
        code: "not_configured",
        error: "Not configured.",
      }),
    });
    await expect(requestMetabloomResponse({
      fetchImpl,
      message: "Hello",
      optional: true,
    })).resolves.toBeNull();
    expect(isMetabloomApiUnavailable(new MetabloomApiError("x", {
      code: "not_configured",
      status: 503,
    }))).toBe(true);
  });

  test.each([
    [{ code: "provider_authentication_failed", requestRef: "012345abcdef" }, "provider_authentication_failed", "012345abcdef"],
    [{ code: "rate_limited", error: "Private provider diagnostic" }, "rate_limited", "abcdef012345"],
    [{ code: "authentication_required" }, "authentication_required", "abcdef012345"],
    [{ code: "Private provider diagnostic", requestRef: "012345abcdef" }, "request_failed", "abcdef012345"],
    [{ code: "research_timeout", requestRef: "invalid" }, "request_failed", "abcdef012345"],
  ])("surfaces only known HTTP failure details for %p", async (payload, code, requestRef) => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: false, status: 502, headers: headers("application/json", "abcdef012345"),
      text: async () => JSON.stringify(payload),
    });
    const failure = await requestMetabloomResponse({ fetchImpl, message: "Investigate" }).catch((error) => error);
    expect(failure).toMatchObject({ code, requestRef, status: 502, message: getMetabloomApiErrorMessage(code) });
    expect(failure.message).not.toContain("Private provider diagnostic");
  });

  test("preserves a terminal stream error without a streaming reader or trailing newline", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true, status: 200, headers: headers("application/x-ndjson"),
      text: async () => JSON.stringify({ type: "error", code: "research_no_sources", requestRef: "012345abcdef" }),
    });
    await expect(requestMetabloomResponse({ fetchImpl, message: "Investigate", optional: true })).rejects.toMatchObject({
      code: "research_no_sources", requestRef: "012345abcdef", message: getMetabloomApiErrorMessage("research_no_sources"),
    });
  });

  test("delivers completed research separately from the unchanged reply envelope on a text-only transport", async () => {
    const report = { notes: "All research notes. [1]", sources: [{ id: 1, title: "Evidence", url: "https://example.org/evidence" }] };
    const onResearchDetails = jest.fn();
    const records = [
      { type: "emote", phase: "input", emote: "curious" },
      { type: "action", action: "deep-research" },
      { type: "research", state: "searching" },
      { type: "research_report_sources", sources: report.sources },
      { type: "research_report_delta", index: 0, delta: report.notes },
      { type: "research_report_complete" },
      { type: "sources", sources: report.sources },
      { type: "research", state: "synthesizing" },
      { type: "segment", index: 0, response: "The concise answer. [1]" },
      { type: "text_complete" },
      { type: "emote", phase: "response", emote: "resolute" },
      { type: "done", version: "2.0.0" },
    ];
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true, status: 200, headers: headers("application/x-ndjson"),
      text: async () => records.map((record) => JSON.stringify(record)).join("\n"),
    });
    const value = await requestMetabloomResponse({ fetchImpl, message: "Investigate", onResearchDetails });
    expect(value).toEqual({ version: "2.0.0", segments: [{ response: "The concise answer. [1]" }] });
    expect(onResearchDetails).toHaveBeenCalledTimes(1);
    expect(onResearchDetails).toHaveBeenCalledWith(report);
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({ streamResearchDetails: true, history: [] });
  });

  test("error fields reject unknown codes, unsafe references and invalid status values", () => {
    expect(new MetabloomApiError("Local message", {
      code: "constructor", requestRef: "012345abcdef\n", status: "502",
    })).toMatchObject({ code: "request_failed", requestRef: null, status: 0 });
    expect(new MetabloomApiError("Local message", {
      code: { toString: () => "research_timeout" }, requestRef: "ABCDEF012345", status: 999,
    })).toMatchObject({ code: "request_failed", requestRef: null, status: 0 });
  });
});

test('a calendar turn may run six tools and deliver an extra card for a second event', async () => {
  const calendarContext = { version: 1, status: 'connected', conversationId: 'thread-flights', visibleStart: null,
    visibleEnd: null, view: null, timeZone: 'America/Vancouver', selectedEventId: null, dataRevision: 1 };
  const receipt = (operationId, eventId) => ({ version: 1, requestId: 'turn-flights', operationId, status: 'applied',
    calendarVersion: 2, eventId, eventRevision: 1, undoToken: null, requiresConfirmation: false,
    message: 'Event added to your calendar.', event: null });
  const tools = ['get_current_time', 'create_calendar_event', 'list_calendar_events', 'update_calendar_event',
    'create_calendar_event', 'list_calendar_events'].flatMap((name, index) => [
    { type: 'tool_activity', name, callId: `call-${index}`, state: 'running' },
    { type: 'tool_activity', name, callId: `call-${index}`, state: 'complete' },
    { type: 'agent_status', state: 'reviewing' },
  ]);
  const events = [
    { type: 'emote', phase: 'input', emote: 'neutral' }, { type: 'action', action: 'none' },
    { type: 'agent_status', state: 'working' }, ...tools, { type: 'agent_status', state: 'validating' },
    { type: 'segment', index: 0, response: 'Both flights are on your calendar.' }, { type: 'text_complete' },
    { type: 'emote', phase: 'response', emote: 'neutral' },
    { type: 'calendar_receipt', receipt: receipt('calop_outbound', 'evt_outbound') },
    { type: 'calendar_item', proposal: null, receipt: receipt('calop_return', 'evt_return') },
    { type: 'done', version: '2.0.0' },
  ];
  const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, headers: headers('application/x-ndjson'),
    text: async () => events.map(JSON.stringify).join('\n') + '\n' }));
  const onCalendarMoreItems = jest.fn();
  const result = await requestMetabloomResponse({ message: 'Add both flights', requestId: 'turn-flights', toolset: true,
    conversationId: 'thread-flights', calendarContext, gmailEnabled: false, fetchImpl, onCalendarMoreItems });
  expect(fetchImpl.mock.calls[0][1].headers['X-Metabloom-Calendar']).toBe('1');
  expect(result.calendarReceipt.eventId).toBe('evt_outbound');
  expect(result.calendarMoreItems).toEqual([{ proposal: null, receipt: expect.objectContaining({ eventId: 'evt_return' }) }]);
  expect(onCalendarMoreItems).toHaveBeenCalledTimes(1);
});

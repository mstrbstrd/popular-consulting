const { TextEncoder } = require('util');
const { language, events, searches, additional } = require('../testHelpers/metabloomRecallFixtures');
const { createMetabloomThreadSnapshot } = require('./metabloomThreadProtocol');
const { getRecallNotes, createRecallSearch } = require('./metabloomRecallSearch');

const materials = ['birch', 'walnut', 'pine', 'cedarwood', 'mahogany', 'cork', 'fir', 'elm', 'balsa', 'aspen'];
const actions = ['Sand the edges of the', 'Put away the extra', 'Measure the length of the', 'Polish the',
  'Photograph the', 'Use a cloth to clean the', 'Move the', 'Sort the', 'Label the', 'Pack the'];

// Exercise the full saved-chat boundary. Both the message list and the ground
// truth stay independent of search scores, candidate ordering and expansion.
function transcript(overrides) {
  const messages = Array.from({ length: 100 }, (_, i) => {
    const content = overrides[i + 1] || actions[i % 10] + ' ' + materials[Math.floor(i / 10)] + ' boards in bin ' + (i + 1) + '.';
    return [
      { id: 'user-' + (2 * i + 1), role: 'user', status: 'complete', source: 'interface', content },
      { id: 'assistant-' + (2 * i + 2), role: 'assistant', status: 'complete', source: 'model', content: 'OK.' },
    ];
  }).flat();
  const snapshot = createMetabloomThreadSnapshot({
    conversation: { messages, counter: messages.length },
    visuals: { version: 1, records: [], lastInteractedId: null }, workspace: null,
  });
  return getRecallNotes(snapshot.conversation.messages);
}

function check(notes, query, required, changes) {
  expect(notes).toHaveLength(100);
  const find = createRecallSearch(notes);
  const first = find(query);
  const result = first.nextLimit ? find(query, first.nextLimit) : first;
  expect(result.quotes).toEqual(required.map(i => notes[i - 1]));
  expect((result.changes || []).slice().sort()).toEqual(changes.slice().sort());
}

const originalTextEncoder = global.TextEncoder;
let busy;
beforeAll(() => {
  global.TextEncoder = TextEncoder;
  busy = transcript(events);
});
afterAll(() => { global.TextEncoder = originalTextEncoder; });
test.each(searches)('busy chat / $name', ({ query, required, changes }) => {
  check(busy, query, required, changes);
});

function languageCase(scenario) {
  const { index, query, texts, required, changes } = scenario;
  const offset = (index * 31) % (101 - texts.length);
  const notes = transcript(Object.fromEntries(texts.map((text, i) => [offset + i + 1, text])));
  check(notes, query, required.map(i => i + offset), changes);
}

test.each(language.map((item, index) => ({ ...item, index })))('language / $name', languageCase);
test.each(additional.map((item, index) => ({ ...item, index })))('additional / $name', languageCase);

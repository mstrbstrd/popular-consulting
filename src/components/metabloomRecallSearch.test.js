const { getRecallNotes, previewRecall } = require('./metabloomRecallSearch');

const message = (number, content, overrides = {}) => ({
  id: `user-${number}`, role: 'user', source: 'interface', status: 'complete', content, ...overrides,
});

function expectClosed(result, status) {
  expect(result.status).toBe(status);
  expect(result.quotes).toEqual([]);
}

test('only complete interface user text qualifies and positions refer to the original transcript', () => {
  const excluded = [
    { role: 'assistant' }, { source: 'model' }, { source: 'external' }, { source: 'preview' },
    { source: 'tool' }, { source: 'saved-work' }, { source: undefined }, { status: 'streaming' },
    { status: 'interrupted' }, { status: 'error' }, { content: '  ' }, { content: null },
    { content: 'x'.repeat(1601) }, { id: 'user-0' }, { id: 'assistant-80' },
    { id: 'user-7/other' }, { id: 42 },
  ].map((overrides, i) => message(i + 1, 'Do not include', overrides));
  const text = 'A'.repeat(1600);
  expect(getRecallNotes([...excluded, message(81, text)])).toEqual([
    { id: 'user-81', text, position: excluded.length + 1 },
  ]);
});

test('duplicate identifiers and an oversized transcript fail closed', () => {
  expect(getRecallNotes([message(1, 'Budget estimate'), message(1, 'Replacement estimate')])).toEqual([]);
  const full = Array.from({ length: 200 }, (_, i) => message(i + 1, 'Draft outline'));
  expect(getRecallNotes(full).length).toBe(200);
  expect(getRecallNotes([...full, message(201, 'Overflow')])).toEqual([]);
});

test('an approved older note survives the twelve-message history cutoff with its exact source', () => {
  const original = 'For the sandbox banner, replace the logo with two flag icons.';
  const transcript = [message(4, original), ...Array.from({ length: 14 }, (_, i) =>
    message(i + 5, `Garden workday draft ${i}`))];
  const notes = getRecallNotes(transcript);
  const result = previewRecall(notes, 'What did we decide about sandbox flag icons?');
  expect(result.status).toBe('preview');
  expect(result.quotes).toEqual([{ id: 'user-4', text: original, position: 1 }]);
  const expectedMass = 1 / (1 + 14 * Math.exp(-8));
  expect(result.mass).toBeCloseTo(expectedMass, 10);
  expect(result.kl).toBeCloseTo(-Math.log(expectedMass), 10);
});

test('conflicting reports stay together or both are withheld when the limit splits a tie', () => {
  const notes = getRecallNotes([
    message(13, 'The repair vote deadline is Friday at 5 pm.'),
    message(35, 'Correction. The repair vote deadline is Friday at 6 pm.'),
  ]);
  const query = 'What is our repair vote deadline?';
  expectClosed(previewRecall(notes, query, 1), 'widen');
  const result = previewRecall(notes, query);
  expect(result.status).toBe('preview');
  expect(result.quotes).toEqual(notes);
  expect(result.mass).toBe(1);
  expect(result.kl).toBeCloseTo(0, 10);
});

test('a unique leader below 95 percent still needs more context', () => {
  const notes = getRecallNotes([
    message(1, 'Review payment launch date'),
    message(2, 'Payment launch date pending'),
  ]);
  expectClosed(previewRecall(notes, 'Review payment launch date', 1), 'widen');
});

test('a follow-up uses only the current selection even after a successful preview', () => {
  const notes = getRecallNotes([
    message(1, 'Bicycle collection location is the library.'),
    message(2, 'Choir rehearsal starts Friday.'),
  ]);
  const query = 'Bicycle collection location';
  expect(previewRecall(notes, query).quotes).toEqual([notes[0]]);
  expectClosed(previewRecall([notes[1]], query), 'weak');
  expectClosed(previewRecall([], query), 'none');
  expect(previewRecall([notes[1]], 'Choir rehearsal').quotes).toEqual([notes[1]]);
});

test('repeated words, vague follow-ups and poor lexical matches never return a guess', () => {
  const notes = getRecallNotes([message(1, 'Repair vote deadline is Friday.')]);
  for (const query of ['What did we decide?', 'Repair REPAIR repair', 'Roof ballot close',
    'Repair schedule', 'Repair vote contractor invoice amount']) {
    expectClosed(previewRecall(notes, query), 'weak');
  }
});

test('the combined quote limit never silently truncates a conflicting source', () => {
  const notes = getRecallNotes([
    message(1, 'Payment date Monday '.padEnd(801, 'a')),
    message(2, 'Payment date Tuesday '.padEnd(800, 'b')),
  ]);
  expectClosed(previewRecall(notes, 'Payment date'), 'too-long');
});

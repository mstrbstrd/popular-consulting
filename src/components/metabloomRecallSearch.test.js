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

test('a low-weight time correction crosses an assistant reply, never an omitted user turn', () => {
  const original = message(1, 'The ferry leaves Friday at 5 pm.');
  const correction = message(3, 'Actually, make that 6pm.');
  const reply = message(2, 'A reply', { id: 'assistant-2', role: 'assistant', source: 'model' });
  const selected = getRecallNotes([original, reply, correction]);
  const result = previewRecall(selected, 'ferry leaves');
  expect(result.quotes.map(note => note.id)).toEqual(['user-1', 'user-3']);
  expect(result.changes).toEqual(['time']);
  expect(result.updates).toEqual(['user-3']);
  expectClosed(previewRecall(selected, 'ferry leaves', 1), 'widen');
  const gap = getRecallNotes([original, message(2, 'Private'), correction]).filter(note => note.id !== 'user-2');
  expect(previewRecall(gap, 'ferry leaves').quotes).toEqual([gap[0]]);
});

test('the correction stays with its own event when two votes share the same terminology', () => {
  const notes = getRecallNotes([
    message(1, 'The repair vote deadline is Friday at 5 pm.'),
    message(2, 'The garden vote deadline is Friday at 6 pm.'),
    message(3, 'Correction. Polls now close at 7 pm.'),
  ]);
  expect(previewRecall(notes, 'repair ballot cutoff').quotes).toEqual([notes[0]]);
  expect(previewRecall(notes, 'garden ballot cutoff').quotes).toEqual(notes.slice(1));
});

test('a distant revision with matching topics is found even if the original has all the keywords', () => {
  const notes = getRecallNotes([
    message(1, 'The launch budget for paper samples is $1,200.'),
    message(2, 'Schedule the volunteer training.'),
    message(3, 'Updated paper samples now cost $1,400.'),
  ]);
  const result = previewRecall(notes, 'launch budget paper samples');
  expect(result.quotes).toEqual([notes[0], notes[2]]);
  expect(result.changes).toEqual(['amount']);
  expect(result.updates).toEqual(['user-3']);
});

test('named currency, dates and opposing views are flagged without choosing a winner', () => {
  for (const [first, next, query, field] of [
    ['Travel estimate is $1,200.', 'Correction. The price is now $1,400.', 'travel estimate', 'amount'],
    ['Invoice due Monday.', 'Correction. Bills are due Tuesday.', 'billing deadline', 'date'],
    ['The venue booking is confirmed.', 'Correction. It was canceled.', 'location reservation', 'status'],
    ['I approve the library proposal.', 'I do not approve the library proposal.', 'library proposal', 'stance'],
    ['I support the transit proposal.', 'I disagree.', 'transit proposal', 'stance'],
  ]) {
    const notes = getRecallNotes([message(1, first), message(2, next)]);
    const result = previewRecall(notes, query);
    expect(result.quotes).toEqual(notes);
    expect(result.changes).toEqual([field]);
  }
});

test('equivalent times and amounts do not produce a conflict warning', () => {
  const notes = getRecallNotes([
    message(1, 'Building inspection at 5:00 p.m. costs $1,200.00.'),
    message(2, 'Building inspection at 17:00 costs $1200.'),
  ]);
  expect(previewRecall(notes, 'building inspection').changes).toEqual([]);
});

test('a chain of short corrections has to fit together, in transcript order', () => {
  const notes = getRecallNotes([
    message(1, 'Truck appointment at 2 pm.'), message(3, 'Actually, 4pm.'), message(5, 'Update. 6 pm.'),
  ]);
  expectClosed(previewRecall(notes, 'truck meeting'), 'widen');
  expect(previewRecall(notes, 'truck meeting', 3).quotes).toEqual(notes);
});

test('a correction cannot bypass the character budget or duplicate query concepts', () => {
  const notes = getRecallNotes([
    message(1, 'The ferry leaves at 4 pm. '.padEnd(1599, 'x')), message(2, 'Actually, 6pm.'),
  ]);
  expectClosed(previewRecall(notes, 'ferry leaves'), 'too-long');
  expectClosed(previewRecall(getRecallNotes([message(1, 'Vote now')]), 'ballot vote polls'), 'weak');
});

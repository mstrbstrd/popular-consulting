const { createRecallSearch, getRecallNotes } = require('./metabloomRecallSearch');

function vector(axis = 0) {
  const v = new Float32Array(384);
  v[axis] = 1;
  return v;
}

function search(texts, query, axes = [], limit = 6) {
  const notes = getRecallNotes(texts.map((content, i) => ({
    id: 'user-' + (i + 1), role: 'user', status: 'complete', source: 'interface', content,
  })));
  const find = createRecallSearch(notes);
  const semantic = { vectors: texts.map((_, i) => vector(axes[i])), queryVector: vector() };
  return { result: find(query, limit, semantic), notes, find, semantic };
}

const gap = ['There are ducks in the pond.', 'The package is here.', 'My sweater is dry.'];
const original = 'Invoice 21 is $800.';

test('an indirect correction across topics is suggested with its exact source, never promoted by cosine alone', () => {
  const { notes, result, find } = search(['Put the portrait on the cover in grayscale.', ...gap,
    'Correction. Use the full colour headshot instead.'], 'portrait grayscale', [0, 1, 1, 1, 0]);
  expect(find('portrait grayscale').unresolved).toEqual([]);
  expect(result.quotes).toEqual([notes[0]]);
  expect(result.unresolved).toEqual([notes[4]]);
  expect(result.evidence).toEqual([{ from: notes[0].id, to: notes[4].id, reason: 'meaning' }]);
  expect(result.links).toEqual([]);
});

test('only a matching record and field support verified changes, including a reversal across a separate field', () => {
  const { result } = search([original, 'Invoice 21 is due on Monday.',
    'Update. Invoice 21 is now $900.', 'Invoice 21 is due on Tuesday.',
    'Correction. Invoice 21 is back to $800.'], 'invoice 21');
  expect(result.links.filter(link => link.verified)).toEqual([
    { from: 'user-1', to: 'user-3', reason: 'reference', verified: true, field: 'amount' },
    { from: 'user-3', to: 'user-5', reason: 'reference', verified: true, field: 'amount', restored: 'user-1' },
  ]);
});

test.each([
  'Invoice 21 has not been corrected to $900.',
  'Invoice 21 is not $900 now.',
  'Invoice 21 is unchanged. Correction for ticket 21, $1200.',
  'Invoice 21. I received the update. Lunch cost me $19.',
  'Invoice 21 may now be revised to $25.',
  'Invoice 21 now has a late fee of $25.',
  'Correction. Invoice 21 is now $900 CAD.',
  'If approved, invoice 21 will now be $900.',
  'Invoice 21 is unchanged, invoice 44 corrected to $1200.',
  'Update. Invoice 21 is now $900?',
])('does not verify a different field, a negation or an ambiguous change in %s', text => {
  const { result } = search([original, ...gap, text], 'invoice 21');
  expect(result.links.filter(l => l.verified)).toEqual([]);
});

test('a tentative revision that repeats the entire query is review only', () => {
  const { notes, result } = search([original, 'Maybe invoice 21 is $700 now?'], 'invoice 21');
  expect(result.quotes).toEqual([notes[0]]);
  expect(result.unresolved).toEqual([notes[1]]);
  expect(result.changes).toEqual([]);
});

test('an explicit conflicting identifier never becomes a suggestion, even at identical similarity', () => {
  const { result, notes } = search([original, ...gap, 'Correction. Invoice 210 is now $700.'], 'invoice 21');
  expect(result.quotes).toEqual([notes[0]]);
  expect(result.unresolved).toEqual([]);
});

test('parallel plans sharing an activity or an owner stay separate', () => {
  const { result } = search(['The Tuesday pottery class is at 2 pm.', ...gap,
    'The Friday pottery class starts at 1 pm.', 'Change for Friday pottery. Make that 3 pm.'], 'Tuesday pottery class');
  expect(result.quotes).toHaveLength(1);
  expect(result.unresolved).toEqual([]);
});

test('a related-only search cannot claim an update, cross a record number, or crowd out abstention', () => {
  const { notes, result, find, semantic } = search([original, ...gap], 'billing statement', [0, 1, 1, 1]);
  expect(result).toMatchObject({ status: 'weak', quotes: [], related: [notes[0]] });
  expect(find('invoice 212', 2, semantic).related).toEqual([]);
  expect(find('billing statement', 2, { ...semantic, queryVector: vector(2) }).related).toEqual([]);
  expect(find('billing', 2, semantic)).toEqual({ status: 'weak', quotes: [] });
});

test('invalid vectors preserve the immediate keyword result exactly', () => {
  const { find, semantic } = search([original, ...gap], 'invoice 21');
  for (const input of [{}, { ...semantic, vectors: [] }, { ...semantic, vectors: Array(4) },
    { ...semantic, queryVector: vector().fill(NaN) }, { ...semantic, queryVector: [1] }]) {
    expect(find('invoice 21', 2, input)).toEqual(find('invoice 21'));
  }
});

test('semantic results respect expansion and quote limits and do not retain verification between queries', () => {
  const texts = [original, 'Correction. Invoice 21 is now $900.', 'Update. Invoice 21 is now $820.'];
  const { find, semantic, result } = search(texts, 'invoice 21', [], 2);
  expect(result).toEqual({ status: 'widen', nextLimit: 3, quotes: [] });
  expect(find('invoice 21', 3, semantic).links[0].verified).toBe(true);
  expect(find('invoice 21', 3).links[0].verified).toBeUndefined();
  expect(search([...texts, ...texts, original], 'invoice 21').result.status).toBe('widen');
});

test.each([
  ['Nico dance fees', "Nico's dance fees are $80.", "Nicolas's dance fees are $110."],
  ['design panel height', 'The design panel height is 24 inches.', 'Correction. The design panel width is 12 inches.'],
  ['Dana owes Ray', 'Dana owes Ray $15.', 'Ray owes Dana $22.'],
  ['music club morning class', 'The music club morning class starts at 7 am.',
    'The afternoon class for the music club starts at 3 pm now.'],
])('a different subject or field cannot become a suggestion for %s', (query, first, other) => {
  const { result, notes } = search([first, ...gap, other], query);
  expect(result.unresolved).toEqual([]);
  expect(result.links).toEqual([]);
  expect(result.quotes).toEqual([notes[0]]);
});

test('an address containing example is not a hypothetical', () => {
  const { result, notes } = search(['The support inbox is help@example.org.',
    'Correction. The support inbox is now returns@example.org.'], 'support inbox');
  expect(result.quotes).toEqual(notes);
});

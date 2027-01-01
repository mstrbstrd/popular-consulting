const { createRecallSearch, getRecallNotes } = require('./metabloomRecallSearch');

const gap = 'My library books are on the shelf.';

function search(query, texts, score = 1) {
  const notes = getRecallNotes(texts.map((content, i) => ({
    id: 'user-' + (i + 1), role: 'user', source: 'interface', status: 'complete', content,
  })));
  const vector = value => {
    const v = new Float32Array(384);
    v[0] = value;
    v[1] = Math.sqrt(1 - value * value);
    return v;
  };
  const find = createRecallSearch(notes);
  const vectors = texts.map((text, i) => vector(text === gap ? 0 : i === 0 ? 1 : score));
  return { notes, lexical: find(query, 6), result: find(query, 6, { vectors, queryVector: vector(1) }) };
}

const ticket = 'Ticket FX-072 is closed.';
test('reopening and closing a bare record code point back to the direct source, never each other', () => {
  const { result, notes, lexical } = search('ticket FX-072', [
    ticket, gap, 'Reopening FX-072 because the problem returned.', gap, 'Please close FX-072 again.',
  ]);
  expect(lexical.unresolved).toEqual([]);
  expect(result.quotes).toEqual([notes[0]]);
  expect(result.unresolved).toEqual([notes[2], notes[4]]);
  expect(result.evidence).toEqual([
    { from: notes[0].id, to: notes[2].id, reason: 'details' },
    { from: notes[0].id, to: notes[4].id, reason: 'details' },
  ]);
  expect(result.links).toEqual([]);
});

test.each([
  ['Close FX-72.'], ['Close FX-072A.'], ['Close FX-072 and FX-073.'],
  ['Close flight FX-072.'], ['Could we close FX-072?'], ['Close FX-072.', 'Order FX-072 shipped.'],
  ['Close ÉFX-072.'], ['FX-072 is printed on this label.'],
  ['Close FX-072 and 74.'], ['My laptop has the serial number FX-072 now.'],
])('a code must be exact, unambiguous and about a change: %s', (...other) => {
  const { result } = search('ticket FX-072', [ticket, gap, ...other]);
  expect(result.unresolved).toEqual([]);
  expect(result.links).toEqual([]);
});

test.each([
  ['festival supplies', 'Festival supplies include fifty covers.', 'We only need thirty at the festival.'],
  ['orchard coordinator', 'Terry is our orchard coordinator.', 'Pass the orchard responsibilities to Noel.'],
  ['autumn excursion', 'The autumn excursion sets out at noon.', 'They are calling off the excursion.'],
])('an implicit change to %s needs independent semantic support and stays review only', (query, source, update) => {
  const texts = [source, gap, update];
  const { result, notes, lexical } = search(query, texts, 0.67);
  expect(lexical.unresolved).toEqual([]);
  expect(search(query, texts, 0.22).result.unresolved).toEqual([]);
  expect(result.quotes).toEqual([notes[0]]);
  expect(result.unresolved).toEqual([notes[2]]);
  expect(result.links).toEqual([]);
});

test.each([
  ['my hotel booking', 'My hotel booking is for two nights.', 'My sister wants her hotel booking for three nights.'],
  ['concert adult fee', 'The adult fee at the concert is $50.', 'Kids can attend the concert for $10.'],
  ['march poster foreground', 'Use blue for the March poster foreground.', 'Actually change the poster background to pink.'],
  ['concert morning bus', 'The concert morning bus leaves at 9am.', 'The concert evening bus leaves at 7pm instead.'],
  ['festival supplies', 'Festival supplies include fifty covers.', 'Another festival needs sixty covers as well.'],
])('even identical vectors do not merge competing subjects for %s', (query, source, other) => {
  const { result, notes } = search(query, [source, gap, other]);
  expect(result.quotes).toEqual([notes[0]]);
  expect(result.unresolved).toEqual([]);
});

test.each(['I wish the deadline for the poster contest was Thursday.',
  'The obsolete notice says the poster contest deadline moved to Thursday.'])(
  'a wish or obsolete statement cannot enter the correction chain: %s', text => {
    const { result, notes } = search('poster contest deadline', ['The poster contest deadline is Tuesday.', gap, text]);
    expect(result.quotes).toEqual([notes[0]]);
    expect(result.unresolved).toEqual([notes[2]]);
    expect(result.links).toEqual([]);
  });

test.each([
  ['warehouse rent', 'The warehouse rent costs $900 per month.', 'Warehouse utilities went up to $900.'],
  ['wedding total', 'The wedding total is $4000.', 'Wedding deposit increased to $400.'],
  ['garden table diameter', 'The garden table diameter is 48 inches.', 'The garden table is 26 inches high.'],
  ['size four boots', 'Keep the size four boots for Liam.', 'The size three boots are for Pam.'],
])('a competing field or selected size stays out of review for %s', (query, original, unrelated) => {
  const { notes, result } = search(query, [original, gap, unrelated]);
  expect(result.quotes).toEqual([notes[0]]);
  expect(result.unresolved).toEqual([]);
});

test('semantic input with coercible strings cannot enable a weak correction', () => {
  const notes = getRecallNotes([ticket, gap, 'Close FX-072.'].map((content, i) => ({
    id: 'user-' + (i + 1), role: 'user', source: 'interface', status: 'complete', content,
  })));
  const find = createRecallSearch(notes);
  const vector = new Array(384).fill(0);
  vector[0] = '1';
  expect(find('ticket FX-072', 2, { vectors: notes.map(() => vector), queryVector: vector }))
    .toEqual(find('ticket FX-072'));
});

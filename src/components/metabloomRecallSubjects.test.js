const { getRecallNotes, createRecallSearch, previewRecall } = require('./metabloomRecallSearch');

function chat(texts) {
  return getRecallNotes(texts.flatMap((content, i) => [
    { id: 'user-' + (2 * i + 1), role: 'user', source: 'interface', status: 'complete', content },
    { id: 'assistant-' + (2 * i + 2), role: 'assistant', source: 'model', status: 'complete', content: 'OK.' },
  ]));
}

const gap = ['The gate squeaks.', 'Can I freeze the soup?', 'My cousin plays the oboe.'];

test('secondary search finds a passenger and flight without the original query across 98 turns', () => {
  const notes = chat(['Meet Ari at terminal 1 for the airport pickup on flight XY797.',
    ...Array.from({ length: 98 }, (_, i) => 'Log the shipping crate in aisle ' + i),
    'XY797 is coming into T3 now. Ari will wait by the doors.']);
  const find = createRecallSearch(notes);
  const result = find('airport pickup terminal');
  expect(result.quotes).toEqual([notes[0], notes[99]]);
  expect(result.links).toEqual([{ from: 'user-1', to: 'user-199', reason: 'details' }]);
  expect(find('wrong airport terminal').quotes).toEqual([]);
  expect(find('airport pickup terminal')).toEqual(result);
  expect(previewRecall(notes.slice(1), 'airport pickup terminal').status).toBe('weak');
  expect(previewRecall(notes.slice(0, -1), 'airport pickup terminal').links).toEqual([]);
});

test('two competing revisions stay together through a return to the original choice', () => {
  const notes = chat(['The red swim bag for Dana is in locker 41.', ...gap,
    'Dana should collect the red bag from locker 27 instead.', ...gap,
    'Dana is back to locker 41 for the red bag.']);
  const find = createRecallSearch(notes);
  expect(find('Dana swim bag')).toMatchObject({ status: 'widen', nextLimit: 3, quotes: [] });
  const result = find('Dana swim bag', 3);
  expect(result.quotes).toEqual([notes[0], notes[4], notes[8]]);
  expect(result.links.map(({ from, to }) => [from, to])).toEqual([['user-1', 'user-9'], ['user-9', 'user-17']]);
  expect(result.updates).toEqual(['user-9', 'user-17']);
});

test('a new detail can lead back to an earlier source without revising the intervening quote', () => {
  const notes = chat(['The gallery deliveries include packages CX78 and ZX41.', ...gap,
    'CX78 is coming by courier instead.', ...gap, 'Correction. ZX41 will arrive by post.']);
  const r = previewRecall(notes, 'gallery deliveries', 3);
  expect(r.links.map(({ from, to }) => [from, to])).toEqual([['user-1', 'user-9'], ['user-1', 'user-17']]);
});

test('an ordinal pointer is bound to the transcript, never to the selection', () => {
  const notes = chat(['The banner deposit is $22.', 'The dinner deposit is $25.', ...gap,
    'Correction to my first message. Make that $45.']);
  const result = previewRecall(notes, 'banner deposit');
  expect(result.quotes).toEqual([notes[0], notes[5]]);
  expect(result.links[0].reason).toBe('return');
  const subset = previewRecall(notes.slice(1), 'dinner deposit');
  expect(subset.quotes).toEqual([notes[1]]);
  expect(subset.unresolved).toEqual([]);
});

test.each(['Actually, that one is now $19.', 'The one we discussed earlier is now $19.',
  'Correction. Make that $19.', 'Back to Rowan, could it be $19 instead?'])(
  'ambiguous references are only for review / %s', correction => {
    const notes = chat(['The Rowan rental is $22.', ...gap, correction]);
    const result = previewRecall(notes, 'Rowan rental');
    expect(result.quotes).toEqual([notes[0]]);
    expect(result.unresolved).toEqual([notes[4]]);
    expect(result.links).toEqual([]);
    expect(result.changes).toEqual([]);
  });

test('a bare correction is scoped to the most recent comparable fact and cannot cross an exclusion', () => {
  const notes = chat(['The train fare is $9.', 'The museum admission is $15.', ...gap, 'Correction. Make that $11.']);
  expect(previewRecall(notes, 'train fare').unresolved).toEqual([]);
  expect(previewRecall(notes, 'museum admission').unresolved).toEqual([notes[5]]);
  expect(previewRecall(notes.filter(n => n !== notes[1]), 'train fare').unresolved).toEqual([]);
});

test.each([
  ['Mara art lesson', "Mara's art lesson is at 2 pm.", "Update. Mara's dentist visit moved to 3 pm."],
  ['conference hotel', 'The conference hotel is booked for the 15th.', 'Our anniversary is on the 15th.'],
  ['hockey jersey', 'The hockey jersey for Luna has number 18.', 'I gave Luna 18 euros instead.'],
  ['adult swim', 'Adult swim at Riverside Pool starts at 2 pm.', 'The children at Riverside Pool start at 3 pm now.'],
  ['tennis lesson', 'The tennis lesson starts at 2 pm.', "Forget the first message about our plumbing appointment, it's at 6 pm."],
  ['winter exhibit', 'The winter exhibit has a crate on AB73.', 'The crate on AB732 is now at the depot.'],
])('shared details alone cannot replace an unrelated %s', (query, first, last) => {
  const notes = chat([first, ...gap, last]);
  const result = previewRecall(notes, query);
  expect(result.quotes).toEqual([notes[0]]);
  expect(result.links).toEqual([]);
  expect(result.changes).toEqual([]);
});

test('the same owner and supplier cannot merge two orders, including through an intermediate match', () => {
  const notes = chat(['Amal booked the outbound taxi with Bay Cars.', ...gap,
    'Amal booked the return taxi with Hill Cabs.', ...gap,
    'Amal canceled Hill Cabs and hired City Cars for the return flight.']);
  const find = createRecallSearch(notes);
  expect(find('Amal outbound taxi', 6).quotes).toEqual([notes[0]]);
  expect(find('Amal return taxi', 6).quotes).toEqual([notes[4], notes[8]]);
});

test('denied revisions produce no price disagreement or update label', () => {
  const notes = chat(['The ceramic bowl price is $18.', ...gap, 'The ceramic bowl price has not been reduced to $15.']);
  expect(previewRecall(notes, 'ceramic bowl')).toMatchObject({
    quotes: [notes[0], notes[4]], changes: [], links: [], updates: [],
  });
});

test('alternative matches never drop the seventh source or truncate to meet the quote budget', () => {
  const first = 'The bike shipment is on flight ZY622.';
  const many = chat([first, ...Array.from({ length: 6 }, (_, i) => 'Correction. ZY622 now uses gate ' + i)]);
  expect(previewRecall(many, 'bike shipment', 6)).toEqual({ status: 'widen', quotes: [] });
  const long = chat([first, ...gap, 'ZY622 now uses gate 71.'.padEnd(1590, ' ')]);
  expect(previewRecall(long, 'bike shipment', 6)).toEqual({ status: 'too-long', quotes: [] });
});

test('multiple explicit returns to one subject form a chain until the name identifies two plans', () => {
  const notes = chat(['The Citrine rental is $50.', 'The guest list is ready.',
    'Back to Citrine, it is $65 instead.', 'I fixed the roof.', 'Back to Citrine, it is $50 now.']);
  const result = previewRecall(notes, 'Citrine rental', 3);
  expect(result.quotes).toEqual([notes[0], notes[2], notes[4]]);
  expect(result.links.map(link => link.from)).toEqual(['user-1', 'user-5']);
  const other = chat([notes[0].text, 'The Citrine workshop is $85.', ...notes.slice(2).map(n => n.text)]);
  const uncertain = previewRecall(other, 'Citrine rental', 3);
  expect(uncertain.quotes).toEqual([other[0]]);
  expect(uncertain.unresolved).toEqual([other[2], other[4]]);
});

test.each([
  ['Ren airport drop-off', 'Ren airport pickup',
    'Ren has an airport drop booked for 6 on Monday.',
    'Ren has an airport pickup on Wednesday too.',
    'Ren needs a Wednesday airport pick-up at 5 instead.'],
  ['Kim fri shift', 'Kim Saturday shift',
    "Kim's Friday shift at the shop starts at noon.",
    "Kim's Sat shift at the shop is also at noon.",
    'Kim swapped the Saturday shift, it now starts at 2 pm.'],
  ['Leo wedding photos', 'Leo graduation photos',
    'Leo wants the wedding pictures on paper.',
    'Leo wants the graduation photos on paper too.',
    'Leo changed his mind about the grad pics, make a slideshow instead.'],
])('a second plan cannot enter the preview or review for %s', (first, other, a, b, correction) => {
  const notes = chat([a, ...gap, b, ...gap, correction]);
  const find = createRecallSearch(notes);
  expect(find(first, 6)).toMatchObject({ quotes: [notes[0]], unresolved: [], links: [] });
  expect(find(other, 6)).toMatchObject({ quotes: [notes[4], notes[8]], unresolved: [] });
});

test('a rescheduled event can change its weekday without becoming a separate shift', () => {
  const notes = chat(['Dara has a Friday shift at the bakery.', ...gap,
    'Dara moved the bakery shift to Sunday.']);
  expect(previewRecall(notes, 'Dara Fri shift').quotes).toEqual([notes[0], notes[4]]);
});

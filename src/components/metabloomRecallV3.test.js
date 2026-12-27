const { getRecallNotes, previewRecall } = require('./metabloomRecallSearch');

// Keep the original positions, including the reply between consecutive user turns.
function conversation(texts) {
  return getRecallNotes(texts.flatMap((content, i) => [
    { id: 'user-' + (2 * i + 1), role: 'user', source: 'interface', status: 'complete', content },
    { id: 'assistant-' + (2 * i + 2), role: 'assistant', source: 'model', status: 'complete', content: 'OK.' },
  ]));
}

test('a nearby time correction survives both extra wording and a full saved chat', () => {
  const notes = conversation([
    'The pier vote deadline is at 2 pm.',
    'Correction. Polls now close at 3 pm sharp.',
    ...Array.from({ length: 98 }, (_, i) => 'Paint the railing on pier ' + (i + 1) + '.'),
  ]);
  expect(notes.length).toBe(100);
  for (const query of ['pier vote deadline', 'latest pier ballot cutoff']) {
    const result = previewRecall(notes, query);
    expect(result.quotes).toEqual(notes.slice(0, 2));
    expect(result.changes).toEqual(['time']);
  }
});

test('an omitted topic switch cannot attach an emphatic correction to the wrong event', () => {
  const notes = conversation([
    'The ceramics workshop starts at 1 pm.',
    'The sewing workshop starts at 2 pm.',
    'Actually, make that 3 pm sharp.',
  ]);
  expect(previewRecall(notes, 'ceramics workshop').quotes).toEqual([notes[0]]);
  expect(previewRecall(notes, 'sewing workshop').quotes).toEqual(notes.slice(1));
  const subset = [notes[0], notes[2]];
  expect(previewRecall(subset, 'ceramics workshop', 6).quotes).toEqual([notes[0]]);
});

test.each([
  {
    name: 'bill numbers with the same prefix',
    query: 'invoice 816 payment deadline',
    texts: ['Invoice 816 payment is due Tuesday.', 'Invoice 8162 payment is due Friday.',
      'Update. Invoice 816 payment is due Wednesday.'],
    change: 'date',
  },
  {
    name: 'people attached to the same project',
    query: 'Mira design meeting',
    texts: ['Mira design meeting is at 9 am.', 'Luis design meeting is at 10 am.',
      'Correction. Mira design meeting is now at 11 am.'],
    change: 'time',
  },
  {
    name: 'cities with matching appointment types',
    query: 'Regina depot appointment',
    texts: ['Regina depot appointment is at 1 pm.', 'Brandon depot appointment is at 2 pm.',
      'Regina depot appointment moved to 3 pm.'],
    change: 'time',
  },
  {
    name: 'two plans that share a billing cycle',
    query: 'annual professional plan price',
    texts: ['The annual Professional plan costs $90.', 'The annual Starter plan costs $40.',
      'Update. Professional now costs $95 per year.'],
    change: 'amount',
  },
])('a correction preserves the requested identity for $name', ({ texts, query, change }) => {
  const notes = conversation(texts);
  const result = previewRecall(notes, query);
  expect(result.quotes).toEqual([notes[0], notes[2]]);
  expect(result.changes).toEqual([change]);
});

test('a missing city cannot be replaced by a different branch even with room to expand', () => {
  const notes = conversation(['Moncton depot inspection is at 9 am.', 'Halifax depot inspection is at 3 pm.']);
  for (const limit of [2, 6]) {
    expect(previewRecall(notes, 'Fredericton depot inspection', limit).quotes).toEqual([]);
  }
});

test('a denial or question does not contradict a confirmed booking', () => {
  for (const reply of ["The hall booking hasn't been cancelled.", 'Was the hall booking cancelled?']) {
    const notes = conversation(['The hall booking is confirmed.', reply]);
    const result = previewRecall(notes, 'hall booking');
    expect(result.quotes).toEqual(notes);
    expect(result.changes).toEqual([]);
  }
});

test('adaptive expansion keeps every revision together, including the last short correction', () => {
  const notes = conversation([
    'Band practice starts at 1 pm.', 'Actually, 2 pm.', 'Update. 3 pm.', 'Actually, make that 4 pm sharp.',
    'Correction. 5 pm.', 'Update. 6 pm.', 'Actually, 7 pm.',
  ]);
  for (const count of [4, 5, 6]) {
    const selected = notes.slice(0, count);
    const narrow = previewRecall(selected, 'band practice');
    expect(narrow.status).toBe('widen');
    expect(narrow.quotes).toEqual([]);
    expect(narrow.nextLimit).toBe(count);
    const expanded = previewRecall(selected, 'band practice', narrow.nextLimit);
    expect(expanded.quotes).toEqual(selected);
    expect(expanded.changes).toEqual(['time']);
  }
  expect(previewRecall(notes, 'band practice', 6).quotes).toEqual([]);
  expect(previewRecall(notes, 'band practice', 7).quotes).toEqual([]);
});

test('expansion cannot clip or silently discard a correction to fit the quote budget', () => {
  const notes = conversation(['Rental deposit is $100.', 'Rental deposit is now $120.',
    'Correction. Rental deposit is $125.', 'Update. Rental deposit is $150.'.padEnd(1580, ' ')]);
  const result = previewRecall(notes, 'rental deposit', 4);
  expect(result.status).toBe('too-long');
  expect(result.quotes).toEqual([]);
});

test('a bare reference follows the matching document even after switching invoices', () => {
  const notes = conversation([
    'Invoice 401 is $40.', 'Invoice 402 is $42.', 'Correction. #401 is now $50.',
    'Order 401 is now $75.', 'Correction. #402 is now $51.',
  ]);
  expect(previewRecall(notes, 'invoice 401').quotes).toEqual([notes[0], notes[2]]);
  expect(previewRecall(notes, 'invoice 402').quotes).toEqual([notes[1], notes[4]]);
  expect(previewRecall(notes, 'invoice 40').quotes).toEqual([]);
});

test('a cancellation, an unclear value or a new field deserves review even without two comparable values', () => {
  for (const update of ['Correction. Cancelled.', 'Correction. Actually 2 pm, not 9 am.',
    'Actually, make that tomorrow.', 'Update. It might be 6 pm after all.']) {
    const notes = conversation(['The piano lesson is at 9 am.', update]);
    const result = previewRecall(notes, 'piano lesson');
    expect(result.quotes).toEqual([notes[0]]);
    expect(result.unresolved).toEqual([notes[1]]);
    expect(result.changes).toEqual([]);
    expect(previewRecall(notes.slice(0, 1), 'piano lesson').unresolved).toEqual([]);
  }
});

test('shared words or a revision cue alone do not change the requested event', () => {
  const notes = conversation(['Garden vote deadline at 5 pm.', 'The release meeting starts at 6 pm.',
    'For the swimming class, make that 2 pm.']);
  expect(previewRecall(notes, 'garden vote deadline').quotes).toEqual([notes[0]]);
  expect(previewRecall(notes, 'release meeting').quotes).toEqual([notes[1]]);
  const estimate = conversation(['The Nora estimate is $34.', 'Iris estimate is $40.', 'Update. Nora is now $39.']);
  expect(previewRecall(estimate, 'nora estimate').unresolved).toEqual([estimate[2]]);
});

test('a denial is not marked as an update and source selections cannot manufacture adjacency', () => {
  const notes = conversation(['The orchestra booking is confirmed.', "The orchestra booking hasn't been cancelled.",
    'Actually, make that tomorrow.']);
  const result = previewRecall(notes, 'orchestra booking');
  expect(result.updates).toEqual([]);
  expect(result.changes).toEqual([]);
  expect(previewRecall([notes[0], notes[2]], 'orchestra booking').unresolved).toEqual([]);
});

test('an ambiguous search must not offer to combine unrelated offices', () => {
  const notes = conversation(['London office meeting at 2 pm.', 'Boston office meeting at 4 pm.']);
  const result = previewRecall(notes, 'office meeting');
  expect(result.quotes).toEqual([]);
  expect(result.nextLimit).toBe(undefined);
  expect(previewRecall(notes, 'Boston office meeting').quotes).toEqual([notes[1]]);
});

test('departure aliases respect order and keep a named transport type specific', () => {
  const notes = conversation(['The first ferry departs at 6 am.', 'The final ferry sails at 9 pm.']);
  expect(previewRecall(notes, 'last boat departure').quotes).toEqual([notes[1]]);
  const vessels = conversation(['The boat leaves at 6 am.', 'The ferry departs at 10 am.']);
  expect(previewRecall(vessels, 'ferry departure').quotes).toEqual([vessels[1]]);
});

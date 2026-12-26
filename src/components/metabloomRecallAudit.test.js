const { getRecallNotes, previewRecall } = require('./metabloomRecallSearch');

// Fictional transcripts. Labels are one-based positions in the original chat,
// independent of the search scores and the order in which matches are returned.
const deadline = 'The repair vote deadline is Friday at 5 pm.';
const correction = 'Correction. Polls now close at 6 pm.';
const garden = 'Correction. The garden workday now starts at 6 pm.';
const dates = ['Payment launch date Monday.', 'Payment launch date Tuesday.', 'Payment launch date Friday.'];
const cases = [
  {
    name: 'older decision with a differently worded correction',
    texts: [deadline, correction, ...Array.from({ length: 14 }, (_, i) => 'Workshop agenda item ' + i)],
    query: 'repair vote deadline', required: [1, 2], conflict: true,
  },
  {
    name: 'paraphrased question about the same roof vote',
    texts: ['The roof vote deadline is Monday.', 'Book the garden shed.'],
    query: 'roof ballot close', required: [1],
  },
  {
    name: 'a nearby correction concerns a different event',
    texts: [deadline, garden], query: 'repair vote deadline', required: [1],
  },
  {
    name: 'a superseded decision keeps both sources visible',
    texts: ['Print the poster on glossy paper.', 'Update. Use matte poster paper instead.'],
    query: 'poster paper', required: [1, 2], conflict: true,
  },
  {
    name: 'a dissenting view is still evidence',
    texts: ['I support the transit proposal.', 'I oppose the transit proposal.'],
    query: 'transit proposal', required: [1, 2], conflict: true,
  },
  {
    name: 'an unselected correction stays out of the answer',
    texts: [deadline, correction], excluded: [2], query: 'repair vote deadline', required: [1],
  },
  {
    name: 'the only matching source was unselected',
    texts: [deadline, garden], excluded: [1], query: 'repair vote deadline', required: [], status: 'weak',
  },
  {
    name: 'a three-way tie cannot fit in two slots',
    texts: dates, query: 'payment launch date', required: [], status: 'widen',
  },
  {
    name: 'explicit expansion fits all three tied sources',
    texts: dates, query: 'payment launch date', limit: 3, required: [1, 2, 3],
  },
  {
    name: 'an irrelevant question has no evidence',
    texts: [deadline, correction, garden], query: 'ferry ticket refund', required: [], status: 'weak',
  },
];

function run({ texts, excluded = [], query, limit }) {
  const messages = texts.map((content, i) => ({
    id: 'user-' + (i + 1), role: 'user', source: 'interface', status: 'complete', content,
  }));
  const selected = getRecallNotes(messages).filter(note => !excluded.includes(note.position));
  return previewRecall(selected, query, limit);
}

test.each(cases)('$name', scenario => {
  const result = run(scenario);
  expect(result.status).toBe(scenario.status || 'preview');
  expect(result.quotes.slice().sort((a, b) => a.position - b.position)).toEqual(
    scenario.required.map(position => ({
      id: 'user-' + position, position, text: scenario.texts[position - 1],
    })),
  );
});

test('source recall, omissions, false positives and abstentions on the labelled examples', () => {
  let required = 0, recovered = 0, missingConflicts = 0, falsePositives = 0, abstentions = 0;
  for (const scenario of cases) {
    const returned = run(scenario).quotes.map(quote => quote.position);
    const hits = scenario.required.filter(position => returned.includes(position)).length;
    required += scenario.required.length;
    recovered += hits;
    if (scenario.conflict) missingConflicts += scenario.required.length - hits;
    falsePositives += returned.filter(position => !scenario.required.includes(position)).length;
    if (!returned.length) abstentions++;
  }
  // A deliberate abstention has no required sources. An unexpected abstention
  // on an answerable case counts every missing source against recall.
  expect({ sourceRecall: recovered / required, missingConflicts, falsePositives, abstentions }).toEqual({
    sourceRecall: 1, missingConflicts: 0, falsePositives: 0, abstentions: 3,
  });
});

// Static synthetic inputs only. All indices in the fixture JSON are zero based.
const filler = require('./filler.json');
const replay = require('./replay.json');
const assert = require('node:assert/strict');

function arrange(c, seed) {
  const { texts, required, type, start } = c;
  assert(['control', 'ambiguous', 'chain', 'correction'].includes(type));
  assert((start !== undefined ? required[0] >= 0 : required[0] === 0) && required.every((v, i) =>
    Number.isInteger(v) && v < texts.length && (!i || v > required[i - 1])));
  assert.equal(required.length === 1, type === 'control' || type === 'ambiguous');
  assert(texts.length >= 2 && texts.length <= (start === undefined ? 10 : 100) && c.query.trim());
  const body = filler.slice();
  let positions;
  if (start !== undefined) {
    // Preserve V4's exact 100-turn layout, including the original topic changes.
    body.length = 100 - texts.length;
    body.splice(start, 0, ...texts);
    positions = texts.map((_, i) => start + i);
  } else {
    // Divide the 100 user turns among the new statements, leaving at least
    // four unrelated topics between each pair. No replacement or keyword hints.
    const random = n => Math.floor(n * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296));
    for (let i = body.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [body[i], body[j]] = [body[j], body[i]];
    }
    body.length = 100 - texts.length;
    const slots = Array.from({ length: 100 - 4 * (texts.length - 1) }, (_, i) => i);
    positions = texts.map(() => slots.splice(random(slots.length), 1)[0]).sort((a, b) => a - b)
      .map((p, i) => p + 4 * i);
    texts.forEach((text, i) => body.splice(positions[i], 0, text));
  }
  assert.equal(body.length, 100);
  return { id: c.id, query: c.query, type, body, required: required.map(i => positions[i] + 1) };
}

function scenarios(suite) {
  // Pin each suite's seed range to preserve all prior transcript layouts.
  const suites = {
    replay: { offset: 1, load: () => replay },
    fresh: { offset: 1, load: () => [...require('./personal.json'), ...require('./work.json')] },
    validation: { offset: 317, load: () => [...require('./validation-personal.json'), ...require('./validation-work.json')] },
    'v6-challenge': { offset: 527, load: () => require('./v6-challenge.json') },
    'v6-final': { offset: 627, load: () => require('./v6-final.json') },
  };
  assert(Object.hasOwn(suites, suite), 'Unknown Recall suite');
  const { offset, load } = suites[suite];
  const rows = load();
  assert.equal(new Set(rows.map(c => c.id)).size, rows.length);
  assert.equal(new Set(rows.map(c => JSON.stringify([c.query, c.texts]))).size, rows.length);
  return rows.map((c, i) => arrange(c, 7919 * (i + offset)));
}

module.exports = { scenarios };

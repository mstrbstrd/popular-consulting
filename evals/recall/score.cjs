const fs = require('node:fs');
const assert = require('node:assert/strict');
const results = process.argv.slice(2).flatMap(file => JSON.parse(fs.readFileSync(file, 'utf8')));
assert(results.length && new Set(results.map(r => r.id)).size === results.length, 'Expected distinct Recall cases');
const count = (rows, condition) => rows.filter(condition).length;
const summary = [];
const versions = ['v4', 'v5', 'v6'].filter(v => results.some(r => r[v]));
assert(versions.length >= 2 && results.every(r => versions.every(v => r[v])), 'Expected comparable Recall versions');
for (const type of ['all', 'edits', 'chain', 'control', 'ambiguous']) {
  const rows = results.filter(r => type === 'all' || type === r.type || (type === 'edits' && r.required.length > 1));
  if (!rows.length) continue;
  for (const version of versions) {
    const cases = rows.map(r => ({ ...r[version], must: r.required, last: r.required.at(-1) }));
    const preview = count(cases, c => c.preview.includes(c.last));
    const review = count(cases, c => c.review.includes(c.last));
    summary.push({ type, version, n: cases.length, preview, review, surfaced: preview + review,
      missed: cases.length - preview - review,
      exact: count(cases, c => c.preview.join() === c.must.join()),
      allFound: count(cases, c => c.must.every(n => c.preview.includes(n) || c.review.includes(n))),
      extraPreview: count(cases, c => c.preview.some(n => !c.must.includes(n))),
      extraReview: count(cases, c => c.review.some(n => !c.must.includes(n))),
      extraEither: count(cases, c => [...c.preview, ...c.review].some(n => !c.must.includes(n))),
      related: count(cases, c => c.related.length), verified: count(cases, c => c.verified.length),
      wrongVerified: count(cases, c => c.verified.some(n => !c.must.includes(n))) });
  }
}
console.table(summary);

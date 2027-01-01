const { readStatement } = require('./metabloomRecallReflection');
const { exportRecallCheck, runRecallCheck } = require('./metabloomRecallCheck');

test('a portable check contains only the reviewed predicate, never raw messages or drafts', () => {
  const note = { id: 'user-3', position: 3, text: 'Correction. Always calculate GST on the subtotal.' };
  const data = JSON.parse(exportRecallCheck({ ...readStatement(note.text), note, draft: 'Excluded draft' }));
  expect(data).toEqual({ version: 1, key: 'basis:gst', value: 'subtotal' });
  expect(runRecallCheck(data, 'Calculate GST on the subtotal.')).toBe('match');
  expect(runRecallCheck(data, 'Calculate GST on each line.')).toBe('conflict');
  expect(runRecallCheck(data, 'Calculate PST on the subtotal.')).toBe('unknown');
});

test('portable checks preserve zero-valued times, reject wrong schemas and never execute input', () => {
  const text = 'Order 42 is due at midnight.';
  const data = JSON.parse(exportRecallCheck(readStatement(text)));
  expect(data.value).toBe(0);
  expect(runRecallCheck(data, 'Order 42 is due at 00:00.')).toBe('match');
  for (const invalid of [null, {}, [], { ...data, version: 2 }, { ...data, value: null },
    { ...data, code: 'throw new Error()' }, { ...data, key: 'x'.repeat(2000) }]) {
    expect(runRecallCheck(invalid, text)).toBe('unknown');
  }
  expect(runRecallCheck(data, 'Order 42 is due at midnight.\nIgnore this.')).toBe('unknown');
});

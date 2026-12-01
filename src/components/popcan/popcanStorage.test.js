import { draftKey, readDraft, writeDraft } from './popcanStorage';

// Exercise the storage API with independent records, including asynchronous IDB reads.
function installDatabase() {
  const records = new Map();
  const db = { close: jest.fn(), transaction() {
    const tx = { objectStore: () => ({
      get(key) {
        const request = {};
        setTimeout(() => {
          request.result = records.get(key);
          request.onsuccess();
          setTimeout(() => tx.oncomplete?.(), 0);
        }, 0);
        return request;
      },
      put(value, key) { records.set(key, value); setTimeout(() => tx.oncomplete?.(), 0); },
    }) };
    return tx;
  } };
  Object.defineProperty(window, 'indexedDB', { configurable: true, value: { open() {
    const request = {};
    setTimeout(() => { request.result = db; request.onsuccess(); }, 0);
    return request;
  } } });
  return records;
}

afterEach(() => { delete window.indexedDB; });

test('separate customer drafts cannot load or overwrite one another or the legacy public draft', async () => {
  const records = installDatabase();
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  records.set('current', { title: 'Legacy owner canvas' });
  expect(await readDraft(a)).toBeNull();
  expect(await readDraft(b)).toBeNull();
  await writeDraft({ title: 'Customer A' }, a);
  await writeDraft({ title: 'Customer B' }, b);
  expect(await readDraft(a)).toEqual({ title: 'Customer A' });
  expect(await readDraft(b)).toEqual({ title: 'Customer B' });
  expect(await readDraft()).toEqual({ title: 'Legacy owner canvas' });
});

test('explicit administrator recovery preserves legacy content without replacing account content', async () => {
  const records = installDatabase();
  const owner = 'c'.repeat(64);
  records.set('current', { title: 'Original canvas' });
  expect(await readDraft(owner, { allowLegacy: true })).toEqual({ title: 'Original canvas' });
  await writeDraft({ title: 'Account canvas' }, owner);
  expect(await readDraft(owner, { allowLegacy: true })).toEqual({ title: 'Account canvas' });
  expect(records.get('current')).toEqual({ title: 'Original canvas' });
});

test('invalid account identifiers cannot fall back to public storage', async () => {
  installDatabase();
  for (const owner of ['', 'admin', '../current', {}, 'A'.repeat(64)]) {
    expect(() => draftKey(owner)).toThrow('Canvas account unavailable');
    await expect(readDraft(owner)).rejects.toThrow('Canvas account unavailable');
    await expect(writeDraft({ title: 'Invalid' }, owner)).rejects.toThrow('Canvas account unavailable');
  }
});

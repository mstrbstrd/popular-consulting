// Run after npm run build. Requires Playwright and its Chromium browser.
// node evals/recall/run.cjs ../recall-v5 [suite] [../recall-v4]
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const { createServer } = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { scenarios } = require('./fixtures.cjs');
const { createMetabloomThreadSnapshot } = require('../../src/components/metabloomThreadProtocol');
assert(process.argv[2], 'Usage: node evals/recall/run.cjs ../recall-v5 [suite] [../recall-v4]');
const baseline = require(path.resolve(process.argv[2], 'src/components/metabloomRecallSearch'));
const legacy = process.argv[4] && require(path.resolve(process.argv[4], 'src/components/metabloomRecallSearch'));
const current = require('../../src/components/metabloomRecallSearch');
assert.notEqual(baseline, current, 'Provide a separate V5 checkout');
const build = path.resolve(__dirname, '../../build');
const suite = process.argv[3] || 'replay';
const cases = scenarios(suite);

function measure(search, messages, query, semantic) {
  const notes = search.getRecallNotes(messages);
  assert.equal(notes.length, 100);
  const find = search.createRecallSearch(notes);
  const first = find(query, 2, semantic);
  const r = first.nextLimit ? find(query, first.nextLimit, semantic) : first;
  if (semantic && r.status === 'preview') {
    assert(Array.isArray(r.evidence), 'V5 or later required for semantic comparison');
  }
  const sources = [...r.quotes, ...r.unresolved || [], ...r.related || []];
  assert.equal(sources.length, new Set(sources).size);
  assert(sources.every(s => notes.includes(s)));
  assert(r.quotes.length <= 6 && r.quotes.reduce((s, n) => s + n.text.length, 0) <= 1600);
  assert(r.quotes.every((s, i) => !i || s.position > r.quotes[i - 1].position));
  const positions = new Map(r.quotes.map(n => [n.id, n.position]));
  for (const link of r.links || []) {
    assert(positions.get(link.from) < positions.get(link.to));
    if (link.restored) assert(positions.get(link.restored) < positions.get(link.from));
  }
  // Suggestions can reference a quote, never another suggestion.
  assert((r.evidence || []).length <= 3);
  for (const link of r.evidence || []) {
    const target = r.unresolved.find(n => n.id === link.to);
    assert(positions.get(link.from) < target?.position && !link.verified);
  }
  const turn = note => (note.position + 1) / 2;
  return { status: r.status, preview: r.quotes.map(turn), review: (r.unresolved || []).map(turn),
    related: (r.related || []).map(turn), verified: (r.links || []).filter(l => l.verified)
      .map(l => turn(r.quotes.find(n => n.id === l.to))) };
}

function compare({ id, type, body, query, required }, semantic) {
  const messages = body.flatMap((content, j) => [
    { id: 'user-' + (j * 2 + 1), role: 'user', source: 'interface', status: 'complete', content },
    { id: 'assistant-' + (j * 2 + 2), role: 'assistant', source: 'model', status: 'complete', content: 'OK.' },
  ]);
  const chat = createMetabloomThreadSnapshot({ conversation: { messages, counter: 200 },
    visuals: { version: 1, records: [], lastInteractedId: null }, workspace: null }).conversation.messages;
  const keyword = measure(baseline, chat, query);
  assert.deepEqual(measure(current, chat, query), keyword, 'fallback drift ' + id);
  const v4 = legacy && measure(legacy, chat, query);
  if (legacy) assert.deepEqual(keyword, v4, 'V5 fallback drift ' + id);
  // Preserve selection order and quantized batching. Both versions see
  // the same worker output, never embeddings computed for a shorter history.
  assert.equal(semantic.vectors.length, body.length);
  const v5 = measure(baseline, chat, query, semantic);
  const v6 = measure(current, chat, query, semantic);
  return { id, type, required, v4, v5, v6 };
}

async function run() {
  const { documentSecurityHeaders } = await import('../../server/document-security.mjs');
  const client = buildSync({ entryPoints: [require.resolve('../../src/components/metabloomRecallWorker')],
    bundle: true, write: false, globalName: 'recall' }).outputFiles[0].text;
  const http = createServer((req, res) => {
    const url = req.url;
    const type = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };
    const headers = documentSecurityHeaders('', url);
    if (url === '/') return res.writeHead(200, { ...headers, 'Content-Type': 'text/html' })
      .end('<!doctype html><script src="/client.js"></script>');
    if (url === '/client.js') return res.writeHead(200, { ...headers, 'Content-Type': type['.js'] }).end(client);
    if (!/^\/static\/recall\/v1\/(runtime\/)?[\w-]+[.\w-]+$/.test(url) || !fs.existsSync(build + url)) {
      return res.writeHead(404).end();
    }
    res.writeHead(200, { ...headers, 'Content-Type': type[path.extname(url)] || 'application/octet-stream' });
    fs.createReadStream(build + url).pipe(res);
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + http.address().port;
    const results = [];
    let next = 0;
    async function batch() {
      const page = await browser.newPage();
      await page.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
      await page.goto(origin);
      await page.evaluate(() => { window.session = window.recall.createRecallWorker(); });
      while (next < cases.length) {
        const i = next++;
        const { body, query } = cases[i];
        const semantic = await page.evaluate(async ({ body, query }) => {
          const vectors = await window.session.encode(body);
          const [queryVector] = await window.session.encode([query]);
          return { vectors: vectors.map(v => Array.from(v)), queryVector: Array.from(queryVector) };
        }, { body, query });
        results[i] = compare(cases[i], semantic);
        if ((i + 1) % 25 === 0) console.error(suite, i + 1, '/', cases.length);
      }
      await page.evaluate(() => window.session.dispose());
    }
    await Promise.all(Array.from({ length: 3 }, batch));
    console.log(JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
    http.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });

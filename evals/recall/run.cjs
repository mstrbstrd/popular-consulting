// Run after npm run build. Requires Playwright and its Chromium browser.
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const { createServer } = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { scenarios } = require('./fixtures.cjs');
const { createMetabloomThreadSnapshot } = require('../../src/components/metabloomThreadProtocol');
const baseline = require(path.resolve(process.argv[2], 'src/components/metabloomRecallSearch'));
const current = require('../../src/components/metabloomRecallSearch');
const build = path.resolve(__dirname, '../../build');
const suite = process.argv[3] || 'replay';
assert(['replay', 'fresh', 'validation'].includes(suite));

function measure(search, messages, query, semantic) {
  const notes = search.getRecallNotes(messages);
  assert.equal(notes.length, 100);
  const find = search.createRecallSearch(notes);
  const first = find(query, 2, semantic);
  const r = first.nextLimit ? find(query, first.nextLimit, semantic) : first;
  const sources = [...r.quotes, ...r.unresolved || [], ...r.related || []];
  assert.equal(sources.length, new Set(sources).size);
  assert(sources.every(s => notes.includes(s)));
  assert(r.quotes.length <= 6 && r.quotes.reduce((s, n) => s + n.text.length, 0) <= 1600);
  assert(r.quotes.every((s, i) => !i || s.position > r.quotes[i - 1].position));
  const turn = note => (note.position + 1) / 2;
  return { status: r.status, preview: r.quotes.map(turn), review: (r.unresolved || []).map(turn),
    related: (r.related || []).map(turn), verified: (r.links || []).filter(l => l.verified)
      .map(l => turn(r.quotes.find(n => n.id === l.to))) };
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
    const cases = scenarios(suite);
    const results = [];
    let next = 0;
    async function batch() {
      const page = await browser.newPage();
      await page.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
      await page.goto(origin);
      await page.evaluate(() => { window.session = window.recall.createRecallWorker(); });
      while (next < cases.length) {
        const i = next++;
        const { id, type, body, query, required } = cases[i];
        const messages = body.flatMap((content, j) => [
          { id: 'user-' + (j * 2 + 1), role: 'user', source: 'interface', status: 'complete', content },
          { id: 'assistant-' + (j * 2 + 2), role: 'assistant', source: 'model', status: 'complete', content: 'OK.' },
        ]);
        const chat = createMetabloomThreadSnapshot({ conversation: { messages, counter: 200 },
          visuals: { version: 1, records: [], lastInteractedId: null }, workspace: null }).conversation.messages;
        const v4 = measure(baseline, chat, query);
        assert.deepEqual(measure(current, chat, query), v4, 'fallback drift ' + id);
        const semantic = await page.evaluate(async ({ body, query }) => {
          const vectors = await window.session.encode(body);
          const [queryVector] = await window.session.encode([query]);
          return { vectors: vectors.map(v => Array.from(v)), queryVector: Array.from(queryVector) };
        }, { body, query });
        const v5 = measure(current, chat, query, semantic);
        results[i] = { id, type, required, v4, v5 };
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

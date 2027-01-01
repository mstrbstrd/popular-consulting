// Usage: node evals/recall/check.cjs private.recall-check.json < statement.txt
// Exit 0 only for a match. Never echo potentially private input or paths.
const fs = require('node:fs');
const { runRecallCheck } = require('../../src/components/metabloomRecallCheck');

async function run() {
  if (process.argv.length !== 3 || process.stdin.isTTY) return 'unknown';
  const path = process.argv[2];
  const info = fs.statSync(path);
  if (!info.isFile() || info.size > 16384) return 'unknown';
  const data = JSON.parse(fs.readFileSync(path, 'utf8'));
  const parts = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 8192) return 'unknown';
    parts.push(chunk);
  }
  const candidate = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts));
  return runRecallCheck(data, candidate.replace(/\r?\n$/, ''));
}

run().catch(() => 'unknown').then(outcome => {
  process.exitCode = { match: 0, conflict: 1, unknown: 2 }[outcome];
  console.log(outcome);
});

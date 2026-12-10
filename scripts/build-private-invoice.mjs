import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { verifyPrivateInvoiceBoundary } from './verify-private-invoice-boundary.mjs';

const root = process.cwd();
const documentPath = path.join(root, 'build/invoice-generator/index.html');
if (!fs.existsSync(documentPath)) throw new Error('Generate route HTML before the private entrypoint.');
await verifyPrivateInvoiceBoundary({ root });
const result = await build({
  entryPoints: ['src/invoice-entry.js'], outdir: 'build/_private/invoice',
  entryNames: 'app-[hash]', assetNames: 'asset-[hash]', publicPath: '/_private/invoice',
  // Code loaded on demand (the PDF writer) becomes its own chunk, gated by the
  // same /_private middleware as the entry, instead of weighing on every visit.
  splitting: true, chunkNames: 'chunk-[hash]',
  bundle: true, format: 'esm', platform: 'browser', target: ['es2020'],
  minify: true, sourcemap: false, metafile: true, legalComments: 'none',
  // Shared components read these build flags; give the private editor the same
  // values the public bundle inlines (an undefined process would throw on load).
  define: { 'process.env.NODE_ENV': '"production"',
    'process.env.REACT_APP_METABLOOM_CALENDAR_ENABLED': JSON.stringify(process.env.REACT_APP_METABLOOM_CALENDAR_ENABLED || ''),
    'process.env.REACT_APP_METABLOOM_INVOICES_V2': JSON.stringify(process.env.REACT_APP_METABLOOM_INVOICES_V2 || '') },
  loader: { '.js': 'jsx', '.png': 'file', '.webp': 'file', '.jpg': 'file', '.jpeg': 'file', '.svg': 'file' },
});
const [entryPath, entry] = Object.entries(result.metafile.outputs).find(([, value]) => value.entryPoint === 'src/invoice-entry.js') || [];
if (!entryPath || !entry.cssBundle) throw new Error('Missing private invoice JS/CSS.');
// The browser has no process object: any environment read esbuild did not
// replace would throw when the editor loads (it once broke the guided invoice).
for (const output of Object.keys(result.metafile.outputs).filter(file => file.endsWith('.js'))) {
  if (/\bprocess\.env\b/.test(fs.readFileSync(output, 'utf8')))
    throw new Error(`The private invoice bundle reads process.env (${output}); add the flag to define.`);
}
const href = file => `/${path.relative('build', file).split(path.sep).join('/')}`;
// Direct invoice URLs use the same navigation shell. The public shell knows
// only this protected manifest URL; the editor remains a separate private build.
fs.writeFileSync('build/_private/invoice/manifest.json', JSON.stringify({
  version: 1, module: href(entryPath), css: href(entry.cssBundle),
}));
// Fail the build if private implementation/default data leaked back into a public chunk.
for (const name of fs.readdirSync('build/static/js').filter(file => file.endsWith('.js'))) {
  const source = fs.readFileSync(`build/static/js/${name}`, 'utf8');
  for (const marker of ['Your totals appear here once each item', '1077-2B Clement Ave', 'Your company', 'Draft not loaded.', '79078225']) {
    if (source.includes(marker)) throw new Error(`Private invoice content in public bundle: ${name}`);
  }
}
console.log('Built isolated invoice entrypoint; public bundles passed private-content checks.');

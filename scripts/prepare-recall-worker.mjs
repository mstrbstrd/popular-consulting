import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';

// CRA serves public/ in development and copies it into build/ in production.
// Pin all assets locally. A partial model checkout must fail before deployment.
const root = new URL('../public/static/recall/v1/', import.meta.url);
for (const [file, expected] of Object.entries({
  'model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
})) {
  const digest = createHash('sha256').update(readFileSync(new URL(file, root))).digest('hex');
  if (digest !== expected) throw new Error(`Invalid Recall asset: ${file}`);
}

const runtime = new URL('runtime/', root);
mkdirSync(runtime, { recursive: true });
for (const file of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  copyFileSync(new URL(`../node_modules/onnxruntime-web/dist/${file}`, import.meta.url), new URL(file, runtime));
}
const tokenizer = new URL('../node_modules/@huggingface/tokenizers/', import.meta.url);
copyFileSync(new URL('dist/tokenizers.min.mjs', tokenizer), new URL('tokenizers.min.mjs', runtime));
copyFileSync(new URL('LICENSE', tokenizer), new URL('LICENSE-Apache-2.0.txt', runtime));

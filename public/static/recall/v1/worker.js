import * as ort from './runtime/ort.wasm.min.mjs';
import { Tokenizer } from './runtime/tokenizers.min.mjs';

// Dedicated worker for one selection. The only requests are static assets.
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
const dimensions = 384;
const windowSize = 254; // Reserve CLS and SEP inside MiniLM's 256-token window.
let model;

async function load() {
  const read = async name => {
    const response = await fetch(name, { mode: 'same-origin', redirect: 'error' });
    if (!response.ok) throw new Error('Missing Recall asset');
    return response;
  };
  const [vocab, config, bytes] = await Promise.all([
    read('./tokenizer.json').then(r => r.json()),
    read('./tokenizer_config.json').then(r => r.json()),
    read('./model_quantized.onnx').then(r => r.arrayBuffer()),
  ]);
  const tokenizer = new Tokenizer({ ...vocab, padding: null, truncation: null }, config);
  const session = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'] });
  return { tokenizer, session };
}

async function embed(texts, { tokenizer, session }) {
  const rows = [];
  const vectors = texts.map((text, index) => {
    const tokens = tokenizer.encode(text, { add_special_tokens: false }).ids;
    if (!tokens.length) throw new Error('No tokens');
    // Do not silently discard a correction at the end of a long message.
    for (let i = 0; i < tokens.length; i += windowSize) {
      rows.push({ index, ids: [101, ...tokens.slice(i, i + windowSize), 102] });
    }
    return new Float32Array(dimensions);
  });
  rows.sort((a, b) => a.ids.length - b.ids.length);
  for (let start = 0; start < rows.length;) {
    // Bound padded activations even for a selection of all long messages.
    let count = 1;
    while (count < 8 && start + count < rows.length && (count + 1) * rows[start + count].ids.length <= 512) count++;
    const batch = rows.slice(start, start + count);
    start += count;
    const width = batch[count - 1].ids.length;
    const ids = new BigInt64Array(count * width);
    const mask = new BigInt64Array(count * width);
    batch.forEach((row, j) => row.ids.forEach((id, i) => {
      ids[j * width + i] = BigInt(id);
      mask[j * width + i] = 1n;
    }));
    const tensor = data => new ort.Tensor('int64', data, [count, width]);
    const outputs = await session.run({
      input_ids: tensor(ids),
      attention_mask: tensor(mask),
      token_type_ids: tensor(new BigInt64Array(ids.length)),
    });
    const hidden = outputs.last_hidden_state;
    if (hidden.dims.join() !== [count, width, dimensions].join()) throw new Error('Unexpected tensor');
    // Masked mean pooling across all chunks. Normalizing the sum cancels
    // the mean divisor. Restore the caller's original order after batching.
    const data = hidden.data;
    batch.forEach((row, j) => {
      const vector = vectors[row.index];
      for (let i = 0; i < row.ids.length; i++) {
        const offset = (j * width + i) * dimensions;
        for (let k = 0; k < dimensions; k++) vector[k] += data[offset + k];
      }
    });
    hidden.dispose();
  }
  for (const vector of vectors) {
    const norm = Math.hypot(...vector);
    if (!Number.isFinite(norm) || !norm) throw new Error('Invalid embedding');
    for (let k = 0; k < dimensions; k++) vector[k] /= norm;
  }
  return vectors;
}

self.onmessage = async ({ data }) => {
  try {
    if (!Array.isArray(data) || !data.length || data.length > 200 ||
      Array.from(data).some(text => typeof text !== 'string' || text.length > 1600 || !text.trim())) {
      throw new Error('Invalid selection');
    }
    model ??= load();
    const vectors = await embed(data, await model);
    self.postMessage(vectors, vectors.map(v => v.buffer));
  } catch {
    // No text, vectors or runtime error details in diagnostics.
    self.postMessage(null);
  }
};

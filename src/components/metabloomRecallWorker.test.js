import { createRecallWorker } from './metabloomRecallWorker';

const original = globalThis.Worker;
let worker, client;

beforeEach(() => {
  worker = { terminate: jest.fn(), postMessage: jest.fn() };
  globalThis.Worker = jest.fn(() => worker);
  client = createRecallWorker();
});

afterEach(() => {
  client.dispose();
  globalThis.Worker = original;
  jest.useRealTimers();
});

function vector(i) {
  const result = new Float32Array(384);
  result[i] = 1;
  return result;
}

test('nothing loads until a valid selection and all requests use the same local worker', async () => {
  for (const texts of [null, [], Array(1), [' '], ['x'.repeat(1601)], Array(201).fill('test')]) {
    await expect(client.encode(texts)).rejects.toThrow('Invalid Recall request');
  }
  expect(globalThis.Worker).not.toHaveBeenCalled();
  const first = client.encode(['Two', 'One']);
  expect(globalThis.Worker).toHaveBeenCalledWith('/static/recall/v1/worker.js', { type: 'module' });
  expect(worker.postMessage).toHaveBeenCalledWith(['Two', 'One']);
  const obsolete = client.encode(['query']);
  const latest = client.encode(['query changes']);
  await expect(obsolete).rejects.toThrow('superseded');
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  worker.onmessage({ data: [vector(2), vector(1)] });
  await expect(first).resolves.toEqual([vector(2), vector(1)]);
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
  expect(worker.postMessage).toHaveBeenLastCalledWith(['query changes']);
  worker.onmessage({ data: [vector(3)] });
  await expect(latest).resolves.toEqual([vector(3)]);
  expect(globalThis.Worker).toHaveBeenCalledTimes(1);
});

test('closing a selection rejects pending work and ignores a late reply', async () => {
  const current = client.encode(['message']);
  const pending = client.encode(['question']);
  client.dispose();
  client.dispose();
  worker.onmessage({ data: [vector(1)] });
  await expect(current).rejects.toThrow('unavailable');
  await expect(pending).rejects.toThrow('unavailable');
  await expect(client.encode(['other selection'])).rejects.toThrow();
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
});

test('failed initialization, malformed outputs and timeouts never produce partial results', async () => {
  jest.useFakeTimers();
  for (const fail of [
    () => worker.onerror({ preventDefault() {} }),
    () => worker.onmessageerror(),
    () => worker.onmessage({ data: null }),
    () => worker.onmessage({ data: Array(1) }),
    () => worker.onmessage({ data: [vector(1), vector(2)] }),
    () => worker.onmessage({ data: [new Float32Array(12)] }),
    () => worker.onmessage({ data: [new Float32Array(384)] }),
    () => worker.onmessage({ data: [vector(1).fill(NaN)] }),
    () => jest.advanceTimersByTime(60000),
  ]) {
    client = createRecallWorker();
    const pending = client.encode(['private']);
    fail();
    await expect(pending).rejects.toThrow('Local Recall unavailable');
  }
  expect(jest.getTimerCount()).toBe(0);
});

test('unsupported browsers reject asynchronously without exposing platform details', async () => {
  globalThis.Worker = jest.fn(() => { throw new Error('internal'); });
  await expect(client.encode(['private'])).rejects.toThrow('Local Recall unavailable');
});

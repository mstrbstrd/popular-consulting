// One worker per opted-in selection. Keep a single active batch and only the
// newest queued search so keystrokes cannot create an unbounded backlog.
export function createRecallWorker() {
  let worker, active, queued, timer;
  let closed = false;

  function dispose() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    worker?.terminate();
    const error = new Error('Local Recall unavailable');
    active?.reject(error);
    queued?.reject(error);
    worker = active = queued = null;
  }

  function receive({ data }) {
    if (closed) return;
    if (!active || !Array.isArray(data) || data.length !== active.count ||
      !Array.from(data).every(v => v instanceof Float32Array && v.length === 384 && Math.abs(Math.hypot(...v) - 1) < 0.001)) {
      dispose();
      return;
    }
    clearTimeout(timer);
    active.resolve(data);
    active = null;
    if (queued) send();
  }

  function send() {
    const { texts, resolve, reject } = queued;
    queued = null;
    active = { count: texts.length, resolve, reject };
    try {
      if (!worker) {
        worker = new Worker('/static/recall/v1/worker.js', { type: 'module' });
        worker.onmessage = receive;
        worker.onmessageerror = dispose;
        worker.onerror = event => {
          event.preventDefault();
          dispose();
        };
      }
      timer = setTimeout(dispose, 60000);
      worker.postMessage(texts);
    } catch {
      dispose();
    }
  }

  function encode(texts) {
    return new Promise((resolve, reject) => {
      if (closed || !Array.isArray(texts) || !texts.length || texts.length > 200 ||
        Array.from(texts).some(text => typeof text !== 'string' || text.length > 1600 || !text.trim())) {
        reject(new Error('Invalid Recall request'));
        return;
      }
      queued?.reject(new Error('Recall request superseded'));
      queued = { texts: texts.slice(), resolve, reject };
      if (!active) send();
    });
  }

  return { encode, dispose };
}

import React from 'react';
import { createRecallWorker } from './metabloomRecallWorker';

// A selection owns its worker. Each query owns just its answer. Check both
// identities during render as well as on completion, before effects clean up.
export default function useRecallMeaning(chosen, query, enabled) {
  const [index, setIndex] = React.useState(null);
  const [answer, setAnswer] = React.useState(null);
  const active = enabled && chosen.length > 0;

  React.useEffect(() => {
    setIndex(null);
    if (!active) return;
    let current = true;
    const worker = createRecallWorker();
    worker.encode(chosen.map(n => n.text)).then(vectors => {
      if (current) setIndex({ chosen, worker, vectors });
    }).catch(() => {
      worker.dispose();
      if (current) setIndex({ chosen, failed: true });
    });
    return () => {
      current = false;
      worker.dispose();
    };
  }, [chosen, active]);

  React.useEffect(() => {
    setAnswer(null);
    if (!active || !query.trim() || index?.chosen !== chosen || index.failed) return;
    let current = true;
    const timer = setTimeout(() => {
      index.worker.encode([query]).then(([queryVector]) => {
        if (current) setAnswer({ index, query, queryVector });
      }).catch(() => {
        if (!current) return;
        index.worker.dispose();
        setIndex({ chosen, failed: true });
      });
    }, 180);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [chosen, active, index, query]);

  if (!active) return {};
  if (index?.chosen !== chosen) return { status: 'Preparing local search. Keyword results are available.' };
  if (index.failed) return { status: 'Local model unavailable. Keyword search still works.' };
  if (!query.trim()) return { status: 'Local model ready.' };
  if (answer?.index !== index || answer.query !== query) return { status: 'Checking related messages…' };
  return { status: 'Checked by meaning on this device.', semantic: { vectors: index.vectors, queryVector: answer.queryVector } };
}

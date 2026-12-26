// Local display only. A transcript is never authorization to send an old message.
const { MAX_METABLOOM_THREAD_MESSAGES } = require('./metabloomThreadProtocol');
const MAX_RECALL_CHARS = 1600;
const MIN_WEIGHT = 0.95;
const ignored = new Set(('a an and are did do for how i in is it of on our should the to was we what '
  + 'when which will with about decide decided').split(' '));

function terms(text) {
  const words = text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return new Set(words.filter(word => !ignored.has(word)));
}

function getRecallNotes(messages) {
  if (!Array.isArray(messages) || messages.length > MAX_METABLOOM_THREAD_MESSAGES) return [];
  const seen = new Set();
  const notes = [];
  for (const [index, message] of messages.entries()) {
    if (typeof message?.id !== 'string') continue;
    if (seen.has(message.id)) return [];
    seen.add(message.id);
    if (message.role !== 'user' || message.source !== 'interface' || message.status !== 'complete'
      || !/^user-[1-9]\d{0,15}$/.test(message.id) || Number(message.id.slice(5)) >= Number.MAX_SAFE_INTEGER
      || message.segments?.length || typeof message.content !== 'string'
      || message.content.length > MAX_RECALL_CHARS || !message.content.trim()) continue;
    notes.push({ id: message.id, text: message.content, position: index + 1 });
  }
  return notes;
}

// Only pass notes selected for this search. Compute the denominator over the
// entire selection so dropping ambiguous results cannot inflate their weight.
function previewRecall(notes, query, limit = 2) {
  const stop = status => ({ status, quotes: [] });
  if (!notes.length) return stop('none');
  if (typeof query !== 'string' || query.length > MAX_RECALL_CHARS
    || !Number.isInteger(limit) || limit < 1 || limit > 3) return stop('weak');
  const words = [...terms(query)];
  if (words.length < 2) return stop('weak');
  const ranked = notes.map(note => {
    const vocabulary = terms(note.text);
    const hits = words.filter(word => vocabulary.has(word)).length;
    return { note, hits, weight: Math.exp(8 * hits / words.length) };
  }).sort((a, b) => b.hits - a.hits);
  const total = ranked.reduce((sum, item) => sum + item.weight, 0);
  let kept = 0;
  const quotes = [];
  for (const { hits, note, weight } of ranked.slice(0, limit)) {
    if (hits < 2 || hits * 2 < words.length) break;
    quotes.push(note);
    kept += weight;
    if (kept < MIN_WEIGHT * total || hits === ranked[quotes.length]?.hits) continue;
    if (quotes.reduce((sum, item) => sum + item.text.length, 0) > MAX_RECALL_CHARS) return stop('too-long');
    // This measures concentration of keyword matches, never model confidence.
    const mass = kept / total;
    return { status: 'preview', quotes, mass, kl: mass === 1 ? 0 : -Math.log(mass) };
  }
  return stop(quotes.length ? 'widen' : 'weak');
}

module.exports = { getRecallNotes, previewRecall, MAX_RECALL_CHARS };

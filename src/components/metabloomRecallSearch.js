// Local display only. A transcript is never authorization to send an old message.
const { MAX_METABLOOM_THREAD_MESSAGES } = require('./metabloomThreadProtocol');
const MAX_RECALL_CHARS = 1600;
const MIN_WEIGHT = 0.95;
const ignored = new Set(('a an and are did do does for how i in is it of on our should the to was we what '
  + 'when which will with about decide decided has have this that at by my please would could you me').split(' '));

// Small, auditable equivalence classes. Count one concept once even when the
// query repeats it in different words. Keep names, numbers and negations distinct.
const concepts = new Map();
for (const group of [
  'vote votes voting ballot ballots poll polls', 'deadline deadlines cutoff cutoffs close closes closing due',
  'meeting meetings appointment appointments', 'start starts begin begins', 'repair repairs fixing fix',
  'launch launches release releases rollout', 'payment payments', 'invoice invoices bill bills billing',
  'price prices pricing cost costs', 'estimate estimates quote quotes', 'client clients customer customers',
  'delivery shipping shipment', 'collection pickup', 'purchase purchases buying buy',
  'colour color colours colors', 'schedule scheduled scheduling', 'proposal proposals motion motions',
  'venue location', 'reservation reservations booking bookings', 'cancelled canceled', 'cancel revoke',
  'salary pay wages', 'refund reimbursement', 'deposit downpayment', 'permit permission',
  'budget allocation', 'document documents file files', 'signoff approval',
]) {
  const [concept, ...aliases] = group.split(' ');
  for (const alias of aliases) concepts.set(alias, concept);
}

function terms(text) {
  const words = text.replace(/\bcut[ -]off\b/g, 'cutoff').match(/[\p{L}\p{N}]+/gu) || [];
  return new Set(words.filter(word => !ignored.has(word)).map(word => concepts.get(word) || word));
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
    const note = { id: message.id, text: message.content, position: index + 1 };
    // Only bridge one assistant turn. Filtering the selection must never make
    // two formerly separated user messages look like immediate neighbours.
    if (messages[index - 1]?.role === 'assistant' && messages[index - 2]?.role === 'user') {
      note.after = index - 1;
    }
    notes.push(note);
  }
  return notes;
}

const revision = /\b(?:actually|correction|corrected|instead|update[ds]?|revised|changed|moved|rescheduled|extended|postponed|cancelled|canceled|supersedes|now|no longer|make that|scratch that)\b/;
const filler = new Set(('make change from until pm am now instead actually moved correction corrected updated update '
  + 'rescheduled extended postponed revised changed new only no longer sorry its s not don t it '
  + 'against support approve reject oppose agree disagree cancelled confirmed').split(' '));
// A shared field such as "vote deadline" cannot by itself identify which
// project the user means. Keep "roof" distinct from "garden", for instance.
const fields = new Set(('vote deadline date day time hour amount price meeting schedule start launch proposal '
  + 'current latest final last exact first original revised closing').split(' '));
const topicWord = word => !fields.has(word) && !filler.has(word)
  && !/^(?:\d+(?:am|pm)?|(?:mon|tues|wednes|thurs|fri|satur|sun)day)$/.test(word);

function describe(note) {
  const text = note.text.normalize('NFKC').toLowerCase().replace(/\b([ap])\.m\b\.?/g, '$1m');
  const words = terms(text);
  const facts = {};
  // A single unambiguous value can flag a difference. A range or a quote
  // containing both the old and new values cannot establish a replacement.
  const times = [...text.matchAll(/\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/g)];
  if (times.length === 1) {
    const [, hour, minute, period, hour24, minute24] = times[0];
    if (!period || (Number(hour) >= 1 && Number(hour) <= 12)) {
      const hours = period ? Number(hour) % 12 + (period === 'pm' ? 12 : 0) : Number(hour24);
      facts.time = hours * 60 + Number(minute || minute24 || 0);
    }
  }
  const dates = text.match(/\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{4}-\d{2}-\d{2})\b/g);
  if (dates?.length === 1) facts.date = dates[0];
  const amounts = text.match(/[$€£]\s?\d[\d,]*(?:\.\d+)?|\b\d+(?:\.\d+)?\s?(?:cad|usd|eur|gbp)\b/g);
  if (amounts?.length === 1) facts.amount = amounts[0].replace(/[,\s]/g, '').replace(/\.00$/, '');
  const stance = text.replace(/\b(?:don't|don’t|no longer|doesn't|doesn’t)\b/g, 'not');
  const states = ['confirmed', 'cancelled'].filter(state => words.has(state));
  if (states.length === 1 && !/\bnot (?:confirmed|cancelled|canceled)\b/.test(stance)) facts.status = states[0];
  if (!/\bnot (?:oppose|reject|against|disagree)\b/.test(stance)) {
    if (/\b(?:oppose[ds]?|against|reject(?:ed)?|disagree|veto|not (?:support|approve|agree|in favou?r))\b/.test(stance)) {
      facts.stance = 'against';
    } else if (/\b(?:support(?:ed)?|approve[ds]?|in favou?r|agree)\b/.test(stance)) facts.stance = 'for';
  }
  const subjects = [...words].filter(word => !filler.has(word) && !/^\d+(?:am|pm)?$/.test(word) && word !== facts.date);
  return { note, words, subjects, topics: subjects.filter(topicWord), facts, revision: revision.test(text) };
}

function differences(first, second) {
  return Object.keys(first.facts).filter(key => second.facts[key] !== undefined && first.facts[key] !== second.facts[key]);
}

// Audit every selected source independently of its search weight. A short,
// subject-free correction needs an immediate predecessor. A distant revision
// must identify the topic itself. Never treat recency as proof of truth.
function linked(first, second) {
  const [older, newer] = first.note.position < second.note.position ? [first, second] : [second, first];
  const changed = differences(older, newer);
  if (!newer.revision && !changed.length) return false;
  const adjacent = newer.note.position === older.note.position + 1 || newer.note.after === older.note.position;
  const shared = newer.subjects.filter(word => older.words.has(word)).length;
  // A field-only follow-up ("polls now close") could refer to a different
  // conversation after a topic switch. Only carry that context one turn.
  const sameTopic = newer.topics.some(word => older.words.has(word));
  if (shared >= 2 && (adjacent || sameTopic)) return true;
  if (!adjacent) return false;
  if (sameTopic && newer.revision) return true;
  if (shared && shared === newer.subjects.length) return true;
  if (!newer.subjects.length) return changed.length > 0;
  return changed.includes('amount') && newer.subjects.every(word => word === 'price' || word === 'amount');
}

function createRecallSearch(notes) {
  const indexed = notes.map(describe);
  return (query, limit = 2) => {
    const stop = status => ({ status, quotes: [] });
    if (!indexed.length) return stop('none');
    if (typeof query !== 'string' || query.length > MAX_RECALL_CHARS
      || !Number.isInteger(limit) || limit < 1 || limit > 3) return stop('weak');
    const words = [...terms(query.normalize('NFKC').toLowerCase())];
    if (words.length < 2) return stop('weak');
    const topics = words.filter(topicWord);
    const ranked = indexed.map(item => {
      const onTopic = !topics.length || topics.some(word => item.words.has(word));
      const hits = onTopic ? words.filter(word => item.words.has(word)).length : 0;
      return { ...item, onTopic, hits, weight: Math.exp(8 * hits / words.length) };
    }).sort((a, b) => b.hits - a.hits);
    const strong = item => item.hits >= 2 && item.hits * 2 >= words.length;
    if (!strong(ranked[0])) return stop('weak');
    const total = ranked.reduce((sum, item) => sum + item.weight, 0);
    const kept = new Set();
    let weight = 0;
    for (const item of ranked) {
      if (!strong(item)) break;
      kept.add(item);
      if (kept.size > limit) return stop('widen');
      weight += item.weight;
      if (weight >= MIN_WEIGHT * total && item.hits !== ranked[kept.size]?.hits) break;
    }

    // Even a near-perfect match may be obsolete. Follow bounded chains in both
    // directions so a query using either the old or new wording can find both.
    for (const match of kept) {
      for (const item of ranked) {
        if (kept.has(item) || (!item.onTopic && item.topics.length) || !linked(match, item)) continue;
        kept.add(item);
        if (kept.size > limit) return stop('widen');
        weight += item.weight;
      }
    }
    if (weight < MIN_WEIGHT * total) return stop('widen');
    const ordered = [...kept].sort((a, b) => a.note.position - b.note.position);
    const quotes = ordered.map(item => item.note);
    if (quotes.reduce((sum, note) => sum + note.text.length, 0) > MAX_RECALL_CHARS) return stop('too-long');
    const changes = new Set();
    const updates = [];
    for (const [i, item] of ordered.entries()) {
      if (i && item.revision) updates.push(item.note.id);
      for (const earlier of ordered.slice(0, i)) {
        for (const key of differences(earlier, item)) changes.add(key);
      }
    }
    // Concentration describes these scores only. It cannot certify correctness.
    const mass = Math.min(1, weight / total);
    return { status: 'preview', quotes, mass, kl: mass === 1 ? 0 : -Math.log(mass),
      changes: [...changes], updates };
  };
}

function previewRecall(notes, query, limit) {
  return createRecallSearch(notes)(query, limit);
}

module.exports = { getRecallNotes, createRecallSearch, previewRecall, MAX_RECALL_CHARS };

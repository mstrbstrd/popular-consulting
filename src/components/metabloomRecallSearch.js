// Local display only. A transcript is never authorization to send an old message.
const { MAX_METABLOOM_THREAD_MESSAGES } = require('./metabloomThreadProtocol');
const { describeFacts, normalizeSpokenTime } = require('./metabloomRecallFacts');
const MAX_RECALL_CHARS = 1600;
const MAX_QUOTES = 6;
const ignored = new Set(('a an and are did do does for how i in is it of on our should the to was we what '
  + 'when which will with about decide decided has have this that at by my please would could you me tell show remind find were').split(' '));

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
  'annual yearly annually', 'departure departures depart departs leave leaves sail sails',
  'boat boats', 'ferry ferries', 'last final',
  'budget allocation', 'document documents file files', 'signoff approval',
]) {
  const [concept, ...aliases] = group.split(' ');
  for (const alias of aliases) concepts.set(alias, concept);
}

function terms(text) {
  const words = text.replace(/\bcut[ -]off\b/g, 'cutoff')
    .replace(/\bper (month|year)\b/g, '$1ly').match(/[\p{L}\p{N}]+/gu) || [];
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

const revision = /\b(?:actually|oops|correction|corrected|instead|update[ds]?|revised|changed|moved|rescheduled|extended|postponed|cancell?ed|supersedes|now|no longer|make that|scratch that|pushed it back|i meant)\b/;
const qualifiers = new Set('latest current exact originally original last now updated changed'.split(' '));
const filler = new Set(('make change from until pm am instead actually moved correction corrected update '
  + 'rescheduled extended postponed revised new only no longer sorry its s not don t '
  + 'against support approve reject oppose agree disagree cancelled confirmed '
  + 'let oops sharp exactly around roughly approximately after all ve m mind meant been be booked '
  + 'usd cad gbp eur utc gmt pst pdt est edt mst mdt noon midnight').split(' '));
// A matched field is useful for scoring but cannot identify a person, project
// or document. Keep numbers in queries, including leading zeroes.
const fields = new Set(('vote deadline date day time hour amount price meeting schedule start launch proposal '
  + 'first closing review decision').split(' '));
const topicWord = word => !fields.has(word) && !filler.has(word) && !qualifiers.has(word);
const valueWord = /^(?:\d+(?:am|pm)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)$/;
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\b([ap])\.m\b\.?/g, '$1m');

// An invoice number in a query must identify the invoice itself, even when
// another bill happens to have that number in its price or date.
function reference(text) {
  const match = text.match(/(?:\b(invoice|bill|order|ticket|case|project)s?\s*(?:(?:number|no\.?)\s*)?#?|#)\s*((?:[a-z]+[-/]?)?\d[\w/-]*)\b/);
  if (!match) return;
  return { kind: match[1] === 'bill' ? 'invoice' : match[1], id: match[2] };
}

function sameReference(a, b) {
  return a.id === b.id && (!a.kind || !b.kind || a.kind === b.kind);
}

function describe(note) {
  const text = normalize(note.text);
  const words = terms(text);
  const facts = describeFacts(text);
  // Remove a recognized spoken time only for subject comparison. Keep the
  // original terms searchable and preserve any name following the time.
  const context = normalizeSpokenTime(text).replace(/\b(?:forget|ignore|disregard) (?:the |my )?(?:last|previous) (?:message|note)\b/g, '');
  const subjectWords = context === text ? words : terms(context);
  const subjects = [...subjectWords].filter(word => topicWord(word) && !valueWord.test(word));
  const tentative = /\?|\b(?:if|maybe|might|could|possibly|perhaps)\b/.test(text);
  const denied = /(?:\b(?:not|never)|n['’]t)\b.*\b(?:cancell?ed|changed|moved|rescheduled)\b/.test(text);
  return { note, words, subjects, reference: reference(text), facts, tentative,
    revision: !denied && revision.test(text), rescheduled: /\b(?:pushed|moved) it (?:back|forward) to\b/.test(text) };
}

function differences(first, second) {
  return Object.keys(first.facts).filter(key => second.facts[key] !== undefined && first.facts[key] !== second.facts[key]);
}

function follows(older, newer) {
  return newer.note.position === older.note.position + 1 || newer.note.after === older.note.position;
}

// Check nearby revisions before discarding low-scoring notes. Unknown words
// may describe a different subject. Offer those for inspection separately.
function relation(match, item) {
  const [older, newer] = match.note.position < item.note.position ? [match, item] : [item, match];
  const adjacent = follows(older, newer);
  const changed = differences(older, newer).length > 0;
  if (!newer.revision && !changed) return;
  if (older.words.has('departure') && newer.words.has('departure')
    && ((older.words.has('first') && newer.words.has('last'))
      || (older.words.has('last') && newer.words.has('first')))) return;
  if (older.reference && newer.reference) {
    if (!sameReference(older.reference, newer.reference)) return;
    return newer.tentative ? 'review' : 'linked';
  }
  if (item.reference) return;

  // A named revision may be distant, but a partial subject must not introduce
  // a competing name. Never let an unnamed correction bridge a missing turn.
  const shared = item.subjects.filter(word => match.words.has(word)).length;
  if (!newer.tentative && shared && shared === item.subjects.length
    && (shared >= 2 || (adjacent && newer.revision))) return 'linked';
  if (!adjacent) {
    if (shared && newer.revision && changed && shared === item.subjects.length) return 'review';
    return;
  }
  if (newer.reference) return;
  const newEvent = ['vote', 'meeting', 'launch', 'proposal'].some(word => newer.words.has(word) && !older.words.has(word));
  if (newEvent) return;
  if (changed && !newer.tentative && (!newer.subjects.length || newer.rescheduled)) return 'linked';
  // A cancellation can introduce a new field, and a message naming two
  // values may not parse at all. Neither should disappear behind the score.
  if (item === newer && (newer.revision || newer.tentative)
    && (newer.subjects.length < 2 || !changed || newer.tentative || shared === newer.subjects.length)) return 'review';
}

function createRecallSearch(notes) {
  const indexed = notes.map(describe);
  return (query, limit = 2) => {
    const stop = status => ({ status, quotes: [] });
    if (!indexed.length) return stop('none');
    if (typeof query !== 'string' || query.length > MAX_RECALL_CHARS
      || !Number.isInteger(limit) || limit < 1 || limit > MAX_QUOTES) return stop('weak');
    const text = normalize(query);
    const queryTerms = terms(text);
    const words = [...queryTerms].filter(word => !qualifiers.has(word));
    if (words.length < 2) return stop('weak');
    const topics = words.filter(topicWord);
    if (queryTerms.has('departure')) {
      for (const order of ['first', 'last']) if (queryTerms.has(order)) topics.push(order);
    }
    const target = reference(text);
    const kept = new Set();
    const unresolved = new Set();
    const weights = new Map();
    let total = 0;
    for (const item of indexed) {
      // A ferry can answer a boat departure query, but an unspecified boat
      // cannot answer a ferry query. Keep the stored subject unchanged.
      const matches = word => item.words.has(word) || (word === 'boat' && queryTerms.has('departure')
        && item.words.has('departure') && item.words.has('ferry'));
      const inScope = (!target || (item.reference && sameReference(target, item.reference)))
        && topics.every(matches);
      const hits = inScope ? words.filter(matches).length : 0;
      // Keyword mass is diagnostic only. Adding a hundred irrelevant notes
      // must not hide a pair of good sources or suppress a weak correction.
      const weight = Math.exp(8 * hits / words.length);
      weights.set(item, weight);
      total += weight;
      if (hits >= 2 && hits * 2 >= words.length) kept.add(item);
    }
    if (!kept.size) return stop('weak');
    if (kept.size > MAX_QUOTES) return stop('widen');

    // A generic field search can cover multiple events. Do not compare their
    // values as if they belonged to one event.
    const refs = [...kept].map(item => item.reference).filter(Boolean);
    if (refs.some(a => refs.some(b => !sameReference(a, b)))) return stop('widen');

    // Sets iterate newly discovered links too. Bound the chain before offering
    // more room, so the preview never silently returns the first N revisions.
    for (const match of kept) {
      for (const item of indexed) {
        if (kept.has(item) || (target && item.reference && !sameReference(target, item.reference))) continue;
        const link = relation(match, item);
        if (link === 'review') unresolved.add(item);
        if (link !== 'linked') continue;
        kept.add(item);
        if (kept.size > MAX_QUOTES) return stop('widen');
      }
    }
    const ordered = [...kept].sort((a, b) => a.note.position - b.note.position);
    const quotes = ordered.map(item => item.note);
    if (quotes.reduce((sum, note) => sum + note.text.length, 0) > MAX_RECALL_CHARS) return stop('too-long');
    // For a broad search like "office meeting", two differently qualified
    // subjects with no common qualifier could be different offices.
    const named = ordered.filter(item => item.subjects.length && Object.keys(item.facts).length);
    const qualifiersByNote = named.map(item => item.subjects.filter(word => !topics.includes(word)));
    if (named.length > 1 && qualifiersByNote.every(list => list.length === 1)
      && !qualifiersByNote[0].some(word => named.every(item => item.words.has(word)))) return stop('widen');
    if (kept.size > limit) return { ...stop('widen'), nextLimit: kept.size };
    const changes = new Set();
    const updates = [];
    for (const [i, item] of ordered.entries()) {
      if (i && item.revision && !item.tentative) updates.push(item.note.id);
      for (const earlier of ordered.slice(0, i)) {
        for (const key of differences(earlier, item)) changes.add(key);
      }
    }
    const mass = Math.min(1, ordered.reduce((sum, item) => sum + weights.get(item), 0) / total);
    return { status: 'preview', quotes, mass, kl: mass === 1 ? 0 : -Math.log(mass),
      unresolved: indexed.filter(item => unresolved.has(item) && !kept.has(item)).map(item => item.note),
      changes: [...changes], updates };
  };
}

function previewRecall(notes, query, limit) {
  return createRecallSearch(notes)(query, limit);
}

module.exports = { getRecallNotes, createRecallSearch, previewRecall, MAX_RECALL_CHARS };

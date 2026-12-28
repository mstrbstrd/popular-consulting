// V5. Similarity proposes sources for inspection. Only explicit evidence in
// the original messages can verify a link. Never infer which statement is true.
const change = /\b(?:cancel|shifted|pushed|delay(?:ed)?|skip|misread|wrong|mix[ -]?up|mistake|replace|change|swapping|moving|messed up|hold (?:on|up)|final word|turns out|got (?:it|that) wrong|meant|read (?:it|that) wrong|no more|rather than|on second thought|back (?:on|to)|swap|make (?:it|that)|scrap|disregard|actually)\b/i;
const uncertain = /\b(?:suppose|imagine|hypothetically|considering|tentative(?:ly)?|rumou?r|unsure|not sure|would|should we|may (?:still|now)|never mind|no change|unchanged|has not|have not|is not|was not|unconfirmed|pending|proposed|for example|as an example|draft only)\b/i;
const reschedule = /\b(?:pushed|moved|moving|rescheduled|postponed|shifted|delayed|switched)\b.{0,36}\b(?:to|until|from)\b/i;

function unsure(item) {
  return item.tentative || item.denied || uncertain.test(item.note.text);
}

function similarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

function disjoint(a, b) {
  return a.length && b.length && !a.some(w => b.includes(w));
}

// A named owner, route or reference can separate otherwise identical plans.
// Exclude title case at the beginning of a sentence unless the query also
// names it. Days, quantities and prices can themselves be corrected.
function identity(item, topics) {
  const acronyms = new Set(item.note.text.split(/[^\p{L}]+/u)
    .filter(raw => raw.length > 1 && raw === raw.toUpperCase()).map(raw => raw.toLowerCase()));
  const names = [...item.names].filter(w => (topics.includes(w) || item.tokens[0] !== w) && !acronyms.has(w));
  const labels = [...item.note.text.normalize('NFKC').toLowerCase()
    .matchAll(/\b(?:unit|route|version|suite|room|flight|apt|order|case|ticket|project|invoice|bill)\s*#?\s*([a-z]{0,5}[-/]?\d+[\w/-]*)\b/g)]
    .map(m => m[1]);
  return { names, labels };
}

// Qualifiers can name parallel events or different fields on one record.
// Only compare a dimension present in the search and the original. A message
// explicitly mentioning both alternatives can itself describe a switch.
const dimensions = [
  ['height', 'width', 'depth', 'length', 'weight', 'volume'],
  ['quantity', 'price', 'amount'],
  ['arrival', 'departure'],
  ['morning', 'afternoon', 'evening', 'night'],
  ['north', 'south', 'east', 'west', 'ne', 'nw', 'se', 'sw'],
  ['front', 'back'], ['member', 'nonmember'],
  ['rehearsal', 'launch'], ['start', 'end', 'duration'],
];
const facetAliases = new Map([
  ['eastern', 'east'], ['western', 'west'], ['northern', 'north'], ['southern', 'south'],
  ['members', 'member'], ['nonmembers', 'nonmember'], ['arriving', 'arrival'], ['arrive', 'arrival'],
  ['ends', 'end'], ['finishes', 'end'], ['count', 'quantity'], ['length', 'duration'],
]);
function facets(words) {
  const result = new Set(words);
  for (const word of words) if (facetAliases.has(word)) result.add(facetAliases.get(word));
  return result;
}

function differentSubject(source, item, query) {
  const original = facets(source.tokens);
  const next = facets(item.tokens);
  if (dimensions.some(options => options.some(key => query.has(key) && original.has(key) && !next.has(key)
    && options.some(other => next.has(other) && !original.has(other))))) return true;

  const owner = text => text.match(/\b(\p{Lu}\p{L}+)['’]s\b/u)?.[1].toLowerCase();
  const first = owner(source.note.text);
  if (first && query.has(first) && !item.words.has(first)) {
    const second = owner(item.note.text);
    if (second && second !== first) return true;
    // An organization may be a grammatical subject without a possessive.
    if (/^\p{Lu}\p{L}+\s+\p{Lu}\p{L}+/u.test(item.note.text)) return true;
  }
  return reversedRoles(source.note.text, item.note.text);
}

function reversedRoles(first, second) {
  // Opposite directions of the same relation, e.g. a transfer between
  // two people, can have perfect word overlap.
  const directed = /\b(\p{L}+)\s+(owes|paid|sent|called|invited|hired)\s+(\p{L}+)\b/iu;
  const a = first.toLowerCase().match(directed);
  const b = second.toLowerCase().match(directed);
  return !!(a && b && a[2] === b[2] && a[1] === b[3] && a[3] === b[1] && a[1] !== a[3]);
}

function conflicts(source, item, topics, index, profiles) {
  const a = profiles.get(source), b = profiles.get(item);
  if (disjoint(a.labels, b.labels) || disjoint(source.codes, item.codes)) return true;
  if (source.reference || item.reference) {
    if (!source.reference || !item.reference || source.reference.id !== item.reference.id) return true;
    if (source.reference.kind && item.reference.kind && source.reference.kind !== item.reference.kind) return true;
  }
  if (index.differentPlan(source, item, topics)) {
    const changesDay = source.facts.date && item.facts.date && source.facts.date !== item.facts.date
      && (reschedule.test(item.note.text) || item.words.has('instead'));
    if (!changesDay || /\b(?:outbound|return|inbound)\b/i.test(source.note.text)
      || (source.words.has('collection') && item.words.has('drop'))
      || (source.words.has('drop') && item.words.has('collection'))) return true;
  }
  const replacesName = a.names.some(w => topics.includes(w) && !item.words.has(w))
    && b.names.some(w => !source.words.has(w));
  if (replacesName && index.competing(source, item, topics)
    && !/\b(?:misread|misspelled|spelled|name is)\b/i.test(item.note.text)
    && !(item.words.has('moved') && a.names.some(name => b.names.includes(name)))
    && !(reschedule.test(item.note.text) && item.facts.date && source.facts.date)) return true;
  for (const word of topics) {
    if (item.words.has(word) || !source.words.has(word)) continue;
    if (/^\d+$/.test(word)) return true;
    // Compare adjacent modifiers before a common noun, e.g. two variants
    // of a product. An adjective elsewhere in a sentence isn't a conflict.
    const noun = source.tokens[source.tokens.indexOf(word) + 1];
    if (!source.details.has(noun) || !item.details.has(noun)) continue;
    const modifier = item.tokens[item.tokens.indexOf(noun) - 1];
    if (item.details.has(modifier) && !source.words.has(modifier)
      && !(item.words.has('instead') && a.names.some(name => b.names.includes(name)))) return true;
  }
  return false;
}

// Accept a single, positive assertion about one named field. A reference
// elsewhere in the sentence, an incidental price or a second clause cannot
// establish a correction. The verified label concerns the link, not truth.
const assertion = /^(?:(?:correction|update|actually)[.,:]?\s+)?(?:the )?(?:invoice|bill|order|case|ticket|project)\s*(?:(?:number|no\.?)\s*)?#?\s*(?:[a-z]+[-/]?)?\d[\w/-]*\s+(?:(total|amount|price|deadline|due date|time|status)\s+)?(?:(?:is|was|has been|starts?|moved|changed|revised|rescheduled)\s+)?(?:(due)\s+)?(?:(?:now|back to|to|at|on)\s+){0,2}(.+?)\.?$/i;
const values = {
  amount: /^(?:(?:cad|usd|eur|gbp)\s*[$£€]?|[$£€])\s*\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:cad|usd|eur|gbp))?$/i,
  date: /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{4}-\d\d-\d\d|[a-z]{3,9} \d{1,2}(?:,? \d{4})?)$/i,
  time: /^(?:(?:\d{1,2}:\d\d|\d{1,2})\s*(?:am|pm)?|noon|midnight)$/i,
  status: /^(?:confirmed|cancell?ed)$/i,
};

function history(ordered, links) {
  const seen = new Map();
  for (const item of ordered) {
    const ref = item.reference;
    if (!ref?.kind || unsure(item)) continue;
    const match = assertion.exec(item.note.text.trim().toLowerCase());
    if (!match) continue;
    const [, label, due, value] = match;
    const field = Object.keys(values).find(k => item.facts[k] !== undefined && values[k].test(value));
    if (!field || (due && field !== 'date' && field !== 'time')) continue;
    if (label && !({ amount: ['total', 'amount', 'price'], date: ['deadline', 'due date'],
      time: ['time', 'deadline'], status: ['status'] })[field].includes(label)) continue;
    const unit = field === 'amount' ? item.facts.amount.split(':')[0] : '';
    const key = [ref.kind, ref.id, label === 'price' ? label : field, unit].join(':');
    const prior = seen.get(key) || [];
    const previous = prior[prior.length - 1];
    const link = links.find(l => l.to === item.note.id);
    if (previous && link?.reason === 'reference' && item.revision && previous.facts[field] !== item.facts[field]) {
      const restored = prior.slice().reverse().find(n => n.facts[field] === item.facts[field]);
      link.verified = true;
      link.from = previous.note.id;
      link.field = field;
      if (restored) link.restored = restored.note.id;
    }
    prior.push(item);
    seen.set(key, prior);
  }
}

function validSemantic(value, count) {
  const valid = vector => (vector instanceof Float32Array || Array.isArray(vector))
    && vector.length === 384 && Math.abs(Math.hypot(...vector) - 1) < 0.001;
  return Array.isArray(value?.vectors) && value.vectors.length === count
    && valid(value.queryVector) && Array.from(value.vectors).every(valid);
}

function related(indexed, semantic, target, topics, query) {
  if (!semantic || target || topics.some(w => /\d/.test(w))) return [];
  return indexed.map((item, i) => ({ item, score: similarity(semantic.queryVector, semantic.vectors[i]) }))
    .filter(({ item, score }) => score >= 0.55 && !reversedRoles(query, item.note.text))
    .sort((a, b) => b.score - a.score).slice(0, 3).map(({ item }) => item.note);
}

function reviewEvidence({ indexed, ordered, unresolved, topics, index, semantic, links, differences, query }) {
  history(ordered, links);
  // For non-identified subjects a return to an earlier value is only a
  // comparison. Follow existing links, never a coincidental value in the chat.
  const byId = new Map(ordered.map(item => [item.note.id, item]));
  for (const link of links) {
    if (link.verified) continue;
    const item = byId.get(link.to), previous = byId.get(link.from);
    const fields = differences(previous, item);
    let earlier = links.find(l => l.to === link.from);
    while (earlier && fields.length) {
      const old = byId.get(earlier.from);
      const field = fields.find(k => old.facts[k] === item.facts[k]);
      if (field && !unsure(old)) {
        link.field = field;
        link.restored = old.note.id;
        break;
      }
      earlier = links.find(l => l.to === old.note.id);
    }
  }
  const vectors = new Map(indexed.map((item, i) => [item, semantic.vectors[i]]));
  const profiles = new Map(indexed.map(item => [item, identity(item, topics)]));
  const anchors = ordered.filter(n => !n.denied);
  const candidates = [];
  const suggestions = [];
  for (const item of indexed) {
    if (ordered.includes(item) || unresolved.has(item) || item.denied) continue;
    const earlier = anchors.filter(n => n.note.position < item.note.position);
    if (!earlier.length) continue;
    const vector = vectors.get(item);
    const scores = earlier.map(source => ({ source, score: similarity(vector, vectors.get(source)) }));
    const best = scores.sort((a, b) => b.score - a.score)[0];
    const score = Math.max(best.score, similarity(vector, semantic.queryVector));
    if (score < 0.32 || best.score < 0.2) continue;
    const source = best.source;
    if (differentSubject(source, item, query) || conflicts(source, item, topics, index, profiles)) continue;
    const shared = [...source.details].filter(w => item.details.has(w));
    const revised = item.revision || change.test(item.note.text);
    if (unsure(item) && !change.test(item.note.text) && !differences(source, item).length) continue;
    if (!revised && !(shared.length >= 2 && differences(source, item).length)) continue;
    if (!shared.length && (score < 0.49 || !revised)) continue;
    // A single shared owner (or supplier) is weak evidence when the query
    // identifies a specific activity that has disappeared from the update.
    if (shared.length === 1 && !topics.includes(shared[0]) && !profiles.get(source).names.includes(shared[0])
      && score < 0.46 && !/\b(?:correction|instead)\b/i.test(item.note.text)) continue;
    if (shared.length === 1 && source.names.has(shared[0]) && topics.length > 1
      && (index.competing(source, item, topics) || score < 0.55) && !reschedule.test(item.note.text)) continue;
    candidates.push({ source, item, score, shared });
  }

  for (const { source, item, score, shared } of candidates.sort((a, b) => b.score - a.score)) {
    // A candidate may fit a second, explicitly different plan even better.
    // An unconfirmed suggestion can never serve as a retrieval anchor.
    const rival = indexed.some(other => other.note.position < item.note.position && !ordered.includes(other)
      && !unresolved.has(other) && !other.denied && !other.tentative
      && !(other.revision || change.test(other.note.text))
      && (index.competing(source, other, topics) || conflicts(source, other, topics, index, profiles)
        || (!other.returning && similarity(vectors.get(source), vectors.get(other)) > 0.5))
      && (shared.length < 2 || [...other.details].some(w => item.details.has(w) && !source.details.has(w)))
      && similarity(vectors.get(other), vectors.get(item)) > score);
    if (rival) continue;
    suggestions.push({ from: source.note.id, to: item.note.id, reason: unsure(item) ? 'uncertain'
      : shared.length ? 'details' : 'meaning' });
    unresolved.add(item);
    if (suggestions.length === 3) break;
  }
  return suggestions;
}

module.exports = { related, reviewEvidence, unsure, validSemantic, facets, differentSubject, reversedRoles };

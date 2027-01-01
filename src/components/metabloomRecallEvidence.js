const { readRecord } = require('./metabloomRecallReflection');
// Similarity proposes sources for inspection. Only explicit evidence in
// the original messages can verify a link. Never infer which statement is true.
const change = /\b(?:cancel|shifted|pushed|delay(?:ed)?|skip|misread|wrong|mix[ -]?up|mistake|replace|change|swapping|moving|messed up|hold (?:on|up)|final word|turns out|got (?:it|that) wrong|meant|read (?:it|that) wrong|no more|rather than|on second thought|back (?:on|to)|swap|make (?:it|that)|scrap|disregard|actually)\b/i;
const uncertain = /\b(?:suppose|imagine|hypothetically|considering|tentative(?:ly)?|rumou?r|unsure|not sure|would|should we|may (?:still|now)|never mind|no change|unchanged|has not|have not|is not|was not|unconfirmed|pending|proposed|for example|as an example|draft only)\b/i;
const reschedule = /\b(?:push(?:ed)?|moved|moves|moving|move the|rescheduled|postponed|shifted|shift the|delayed|switched)\b.{0,36}\b(?:to|until|from)\b/i;
// A reversal, handover or replacement may not use an explicit correction
// marker. Only use these weaker cues with independent subject evidence.
const handover = /\b(?:(?:hand(?:ed|ing)?|pass(?:ed)?) .{0,42}\b(?:over|to)|(?:take|taking|took) over|resigned|transfer(?:red)?|reassign(?:ed)?)\b/i;
const transition = /\b(?:revert(?:ed)?|reversed|restored|withdr(?:aw|ew)|call(?:ed|ing)? off|replac(?:ing|es)|ran out|sold out|in (?:its|their|his|her) place|reopen(?:ed|ing)?|typo|out of date|backwards|final (?:choice|decision)|mark (?:it|the)|renamed?|lock in|add .{0,30}back|as originally planned)\b/i;
const adjustment = /\b(?:raise[ds]?|lowered|bump(?:ed)?|narrowed|increase[ds]?|decrease[ds]?|cut (?:it|the)|(?:down|up) to|bring .{0,32}forward|approved|rejected|against|switching|clarified|confirmed|again|this time|in the end)\b/i;
const numbers = new Set(('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen '
  + 'fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand').split(' '));
const quantity = word => numbers.has(word) || /^\d+(?:st|nd|rd|th)?$/.test(word);
const proposal = /\b(?:wish|hoping|drafting|waiting (?:on|for|to)|talks are ongoing|would like|obsolete|hypothetical|proposal only|not yet approved)\b/i;

function unsure(item) {
  return item.tentative || item.denied || uncertain.test(item.note.text) || proposal.test(item.note.text);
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
  ['height', 'width', 'depth', 'length', 'weight', 'volume', 'diameter', 'radius', 'circumference'],
  ['rent', 'insurance', 'utilities', 'maintenance', 'mortgage'],
  ['total', 'subtotal', 'deposit', 'balance', 'tax', 'interest'],
  ['quantity', 'price', 'amount'],
  ['arrival', 'departure'],
  ['morning', 'afternoon', 'evening', 'night'],
  ['north', 'south', 'east', 'west', 'ne', 'nw', 'se', 'sw'],
  ['front', 'back'], ['member', 'nonmember'],
  ['rehearsal', 'launch'], ['start', 'end', 'duration'],
  ['first', 'second', 'third', 'fourth'], ['breakfast', 'lunch', 'dinner'],
  ['foreground', 'background'], ['junior', 'senior'], ['opening', 'closing', 'inspection'],
  ['adult', 'child'],
  ['daily', 'weekly', 'monthly', 'annual', 'season'],
  ['northbound', 'southbound', 'eastbound', 'westbound'],
];
const facetAliases = new Map([
  ['eastern', 'east'], ['western', 'west'], ['northern', 'north'], ['southern', 'south'],
  ['members', 'member'], ['nonmembers', 'nonmember'], ['arriving', 'arrival'], ['arrive', 'arrival'],
  ['ends', 'end'], ['finishes', 'end'], ['count', 'quantity'], ['length', 'duration'],
  ['high', 'height'], ['tall', 'height'], ['wide', 'width'], ['deep', 'depth'],
  ['rental', 'rent'], ['taxes', 'tax'], ['downpayment', 'deposit'],
  ['matinee', 'afternoon'], ['text', 'foreground'], ['day', 'daily'],
  ['adults', 'adult'], ['children', 'child'], ['kids', 'child'], ['kid', 'child'],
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
  // "My reservation" and "my daughter's reservation" share every keyword.
  const relative = /^my (?:son|daughter|partner|child|mother|father|wife|husband|brother|sister|friend|colleague)\b/;
  if (/^my\b/i.test(first) && /^my\b/i.test(second)
    && first.toLowerCase().match(relative)?.[0] !== second.toLowerCase().match(relative)?.[0]) return true;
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
    // A quantity named in the search can be an identity, such as a shoe
    // size. A different quantity alone cannot justify merging the plans.
    if (/^\d+$/.test(word) || (numbers.has(word) && item.tokens.some(quantity)
      && !item.revision && !change.test(item.note.text))) return true;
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

// Later messages sometimes use just the case code. Never treat a price, a
// partial ID or a code reused for another kind of record as the same subject.
function bareReference(source, item, indexed, profiles) {
  const ref = source.reference;
  if (!ref?.kind || item.reference || profiles.get(item).labels.length || !/^[a-z]+[-/]?\d[\w-]*$/.test(ref.id)) return false;
  if (!/\b(?:transfer(?:red)?|(?:re)?open(?:ed|ing)?|close[ds]?|(?:re)?assign(?:ed)?|resolve[ds]?|escalated|cancelled|canceled)\b/i.test(item.note.text)) return false;
  const codes = item.note.text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_/-]+/gu) || [];
  return codes.includes(ref.id) && !codes.some(code => /\d/.test(code) && code !== ref.id)
    && !indexed.some(other => other.reference?.id === ref.id && other.reference.kind && other.reference.kind !== ref.kind);
}

// Share the same record, field and currency boundaries with reflection.
function history(ordered, links) {
  const seen = new Map();
  for (const item of ordered) {
    const claim = readRecord(item.note.text);
    if (!claim || unsure(item)) continue;
    const { key, field, value } = claim;
    const prior = seen.get(key) || [];
    const previous = prior[prior.length - 1];
    const link = links.find(l => l.to === item.note.id);
    if (previous && link?.reason === 'reference' && claim.revised && previous.value !== value) {
      const restored = prior.slice().reverse().find(n => n.value === value);
      link.verified = true;
      link.from = previous.note.id;
      link.field = field;
      if (restored) link.restored = restored.note.id;
    }
    prior.push({ value, note: item.note });
    seen.set(key, prior);
  }
}

function validSemantic(value, count) {
  const valid = vector => (vector instanceof Float32Array || Array.isArray(vector))
    && vector.length === 384 && vector.every(Number.isFinite) && Math.abs(Math.hypot(...vector) - 1) < 0.001;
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
    if (link.verified || link.reason === 'reference') continue;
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
    if (differentSubject(source, item, query)) continue;
    if (!unsure(item) && score >= 0.49 && bareReference(source, item, indexed, profiles)) {
      candidates.push({ source, item, score, shared: [source.reference.id] });
      continue;
    }
    if (conflicts(source, item, topics, index, profiles)) continue;
    const shared = [...source.details].filter(w => item.details.has(w));
    const changed = differences(source, item).length > 0;
    const revised = item.revision || change.test(item.note.text) || reschedule.test(item.note.text);
    // A changed quantity alone is particularly easy to match against a
    // parallel plan. Require both a shared query detail and source similarity.
    const quantified = source.tokens.some(quantity) && item.tokens.some(w => quantity(w) && !source.words.has(w));
    const grounded = !unsure(item) && shared.some(w => topics.includes(w)) && best.score >= 0.4
      && !/\b(?:also|as well|another|separate)\b/i.test(item.note.text)
      && !index.competing(source, item, topics)
      && profiles.get(source).names.every(w => !topics.includes(w) || item.words.has(w))
      && (transition.test(item.note.text) || handover.test(item.note.text)
        || (best.score >= 0.52 && (changed || quantified || adjustment.test(item.note.text))));
    if (unsure(item) && !change.test(item.note.text) && !changed) continue;
    if (!revised && !grounded && !(shared.length >= 2 && changed)) continue;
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

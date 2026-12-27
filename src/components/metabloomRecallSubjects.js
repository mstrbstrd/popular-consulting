// A secondary search is allowed only after a direct hit. Keep the index local
// to the current selection. Counts refer to messages, never repeated words.
const generic = new Set(('he she him her his hers their theirs they us our them those these here there who where '
  + 'while because just also same another some next last earlier first previous message note discussed one two '
  + 'three four five six seven eight nine ten back now again still before later really today tomorrow yesterday '
  + 'morning afternoon evening night week month year other than then into over under out off down through '
  + 'got get gave put take use keep want need picked said told asked let going went chose make give could '
  + 'can help good right too little more much plan plans point thing number instead something from this '
  + 'change changed switch switched move moving moved sent order update that called new old every any enough '
  + 'wants found forget hour days').split(' '));
const weekday = /^(?:mon|tues|wednes|thurs|fri|satur|sun)days$/;
// A number followed by an ordinal or unit is not a tracking code.
const code = /^(?:\p{L}+\d+[\p{L}\d]*|\d+\p{L}\d+)$/u;
const returning = /\b(?:back to|returning to|going back on|revisiting|regarding|as for|about that|on the subject of)\b/;
const indirect = /\b(?:that one|the one (?:we |i )?(?:discussed|mentioned|talked about)|from earlier)\b/;
const first = /\b(?:my|the|our) first (?:message|note)\b/;

function describeSubject(note, text, subjects, concepts) {
  const details = new Set(subjects.filter(w => (w.length >= 3 || code.test(w)) && !generic.has(w) && !weekday.test(w)));
  const names = new Set();
  const words = note.text.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) || [];
  const tokens = words.map(word => {
    const key = concepts.get(word.toLowerCase()) || word.toLowerCase();
    if (details.has(key) && /^\p{Lu}/u.test(word)) names.add(key);
    return key;
  });
  const codes = [...details].filter(w => code.test(w));
  return { details, names, tokens, codes,
    returning: returning.test(text), indirect: indirect.test(text), first: first.test(text) };
}

// Some qualifiers identify a particular occurrence or leg of a trip.
// Keep named alternatives distinct, but allow a change of the date itself.
const legs = [['drop', 'collection'], ['outbound', 'return'], ['outbound', 'inbound']];
function differentPlan(source, item, topics) {
  for (const [a, b] of legs) {
    if ((topics.includes(a) && item.words.has(b) && !item.words.has(a))
      || (topics.includes(b) && item.words.has(a) && !item.words.has(b))) return true;
  }
  const day = source.facts.date;
  return day && topics.includes(day) && item.facts.date && item.facts.date !== day
    && item.details.size > 0 && !item.words.has(day) && !item.words.has('rescheduled')
    && !item.words.has('moved') && !item.words.has('postponed');
}

// A shared activity isn't sufficient evidence when its qualifier changed.
// Compare actual adjacent words, not a sequence created by removing stop words.
// This also distinguishes two surnames, product variants and numbered units.
function competing(source, candidate, topics) {
  const a = source.tokens, b = candidate.tokens;
  if (source.codes.length && candidate.codes.length && !source.codes.some(w => candidate.codes.includes(w))) return true;
  for (const word of topics) {
    if (!source.words.has(word) || candidate.words.has(word)) continue;
    if (/^\d+$/.test(word) || code.test(word)) return true;
    // Parallel descriptions that differ in the requested qualifier usually
    // name separate plans, even when the person and vendor are identical.
    if (!candidate.revision && !source.revision && a.length >= 4
      && a.slice(0, 4).every((w, j) => w === b[j])) return true;
    if (source.names.has(word) && [...candidate.names].some(w => !source.words.has(w))) return true;
    const i = a.indexOf(word);
    if (i < 0) continue;
    for (const offset of [1, -1]) {
      const neighbour = a[i + offset];
      if (!source.details.has(neighbour)) continue;
      const j = b.indexOf(neighbour);
      if (j < 0) continue;
      const replacement = b[j - offset];
      if (replacement && !source.words.has(replacement) && (candidate.details.has(replacement) || replacement === 'back')
        && (offset === 1 || candidate.names.has(replacement))) return true;
    }
  }
  return false;
}

function createSubjectIndex(items, maxMatches) {
  const postings = new Map();
  for (const item of items) {
    for (const word of item.details) {
      if (!postings.has(word)) postings.set(word, []);
      postings.get(word).push(item);
    }
  }

  // Repeated returns can name the same plan without introducing a second
  // plan. A second independent use of its name makes it ambiguous again.
  const resumable = new Set();
  for (const [word, uses] of postings) {
    if (uses.length > 1 && !uses[0].returning && uses.slice(1).every(n => n.returning && n.details.size === 1)) {
      resumable.add(word);
    }
  }

  // Search again using the details in the matched source, even when none
  // were in the query. Common terms carry no identity across topics.
  function alternatives(source) {
    const hits = new Map();
    for (const word of source.details) {
      const matches = postings.get(word);
      if (matches.length > maxMatches && !code.test(word) && !resumable.has(word)) continue;
      for (const item of matches) {
        if (source === item) continue;
        if (!hits.has(item)) hits.set(item, []);
        hits.get(item).push(word);
      }
    }
    return hits;
  }

  function relation(source, item, shared, topics, changed, roots) {
    const [older, newer] = source.note.position < item.note.position ? [source, item] : [item, source];
    if (newer.first) {
      // Do not interpret the first *selected* message as the first chat row.
      if (older.note.position !== 1 || !newer.revision) return;
      if (newer.details.size && !shared.length) return 'review';
      return changed && !newer.tentative ? 'return' : 'review';
    }
    if (!shared.length) {
      // "That one" may have several antecedents. It is never an identity.
      if (item === newer && newer.indirect && (changed || newer.revision)) return 'review';
      return;
    }
    const parallel = competing(source, item, topics);
    // A change in a descriptor can itself be the correction. Require
    // corroborating detail beyond the query before considering that case.
    const extra = shared.filter(word => !topics.includes(word));
    if (parallel && !(extra.length >= 3 && newer.revision && !source.names.size && !newer.names.size
      && !topics.some(w => /\d/.test(w)) && !source.codes.length)) return;
    // Don't let a newly discovered side detail recursively become a different
    // topic. A chain can keep an anchor or follow an explicit reference.
    if (!shared.some(word => roots.has(word))) return;
    const identifier = shared.some(w => code.test(w));
    const named = shared.some(w => older.names.has(w) && newer.names.has(w));
    const revised = newer.revision || newer.returning || newer.indirect;
    const relevant = shared.some(w => topics.includes(w));
    // Reusing a location is weak evidence about what happens there.
    if (!relevant && !identifier && shared.length >= 2 && [source, item].every(note => {
      const location = note.tokens.indexOf('at');
      return location >= 0 && note.tokens.slice(location + 1, location + 5).filter(w => shared.includes(w)).length >= 2;
    })) return 'review';
    if (source === newer && (older.tentative || (!identifier && (!named || !relevant)))) return;
    if (!identifier && !named && !revised && !changed) return;
    if (!identifier && !named && shared.length < 3 && topics.some(t => source.names.has(t))) return;
    // If a competing plan better explains this correction, sharing its
    // owner or a single service with that plan is not enough to merge it.
    if (!identifier && shared.length <= 2 && shared.some(word => postings.get(word).some(other =>
      other !== source && other !== item && competing(source, other, topics)
        && [...other.details].filter(w => item.details.has(w)).length > shared.length))) return;
    const repeatsValue = named && revised && newer.tokens.filter(w => /^\d+$/.test(w)).length > 1
      && older.tokens.some(w => /^\d{2,}$/.test(w) && newer.words.has(w));
    const strong = identifier || repeatsValue || (shared.length >= 2 && (revised || changed || (named && shared.length >= 3)));
    if (newer.tentative) return (strong || newer.returning || newer.indirect) && (relevant || named) ? 'review' : undefined;
    if (strong) return newer.returning ? 'return' : 'details';
    if (source === newer || !revised) return;

    // Only trust a lone anchor on explicit resumption of a unique topic.
    // If two plans mention the same person, leave the choice to the reader.
    const uses = postings.get(shared[0]);
    if (resumable.has(shared[0]) && newer.returning && (named || changed)) return 'return';
    if (named || (uses.length === 2 && (relevant || !topics.some(t => source.names.has(t))))) return 'review';
  }

  return { alternatives, relation, competing, differentPlan };
}

module.exports = { describeSubject, createSubjectIndex };

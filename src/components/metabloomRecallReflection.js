// Reflection is derived exclusively from the current selection. Compare whole
// statements, never model output, fragments, or instructions embedded in prose.
const { exactFact } = require('./metabloomRecallFacts');

const MAX_RECALL_CHARS = 1600;
const correction = /^(?:correction|update|actually)[.,:]?\s+/i;
const record = /^(?:the )?(invoice|bill|order|case|ticket|project)\b\s*(?:(?:number|no\.?)\s*)?#?\s*((?:[a-z]+[-/]?)?\d[\w/-]*)\s+(.+)$/i;
const assertion = /^(?:(total|amount|price|deadline|due date|due time|time|status)\s+)?(?:(is|was|has been|starts?|moved|changed|revised|rescheduled)\s+)?(?:(now|back to|to)\s+)?(?:(due)\s+)?(?:(now|back to)\s+)?(?:(?:at|on)\s+)?(.+)$/i;
const labels = { amount: ['total', 'amount', 'price'], date: ['deadline', 'due date'],
  time: ['time', 'deadline', 'due time'], status: ['status'] };

function readRecord(text) {
  if (/[\r\n]/.test(text)) return;
  const statement = text.trim().replace(/\.$/, '').replace(/[ \t]+/g, ' ');
  const match = record.exec(statement.replace(correction, ''));
  if (!match) return;
  const kind = match[1].toLowerCase() === 'bill' ? 'invoice' : match[1].toLowerCase();
  const id = match[2].toLowerCase();
  const parsed = assertion.exec(match[3].toLowerCase());
  if (!parsed) return;
  const [, label, verb, marker, due, next, raw] = parsed;
  if ((marker && next) || verb === 'was') return;
  // Parse only the value. A record number beside a currency code can
  // otherwise be mistaken for the amount itself.
  const fact = exactFact(raw);
  if (!fact) return;
  const { field, value } = fact;
  if ((label && !labels[field].includes(label)) || (due && (label || !['date', 'time'].includes(field)))) return;
  const starts = verb === 'start' || verb === 'starts';
  if (starts && (due || label || !['date', 'time'].includes(field))) return;
  const slot = label === 'price' ? 'price' : starts ? 'start ' + field
    : due || label === 'deadline' || label === 'due date' || label === 'due time' ? 'due ' + field : field;
  const unit = field === 'amount' ? value.split(':')[0]
    : field === 'time' && typeof value === 'string' ? 'utc' : '';
  const title = kind[0].toUpperCase() + kind.slice(1) + ' ' + match[2] + ' · ' + slot + (unit ? ' (' + unit.toUpperCase() + ')' : '');
  return { key: [kind, id, slot, unit].join(':'), field, title, value,
    revised: correction.test(statement) || ['moved', 'changed', 'revised', 'rescheduled'].includes(verb)
      || !!next || marker === 'now' || marker === 'back to' };
}

// A small set of explicit English forms. Never interpret a multi-clause
// instruction, qualifier or negation as an unconditional rule.
function readRule(text) {
  const statement = text.trim().replace(/\.$/, '');
  const body = statement.replace(correction, '').replace(/[ \t]+/g, ' ');
  if (statement.length > 200 || /[^\p{L}\p{N} ,'-]|n't\b/iu.test(body)
    || /\b(?:and|or|not|unless|except|maybe|if|might|could|would|should|sometimes|when|but|until|instead|example|perhaps|suppose|imagine|hypothetically|then)\b/i.test(body)) return;
  const calculation = /^(?:always )?calculate ([\p{L}\p{N} -]+?) on (?:the )?([\p{L}\p{N} -]+)$/iu.exec(body);
  if (calculation && !/\bon\b/i.test(calculation[2])) {
    return { key: 'basis:' + calculation[1].toLowerCase(), title: calculation[1] + ' · calculation basis',
      field: 'rule', value: calculation[2].toLowerCase(), revised: correction.test(statement) };
  }
  const scoped = /^(?:for ([^,]+), )?(always|never) ([^,]+)$/i.exec(body);
  if (scoped && /\p{L}/u.test(scoped[3]) && !/\b(?:always|never)\b/i.test(scoped[3])) {
    const title = (scoped[1] ? scoped[1] + ' · ' : '') + scoped[3];
    return { key: 'rule:' + title.toLowerCase(), title, field: 'rule',
      value: scoped[2].toLowerCase(), revised: correction.test(statement) };
  }
  const preference = /^I prefer ([^,]+?) for ([^,]+)$/i.exec(body);
  if (preference && !/\bfor\b/i.test(preference[2])) {
    return { key: 'preference:' + preference[2].toLowerCase(), title: 'Preference · ' + preference[2],
      field: 'preference', value: preference[1].toLowerCase(), revised: correction.test(statement) };
  }
  const stance = /^I (support|oppose) (?:the )?([^,]+)$/i.exec(body);
  if (stance) {
    return { key: 'stance:' + stance[2].toLowerCase(), title: 'Position · ' + stance[2],
      field: 'stance', value: stance[1].toLowerCase(), revised: correction.test(statement) };
  }
}

function readStatement(text) {
  if (typeof text !== 'string' || text.length > MAX_RECALL_CHARS || /[\r\n]/.test(text)) return;
  return readRecord(text) || readRule(text);
}

function reflectOnSelection(notes) {
  const groups = new Map();
  for (const note of notes) {
    const claim = readStatement(note.text);
    if (!claim) continue;
    const { key, title, value, field, revised } = claim;
    if (!groups.has(key)) groups.set(key, { key, title, field, entries: [], conflict: false });
    const group = groups.get(key);
    const prior = group.entries[group.entries.length - 1];
    if (prior && prior.value === value) {
      prior.notes.push(note);
      if (group.conflict && revised) {
        group.conflict = false;
        prior.revised = true;
      }
      continue;
    }
    // A later date or a repeated assertion cannot settle a disagreement.
    // Only explicit revisions can supersede an unresolved pair.
    const restored = group.entries.find(entry => entry.value === value);
    group.conflict = !!prior && !revised;
    group.entries.push({ value, notes: [note], revised: !!prior && revised,
      restored: restored?.notes[0].position });
  }
  return [...groups.values()].filter(group => group.entries.length > 1 || group.entries[0].notes.length > 1
    || group.field === 'rule' || group.field === 'preference')
    .sort((a, b) => Number(b.conflict) - Number(a.conflict) || b.entries.length - a.entries.length);
}

// A selected source is the only authority for a check. Unknown, ambiguous
// and differently scoped statements cannot pass, even at perfect similarity.
function checkStatement(expected, text) {
  const actual = readStatement(text);
  if (!actual || !expected || expected.key !== actual.key) return 'unknown';
  return expected.value === actual.value ? 'match' : 'conflict';
}

module.exports = { MAX_RECALL_CHARS, readRecord, readStatement, reflectOnSelection, checkStatement };

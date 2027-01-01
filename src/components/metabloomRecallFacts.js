// Compare values mentioned in the original quotes. A range is not a revision.
// Only an explicit change from one value to another selects the second value.
function singleValue(text, pattern, parse) {
  const matches = [...text.matchAll(pattern)];
  if (matches.length === 1) return parse(matches[0]);
  if (matches.length !== 2) return;
  const [before, after] = matches;
  const prefix = text.slice(0, before.index);
  const between = text.slice(before.index + before[0].length, after.index);
  if (/\b(?:not|never)\b|n['’]t\b/.test(prefix) || text.includes('?')) return;
  if (/\b(?:moved|changed|rescheduled|postponed|shifted|revised|increased|decreased)\s+from\s*$/.test(prefix)
    && /^\s+to\s+$/.test(between) && parse(before) !== undefined) return parse(after);
}

const numbers = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
const spokenClock = /\b(half past|quarter past|quarter to) ([a-z]+) in the (morning|afternoon|evening)\b/g;
function normalizeSpokenTime(text) {
  return text.replace(spokenClock, (phrase, offset, word, part) => {
    const hour = numbers.indexOf(word) + 1;
    if (!hour) return phrase;
    const hours = hour % 12 + (part === 'morning' ? 0 : 12);
    if (offset === 'quarter to') return (hours + 23) % 24 + ':45';
    return hours + (offset === 'half past' ? ':30' : ':15');
  });
}
const clock = /\b(?:(\d{1,2})(?::(\d\d))?\s*(am|pm)|(\d{1,2}):(\d\d)|(noon|midnight))\b(?:\s+(utc|gmt|pst|pdt|mst|mdt|est|edt)\b)?/g;
const offsets = { utc: 0, gmt: 0, pst: -8, pdt: -7, mst: -7, mdt: -6, est: -5, edt: -4 };

function clockValue(match) {
  const [, hour, minute, period, hour24, minute24, named, zone] = match;
  if (/^\s*[+-]\d/.test(match.input.slice(match.index + match[0].length))) return;
  const minutes = Number(minute || minute24 || 0);
  let hours = named ? (named === 'noon' ? 12 : 0) : Number(hour || hour24);
  if (minutes > 59 || hours > 23) return;
  if (period) {
    if (hours < 1 || hours > 12) return;
    hours = hours % 12 + (period === 'pm' ? 12 : 0);
  }
  // Compare fixed offsets only. Leave local wall times distinct from UTC.
  if (zone) return 'utc:' + ((hours - offsets[zone]) % 24 * 60 + minutes);
  return hours * 60 + minutes;
}

const weekdays = 'monday tuesday wednesday thursday friday saturday sunday'.split(' ');
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const calendar = /\b(?:(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)|(\d{4})-(\d\d)-(\d\d)|(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?)\b/g;

function calendarValue([, dayName, year, month, day, written, ordinal, fullYear]) {
  if (dayName) return weekdays.find(name => name.startsWith(dayName));
  const m = written ? months.indexOf(written.slice(0, 3)) + 1 : Number(month);
  const d = Number(day || ordinal);
  const y = year || fullYear;
  // A missing year permits February 29 but never assumes the current year.
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(Number(y || 2000), m, 0)).getUTCDate()) return;
  return [y, m, d].join('-');
}

const money = /(?:\b(cad|usd|gbp|eur)(?:\s*([$€£]))?|([$€£]))\s*(-?\d+(?:,\d{3})*(?:\.\d+)?)(?:\s*(cad|usd|gbp|eur)\b)?(?![.,]\d|\w)|\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(cad|usd|gbp|eur)\b/g;
const symbols = { '£': 'gbp', '€': 'eur', '$': '$' };

function moneyValue(match) {
  const [, prefix, sign, symbol, digits, suffix, standalone, code] = match;
  if (standalone && /[.,]/.test(match.input[match.index - 1])) return;
  if (prefix && suffix && prefix !== suffix) return;
  const unit = prefix || suffix || code || symbols[symbol];
  const marker = sign || symbol;
  if (marker && (marker === '$' ? !['$', 'cad', 'usd'].includes(unit) : symbols[marker] !== unit)) return;
  // Preserve exact decimal digits, even beyond the safe integer range.
  const [whole, fraction = ''] = (digits || standalone).replace(/,/g, '').split('.');
  const negative = match.input[match.index - 1] === '-' || whole.startsWith('-');
  return unit + ':' + (negative ? '-' : '') + whole.replace(/^-?0*(?=\d)/, '') + '.' + fraction.replace(/0+$/, '');
}

function describeFacts(text) {
  const facts = {};
  const time = singleValue(normalizeSpokenTime(text), clock, clockValue);
  const date = singleValue(text, calendar, calendarValue);
  const amount = singleValue(text, money, moneyValue);
  if (time !== undefined) facts.time = time;
  if (date !== undefined) facts.date = date;
  if (amount !== undefined) facts.amount = amount;

  // Questions or hypothetical statements can mention a status without asserting it.
  if (/\?|\b(?:if|maybe|might|could|possibly)\b/.test(text)) return facts;
  const statement = text.replace(/n['’]t\b|\b(?:no longer|never)\b/g, ' not').replace(/\s+/g, ' ');
  const confirmed = /\bconfirmed\b/.test(statement);
  const cancelled = /\bcancell?ed\b/.test(statement);
  const negated = /\bnot\b/.test(statement);
  if (confirmed !== cancelled && !negated) {
    facts.status = confirmed ? 'confirmed' : 'cancelled';
  }
  // Denying a rejection does not establish approval. Mixed stances stay unclassified.
  const stances = statement.match(/\b(?:oppose[ds]?|against|reject(?:ed)?|disagree|veto|support(?:ed)?|approve[ds]?|in favou?r|agree)\b/g);
  if (stances?.length !== 1) return facts;
  if (negated) {
    if (/\bnot (?:support|approve|agree|in favou?r)\b/.test(statement)) facts.stance = 'against';
  } else facts.stance = /^(?:oppose|against|reject|disagree|veto)/.test(stances[0]) ? 'against' : 'for';
  return facts;
}

// A field in a reviewed check must consume the entire value. The looser
// conversation parser can find a valid price or date within ambiguous prose.
function exactFact(text) {
  if (/^(?:confirmed|cancell?ed)$/.test(text)) return { field: 'status', value: describeFacts(text).status };
  for (const [field, pattern, parse] of [
    ['date', calendar, calendarValue], ['time', clock, clockValue], ['amount', money, moneyValue],
  ]) {
    const match = text.matchAll(pattern).next().value;
    if (!match || match[0] !== text) continue;
    const value = parse(match);
    if (value !== undefined) return { field, value };
  }
}

module.exports = { describeFacts, normalizeSpokenTime, exactFact };

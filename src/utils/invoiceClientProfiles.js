// Client profiles for the Invoice Generator: who you bill and what you charge
// them. Shared by the server store/API and the private invoice bundle, so it is
// data-only (no storage, no network) and validates everything it is given.
//
// Profiles are saved to the signed-in account (server side), unlike invoices,
// which stay in the browser. They hold client contact details and your rate;
// never banking credentials or tax registration numbers.
const { parseInvoiceDecimal, validDate } = require('./invoiceCore');

const MAX_CLIENT_PROFILES = 100;
const MAX_CLIENT_PROFILES_BYTES = 512 * 1024;
const MAX_PROFILE_VERSION = 2147483647;
const CLIENT_RATE_UNITS = Object.freeze(['hour', 'day', 'week', 'month', 'item', 'project']);
const CLIENT_CURRENCIES = Object.freeze(['CAD', 'USD']);
const MAX_PAYMENT_TERMS_DAYS = 365;

// Editable fields and their limits. Lengths match the invoice fields they fill.
const TEXT_LIMITS = Object.freeze({
  name: 120, contactName: 120, email: 160, phone: 60, address: 400,
  defaultDescription: 500, invoiceNotes: 1500,
});
const PROFILE_INPUT_FIELDS = Object.freeze([...Object.keys(TEXT_LIMITS),
  'currency', 'rate', 'rateUnit', 'gst', 'pst', 'paymentTermsDays']);
const PROFILE_FIELDS = Object.freeze(['id', 'version', 'createdAt', 'updatedAt', ...PROFILE_INPUT_FIELDS]);

const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exactKeys = (value, keys) => plain(value) && Object.keys(value).length === keys.length
  && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
const integer = (value, minimum, maximum) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const isClientProfileId = value => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
// eslint-disable-next-line no-control-regex -- Control characters never belong in a client profile.
const hasControl = value => /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/.test(value);

// Validates editable input. Returns { profile } with trimmed values, or
// { errors: [...] } with messages a person can act on.
function parseClientProfileInput(value) {
  if (!exactKeys(value, PROFILE_INPUT_FIELDS)) return { errors: ['This client profile has an unsupported format.'] };
  const errors = [];
  const profile = {};
  for (const [key, limit] of Object.entries(TEXT_LIMITS)) {
    const text = value[key];
    if (typeof text !== 'string' || text.length > limit || hasControl(text.replace(/[\n\r\t]/g, ''))) {
      errors.push(`${labelFor(key)} must be text of at most ${limit} characters.`);
      continue;
    }
    profile[key] = text.trim();
  }
  if (profile.name === '') errors.push('Client name is required.');
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) errors.push('Enter a valid client email address.');
  if (!CLIENT_CURRENCIES.includes(value.currency)) errors.push('Choose CAD or USD.');
  else profile.currency = value.currency;
  if (typeof value.rate !== 'string' || value.rate.length > 24) errors.push('Enter the rate as a number, like 120 or 95.50.');
  else if (value.rate.trim() === '') profile.rate = '';
  else {
    try {
      parseInvoiceDecimal(value.rate.trim(), 2);
      profile.rate = value.rate.trim();
    } catch (error) { errors.push(`Rate: ${error.message}`); }
  }
  if (!CLIENT_RATE_UNITS.includes(value.rateUnit)) errors.push('Choose what the rate is per.');
  else profile.rateUnit = value.rateUnit;
  for (const tax of ['gst', 'pst']) {
    if (typeof value[tax] !== 'boolean') errors.push(`Choose whether ${tax.toUpperCase()} applies.`);
    else profile[tax] = value[tax];
  }
  if (value.paymentTermsDays === null) profile.paymentTermsDays = null;
  else if (!integer(value.paymentTermsDays, 0, MAX_PAYMENT_TERMS_DAYS)) {
    errors.push(`Payment terms must be a whole number of days from 0 to ${MAX_PAYMENT_TERMS_DAYS}, or left blank.`);
  } else profile.paymentTermsDays = value.paymentTermsDays;
  return errors.length ? { errors } : { profile };
}

const LABELS = { name: 'Client name', contactName: 'Contact', email: 'Email', phone: 'Phone', address: 'Address',
  defaultDescription: 'Default line description', invoiceNotes: 'Invoice notes' };
function labelFor(key) { return LABELS[key] || key; }

// A stored profile: editable fields plus server-assigned identity and versions.
function parseClientProfile(value) {
  if (!exactKeys(value, PROFILE_FIELDS) || !isClientProfileId(value.id) || !integer(value.version, 1, MAX_PROFILE_VERSION)
    || !instant(value.createdAt) || !instant(value.updatedAt) || value.updatedAt < value.createdAt) return null;
  const input = Object.fromEntries(PROFILE_INPUT_FIELDS.map(key => [key, value[key]]));
  const parsed = parseClientProfileInput(input);
  if (!parsed.profile) return null;
  // Stored values must already be normalized; trimming must not change them.
  if (PROFILE_INPUT_FIELDS.some(key => parsed.profile[key] !== value[key])) return null;
  return { id: value.id, version: value.version, createdAt: value.createdAt, updatedAt: value.updatedAt, ...parsed.profile };
}

const sortProfiles = profiles => [...profiles].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
  || a.id.localeCompare(b.id));

function parseInvoiceClientsRequest(value) {
  if (!plain(value)) return null;
  if (value.action === 'list') return exactKeys(value, ['action']) ? { action: 'list' } : null;
  if (value.action === 'delete') {
    return exactKeys(value, ['action', 'profileId', 'expectedVersion']) && isClientProfileId(value.profileId)
      && integer(value.expectedVersion, 1, MAX_PROFILE_VERSION) ? { ...value } : null;
  }
  if (value.action === 'save') {
    // expectedVersion 0 creates; otherwise it replaces that exact version.
    if (!exactKeys(value, ['action', 'profileId', 'expectedVersion', 'profile']) || !isClientProfileId(value.profileId)
      || !integer(value.expectedVersion, 0, MAX_PROFILE_VERSION - 1)) return null;
    const parsed = parseClientProfileInput(value.profile);
    return parsed.profile ? { action: 'save', profileId: value.profileId, expectedVersion: value.expectedVersion, profile: parsed.profile } : null;
  }
  return null;
}

function parseInvoiceClientsResponse(request, value) {
  if (!request || !plain(value)) return null;
  if (request.action === 'list') {
    if (!exactKeys(value, ['profiles']) || !Array.isArray(value.profiles) || value.profiles.length > MAX_CLIENT_PROFILES) return null;
    const profiles = value.profiles.map(parseClientProfile);
    if (profiles.some(profile => !profile) || new Set(profiles.map(profile => profile.id)).size !== profiles.length) return null;
    return { profiles: sortProfiles(profiles) };
  }
  if (request.action === 'delete') {
    return exactKeys(value, ['profileId', 'deleted']) && value.profileId === request.profileId && value.deleted === true
      ? { profileId: value.profileId, deleted: true } : null;
  }
  if (request.action === 'save') {
    if (!exactKeys(value, ['profile'])) return null;
    const profile = parseClientProfile(value.profile);
    if (!profile || profile.id !== request.profileId || profile.version !== request.expectedVersion + 1
      || PROFILE_INPUT_FIELDS.some(key => profile[key] !== request.profile[key])) return null;
    return { profile };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Applying a profile to an invoice. Pure: returns a new invoice.
// ---------------------------------------------------------------------------

// The invoice prints one free-form block under the client name; the profile's
// contact, address, email and phone become its lines.
function composeClientAddress(profile) {
  return [profile.contactName && `Attn: ${profile.contactName}`, profile.address, profile.email, profile.phone]
    .filter(Boolean).join('\n').slice(0, 400);
}

function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

// A line "belongs" to the previous profile (or to nobody yet) when its rate is
// empty or still the previous profile's rate. Those lines switch to the new
// client's rate, taxes and (when untouched) description; lines you priced by
// hand are left alone. Switching clients is therefore safe to repeat.
function applyClientProfile(invoice, profile, previous = null) {
  const changes = { client: true, currency: invoice.currency !== profile.currency, dueDate: false, notes: false, lines: 0 };
  const next = { ...invoice, items: invoice.items.map(item => ({ ...item })) };
  next.clientName = profile.name;
  next.clientAddress = composeClientAddress(profile);
  next.currency = profile.currency;
  if (profile.paymentTermsDays !== null && validDate(invoice.invoiceDate)) {
    next.dueDate = addDays(invoice.invoiceDate, profile.paymentTermsDays);
    changes.dueDate = next.dueDate !== invoice.dueDate;
  }
  if (profile.invoiceNotes && (!invoice.notes || (previous && invoice.notes === previous.invoiceNotes))) {
    next.notes = profile.invoiceNotes;
    changes.notes = next.notes !== invoice.notes;
  } else if (!profile.invoiceNotes && previous?.invoiceNotes && invoice.notes === previous.invoiceNotes) {
    next.notes = '';
    changes.notes = true;
  }
  next.items = next.items.map(item => {
    const governed = item.cost === '' || (previous && previous.rate !== '' && item.cost === previous.rate);
    if (!governed) return item;
    const updated = { ...item, cost: profile.rate, gst: profile.gst, pst: profile.pst };
    if (profile.defaultDescription && (!item.description || (previous && item.description === previous.defaultDescription))) {
      updated.description = profile.defaultDescription;
    }
    changes.lines += 1;
    return updated;
  });
  return { invoice: next, changes };
}

// A new line under the active client starts from their rate and defaults.
function clientProfileLineDefaults(profile) {
  return { cost: profile.rate, gst: profile.gst, pst: profile.pst, description: profile.defaultDescription };
}

// Prefill for "Save this client as a profile" from the open invoice.
function clientProfileInputFromInvoice(invoice) {
  const lines = String(invoice.clientAddress || '').split('\n').map(line => line.trim()).filter(Boolean);
  const attention = lines[0]?.startsWith('Attn: ') ? lines.shift().slice(6) : '';
  const email = lines.find(line => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(line)) || '';
  const phone = lines.find(line => line !== email && /^[+()\d][\d\s().-]{6,}$/.test(line)) || '';
  const address = lines.filter(line => line !== email && line !== phone).join('\n');
  const priced = invoice.items?.find(item => item.cost);
  return {
    name: String(invoice.clientName || '').slice(0, TEXT_LIMITS.name), contactName: attention.slice(0, TEXT_LIMITS.contactName),
    email: email.slice(0, TEXT_LIMITS.email), phone: phone.slice(0, TEXT_LIMITS.phone), address: address.slice(0, TEXT_LIMITS.address),
    defaultDescription: '', invoiceNotes: '',
    currency: CLIENT_CURRENCIES.includes(invoice.currency) ? invoice.currency : 'CAD',
    rate: priced?.cost || '', rateUnit: 'hour', gst: priced?.gst === true, pst: priced?.pst === true, paymentTermsDays: null,
  };
}

function emptyClientProfileInput() {
  return { name: '', contactName: '', email: '', phone: '', address: '', defaultDescription: '', invoiceNotes: '',
    currency: 'CAD', rate: '', rateUnit: 'hour', gst: false, pst: false, paymentTermsDays: null };
}

module.exports = {
  MAX_CLIENT_PROFILES, MAX_CLIENT_PROFILES_BYTES, CLIENT_RATE_UNITS, CLIENT_CURRENCIES, MAX_PAYMENT_TERMS_DAYS,
  PROFILE_INPUT_FIELDS, isClientProfileId, parseClientProfileInput, parseClientProfile, sortProfiles,
  parseInvoiceClientsRequest, parseInvoiceClientsResponse, composeClientAddress, applyClientProfile,
  clientProfileLineDefaults, clientProfileInputFromInvoice, emptyClientProfileInput,
};

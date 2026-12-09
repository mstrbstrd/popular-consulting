// Sender profiles for the Invoice Generator: who the invoice is from (your
// studio or business). Shared by the server store/API, the chat invoice tools
// and the private invoice bundle, so it is data-only and validates everything.
//
// Like client profiles, sender profiles are saved to the signed-in account.
// Logos stay on the device; they are never part of a profile.
const { parseInvoiceDecimal } = require('./invoiceCore');

const MAX_SENDER_PROFILES = 20;
const MAX_SENDER_PROFILES_BYTES = 128 * 1024;
const MAX_PROFILE_VERSION = 2147483647;
const SENDER_CURRENCIES = Object.freeze(['CAD', 'USD']);

const TEXT_LIMITS = Object.freeze({
  label: 80, companyName: 120, email: 160, phone: 60, address: 400, website: 160,
  businessNumber: 80, taxNumber: 80, invoiceNotes: 1500,
});
const SENDER_INPUT_FIELDS = Object.freeze([...Object.keys(TEXT_LIMITS), 'currency', 'gstRate', 'pstRate', 'isDefault']);
const SENDER_FIELDS = Object.freeze(['id', 'version', 'createdAt', 'updatedAt', ...SENDER_INPUT_FIELDS]);
// Invoice fields a sender profile fills, and the profile field each comes from.
const SENDER_INVOICE_FIELDS = Object.freeze({
  companyName: 'companyName', companyEmail: 'email', companyPhone: 'phone', companyAddress: 'address',
  companyWebsite: 'website', businessNumber: 'businessNumber', taxNumber: 'taxNumber',
});

const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exactKeys = (value, keys) => plain(value) && Object.keys(value).length === keys.length
  && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
const integer = (value, minimum, maximum) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const isSenderProfileId = value => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
// eslint-disable-next-line no-control-regex -- Control characters never belong in a sender profile.
const hasControl = value => /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/.test(value);
const LABELS = { label: 'Profile name', companyName: 'Company name', email: 'Email', phone: 'Phone', address: 'Address',
  website: 'Website', businessNumber: 'Business number', taxNumber: 'Tax registration number', invoiceNotes: 'Invoice notes' };

function parseSenderProfileInput(value) {
  if (!exactKeys(value, SENDER_INPUT_FIELDS)) return { errors: ['This sender profile has an unsupported format.'] };
  const errors = [], profile = {};
  for (const [key, limit] of Object.entries(TEXT_LIMITS)) {
    const text = value[key];
    if (typeof text !== 'string' || text.length > limit || hasControl(text.replace(/[\n\r\t]/g, ''))) {
      errors.push(`${LABELS[key]} must be text of at most ${limit} characters.`); continue;
    }
    profile[key] = text.trim();
  }
  if (profile.label === '') errors.push('Profile name is required.');
  if (profile.companyName === '') errors.push('Company name is required.');
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) errors.push('Enter a valid email address.');
  if (!SENDER_CURRENCIES.includes(value.currency)) errors.push('Choose CAD or USD.');
  else profile.currency = value.currency;
  for (const tax of ['gstRate', 'pstRate']) {
    const label = tax === 'gstRate' ? 'GST rate' : 'PST rate';
    if (typeof value[tax] !== 'string' || value[tax].length > 24) { errors.push(`${label} must be a percentage.`); continue; }
    const text = value[tax].trim();
    if (text === '') { profile[tax] = ''; continue; }
    try { parseInvoiceDecimal(text, 2, 10000); profile[tax] = text; } catch (error) { errors.push(`${label}: ${error.message}`); }
  }
  if (typeof value.isDefault !== 'boolean') errors.push('Choose whether this is your default sender.');
  else profile.isDefault = value.isDefault;
  return errors.length ? { errors } : { profile };
}

function parseSenderProfile(value) {
  if (!exactKeys(value, SENDER_FIELDS) || !isSenderProfileId(value.id) || !integer(value.version, 1, MAX_PROFILE_VERSION)
    || !instant(value.createdAt) || !instant(value.updatedAt) || value.updatedAt < value.createdAt) return null;
  const parsed = parseSenderProfileInput(Object.fromEntries(SENDER_INPUT_FIELDS.map(key => [key, value[key]])));
  if (!parsed.profile || SENDER_INPUT_FIELDS.some(key => parsed.profile[key] !== value[key])) return null;
  return { id: value.id, version: value.version, createdAt: value.createdAt, updatedAt: value.updatedAt, ...parsed.profile };
}

const sortSenderProfiles = profiles => [...profiles].sort((a, b) => Number(b.isDefault) - Number(a.isDefault)
  || a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }) || a.id.localeCompare(b.id));
// The default sender: the profile marked default, else the first one.
const defaultSenderProfile = profiles => profiles.find(profile => profile.isDefault) || sortSenderProfiles(profiles)[0] || null;

function parseInvoiceSendersRequest(value) {
  if (!plain(value)) return null;
  if (value.action === 'list') return exactKeys(value, ['action']) ? { action: 'list' } : null;
  if (value.action === 'delete') {
    return exactKeys(value, ['action', 'profileId', 'expectedVersion']) && isSenderProfileId(value.profileId)
      && integer(value.expectedVersion, 1, MAX_PROFILE_VERSION) ? { ...value } : null;
  }
  if (value.action === 'save') {
    if (!exactKeys(value, ['action', 'profileId', 'expectedVersion', 'profile']) || !isSenderProfileId(value.profileId)
      || !integer(value.expectedVersion, 0, MAX_PROFILE_VERSION - 1)) return null;
    const parsed = parseSenderProfileInput(value.profile);
    return parsed.profile ? { action: 'save', profileId: value.profileId, expectedVersion: value.expectedVersion, profile: parsed.profile } : null;
  }
  return null;
}

function parseInvoiceSendersResponse(request, value) {
  if (!request || !plain(value)) return null;
  if (request.action === 'list') {
    if (!exactKeys(value, ['profiles']) || !Array.isArray(value.profiles) || value.profiles.length > MAX_SENDER_PROFILES) return null;
    const profiles = value.profiles.map(parseSenderProfile);
    if (profiles.some(profile => !profile) || new Set(profiles.map(profile => profile.id)).size !== profiles.length) return null;
    return { profiles: sortSenderProfiles(profiles) };
  }
  if (request.action === 'delete') {
    return exactKeys(value, ['profileId', 'deleted']) && value.profileId === request.profileId && value.deleted === true
      ? { profileId: value.profileId, deleted: true } : null;
  }
  if (request.action === 'save') {
    if (!exactKeys(value, ['profile'])) return null;
    const profile = parseSenderProfile(value.profile);
    if (!profile || profile.id !== request.profileId || profile.version !== request.expectedVersion + 1
      || SENDER_INPUT_FIELDS.some(key => profile[key] !== request.profile[key])) return null;
    return { profile };
  }
  return null;
}

// Applying a sender is pure. Sender fields switch to the new profile; tax rates
// switch when the profile has them; notes move only when empty or still the
// previous sender's notes. Currency and lines are the client's business.
function applySenderProfile(invoice, profile, previous = null) {
  const next = { ...invoice, items: invoice.items.map(item => ({ ...item })) };
  const changed = [];
  for (const [field, source] of Object.entries(SENDER_INVOICE_FIELDS)) {
    if (next[field] !== profile[source]) changed.push(field);
    next[field] = profile[source];
  }
  for (const tax of ['gstRate', 'pstRate']) {
    if (profile[tax] && next[tax] !== profile[tax]) { next[tax] = profile[tax]; changed.push(tax); }
  }
  if (profile.invoiceNotes && (!invoice.notes || (previous && invoice.notes === previous.invoiceNotes))) {
    if (next.notes !== profile.invoiceNotes) changed.push('notes');
    next.notes = profile.invoiceNotes;
  } else if (!profile.invoiceNotes && previous?.invoiceNotes && invoice.notes === previous.invoiceNotes) {
    next.notes = ''; changed.push('notes');
  }
  return { invoice: next, changed };
}

function senderProfileInputFromInvoice(invoice) {
  const text = (value, limit) => String(value || '').slice(0, limit);
  return {
    label: text(invoice.companyName, TEXT_LIMITS.label), companyName: text(invoice.companyName, TEXT_LIMITS.companyName),
    email: text(invoice.companyEmail, TEXT_LIMITS.email), phone: text(invoice.companyPhone, TEXT_LIMITS.phone),
    address: text(invoice.companyAddress, TEXT_LIMITS.address), website: text(invoice.companyWebsite, TEXT_LIMITS.website),
    businessNumber: text(invoice.businessNumber, TEXT_LIMITS.businessNumber), taxNumber: text(invoice.taxNumber, TEXT_LIMITS.taxNumber),
    invoiceNotes: '', currency: SENDER_CURRENCIES.includes(invoice.currency) ? invoice.currency : 'CAD',
    gstRate: text(invoice.gstRate, 24), pstRate: text(invoice.pstRate, 24), isDefault: false,
  };
}

function emptySenderProfileInput() {
  return { label: '', companyName: '', email: '', phone: '', address: '', website: '', businessNumber: '', taxNumber: '',
    invoiceNotes: '', currency: 'CAD', gstRate: '', pstRate: '', isDefault: false };
}

module.exports = {
  MAX_SENDER_PROFILES, MAX_SENDER_PROFILES_BYTES, SENDER_CURRENCIES, SENDER_INPUT_FIELDS, SENDER_INVOICE_FIELDS,
  isSenderProfileId, parseSenderProfileInput, parseSenderProfile, sortSenderProfiles, defaultSenderProfile,
  parseInvoiceSendersRequest, parseInvoiceSendersResponse, applySenderProfile, senderProfileInputFromInvoice,
  emptySenderProfileInput,
};

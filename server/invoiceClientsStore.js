const { validateMetabloomSavedWorkScope } = require('./metabloomSavedWorkDatabase');
const { MAX_CLIENT_PROFILES, MAX_CLIENT_PROFILES_BYTES, PROFILE_INPUT_FIELDS, isClientProfileId,
  parseClientProfile, parseInvoiceClientsRequest, sortProfiles } = require('../src/utils/invoiceClientProfiles');

// Invoice client profiles: one JSON record per account, in the existing saved
// work Redis, never expiring. Every write is a compare-and-set on the exact
// record it read, so two tabs can never silently overwrite each other, and
// replacing or deleting a profile requires the version the caller last saw.

const CLIENT_ERROR_STATUSES = Object.freeze({
  clients_invalid: 400, clients_not_found: 404, clients_conflict: 409, clients_limit: 409,
  clients_corrupt: 500, clients_unavailable: 503,
});
const clientsError = (code = 'clients_unavailable') =>
  Object.assign(new Error(code), { code, status: CLIENT_ERROR_STATUSES[code] || 503 });
const isClientsError = error => Boolean(error) && Object.prototype.hasOwnProperty.call(CLIENT_ERROR_STATUSES, error.code);

const READ_CLIENTS_SCRIPT = `if #KEYS~=1 then return {'error','clients_invalid'} end
local kind=redis.call('TYPE',KEYS[1])
if type(kind)=='table' then kind=kind.ok end
if kind=='none' then return false end
if kind~='string' or redis.call('PTTL',KEYS[1])~=-1 then return {'error','clients_corrupt'} end
return redis.call('GET',KEYS[1])
`;

// ARGV: expected raw record ('' when absent), next raw record.
const COMMIT_CLIENTS_SCRIPT = `if #KEYS~=1 or #ARGV~=2 then return {'error','clients_invalid'} end
if #ARGV[2]>${MAX_CLIENT_PROFILES_BYTES} then return {'error','clients_limit'} end
local kind=redis.call('TYPE',KEYS[1])
if type(kind)=='table' then kind=kind.ok end
local current=''
if kind=='string' then current=redis.call('GET',KEYS[1]) elseif kind~='none' then return {'error','clients_corrupt'} end
if current~=ARGV[1] then return {'error','clients_conflict'} end
redis.call('SET',KEYS[1],ARGV[2])
return {'ok'}
`;

const integer = (value, minimum, maximum) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const canonicalJson = value => JSON.stringify(value, (key, item) => (plain(item)
  ? Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]])) : item));

function parseRecord(raw, scope, owner) {
  if (raw === null) return null;
  if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > MAX_CLIENT_PROFILES_BYTES) throw clientsError('clients_corrupt');
  let record;
  try { record = JSON.parse(raw); } catch { throw clientsError('clients_corrupt'); }
  if (!plain(record) || record.schemaVersion !== 1 || record.scope !== scope || record.accountKey !== owner
    || !Array.isArray(record.profiles) || record.profiles.length > MAX_CLIENT_PROFILES
    || Object.keys(record).length !== 4) throw clientsError('clients_corrupt');
  const profiles = record.profiles.map(parseClientProfile);
  if (profiles.some(profile => !profile) || new Set(profiles.map(profile => profile.id)).size !== profiles.length) {
    throw clientsError('clients_corrupt');
  }
  return { ...record, profiles };
}

function createInvoiceClientsStore({ config, command, now = Date.now } = {}) {
  let scope;
  try { scope = validateMetabloomSavedWorkScope(config).scope; } catch { throw clientsError(); }
  if (typeof command !== 'function' || typeof now !== 'function') throw clientsError();
  const key = owner => `invoice:clients:v1:{${scope}:${owner}}`;
  const ownerOf = identity => {
    if (!plain(identity) || typeof identity.accountKey !== 'string' || !/^[a-f0-9]{64}$/.test(identity.accountKey)) {
      throw clientsError('clients_invalid');
    }
    return identity.accountKey;
  };
  const run = async (args, options) => {
    options?.signal?.throwIfAborted();
    let result;
    try { result = await command(args, options); } catch (error) {
      options?.signal?.throwIfAborted();
      throw isClientsError(error) ? error : clientsError();
    }
    if (Array.isArray(result) && result.length === 2 && result[0] === 'error') {
      throw isClientsError({ code: result[1] }) ? clientsError(result[1]) : clientsError();
    }
    return result;
  };
  const read = async (owner, options) => {
    const raw = await run(['EVAL', READ_CLIENTS_SCRIPT, '1', key(owner)], options);
    const normalized = raw === false || raw === undefined ? null : raw;
    return { raw: normalized, record: parseRecord(normalized, scope, owner) };
  };
  const timestamp = (floor = '1970-01-01T00:00:00.000Z') => {
    const value = now();
    if (!integer(value, 0, 253402300799999)) throw clientsError();
    return new Date(Math.max(value, Date.parse(floor))).toISOString();
  };
  // Reads, applies prepare(), and commits only if nothing changed since the
  // read. A refused compare-and-set proves nothing was written, so it retries.
  const change = async (owner, options, prepare) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await read(owner, options);
      const outcome = prepare(current.record || { schemaVersion: 1, scope, accountKey: owner, profiles: [] });
      if (!outcome.profiles) return outcome.result;
      const next = canonicalJson({ schemaVersion: 1, scope, accountKey: owner, profiles: sortProfiles(outcome.profiles) });
      if (Buffer.byteLength(next, 'utf8') > MAX_CLIENT_PROFILES_BYTES) throw clientsError('clients_limit');
      try {
        const result = await run(['EVAL', COMMIT_CLIENTS_SCRIPT, '1', key(owner), current.raw || '', next], options);
        if (!Array.isArray(result) || result.length !== 1 || result[0] !== 'ok') throw clientsError();
        return outcome.result;
      } catch (error) {
        if (error.code !== 'clients_conflict' || attempt === 2) throw error;
      }
    }
    throw clientsError('clients_conflict');
  };

  return Object.freeze({
    async list(identity, options) {
      const { record } = await read(ownerOf(identity), options);
      return { profiles: sortProfiles(record?.profiles || []) };
    },
    async save(identity, input, options) {
      const owner = ownerOf(identity);
      const request = parseInvoiceClientsRequest({ action: 'save', ...input });
      if (!request) throw clientsError('clients_invalid');
      return change(owner, options, record => {
        const existing = record.profiles.find(profile => profile.id === request.profileId);
        const same = existing && PROFILE_INPUT_FIELDS.every(field => existing[field] === request.profile[field]);
        // An exact retry of a save that already landed returns the same receipt.
        if (same && existing.version === request.expectedVersion + 1) return { result: { profile: existing } };
        if (request.expectedVersion === 0 ? existing : existing?.version !== request.expectedVersion) {
          throw clientsError(existing || request.expectedVersion === 0 ? 'clients_conflict' : 'clients_not_found');
        }
        if (!existing && record.profiles.length >= MAX_CLIENT_PROFILES) throw clientsError('clients_limit');
        const updatedAt = timestamp(existing?.updatedAt);
        const profile = { id: request.profileId, version: request.expectedVersion + 1,
          createdAt: existing?.createdAt || updatedAt, updatedAt, ...request.profile };
        return { profiles: [...record.profiles.filter(item => item.id !== profile.id), profile], result: { profile } };
      });
    },
    async delete(identity, input, options) {
      const owner = ownerOf(identity);
      const request = parseInvoiceClientsRequest({ action: 'delete', ...input });
      if (!request || !isClientProfileId(request.profileId)) throw clientsError('clients_invalid');
      return change(owner, options, record => {
        const existing = record.profiles.find(profile => profile.id === request.profileId);
        // Deleting what is already gone is the receipt a retry needs.
        if (!existing) return { result: { profileId: request.profileId, deleted: true } };
        if (existing.version !== request.expectedVersion) throw clientsError('clients_conflict');
        return { profiles: record.profiles.filter(profile => profile.id !== request.profileId),
          result: { profileId: request.profileId, deleted: true } };
      });
    },
  });
}

module.exports = { createInvoiceClientsStore, clientsError, isClientsError, CLIENT_ERROR_STATUSES,
  READ_CLIENTS_SCRIPT, COMMIT_CLIENTS_SCRIPT };

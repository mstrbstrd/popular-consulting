const { randomUUID } = require('node:crypto');
const { validateMetabloomSavedWorkScope } = require('./metabloomSavedWorkDatabase');
const { MAX_CLIENT_PROFILES, MAX_CLIENT_PROFILES_BYTES, PROFILE_INPUT_FIELDS, isClientProfileId,
  parseClientProfile, parseInvoiceClientsRequest, sortProfiles } = require('../src/utils/invoiceClientProfiles');
const { MAX_SENDER_PROFILES, MAX_SENDER_PROFILES_BYTES, SENDER_INPUT_FIELDS, isSenderProfileId,
  parseSenderProfile, parseInvoiceSendersRequest, sortSenderProfiles } = require('../src/utils/invoiceSenderProfiles');

// Invoice profiles (clients and senders): one JSON record per account and
// kind, in the existing saved work Redis, never expiring. Every write is a
// compare-and-set on the exact record it read, so two tabs can never silently
// overwrite each other, and replacing or deleting a profile requires the
// version the caller last saw.

const ERROR_STATUSES = { invalid: 400, not_found: 404, conflict: 409, limit: 409, corrupt: 500, unavailable: 503 };
const statusesFor = prefix => Object.freeze(Object.fromEntries(Object.entries(ERROR_STATUSES).map(([name, status]) => [`${prefix}_${name}`, status])));
const CLIENT_ERROR_STATUSES = statusesFor('clients');
const SENDER_ERROR_STATUSES = statusesFor('senders');
const ALL_STATUSES = { ...CLIENT_ERROR_STATUSES, ...SENDER_ERROR_STATUSES };
const profilesError = code => Object.assign(new Error(code), { code, status: ALL_STATUSES[code] || 503 });
const clientsError = (code = 'clients_unavailable') => profilesError(code);
const sendersError = (code = 'senders_unavailable') => profilesError(code);
const isClientsError = error => Boolean(error) && Object.prototype.hasOwnProperty.call(CLIENT_ERROR_STATUSES, error.code);
const isSendersError = error => Boolean(error) && Object.prototype.hasOwnProperty.call(SENDER_ERROR_STATUSES, error.code);

const readScript = prefix => `if #KEYS~=1 then return {'error','${prefix}_invalid'} end
local kind=redis.call('TYPE',KEYS[1])
if type(kind)=='table' then kind=kind.ok end
if kind=='none' then return false end
if kind~='string' or redis.call('PTTL',KEYS[1])~=-1 then return {'error','${prefix}_corrupt'} end
return redis.call('GET',KEYS[1])
`;

// ARGV: expected raw record ('' when absent), next raw record.
const commitScript = (prefix, maxBytes) => `if #KEYS~=1 or #ARGV~=2 then return {'error','${prefix}_invalid'} end
if #ARGV[2]>${maxBytes} then return {'error','${prefix}_limit'} end
local kind=redis.call('TYPE',KEYS[1])
if type(kind)=='table' then kind=kind.ok end
local current=''
if kind=='string' then current=redis.call('GET',KEYS[1]) elseif kind~='none' then return {'error','${prefix}_corrupt'} end
if current~=ARGV[1] then return {'error','${prefix}_conflict'} end
redis.call('SET',KEYS[1],ARGV[2])
return {'ok'}
`;
const READ_CLIENTS_SCRIPT = readScript('clients');
const COMMIT_CLIENTS_SCRIPT = commitScript('clients', MAX_CLIENT_PROFILES_BYTES);
const READ_SENDERS_SCRIPT = readScript('senders');
const COMMIT_SENDERS_SCRIPT = commitScript('senders', MAX_SENDER_PROFILES_BYTES);

const KINDS = Object.freeze({
  clients: Object.freeze({ prefix: 'clients', key: 'invoice:clients:v1', maxProfiles: MAX_CLIENT_PROFILES, maxBytes: MAX_CLIENT_PROFILES_BYTES,
    inputFields: PROFILE_INPUT_FIELDS, isId: isClientProfileId, parse: parseClientProfile, parseRequest: parseInvoiceClientsRequest,
    sort: sortProfiles, nameOf: profile => profile.name, read: READ_CLIENTS_SCRIPT, commit: COMMIT_CLIENTS_SCRIPT }),
  senders: Object.freeze({ prefix: 'senders', key: 'invoice:senders:v1', maxProfiles: MAX_SENDER_PROFILES, maxBytes: MAX_SENDER_PROFILES_BYTES,
    inputFields: SENDER_INPUT_FIELDS, isId: isSenderProfileId, parse: parseSenderProfile, parseRequest: parseInvoiceSendersRequest,
    sort: sortSenderProfiles, nameOf: profile => profile.label, read: READ_SENDERS_SCRIPT, commit: COMMIT_SENDERS_SCRIPT,
    // Exactly one default sender: saving a default clears the others.
    afterSave: (profiles, saved, stamp) => saved.isDefault ? profiles.map(profile => profile.id !== saved.id && profile.isDefault
      ? { ...profile, isDefault: false, version: profile.version + 1, updatedAt: stamp(profile.updatedAt) } : profile) : profiles }),
});

// Seeds are profiles added once per account (server/invoiceClientSeeds.js).
const MAX_SEEDS = 16;
const isSeedKey = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(value);
const sameName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }) === 0;

const integer = (value, minimum, maximum) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const canonicalJson = value => JSON.stringify(value, (key, item) => (plain(item)
  ? Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]])) : item));

function parseRecord(raw, scope, owner, kind) {
  const clientsError = code => profilesError(code.replace(/^clients_/, `${kind.prefix}_`));
  if (raw === null) return null;
  if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > kind.maxBytes) throw clientsError('clients_corrupt');
  let record;
  try { record = JSON.parse(raw); } catch { throw clientsError('clients_corrupt'); }
  const keys = Object.keys(record || {});
  if (!plain(record) || record.schemaVersion !== 1 || record.scope !== scope || record.accountKey !== owner
    || !Array.isArray(record.profiles) || record.profiles.length > kind.maxProfiles
    || keys.length !== (Object.prototype.hasOwnProperty.call(record, 'seeds') ? 5 : 4)) throw clientsError('clients_corrupt');
  const seeds = record.seeds ?? [];
  if (!Array.isArray(seeds) || seeds.length > MAX_SEEDS || (record.seeds && !seeds.length)
    || seeds.some((seed, index) => !isSeedKey(seed) || (index && seeds[index - 1] >= seed))) throw clientsError('clients_corrupt');
  const profiles = record.profiles.map(kind.parse);
  if (profiles.some(profile => !profile) || new Set(profiles.map(profile => profile.id)).size !== profiles.length) {
    throw clientsError('clients_corrupt');
  }
  return { schemaVersion: 1, scope, accountKey: owner, profiles, seeds };
}

function createInvoiceProfilesStore({ kind: kindName = 'clients', config, command, now = Date.now, newId = randomUUID, seedProfiles = () => [] } = {}) {
  const kind = KINDS[kindName];
  if (!kind) throw profilesError('clients_unavailable');
  const clientsError = (code = 'clients_unavailable') => profilesError(code.replace(/^clients_/, `${kind.prefix}_`));
  const isClientsError = error => Boolean(error) && Object.prototype.hasOwnProperty.call(ALL_STATUSES, error.code)
    && error.code.startsWith(`${kind.prefix}_`);
  let scope;
  try { scope = validateMetabloomSavedWorkScope(config).scope; } catch { throw clientsError(); }
  if (typeof command !== 'function' || typeof now !== 'function' || typeof newId !== 'function'
    || typeof seedProfiles !== 'function') throw clientsError();
  const key = owner => `${kind.key}:{${scope}:${owner}}`;
  const ownerOf = identity => {
    if (!plain(identity) || typeof identity.accountKey !== 'string' || !/^[a-f0-9]{64}$/.test(identity.accountKey)) {
      throw clientsError('clients_invalid');
    }
    return identity.accountKey;
  };
  const seedsFor = identity => {
    const seeds = seedProfiles(identity);
    if (!Array.isArray(seeds) || seeds.length > MAX_SEEDS
      || seeds.some(seed => !plain(seed) || !isSeedKey(seed.key) || !plain(seed.profile))) throw clientsError();
    return seeds;
  };
  const run = async (args, options) => {
    options?.signal?.throwIfAborted();
    let result;
    try { result = await command(args, options); } catch (error) {
      options?.signal?.throwIfAborted();
      throw isClientsError(error) ? error : clientsError();
    }
    if (Array.isArray(result) && result.length === 2 && result[0] === 'error') {
      throw isClientsError({ code: result[1] }) ? profilesError(result[1]) : clientsError();
    }
    return result;
  };
  const read = async (owner, options) => {
    const raw = await run(['EVAL', kind.read, '1', key(owner)], options);
    const normalized = raw === false || raw === undefined ? null : raw;
    return { raw: normalized, record: parseRecord(normalized, scope, owner, kind) };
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
      const base = current.record || { schemaVersion: 1, scope, accountKey: owner, profiles: [], seeds: [] };
      const outcome = prepare(base);
      if (!outcome.profiles) return outcome.result;
      const seeds = [...new Set(outcome.seeds || base.seeds)].sort();
      // Records without seeds keep their original four-field shape.
      const next = canonicalJson({ schemaVersion: 1, scope, accountKey: owner, profiles: kind.sort(outcome.profiles),
        ...(seeds.length ? { seeds } : {}) });
      if (Buffer.byteLength(next, 'utf8') > kind.maxBytes) throw clientsError('clients_limit');
      try {
        const result = await run(['EVAL', kind.commit, '1', key(owner), current.raw || '', next], options);
        if (!Array.isArray(result) || result.length !== 1 || result[0] !== 'ok') throw clientsError();
        return outcome.result;
      } catch (error) {
        if (error.code !== `${kind.prefix}_conflict` || attempt === 2) throw error;
      }
    }
    throw clientsError('clients_conflict');
  };

  return Object.freeze({
    async list(identity, options) {
      const owner = ownerOf(identity);
      const { record } = await read(owner, options);
      const applied = new Set(record?.seeds || []);
      const pending = seedsFor(identity).filter(seed => !applied.has(seed.key));
      if (!pending.length) return { profiles: kind.sort(record?.profiles || []) };
      // Add each pending seed once, in the same compare-and-set as any write.
      return change(owner, options, current => {
        const fresh = seedsFor(identity).filter(seed => !current.seeds.includes(seed.key));
        if (!fresh.length) return { result: { profiles: kind.sort(current.profiles) } };
        const profiles = [...current.profiles];
        for (const seed of fresh) {
          if (profiles.length >= kind.maxProfiles || profiles.some(profile => sameName(kind.nameOf(profile), kind.nameOf(seed.profile)))) continue;
          const id = newId();
          if (!kind.isId(id)) throw clientsError();
          const createdAt = timestamp();
          profiles.push({ id, version: 1, createdAt, updatedAt: createdAt, ...seed.profile });
        }
        return { profiles, seeds: [...current.seeds, ...fresh.map(seed => seed.key)], result: { profiles: kind.sort(profiles) } };
      });
    },
    async save(identity, input, options) {
      const owner = ownerOf(identity);
      const request = kind.parseRequest({ action: 'save', ...input });
      if (!request) throw clientsError('clients_invalid');
      return change(owner, options, record => {
        const existing = record.profiles.find(profile => profile.id === request.profileId);
        const same = existing && kind.inputFields.every(field => existing[field] === request.profile[field]);
        // An exact retry of a save that already landed returns the same receipt.
        if (same && existing.version === request.expectedVersion + 1) return { result: { profile: existing } };
        if (request.expectedVersion === 0 ? existing : existing?.version !== request.expectedVersion) {
          throw clientsError(existing || request.expectedVersion === 0 ? 'clients_conflict' : 'clients_not_found');
        }
        if (!existing && record.profiles.length >= kind.maxProfiles) throw clientsError('clients_limit');
        const updatedAt = timestamp(existing?.updatedAt);
        const profile = { id: request.profileId, version: request.expectedVersion + 1,
          createdAt: existing?.createdAt || updatedAt, updatedAt, ...request.profile };
        const others = [...record.profiles.filter(item => item.id !== profile.id), profile];
        return { profiles: kind.afterSave ? kind.afterSave(others, profile, timestamp) : others, result: { profile } };
      });
    },
    async delete(identity, input, options) {
      const owner = ownerOf(identity);
      const request = kind.parseRequest({ action: 'delete', ...input });
      if (!request || !kind.isId(request.profileId)) throw clientsError('clients_invalid');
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

const createInvoiceClientsStore = (options = {}) => createInvoiceProfilesStore({ ...options, kind: 'clients' });
const createInvoiceSendersStore = (options = {}) => createInvoiceProfilesStore({ ...options, kind: 'senders' });

module.exports = { profilesError, createInvoiceProfilesStore, createInvoiceClientsStore, createInvoiceSendersStore,
  clientsError, isClientsError, sendersError, isSendersError, CLIENT_ERROR_STATUSES, SENDER_ERROR_STATUSES,
  READ_CLIENTS_SCRIPT, COMMIT_CLIENTS_SCRIPT, READ_SENDERS_SCRIPT, COMMIT_SENDERS_SCRIPT };

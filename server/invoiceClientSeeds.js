const { isAdministratorAccount } = require('./metabloomAccountAccess');
const { emptyClientProfileInput, parseClientProfileInput } = require('../src/utils/invoiceClientProfiles');

// Client profiles added once to an account's list. The owner's long-standing
// default client becomes a saved profile instead of a hard-coded invoice
// default. Each seed is recorded by key when applied, so deleting the profile
// later never brings it back, and a profile with the same name is never
// duplicated. Customers receive none.
const OWNER_CLIENT_SEEDS = Object.freeze([
  Object.freeze({
    key: 'dy-concrete-pumps',
    profile: parseClientProfileInput({ ...emptyClientProfileInput(), name: 'DY Concrete Pumps Inc.',
      address: '10720-48St. SE, Calgary, Alberta, Canada T2C 3E1', currency: 'CAD', rateUnit: 'hour' }).profile,
  }),
]);
if (OWNER_CLIENT_SEEDS.some(seed => !seed.profile)) throw new Error('Invalid client profile seed.');

const invoiceClientSeedsFor = (identity, env = process.env) => (isAdministratorAccount(identity, env) ? OWNER_CLIENT_SEEDS : []);

module.exports = { OWNER_CLIENT_SEEDS, invoiceClientSeedsFor };

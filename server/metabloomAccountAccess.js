const { createMetabloomAccountIdentity } = require('./metabloomAccountIdentity');

// Shared provider credentials and owner defaults are never customer authority.
function getAdministratorAccountKey(env = process.env) {
  try {
    const subjects = JSON.parse(env.AUTH_ADMIN_SUBJECTS);
    if (!Array.isArray(subjects) || subjects.length !== 1) return null;
    const issuer = new URL(env.AUTH0_ISSUER);
    if (issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.port
      || issuer.pathname !== '/' || issuer.search || issuer.hash) return null;
    return createMetabloomAccountIdentity({ issuer: `${issuer.origin}/`, subject: subjects[0] }).accountKey;
  } catch { return null; }
}

function isAdministratorAccount(identity, env = process.env) {
  const key = getAdministratorAccountKey(env);
  return Boolean(key && identity?.accountKey === key);
}

function getAccountCalendarId(identity, config, env = process.env, record = null) {
  return isAdministratorAccount(identity, env) ? (record?.calendarId || config.calendarId || 'primary') : 'primary';
}

module.exports = { getAdministratorAccountKey, isAdministratorAccount, getAccountCalendarId };

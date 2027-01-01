// Portable, data-only assertions. No transcript, source IDs, user identity or
// executable instructions. The normalized subject and value can still be private.
const { checkStatement, MAX_RECALL_CHARS } = require('./metabloomRecallReflection');

function exportRecallCheck({ key, value }) {
  return JSON.stringify({ version: 1, key, value }, null, 2) + '\n';
}

function runRecallCheck(data, candidate) {
  if (!data || data.version !== 1 || Object.keys(data).length !== 3
    || typeof data.key !== 'string' || !data.key.length || data.key.length > MAX_RECALL_CHARS
    || (!(typeof data.value === 'string' && data.value.length && data.value.length <= MAX_RECALL_CHARS)
      && !Number.isSafeInteger(data.value))) return 'unknown';
  return checkStatement(data, candidate);
}

module.exports = { exportRecallCheck, runRecallCheck };

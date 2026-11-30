const ERROR_STATUSES = Object.freeze({
  threads_invalid: 400,
  threads_not_found: 404,
  threads_conflict: 409,
  threads_limit: 409,
  threads_deleted: 410,
  threads_corrupt: 500,
  threads_unsupported: 409,
  threads_unavailable: 503,
});

// Which bound a threads_limit hit, so the person is told what to do about it.
const THREAD_LIMIT_REASONS = Object.freeze(['thread_count', 'account_bytes', 'thread_bytes', 'lifetime', 'ledger']);

const threadsError = (code = 'threads_unavailable', limit = null) =>
  Object.assign(new Error(code), { code, status: ERROR_STATUSES[code] || 503,
    ...(code === 'threads_limit' && THREAD_LIMIT_REASONS.includes(limit) ? { limit } : {}) });
const isThreadsError = error => !!error && Object.hasOwn(ERROR_STATUSES, error.code);

module.exports = { threadsError, isThreadsError, THREAD_LIMIT_REASONS };

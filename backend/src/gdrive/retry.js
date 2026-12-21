'use strict';

const NON_RETRYABLE_REASONS = new Set([
  'invalid_grant',
  'invalid_client',
  'unauthorized_client',
  'insufficientPermissions',
  'insufficientFilePermissions',
  'storageQuotaExceeded',
  'accessNotConfigured',
  'notFound',
  'badRequest',
  'invalid'
]);

function extractErrorMeta(err) {
  const status = Number(
    err?.status ||
    err?.statusCode ||
    err?.code ||
    err?.response?.status ||
    0
  );
  const responseErrors = err?.response?.data?.error?.errors;
  const reason = String(
    err?.errors?.[0]?.reason ||
    (Array.isArray(responseErrors) && responseErrors[0]?.reason) ||
    err?.response?.data?.error ||
    ''
  ).trim();
  const netCode = String(err?.code || '').trim();
  return { status, reason, netCode };
}

function isRetryableError(err) {
  const { status, reason, netCode } = extractErrorMeta(err);
  if (NON_RETRYABLE_REASONS.has(reason)) return false;

  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (
    status === 403 &&
    (reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded' || reason === 'quotaExceeded')
  ) {
    return true;
  }
  if (
    netCode === 'ECONNRESET' ||
    netCode === 'ETIMEDOUT' ||
    netCode === 'ECONNREFUSED' ||
    netCode === 'EAI_AGAIN' ||
    netCode === 'ENOTFOUND' ||
    netCode === 'UND_ERR_CONNECT_TIMEOUT'
  ) {
    return true;
  }
  return false;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withExponentialBackoff(
  fn,
  {
    maxAttempts = 4,
    baseMs = 500,
    maxDelayMs = 30000,
    shouldRetry = isRetryableError,
    sleep = defaultSleep,
    onRetry = null
  } = {}
) {
  let lastErr = null;
  const attempts = Math.max(1, Number(maxAttempts) || 1);

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= attempts || !shouldRetry(err)) {
        throw err;
      }
      const exp = Math.min(maxDelayMs, baseMs * Math.pow(2, attempt - 1));
      const jitter = Math.floor(Math.random() * Math.max(25, Math.floor(exp * 0.4)));
      const delayMs = Math.min(maxDelayMs, exp + jitter);
      if (typeof onRetry === 'function') {
        onRetry({ attempt, nextAttempt: attempt + 1, delayMs, error: err });
      }
      await sleep(delayMs);
    }
  }
  throw lastErr;
}

module.exports = {
  extractErrorMeta,
  isRetryableError,
  withExponentialBackoff
};

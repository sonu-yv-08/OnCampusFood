'use strict';

const crypto = require('crypto');
const { PaymentValidationError } = require('../errors/PaymentErrors');

const FORBIDDEN_CARD_KEYS = new Set([
  'cardnumber',
  'card_number',
  'pan',
  'cvv',
  'cvc',
  'cvv2',
  'csc',
  'securitycode',
  'security_code',
  'expiry',
  'expirymonth',
  'expiryyear',
  'exp_month',
  'exp_year',
  'pin',
  'trackdata',
  'track_data'
]);

/**
 * Constant-time string comparison to prevent timing side-channel attacks.
 */
function timingSafeEqualString(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Compute HMAC digest and return hex string.
 */
function computeHmacHex(algorithm, secret, payload) {
  const data = Buffer.isBuffer(payload) ? payload : String(payload ?? '');
  return crypto.createHmac(algorithm, String(secret)).update(data).digest('hex');
}

/**
 * Verify HMAC hex signature using constant-time comparison.
 */
function verifyHmacHex(algorithm, secret, payload, receivedSignature) {
  if (!secret || !receivedSignature) return false;
  const expected = computeHmacHex(algorithm, secret, payload);
  return timingSafeEqualString(expected, String(receivedSignature).trim().toLowerCase());
}

/**
 * Reject payloads that contain raw card numbers, CVV, expiry, or PIN fields.
 * PCI-DSS safety guard: never touch or store raw cardholder data.
 */
function assertNoRawCardData(input, pathPrefix = '') {
  if (!input || typeof input !== 'object') return;
  if (Array.isArray(input)) {
    input.forEach((item, idx) => assertNoRawCardData(item, `${pathPrefix}[${idx}]`));
    return;
  }
  for (const [key, val] of Object.entries(input)) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (FORBIDDEN_CARD_KEYS.has(normalized)) {
      throw new PaymentValidationError(
        `Raw card data field "${pathPrefix ? pathPrefix + '.' : ''}${key}" is strictly forbidden. Use provider-hosted checkout/tokenization.`
      );
    }
    if (val && typeof val === 'object') {
      assertNoRawCardData(val, pathPrefix ? `${pathPrefix}.${key}` : key);
    }
  }
}

/**
 * Validate server-computed amount in smallest currency unit (e.g., paise for INR, cents for USD).
 */
function assertValidAmountMinor(amountMinor, currency = 'INR') {
  const num = Number(amountMinor);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new PaymentValidationError('amountMinor must be a positive integer in the smallest currency unit (e.g. paise).', {
      field: 'amountMinor'
    });
  }
  const cleanCurrency = String(currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(cleanCurrency)) {
    throw new PaymentValidationError('currency must be a valid 3-letter ISO-4217 code (e.g. INR, USD).', {
      field: 'currency'
    });
  }
  return { amountMinor: num, currency: cleanCurrency };
}

/**
 * Require a non-empty string field.
 */
function assertRequiredString(value, fieldName, maxLen = 200) {
  const clean = String(value || '').trim();
  if (!clean) {
    throw new PaymentValidationError(`Missing required field "${fieldName}".`, { field: fieldName });
  }
  if (clean.length > maxLen) {
    throw new PaymentValidationError(`Field "${fieldName}" exceeds max length of ${maxLen}.`, { field: fieldName });
  }
  return clean;
}

/**
 * Generate a deterministic SHA-256 fingerprint for idempotency conflict detection.
 */
function hashRequestFingerprint(payload) {
  const canonical = JSON.stringify(payload, Object.keys(payload || {}).sort());
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Mask sensitive values before any logging.
 */
function maskSecret(value) {
  const str = String(value || '');
  if (!str) return '';
  if (str.length <= 6) return '******';
  return `${str.slice(0, 2)}***${str.slice(-2)}`;
}

module.exports = {
  timingSafeEqualString,
  computeHmacHex,
  verifyHmacHex,
  assertNoRawCardData,
  assertValidAmountMinor,
  assertRequiredString,
  hashRequestFingerprint,
  maskSecret
};

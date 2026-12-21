'use strict';

const crypto = require('crypto');
const zlib = require('zlib');

const ENVELOPE_MAGIC = Buffer.from('OCFBK1', 'ascii');
const HEADER_LEN_BYTES = 4;
const AUTH_TAG_BYTES = 16;
const IV_BYTES = 12;

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function md5Hex(buffer) {
  return crypto.createHash('md5').update(buffer).digest('hex');
}

function parseKeyHex(keyHex, label = 'BACKUP_ENCRYPTION_KEY') {
  const clean = String(keyHex || '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    const err = new Error(
      `${label} must be a 64-character hex string (32 bytes for AES-256-GCM). Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
    );
    err.code = 'ENCRYPTION_KEY_INVALID';
    throw err;
  }
  return Buffer.from(clean, 'hex');
}

function keyFingerprint(keyHex) {
  const buf = parseKeyHex(keyHex);
  return sha256Hex(buf).slice(0, 12);
}

/**
 * Compresses (gzip) and encrypts a Buffer using AES-256-GCM with header AAD binding.
 * Format: [OCFBK1 (6B)] [headerLen uint32BE (4B)] [headerJSON (NB)] [authTag (16B)] [ciphertext]
 */
function encryptBuffer(plainBuffer, encryptionConfig, metadata = {}) {
  const input = Buffer.isBuffer(plainBuffer) ? plainBuffer : Buffer.from(plainBuffer);
  const key = parseKeyHex(encryptionConfig?.keyHex);
  const keyId = String(encryptionConfig?.keyId || 'v1').trim() || 'v1';

  const plaintextSha256 = sha256Hex(input);
  const compressed = zlib.gzipSync(input, { level: 6 });
  const iv = crypto.randomBytes(IV_BYTES);

  const header = {
    v: 1,
    alg: 'aes-256-gcm',
    keyId,
    compression: 'gzip',
    ivB64: iv.toString('base64'),
    plaintextSha256,
    plaintextBytes: input.length,
    compressedBytes: compressed.length,
    createdAt: new Date().toISOString(),
    type: String(metadata.type || 'backup').slice(0, 64),
    label: String(metadata.label || '').slice(0, 120)
  };

  const headerBytes = Buffer.from(JSON.stringify(header), 'utf8');
  const lenBytes = Buffer.alloc(HEADER_LEN_BYTES);
  lenBytes.writeUInt32BE(headerBytes.length, 0);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(headerBytes);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const envelope = Buffer.concat([ENVELOPE_MAGIC, lenBytes, headerBytes, authTag, ciphertext]);
  return {
    envelope,
    header,
    plaintextSha256,
    plaintextBytes: input.length,
    encryptedBytes: envelope.length,
    encryptedSha256: sha256Hex(envelope),
    encryptedMd5: md5Hex(envelope)
  };
}

function resolveDecryptionKeyHex(keyId, encryptionConfig) {
  const activeId = String(encryptionConfig?.keyId || 'v1').trim() || 'v1';
  if (keyId === activeId && encryptionConfig?.keyHex) {
    return encryptionConfig.keyHex;
  }
  const prev = encryptionConfig?.previousKeys || {};
  if (prev[keyId]) return prev[keyId];
  if (!keyId && encryptionConfig?.keyHex) return encryptionConfig.keyHex;
  const err = new Error(`No decryption key configured for keyId "${keyId}".`);
  err.code = 'DECRYPTION_KEY_NOT_FOUND';
  throw err;
}

/**
 * Decrypts and cryptographically verifies an OCFBK1 AES-256-GCM envelope.
 * Throws if magic, AAD header, GCM tag, decompression, byte length, or SHA-256 fails.
 */
function decryptBuffer(encryptedBuffer, encryptionConfig) {
  const buf = Buffer.isBuffer(encryptedBuffer) ? encryptedBuffer : Buffer.from(encryptedBuffer);
  const minHeaderOffset = ENVELOPE_MAGIC.length + HEADER_LEN_BYTES;
  if (buf.length < minHeaderOffset + AUTH_TAG_BYTES) {
    throw new Error('Encrypted archive is truncated or invalid.');
  }
  const magic = buf.subarray(0, ENVELOPE_MAGIC.length);
  if (!magic.equals(ENVELOPE_MAGIC)) {
    throw new Error('Invalid archive magic header (expected OCFBK1).');
  }

  const headerLen = buf.readUInt32BE(ENVELOPE_MAGIC.length);
  if (headerLen <= 0 || headerLen > 64 * 1024) {
    throw new Error('Invalid encrypted header length.');
  }

  const headerEnd = minHeaderOffset + headerLen;
  const tagEnd = headerEnd + AUTH_TAG_BYTES;
  if (buf.length < tagEnd) {
    throw new Error('Encrypted archive header or auth tag is truncated.');
  }

  const headerBytes = buf.subarray(minHeaderOffset, headerEnd);
  let header;
  try {
    header = JSON.parse(headerBytes.toString('utf8'));
  } catch {
    throw new Error('Encrypted archive header JSON is corrupted.');
  }

  if (header.alg !== 'aes-256-gcm' || header.v !== 1) {
    throw new Error(`Unsupported archive encryption format: v=${header.v}, alg=${header.alg}`);
  }

  const keyHex = resolveDecryptionKeyHex(header.keyId, encryptionConfig);
  const key = parseKeyHex(keyHex, `key[${header.keyId}]`);
  const iv = Buffer.from(String(header.ivB64 || ''), 'base64');
  if (iv.length !== IV_BYTES) {
    throw new Error('Invalid IV length in encrypted archive header.');
  }

  const authTag = buf.subarray(headerEnd, tagEnd);
  const ciphertext = buf.subarray(tagEnd);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(headerBytes);
  decipher.setAuthTag(authTag);

  let compressed;
  try {
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    const err = new Error('Archive integrity check failed: authentication tag mismatch or wrong key.');
    err.code = 'INTEGRITY_CHECK_FAILED';
    throw err;
  }

  const plain = header.compression === 'gzip' ? zlib.gunzipSync(compressed) : compressed;
  const actualSha = sha256Hex(plain);
  if (header.plaintextSha256 && actualSha !== header.plaintextSha256) {
    const err = new Error('Archive integrity check failed: plaintext SHA-256 mismatch.');
    err.code = 'CHECKSUM_MISMATCH';
    throw err;
  }
  if (Number.isFinite(header.plaintextBytes) && plain.length !== header.plaintextBytes) {
    const err = new Error('Archive integrity check failed: plaintext byte length mismatch.');
    err.code = 'SIZE_MISMATCH';
    throw err;
  }

  return { plain, header, sha256: actualSha };
}

function generateEncryptionKeyHex() {
  return crypto.randomBytes(32).toString('hex');
}

module.exports = {
  ENVELOPE_MAGIC,
  sha256Hex,
  md5Hex,
  parseKeyHex,
  keyFingerprint,
  encryptBuffer,
  decryptBuffer,
  generateEncryptionKeyHex
};

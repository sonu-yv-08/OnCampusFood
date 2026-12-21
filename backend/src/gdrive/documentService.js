'use strict';

const crypto = require('crypto');
const { encryptBuffer, decryptBuffer, sha256Hex } = require('./cryptoService');
const { sanitizeLogText } = require('./redactor');

const ALLOWED_DOC_TYPES = new Set([
  'seller_agreement',
  'verification_doc',
  'fssai_certificate',
  'identity_proof',
  'other_business_doc'
]);

const ALLOWED_MIME_TYPES = new Map([
  ['application/pdf', 'pdf'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp']
]);

const ALLOWED_VERIFICATION_STATUSES = new Set(['pending', 'verified', 'rejected', 'expired']);

function detectMagicMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // PDF: %PDF-
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46 && buffer[4] === 0x2d) {
    return 'application/pdf';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function sanitizeFilename(raw, fallbackExt = 'bin') {
  const base = String(raw || 'document')
    .replace(/[/\\:\x00-\x1f*?"<>|]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim()
    .slice(0, 120);
  if (!base) return `document.${fallbackExt}`;
  return base;
}

class DocumentService {
  constructor({ config, driveClient, logStore, appwrite = null } = {}) {
    this.config = config;
    this.driveClient = driveClient;
    this.logStore = logStore;
    this.appwrite = appwrite;
  }

  validateUpload({ buffer, declaredMime, docType, sellerId }) {
    if (!sellerId || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(String(sellerId).trim())) {
      const err = new Error('Valid sellerId is required.');
      err.status = 400;
      throw err;
    }
    const cleanDocType = String(docType || '').trim().toLowerCase();
    if (!ALLOWED_DOC_TYPES.has(cleanDocType)) {
      const err = new Error(`Invalid docType. Allowed: ${Array.from(ALLOWED_DOC_TYPES).join(', ')}`);
      err.status = 400;
      throw err;
    }
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      const err = new Error('Document file is empty.');
      err.status = 400;
      throw err;
    }
    if (buffer.length > this.config.maxSellerDocBytes) {
      const err = new Error(`Document exceeds maximum allowed size (${Math.round(this.config.maxSellerDocBytes / 1024 / 1024)} MB).`);
      err.status = 413;
      throw err;
    }

    const detectedMime = detectMagicMime(buffer);
    if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
      const err = new Error('Unsupported or invalid file content. Only real PDF, JPEG, PNG, and WebP documents are allowed.');
      err.status = 400;
      throw err;
    }
    if (declaredMime && declaredMime !== 'application/octet-stream' && declaredMime !== detectedMime) {
      // Allow image/jpg alias
      const aliasOk = declaredMime === 'image/jpg' && detectedMime === 'image/jpeg';
      if (!aliasOk) {
        const err = new Error(`MIME mismatch: declared ${sanitizeLogText(declaredMime, 40)} does not match file signature ${detectedMime}.`);
        err.status = 400;
        throw err;
      }
    }
    return { cleanDocType, detectedMime, ext: ALLOWED_MIME_TYPES.get(detectedMime) };
  }

  async uploadSellerDocument({ sellerId, sellerShopName = '', docType, originalFilename, declaredMime, buffer, notes = '', uploadedBy = 'admin' }) {
    const { cleanDocType, detectedMime, ext } = this.validateUpload({
      buffer,
      declaredMime,
      docType,
      sellerId
    });

    if (!this.config.encryption.keyValid) {
      const err = new Error('BACKUP_ENCRYPTION_KEY must be configured before storing private seller documents.');
      err.code = 'ENCRYPTION_KEY_INVALID';
      err.status = 500;
      throw err;
    }

    const safeSellerId = String(sellerId).trim();
    const safeOrig = sanitizeFilename(originalFilename, ext);
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const docId = `sdoc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const driveName = `${safeSellerId}_${cleanDocType}_${ts}.ocfdoc`;

    // Encrypt at rest before leaving backend memory
    const encrypted = encryptBuffer(buffer, this.config.encryption, {
      type: `seller_doc_${cleanDocType}`,
      label: safeOrig
    });

    const upload = await this.driveClient.uploadPrivateFile({
      folderKey: 'sellerDocuments',
      name: driveName,
      mimeType: 'application/octet-stream',
      buffer: encrypted.envelope,
      appProperties: {
        ocfDocId: docId,
        ocfSellerId: safeSellerId,
        ocfDocType: cleanDocType,
        ocfKeyId: this.config.encryption.keyId
      }
    });

    const meta = await this.logStore.saveSellerDocumentMeta({
      id: docId,
      sellerId: safeSellerId,
      sellerShopName: sanitizeLogText(sellerShopName, 120),
      docType: cleanDocType,
      originalFilename: safeOrig,
      mimeType: detectedMime,
      driveFileId: upload.fileId,
      sizeBytes: buffer.length,
      encryptedBytes: encrypted.encryptedBytes,
      sha256: encrypted.plaintextSha256,
      keyId: this.config.encryption.keyId,
      encrypted: true,
      verificationStatus: 'pending',
      notes: sanitizeLogText(notes, 300),
      uploadedBy: String(uploadedBy || 'admin').slice(0, 100),
      createdAt: Date.now()
    });

    return { document: meta.record, driveFileId: upload.fileId, persisted: meta.persisted, mode: meta.mode };
  }

  async listSellerDocuments({ sellerId = '' } = {}) {
    const res = await this.logStore.listSellerDocuments(200);
    const items = sellerId
      ? res.items.filter((d) => String(d.sellerId || '') === String(sellerId).trim())
      : res.items;
    return { mode: res.mode, items };
  }

  async downloadSellerDocument(docId) {
    const meta = await this.logStore.getSellerDocumentMeta(docId);
    if (!meta || !meta.driveFileId) {
      const err = new Error('Seller document not found.');
      err.status = 404;
      throw err;
    }

    const { buffer } = await this.driveClient.downloadPrivateFile(meta.driveFileId, ['sellerDocuments']);
    let plainBuffer = buffer;
    if (meta.encrypted) {
      const dec = decryptBuffer(buffer, this.config.encryption);
      plainBuffer = dec.plain;
      if (meta.sha256 && sha256Hex(plainBuffer) !== meta.sha256) {
        const err = new Error('Document integrity verification failed.');
        err.code = 'CHECKSUM_MISMATCH';
        err.status = 500;
        throw err;
      }
    }

    return {
      meta,
      buffer: plainBuffer,
      filename: sanitizeFilename(meta.originalFilename, 'bin'),
      mimeType: meta.mimeType || 'application/octet-stream'
    };
  }

  async updateVerificationStatus(docId, status, notes = undefined) {
    const cleanStatus = String(status || '').trim().toLowerCase();
    if (!ALLOWED_VERIFICATION_STATUSES.has(cleanStatus)) {
      const err = new Error(`Invalid status. Allowed: ${Array.from(ALLOWED_VERIFICATION_STATUSES).join(', ')}`);
      err.status = 400;
      throw err;
    }
    const existing = await this.logStore.getSellerDocumentMeta(docId);
    if (!existing) {
      const err = new Error('Seller document not found.');
      err.status = 404;
      throw err;
    }
    const updates = { verificationStatus: cleanStatus };
    if (notes !== undefined) updates.notes = sanitizeLogText(notes, 300);
    return this.logStore.updateSellerDocumentMeta(docId, updates);
  }

  async deleteSellerDocument(docId) {
    const existing = await this.logStore.getSellerDocumentMeta(docId);
    if (!existing) {
      const err = new Error('Seller document not found.');
      err.status = 404;
      throw err;
    }
    if (existing.driveFileId) {
      await this.driveClient.deletePrivateFile(existing.driveFileId, ['sellerDocuments']);
    }
    return this.logStore.deleteSellerDocumentMeta(docId);
  }
}

module.exports = {
  DocumentService,
  ALLOWED_DOC_TYPES,
  ALLOWED_VERIFICATION_STATUSES,
  detectMagicMime,
  sanitizeFilename
};

'use strict';

const crypto = require('crypto');
const { maskEmail, sanitizeLogText, redactObject } = require('./redactor');

function makeId(prefix = 'log') {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function isMissingTableError(err) {
  const code = Number(err?.code || err?.status || 0);
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 404 ||
    code === 401 ||
    code === 403 ||
    msg.includes('could not be found') ||
    msg.includes('table_not_found') ||
    msg.includes('collection_not_found') ||
    msg.includes('missing scope')
  );
}

/**
 * Persists backup logs, audit logs, redacted system error logs, seller documents,
 * and settlements into additive Appwrite tables when provisioned; degrades safely
 * to bounded in-memory ring buffers so existing functionality never breaks.
 */
class OpsLogStore {
  constructor({ appwrite = null, tablesConfig = {} } = {}) {
    this.appwrite = appwrite;
    this.tables = {
      backupLogs: tablesConfig.backupLogs || 'backup_logs',
      auditLogs: tablesConfig.auditLogs || 'audit_logs',
      systemErrorLogs: tablesConfig.systemErrorLogs || 'system_error_logs',
      sellerDocuments: tablesConfig.sellerDocuments || 'seller_documents',
      settlements: tablesConfig.settlements || 'settlements'
    };
    this._memory = {
      backupLogs: [],
      auditLogs: [],
      systemErrorLogs: [],
      sellerDocuments: [],
      settlements: []
    };
    this._tableAvailable = new Map(); // tableName -> { ok, checkedAt }
  }

  _pushMemory(bucket, record, cap = 300) {
    const arr = this._memory[bucket];
    if (!arr) return;
    arr.unshift(record);
    if (arr.length > cap) arr.length = cap;
  }

  async _tryCreate(bucket, tableId, data, rowId = null) {
    if (!this.appwrite?.createRow) {
      return { persisted: false, mode: 'memory_fallback' };
    }
    const cached = this._tableAvailable.get(tableId);
    if (cached && !cached.ok && Date.now() - cached.checkedAt < 5 * 60 * 1000) {
      return { persisted: false, mode: 'memory_fallback' };
    }
    try {
      const created = await this.appwrite.createRow(tableId, data, rowId || undefined);
      this._tableAvailable.set(tableId, { ok: true, checkedAt: Date.now() });
      return { persisted: true, mode: 'appwrite', row: created };
    } catch (err) {
      if (isMissingTableError(err)) {
        this._tableAvailable.set(tableId, { ok: false, checkedAt: Date.now() });
        return { persisted: false, mode: 'memory_fallback' };
      }
      console.warn(`[OpsLogStore] Failed writing to ${tableId}: ${sanitizeLogText(err?.message, 160)}`);
      return { persisted: false, mode: 'memory_fallback' };
    }
  }

  async _tryList(bucket, tableId, limit = 50, sortField = 'createdAt') {
    if (!this.appwrite?.listRows) {
      return { mode: 'memory_fallback', items: this._memory[bucket].slice(0, limit) };
    }
    const cached = this._tableAvailable.get(tableId);
    if (cached && !cached.ok && Date.now() - cached.checkedAt < 5 * 60 * 1000) {
      return { mode: 'memory_fallback', items: this._memory[bucket].slice(0, limit) };
    }
    try {
      const queries = [];
      if (this.appwrite.sdk?.Query) {
        queries.push(this.appwrite.sdk.Query.orderDesc(sortField));
        queries.push(this.appwrite.sdk.Query.limit(Math.min(100, Math.max(1, limit))));
      }
      const rows = await this.appwrite.listRows(tableId, queries);
      this._tableAvailable.set(tableId, { ok: true, checkedAt: Date.now() });
      return { mode: 'appwrite', items: rows };
    } catch (err) {
      if (isMissingTableError(err)) {
        this._tableAvailable.set(tableId, { ok: false, checkedAt: Date.now() });
        return { mode: 'memory_fallback', items: this._memory[bucket].slice(0, limit) };
      }
      return { mode: 'memory_fallback', items: this._memory[bucket].slice(0, limit) };
    }
  }

  async recordBackupLog(entry) {
    const record = {
      id: entry.id || makeId('bkp'),
      backupType: String(entry.backupType || 'manual').slice(0, 32),
      status: String(entry.status || 'unknown').slice(0, 32),
      filename: String(entry.filename || '').slice(0, 200),
      driveFileId: String(entry.driveFileId || '').slice(0, 128),
      manifestFileId: String(entry.manifestFileId || '').slice(0, 128),
      sizeBytes: Math.max(0, Number(entry.sizeBytes) || 0),
      plaintextBytes: Math.max(0, Number(entry.plaintextBytes) || 0),
      sha256: String(entry.sha256 || '').slice(0, 128),
      keyId: String(entry.keyId || '').slice(0, 32),
      tableCount: Math.max(0, Number(entry.tableCount) || 0),
      rowCount: Math.max(0, Number(entry.rowCount) || 0),
      durationMs: Math.max(0, Number(entry.durationMs) || 0),
      verified: Boolean(entry.verified),
      triggeredBy: String(entry.triggeredBy || 'system').slice(0, 120),
      errorMessage: sanitizeLogText(entry.errorMessage || '', 400),
      warningsJson: JSON.stringify(Array.isArray(entry.warnings) ? entry.warnings.slice(0, 15) : []).slice(0, 1500),
      createdAt: Number(entry.createdAt) || Date.now()
    };
    this._pushMemory('backupLogs', record, 200);
    const { persisted, mode } = await this._tryCreate('backupLogs', this.tables.backupLogs, {
      backupType: record.backupType,
      status: record.status,
      filename: record.filename,
      driveFileId: record.driveFileId,
      manifestFileId: record.manifestFileId,
      sizeBytes: record.sizeBytes,
      plaintextBytes: record.plaintextBytes,
      sha256: record.sha256,
      keyId: record.keyId,
      tableCount: record.tableCount,
      rowCount: record.rowCount,
      durationMs: record.durationMs,
      verified: record.verified,
      triggeredBy: record.triggeredBy,
      errorMessage: record.errorMessage,
      warningsJson: record.warningsJson,
      createdAt: record.createdAt
    }, record.id);
    return { record, persisted, mode };
  }

  async listBackupLogs(limit = 50) {
    const res = await this._tryList('backupLogs', this.tables.backupLogs, limit, 'createdAt');
    return {
      mode: res.mode,
      items: res.items.map((item) => {
        let warnings = [];
        try { warnings = item.warningsJson ? JSON.parse(item.warningsJson) : (item.warnings || []); } catch {}
        return { ...item, warnings };
      })
    };
  }

  async recordAudit(entry) {
    const safeDetails = redactObject(entry.details || {});
    const ipRaw = String(entry.ip || '').trim();
    const ipHash = ipRaw
      ? crypto.createHash('sha256').update(ipRaw).digest('hex').slice(0, 16)
      : '';

    const record = {
      id: makeId('aud'),
      actorId: String(entry.actorId || 'system').slice(0, 100),
      actorEmailMasked: maskEmail(entry.actorEmail || '') || String(entry.actorEmailMasked || 'system').slice(0, 120),
      action: String(entry.action || 'unknown').slice(0, 80),
      resourceType: String(entry.resourceType || '').slice(0, 60),
      resourceId: String(entry.resourceId || '').slice(0, 128),
      status: String(entry.status || 'ok').slice(0, 32),
      detailsJson: JSON.stringify(safeDetails).slice(0, 2000),
      ipHash,
      createdAt: Date.now()
    };
    this._pushMemory('auditLogs', record, 500);
    const { persisted, mode } = await this._tryCreate('auditLogs', this.tables.auditLogs, {
      actorId: record.actorId,
      actorEmailMasked: record.actorEmailMasked,
      action: record.action,
      resourceType: record.resourceType,
      resourceId: record.resourceId,
      status: record.status,
      detailsJson: record.detailsJson,
      ipHash: record.ipHash,
      createdAt: record.createdAt
    }, record.id);
    return { record, persisted, mode };
  }

  async listAuditLogs(limit = 100) {
    return this._tryList('auditLogs', this.tables.auditLogs, limit, 'createdAt');
  }

  async recordSystemError(entry) {
    const record = {
      id: makeId('err'),
      category: String(entry.category || 'backend_error').slice(0, 50),
      severity: String(entry.severity || 'error').slice(0, 20),
      method: String(entry.method || '').slice(0, 12),
      route: sanitizeLogText(entry.route || '', 180),
      statusCode: Number(entry.statusCode) || 0,
      errorCode: sanitizeLogText(entry.errorCode || '', 80),
      message: sanitizeLogText(entry.message || 'Error', 400),
      createdAt: Date.now()
    };
    this._pushMemory('systemErrorLogs', record, 500);
    const { persisted, mode } = await this._tryCreate('systemErrorLogs', this.tables.systemErrorLogs, {
      category: record.category,
      severity: record.severity,
      method: record.method,
      route: record.route,
      statusCode: record.statusCode,
      errorCode: record.errorCode,
      message: record.message,
      createdAt: record.createdAt
    }, record.id);
    return { record, persisted, mode };
  }

  async listSystemErrors(limit = 200) {
    return this._tryList('systemErrorLogs', this.tables.systemErrorLogs, limit, 'createdAt');
  }

  async saveSellerDocumentMeta(doc) {
    const record = {
      id: doc.id || makeId('doc'),
      sellerId: String(doc.sellerId || '').slice(0, 100),
      sellerShopName: String(doc.sellerShopName || '').slice(0, 150),
      docType: String(doc.docType || 'other').slice(0, 40),
      originalFilename: sanitizeLogText(doc.originalFilename || 'document', 180),
      mimeType: String(doc.mimeType || 'application/octet-stream').slice(0, 100),
      driveFileId: String(doc.driveFileId || '').slice(0, 128),
      sizeBytes: Math.max(0, Number(doc.sizeBytes) || 0),
      encryptedBytes: Math.max(0, Number(doc.encryptedBytes) || 0),
      sha256: String(doc.sha256 || '').slice(0, 128),
      keyId: String(doc.keyId || '').slice(0, 32),
      encrypted: Boolean(doc.encrypted),
      verificationStatus: String(doc.verificationStatus || 'pending').slice(0, 32),
      notes: sanitizeLogText(doc.notes || '', 300),
      uploadedBy: String(doc.uploadedBy || '').slice(0, 100),
      createdAt: Number(doc.createdAt) || Date.now()
    };
    this._pushMemory('sellerDocuments', record, 500);
    const { persisted, mode } = await this._tryCreate('sellerDocuments', this.tables.sellerDocuments, {
      sellerId: record.sellerId,
      sellerShopName: record.sellerShopName,
      docType: record.docType,
      originalFilename: record.originalFilename,
      mimeType: record.mimeType,
      driveFileId: record.driveFileId,
      sizeBytes: record.sizeBytes,
      encryptedBytes: record.encryptedBytes,
      sha256: record.sha256,
      keyId: record.keyId,
      encrypted: record.encrypted,
      verificationStatus: record.verificationStatus,
      notes: record.notes,
      uploadedBy: record.uploadedBy,
      createdAt: record.createdAt
    }, record.id);
    return { record, persisted, mode };
  }

  async listSellerDocuments(limit = 200) {
    return this._tryList('sellerDocuments', this.tables.sellerDocuments, limit, 'createdAt');
  }

  async getSellerDocumentMeta(docId) {
    const cleanId = String(docId || '').trim();
    if (!cleanId) return null;
    if (this.appwrite?.getRow) {
      try {
        const row = await this.appwrite.getRow(this.tables.sellerDocuments, cleanId);
        if (row) return row;
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }
    return this._memory.sellerDocuments.find((d) => d.id === cleanId || d._id === cleanId) || null;
  }

  async updateSellerDocumentMeta(docId, updates) {
    const cleanId = String(docId || '').trim();
    const mem = this._memory.sellerDocuments.find((d) => d.id === cleanId || d._id === cleanId);
    if (mem) Object.assign(mem, updates);
    if (this.appwrite?.updateRow) {
      try {
        const row = await this.appwrite.updateRow(this.tables.sellerDocuments, cleanId, updates);
        return { updated: true, mode: 'appwrite', row };
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }
    return { updated: Boolean(mem), mode: 'memory_fallback', row: mem || null };
  }

  async deleteSellerDocumentMeta(docId) {
    const cleanId = String(docId || '').trim();
    this._memory.sellerDocuments = this._memory.sellerDocuments.filter(
      (d) => d.id !== cleanId && d._id !== cleanId
    );
    if (this.appwrite?.deleteRow) {
      try {
        await this.appwrite.deleteRow(this.tables.sellerDocuments, cleanId);
        return { deleted: true, mode: 'appwrite' };
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }
    return { deleted: true, mode: 'memory_fallback' };
  }

  async recordSettlement(entry) {
    const record = {
      id: entry.id || makeId('stl'),
      orderId: String(entry.orderId || '').slice(0, 120),
      sellerId: String(entry.sellerId || '').slice(0, 120),
      utrNumber: String(entry.utrNumber || '').slice(0, 40),
      grossAmount: Math.max(0, Number(entry.grossAmount) || 0),
      commissionAmount: Math.max(0, Number(entry.commissionAmount) || 0),
      netPayoutAmount: Math.max(0, Number(entry.netPayoutAmount) || 0),
      settlementRef: sanitizeLogText(entry.settlementRef || '', 120),
      status: String(entry.status || 'settled').slice(0, 32),
      settledBy: String(entry.settledBy || '').slice(0, 100),
      notes: sanitizeLogText(entry.notes || '', 300),
      createdAt: Number(entry.createdAt) || Date.now()
    };
    this._pushMemory('settlements', record, 1000);
    const { persisted, mode } = await this._tryCreate('settlements', this.tables.settlements, {
      orderId: record.orderId,
      sellerId: record.sellerId,
      utrNumber: record.utrNumber,
      grossAmount: record.grossAmount,
      commissionAmount: record.commissionAmount,
      netPayoutAmount: record.netPayoutAmount,
      settlementRef: record.settlementRef,
      status: record.status,
      settledBy: record.settledBy,
      notes: record.notes,
      createdAt: record.createdAt
    }, record.id);
    return { record, persisted, mode };
  }

  async listSettlements(limit = 500) {
    return this._tryList('settlements', this.tables.settlements, limit, 'createdAt');
  }
}

module.exports = { OpsLogStore, isMissingTableError };

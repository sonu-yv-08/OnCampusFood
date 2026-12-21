'use strict';

const { sha256Hex, encryptBuffer, decryptBuffer, keyFingerprint } = require('./cryptoService');
const { sanitizeLogText } = require('./redactor');

const ESSENTIAL_FALLBACK_TABLES = [
  'users',
  'food_items',
  'orders',
  'admin_seller_chats',
  'backup_logs',
  'audit_logs',
  'system_error_logs',
  'seller_documents',
  'settlements'
];

function formatTimestampForFilename(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    'T',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
    'Z'
  ].join('');
}

function sanitizeSafeUserRecord(u) {
  // Never export raw password hashes, MFA secrets, recovery codes, or session tokens.
  // Appwrite Auth cloning requires native Appwrite Migrations / Pro Backups.
  return {
    $id: u.$id,
    name: u.name || '',
    email: u.email || '',
    emailVerification: Boolean(u.emailVerification),
    phone: u.phone || '',
    phoneVerification: Boolean(u.phoneVerification),
    status: Boolean(u.status),
    labels: Array.isArray(u.labels) ? u.labels : [],
    prefs: u.prefs && typeof u.prefs === 'object' ? u.prefs : {},
    registration: u.registration || u.$createdAt || null,
    accessedAt: u.accessedAt || null,
    $createdAt: u.$createdAt || null,
    $updatedAt: u.$updatedAt || null
  };
}

class BackupService {
  constructor({ config, driveClient, logStore, appwrite = null, nativeBackupsApi = null, usersApi = null, storageApi = null } = {}) {
    this.config = config;
    this.driveClient = driveClient;
    this.logStore = logStore;
    this.appwrite = appwrite;
    this.nativeBackupsApi = nativeBackupsApi;
    this.usersApi = usersApi;
    this.storageApi = storageApi;
    this._runningJob = null;
  }

  isBackupRunning() {
    return Boolean(this._runningJob);
  }

  getRunningJobInfo() {
    return this._runningJob ? { ...this._runningJob } : null;
  }

  async _discoverTables(databaseId, warnings) {
    const tablesDB = this.appwrite?.tablesDB;
    const Query = this.appwrite?.sdk?.Query;
    if (tablesDB && typeof tablesDB.listTables === 'function') {
      try {
        const discovered = [];
        let cursor = '';
        for (let page = 0; page < 20; page++) {
          const queries = [];
          if (Query) {
            queries.push(Query.limit(100));
            if (cursor) queries.push(Query.cursorAfter(cursor));
          }
          const res = await tablesDB.listTables({ databaseId, queries, total: true });
          const batch = Array.isArray(res?.tables) ? res.tables : [];
          for (const t of batch) {
            if (t?.$id) discovered.push(t);
          }
          if (batch.length < 100) break;
          const lastId = batch[batch.length - 1]?.$id || '';
          if (!lastId || lastId === cursor) break;
          cursor = lastId;
        }
        return { mode: 'dynamic_tablesdb', tables: discovered };
      } catch (err) {
        warnings.push(
          `Dynamic listTables unavailable (${sanitizeLogText(err?.message, 120)}); used configured fallback table list.`
        );
      }
    }

    const known = new Set([
      ...Object.values(this.appwrite?.TABLES || {}),
      ...Object.values(this.config?.tables || {}),
      ...ESSENTIAL_FALLBACK_TABLES
    ].filter(Boolean));

    return {
      mode: 'configured_fallback',
      tables: Array.from(known).map((id) => ({ $id: id, name: id }))
    };
  }

  async _exportTableSchema(databaseId, tableId, warnings) {
    const tablesDB = this.appwrite?.tablesDB;
    if (!tablesDB) return { columns: [], indexes: [] };
    let columns = [];
    let indexes = [];
    try {
      if (typeof tablesDB.listColumns === 'function') {
        const res = await tablesDB.listColumns({ databaseId, tableId });
        columns = Array.isArray(res?.columns) ? res.columns : [];
      }
    } catch (err) {
      warnings.push(`Schema columns skipped for "${tableId}": ${sanitizeLogText(err?.message, 100)}`);
    }
    try {
      if (typeof tablesDB.listIndexes === 'function') {
        const res = await tablesDB.listIndexes({ databaseId, tableId });
        indexes = Array.isArray(res?.indexes) ? res.indexes : [];
      }
    } catch (err) {
      warnings.push(`Schema indexes skipped for "${tableId}": ${sanitizeLogText(err?.message, 100)}`);
    }
    return { columns, indexes };
  }

  /**
   * Uncapped cursor-paginated export preserving all Appwrite system fields ($id, $createdAt, $updatedAt, $permissions).
   */
  async _exportTableRowsUncapped(databaseId, tableId) {
    const tablesDB = this.appwrite?.tablesDB;
    const Query = this.appwrite?.sdk?.Query;
    if (!tablesDB || typeof tablesDB.listRows !== 'function') {
      throw new Error('Appwrite TablesDB client is not available for export.');
    }

    const PAGE_SIZE = 100;
    const rows = [];
    const seenIds = new Set();
    let cursor = '';
    let reportedTotal = null;

    while (true) {
      const queries = [];
      if (Query) {
        queries.push(Query.limit(PAGE_SIZE));
        if (cursor) queries.push(Query.cursorAfter(cursor));
      }
      const res = await tablesDB.listRows({
        databaseId,
        tableId,
        queries,
        total: true
      });

      if (reportedTotal === null && Number.isFinite(Number(res?.total))) {
        reportedTotal = Number(res.total);
      }

      const batch = Array.isArray(res?.rows) ? res.rows : [];
      for (const row of batch) {
        const rid = String(row?.$id || '').trim();
        if (rid && seenIds.has(rid)) continue;
        if (rid) seenIds.add(rid);
        rows.push(row);
      }

      if (batch.length < PAGE_SIZE) break;
      const lastId = String(batch[batch.length - 1]?.$id || '').trim();
      if (!lastId || lastId === cursor) break;
      cursor = lastId;
    }

    const totalMismatch = reportedTotal !== null && rows.length !== reportedTotal;
    return {
      rows,
      reportedTotal,
      fetchedCount: rows.length,
      totalMismatch,
      sha256: sha256Hex(Buffer.from(JSON.stringify(rows), 'utf8'))
    };
  }

  async _exportUsersMetadata(warnings) {
    const usersApi = this.usersApi;
    const Query = this.appwrite?.sdk?.Query;
    if (!usersApi || typeof usersApi.list !== 'function') {
      return { available: false, count: 0, users: [] };
    }

    try {
      const users = [];
      let cursor = '';
      while (true) {
        const queries = [];
        if (Query) {
          queries.push(Query.limit(100));
          if (cursor) queries.push(Query.cursorAfter(cursor));
        }
        const res = await usersApi.list({ queries, total: true });
        const batch = Array.isArray(res?.users) ? res.users : [];
        for (const u of batch) {
          users.push(sanitizeSafeUserRecord(u));
        }
        if (batch.length < 100) break;
        const lastId = String(batch[batch.length - 1]?.$id || '').trim();
        if (!lastId || lastId === cursor) break;
        cursor = lastId;
      }
      warnings.push(
        'Appwrite Auth Users export contains safe metadata only (no password hashes/MFA secrets/sessions). Full Auth cloning requires Appwrite native Backups (Pro/Enterprise) or Appwrite Migrations.'
      );
      return { available: true, count: users.length, users };
    } catch (err) {
      warnings.push(`Appwrite Auth Users export skipped: ${sanitizeLogText(err?.message, 120)}`);
      return { available: false, count: 0, users: [] };
    }
  }

  async _exportStorageInventory(warnings) {
    const storageApi = this.storageApi;
    const Query = this.appwrite?.sdk?.Query;
    if (!storageApi || typeof storageApi.listBuckets !== 'function') {
      return { available: false, buckets: [], filesCount: 0, includedBinaries: false };
    }

    const bucketsOut = [];
    let filesCount = 0;
    let totalBinaryBytes = 0;
    const maxArchiveBytes = this.config.maxTotalArchiveMb * 1024 * 1024;

    try {
      const bucketRes = await storageApi.listBuckets();
      const buckets = Array.isArray(bucketRes?.buckets) ? bucketRes.buckets : [];

      for (const bucket of buckets) {
        const files = [];
        let cursor = '';
        while (true) {
          const queries = [];
          if (Query) {
            queries.push(Query.limit(100));
            if (cursor) queries.push(Query.cursorAfter(cursor));
          }
          const fileRes = await storageApi.listFiles({ bucketId: bucket.$id, queries, total: true });
          const batch = Array.isArray(fileRes?.files) ? fileRes.files : [];
          for (const f of batch) {
            const entry = {
              $id: f.$id,
              name: f.name,
              mimeType: f.mimeType,
              sizeOriginal: Number(f.sizeOriginal) || 0,
              signature: f.signature || '',
              $permissions: f.$permissions || [],
              $createdAt: f.$createdAt || null,
              $updatedAt: f.$updatedAt || null
            };
            if (
              this.config.includeStorageFiles &&
              entry.sizeOriginal > 0 &&
              entry.sizeOriginal <= this.config.maxStorageFileBytes &&
              totalBinaryBytes + entry.sizeOriginal <= maxArchiveBytes &&
              typeof storageApi.getFileDownload === 'function'
            ) {
              try {
                const raw = await storageApi.getFileDownload({ bucketId: bucket.$id, fileId: f.$id });
                const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
                entry.contentBase64 = buf.toString('base64');
                entry.sha256 = sha256Hex(buf);
                totalBinaryBytes += buf.length;
              } catch (dlErr) {
                warnings.push(`Skipped storage binary ${bucket.$id}/${f.$id}: ${sanitizeLogText(dlErr?.message, 90)}`);
              }
            }
            files.push(entry);
            filesCount += 1;
          }
          if (batch.length < 100) break;
          const lastId = String(batch[batch.length - 1]?.$id || '').trim();
          if (!lastId || lastId === cursor) break;
          cursor = lastId;
        }
        bucketsOut.push({
          $id: bucket.$id,
          name: bucket.name,
          $permissions: bucket.$permissions || [],
          fileSecurity: Boolean(bucket.fileSecurity),
          enabled: Boolean(bucket.enabled),
          maximumFileSize: bucket.maximumFileSize || null,
          allowedFileExtensions: bucket.allowedFileExtensions || [],
          files
        });
      }

      return {
        available: true,
        buckets: bucketsOut,
        filesCount,
        includedBinaries: this.config.includeStorageFiles,
        binaryBytes: totalBinaryBytes
      };
    } catch (err) {
      warnings.push(`Appwrite Storage inventory skipped: ${sanitizeLogText(err?.message, 120)}`);
      return { available: false, buckets: [], filesCount: 0, includedBinaries: false };
    }
  }

  async _applyRetention(folderKey, maxAgeMs) {
    try {
      const files = await this.driveClient.listFolderFiles(folderKey, { pageSize: 100 });
      // Filter only backup envelopes & manifests managed by this app
      const archiveFiles = files.filter(
        (f) => f?.name?.endsWith('.ocfbk') && f?.appProperties?.ocfManaged === 'true'
      );
      if (archiveFiles.length <= 1) return { deleted: 0, kept: archiveFiles.length };

      // Sort newest first; NEVER delete index 0 (newest remaining archive)
      archiveFiles.sort((a, b) => Date.parse(b.createdTime || 0) - Date.parse(a.createdTime || 0));
      const cutoffMs = Date.now() - maxAgeMs;
      let deleted = 0;

      const byBaseName = new Map();
      for (const f of files) {
        if (f?.name?.endsWith('.manifest.json')) {
          byBaseName.set(f.name.replace(/\.manifest\.json$/, ''), f);
        }
      }

      for (let i = 1; i < archiveFiles.length; i++) {
        const file = archiveFiles[i];
        const createdMs = Date.parse(file.createdTime || 0);
        if (!createdMs || createdMs >= cutoffMs) continue;

        await this.driveClient.deletePrivateFile(file.id, [folderKey]);
        deleted += 1;

        const base = file.name.replace(/\.ocfbk$/, '');
        const sidecar = byBaseName.get(base);
        if (sidecar?.id) {
          await this.driveClient.deletePrivateFile(sidecar.id, [folderKey]).catch(() => {});
        }
      }
      return { deleted, kept: archiveFiles.length - deleted };
    } catch (err) {
      console.warn(`[BackupService] Retention cleanup warning (${folderKey}): ${sanitizeLogText(err?.message, 160)}`);
      return { deleted: 0, error: sanitizeLogText(err?.message, 160) };
    }
  }

  /**
   * Executes a full verified, encrypted logical backup of Appwrite TablesDB + safe Users metadata + Storage inventory.
   * Rejects duplicate concurrent jobs and refuses upload unless the dedicated Google account is approved.
   */
  async runBackup({ backupType = 'manual', triggeredBy = 'admin', dryRun = false } = {}) {
    const allowedTypes = new Set(['daily', 'weekly', 'manual']);
    const normalizedType = allowedTypes.has(backupType) ? backupType : 'manual';

    if (this._runningJob) {
      const err = new Error(`A backup job (${this._runningJob.backupType}) is already running since ${this._runningJob.startedAt}.`);
      err.code = 'BACKUP_ALREADY_RUNNING';
      err.status = 409;
      throw err;
    }

    const startedMs = Date.now();
    const startedDate = new Date(startedMs);
    this._runningJob = {
      backupType: normalizedType,
      startedAt: startedDate.toISOString(),
      triggeredBy: String(triggeredBy || 'admin').slice(0, 80)
    };

    const warnings = [];
    const databaseId = this.appwrite?.DATABASE_ID || 'oncampusfood_DB';

    try {
      // Fail closed if encryption key is missing or invalid
      if (!this.config.encryption.keyValid) {
        const err = new Error('BACKUP_ENCRYPTION_KEY is missing or invalid (requires 64-hex chars for AES-256-GCM).');
        err.code = 'ENCRYPTION_KEY_INVALID';
        err.status = 500;
        throw err;
      }

      // Enforce dedicated Google account verification & explicit upload approval before exporting if uploading
      if (!dryRun) {
        await this.driveClient.assertUploadAllowed();
      }

      const discovery = await this._discoverTables(databaseId, warnings);
      const schema = {};
      const data = {};
      const tableCounts = {};
      const perTableSha256 = {};
      let totalRows = 0;

      for (const table of discovery.tables) {
        const tableId = String(table.$id || '').trim();
        if (!tableId) continue;

        try {
          const tableSchema = await this._exportTableSchema(databaseId, tableId, warnings);
          const exported = await this._exportTableRowsUncapped(databaseId, tableId);
          schema[tableId] = {
            $id: tableId,
            name: table.name || tableId,
            $permissions: table.$permissions || [],
            rowSecurity: Boolean(table.rowSecurity),
            enabled: table.enabled !== false,
            columns: tableSchema.columns,
            indexes: tableSchema.indexes
          };
          data[tableId] = exported.rows;
          tableCounts[tableId] = exported.fetchedCount;
          perTableSha256[tableId] = exported.sha256;
          totalRows += exported.fetchedCount;

          if (exported.totalMismatch) {
            warnings.push(
              `Row count mismatch on "${tableId}": fetched=${exported.fetchedCount}, reportedTotal=${exported.reportedTotal}`
            );
          }
        } catch (err) {
          const code = Number(err?.code || err?.status || 0);
          if (discovery.mode === 'configured_fallback' && code === 404) {
            continue;
          }
          throw new Error(`Export failed on table "${tableId}": ${sanitizeLogText(err?.message, 180)}`);
        }
      }

      const usersExport = await this._exportUsersMetadata(warnings);
      const storageExport = await this._exportStorageInventory(warnings);

      const snapshot = {
        format: 'ocf-appwrite-logical-backup',
        version: 1,
        backupType: normalizedType,
        createdAt: startedDate.toISOString(),
        databaseId,
        schemaDiscoveryMode: discovery.mode,
        notice: 'Logical Appwrite export (schema + rows + safe user metadata + storage inventory). Not a raw database engine snapshot.',
        warnings,
        integrity: {
          tableCount: Object.keys(data).length,
          totalRows,
          tableCounts,
          perTableSha256,
          usersCount: usersExport.count,
          storageBucketsCount: storageExport.buckets.length,
          storageFilesCount: storageExport.filesCount
        },
        schema,
        data,
        users: usersExport,
        storage: storageExport
      };

      const plainBuffer = Buffer.from(JSON.stringify(snapshot), 'utf8');
      const maxBytes = this.config.maxTotalArchiveMb * 1024 * 1024;
      if (plainBuffer.length > maxBytes) {
        const err = new Error(`Backup payload (${Math.round(plainBuffer.length / 1024 / 1024)} MB) exceeds BACKUP_MAX_TOTAL_MB (${this.config.maxTotalArchiveMb} MB).`);
        err.code = 'BACKUP_TOO_LARGE';
        err.status = 413;
        throw err;
      }

      const ts = formatTimestampForFilename(startedDate);
      const baseName = `oncampusfood_${normalizedType}_${ts}`;
      const archiveFilename = `${baseName}.ocfbk`;

      const encrypted = encryptBuffer(plainBuffer, this.config.encryption, {
        type: `appwrite_backup_${normalizedType}`,
        label: baseName
      });

      // Local cryptographic self-verification BEFORE uploading anywhere
      const verifyCheck = decryptBuffer(encrypted.envelope, this.config.encryption);
      const verifiedSnapshot = JSON.parse(verifyCheck.plain.toString('utf8'));
      const verified =
        verifyCheck.sha256 === encrypted.plaintextSha256 &&
        verifiedSnapshot?.integrity?.totalRows === totalRows &&
        verifiedSnapshot?.integrity?.tableCount === Object.keys(data).length;

      if (!verified) {
        throw new Error('Pre-upload backup self-verification failed (checksum or row count mismatch).');
      }

      const manifest = {
        format: 'ocf-backup-manifest',
        version: 1,
        backupType: normalizedType,
        archiveFilename,
        createdAt: startedDate.toISOString(),
        databaseId,
        encryption: {
          alg: 'aes-256-gcm',
          keyId: this.config.encryption.keyId,
          keyFingerprint: keyFingerprint(this.config.encryption.keyHex)
        },
        plaintextBytes: encrypted.plaintextBytes,
        plaintextSha256: encrypted.plaintextSha256,
        encryptedBytes: encrypted.encryptedBytes,
        encryptedSha256: encrypted.encryptedSha256,
        tableCount: Object.keys(data).length,
        totalRows,
        tableCounts,
        perTableSha256,
        usersCount: usersExport.count,
        storageBucketsCount: storageExport.buckets.length,
        storageFilesCount: storageExport.filesCount,
        verified: true,
        warnings
      };

      const folderKey = normalizedType === 'weekly' ? 'backupsWeekly' : 'backupsDaily';
      let uploadedArchive = null;
      let uploadedManifest = null;
      let retention = null;

      if (!dryRun) {
        uploadedArchive = await this.driveClient.uploadPrivateFile({
          folderKey,
          name: archiveFilename,
          mimeType: 'application/octet-stream',
          buffer: encrypted.envelope,
          appProperties: {
            ocfType: normalizedType,
            ocfKeyId: this.config.encryption.keyId,
            ocfPlainSha: encrypted.plaintextSha256.slice(0, 32)
          }
        });

        uploadedManifest = await this.driveClient.uploadPrivateFile({
          folderKey,
          name: `${baseName}.manifest.json`,
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
          appProperties: {
            ocfType: `${normalizedType}_manifest`,
            ocfArchiveId: uploadedArchive.fileId
          }
        });

        const retentionMs = normalizedType === 'weekly'
          ? this.config.retention.weeklyWeeks * 7 * 24 * 60 * 60 * 1000
          : this.config.retention.dailyDays * 24 * 60 * 60 * 1000;
        retention = await this._applyRetention(folderKey, retentionMs);
      }

      const durationMs = Date.now() - startedMs;
      const logEntry = await this.logStore.recordBackupLog({
        backupType: normalizedType,
        status: dryRun ? 'verified_dry_run' : 'success',
        filename: archiveFilename,
        driveFileId: uploadedArchive?.fileId || '',
        manifestFileId: uploadedManifest?.fileId || '',
        sizeBytes: encrypted.encryptedBytes,
        plaintextBytes: encrypted.plaintextBytes,
        sha256: encrypted.plaintextSha256,
        keyId: this.config.encryption.keyId,
        tableCount: Object.keys(data).length,
        rowCount: totalRows,
        durationMs,
        verified: true,
        triggeredBy,
        warnings
      });

      return {
        ok: true,
        dryRun,
        status: logEntry.record.status,
        log: logEntry.record,
        manifest,
        driveArchive: uploadedArchive,
        driveManifest: uploadedManifest,
        retention
      };
    } catch (err) {
      const durationMs = Date.now() - startedMs;
      const safeMsg = sanitizeLogText(err?.message || 'Backup failed', 380);
      await this.logStore.recordBackupLog({
        backupType: normalizedType,
        status: 'failed',
        filename: '',
        durationMs,
        verified: false,
        triggeredBy,
        errorMessage: safeMsg,
        warnings
      });
      await this.logStore.recordSystemError({
        category: 'backup_failure',
        severity: 'critical',
        route: `backup:${normalizedType}`,
        errorCode: err?.code || 'BACKUP_ERROR',
        message: safeMsg
      });
      throw err;
    } finally {
      this._runningJob = null;
    }
  }

  /**
   * Verifies a stored encrypted Drive backup archive end-to-end (download -> decrypt -> SHA-256 -> JSON schema check).
   * Does NOT mutate any production Appwrite data!
   */
  async verifyDriveArchive(fileId) {
    const { meta, buffer } = await this.driveClient.downloadPrivateFile(fileId, [
      'backupsDaily',
      'backupsWeekly'
    ]);
    const decrypted = decryptBuffer(buffer, this.config.encryption);
    const parsed = JSON.parse(decrypted.plain.toString('utf8'));
    const tableIds = Object.keys(parsed?.data || {});
    let countedRows = 0;
    const mismatches = [];

    for (const tid of tableIds) {
      const rows = Array.isArray(parsed.data[tid]) ? parsed.data[tid] : [];
      countedRows += rows.length;
      const expectedHash = parsed?.integrity?.perTableSha256?.[tid];
      if (expectedHash) {
        const actualHash = sha256Hex(Buffer.from(JSON.stringify(rows), 'utf8'));
        if (actualHash !== expectedHash) {
          mismatches.push(tid);
        }
      }
    }

    const ok = mismatches.length === 0 && countedRows === (parsed?.integrity?.totalRows ?? countedRows);
    return {
      ok,
      fileId: meta.id,
      filename: meta.name,
      encryptedBytes: buffer.length,
      plaintextBytes: decrypted.plain.length,
      plaintextSha256: decrypted.sha256,
      keyId: decrypted.header.keyId,
      backupType: parsed.backupType,
      createdAt: parsed.createdAt,
      tableCount: tableIds.length,
      rowCount: countedRows,
      mismatches
    };
  }

  /**
   * Optional Appwrite Cloud Native Backups API adapter (Pro/Enterprise plans only).
   */
  async getNativeBackupStatus() {
    if (!this.config.enableAppwriteNativeBackups) {
      return {
        enabled: false,
        note: 'Native Appwrite Cloud Backups require a Pro/Enterprise plan. Set ENABLE_APPWRITE_NATIVE_BACKUPS=true after upgrading.'
      };
    }
    if (!this.nativeBackupsApi) {
      return { enabled: true, available: false, error: 'Backups SDK client not initialized.' };
    }
    try {
      const [policies, archives] = await Promise.all([
        this.nativeBackupsApi.listPolicies(),
        this.nativeBackupsApi.listArchives()
      ]);
      return {
        enabled: true,
        available: true,
        policies: policies?.policies || [],
        archives: archives?.archives || []
      };
    } catch (err) {
      return {
        enabled: true,
        available: false,
        error: sanitizeLogText(err?.message || 'Native backup query failed', 200)
      };
    }
  }
}

module.exports = {
  BackupService,
  formatTimestampForFilename
};

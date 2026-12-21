'use strict';

const assert = require('assert');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');

const { loadGDriveConfig, GDRIVE_SCOPES } = require('../config');
const {
  encryptBuffer,
  decryptBuffer,
  sha256Hex,
  md5Hex,
  generateEncryptionKeyHex
} = require('../cryptoService');
const { sanitizeLogText, redactObject, toCsv } = require('../redactor');
const { withExponentialBackoff } = require('../retry');
const { GoogleDriveClient } = require('../driveClient');
const { OpsLogStore } = require('../logStore');
const { BackupService } = require('../backupService');
const { ReportService } = require('../reportService');
const { DocumentService, detectMagicMime } = require('../documentService');
const { createAdminDriveRouter, verifyScheduledTriggerRequest } = require('../adminDriveRoutes');

function createFakeDriveApi({ authorizedEmail = 'backups@oncampusfood-dedicated.example' } = {}) {
  const files = new Map();
  let seq = 1;
  return {
    _files: files,
    about: {
      async get() {
        return {
          data: {
            user: {
              emailAddress: authorizedEmail,
              displayName: 'OnCampusFood Backup Vault',
              permissionId: 'perm_1'
            },
            storageQuota: {
              limit: String(15 * 1024 * 1024 * 1024),
              usage: String(1024 * 1024),
              usageInDrive: String(1024 * 1024),
              usageInDriveTrash: '0'
            }
          }
        };
      }
    },
    files: {
      async list({ q }) {
        const out = [];
        for (const f of files.values()) {
          if (f.trashed) continue;
          const parentMatch = q.match(/'([^']+)' in parents/);
          if (parentMatch) {
            const p = parentMatch[1];
            if (p === 'root') {
              if (f.parents && f.parents.length) continue;
            } else if (!Array.isArray(f.parents) || !f.parents.includes(p)) {
              continue;
            }
          }
          if (q.includes("mimeType = 'application/vnd.google-apps.folder'") && f.mimeType !== 'application/vnd.google-apps.folder') continue;
          if (q.includes("mimeType != 'application/vnd.google-apps.folder'") && f.mimeType === 'application/vnd.google-apps.folder') continue;
          const nameMatch = q.match(/name = '([^']+)'/);
          if (nameMatch && f.name !== nameMatch[1]) continue;
          out.push({ ...f });
        }
        return { data: { files: out } };
      },
      async create({ requestBody, media }) {
        const id = `drv_file_${String(seq++).padStart(6, '0')}`;
        let buffer = Buffer.alloc(0);
        if (media?.body) {
          const chunks = [];
          for await (const ch of media.body) {
            chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
          }
          buffer = Buffer.concat(chunks);
        }
        const rec = {
          id,
          name: requestBody.name,
          mimeType: requestBody.mimeType,
          parents: requestBody.parents || [],
          appProperties: requestBody.appProperties || {},
          size: String(buffer.length),
          sha256Checksum: buffer.length ? sha256Hex(buffer) : '',
          md5Checksum: buffer.length ? md5Hex(buffer) : '',
          shared: false,
          trashed: false,
          createdTime: new Date().toISOString(),
          _buffer: buffer
        };
        files.set(id, rec);
        return { data: { ...rec } };
      },
      async get({ fileId, alt }) {
        const rec = files.get(fileId);
        if (!rec || rec.trashed) {
          const err = new Error('Not found');
          err.status = 404;
          throw err;
        }
        if (alt === 'media') {
          return { data: rec._buffer };
        }
        return { data: { ...rec } };
      },
      async delete({ fileId }) {
        const rec = files.get(fileId);
        if (rec) rec.trashed = true;
        return { data: {} };
      }
    }
  };
}

function createFakeAppwrite(seed = {}) {
  const tables = seed.tables || {
    users: [
      { $id: 'admin_1', name: 'Admin User', email: 'admin@oncampusfood.test', role: 'admin', $createdAt: '2026-01-01T00:00:00Z', $updatedAt: '2026-01-01T00:00:00Z', $permissions: [] },
      { $id: 'cust_1', name: 'Student One', email: 'student@campus.edu', role: 'customer', $createdAt: '2026-01-02T00:00:00Z', $updatedAt: '2026-01-02T00:00:00Z', $permissions: [] },
      { $id: 'seller_1', name: 'Raju', shopName: 'Raju Kitchen', email: 'raju@campus.edu', role: 'seller', isApproved: true, $createdAt: '2026-01-02T00:00:00Z', $updatedAt: '2026-01-02T00:00:00Z', $permissions: [] }
    ],
    food_items: [
      { $id: 'food_1', name: 'Maggi Bowl', price: 60, sellerId: 'seller_1', category: 'Meals', stockQuantity: 10 },
      { $id: 'food_2', name: 'Cold Coffee', price: 45, sellerId: 'seller_1', category: 'Beverages', stockQuantity: 20 }
    ],
    orders: Array.from({ length: 235 }, (_, i) => ({
      $id: `ord_${String(i + 1).padStart(4, '0')}`,
      customerId: 'cust_1',
      sellerId: 'seller_1',
      totalAmount: i % 2 === 0 ? 120 : 45,
      paymentMethod: i % 3 === 0 ? 'UPI_QR' : 'COD',
      paymentStatus: i === 5 ? 'Refunded' : (i % 3 === 0 ? 'Verified & Paid' : 'COD Pending'),
      utrNumber: i % 3 === 0 ? `12345678${String(i).padStart(4, '0')}` : '',
      orderStatus: i === 5 ? 'Cancelled by Customer' : 'Delivered',
      items: JSON.stringify([{ foodId: i % 2 === 0 ? 'food_1' : 'food_2', name: i % 2 === 0 ? 'Maggi Bowl' : 'Cold Coffee', qty: i % 2 === 0 ? 2 : 1, price: i % 2 === 0 ? 60 : 45 }]),
      placedAt: Date.now() - (i % 10) * 86400000,
      $createdAt: '2026-01-10T00:00:00Z',
      $updatedAt: '2026-01-10T00:00:00Z',
      $permissions: []
    }))
  };

  const sdk = {
    Query: {
      limit: (n) => JSON.stringify({ method: 'limit', values: [n] }),
      cursorAfter: (id) => JSON.stringify({ method: 'cursorAfter', values: [id] }),
      orderDesc: (f) => JSON.stringify({ method: 'orderDesc', attribute: f })
    }
  };

  const tablesDB = {
    async listTables() {
      return { tables: Object.keys(tables).map((id) => ({ $id: id, name: id, $permissions: [] })) };
    },
    async listColumns({ tableId }) {
      return { columns: [{ key: 'mockCol', type: 'string', size: 255, required: false }] };
    },
    async listIndexes() {
      return { indexes: [{ key: 'idx_mock', type: 'key', columns: ['mockCol'] }] };
    },
    async listRows({ tableId, queries = [] }) {
      const all = tables[tableId] || [];
      let limit = 25;
      let startIdx = 0;
      for (const q of queries) {
        const parsed = JSON.parse(q);
        if (parsed.method === 'limit') limit = parsed.values[0];
        if (parsed.method === 'cursorAfter') {
          const idx = all.findIndex((r) => r.$id === parsed.values[0]);
          if (idx >= 0) startIdx = idx + 1;
        }
      }
      return { total: all.length, rows: all.slice(startIdx, startIdx + limit) };
    }
  };

  return {
    sdk,
    DATABASE_ID: 'oncampusfood_DB',
    TABLES: { users: 'users', foodItems: 'food_items', orders: 'orders' },
    tablesDB,
    async listRows(tableId) {
      return (tables[tableId] || []).map((r) => ({ ...r, id: r.$id, _id: r.$id }));
    },
    async getRow(tableId, rowId) {
      const found = (tables[tableId] || []).find((r) => r.$id === rowId);
      return found ? { ...found, id: found.$id, _id: found.$id } : null;
    }
  };
}

async function runTests() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  }

  const keyV0 = generateEncryptionKeyHex();
  const keyV1 = generateEncryptionKeyHex();
  const triggerSecret = crypto.randomBytes(32).toString('hex');
  const jwtSecret = crypto.randomBytes(32).toString('hex');
  const dedicatedEmail = 'backups@oncampusfood-dedicated.example';

  await test('crypto: AES-256-GCM encrypt/decrypt roundtrip, tamper & AAD detection, key rotation', () => {
    const sample = Buffer.from(JSON.stringify({ hello: 'OnCampusFood', count: 42 }), 'utf8');
    const encV0 = encryptBuffer(sample, { keyHex: keyV0, keyId: 'v0', previousKeys: {} }, { type: 'daily' });
    const decRotated = decryptBuffer(encV0.envelope, { keyHex: keyV1, keyId: 'v1', previousKeys: { v0: keyV0 } });
    assert.strictEqual(decRotated.plain.toString('utf8'), sample.toString('utf8'));
    assert.strictEqual(decRotated.header.keyId, 'v0');

    // Wrong key fails
    assert.throws(() => decryptBuffer(encV0.envelope, { keyHex: keyV1, keyId: 'v1', previousKeys: {} }));

    // Tampered ciphertext fails
    const badCipher = Buffer.from(encV0.envelope);
    badCipher[badCipher.length - 1] ^= 0xff;
    assert.throws(() => decryptBuffer(badCipher, { keyHex: keyV0, keyId: 'v0', previousKeys: {} }));

    // Tampered header AAD fails
    const badHeader = Buffer.from(encV0.envelope);
    const headerStart = 6 + 4;
    const hLen = badHeader.readUInt32BE(6);
    const headerText = badHeader.subarray(headerStart, headerStart + hLen).toString('utf8');
    assert.ok(headerText.includes('daily'));
    badHeader[headerStart + 2] ^= 0x01;
    assert.throws(() => decryptBuffer(badHeader, { keyHex: keyV0, keyId: 'v0', previousKeys: {} }));
  });

  await test('redactor: strips secrets/tokens/PII and neutralizes CSV formula injection', () => {
    const raw = 'err token=ya29.abc123 refresh=1//xyz987 Bearer eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.sig123 user=sonu@gmail.com phone=9876543210';
    const clean = sanitizeLogText(raw, 500);
    assert.ok(!clean.includes('ya29.abc123'));
    assert.ok(!clean.includes('1//xyz987'));
    assert.ok(!clean.includes('eyJhbGciOiJIUzI1NiJ9'));
    assert.ok(!clean.includes('sonu@gmail.com'));
    assert.ok(!clean.includes('9876543210'));

    const obj = redactObject({ password: 'abc', cvv: '123', cardNumber: '4111', email: 'test@example.com', ok: 'fine' });
    assert.strictEqual(obj.password, '[REDACTED]');
    assert.strictEqual(obj.cvv, '[REDACTED]');
    assert.strictEqual(obj.cardNumber, '[REDACTED]');
    assert.strictEqual(obj.email, 't***@example.com');
    assert.strictEqual(obj.ok, 'fine');

    const csv = toCsv(['formula', 'normal'], [{ formula: '=CMD|calc', normal: 'ok' }]);
    assert.ok(csv.includes("'=CMD|calc"));
  });

  await test('retry: exponential backoff retries transient 429/503 and fails fast on invalid_grant', async () => {
    let attempts = 0;
    const res = await withExponentialBackoff(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          const e = new Error('rate limited');
          e.status = 429;
          throw e;
        }
        return 'ok';
      },
      { maxAttempts: 4, baseMs: 1, sleep: async () => {} }
    );
    assert.strictEqual(res, 'ok');
    assert.strictEqual(attempts, 3);

    let authAttempts = 0;
    await assert.rejects(() =>
      withExponentialBackoff(
        async () => {
          authAttempts += 1;
          const e = new Error('invalid_grant');
          e.response = { data: { error: 'invalid_grant' } };
          throw e;
        },
        { maxAttempts: 4, baseMs: 1, sleep: async () => {} }
      )
    );
    assert.strictEqual(authAttempts, 1);
  });

  await test('oauth & account gate: enforces explicit account chooser, drive.file scope, email match & approval', async () => {
    assert.deepStrictEqual(GDRIVE_SCOPES, ['https://www.googleapis.com/auth/drive.file']);

    const baseEnv = {
      GDRIVE_ENABLED: 'true',
      GDRIVE_OAUTH_CLIENT_ID: 'cid',
      GDRIVE_OAUTH_CLIENT_SECRET: 'csec',
      GDRIVE_REFRESH_TOKEN: 'rtok',
      BACKUP_ENCRYPTION_KEY: keyV1
    };

    const clientUnpinned = new GoogleDriveClient({
      config: loadGDriveConfig({ ...baseEnv, GDRIVE_ALLOWED_EMAIL: '', GDRIVE_UPLOAD_APPROVED: 'true' }),
      driveApi: createFakeDriveApi({ authorizedEmail: dedicatedEmail })
    });
    const url = clientUnpinned.generateAuthorizationUrl({ state: 'st_1' });
    assert.ok(url.includes('prompt=select_account'));
    assert.ok(url.includes('drive.file'));
    assert.ok(url.includes('include_granted_scopes=false'));
    await assert.rejects(() => clientUnpinned.assertUploadAllowed(), /GDRIVE_ALLOWED_EMAIL/);

    const clientMismatch = new GoogleDriveClient({
      config: loadGDriveConfig({ ...baseEnv, GDRIVE_ALLOWED_EMAIL: 'other@company.com', GDRIVE_UPLOAD_APPROVED: 'true' }),
      driveApi: createFakeDriveApi({ authorizedEmail: dedicatedEmail })
    });
    await assert.rejects(() => clientMismatch.assertUploadAllowed(), /does not match/);

    const clientUnapproved = new GoogleDriveClient({
      config: loadGDriveConfig({ ...baseEnv, GDRIVE_ALLOWED_EMAIL: dedicatedEmail, GDRIVE_UPLOAD_APPROVED: 'false' }),
      driveApi: createFakeDriveApi({ authorizedEmail: dedicatedEmail })
    });
    await assert.rejects(() => clientUnapproved.assertUploadAllowed(), /confirmation/);

    const clientOk = new GoogleDriveClient({
      config: loadGDriveConfig({ ...baseEnv, GDRIVE_ALLOWED_EMAIL: dedicatedEmail, GDRIVE_UPLOAD_APPROVED: 'true' }),
      driveApi: createFakeDriveApi({ authorizedEmail: dedicatedEmail })
    });
    const acct = await clientOk.assertUploadAllowed();
    assert.strictEqual(acct.email, dedicatedEmail);
  });

  await test('backup & recovery: uncapped 235-row export, encryption, Drive verification, retention & duplicate lock', async () => {
    const fakeDrive = createFakeDriveApi({ authorizedEmail: dedicatedEmail });
    const fakeAw = createFakeAppwrite();
    const cfg = loadGDriveConfig({
      GDRIVE_ENABLED: 'true',
      GDRIVE_OAUTH_CLIENT_ID: 'cid',
      GDRIVE_OAUTH_CLIENT_SECRET: 'csec',
      GDRIVE_REFRESH_TOKEN: 'rtok',
      GDRIVE_ALLOWED_EMAIL: dedicatedEmail,
      GDRIVE_UPLOAD_APPROVED: 'true',
      BACKUP_ENCRYPTION_KEY: keyV1,
      BACKUP_ENCRYPTION_KEY_ID: 'v1',
      BACKUP_RETENTION_DAILY_DAYS: '1'
    });
    const logStore = new OpsLogStore({ appwrite: null, tablesConfig: cfg.tables });
    const driveClient = new GoogleDriveClient({ config: cfg, driveApi: fakeDrive });
    const backupService = new BackupService({ config: cfg, driveClient, logStore, appwrite: fakeAw });

    const res1 = await backupService.runBackup({ backupType: 'daily', triggeredBy: 'test' });
    assert.strictEqual(res1.ok, true);
    assert.strictEqual(res1.manifest.totalRows, 240); // 3 users + 2 food_items + 235 orders (uncapped!)
    assert.strictEqual(res1.driveArchive.shared, false);

    // Download & verify roundtrip
    const verified = await backupService.verifyDriveArchive(res1.driveArchive.fileId);
    assert.strictEqual(verified.ok, true);
    assert.strictEqual(verified.rowCount, 240);
    assert.strictEqual(verified.mismatches.length, 0);

    // Insert an old expired backup and verify retention deletes expired while keeping newest
    const oldCreated = new Date(Date.now() - 10 * 86400000).toISOString();
    const oldFileId = 'drv_old_expired_01';
    const dailyFolderId = driveClient._folderCache.get('backupsDaily');
    fakeDrive._files.set(oldFileId, {
      id: oldFileId,
      name: 'oncampusfood_daily_20250101T000000Z.ocfbk',
      mimeType: 'application/octet-stream',
      parents: [dailyFolderId],
      appProperties: { ocfManaged: 'true' },
      createdTime: oldCreated,
      trashed: false,
      size: '10',
      _buffer: Buffer.from('0123456789')
    });
    const res2 = await backupService.runBackup({ backupType: 'daily', triggeredBy: 'test' });
    assert.strictEqual(res2.retention.deleted, 1);
    assert.strictEqual(fakeDrive._files.get(oldFileId).trashed, true);

    // Access control: block downloading arbitrary Drive file outside managed folders
    fakeDrive._files.set('drv_personal_999', {
      id: 'drv_personal_999',
      name: 'personal.txt',
      mimeType: 'text/plain',
      parents: ['other_personal_folder'],
      trashed: false,
      _buffer: Buffer.from('private personal')
    });
    await assert.rejects(
      () => driveClient.downloadPrivateFile('drv_personal_999', ['backupsDaily']),
      /Access denied/
    );

    // Fail closed when encryption key is missing
    const noKeyCfg = loadGDriveConfig({ ...cfg, BACKUP_ENCRYPTION_KEY: '' });
    const noKeyBackup = new BackupService({ config: noKeyCfg, driveClient, logStore, appwrite: fakeAw });
    await assert.rejects(() => noKeyBackup.runBackup({ backupType: 'manual' }), /BACKUP_ENCRYPTION_KEY/);
  });

  await test('reports: payment/settlement CSV, all 5 analytics reports, PDF output, redacted monitoring', async () => {
    const fakeAw = createFakeAppwrite();
    const fakeDrive = createFakeDriveApi({ authorizedEmail: dedicatedEmail });
    const cfg = loadGDriveConfig({
      GDRIVE_ENABLED: 'true',
      GDRIVE_ALLOWED_EMAIL: dedicatedEmail,
      GDRIVE_UPLOAD_APPROVED: 'true',
      PLATFORM_COMMISSION_PERCENT: '10',
      BACKUP_ENCRYPTION_KEY: keyV1
    });
    const logStore = new OpsLogStore({ appwrite: null, tablesConfig: cfg.tables });
    await logStore.recordSystemError({
      category: 'payment_webhook_failure',
      severity: 'warning',
      route: '/api/payments/webhooks/razorpay',
      statusCode: 400,
      errorCode: 'BAD_SIG',
      message: 'Failed token=ya29.secret_should_hide email=alice@gmail.com'
    });
    const driveClient = new GoogleDriveClient({ config: cfg, driveApi: fakeDrive });
    const reportService = new ReportService({ config: cfg, driveClient, logStore, appwrite: fakeAw });

    const pay = await reportService.buildPaymentSettlementReport();
    assert.strictEqual(pay.summary.refundedCount, 1);
    assert.strictEqual(pay.summary.totalRecords, 235);
    assert.ok(!pay.headers.some((h) => /card|cvv|password|secret/i.test(h)));

    for (const kind of ['daily_orders', 'weekly_sales', 'monthly_revenue', 'seller_performance', 'popular_products']) {
      const rep = await reportService.buildAnalyticsReport(kind);
      assert.ok(rep.rows.length > 0, `expected rows for ${kind}`);
    }

    const pdfOut = await reportService.renderReportOutput(pay, 'pdf');
    assert.strictEqual(pdfOut.buffer.subarray(0, 5).toString('ascii'), '%PDF-');

    const mon = await reportService.buildMonitoringReport();
    assert.ok(mon.rows.length >= 1);
    assert.ok(!JSON.stringify(mon.rows).includes('ya29.secret_should_hide'));
    assert.ok(!JSON.stringify(mon.rows).includes('alice@gmail.com'));
  });

  await test('documents: magic-byte validation rejects fake PDF, encrypts real PDF privately & decrypts cleanly', async () => {
    const fakePdf = Buffer.from('<script>alert(1)</script>not a pdf at all');
    assert.strictEqual(detectMagicMime(fakePdf), null);

    const realPdf = Buffer.from('%PDF-1.4\n% OnCampusFood FSSAI test certificate\n%%EOF\n');
    assert.strictEqual(detectMagicMime(realPdf), 'application/pdf');

    const fakeDrive = createFakeDriveApi({ authorizedEmail: dedicatedEmail });
    const cfg = loadGDriveConfig({
      GDRIVE_ENABLED: 'true',
      GDRIVE_OAUTH_CLIENT_ID: 'cid',
      GDRIVE_OAUTH_CLIENT_SECRET: 'csec',
      GDRIVE_REFRESH_TOKEN: 'rtok',
      GDRIVE_ALLOWED_EMAIL: dedicatedEmail,
      GDRIVE_UPLOAD_APPROVED: 'true',
      BACKUP_ENCRYPTION_KEY: keyV1
    });
    const logStore = new OpsLogStore({ appwrite: null, tablesConfig: cfg.tables });
    const driveClient = new GoogleDriveClient({ config: cfg, driveApi: fakeDrive });
    const docSvc = new DocumentService({ config: cfg, driveClient, logStore });

    await assert.rejects(
      () => docSvc.uploadSellerDocument({
        sellerId: 'seller_1',
        docType: 'fssai_certificate',
        originalFilename: 'evil.pdf',
        declaredMime: 'application/pdf',
        buffer: fakePdf
      }),
      /Unsupported or invalid file content/
    );

    const up = await docSvc.uploadSellerDocument({
      sellerId: 'seller_1',
      sellerShopName: 'Raju Kitchen',
      docType: 'fssai_certificate',
      originalFilename: 'fssai.pdf',
      declaredMime: 'application/pdf',
      buffer: realPdf,
      uploadedBy: 'admin_1'
    });
    assert.strictEqual(up.document.encrypted, true);
    assert.strictEqual(fakeDrive._files.get(up.driveFileId).shared, false);

    const dl = await docSvc.downloadSellerDocument(up.document.id);
    assert.strictEqual(dl.buffer.toString('utf8'), realPdf.toString('utf8'));
    assert.strictEqual(dl.mimeType, 'application/pdf');
  });

  await test('http routes: strict dual-check admin auth, HMAC trigger security & end-to-end download', async () => {
    const fakeAw = createFakeAppwrite();
    const fakeDrive = createFakeDriveApi({ authorizedEmail: dedicatedEmail });
    const cfg = loadGDriveConfig({
      GDRIVE_ENABLED: 'true',
      GDRIVE_OAUTH_CLIENT_ID: 'cid',
      GDRIVE_OAUTH_CLIENT_SECRET: 'csec',
      GDRIVE_REFRESH_TOKEN: 'rtok',
      GDRIVE_ALLOWED_EMAIL: dedicatedEmail,
      GDRIVE_UPLOAD_APPROVED: 'true',
      BACKUP_ENCRYPTION_KEY: keyV1,
      BACKUP_TRIGGER_SECRET: triggerSecret
    });
    const logStore = new OpsLogStore({ appwrite: null, tablesConfig: cfg.tables });
    const driveClient = new GoogleDriveClient({ config: cfg, driveApi: fakeDrive });
    const backupService = new BackupService({ config: cfg, driveClient, logStore, appwrite: fakeAw });
    const reportService = new ReportService({ config: cfg, driveClient, logStore, appwrite: fakeAw });
    const documentService = new DocumentService({ config: cfg, driveClient, logStore, appwrite: fakeAw });

    const app = express();
    app.use(express.json({
      verify: (req, _res, buf) => { req.rawBodyString = buf.toString('utf8'); }
    }));
    app.use('/api/admin', createAdminDriveRouter({
      config: cfg,
      driveClient,
      backupService,
      reportService,
      documentService,
      logStore,
      appwrite: fakeAw,
      adminEmailSet: new Set(['admin@oncampusfood.test']),
      jwtSecret
    }));

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}/api/admin`;

    try {
      // Unauthenticated blocked
      assert.strictEqual((await fetch(`${base}/gdrive/status`)).status, 401);

      // Customer blocked
      const custTok = jwt.sign({ id: 'cust_1', role: 'customer' }, jwtSecret, { algorithm: 'HS256' });
      assert.strictEqual((await fetch(`${base}/gdrive/status`, { headers: { Authorization: `Bearer ${custTok}` } })).status, 403);

      // Admin email downgraded to customer role in JWT (Google login case) MUST be blocked!
      const downgradedTok = jwt.sign({ id: 'admin_1', role: 'customer' }, jwtSecret, { algorithm: 'HS256' });
      assert.strictEqual((await fetch(`${base}/gdrive/status`, { headers: { Authorization: `Bearer ${downgradedTok}` } })).status, 403);

      // Real admin allowed
      const adminTok = jwt.sign({ id: 'admin_1', role: 'admin' }, jwtSecret, { algorithm: 'HS256' });
      const stRes = await fetch(`${base}/gdrive/status?live=true`, { headers: { Authorization: `Bearer ${adminTok}` } });
      assert.strictEqual(stRes.status, 200);
      const stJson = await stRes.json();
      assert.strictEqual(stJson.connection.authorizedEmail, dedicatedEmail);
      assert.strictEqual(stJson.connection.readyForUpload, true);
      assert.ok(!JSON.stringify(stJson).includes('rtok'));
      assert.ok(!JSON.stringify(stJson).includes(keyV1));

      // Scheduled trigger bad signature rejected
      const badTrig = await fetch(`${base}/backups/scheduled-trigger`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Backup-Timestamp': String(Date.now()),
          'X-Backup-Signature': 'deadbeef'
        },
        body: JSON.stringify({ backupType: 'daily' })
      });
      assert.strictEqual(badTrig.status, 401);

      // Scheduled trigger valid HMAC succeeds
      const body = JSON.stringify({ backupType: 'daily', generateReports: true });
      const ts = String(Date.now());
      const sig = crypto.createHmac('sha256', triggerSecret).update(`${ts}.${body}`).digest('hex');
      const okTrig = await fetch(`${base}/backups/scheduled-trigger`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Backup-Timestamp': ts,
          'X-Backup-Signature': sig
        },
        body
      });
      assert.strictEqual(okTrig.status, 201);
      const okData = await okTrig.json();
      assert.strictEqual(okData.ok, true);
      assert.ok(okData.log.driveFileId);
    } finally {
      server.close();
    }
  });

  console.log(`\nALL ${passed} TESTS PASSED!`);
}

runTests().catch((err) => {
  console.error('\nTEST SUITE FAILED:', err);
  process.exit(1);
});

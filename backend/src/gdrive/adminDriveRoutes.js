'use strict';

const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const expressRateLimitPkg = require('express-rate-limit');
const rateLimit = expressRateLimitPkg.rateLimit || expressRateLimitPkg;
const { getNextScheduledBackupIso } = require('./config');
const { sanitizeLogText } = require('./redactor');

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function timingSafeHexEquals(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (!bufA.length || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyScheduledTriggerRequest(req, triggerSecret) {
  const secret = String(triggerSecret || '').trim();
  if (secret.length < 32) {
    return { ok: false, status: 503, message: 'BACKUP_TRIGGER_SECRET is not configured (minimum 32 chars).' };
  }

  const timestampHeader = String(req.headers['x-backup-timestamp'] || '').trim();
  const signatureHeader = String(req.headers['x-backup-signature'] || '').trim().toLowerCase();
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, status: 401, message: 'Missing backup trigger signature headers.' };
  }

  const tsMs = Number(timestampHeader);
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > MAX_CLOCK_SKEW_MS) {
    return { ok: false, status: 401, message: 'Backup trigger timestamp expired or invalid.' };
  }

  const rawBody = req.rawBodyString !== undefined
    ? req.rawBodyString
    : JSON.stringify(req.body || {});
  const signingPayload = `${timestampHeader}.${rawBody}`;
  const expected = crypto.createHmac('sha256', secret).update(signingPayload).digest('hex');

  if (!timingSafeHexEquals(expected, signatureHeader)) {
    return { ok: false, status: 401, message: 'Invalid backup trigger signature.' };
  }
  return { ok: true };
}

function createStrictAdminMiddleware({ appwrite, adminEmailSet, jwtSecret, logStore }) {
  return async function requireStrictAdmin(req, res, next) {
    const header = String(req.headers.authorization || '');
    if (!header.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Admin authentication required.' });
    }
    if (!jwtSecret) {
      return res.status(500).json({ message: 'Server configuration error.' });
    }
    try {
      const decoded = jwt.verify(header.slice(7), jwtSecret, { algorithms: ['HS256'] });
      if (!decoded?.id || String(decoded?.role || '').toLowerCase() !== 'admin') {
        return res.status(403).json({ message: 'Forbidden: strict admin role required.' });
      }
      const caller = await appwrite.getRow(appwrite.TABLES.users, decoded.id);
      if (!caller) {
        return res.status(401).json({ message: 'Session expired. Please login again.' });
      }
      const callerEmail = String(caller.email || '').trim().toLowerCase();
      if (!adminEmailSet.has(callerEmail)) {
        await logStore.recordAudit({
          actorId: decoded.id,
          actorEmail: callerEmail,
          action: 'unauthorized_admin_drive_attempt',
          resourceType: 'route',
          resourceId: req.originalUrl,
          status: 'denied',
          ip: req.ip
        });
        return res.status(403).json({ message: 'Forbidden: designated admin only.' });
      }
      req.adminUser = {
        id: String(caller._id || caller.id || decoded.id),
        email: callerEmail,
        name: String(caller.name || 'Admin')
      };
      return next();
    } catch {
      return res.status(401).json({ message: 'Session expired or invalid.' });
    }
  };
}

function parseDateMs(raw) {
  const s = String(raw || '').trim();
  if (!s) return 0;
  const n = Number(s);
  if (Number.isFinite(n) && n > 1000000000) return n;
  const d = Date.parse(s);
  return Number.isFinite(d) ? d : 0;
}

function createAdminDriveRouter({
  config,
  driveClient,
  backupService,
  reportService,
  documentService,
  logStore,
  appwrite,
  adminEmailSet,
  jwtSecret
}) {
  const router = express.Router();
  const requireStrictAdmin = createStrictAdminMiddleware({
    appwrite,
    adminEmailSet,
    jwtSecret,
    logStore
  });

  const driveReadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many backup dashboard requests. Please wait and retry.' }
  });

  const driveWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many backup/upload operations. Please wait before retrying.' }
  });

  const triggerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many scheduled backup triggers.' }
  });

  let uploadMiddleware = null;
  function getUploadMiddleware() {
    if (uploadMiddleware) return uploadMiddleware;
    const multer = require('multer');
    uploadMiddleware = multer({
      storage: multer.memoryStorage(),
      limits: {
        fileSize: config.maxSellerDocBytes,
        files: 1
      }
    }).single('document');
    return uploadMiddleware;
  }

  function handleError(res, err, fallbackMsg = 'Operation failed.') {
    const status = Number(err?.status || err?.statusCode) || 500;
    const code = err?.code || 'INTERNAL_ERROR';
    const message = status >= 500 && code === 'INTERNAL_ERROR'
      ? fallbackMsg
      : sanitizeLogText(err?.message || fallbackMsg, 280);
    return res.status(status).json({
      ok: false,
      code,
      message,
      ...(err?.authorizedEmail ? { authorizedEmail: err.authorizedEmail } : {}),
      ...(err?.awaitingApproval ? { awaitingApproval: true } : {})
    });
  }

  // ---- Scheduled external cron trigger (GitHub Actions HMAC-SHA256 signed) ----
  router.post('/backups/scheduled-trigger', triggerLimiter, async (req, res) => {
    const check = verifyScheduledTriggerRequest(req, config.triggerSecret);
    if (!check.ok) {
      await logStore.recordSystemError({
        category: 'backup_failure',
        severity: 'warning',
        method: 'POST',
        route: '/api/admin/backups/scheduled-trigger',
        statusCode: check.status,
        errorCode: 'TRIGGER_AUTH_FAILED',
        message: check.message
      });
      return res.status(check.status).json({ ok: false, message: check.message });
    }

    const reqType = String(req.body?.backupType || 'daily').trim().toLowerCase();
    const backupType = ['daily', 'weekly'].includes(reqType) ? reqType : 'daily';
    try {
      const result = await backupService.runBackup({
        backupType,
        triggeredBy: `cron:${backupType}`
      });

      const reportResults = {};
      if (req.body?.generateReports !== false) {
        try {
          const pay = await reportService.generateAndArchiveReport({
            category: 'payments',
            format: 'csv',
            uploadToDrive: true
          });
          reportResults.payments = pay.driveFile?.fileId || null;
        } catch (rErr) {
          reportResults.paymentsError = sanitizeLogText(rErr?.message, 120);
        }
        try {
          const analyticsKind = backupType === 'weekly' ? 'weekly_sales' : 'daily_orders';
          const an = await reportService.generateAndArchiveReport({
            category: 'analytics',
            kind: analyticsKind,
            format: 'csv',
            uploadToDrive: true
          });
          reportResults.analytics = an.driveFile?.fileId || null;
        } catch (rErr) {
          reportResults.analyticsError = sanitizeLogText(rErr?.message, 120);
        }
      }

      await logStore.recordAudit({
        actorId: 'scheduler',
        actorEmailMasked: 'cron:github-actions',
        action: `scheduled_backup_${backupType}`,
        resourceType: 'backup',
        resourceId: result.driveArchive?.fileId || result.log?.id || '',
        status: 'success',
        details: {
          sizeBytes: result.log?.sizeBytes,
          rowCount: result.log?.rowCount,
          tableCount: result.log?.tableCount
        },
        ip: req.ip
      });

      return res.status(201).json({
        ok: true,
        status: result.status,
        log: result.log,
        reports: reportResults
      });
    } catch (err) {
      return handleError(res, err, 'Scheduled backup failed.');
    }
  });

  // ---- All routes below require strict designated Admin JWT ----
  router.use(requireStrictAdmin);

  // Dashboard status summary (safe — no tokens/secrets)
  router.get('/gdrive/status', driveReadLimiter, async (req, res) => {
    try {
      const liveCheck = String(req.query.live || '').toLowerCase() === 'true';
      const [connection, logsRes, nativeBackups] = await Promise.all([
        driveClient.getConnectionStatus({ liveCheck }),
        logStore.listBackupLogs(20),
        backupService.getNativeBackupStatus()
      ]);

      const items = logsRes.items || [];
      const lastSuccess = items.find((b) => b.status === 'success') || null;
      const recentFailures = items.filter((b) => b.status === 'failed').slice(0, 5);
      const scheduleInfo = getNextScheduledBackupIso(config);

      return res.json({
        ok: true,
        connection,
        runningJob: backupService.getRunningJobInfo(),
        persistenceMode: logsRes.mode,
        lastSuccessfulBackup: lastSuccess,
        recentFailures,
        schedule: {
          cronEnabled: config.schedule.cronEnabled,
          ...scheduleInfo,
          retentionDailyDays: config.retention.dailyDays,
          retentionWeeklyWeeks: config.retention.weeklyWeeks,
          retentionReportsDays: config.retention.reportsDays
        },
        nativeAppwriteBackups: nativeBackups,
        restoreSummary: {
          method: 'Encrypted Logical Export (AES-256-GCM + gzip + SHA-256)',
          cliCommand: 'node backend/scripts/verify-restore.js --file <downloaded.ocfbk>',
          caveat: 'Auth password hashes/MFA secrets/sessions require Appwrite native Backups (Pro/Enterprise) or Migrations.'
        }
      });
    } catch (err) {
      return handleError(res, err, 'Could not load Google Drive status.');
    }
  });

  // Backup history
  router.get('/backups/history', driveReadLimiter, async (req, res) => {
    try {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
      const logsRes = await logStore.listBackupLogs(limit);
      return res.json({ ok: true, mode: logsRes.mode, backups: logsRes.items });
    } catch (err) {
      return handleError(res, err, 'Could not load backup history.');
    }
  });

  // Manual backup trigger (supports dryRun=true for zero-upload verification)
  router.post('/backups/run', driveWriteLimiter, async (req, res) => {
    const reqType = String(req.body?.backupType || 'manual').trim().toLowerCase();
    const backupType = ['manual', 'daily', 'weekly'].includes(reqType) ? reqType : 'manual';
    const dryRun = Boolean(req.body?.dryRun);

    try {
      const result = await backupService.runBackup({
        backupType,
        triggeredBy: `admin:${req.adminUser.id}`,
        dryRun
      });
      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: dryRun ? 'backup_dry_run' : `backup_manual_${backupType}`,
        resourceType: 'backup',
        resourceId: result.driveArchive?.fileId || result.log?.id || '',
        status: 'success',
        details: {
          backupType,
          dryRun,
          sizeBytes: result.log?.sizeBytes,
          rowCount: result.log?.rowCount,
          tableCount: result.log?.tableCount
        },
        ip: req.ip
      });
      return res.status(201).json(result);
    } catch (err) {
      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: dryRun ? 'backup_dry_run' : `backup_manual_${backupType}`,
        resourceType: 'backup',
        resourceId: '',
        status: 'failed',
        details: { code: err?.code, message: sanitizeLogText(err?.message, 180) },
        ip: req.ip
      });
      return handleError(res, err, 'Backup execution failed.');
    }
  });

  // Verify an encrypted archive stored in Drive (does not modify DB)
  router.post('/backups/:fileId/verify', driveWriteLimiter, async (req, res) => {
    try {
      const result = await backupService.verifyDriveArchive(req.params.fileId);
      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: 'backup_verify',
        resourceType: 'backup',
        resourceId: req.params.fileId,
        status: result.ok ? 'success' : 'failed',
        details: { tableCount: result.tableCount, rowCount: result.rowCount },
        ip: req.ip
      });
      return res.json(result);
    } catch (err) {
      return handleError(res, err, 'Backup verification failed.');
    }
  });

  // Authenticated admin proxy download of encrypted archive (never exposes public Drive links!)
  router.get('/backups/:fileId/download', driveWriteLimiter, async (req, res) => {
    try {
      const { meta, buffer } = await driveClient.downloadPrivateFile(req.params.fileId, [
        'backupsDaily',
        'backupsWeekly'
      ]);
      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: 'backup_download',
        resourceType: 'backup',
        resourceId: meta.id,
        status: 'success',
        details: { filename: meta.name, sizeBytes: buffer.length },
        ip: req.ip
      });
      const safeName = String(meta.name || 'backup.ocfbk').replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(buffer);
    } catch (err) {
      return handleError(res, err, 'Could not download backup archive.');
    }
  });

  // Persistent server-side settlement recording (replaces browser localStorage hb_settled_payouts)
  router.get('/settlements', driveReadLimiter, async (req, res) => {
    try {
      const resList = await logStore.listSettlements(500);
      return res.json({ ok: true, mode: resList.mode, settlements: resList.items });
    } catch (err) {
      return handleError(res, err, 'Could not load settlements.');
    }
  });

  router.post('/settlements', driveWriteLimiter, async (req, res) => {
    try {
      const orderId = String(req.body?.orderId || '').trim();
      if (!orderId || !/^[a-zA-Z0-9._-]{1,100}$/.test(orderId)) {
        return res.status(400).json({ ok: false, message: 'Valid orderId is required.' });
      }
      const order = await appwrite.getRow(appwrite.TABLES.orders, orderId);
      if (!order) {
        return res.status(404).json({ ok: false, message: 'Order not found.' });
      }
      const gross = Math.max(0, Number(order.totalAmount) || 0);
      const rate = Number(config.platformCommissionPercent) || 0;
      const commission = Math.round(gross * (rate / 100) * 100) / 100;
      const net = Math.round((gross - commission) * 100) / 100;

      const saved = await logStore.recordSettlement({
        orderId,
        sellerId: String(order.sellerId || ''),
        utrNumber: String(order.utrNumber || ''),
        grossAmount: gross,
        commissionAmount: commission,
        netPayoutAmount: net,
        settlementRef: req.body?.settlementRef || '',
        status: 'settled',
        settledBy: req.adminUser.id,
        notes: req.body?.notes || ''
      });

      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: 'settlement_recorded',
        resourceType: 'settlement',
        resourceId: saved.record.id,
        status: 'success',
        details: { orderId, grossAmount: gross, commissionAmount: commission, netPayoutAmount: net },
        ip: req.ip
      });

      return res.status(201).json({ ok: true, mode: saved.mode, persisted: saved.persisted, settlement: saved.record });
    } catch (err) {
      return handleError(res, err, 'Could not record settlement.');
    }
  });

  // Generate & optionally archive Payment, Analytics, or Monitoring reports (CSV or PDF)
  router.post('/reports/generate', driveWriteLimiter, async (req, res) => {
    const category = String(req.body?.category || 'payments').trim().toLowerCase();
    const kind = String(req.body?.kind || 'daily_orders').trim().toLowerCase();
    const format = String(req.body?.format || 'csv').trim().toLowerCase() === 'pdf' ? 'pdf' : 'csv';
    const uploadToDrive = Boolean(req.body?.uploadToDrive);
    const startMs = parseDateMs(req.body?.startDate);
    const endMs = parseDateMs(req.body?.endDate);

    if (!['payments', 'analytics', 'monitoring'].includes(category)) {
      return res.status(400).json({ ok: false, message: 'Invalid report category.' });
    }
    const validAnalytics = ['daily_orders', 'weekly_sales', 'monthly_revenue', 'seller_performance', 'popular_products'];
    if (category === 'analytics' && !validAnalytics.includes(kind)) {
      return res.status(400).json({ ok: false, message: 'Invalid analytics report kind.' });
    }

    try {
      const result = await reportService.generateAndArchiveReport({
        category,
        kind,
        format,
        startMs,
        endMs,
        uploadToDrive
      });

      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: 'report_generated',
        resourceType: 'report',
        resourceId: result.driveFile?.fileId || result.filename,
        status: 'success',
        details: { category, kind, format, uploadedToDrive: Boolean(result.driveFile) },
        ip: req.ip
      });

      if (String(req.query.download || '').toLowerCase() === 'true') {
        res.setHeader('Content-Type', result.output.mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(result.output.buffer);
      }

      return res.json({
        ok: true,
        filename: result.filename,
        format,
        summary: result.report.summary,
        driveFile: result.driveFile
      });
    } catch (err) {
      return handleError(res, err, 'Could not generate report.');
    }
  });

  // Seller Documents (Strictly private, encrypted in Drive, zero public links)
  router.get('/seller-documents', driveReadLimiter, async (req, res) => {
    try {
      const sellerId = String(req.query.sellerId || '').trim();
      const result = await documentService.listSellerDocuments({ sellerId });
      return res.json({ ok: true, mode: result.mode, documents: result.items });
    } catch (err) {
      return handleError(res, err, 'Could not load seller documents.');
    }
  });

  router.post('/seller-documents', driveWriteLimiter, (req, res, next) => {
    try {
      getUploadMiddleware()(req, res, (err) => {
        if (err) {
          return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
            ok: false,
            message: err.code === 'LIMIT_FILE_SIZE' ? 'Uploaded document exceeds max size limit.' : sanitizeLogText(err.message, 160)
          });
        }
        return next();
      });
    } catch (err) {
      return handleError(res, err, 'File upload middleware unavailable.');
    }
  }, async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ ok: false, message: 'Please attach a PDF/JPG/PNG/WebP document file under field "document".' });
      }
      const sellerId = String(req.body?.sellerId || '').trim();
      const seller = sellerId ? await appwrite.getRow(appwrite.TABLES.users, sellerId) : null;
      const result = await documentService.uploadSellerDocument({
        sellerId,
        sellerShopName: seller?.shopName || seller?.name || req.body?.sellerShopName || '',
        docType: req.body?.docType,
        originalFilename: req.file.originalname,
        declaredMime: req.file.mimetype,
        buffer: req.file.buffer,
        notes: req.body?.notes || '',
        uploadedBy: req.adminUser.id
      });
      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: 'seller_doc_upload',
        resourceType: 'seller_document',
        resourceId: result.document.id,
        status: 'success',
        details: { sellerId, docType: result.document.docType, sizeBytes: result.document.sizeBytes },
        ip: req.ip
      });
      return res.status(201).json({ ok: true, ...result });
    } catch (err) {
      return handleError(res, err, 'Seller document upload failed.');
    }
  });

  router.get('/seller-documents/:docId/download', driveWriteLimiter, async (req, res) => {
    try {
      const { meta, buffer, filename, mimeType } = await documentService.downloadSellerDocument(req.params.docId);
      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: 'seller_doc_download',
        resourceType: 'seller_document',
        resourceId: meta.id || req.params.docId,
        status: 'success',
        details: { sellerId: meta.sellerId, docType: meta.docType },
        ip: req.ip
      });
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(buffer);
    } catch (err) {
      return handleError(res, err, 'Could not download seller document.');
    }
  });

  router.patch('/seller-documents/:docId/status', driveWriteLimiter, async (req, res) => {
    try {
      const result = await documentService.updateVerificationStatus(
        req.params.docId,
        req.body?.status,
        req.body?.notes
      );
      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: 'seller_doc_status_update',
        resourceType: 'seller_document',
        resourceId: req.params.docId,
        status: 'success',
        details: { verificationStatus: req.body?.status },
        ip: req.ip
      });
      return res.json({ ok: true, ...result });
    } catch (err) {
      return handleError(res, err, 'Could not update document status.');
    }
  });

  router.delete('/seller-documents/:docId', driveWriteLimiter, async (req, res) => {
    try {
      const result = await documentService.deleteSellerDocument(req.params.docId);
      await logStore.recordAudit({
        actorId: req.adminUser.id,
        actorEmail: req.adminUser.email,
        action: 'seller_doc_delete',
        resourceType: 'seller_document',
        resourceId: req.params.docId,
        status: 'success',
        ip: req.ip
      });
      return res.json({ ok: true, ...result });
    } catch (err) {
      return handleError(res, err, 'Could not delete seller document.');
    }
  });

  // Audit Logs & Redacted System Monitoring Events
  router.get('/audit-logs', driveReadLimiter, async (req, res) => {
    try {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const result = await logStore.listAuditLogs(limit);
      return res.json({ ok: true, mode: result.mode, logs: result.items });
    } catch (err) {
      return handleError(res, err, 'Could not load audit logs.');
    }
  });

  router.get('/monitoring/events', driveReadLimiter, async (req, res) => {
    try {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const result = await logStore.listSystemErrors(limit);
      return res.json({ ok: true, mode: result.mode, events: result.items });
    } catch (err) {
      return handleError(res, err, 'Could not load monitoring events.');
    }
  });

  return router;
}

module.exports = {
  createAdminDriveRouter,
  verifyScheduledTriggerRequest,
  createStrictAdminMiddleware
};

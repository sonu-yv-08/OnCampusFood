'use strict';

const GDRIVE_SCOPES = Object.freeze(['https://www.googleapis.com/auth/drive.file']);

const FOLDER_LAYOUT = Object.freeze({
  root: '',
  backupsDaily: 'Backups/Daily',
  backupsWeekly: 'Backups/Weekly',
  reportsPayments: 'Reports/Payments',
  reportsAnalytics: 'Reports/Analytics',
  reportsMonitoring: 'Reports/Monitoring',
  sellerDocuments: 'SellerDocuments',
  communityImages: 'CommunityImages',
  auditLogs: 'AuditLogs'
});

function parseBool(val, fallback = false) {
  if (val === undefined || val === null || String(val).trim() === '') return fallback;
  const norm = String(val).trim().toLowerCase();
  if (norm === 'true' || norm === '1' || norm === 'yes') return true;
  if (norm === 'false' || norm === '0' || norm === 'no') return false;
  return fallback;
}

function parseIntBounded(val, fallback, min, max) {
  const n = Number.parseInt(String(val ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseFloatBounded(val, fallback, min, max) {
  const n = Number.parseFloat(String(val ?? ''));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parsePreviousKeys(raw) {
  const map = {};
  const clean = String(raw || '').trim();
  if (!clean) return map;

  if (clean.startsWith('{')) {
    try {
      const parsed = JSON.parse(clean);
      if (parsed && typeof parsed === 'object') {
        for (const [keyId, hex] of Object.entries(parsed)) {
          const id = String(keyId || '').trim();
          const val = String(hex || '').trim();
          if (id && /^[0-9a-fA-F]{64}$/.test(val)) {
            map[id] = val.toLowerCase();
          }
        }
      }
    } catch {
      // Ignore malformed JSON; caller checks validity safely
    }
    return map;
  }

  for (const entry of clean.split(',')) {
    const idx = entry.indexOf(':');
    if (idx === -1) continue;
    const id = entry.slice(0, idx).trim();
    const val = entry.slice(idx + 1).trim();
    if (id && /^[0-9a-fA-F]{64}$/.test(val)) {
      map[id] = val.toLowerCase();
    }
  }
  return map;
}

function loadGDriveConfig(env = process.env) {
  const encryptionKeyRaw = String(env.BACKUP_ENCRYPTION_KEY || '').trim();
  const encryptionKeyValid = /^[0-9a-fA-F]{64}$/.test(encryptionKeyRaw);
  const allowedEmail = String(env.GDRIVE_ALLOWED_EMAIL || '').trim().toLowerCase();

  return {
    enabled: parseBool(env.GDRIVE_ENABLED, false),
    oauth: {
      clientId: String(env.GDRIVE_OAUTH_CLIENT_ID || '').trim(),
      clientSecret: String(env.GDRIVE_OAUTH_CLIENT_SECRET || '').trim(),
      redirectUri: String(
        env.GDRIVE_OAUTH_REDIRECT_URI || 'http://127.0.0.1:53682/callback'
      ).trim(),
      refreshToken: String(env.GDRIVE_REFRESH_TOKEN || '').trim()
    },
    allowedEmail,
    uploadApproved: parseBool(env.GDRIVE_UPLOAD_APPROVED, false),
    rootFolderName: String(env.GDRIVE_ROOT_FOLDER_NAME || 'OnCampusFood_Business_Vault')
      .trim()
      .slice(0, 120) || 'OnCampusFood_Business_Vault',
    rootFolderId: String(env.GDRIVE_ROOT_FOLDER_ID || '').trim(),
    encryption: {
      keyHex: encryptionKeyValid ? encryptionKeyRaw.toLowerCase() : '',
      keyValid: encryptionKeyValid,
      keyId: String(env.BACKUP_ENCRYPTION_KEY_ID || 'v1').trim().slice(0, 32) || 'v1',
      previousKeys: parsePreviousKeys(env.BACKUP_PREVIOUS_KEYS)
    },
    retention: {
      dailyDays: parseIntBounded(env.BACKUP_RETENTION_DAILY_DAYS, 14, 1, 365),
      weeklyWeeks: parseIntBounded(env.BACKUP_RETENTION_WEEKLY_WEEKS, 8, 1, 104),
      reportsDays: parseIntBounded(env.BACKUP_RETENTION_REPORTS_DAYS, 90, 7, 730)
    },
    schedule: {
      cronEnabled: parseBool(env.BACKUP_CRON_ENABLED, false),
      utcHour: parseIntBounded(env.BACKUP_SCHEDULE_UTC_HOUR, 20, 0, 23),
      utcMinute: parseIntBounded(env.BACKUP_SCHEDULE_UTC_MINUTE, 30, 0, 59),
      weeklyDayUtc: parseIntBounded(env.BACKUP_WEEKLY_DAY_UTC, 0, 0, 6)
    },
    triggerSecret: String(env.BACKUP_TRIGGER_SECRET || '').trim(),
    includeStorageFiles: parseBool(env.BACKUP_INCLUDE_STORAGE_FILES, false),
    maxStorageFileBytes: parseIntBounded(
      env.BACKUP_MAX_STORAGE_FILE_BYTES,
      10 * 1024 * 1024,
      1024,
      50 * 1024 * 1024
    ),
    maxTotalArchiveMb: parseIntBounded(env.BACKUP_MAX_TOTAL_MB, 150, 5, 500),
    platformCommissionPercent: parseFloatBounded(env.PLATFORM_COMMISSION_PERCENT, 0, 0, 50),
    enableAppwriteNativeBackups: parseBool(env.ENABLE_APPWRITE_NATIVE_BACKUPS, false),
    retry: {
      maxAttempts: parseIntBounded(env.GDRIVE_RETRY_MAX_ATTEMPTS, 4, 1, 6),
      baseMs: parseIntBounded(env.GDRIVE_RETRY_BASE_MS, 500, 50, 5000)
    },
    maxSellerDocBytes: parseIntBounded(
      env.SELLER_DOC_MAX_BYTES,
      5 * 1024 * 1024,
      10 * 1024,
      15 * 1024 * 1024
    ),
    tables: {
      backupLogs: String(env.APPWRITE_BACKUP_LOGS_TABLE_ID || 'backup_logs').trim(),
      auditLogs: String(env.APPWRITE_AUDIT_LOGS_TABLE_ID || 'audit_logs').trim(),
      systemErrorLogs: String(env.APPWRITE_SYSTEM_ERROR_LOGS_TABLE_ID || 'system_error_logs').trim(),
      sellerDocuments: String(env.APPWRITE_SELLER_DOCS_TABLE_ID || 'seller_documents').trim(),
      settlements: String(env.APPWRITE_SETTLEMENTS_TABLE_ID || 'settlements').trim()
    }
  };
}

function getMissingOAuthEnvKeys(config) {
  const missing = [];
  if (!config?.oauth?.clientId) missing.push('GDRIVE_OAUTH_CLIENT_ID');
  if (!config?.oauth?.clientSecret) missing.push('GDRIVE_OAUTH_CLIENT_SECRET');
  if (!config?.oauth?.refreshToken) missing.push('GDRIVE_REFRESH_TOKEN');
  return missing;
}

function getNextScheduledBackupIso(config, now = new Date()) {
  const { utcHour, utcMinute, weeklyDayUtc } = config.schedule;
  const nextDaily = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    utcHour,
    utcMinute,
    0,
    0
  ));
  if (nextDaily.getTime() <= now.getTime()) {
    nextDaily.setUTCDate(nextDaily.getUTCDate() + 1);
  }

  const nextWeekly = new Date(nextDaily.getTime());
  const deltaDays = (weeklyDayUtc - nextWeekly.getUTCDay() + 7) % 7;
  nextWeekly.setUTCDate(nextWeekly.getUTCDate() + deltaDays);

  return {
    nextDailyAt: nextDaily.toISOString(),
    nextWeeklyAt: nextWeekly.toISOString(),
    utcSchedule: `${String(utcHour).padStart(2, '0')}:${String(utcMinute).padStart(2, '0')} UTC`
  };
}

module.exports = {
  GDRIVE_SCOPES,
  FOLDER_LAYOUT,
  loadGDriveConfig,
  getMissingOAuthEnvKeys,
  getNextScheduledBackupIso
};

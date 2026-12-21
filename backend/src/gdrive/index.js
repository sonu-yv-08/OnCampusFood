'use strict';

const { loadGDriveConfig, GDRIVE_SCOPES, FOLDER_LAYOUT } = require('./config');
const { GoogleDriveClient } = require('./driveClient');
const { OpsLogStore } = require('./logStore');
const { BackupService } = require('./backupService');
const { ReportService } = require('./reportService');
const { DocumentService } = require('./documentService');
const { BackupScheduler } = require('./scheduler');
const { createAdminDriveRouter } = require('./adminDriveRoutes');

/**
 * Wires the Google Drive backup, reports, documents, monitoring & audit module
 * without modifying any existing OnCampusFood tables or routes.
 */
function createGDriveModule({
  env = process.env,
  appwrite,
  adminEmailSet,
  jwtSecret,
  oauth2Client = null,
  driveApi = null
} = {}) {
  const config = loadGDriveConfig(env);
  const logStore = new OpsLogStore({
    appwrite,
    tablesConfig: config.tables
  });

  const driveClient = new GoogleDriveClient({
    config,
    oauth2Client,
    driveApi,
    onTokenRefresh: () => {
      // Safe metadata log only — never prints access_token or refresh_token
      console.log('[GDrive] OAuth access token refreshed successfully.');
    },
    onError: async ({ operation, error }) => {
      await logStore.recordSystemError({
        category: 'integration_error',
        severity: 'error',
        route: `gdrive:${operation}`,
        statusCode: error?.status || 0,
        errorCode: error?.code || 'GDRIVE_ERROR',
        message: error?.message || 'Google Drive API error'
      });
    }
  });

  const sdk = appwrite?.sdk;
  const client = appwrite?.client;
  const usersApi = sdk && client && typeof sdk.Users === 'function' ? new sdk.Users(client) : null;
  const storageApi = sdk && client && typeof sdk.Storage === 'function' ? new sdk.Storage(client) : null;
  const nativeBackupsApi =
    config.enableAppwriteNativeBackups && sdk && client && typeof sdk.Backups === 'function'
      ? new sdk.Backups(client)
      : null;

  const backupService = new BackupService({
    config,
    driveClient,
    logStore,
    appwrite,
    nativeBackupsApi,
    usersApi,
    storageApi
  });

  const reportService = new ReportService({
    config,
    driveClient,
    logStore,
    appwrite
  });

  const documentService = new DocumentService({
    config,
    driveClient,
    logStore,
    appwrite
  });

  const scheduler = new BackupScheduler({
    config,
    backupService,
    reportService,
    logStore
  });

  const router = createAdminDriveRouter({
    config,
    driveClient,
    backupService,
    reportService,
    documentService,
    logStore,
    appwrite,
    adminEmailSet,
    jwtSecret
  });

  return {
    config,
    scopes: GDRIVE_SCOPES,
    folderLayout: FOLDER_LAYOUT,
    logStore,
    driveClient,
    backupService,
    reportService,
    documentService,
    scheduler,
    router
  };
}

module.exports = {
  createGDriveModule,
  loadGDriveConfig,
  GDRIVE_SCOPES,
  FOLDER_LAYOUT
};

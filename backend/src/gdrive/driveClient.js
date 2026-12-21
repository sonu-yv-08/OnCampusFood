'use strict';

const { Readable } = require('stream');
const {
  GDRIVE_SCOPES,
  FOLDER_LAYOUT,
  getMissingOAuthEnvKeys
} = require('./config');
const { withExponentialBackoff, extractErrorMeta } = require('./retry');
const { escapeDriveQueryValue, maskEmail, sanitizeLogText } = require('./redactor');
const { sha256Hex, md5Hex } = require('./cryptoService');

function buildAuthError(code, message, status = 403, extra = {}) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  Object.assign(err, extra);
  return err;
}

function classifyDriveError(err) {
  const { status, reason } = extractErrorMeta(err);
  if (reason === 'invalid_grant') {
    return buildAuthError(
      'GDRIVE_TOKEN_INVALID',
      'Google Drive refresh token is invalid, expired, or revoked. Re-authorize the dedicated OnCampusFood Google account.',
      401
    );
  }
  if (reason === 'storageQuotaExceeded') {
    return buildAuthError(
      'GDRIVE_QUOTA_EXCEEDED',
      'The dedicated OnCampusFood Google Drive account has insufficient storage quota.',
      507
    );
  }
  if (reason === 'insufficientPermissions' || reason === 'insufficientFilePermissions') {
    return buildAuthError(
      'GDRIVE_INSUFFICIENT_SCOPE',
      'Google Drive token lacks the required drive.file permission.',
      403
    );
  }
  if (reason === 'accessNotConfigured') {
    return buildAuthError(
      'GDRIVE_API_DISABLED',
      'Google Drive API is not enabled in the Google Cloud project.',
      503
    );
  }
  if (status === 404 || reason === 'notFound') {
    return buildAuthError('GDRIVE_FILE_NOT_FOUND', 'Requested Google Drive file or folder was not found.', 404);
  }
  return buildAuthError(
    err?.code && typeof err.code === 'string' ? err.code : 'GDRIVE_API_ERROR',
    sanitizeLogText(err?.message || 'Google Drive API request failed.', 240),
    status >= 400 && status < 600 ? status : 502
  );
}

class GoogleDriveClient {
  constructor({ config, oauth2Client = null, driveApi = null, onTokenRefresh = null, onError = null } = {}) {
    this.config = config;
    this._oauth2Client = oauth2Client;
    this._driveApi = driveApi;
    this._onTokenRefresh = onTokenRefresh;
    this._onError = onError;
    this._folderCache = new Map(); // folderKey -> folderId
    this._managedFolderIds = new Set();
    this._lastRefreshAt = null;
    this._lastError = null;
    this._accountCache = { expiresAt: 0, value: null };
  }

  isConfigured() {
    return getMissingOAuthEnvKeys(this.config).length === 0;
  }

  _ensureClients() {
    if (this._driveApi) return { oauth2Client: this._oauth2Client, driveApi: this._driveApi };

    const missing = getMissingOAuthEnvKeys(this.config);
    if (missing.length > 0) {
      throw buildAuthError(
        'GDRIVE_NOT_CONFIGURED',
        `Google Drive OAuth configuration incomplete. Missing: ${missing.join(', ')}`,
        503,
        { missingKeys: missing }
      );
    }

    const { OAuth2Client } = require('google-auth-library');
    const { drive } = require('@googleapis/drive');

    const oauth2Client = new OAuth2Client(
      this.config.oauth.clientId,
      this.config.oauth.clientSecret,
      this.config.oauth.redirectUri
    );
    oauth2Client.setCredentials({
      refresh_token: this.config.oauth.refreshToken
    });

    oauth2Client.on('tokens', (tokens) => {
      this._lastRefreshAt = new Date().toISOString();
      // Never log raw access_token or refresh_token!
      if (typeof this._onTokenRefresh === 'function') {
        this._onTokenRefresh({
          at: this._lastRefreshAt,
          hasAccessToken: Boolean(tokens?.access_token),
          hasRefreshToken: Boolean(tokens?.refresh_token),
          expiryDate: tokens?.expiry_date || null
        });
      }
    });

    const driveApi = drive({ version: 'v3', auth: oauth2Client });
    this._oauth2Client = oauth2Client;
    this._driveApi = driveApi;
    return { oauth2Client, driveApi };
  }

  /**
   * Generates an OAuth 2.0 consent URL that ALWAYS forces explicit account selection
   * and least-privilege drive.file scope without expanding previously granted scopes.
   */
  generateAuthorizationUrl({ state, redirectUri = null } = {}) {
    if (!this.config.oauth.clientId || !this.config.oauth.clientSecret) {
      throw buildAuthError(
        'GDRIVE_OAUTH_CLIENT_MISSING',
        'Set GDRIVE_OAUTH_CLIENT_ID and GDRIVE_OAUTH_CLIENT_SECRET before starting OAuth setup.',
        400
      );
    }
    const { OAuth2Client } = require('google-auth-library');
    const tempClient = new OAuth2Client(
      this.config.oauth.clientId,
      this.config.oauth.clientSecret,
      redirectUri || this.config.oauth.redirectUri
    );
    return tempClient.generateAuthUrl({
      access_type: 'offline',
      prompt: 'select_account consent',
      scope: [...GDRIVE_SCOPES],
      include_granted_scopes: false,
      ...(state ? { state: String(state) } : {})
    });
  }

  async _callDrive(opName, fn) {
    try {
      return await withExponentialBackoff(fn, {
        maxAttempts: this.config.retry.maxAttempts,
        baseMs: this.config.retry.baseMs,
        onRetry: ({ attempt, delayMs, error }) => {
          const meta = extractErrorMeta(error);
          console.warn(
            `[GDrive] Retry ${attempt} for ${opName} in ${delayMs}ms (status=${meta.status || 'net'}, reason=${meta.reason || meta.netCode || 'transient'})`
          );
        }
      });
    } catch (err) {
      const classified = classifyDriveError(err);
      this._lastError = {
        at: new Date().toISOString(),
        operation: opName,
        code: classified.code,
        message: classified.message
      };
      if (typeof this._onError === 'function') {
        Promise.resolve(this._onError({ operation: opName, error: classified })).catch(() => {});
      }
      throw classified;
    }
  }

  async getAuthorizedAccount({ forceRefresh = false } = {}) {
    const now = Date.now();
    if (!forceRefresh && this._accountCache.value && now < this._accountCache.expiresAt) {
      return this._accountCache.value;
    }

    const { driveApi } = this._ensureClients();
    const res = await this._callDrive('about.get', () =>
      driveApi.about.get({
        fields: 'user(emailAddress,displayName,permissionId),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)'
      })
    );

    const user = res?.data?.user || {};
    const quota = res?.data?.storageQuota || {};
    const email = String(user.emailAddress || '').trim().toLowerCase();
    const info = {
      email,
      displayName: String(user.displayName || '').trim(),
      permissionId: String(user.permissionId || '').trim(),
      quotaLimitBytes: quota.limit !== undefined ? Number(quota.limit) : null,
      quotaUsageBytes: quota.usage !== undefined ? Number(quota.usage) : null,
      quotaDriveBytes: quota.usageInDrive !== undefined ? Number(quota.usageInDrive) : null,
      quotaTrashBytes: quota.usageInDriveTrash !== undefined ? Number(quota.usageInDriveTrash) : null
    };
    this._accountCache = { expiresAt: now + 60 * 1000, value: info };
    return info;
  }

  /**
   * Hard safety gate before ANY write/upload to Google Drive:
   *  1. GDRIVE_ENABLED must be true
   *  2. OAuth credentials must be valid
   *  3. GDRIVE_ALLOWED_EMAIL must be configured and EXACTLY match the authorized Drive account
   *  4. GDRIVE_UPLOAD_APPROVED must be true (explicit human confirmation before the first upload)
   */
  async assertUploadAllowed() {
    if (!this.config.enabled) {
      throw buildAuthError(
        'GDRIVE_DISABLED',
        'Google Drive integration is currently disabled (set GDRIVE_ENABLED=true when ready).',
        503
      );
    }
    const account = await this.getAuthorizedAccount();
    if (!account.email) {
      throw buildAuthError(
        'GDRIVE_ACCOUNT_UNKNOWN',
        'Could not verify the authorized Google account email address.',
        403
      );
    }
    if (!this.config.allowedEmail) {
      throw buildAuthError(
        'GDRIVE_ALLOWED_EMAIL_MISSING',
        `Upload blocked: authorized account is ${account.email}, but GDRIVE_ALLOWED_EMAIL is not configured in backend environment. Set GDRIVE_ALLOWED_EMAIL to your dedicated OnCampusFood business Gmail to pin uploads.`,
        403,
        { authorizedEmail: account.email }
      );
    }
    if (account.email !== this.config.allowedEmail) {
      throw buildAuthError(
        'GDRIVE_ACCOUNT_MISMATCH',
        `Upload blocked: authorized account (${maskEmail(account.email)}) does not match GDRIVE_ALLOWED_EMAIL (${maskEmail(this.config.allowedEmail)}). Re-authorize the dedicated OnCampusFood account.`,
        403,
        { authorizedEmailMasked: maskEmail(account.email) }
      );
    }
    if (!this.config.uploadApproved) {
      throw buildAuthError(
        'GDRIVE_UPLOAD_NOT_APPROVED',
        `Upload blocked pending your explicit confirmation: verified dedicated account is ${account.email}. Confirm this email and set GDRIVE_UPLOAD_APPROVED=true to enable uploads.`,
        403,
        { authorizedEmail: account.email, awaitingApproval: true }
      );
    }
    return account;
  }

  async getConnectionStatus({ liveCheck = false } = {}) {
    const missingKeys = getMissingOAuthEnvKeys(this.config);
    const base = {
      enabled: this.config.enabled,
      configured: missingKeys.length === 0,
      missingKeys,
      scope: GDRIVE_SCOPES[0],
      rootFolderName: this.config.rootFolderName,
      rootFolderId: this._folderCache.get('root') || this.config.rootFolderId || null,
      allowedEmail: this.config.allowedEmail || null,
      uploadApproved: this.config.uploadApproved,
      encryptionConfigured: this.config.encryption.keyValid,
      encryptionKeyId: this.config.encryption.keyId,
      connected: false,
      authorizedEmail: null,
      authorizedDisplayName: null,
      emailMatchesAllowed: false,
      quotaLimitBytes: null,
      quotaUsageBytes: null,
      lastTokenRefreshAt: this._lastRefreshAt,
      lastError: this._lastError
    };

    if (!this.config.enabled || missingKeys.length > 0) {
      return base;
    }

    if (!liveCheck && !this._accountCache.value) {
      return base;
    }

    try {
      const account = await this.getAuthorizedAccount({ forceRefresh: liveCheck });
      base.connected = Boolean(account.email);
      base.authorizedEmail = account.email || null;
      base.authorizedDisplayName = account.displayName || null;
      base.emailMatchesAllowed = Boolean(
        this.config.allowedEmail && account.email && account.email === this.config.allowedEmail
      );
      base.quotaLimitBytes = account.quotaLimitBytes;
      base.quotaUsageBytes = account.quotaUsageBytes;
      base.readyForUpload = Boolean(
        base.connected &&
        base.emailMatchesAllowed &&
        base.uploadApproved &&
        base.encryptionConfigured
      );
      base.lastError = this._lastError;
    } catch (err) {
      base.connected = false;
      base.readyForUpload = false;
      base.lastError = {
        at: new Date().toISOString(),
        operation: 'status_check',
        code: err.code || 'GDRIVE_API_ERROR',
        message: sanitizeLogText(err.message, 220)
      };
    }
    return base;
  }

  async _findOrCreateFolder(name, parentId = null) {
    const { driveApi } = this._ensureClients();
    const safeName = escapeDriveQueryValue(name);
    const parentClause = parentId
      ? `'${escapeDriveQueryValue(parentId)}' in parents and `
      : `'root' in parents and `;

    const q = `${parentClause}mimeType = 'application/vnd.google-apps.folder' and name = '${safeName}' and trashed = false`;
    const listRes = await this._callDrive('files.list.folder', () =>
      driveApi.files.list({
        q,
        pageSize: 5,
        fields: 'files(id,name,parents)',
        spaces: 'drive'
      })
    );

    const existing = Array.isArray(listRes?.data?.files) ? listRes.data.files[0] : null;
    if (existing?.id) {
      this._managedFolderIds.add(existing.id);
      return existing.id;
    }

    const createRes = await this._callDrive('files.create.folder', () =>
      driveApi.files.create({
        requestBody: {
          name,
          mimeType: 'application/vnd.google-apps.folder',
          ...(parentId ? { parents: [parentId] } : {}),
          appProperties: {
            ocfManaged: 'true',
            ocfApp: 'OnCampusFood'
          }
        },
        fields: 'id,name,parents'
      })
    );
    const createdId = createRes?.data?.id;
    if (!createdId) {
      throw buildAuthError('GDRIVE_FOLDER_CREATE_FAILED', `Failed to create Drive folder "${name}".`, 502);
    }
    this._managedFolderIds.add(createdId);
    return createdId;
  }

  async ensureFolderTree() {
    await this.assertUploadAllowed();

    let rootId = this._folderCache.get('root') || this.config.rootFolderId;
    if (rootId) {
      // Verify pre-configured root folder exists and is accessible under drive.file
      try {
        const { driveApi } = this._ensureClients();
        const check = await this._callDrive('files.get.root', () =>
          driveApi.files.get({ fileId: rootId, fields: 'id,mimeType,trashed' })
        );
        if (check?.data?.id && !check.data.trashed && check.data.mimeType === 'application/vnd.google-apps.folder') {
          this._folderCache.set('root', rootId);
          this._managedFolderIds.add(rootId);
        } else {
          rootId = '';
        }
      } catch {
        rootId = '';
      }
    }

    if (!rootId) {
      rootId = await this._findOrCreateFolder(this.config.rootFolderName, null);
      this._folderCache.set('root', rootId);
    }

    for (const [key, relPath] of Object.entries(FOLDER_LAYOUT)) {
      if (key === 'root' || !relPath) continue;
      if (this._folderCache.has(key)) continue;

      const segments = relPath.split('/').filter(Boolean);
      let currentParent = rootId;
      let builtPath = '';
      for (const seg of segments) {
        builtPath = builtPath ? `${builtPath}/${seg}` : seg;
        const pathCacheKey = `__path:${builtPath}`;
        if (this._folderCache.has(pathCacheKey)) {
          currentParent = this._folderCache.get(pathCacheKey);
        } else {
          currentParent = await this._findOrCreateFolder(seg, currentParent);
          this._folderCache.set(pathCacheKey, currentParent);
        }
      }
      this._folderCache.set(key, currentParent);
    }

    return Object.fromEntries(
      Object.keys(FOLDER_LAYOUT).map((k) => [k, this._folderCache.get(k) || null])
    );
  }

  async _resolveFolderId(folderKey) {
    if (!Object.prototype.hasOwnProperty.call(FOLDER_LAYOUT, folderKey)) {
      throw buildAuthError('GDRIVE_INVALID_FOLDER_KEY', `Unknown Drive folder key: ${folderKey}`, 400);
    }
    if (!this._folderCache.has(folderKey)) {
      await this.ensureFolderTree();
    }
    return this._folderCache.get(folderKey);
  }

  /**
   * Uploads a private file strictly inside an app-managed OnCampusFood folder.
   * NEVER creates public/anyone permissions, and verifies Google checksum & byte size.
   */
  async uploadPrivateFile({ folderKey, name, mimeType, buffer, appProperties = {} }) {
    await this.assertUploadAllowed();
    const payload = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const localSha256 = sha256Hex(payload);
    const localMd5 = md5Hex(payload);

    const folderId = await this._resolveFolderId(folderKey);
    const { driveApi } = this._ensureClients();

    const cleanName = String(name || 'file.bin').replace(/[\\/:\x00-\x1f]/g, '_').slice(0, 180);
    const safeProps = {};
    for (const [k, v] of Object.entries(appProperties || {})) {
      const ck = String(k).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
      if (ck) safeProps[ck] = String(v ?? '').slice(0, 100);
    }
    safeProps.ocfManaged = 'true';
    safeProps.ocfFolder = folderKey;

    const uploadRes = await this._callDrive('files.create.upload', () =>
      driveApi.files.create({
        requestBody: {
          name: cleanName,
          parents: [folderId],
          mimeType: mimeType || 'application/octet-stream',
          appProperties: safeProps
        },
        media: {
          mimeType: mimeType || 'application/octet-stream',
          body: Readable.from(payload)
        },
        fields: 'id,name,mimeType,size,sha256Checksum,md5Checksum,createdTime,parents,shared'
      })
    );

    const file = uploadRes?.data;
    if (!file?.id) {
      throw buildAuthError('GDRIVE_UPLOAD_FAILED', 'Google Drive did not return a file ID after upload.', 502);
    }

    const remoteSize = file.size !== undefined ? Number(file.size) : payload.length;
    if (remoteSize !== payload.length) {
      throw buildAuthError(
        'GDRIVE_SIZE_MISMATCH',
        `Uploaded file size mismatch (local=${payload.length}, remote=${remoteSize}).`,
        502
      );
    }

    if (file.sha256Checksum && file.sha256Checksum.toLowerCase() !== localSha256) {
      throw buildAuthError('GDRIVE_CHECKSUM_MISMATCH', 'Uploaded file SHA-256 checksum mismatch on Google Drive.', 502);
    }
    if (!file.sha256Checksum && file.md5Checksum && file.md5Checksum.toLowerCase() !== localMd5) {
      throw buildAuthError('GDRIVE_CHECKSUM_MISMATCH', 'Uploaded file MD5 checksum mismatch on Google Drive.', 502);
    }

    return {
      fileId: file.id,
      name: file.name || cleanName,
      folderKey,
      mimeType: file.mimeType || mimeType || 'application/octet-stream',
      sizeBytes: remoteSize,
      sha256: file.sha256Checksum || localSha256,
      md5: file.md5Checksum || localMd5,
      checksumVerifiedByDrive: Boolean(file.sha256Checksum || file.md5Checksum),
      shared: Boolean(file.shared),
      createdTime: file.createdTime || new Date().toISOString()
    };
  }

  async _assertFileInManagedFolder(fileId, allowedFolderKeys = null) {
    if (!fileId || !/^[a-zA-Z0-9_-]{8,128}$/.test(String(fileId))) {
      throw buildAuthError('GDRIVE_INVALID_FILE_ID', 'Invalid Google Drive file ID.', 400);
    }
    if (this._managedFolderIds.size === 0 || (allowedFolderKeys && allowedFolderKeys.some((k) => !this._folderCache.has(k)))) {
      await this.ensureFolderTree();
    }
    const { driveApi } = this._ensureClients();
    const metaRes = await this._callDrive('files.get.meta', () =>
      driveApi.files.get({
        fileId: String(fileId),
        fields: 'id,name,mimeType,size,parents,trashed,appProperties,sha256Checksum,md5Checksum'
      })
    );
    const meta = metaRes?.data;
    if (!meta?.id || meta.trashed) {
      throw buildAuthError('GDRIVE_FILE_NOT_FOUND', 'File not found or already deleted.', 404);
    }
    const parents = Array.isArray(meta.parents) ? meta.parents : [];
    const allowedIds = allowedFolderKeys
      ? new Set(allowedFolderKeys.map((k) => this._folderCache.get(k)).filter(Boolean))
      : this._managedFolderIds;

    const insideAllowed = parents.some((p) => allowedIds.has(p));
    if (!insideAllowed) {
      throw buildAuthError(
        'GDRIVE_ACCESS_DENIED',
        'Access denied: file is outside the permitted OnCampusFood Drive folder.',
        403
      );
    }
    return meta;
  }

  async downloadPrivateFile(fileId, allowedFolderKeys = null) {
    await this.assertUploadAllowed();
    const meta = await this._assertFileInManagedFolder(fileId, allowedFolderKeys);
    const { driveApi } = this._ensureClients();

    const res = await this._callDrive('files.get.media', () =>
      driveApi.files.get(
        { fileId: meta.id, alt: 'media' },
        { responseType: 'arraybuffer' }
      )
    );

    const buffer = Buffer.isBuffer(res?.data)
      ? res.data
      : Buffer.from(res?.data || []);

    return {
      meta,
      buffer
    };
  }

  async listFolderFiles(folderKey, { pageSize = 100 } = {}) {
    await this.assertUploadAllowed();
    const folderId = await this._resolveFolderId(folderKey);
    const { driveApi } = this._ensureClients();

    const allFiles = [];
    let pageToken = undefined;
    for (let page = 0; page < 20; page++) {
      const res = await this._callDrive('files.list', () =>
        driveApi.files.list({
          q: `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
          pageSize: Math.min(100, Math.max(1, Number(pageSize) || 100)),
          orderBy: 'createdTime desc',
          fields: 'nextPageToken,files(id,name,mimeType,size,createdTime,sha256Checksum,md5Checksum,appProperties,shared)',
          ...(pageToken ? { pageToken } : {})
        })
      );
      const files = Array.isArray(res?.data?.files) ? res.data.files : [];
      allFiles.push(...files);
      pageToken = res?.data?.nextPageToken;
      if (!pageToken) break;
    }
    return allFiles;
  }

  async deletePrivateFile(fileId, allowedFolderKeys = null) {
    await this.assertUploadAllowed();
    const meta = await this._assertFileInManagedFolder(fileId, allowedFolderKeys);
    const { driveApi } = this._ensureClients();
    await this._callDrive('files.delete', () =>
      driveApi.files.delete({ fileId: meta.id })
    );
    return { deleted: true, fileId: meta.id, name: meta.name };
  }
}

module.exports = {
  GoogleDriveClient,
  buildAuthError,
  classifyDriveError
};

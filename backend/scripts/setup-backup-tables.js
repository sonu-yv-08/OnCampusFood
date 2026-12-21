'use strict';

/**
 * ADDITIVE, NON-DESTRUCTIVE Appwrite table setup script for OnCampusFood backup,
 * audit logging, redacted error monitoring, private seller documents, and settlements.
 *
 * Does NOT modify or delete any existing tables (users, food_items, orders, admin_seller_chats)
 * or production data.
 *
 * Preview without calling Appwrite:
 *   node backend/scripts/setup-backup-tables.js --dry-run
 *
 * Execute when approved:
 *   node backend/scripts/setup-backup-tables.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const sdk = require('node-appwrite');

const DRY_RUN = process.argv.includes('--dry-run');
const ENDPOINT = String(process.env.APPWRITE_ENDPOINT || '').trim();
const PROJECT_ID = String(process.env.APPWRITE_PROJECT_ID || '').trim();
const API_KEY = String(process.env.APPWRITE_API_KEY || '').trim();
const DATABASE_ID = String(process.env.APPWRITE_DATABASE_ID || 'oncampusfood_DB').trim();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BACKUP_SCHEMA = {
  [String(process.env.APPWRITE_BACKUP_LOGS_TABLE_ID || 'backup_logs').trim()]: {
    name: 'backup_logs',
    columns: [
      { key: 'backupType', type: 'string', size: 32, required: true },
      { key: 'status', type: 'string', size: 32, required: true },
      { key: 'filename', type: 'string', size: 220, required: false, default: '' },
      { key: 'driveFileId', type: 'string', size: 128, required: false, default: '' },
      { key: 'manifestFileId', type: 'string', size: 128, required: false, default: '' },
      { key: 'sizeBytes', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'plaintextBytes', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'sha256', type: 'string', size: 128, required: false, default: '' },
      { key: 'keyId', type: 'string', size: 32, required: false, default: '' },
      { key: 'tableCount', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'rowCount', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'durationMs', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'verified', type: 'boolean', required: false, default: false },
      { key: 'triggeredBy', type: 'string', size: 120, required: false, default: 'system' },
      { key: 'errorMessage', type: 'string', size: 500, required: false, default: '' },
      { key: 'warningsJson', type: 'string', size: 2000, required: false, default: '[]' },
      { key: 'createdAt', type: 'integer', required: true, min: 0 }
    ],
    indexes: [
      { key: 'idx_createdAt', type: 'key', columns: ['createdAt'] },
      { key: 'idx_status', type: 'key', columns: ['status'] },
      { key: 'idx_backupType', type: 'key', columns: ['backupType'] }
    ]
  },
  [String(process.env.APPWRITE_AUDIT_LOGS_TABLE_ID || 'audit_logs').trim()]: {
    name: 'audit_logs',
    columns: [
      { key: 'actorId', type: 'string', size: 100, required: true },
      { key: 'actorEmailMasked', type: 'string', size: 120, required: false, default: '' },
      { key: 'action', type: 'string', size: 80, required: true },
      { key: 'resourceType', type: 'string', size: 60, required: false, default: '' },
      { key: 'resourceId', type: 'string', size: 128, required: false, default: '' },
      { key: 'status', type: 'string', size: 32, required: false, default: 'ok' },
      { key: 'detailsJson', type: 'string', size: 2500, required: false, default: '{}' },
      { key: 'ipHash', type: 'string', size: 32, required: false, default: '' },
      { key: 'createdAt', type: 'integer', required: true, min: 0 }
    ],
    indexes: [
      { key: 'idx_createdAt', type: 'key', columns: ['createdAt'] },
      { key: 'idx_action', type: 'key', columns: ['action'] }
    ]
  },
  [String(process.env.APPWRITE_SYSTEM_ERROR_LOGS_TABLE_ID || 'system_error_logs').trim()]: {
    name: 'system_error_logs',
    columns: [
      { key: 'category', type: 'string', size: 50, required: true },
      { key: 'severity', type: 'string', size: 20, required: false, default: 'error' },
      { key: 'method', type: 'string', size: 12, required: false, default: '' },
      { key: 'route', type: 'string', size: 200, required: false, default: '' },
      { key: 'statusCode', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'errorCode', type: 'string', size: 80, required: false, default: '' },
      { key: 'message', type: 'string', size: 500, required: false, default: '' },
      { key: 'createdAt', type: 'integer', required: true, min: 0 }
    ],
    indexes: [
      { key: 'idx_createdAt', type: 'key', columns: ['createdAt'] },
      { key: 'idx_category', type: 'key', columns: ['category'] }
    ]
  },
  [String(process.env.APPWRITE_SELLER_DOCS_TABLE_ID || 'seller_documents').trim()]: {
    name: 'seller_documents',
    columns: [
      { key: 'sellerId', type: 'string', size: 100, required: true },
      { key: 'sellerShopName', type: 'string', size: 150, required: false, default: '' },
      { key: 'docType', type: 'string', size: 40, required: true },
      { key: 'originalFilename', type: 'string', size: 200, required: false, default: '' },
      { key: 'mimeType', type: 'string', size: 100, required: false, default: 'application/octet-stream' },
      { key: 'driveFileId', type: 'string', size: 128, required: true },
      { key: 'sizeBytes', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'encryptedBytes', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'sha256', type: 'string', size: 128, required: false, default: '' },
      { key: 'keyId', type: 'string', size: 32, required: false, default: '' },
      { key: 'encrypted', type: 'boolean', required: false, default: true },
      { key: 'verificationStatus', type: 'string', size: 32, required: false, default: 'pending' },
      { key: 'notes', type: 'string', size: 400, required: false, default: '' },
      { key: 'uploadedBy', type: 'string', size: 100, required: false, default: '' },
      { key: 'createdAt', type: 'integer', required: true, min: 0 }
    ],
    indexes: [
      { key: 'idx_sellerId', type: 'key', columns: ['sellerId'] },
      { key: 'idx_docType', type: 'key', columns: ['docType'] },
      { key: 'idx_createdAt', type: 'key', columns: ['createdAt'] }
    ]
  },
  [String(process.env.APPWRITE_SETTLEMENTS_TABLE_ID || 'settlements').trim()]: {
    name: 'settlements',
    columns: [
      { key: 'orderId', type: 'string', size: 120, required: true },
      { key: 'sellerId', type: 'string', size: 120, required: false, default: '' },
      { key: 'utrNumber', type: 'string', size: 40, required: false, default: '' },
      { key: 'grossAmount', type: 'float', required: false, min: 0, default: 0 },
      { key: 'commissionAmount', type: 'float', required: false, min: 0, default: 0 },
      { key: 'netPayoutAmount', type: 'float', required: false, min: 0, default: 0 },
      { key: 'settlementRef', type: 'string', size: 120, required: false, default: '' },
      { key: 'status', type: 'string', size: 32, required: false, default: 'settled' },
      { key: 'settledBy', type: 'string', size: 100, required: false, default: '' },
      { key: 'notes', type: 'string', size: 400, required: false, default: '' },
      { key: 'createdAt', type: 'integer', required: true, min: 0 }
    ],
    indexes: [
      { key: 'idx_orderId', type: 'key', columns: ['orderId'] },
      { key: 'idx_sellerId', type: 'key', columns: ['sellerId'] },
      { key: 'idx_createdAt', type: 'key', columns: ['createdAt'] }
    ]
  },
  [String(process.env.APPWRITE_COMMUNITY_TABLE_ID || 'community_messages').trim()]: {
    name: 'community_messages',
    columns: [
      { key: 'college', type: 'string', size: 150, required: true },
      { key: 'senderId', type: 'string', size: 100, required: true },
      { key: 'senderName', type: 'string', size: 100, required: true },
      { key: 'senderRole', type: 'string', size: 24, required: false, default: 'customer' },
      { key: 'text', type: 'string', size: 220, required: false, default: '' },
      { key: 'imageDriveFileId', type: 'string', size: 128, required: false, default: '' },
      { key: 'imageMimeType', type: 'string', size: 40, required: false, default: '' },
      { key: 'imageSizeBytes', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'reportCount', type: 'integer', required: false, min: 0, default: 0 },
      { key: 'expiresAt', type: 'integer', required: true, min: 0 },
      { key: 'createdAt', type: 'integer', required: true, min: 0 }
    ],
    indexes: [
      { key: 'idx_college_created', type: 'key', columns: ['college', 'createdAt'] },
      { key: 'idx_expiresAt', type: 'key', columns: ['expiresAt'] }
    ]
  }
};

async function run() {
  if (DRY_RUN) {
    console.log(`[DRY RUN] Additive tables to create in database "${DATABASE_ID}":`);
    for (const [tableId, def] of Object.entries(BACKUP_SCHEMA)) {
      console.log(`  - ${tableId}: ${def.columns.length} columns, ${def.indexes.length} indexes`);
    }
    return;
  }

  if (!ENDPOINT || !PROJECT_ID || !API_KEY) {
    console.error('Missing APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, or APPWRITE_API_KEY.');
    process.exit(1);
  }

  const client = new sdk.Client()
    .setEndpoint(ENDPOINT)
    .setProject(PROJECT_ID)
    .setKey(API_KEY);
  const tablesDB = new sdk.TablesDB(client);

  for (const [tableId, def] of Object.entries(BACKUP_SCHEMA)) {
    let exists = false;
    try {
      await tablesDB.getTable({ databaseId: DATABASE_ID, tableId });
      exists = true;
      console.log(`Table "${tableId}" already exists.`);
    } catch (err) {
      if (err?.code !== 404) throw err;
    }

    if (!exists) {
      await tablesDB.createTable({
        databaseId: DATABASE_ID,
        tableId,
        name: def.name,
        permissions: [] // Strict server-side API-key access only — zero public reads!
      });
      console.log(`Created private table "${tableId}".`);
    }

    for (const col of def.columns) {
      try {
        const defVal = col.required ? undefined : col.default;
        if (col.type === 'string') {
          await tablesDB.createStringColumn({ databaseId: DATABASE_ID, tableId, key: col.key, size: col.size, required: Boolean(col.required), default: defVal, array: false });
        } else if (col.type === 'integer') {
          await tablesDB.createIntegerColumn({ databaseId: DATABASE_ID, tableId, key: col.key, required: Boolean(col.required), min: col.min, default: defVal, array: false });
        } else if (col.type === 'float') {
          await tablesDB.createFloatColumn({ databaseId: DATABASE_ID, tableId, key: col.key, required: Boolean(col.required), min: col.min, default: defVal, array: false });
        } else if (col.type === 'boolean') {
          await tablesDB.createBooleanColumn({ databaseId: DATABASE_ID, tableId, key: col.key, required: Boolean(col.required), default: defVal, array: false });
        }
        console.log(`  [+] ${tableId}.${col.key} (${col.type})`);
        await sleep(250);
      } catch (err) {
        if (err?.code === 409) {
          console.log(`  [=] ${tableId}.${col.key} already exists`);
        } else {
          console.error(`  [!] ${tableId}.${col.key} failed: ${err.message}`);
        }
      }
    }

    await sleep(1500);
    for (const idx of def.indexes) {
      try {
        await tablesDB.createIndex({
          databaseId: DATABASE_ID,
          tableId,
          key: idx.key,
          type: idx.type,
          columns: idx.columns
        });
        console.log(`  [*] index ${tableId}.${idx.key}`);
        await sleep(250);
      } catch (err) {
        if (err?.code === 409) {
          console.log(`  [=] index ${tableId}.${idx.key} already exists`);
        } else {
          console.error(`  [!] index ${tableId}.${idx.key} failed: ${err.message}`);
        }
      }
    }
  }

  console.log('\nAdditive backup/audit/docs/settlements Appwrite setup complete!');
}

run().catch((err) => {
  console.error('Additive setup error:', err?.message || err);
  process.exit(1);
});

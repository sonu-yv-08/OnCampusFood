'use strict';

/**
 * Verifies an encrypted OnCampusFood backup archive (.ocfbk) offline and optionally
 * restores into a SEPARATE staging/recovery Appwrite database (never overwrites production DB).
 *
 * Verify only (safe, zero DB writes):
 *   node backend/scripts/verify-restore.js --file ./backup.ocfbk
 *
 * Extract decrypted JSON locally (delete after inspection!):
 *   node backend/scripts/verify-restore.js --file ./backup.ocfbk --export-json ./decrypted.json
 *
 * Restore into a brand-new/empty recovery database ID:
 *   node backend/scripts/verify-restore.js --file ./backup.ocfbk --restore-to-target-database recovery_db_2026 --confirm-restore
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const { loadGDriveConfig } = require('../src/gdrive/config');
const { decryptBuffer, sha256Hex } = require('../src/gdrive/cryptoService');

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return '';
  return String(process.argv[idx + 1] || '').trim();
}

function stripSystemFields(row) {
  const clean = { ...row };
  delete clean.$id;
  delete clean.$collectionId;
  delete clean.$databaseId;
  delete clean.$tableId;
  delete clean.$createdAt;
  delete clean.$updatedAt;
  delete clean.$sequence;
  delete clean.$permissions;
  return clean;
}

async function restoreIntoTargetDatabase(snapshot, targetDbId) {
  const prodDbId = String(process.env.APPWRITE_DATABASE_ID || 'oncampusfood_DB').trim();
  if (!targetDbId || targetDbId === prodDbId) {
    throw new Error(`Safety lock: refusing to restore directly into active production database "${prodDbId}". Provide a separate recovery database ID.`);
  }

  const endpoint = String(process.env.APPWRITE_ENDPOINT || '').trim();
  const projectId = String(process.env.APPWRITE_PROJECT_ID || '').trim();
  const apiKey = String(process.env.APPWRITE_API_KEY || '').trim();
  if (!endpoint || !projectId || !apiKey) {
    throw new Error('Missing APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, or APPWRITE_API_KEY.');
  }

  const sdk = require('node-appwrite');
  const client = new sdk.Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  const tablesDB = new sdk.TablesDB(client);

  try {
    await tablesDB.get({ databaseId: targetDbId });
    console.log(`Target database "${targetDbId}" already exists.`);
  } catch (err) {
    if (err?.code !== 404) throw err;
    await tablesDB.create({ databaseId: targetDbId, name: targetDbId });
    console.log(`Created recovery database "${targetDbId}".`);
  }

  for (const [tableId, tableDef] of Object.entries(snapshot.schema || {})) {
    try {
      await tablesDB.getTable({ databaseId: targetDbId, tableId });
    } catch (err) {
      if (err?.code !== 404) throw err;
      await tablesDB.createTable({
        databaseId: targetDbId,
        tableId,
        name: tableDef.name || tableId,
        permissions: Array.isArray(tableDef.$permissions) ? tableDef.$permissions : []
      });
    }

    for (const col of tableDef.columns || []) {
      try {
        const type = String(col.type || '').toLowerCase();
        if (type === 'string') {
          await tablesDB.createStringColumn({
            databaseId: targetDbId,
            tableId,
            key: col.key,
            size: col.size || 255,
            required: Boolean(col.required),
            default: col.required ? undefined : (col.default ?? undefined),
            array: Boolean(col.array)
          });
        } else if (type === 'integer') {
          await tablesDB.createIntegerColumn({
            databaseId: targetDbId,
            tableId,
            key: col.key,
            required: Boolean(col.required),
            min: col.min ?? undefined,
            max: col.max ?? undefined,
            default: col.required ? undefined : (col.default ?? undefined),
            array: Boolean(col.array)
          });
        } else if (type === 'double' || type === 'float') {
          await tablesDB.createFloatColumn({
            databaseId: targetDbId,
            tableId,
            key: col.key,
            required: Boolean(col.required),
            min: col.min ?? undefined,
            max: col.max ?? undefined,
            default: col.required ? undefined : (col.default ?? undefined),
            array: Boolean(col.array)
          });
        } else if (type === 'boolean') {
          await tablesDB.createBooleanColumn({
            databaseId: targetDbId,
            tableId,
            key: col.key,
            required: Boolean(col.required),
            default: col.required ? undefined : (col.default ?? undefined),
            array: Boolean(col.array)
          });
        }
      } catch (err) {
        if (err?.code !== 409) {
          console.warn(`  [!] column ${tableId}.${col.key}: ${err.message}`);
        }
      }
    }

    const rows = Array.isArray(snapshot.data?.[tableId]) ? snapshot.data[tableId] : [];
    let restored = 0;
    for (const row of rows) {
      const rowId = String(row.$id || sdk.ID.unique());
      const cleanData = stripSystemFields(row);
      const perms = Array.isArray(row.$permissions) ? row.$permissions : undefined;
      try {
        await tablesDB.upsertRow({
          databaseId: targetDbId,
          tableId,
          rowId,
          data: cleanData,
          ...(perms ? { permissions: perms } : {})
        });
        restored += 1;
      } catch (err) {
        console.warn(`  [!] row ${tableId}/${rowId}: ${err.message}`);
      }
    }
    console.log(`Restored table "${tableId}": ${restored}/${rows.length} rows.`);
  }
}

async function main() {
  const filePath = getArgValue('--file');
  if (!filePath || !fs.existsSync(filePath)) {
    console.error('Usage: node backend/scripts/verify-restore.js --file <path/to/backup.ocfbk>');
    process.exit(1);
  }

  const config = loadGDriveConfig(process.env);
  if (!config.encryption.keyValid) {
    console.error('Missing or invalid BACKUP_ENCRYPTION_KEY (64-hex chars required).');
    process.exit(1);
  }

  const encrypted = fs.readFileSync(filePath);
  const { plain, header, sha256 } = decryptBuffer(encrypted, config.encryption);
  const snapshot = JSON.parse(plain.toString('utf8'));

  console.log('\n=== Backup Integrity Verification PASSED ===');
  console.log('File:', path.resolve(filePath));
  console.log('Format:', snapshot.format, 'v' + snapshot.version);
  console.log('Backup Type:', snapshot.backupType);
  console.log('Created At:', snapshot.createdAt);
  console.log('Database ID:', snapshot.databaseId);
  console.log('Encryption:', `${header.alg} (keyId=${header.keyId})`);
  console.log('Encrypted Size:', encrypted.length, 'bytes');
  console.log('Plaintext Size:', plain.length, 'bytes');
  console.log('Plaintext SHA-256:', sha256);

  let hashErrors = 0;
  console.log('\nTable Summary:');
  for (const [tableId, rows] of Object.entries(snapshot.data || {})) {
    const arr = Array.isArray(rows) ? rows : [];
    const expected = snapshot?.integrity?.perTableSha256?.[tableId];
    const actual = sha256Hex(Buffer.from(JSON.stringify(arr), 'utf8'));
    const ok = !expected || expected === actual;
    if (!ok) hashErrors += 1;
    console.log(`  - ${tableId}: ${arr.length} rows [${ok ? 'HASH OK' : 'HASH MISMATCH'}]`);
  }

  if (hashErrors > 0) {
    console.error(`\nFAILED: ${hashErrors} table checksum mismatch(es) detected!`);
    process.exit(2);
  }

  console.log(`Auth Users Metadata: ${snapshot?.users?.count ?? 0}`);
  console.log(`Storage Buckets: ${snapshot?.storage?.buckets?.length ?? 0} (${snapshot?.storage?.filesCount ?? 0} files inventoried)`);
  if (Array.isArray(snapshot.warnings) && snapshot.warnings.length) {
    console.log('\nNotices / Warnings:');
    snapshot.warnings.forEach((w) => console.log('  *', w));
  }

  const exportPath = getArgValue('--export-json');
  if (exportPath) {
    fs.writeFileSync(exportPath, plain, { mode: 0o600 });
    console.log(`\nExported decrypted JSON to ${path.resolve(exportPath)} (delete securely after inspection!).`);
  }

  const targetDb = getArgValue('--restore-to-target-database');
  if (targetDb) {
    if (!process.argv.includes('--confirm-restore')) {
      console.error('\nRefusing to restore without --confirm-restore flag.');
      process.exit(1);
    }
    await restoreIntoTargetDatabase(snapshot, targetDb);
  }
}

main().catch((err) => {
  console.error('Verification/Restore failed:', err?.message || err);
  process.exit(1);
});

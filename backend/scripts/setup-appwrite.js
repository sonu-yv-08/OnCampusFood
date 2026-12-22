const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const sdk = require('node-appwrite');

const ENDPOINT = String(process.env.APPWRITE_ENDPOINT || '').trim();
const PROJECT_ID = String(process.env.APPWRITE_PROJECT_ID || '').trim();
const API_KEY = String(process.env.APPWRITE_API_KEY || '').trim();
const DATABASE_ID = String(process.env.APPWRITE_DATABASE_ID || 'oncampusfood_DB').trim();

if (!ENDPOINT || !PROJECT_ID || !API_KEY) {
  console.error('Missing APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, or APPWRITE_API_KEY.');
  process.exit(1);
}

const client = new sdk.Client()
  .setEndpoint(ENDPOINT)
  .setProject(PROJECT_ID)
  .setKey(API_KEY);

const hasTablesDB = typeof sdk.TablesDB === 'function';
const api = hasTablesDB ? new sdk.TablesDB(client) : new sdk.Databases(client);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SCHEMA = {
  food_items: {
    name: 'food_items',
    columns: [
      { key: 'name', type: 'string', size: 255, required: true },
      { key: 'price', type: 'float', required: true, min: 0 },
      { key: 'category', type: 'string', size: 100, required: true },
      { key: 'shopName', type: 'string', size: 150, required: false, default: 'Campus Kitchen' },
      { key: 'college', type: 'string', size: 150, required: false, default: '' },
      { key: 'sellerId', type: 'string', size: 100, required: false, default: 'campus_store' },
      { key: 'sellerPhone', type: 'string', size: 30, required: false, default: '' },
      { key: 'sellerWhatsapp', type: 'string', size: 30, required: false, default: '' },
      { key: 'image', type: 'string', size: 500, required: false, default: '' },
      { key: 'inStock', type: 'boolean', required: false, default: true },
      { key: 'isTop', type: 'boolean', required: false, default: false },
      { key: 'isCustom', type: 'boolean', required: false, default: false },
      { key: 'isCustomProduct', type: 'boolean', required: false, default: false },
      { key: 'stockQuantity', type: 'integer', required: false, min: 0, default: 10 },
      { key: 'createdAt', type: 'integer', required: false, min: 0 }
    ],
    indexes: [
      { key: 'idx_sellerId', type: 'key', columns: ['sellerId'] },
      { key: 'idx_college', type: 'key', columns: ['college'] },
      { key: 'idx_category', type: 'key', columns: ['category'] }
    ]
  },
  orders: {
    name: 'orders',
    columns: [
      { key: 'customerId', type: 'string', size: 120, required: true },
      { key: 'customerName', type: 'string', size: 150, required: false, default: '' },
      { key: 'customerPhone', type: 'string', size: 30, required: false, default: '' },
      { key: 'sellerPhone', type: 'string', size: 30, required: false, default: '' },
      { key: 'sellerWhatsapp', type: 'string', size: 30, required: false, default: '' },
      { key: 'college', type: 'string', size: 150, required: false, default: '' },
      { key: 'deliveryAddress', type: 'string', size: 300, required: true },
      { key: 'items', type: 'string', size: 4000, required: true },
      { key: 'sellerId', type: 'string', size: 120, required: false, default: 'campus_store' },
      { key: 'sellerIds', type: 'string', size: 1000, required: false, default: '[]' },
      { key: 'totalAmount', type: 'float', required: true, min: 0 },
      { key: 'paymentMethod', type: 'string', size: 30, required: true },
      { key: 'utrNumber', type: 'string', size: 30, required: false },
      { key: 'paymentStatus', type: 'string', size: 60, required: false, default: 'Verification Pending' },
      { key: 'orderStatus', type: 'string', size: 80, required: false, default: 'Pending Seller Approval' },
      { key: 'placedAt', type: 'integer', required: false, min: 0 },
      { key: 'deliveredAt', type: 'string', size: 60, required: false, default: '' },
      { key: 'closedAt', type: 'string', size: 60, required: false, default: '' },
      { key: 'closeReason', type: 'string', size: 200, required: false, default: '' },
      { key: 'createdAt', type: 'integer', required: false, min: 0 },
      { key: 'updatedAt', type: 'integer', required: false, min: 0 },
      { key: 'chat', type: 'string', size: 1500, required: false, default: '[]' }
    ],
    indexes: [
      { key: 'idx_customerId', type: 'key', columns: ['customerId'] },
      { key: 'idx_utrNumber', type: 'key', columns: ['utrNumber'] }
    ]
  },
  users: {
    name: 'users',
    columns: [
      { key: 'name', type: 'string', size: 150, required: true },
      { key: 'email', type: 'string', size: 180, required: true },
      { key: 'password', type: 'string', size: 255, required: true },
      { key: 'phone', type: 'string', size: 30, required: false, default: '' },
      { key: 'whatsappNumber', type: 'string', size: 30, required: false, default: '' },
      { key: 'appwriteUserId', type: 'string', size: 150, required: false, default: '' },
      { key: 'firebaseUid', type: 'string', size: 150, required: false, default: '' },
      { key: 'authProvider', type: 'string', size: 30, required: false, default: 'email' },
      { key: 'passwordSetByUser', type: 'boolean', required: false, default: true },
      { key: 'isEmailVerified', type: 'boolean', required: false, default: false },
      { key: 'role', type: 'string', size: 30, required: false, default: 'customer' },
      { key: 'college', type: 'string', size: 150, required: false, default: '' },
      { key: 'collegeApproved', type: 'boolean', required: false, default: false },
      { key: 'collegeRequestPending', type: 'boolean', required: false, default: false },
      { key: 'collegeRequestStatus', type: 'string', size: 40, required: false, default: 'none' },
      { key: 'requestedCollege', type: 'string', size: 150, required: false, default: '' },
      { key: 'hostelTower', type: 'string', size: 100, required: false, default: '' },
      { key: 'roomNumber', type: 'string', size: 50, required: false, default: '' },
      { key: 'shopName', type: 'string', size: 150, required: false, default: '' },
      { key: 'shopOpen', type: 'boolean', required: false, default: false },
      { key: 'sellerUpiHolderName', type: 'string', size: 120, required: false, default: '' },
      { key: 'upiHolderName', type: 'string', size: 120, required: false, default: '' },
      { key: 'sellerUpiId', type: 'string', size: 256, required: false, default: '' },
      { key: 'upiId', type: 'string', size: 256, required: false, default: '' },
      { key: 'profilePhoto', type: 'string', size: 500, required: false, default: '' },
      { key: 'verificationPhoto', type: 'string', size: 500, required: false, default: '' },
      { key: 'hasHumanFace', type: 'boolean', required: false, default: false },
      { key: 'isApproved', type: 'boolean', required: false, default: true },
      { key: 'sellerRequestPending', type: 'boolean', required: false, default: false },
      { key: 'sellerRequestStatus', type: 'string', size: 40, required: false, default: 'none' },
      { key: 'adminSellerChat', type: 'string', size: 4000, required: false, default: '[]' },
      { key: 'createdAt', type: 'integer', required: false, min: 0 }
    ],
    indexes: [
      { key: 'idx_email', type: 'unique', columns: ['email'] },
      { key: 'idx_phone', type: 'key', columns: ['phone'] },
      { key: 'idx_role', type: 'key', columns: ['role'] }
    ]
  },
  admin_seller_chats: {
    name: 'admin_seller_chats',
    columns: [
      { key: 'sellerId', type: 'string', size: 120, required: true },
      { key: 'messages', type: 'string', size: 4000, required: false, default: '[]' },
      { key: 'updatedAt', type: 'integer', required: false, min: 0 }
    ],
    indexes: [
      { key: 'idx_sellerId', type: 'key', columns: ['sellerId'] }
    ]
  }
};

async function ensureTable(tableId, name) {
  try {
    if (hasTablesDB && typeof api.getTable === 'function') {
      await api.getTable({ databaseId: DATABASE_ID, tableId });
      console.log(`Table "${tableId}" already exists.`);
      return;
    }
    if (typeof api.getCollection === 'function') {
      await api.getCollection(DATABASE_ID, tableId);
      console.log(`Collection "${tableId}" already exists.`);
      return;
    }
  } catch (err) {
    if (err?.code !== 404) throw err;
  }

  if (hasTablesDB && typeof api.createTable === 'function') {
    await api.createTable({
      databaseId: DATABASE_ID,
      tableId,
      name,
      permissions: []
    });
  } else {
    await api.createCollection(DATABASE_ID, tableId, name, []);
  }
  console.log(`Created table/collection "${tableId}".`);
}

async function createColumn(tableId, col) {
  const isRequired = Boolean(col.required);
  const defVal = isRequired ? undefined : col.default;

  if (hasTablesDB) {
    if (col.type === 'string' && typeof api.createStringColumn === 'function') {
      await api.createStringColumn({
        databaseId: DATABASE_ID,
        tableId,
        key: col.key,
        size: col.size,
        required: isRequired,
        default: defVal,
        array: false
      });
    } else if (col.type === 'integer' && typeof api.createIntegerColumn === 'function') {
      await api.createIntegerColumn({
        databaseId: DATABASE_ID,
        tableId,
        key: col.key,
        required: isRequired,
        min: col.min,
        default: defVal,
        array: false
      });
    } else if (col.type === 'float' && typeof api.createFloatColumn === 'function') {
      await api.createFloatColumn({
        databaseId: DATABASE_ID,
        tableId,
        key: col.key,
        required: isRequired,
        min: col.min,
        default: defVal,
        array: false
      });
    } else if (col.type === 'boolean' && typeof api.createBooleanColumn === 'function') {
      await api.createBooleanColumn({
        databaseId: DATABASE_ID,
        tableId,
        key: col.key,
        required: isRequired,
        default: defVal,
        array: false
      });
    }
  } else {
    if (col.type === 'string') {
      await api.createStringAttribute(DATABASE_ID, tableId, col.key, col.size, isRequired, defVal, false);
    } else if (col.type === 'integer') {
      await api.createIntegerAttribute(DATABASE_ID, tableId, col.key, isRequired, col.min, undefined, defVal, false);
    } else if (col.type === 'float') {
      await api.createFloatAttribute(DATABASE_ID, tableId, col.key, isRequired, col.min, undefined, defVal, false);
    } else if (col.type === 'boolean') {
      await api.createBooleanAttribute(DATABASE_ID, tableId, col.key, isRequired, defVal, false);
    }
  }
}

async function createIndex(tableId, idx) {
  const cols = idx.columns || idx.attributes || [];
  if (hasTablesDB && typeof api.createIndex === 'function') {
    await api.createIndex({
      databaseId: DATABASE_ID,
      tableId,
      key: idx.key,
      type: idx.type,
      columns: cols
    });
  } else if (typeof api.createIndex === 'function') {
    await api.createIndex(DATABASE_ID, tableId, idx.key, idx.type, cols);
  }
}

async function run() {
  for (const [tableId, def] of Object.entries(SCHEMA)) {
    await ensureTable(tableId, def.name);
    for (const col of def.columns) {
      try {
        await createColumn(tableId, col);
        console.log(`  [+] ${tableId}.${col.key} (${col.type})`);
        await sleep(250);
      } catch (err) {
        if (err?.code === 409) {
          console.log(`  [=] ${tableId}.${col.key} already exists (skipped)`);
        } else {
          console.error(`  [!] ${tableId}.${col.key} failed: ${err.message}`);
        }
      }
    }
    await sleep(1500);
    for (const idx of def.indexes || []) {
      try {
        await createIndex(tableId, idx);
        console.log(`  [*] index ${tableId}.${idx.key}`);
        await sleep(250);
      } catch (err) {
        if (err?.code === 409) {
          console.log(`  [=] index ${tableId}.${idx.key} already exists (skipped)`);
        } else {
          console.error(`  [!] index ${tableId}.${idx.key} failed: ${err.message}`);
        }
      }
    }
  }
  console.log('\nAppwrite schema setup complete!');
}

run().catch((err) => {
  console.error('Setup script error:', err);
  process.exit(1);
});
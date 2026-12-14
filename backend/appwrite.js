const sdk = require('node-appwrite');

const ENDPOINT = String(process.env.APPWRITE_ENDPOINT || '').trim();
const PROJECT_ID = String(process.env.APPWRITE_PROJECT_ID || '').trim();
const API_KEY = String(process.env.APPWRITE_API_KEY || '').trim();
const DATABASE_ID = String(process.env.APPWRITE_DATABASE_ID || 'oncampusfood_DB').trim();

function isAppwriteConfigured() {
  return Boolean(ENDPOINT && PROJECT_ID && API_KEY);
}

if (!isAppwriteConfigured()) {
  console.warn('Appwrite env vars missing (APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, APPWRITE_API_KEY).');
}

const client = new sdk.Client()
  .setEndpoint(ENDPOINT)
  .setProject(PROJECT_ID)
  .setKey(API_KEY);

const tablesDB = typeof sdk.TablesDB === 'function' ? new sdk.TablesDB(client) : null;
const databases = typeof sdk.Databases === 'function' ? new sdk.Databases(client) : null;

const TABLES = {
  users: String(process.env.APPWRITE_USERS_TABLE_ID || 'users').trim(),
  foodItems: String(process.env.APPWRITE_FOOD_TABLE_ID || 'food_items').trim(),
  orders: String(process.env.APPWRITE_ORDERS_TABLE_ID || 'orders').trim(),
  adminSellerChats: String(process.env.APPWRITE_ADMIN_CHATS_TABLE_ID || 'admin_seller_chats').trim()
};

function normalizeRow(row = {}) {
  if (!row || typeof row !== 'object') return {};
  const id = row.$id || row._id || row.id || '';
  const clean = { ...row };
  delete clean.$id;
  delete clean.$sequence;
  delete clean.$createdAt;
  delete clean.$updatedAt;
  delete clean.$permissions;
  delete clean.$databaseId;
  delete clean.$tableId;
  delete clean.$collectionId;
  return {
    ...clean,
    _id: id,
    id
  };
}

async function listRows(tableId, queries = []) {
  if (tablesDB && typeof tablesDB.listRows === 'function') {
    try {
      const res = await tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId,
        queries
      });
      const rows = Array.isArray(res?.rows) ? res.rows : (Array.isArray(res?.documents) ? res.documents : []);
      return rows.map(normalizeRow);
    } catch (tablesErr) {
      if (!databases || typeof databases.listDocuments !== 'function') {
        throw tablesErr;
      }
      try {
        const res = await databases.listDocuments(DATABASE_ID, tableId, queries);
        const docs = Array.isArray(res?.documents) ? res.documents : [];
        return docs.map(normalizeRow);
      } catch {
        throw tablesErr;
      }
    }
  }

  const res = await databases.listDocuments(DATABASE_ID, tableId, queries);
  const docs = Array.isArray(res?.documents) ? res.documents : [];
  return docs.map(normalizeRow);
}

async function getRow(tableId, rowId) {
  try {
    if (tablesDB && typeof tablesDB.getRow === 'function') {
      try {
        const row = await tablesDB.getRow({
          databaseId: DATABASE_ID,
          tableId,
          rowId
        });
        return normalizeRow(row);
      } catch (tablesErr) {
        if (tablesErr?.code === 404) return null;
        if (!databases || typeof databases.getDocument !== 'function') throw tablesErr;
      }
    }
    const doc = await databases.getDocument(DATABASE_ID, tableId, rowId);
    return normalizeRow(doc);
  } catch (err) {
    if (err?.code === 404) return null;
    throw err;
  }
}

async function createRow(tableId, data, rowId = sdk.ID.unique()) {
  if (tablesDB && typeof tablesDB.createRow === 'function') {
    try {
      const row = await tablesDB.createRow({
        databaseId: DATABASE_ID,
        tableId,
        rowId,
        data
      });
      return normalizeRow(row);
    } catch (tablesErr) {
      if (!databases || typeof databases.createDocument !== 'function') throw tablesErr;
    }
  }
  const doc = await databases.createDocument(DATABASE_ID, tableId, rowId, data);
  return normalizeRow(doc);
}

async function updateRow(tableId, rowId, data) {
  if (tablesDB && typeof tablesDB.updateRow === 'function') {
    try {
      const row = await tablesDB.updateRow({
        databaseId: DATABASE_ID,
        tableId,
        rowId,
        data
      });
      return normalizeRow(row);
    } catch (tablesErr) {
      if (!databases || typeof databases.updateDocument !== 'function') throw tablesErr;
    }
  }
  const doc = await databases.updateDocument(DATABASE_ID, tableId, rowId, data);
  return normalizeRow(doc);
}

async function upsertRow(tableId, rowId, data) {
  if (tablesDB && typeof tablesDB.upsertRow === 'function') {
    try {
      const row = await tablesDB.upsertRow({
        databaseId: DATABASE_ID,
        tableId,
        rowId,
        data
      });
      return normalizeRow(row);
    } catch {
      // Fallback below
    }
  }
  const existing = await getRow(tableId, rowId);
  if (existing) {
    return updateRow(tableId, rowId, data);
  }
  return createRow(tableId, data, rowId);
}

async function deleteRow(tableId, rowId) {
  if (tablesDB && typeof tablesDB.deleteRow === 'function') {
    try {
      await tablesDB.deleteRow({
        databaseId: DATABASE_ID,
        tableId,
        rowId
      });
      return true;
    } catch (tablesErr) {
      if (!databases || typeof databases.deleteDocument !== 'function') throw tablesErr;
    }
  }
  await databases.deleteDocument(DATABASE_ID, tableId, rowId);
  return true;
}

module.exports = {
  sdk,
  client,
  DATABASE_ID,
  TABLES,
  isAppwriteConfigured,
  listRows,
  getRow,
  createRow,
  updateRow,
  upsertRow,
  deleteRow
};
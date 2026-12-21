const sdk = require('node-appwrite');

const ENDPOINT = String(process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1').trim();
const PROJECT_ID = String(process.env.APPWRITE_PROJECT_ID || '').trim();
const API_KEY = String(process.env.APPWRITE_API_KEY || '').trim();
const DATABASE_ID = String(process.env.APPWRITE_DATABASE_ID || 'oncampusfood_DB').trim();

const TABLES = {
  users: String(process.env.APPWRITE_USERS_TABLE_ID || 'users').trim(),
  foodItems: String(process.env.APPWRITE_FOOD_TABLE_ID || 'food_items').trim(),
  orders: String(process.env.APPWRITE_ORDERS_TABLE_ID || 'orders').trim()
};

if (!PROJECT_ID || !API_KEY) {
  console.error('❌ CRITICAL: APPWRITE_PROJECT_ID ya APPWRITE_API_KEY .env mein missing hai!');
}

const client = new sdk.Client()
  .setEndpoint(ENDPOINT)
  .setProject(PROJECT_ID)
  .setKey(API_KEY);

const tablesDB = new sdk.TablesDB(client);

function normalizeDoc(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const id = String(doc.$id || doc._id || doc.id || '').trim();
  const clean = { ...doc };
  delete clean.$id;
  delete clean.$collectionId;
  delete clean.$databaseId;
  delete clean.$createdAt;
  delete clean.$updatedAt;
  delete clean.$permissions;
  return { _id: id, id, ...clean };
}

function hasExplicitPagination(queries = []) {
  return queries.some((q) => {
    const s = String(q || '');
    return (
      s.includes('"method":"limit"') ||
      s.includes('"method":"offset"') ||
      s.includes('"method":"cursorAfter"') ||
      s.includes('"method":"cursorBefore"')
    );
  });
}

async function listRows(collectionId, queries = []) {
  const baseQueries = Array.isArray(queries) ? [...queries] : [];
  try {
    if (hasExplicitPagination(baseQueries)) {
      const res = await tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: collectionId,
        queries: baseQueries
      });
      return (res.rows || []).map(normalizeDoc).filter(Boolean);
    }

    const PAGE_SIZE = 100;
    const MAX_PAGES = 50;
    const allDocs = [];
    let cursor = '';

    for (let page = 0; page < MAX_PAGES; page++) {
      const pageQueries = [...baseQueries, sdk.Query.limit(PAGE_SIZE)];
      if (cursor) {
        pageQueries.push(sdk.Query.cursorAfter(cursor));
      }
      const res = await tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: collectionId,
        queries: pageQueries
      });
      const rows = Array.isArray(res?.rows) ? res.rows : [];
      for (const row of rows) {
        const normalized = normalizeDoc(row);
        if (normalized) allDocs.push(normalized);
      }
      if (rows.length < PAGE_SIZE) break;
      const lastId = String(rows[rows.length - 1]?.$id || rows[rows.length - 1]?._id || rows[rows.length - 1]?.id || '').trim();
      if (!lastId || lastId === cursor) break;
      cursor = lastId;
    }

    return allDocs;
  } catch (err) {
    console.error(`Appwrite listRows [${collectionId}] Error:`, err.message);
    throw err;
  }
}

async function getRow(collectionId, documentId) {
  const cleanId = String(documentId || '').trim();
  if (!cleanId) return null;
  try {
    const doc = await tablesDB.getRow({
      databaseId: DATABASE_ID,
      tableId: collectionId,
      rowId: cleanId
    });
    return normalizeDoc(doc);
  } catch (err) {
    if (err.code === 404) return null;
    throw err;
  }
}

async function createRow(collectionId, data, documentId = sdk.ID.unique()) {
  const cleanId = String(documentId || '').trim() || sdk.ID.unique();
  try {
    const doc = await tablesDB.createRow({
      databaseId: DATABASE_ID,
      tableId: collectionId,
      rowId: cleanId,
      data
    });
    return normalizeDoc(doc);
  } catch (err) {
    console.error(`Appwrite createRow [${collectionId}] Error:`, err.message);
    throw err;
  }
}

async function updateRow(collectionId, documentId, data) {
  const cleanId = String(documentId || '').trim();
  if (!cleanId) {
    throw new Error(`Missing documentId for updateRow [${collectionId}]`);
  }
  try {
    const doc = await tablesDB.updateRow({
      databaseId: DATABASE_ID,
      tableId: collectionId,
      rowId: cleanId,
      data
    });
    return normalizeDoc(doc);
  } catch (err) {
    console.error(`Appwrite updateRow [${collectionId}] Error:`, err.message);
    throw err;
  }
}

async function deleteRow(collectionId, documentId) {
  const cleanId = String(documentId || '').trim();
  if (!cleanId) {
    throw new Error(`Missing documentId for deleteRow [${collectionId}]`);
  }
  try {
    await tablesDB.deleteRow({
      databaseId: DATABASE_ID,
      tableId: collectionId,
      rowId: cleanId
    });
    return true;
  } catch (err) {
    console.error(`Appwrite deleteRow [${collectionId}] Error:`, err.message);
    throw err;
  }
}

module.exports = {
  sdk,
  client,
  tablesDB,
  DATABASE_ID,
  TABLES,
  listRows,
  getRow,
  createRow,
  updateRow,
  deleteRow
};
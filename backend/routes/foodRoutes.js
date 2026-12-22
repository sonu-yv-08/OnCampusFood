const express = require('express');
const jwt = require('jsonwebtoken');
const { sdk, TABLES, listRows, getRow, createRow, updateRow, deleteRow } = require('../appwrite');
const { getMatchingCollegesForEmail, resolveCollegeForUserRecord } = require('../collegeMatcher');

const router = express.Router();

const JWT_SECRET = String(process.env.JWT_SECRET || '').trim();
if (!JWT_SECRET) {
  throw new Error('CRITICAL SECURITY ERROR: JWT_SECRET environment variable is missing!');
}

const ADMIN_EMAIL_SET = new Set(
  String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)
);

let sellerShopStateCache = { expiresAt: 0, map: new Map() };

function invalidateShopStateCache() {
  sellerShopStateCache = { expiresAt: 0, map: new Map() };
}

function normalizeProductName(raw) {
  return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isValidRowId(id) {
  const clean = String(id || '').trim();
  return clean.length > 0 && clean.length <= 64 && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(clean);
}

function authenticate(req, res, next) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Login required.' });
  }
  try {
    req.auth = jwt.verify(header.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
    return next();
  } catch {
    return res.status(401).json({ message: 'Session expired. Please login again.' });
  }
}

function getDocId(doc) {
  return String(doc?._id || doc?.$id || '').trim();
}

function sanitizeImageUrl(rawUrl) {
  const fallback = 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500';
  const candidate = String(rawUrl || '').trim();
  if (!candidate) return fallback;

  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(candidate)) {
    return candidate.slice(0, 450000);
  }

  const trimmedUrl = candidate.slice(0, 2000);
  if (trimmedUrl.startsWith('/') && !trimmedUrl.startsWith('//')) {
    return trimmedUrl;
  }

  try {
    const parsed = new URL(trimmedUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmedUrl;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

async function getCallerUser(req) {
  const user = await getRow(TABLES.users, req.auth.id);
  if (!user) return null;
  const email = String(user.email || '').trim().toLowerCase();
  const dbRole = String(user.role || '').trim().toLowerCase() || 'customer';
  const isAdmin = ADMIN_EMAIL_SET.has(email);
  const role = isAdmin ? 'admin' : (dbRole === 'seller' ? 'seller' : 'customer');
  return { ...user, role, id: getDocId(user) };
}

function isItemOwner(item, caller) {
  if (!item || !caller) return false;
  const callerId = getDocId(caller).toLowerCase();
  const itemSellerId = String(item.sellerId || '').trim().toLowerCase();
  return Boolean(callerId && itemSellerId && callerId === itemSellerId);
}

async function getSellerShopOpenMap() {
  const now = Date.now();
  if (now < sellerShopStateCache.expiresAt) {
    return sellerShopStateCache.map;
  }
  const map = new Map();
  let loadedOk = false;
  try {
    const users = await listRows(TABLES.users);
    for (const u of (Array.isArray(users) ? users : [])) {
      const uid = getDocId(u).toLowerCase();
      if (!uid) continue;
      const role = String(u?.role || '').trim().toLowerCase();
      const shopOpen = u?.shopOpen === true || String(u?.shopOpen).toLowerCase() === 'true';
      map.set(uid, { role, shopOpen });
    }
    loadedOk = true;
  } catch {
    loadedOk = false;
  }
  sellerShopStateCache = { expiresAt: now + (loadedOk ? 10000 : 1500), map };
  return map;
}

async function safeCreateFoodRow(doc) {
  const payload = { ...doc };
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await createRow(TABLES.foodItems, payload);
    } catch (err) {
      const msg = String(err?.message || '');
      const unknownAttrMatch = msg.match(/Unknown attribute:\s*"([^"]+)"/i);
      if (unknownAttrMatch && unknownAttrMatch[1] && Object.prototype.hasOwnProperty.call(payload, unknownAttrMatch[1])) {
        delete payload[unknownAttrMatch[1]];
        continue;
      }
      throw err;
    }
  }
  return createRow(TABLES.foodItems, payload);
}

async function safeUpdateFoodRow(itemId, updates) {
  const payload = { ...updates };
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await updateRow(TABLES.foodItems, itemId, payload);
    } catch (err) {
      const msg = String(err?.message || '');
      const unknownAttrMatch = msg.match(/Unknown attribute:\s*"([^"]+)"/i);
      if (unknownAttrMatch && unknownAttrMatch[1] && Object.prototype.hasOwnProperty.call(payload, unknownAttrMatch[1])) {
        delete payload[unknownAttrMatch[1]];
        continue;
      }
      throw err;
    }
  }
  return updateRow(TABLES.foodItems, itemId, payload);
}

// Get all food items
router.get('/', async (req, res) => {
  try {
    const [rows, shopOpenMap] = await Promise.all([
      listRows(TABLES.foodItems),
      getSellerShopOpenMap()
    ]);
    const college = String(req.query.college || '').trim().toLowerCase();
    const normalizedRows = rows.map(item => {
      const sellerKey = String(item?.sellerId || '').trim().toLowerCase();
      const sellerRecord = sellerKey ? shopOpenMap.get(sellerKey) : null;
      const sellerShopOpen = sellerRecord
        ? (sellerRecord.role === 'seller' ? Boolean(sellerRecord.shopOpen) : true)
        : true;
      return {
        ...item,
        _id: getDocId(item),
        sellerShopOpen
      };
    });
    const filtered = college
      ? normalizedRows.filter(item => String(item.college || '').trim().toLowerCase() === college)
      : normalizedRows;
    res.json(filtered);
  } catch (err) {
    console.error('GET /api/food error:', err.message);
    res.status(503).json({ message: 'Menu is temporarily unavailable. Please try again.' });
  }
});

// Add new food / marketplace item (Seller or Admin only)
router.post('/add', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });
    if (caller.role !== 'seller' && caller.role !== 'admin') {
      return res.status(403).json({ message: 'Only approved sellers or admins can add items.' });
    }
    if (caller.role === 'seller' && caller.isApproved === false) {
      return res.status(403).json({ message: 'Your seller account is still awaiting admin approval.' });
    }

    const name = String(req.body.name || '').trim();
    const price = Number(req.body.price);
    if (!name || !Number.isFinite(price) || price <= 0 || price > 100000) {
      return res.status(400).json({ message: 'Please enter a valid product name and price (between 1 and 100000).' });
    }

    const rawQty = Number(req.body.stockQuantity);
    const stockQuantity = Number.isFinite(rawQty) && rawQty >= 0 ? Math.floor(rawQty) : 10;

    const sellerId =
      caller.role === 'admin' && req.body.sellerId
        ? String(req.body.sellerId).trim().slice(0, 100)
        : getDocId(caller);

    const rawPhone = String(req.body.sellerPhone || req.body.phone || caller.phone || '')
      .replace(/\D/g, '')
      .slice(0, 15);
    const rawWhatsapp = String(req.body.sellerWhatsapp || req.body.phone || caller.whatsappNumber || caller.phone || '')
      .replace(/\D/g, '')
      .slice(0, 15);

    let verifiedCollege = String(req.body.college || caller.college || '').trim().slice(0, 150);
    if (caller.role !== 'admin') {
      const emailCollegeInfo = resolveCollegeForUserRecord(caller.email, caller.college, caller);
      const matchingColleges = emailCollegeInfo.allowedColleges;
      if (!matchingColleges.length) {
        return res.status(403).json({
          message: 'Wait for admin confirmation of your college proof, or mail admin to get approval for shopping and selling products here.'
        });
      }
      if (emailCollegeInfo.locked) {
        const explicitReq = String(req.body.college || '').trim();
        if (explicitReq && explicitReq.toLowerCase() !== emailCollegeInfo.college.toLowerCase()) {
          return res.status(403).json({
            message: `You can only list products for your locked college (${emailCollegeInfo.college}).`
          });
        }
        verifiedCollege = emailCollegeInfo.college.slice(0, 150);
      } else {
        const requestedCollege = String(req.body.college || caller.college || '').trim();
        const matchedTarget = matchingColleges.find(c => c.toLowerCase() === requestedCollege.toLowerCase());
        if (!matchedTarget) {
          return res.status(403).json({
            message: `You can only list products for the college matching your login email (${matchingColleges.join(' or ')}).`
          });
        }
        verifiedCollege = matchedTarget.slice(0, 150);
      }
    }

    // Prevent publishing the same product more than once per seller
    const targetNameKey = normalizeProductName(name);
    let sellerItems = [];
    try {
      sellerItems = await listRows(TABLES.foodItems, [sdk.Query.equal('sellerId', sellerId)]);
    } catch {
      const allItems = await listRows(TABLES.foodItems);
      sellerItems = allItems.filter(
        f => String(f?.sellerId || '').trim().toLowerCase() === sellerId.toLowerCase()
      );
    }
    const duplicateItem = sellerItems.find(
      f =>
        String(f?.sellerId || '').trim().toLowerCase() === sellerId.toLowerCase() &&
        normalizeProductName(f?.name) === targetNameKey
    );
    if (duplicateItem) {
      const existingQty = Number.isFinite(Number(duplicateItem.stockQuantity))
        ? Number(duplicateItem.stockQuantity)
        : 0;
      return res.status(409).json({
        code: 'DUPLICATE_PRODUCT',
        existingItemId: getDocId(duplicateItem),
        existingName: duplicateItem.name,
        existingStockQuantity: existingQty,
        message: `"${duplicateItem.name}" is already published in your shop (Current Stock: ${existingQty}). You can only publish a product once — please update its stock quantity instead.`
      });
    }

    const item = {
      sellerId,
      shopName: String(req.body.shopName || caller.shopName || 'Campus Kitchen').trim().slice(0, 150),
      sellerPhone: rawPhone,
      sellerWhatsapp: rawWhatsapp,
      college: verifiedCollege,
      name: name.slice(0, 255),
      price: Math.round(price * 100) / 100,
      stockQuantity,
      category: String(req.body.category || 'Snacks').trim().slice(0, 100),
      isCustom: Boolean(req.body.isCustom || req.body.isCustomProduct),
      isCustomProduct: Boolean(req.body.isCustomProduct || req.body.isCustom),
      isTop: Boolean(req.body.isTop),
      image: sanitizeImageUrl(req.body.image),
      inStock: req.body.inStock !== false && stockQuantity > 0,
      createdAt: Date.now()
    };

    const created = await safeCreateFoodRow(item);
    res.status(201).json({
      ...created,
      _id: getDocId(created)
    });
  } catch (err) {
    console.error('POST /api/food/add error:', err.message);
    const errMsg = String(err?.message || '').toLowerCase();
    if (errMsg.includes('image') || errMsg.includes('longer than') || errMsg.includes('500')) {
      return res.status(400).json({
        message: 'Product image upload failed or image URL is too long. Please upload a valid image or paste a shorter direct image link.'
      });
    }
    res.status(500).json({ message: 'Could not add the item. Please try again.' });
  }
});

// Update stock quantity & availability (Item owner seller or Admin only)
router.put('/stock/:id', authenticate, async (req, res) => {
  try {
    if (!isValidRowId(req.params.id)) return res.status(400).json({ message: 'Invalid item ID.' });
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found.' });

    const itemId = getDocId(item);
    if (caller.role !== 'admin' && !isItemOwner(item, caller)) {
      return res.status(403).json({ message: 'Forbidden: You can only update stock for your own items.' });
    }

    const rawQty = Number(req.body?.stockQuantity);
    if (!Number.isFinite(rawQty) || rawQty < 0 || rawQty > 1000000) {
      return res.status(400).json({ message: 'Valid stock quantity (between 0 and 1000000) is required.' });
    }

    const stockQuantity = Math.floor(rawQty);
    const inStock = typeof req.body?.inStock === 'boolean'
      ? Boolean(req.body.inStock) && stockQuantity > 0
      : stockQuantity > 0;

    await safeUpdateFoodRow(itemId, { stockQuantity, inStock });
    res.json({ _id: itemId, stockQuantity, inStock });
  } catch (err) {
    console.error('PUT /api/food/stock error:', err.message);
    res.status(500).json({ message: 'Could not update stock quantity.' });
  }
});

// Toggle stock availability (Item owner seller or Admin only)
router.put('/toggle/:id', authenticate, async (req, res) => {
  try {
    if (!isValidRowId(req.params.id)) return res.status(400).json({ message: 'Invalid item ID.' });
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found.' });

    const itemId = getDocId(item);
    if (caller.role !== 'admin' && !isItemOwner(item, caller)) {
      return res.status(403).json({ message: 'Forbidden: You can only toggle stock for your own items.' });
    }

    const nextInStock = item.inStock === false;
    const itemQty = Number(item.stockQuantity);
    if (nextInStock && Number.isFinite(itemQty) && itemQty <= 0) {
      return res.status(400).json({ message: 'Please increase stock quantity above 0 before marking as Available.' });
    }
    await safeUpdateFoodRow(itemId, { inStock: nextInStock });
    res.json({ _id: itemId, inStock: nextInStock });
  } catch (err) {
    console.error('PUT /api/food/toggle error:', err.message);
    res.status(500).json({ message: 'Could not update stock status.' });
  }
});

// Admin delete inappropriate marketplace product
router.delete('/marketplace/:id', authenticate, async (req, res) => {
  try {
    if (!isValidRowId(req.params.id)) return res.status(400).json({ message: 'Invalid item ID.' });
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });
    if (caller.role !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: Admin only.' });
    }

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found.' });

    await deleteRow(TABLES.foodItems, getDocId(item));
    res.json({ message: 'Marketplace item deleted.', reason: req.body?.reason || 'Inappropriate Product' });
  } catch (err) {
    console.error('DELETE /api/food/marketplace error:', err.message);
    res.status(500).json({ message: 'Could not delete the marketplace item.' });
  }
});

// Delete item (Item owner seller or Admin only)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    if (!isValidRowId(req.params.id)) return res.status(400).json({ message: 'Invalid item ID.' });
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found.' });

    const itemId = getDocId(item);
    if (caller.role !== 'admin' && !isItemOwner(item, caller)) {
      return res.status(403).json({ message: 'Forbidden: You can only delete your own items.' });
    }

    await deleteRow(TABLES.foodItems, itemId);
    res.json({ message: 'Item deleted.' });
  } catch (err) {
    console.error('DELETE /api/food error:', err.message);
    res.status(500).json({ message: 'Could not delete the item.' });
  }
});

module.exports = router;
module.exports.invalidateShopStateCache = invalidateShopStateCache;
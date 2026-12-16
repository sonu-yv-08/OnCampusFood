const express = require('express');
const jwt = require('jsonwebtoken');
const { TABLES, listRows, getRow, createRow, updateRow, deleteRow } = require('../appwrite');

const router = express.Router();

const JWT_SECRET = String(process.env.JWT_SECRET || '').trim();
if (!JWT_SECRET) {
  throw new Error('CRITICAL SECURITY ERROR: JWT_SECRET environment variable is missing!');
}

function authenticate(req, res, next) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Login required.' });
  }
  try {
    req.auth = jwt.verify(header.slice(7), JWT_SECRET);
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

  const trimmedUrl = candidate.slice(0, 500);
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
  const role = String(user.role || '').trim().toLowerCase() || 'customer';
  return { ...user, role, id: getDocId(user) };
}

function isItemOwner(item, caller) {
  if (!item || !caller) return false;
  const callerId = getDocId(caller).toLowerCase();
  const itemSellerId = String(item.sellerId || '').trim().toLowerCase();
  if (callerId && itemSellerId && callerId === itemSellerId) return true;

  const callerShop = String(caller.shopName || '').trim().toLowerCase();
  const itemShop = String(item.shopName || '').trim().toLowerCase();
  if (callerShop && itemShop && callerShop === itemShop) return true;

  return false;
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

// Get all food items (Safe fallback included so frontend never crashes with 500)
router.get('/', async (req, res) => {
  try {
    const rows = await listRows(TABLES.foodItems);
    const college = String(req.query.college || '').trim().toLowerCase();
    const normalizedRows = rows.map(item => ({
      ...item,
      _id: getDocId(item)
    }));
    const filtered = college
      ? normalizedRows.filter(item => String(item.college || '').trim().toLowerCase() === college)
      : normalizedRows;
    res.json(filtered);
  } catch (err) {
    console.error('GET /api/food fallback:', err.message);
    res.json([]);
  }
});

// Add new food / marketplace item (Seller or Admin only)
router.post('/add', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });
    if (caller.role !== 'seller' && caller.role !== 'admin') {
      return res.status(403).json({ message: 'Sirf approved seller ya admin hi item add kar sakte hain.' });
    }
    if (caller.role === 'seller' && caller.isApproved === false) {
      return res.status(403).json({ message: 'Aapka seller account abhi admin approval ka wait kar raha hai.' });
    }

    const name = String(req.body.name || '').trim();
    const price = Number(req.body.price);
    if (!name || !Number.isFinite(price) || price <= 0 || price > 100000) {
      return res.status(400).json({ message: 'Valid product name aur price (1 se 100000 ke beech) enter karein.' });
    }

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

    const item = {
      sellerId,
      shopName: String(req.body.shopName || caller.shopName || 'Campus Kitchen').trim().slice(0, 150),
      sellerPhone: rawPhone,
      sellerWhatsapp: rawWhatsapp,
      college: String(req.body.college || caller.college || '').trim().slice(0, 150),
      name: name.slice(0, 255),
      price: Math.round(price * 100) / 100,
      category: String(req.body.category || 'Snacks').trim().slice(0, 100),
      isCustom: Boolean(req.body.isCustom || req.body.isCustomProduct),
      isCustomProduct: Boolean(req.body.isCustomProduct || req.body.isCustom),
      isTop: Boolean(req.body.isTop),
      image: sanitizeImageUrl(req.body.image),
      inStock: req.body.inStock !== false,
      createdAt: Date.now()
    };

    const created = await safeCreateFoodRow(item);
    res.status(201).json({
      ...created,
      _id: getDocId(created)
    });
  } catch (err) {
    console.error('POST /api/food/add error:', err.message);
    res.status(500).json({ message: 'Item add nahi ho paya. Dobara try karein.' });
  }
});

// Toggle stock availability (Item owner seller or Admin only)
router.put('/toggle/:id', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    const itemId = getDocId(item);
    if (caller.role !== 'admin' && !isItemOwner(item, caller)) {
      return res.status(403).json({ message: 'Forbidden: aap sirf apne items ka stock toggle kar sakte hain.' });
    }

    const inStock = item.inStock === false;
    await safeUpdateFoodRow(itemId, { inStock });
    res.json({ _id: itemId, inStock });
  } catch (err) {
    console.error('PUT /api/food/toggle error:', err.message);
    res.status(500).json({ message: 'Stock update nahi ho paya.' });
  }
});

// Admin delete inappropriate marketplace product
router.delete('/marketplace/:id', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });
    if (caller.role !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: Admin only.' });
    }

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    await deleteRow(TABLES.foodItems, getDocId(item));
    res.json({ message: 'Marketplace item deleted', reason: req.body?.reason || 'Inappropriate Product' });
  } catch (err) {
    console.error('DELETE /api/food/marketplace error:', err.message);
    res.status(500).json({ message: 'Marketplace item delete nahi ho paya.' });
  }
});

// Delete item (Item owner seller or Admin only)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    const itemId = getDocId(item);
    if (caller.role !== 'admin' && !isItemOwner(item, caller)) {
      return res.status(403).json({ message: 'Forbidden: aap sirf apne items delete kar sakte hain.' });
    }

    await deleteRow(TABLES.foodItems, itemId);
    res.json({ message: 'Item deleted' });
  } catch (err) {
    console.error('DELETE /api/food error:', err.message);
    res.status(500).json({ message: 'Item delete nahi ho paya.' });
  }
});

module.exports = router;
const express = require('express');
const jwt = require('jsonwebtoken');
const { TABLES, listRows, getRow, createRow, updateRow, deleteRow } = require('../appwrite');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'oncampusfood_super_secret_key_2026';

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

function sanitizeImageUrl(rawUrl) {
  const fallback = 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500';
  const candidate = String(rawUrl || '').trim().slice(0, 500);
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return candidate;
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
  return { ...user, role };
}

// Get all food items (Safe fallback included so frontend never crashes with 500)
router.get('/', async (req, res) => {
  try {
    const rows = await listRows(TABLES.foodItems);
    const college = String(req.query.college || '').trim().toLowerCase();
    const filtered = college
      ? rows.filter(item => String(item.college || '').trim().toLowerCase() === college)
      : rows;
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
        : String(caller._id);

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

    const created = await createRow(TABLES.foodItems, item);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ message: 'Item add nahi ho paya: ' + err.message });
  }
});

// Toggle stock availability (Item owner seller or Admin only)
router.put('/toggle/:id', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    const isOwner = String(item.sellerId || '') === String(caller._id);
    if (caller.role !== 'admin' && !isOwner) {
      return res.status(403).json({ message: 'Forbidden: aap sirf apne items ka stock toggle kar sakte hain.' });
    }

    const inStock = item.inStock === false;
    await updateRow(TABLES.foodItems, item._id, { inStock });
    res.json({ _id: item._id, inStock });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Delete item (Item owner seller or Admin only)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    const isOwner = String(item.sellerId || '') === String(caller._id);
    if (caller.role !== 'admin' && !isOwner) {
      return res.status(403).json({ message: 'Forbidden: aap sirf apne items delete kar sakte hain.' });
    }

    await deleteRow(TABLES.foodItems, item._id);
    res.json({ message: 'Item deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;

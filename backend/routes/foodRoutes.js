const express = require('express');
const { db } = require('../firebase');

const router = express.Router();
const foodCol = db.collection('food_items');
const usersCol = db.collection('users');

function sanitizeCollege(college) {
  const clean = String(college || '').trim();
  return clean || '';
}

function extractPhoneDigits(val = '') {
  return String(val || '').replace(/\D/g, '').trim();
}

async function resolveSellerPhone(sellerId = '', shopName = '', providedPhone = '') {
  const direct = extractPhoneDigits(providedPhone);
  if (direct) return direct;

  const cleanSellerId = String(sellerId || '').trim();
  if (cleanSellerId && cleanSellerId !== 'campus_store') {
    try {
      const doc = await usersCol.doc(cleanSellerId).get();
      if (doc.exists) {
        const u = doc.data() || {};
        const found = extractPhoneDigits(u.whatsappNumber || u.phone || u.mobile || '');
        if (found) return found;
      }
    } catch {
      // Ignore lookup error
    }
  }

  const cleanShop = String(shopName || '').trim().toLowerCase();
  if (cleanShop) {
    try {
      const snap = await usersCol.where('role', '==', 'seller').get();
      for (const doc of snap.docs) {
        const u = doc.data() || {};
        const uShop = String(u.shopName || '').trim().toLowerCase();
        const uName = String(u.name || '').trim().toLowerCase();
        if (uShop === cleanShop || uName === cleanShop) {
          const found = extractPhoneDigits(u.whatsappNumber || u.phone || u.mobile || '');
          if (found) return found;
        }
      }
    } catch {
      // Ignore fallback query error
    }
  }

  return '';
}

router.get('/', async (req, res) => {
  try {
    const requestedCollege = String(req.query.college || '').trim().toLowerCase();
    const snapshot = await foodCol.get();
    let items = snapshot.docs
      .map(doc => {
        const d = doc.data();
        return {
          _id: doc.id,
          ...d,
          college: sanitizeCollege(d.college)
        };
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (requestedCollege) {
      items = items.filter(item => {
        const itemCol = sanitizeCollege(item.college).toLowerCase();
        return !itemCol || itemCol === requestedCollege;
      });
    }

    res.json(items);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/add', async (req, res) => {
  try {
    const cleanName = String(req.body.name || '').trim();
    const numPrice = Number(req.body.price);
    if (!cleanName || !Number.isFinite(numPrice) || numPrice <= 0) {
      return res.status(400).json({ message: 'Valid product name and positive price are required.' });
    }

    const isCustom = Boolean(req.body.isCustom || req.body.isCustomProduct);
    const rawCategory = String(req.body.category || '').trim();
    const finalCategory = isCustom
      ? 'Marketplace'
      : (rawCategory && rawCategory.toLowerCase() !== 'late night' ? rawCategory : 'Marketplace');

    const cleanSellerId = String(req.body.sellerId || 'campus_store').trim();
    const cleanShopName = String(req.body.shopName || 'Campus Kitchen').trim();
    const sellerPhone = await resolveSellerPhone(
      cleanSellerId,
      cleanShopName,
      req.body.sellerPhone || req.body.sellerWhatsapp || req.body.phone || ''
    );

    const nowMs = Date.now();
    const newItem = {
      sellerId: cleanSellerId,
      shopName: cleanShopName,
      sellerPhone,
      sellerWhatsapp: sellerPhone,
      college: sanitizeCollege(req.body.college),
      name: cleanName,
      price: numPrice,
      category: finalCategory,
      isCustom,
      image: req.body.image || 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500',
      inStock: req.body.inStock !== false,
      createdAt: nowMs,
      updatedAt: nowMs
    };
    const docRef = await foodCol.add(newItem);
    res.status(201).json({ _id: docRef.id, ...newItem });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/toggle/:id', async (req, res) => {
  try {
    const docRef = foodCol.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ message: 'Item not found' });
    const updatedStock = !doc.data().inStock;
    await docRef.update({ inStock: updatedStock, updatedAt: Date.now() });
    res.json({ _id: doc.id, inStock: updatedStock });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete('/marketplace/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ message: 'Product ID is required.' });

    const docRef = foodCol.doc(id);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ message: 'Marketplace product not found.' });
    }

    const item = doc.data() || {};
    const isMarketItem =
      String(item.category || '').trim().toLowerCase() === 'marketplace' ||
      Boolean(item.isCustom);

    if (!isMarketItem) {
      return res.status(400).json({ message: 'Only Marketplace products can be removed via moderation.' });
    }

    await docRef.delete();
    res.json({
      message: 'Inappropriate Marketplace product deleted.',
      deletedId: id,
      reason: String(req.body?.reason || 'Inappropriate Product').trim()
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await foodCol.doc(req.params.id).delete();
    res.json({ message: 'Item deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
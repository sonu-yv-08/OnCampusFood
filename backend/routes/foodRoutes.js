const express = require('express');
const { db } = require('../firebase');

const router = express.Router();
const foodCol = db.collection('food_items');
const usersCol = db.collection('users');

const FOOD_CACHE_TTL_MS = 20000; // 20s cache for GET /api/food
const SELLER_CACHE_TTL_MS = 60000; // 60s cache for seller phone lookup

let foodCache = {
  items: null,
  expiresAt: 0
};

let sellersCache = {
  docs: null,
  expiresAt: 0
};

function invalidateFoodCache() {
  foodCache = { items: null, expiresAt: 0 };
}

function isQuotaError(err) {
  const code = String(err?.code ?? '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === '8' || code === 'resource-exhausted' || msg.includes('resource_exhausted') || msg.includes('quota exceeded');
}

function sanitizeCollege(college) {
  const clean = String(college || '').trim();
  return clean || '';
}

function extractPhoneDigits(val = '') {
  return String(val || '').replace(/\D/g, '').trim();
}

async function getAllFoodsCached(allowStaleOnQuota = false) {
  const now = Date.now();
  if (Array.isArray(foodCache.items) && now < foodCache.expiresAt) {
    return foodCache.items;
  }

  try {
    const snapshot = await foodCol.get();
    const items = snapshot.docs
      .map(doc => {
        const d = doc.data();
        return {
          _id: doc.id,
          ...d,
          college: sanitizeCollege(d.college)
        };
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    foodCache = {
      items,
      expiresAt: now + FOOD_CACHE_TTL_MS
    };
    return items;
  } catch (err) {
    if (allowStaleOnQuota && isQuotaError(err) && Array.isArray(foodCache.items)) {
      return foodCache.items;
    }
    throw err;
  }
}

async function getSellersCached() {
  const now = Date.now();
  if (Array.isArray(sellersCache.docs) && now < sellersCache.expiresAt) {
    return sellersCache.docs;
  }
  const snap = await usersCol.where('role', '==', 'seller').get();
  const docs = snap.docs.map(doc => doc.data() || {});
  sellersCache = {
    docs,
    expiresAt: now + SELLER_CACHE_TTL_MS
  };
  return docs;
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
      const sellers = await getSellersCached();
      for (const u of sellers) {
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
    let items = await getAllFoodsCached(true);

    if (requestedCollege) {
      items = items.filter(item => sanitizeCollege(item.college).toLowerCase() === requestedCollege);
    }

    res.set('Cache-Control', 'public, max-age=10');
    res.json(items);
  } catch (err) {
    if (isQuotaError(err)) {
      return res.status(503).json({
        message: '8 RESOURCE_EXHAUSTED: Firestore read quota exceeded. Please retry after quota resets.'
      });
    }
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
      createdAt: Date.now()
    };
    const docRef = await foodCol.add(newItem);
    invalidateFoodCache();
    res.status(201).json({ _id: docRef.id, ...newItem });
  } catch (err) {
    res.status(isQuotaError(err) ? 503 : 500).json({ message: err.message });
  }
});

router.put('/toggle/:id', async (req, res) => {
  try {
    const docRef = foodCol.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ message: 'Item not found' });
    const updatedStock = !doc.data().inStock;
    await docRef.update({ inStock: updatedStock });
    invalidateFoodCache();
    res.json({ _id: doc.id, inStock: updatedStock });
  } catch (err) {
    res.status(isQuotaError(err) ? 503 : 500).json({ message: err.message });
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
    invalidateFoodCache();
    res.json({
      message: 'Inappropriate Marketplace product deleted.',
      deletedId: id,
      reason: String(req.body?.reason || 'Inappropriate Product').trim()
    });
  } catch (err) {
    res.status(isQuotaError(err) ? 503 : 500).json({ message: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await foodCol.doc(req.params.id).delete();
    invalidateFoodCache();
    res.json({ message: 'Item deleted' });
  } catch (err) {
    res.status(isQuotaError(err) ? 503 : 500).json({ message: err.message });
  }
});

module.exports = router;
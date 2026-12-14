const express = require('express');
const {
  TABLES,
  listRows,
  getRow,
  createRow,
  updateRow,
  deleteRow
} = require('../appwrite');

const router = express.Router();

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
  return (
    code === '8' ||
    code === '429' ||
    code === 'resource-exhausted' ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('rate limit')
  );
}

function sanitizeCollege(college) {
  const clean = String(college || '').trim();
  return clean || '';
}

function extractPhoneDigits(val = '') {
  return String(val || '').replace(/\D/g, '').trim();
}

function sanitizeImageUrl(val = '') {
  const clean = String(val || '').trim();
  if (!clean) return 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500';
  if (clean.startsWith('data:image/') && clean.length > 480) {
    return 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';
  }
  return clean.slice(0, 500);
}

async function getAllFoodsCached(allowFallback = false) {
  const now = Date.now();
  if (Array.isArray(foodCache.items) && now < foodCache.expiresAt) {
    return foodCache.items;
  }

  try {
    const rows = await listRows(TABLES.foodItems);
    const items = rows
      .map(d => ({
        ...d,
        _id: d._id || d.id,
        price: Number(d.price) || 0,
        inStock: d.inStock !== false,
        isTop: Boolean(d.isTop),
        isCustom: Boolean(d.isCustom),
        isCustomProduct: Boolean(d.isCustomProduct),
        college: sanitizeCollege(d.college),
        createdAt: Number(d.createdAt) || 0
      }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    foodCache = {
      items,
      expiresAt: now + FOOD_CACHE_TTL_MS
    };
    return items;
  } catch (err) {
    if (allowFallback) {
      console.error('GET /api/food Appwrite fallback:', err?.message || err);
      if (Array.isArray(foodCache.items)) {
        return foodCache.items;
      }
      return [];
    }
    throw err;
  }
}

async function getSellersCached() {
  const now = Date.now();
  if (Array.isArray(sellersCache.docs) && now < sellersCache.expiresAt) {
    return sellersCache.docs;
  }
  const rows = await listRows(TABLES.users);
  const sellerRows = rows.filter(u => String(u?.role || '').toLowerCase() === 'seller');
  sellersCache = {
    docs: sellerRows,
    expiresAt: now + SELLER_CACHE_TTL_MS
  };
  return sellerRows;
}

async function resolveSellerPhone(sellerId = '', shopName = '', providedPhone = '') {
  const direct = extractPhoneDigits(providedPhone);
  if (direct) return direct;

  const cleanSellerId = String(sellerId || '').trim();
  if (cleanSellerId && cleanSellerId !== 'campus_store') {
    try {
      const u = await getRow(TABLES.users, cleanSellerId);
      if (u) {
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
      // Ignore fallback lookup error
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
        message: '8 RESOURCE_EXHAUSTED: Database quota exceeded. Please retry shortly.'
      });
    }
    res.status(500).json({ message: err?.message || 'Failed to load food items.' });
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

    const cleanSellerId = String(req.body.sellerId || 'campus_store').trim().slice(0, 100);
    const cleanShopName = String(req.body.shopName || 'Campus Kitchen').trim().slice(0, 150);
    const sellerPhone = await resolveSellerPhone(
      cleanSellerId,
      cleanShopName,
      req.body.sellerPhone || req.body.sellerWhatsapp || req.body.phone || ''
    );
    const safePhone = String(sellerPhone || '').slice(0, 30);

    const newItem = {
      sellerId: cleanSellerId,
      shopName: cleanShopName,
      sellerPhone: safePhone,
      sellerWhatsapp: safePhone,
      college: sanitizeCollege(req.body.college).slice(0, 150),
      name: cleanName.slice(0, 255),
      price: numPrice,
      category: finalCategory.slice(0, 100),
      isCustom,
      isCustomProduct: Boolean(req.body.isCustomProduct || isCustom),
      isTop: Boolean(req.body.isTop),
      image: sanitizeImageUrl(req.body.image),
      inStock: req.body.inStock !== false,
      createdAt: Math.floor(Date.now())
    };

    const created = await createRow(TABLES.foodItems, newItem);
    const createdId = created?._id || created?.id || '';
    invalidateFoodCache();
    res.status(201).json({ _id: createdId, id: createdId, ...newItem });
  } catch (err) {
    res.status(isQuotaError(err) ? 503 : 500).json({ message: err?.message || 'Failed to add food item.' });
  }
});

router.put('/toggle/:id', async (req, res) => {
  try {
    const existing = await getRow(TABLES.foodItems, req.params.id);
    if (!existing) return res.status(404).json({ message: 'Item not found' });
    const rowId = existing._id || existing.id || req.params.id;
    const updatedStock = existing.inStock === false ? true : false;
    await updateRow(TABLES.foodItems, rowId, { inStock: updatedStock });
    invalidateFoodCache();
    res.json({ _id: rowId, id: rowId, inStock: updatedStock });
  } catch (err) {
    res.status(isQuotaError(err) ? 503 : 500).json({ message: err?.message || 'Failed to toggle stock.' });
  }
});

router.delete('/marketplace/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ message: 'Product ID is required.' });

    const item = await getRow(TABLES.foodItems, id);
    if (!item) {
      return res.status(404).json({ message: 'Marketplace product not found.' });
    }

    const isMarketItem =
      String(item.category || '').trim().toLowerCase() === 'marketplace' ||
      Boolean(item.isCustom || item.isCustomProduct);

    if (!isMarketItem) {
      return res.status(400).json({ message: 'Only Marketplace products can be removed via moderation.' });
    }

    await deleteRow(TABLES.foodItems, id);
    invalidateFoodCache();
    res.json({
      message: 'Inappropriate Marketplace product deleted.',
      deletedId: id,
      reason: String(req.body?.reason || 'Inappropriate Product').trim()
    });
  } catch (err) {
    res.status(isQuotaError(err) ? 503 : 500).json({ message: err?.message || 'Failed to delete item.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await deleteRow(TABLES.foodItems, req.params.id);
    invalidateFoodCache();
    res.json({ message: 'Item deleted' });
  } catch (err) {
    res.status(isQuotaError(err) ? 503 : 500).json({ message: err?.message || 'Failed to delete item.' });
  }
});

module.exports = router;
const express = require('express');
const { TABLES, listRows, getRow, createRow, updateRow, deleteRow } = require('../appwrite');

const router = express.Router();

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

// Add new food / marketplace item
router.post('/add', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const price = Number(req.body.price);
    if (!name || !Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ message: 'Valid product name aur price enter karein.' });
    }

    const item = {
      sellerId: String(req.body.sellerId || 'campus_store').trim().slice(0, 100),
      shopName: String(req.body.shopName || 'Campus Kitchen').trim().slice(0, 150),
      sellerPhone: String(req.body.sellerPhone || req.body.phone || '').replace(/\D/g, '').slice(0, 15),
      sellerWhatsapp: String(req.body.sellerWhatsapp || req.body.phone || '').replace(/\D/g, '').slice(0, 15),
      college: String(req.body.college || '').trim().slice(0, 150),
      name: name.slice(0, 255),
      price,
      category: String(req.body.category || 'Snacks').trim().slice(0, 100),
      isCustom: Boolean(req.body.isCustom || req.body.isCustomProduct),
      isCustomProduct: Boolean(req.body.isCustomProduct || req.body.isCustom),
      isTop: Boolean(req.body.isTop),
      image: String(req.body.image || 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500').slice(0, 500),
      inStock: req.body.inStock !== false,
      createdAt: Date.now()
    };

    const created = await createRow(TABLES.foodItems, item);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ message: 'Item add nahi ho paya: ' + err.message });
  }
});

// Toggle stock availability
router.put('/toggle/:id', async (req, res) => {
  try {
    const item = await getRow(TABLES.foodItems, req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });
    const inStock = item.inStock === false;
    await updateRow(TABLES.foodItems, item._id, { inStock });
    res.json({ _id: item._id, inStock });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Delete item
router.delete('/:id', async (req, res) => {
  try {
    await deleteRow(TABLES.foodItems, req.params.id);
    res.json({ message: 'Item deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;

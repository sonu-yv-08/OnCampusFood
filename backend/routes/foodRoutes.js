const express = require('express');
const { db } = require('../firebase');

const router = express.Router();
const foodCol = db.collection('food_items');

function sanitizeCollege(college) {
  const clean = String(college || '').trim();
  return clean || 'SRM University-AP';
}

router.get('/', async (req, res) => {
  try {
    const requestedCollege = String(req.query.college || '').trim();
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
      items = items.filter(item => item.college === requestedCollege);
    }

    res.json(items);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/add', async (req, res) => {
  try {
    const isCustom = Boolean(req.body.isCustom || req.body.isCustomProduct);
    const rawCategory = String(req.body.category || '').trim();
    const finalCategory = isCustom
      ? 'Marketplace'
      : (rawCategory && rawCategory.toLowerCase() !== 'late night' ? rawCategory : 'Marketplace');

    const newItem = {
      sellerId: req.body.sellerId,
      shopName: req.body.shopName,
      college: sanitizeCollege(req.body.college),
      name: req.body.name,
      price: Number(req.body.price),
      category: finalCategory,
      isCustom,
      image: req.body.image || 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500',
      inStock: req.body.inStock !== false,
      createdAt: Date.now()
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
    await docRef.update({ inStock: updatedStock });
    res.json({ _id: doc.id, inStock: updatedStock });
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
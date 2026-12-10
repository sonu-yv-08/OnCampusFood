const express = require('express');
const { db } = require('../firebase');

const router = express.Router();
const foodCol = db.collection('food_items');

router.get('/', async (req, res) => {
  try {
    const snapshot = await foodCol.get();
    const items = snapshot.docs
      .map(doc => ({ _id: doc.id, ...doc.data() }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json(items);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/add', async (req, res) => {
  try {
    const newItem = {
      sellerId: req.body.sellerId,
      shopName: req.body.shopName,
      name: req.body.name,
      price: Number(req.body.price),
      category: req.body.category,
      image: req.body.image || 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500',
      inStock: true,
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
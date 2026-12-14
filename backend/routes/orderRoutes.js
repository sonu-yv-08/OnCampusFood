const express = require('express');
const { TABLES, listRows, getRow, createRow, updateRow } = require('../appwrite');

const router = express.Router();

// Generate Dynamic UPI QR Link
router.post('/generate-upi', (req, res) => {
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ message: 'Valid order amount required.' });
  }
  const upiId = process.env.MERCHANT_UPI_ID || 'sonu@upi';
  const name = encodeURIComponent(process.env.MERCHANT_NAME || 'OnCampusFood');
  const upiLink = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${name}&am=${amount.toFixed(2)}&cu=INR`;

  res.json({ upiId, amount: amount.toFixed(2), upiLink });
});

// Place New Order
router.post('/place', async (req, res) => {
  try {
    const {
      customerId,
      customerName,
      customerPhone,
      college,
      deliveryAddress,
      items,
      sellerIds,
      totalAmount,
      paymentMethod,
      utrNumber
    } = req.body;

    if (!Array.isArray(items) || !items.length) {
      return res.status(400).json({ message: 'Cart empty hai!' });
    }

    const orderDoc = {
      customerId: String(customerId || 'guest'),
      customerName: String(customerName || 'Student').slice(0, 150),
      customerPhone: String(customerPhone || '').slice(0, 20),
      college: String(college || '').slice(0, 150),
      deliveryAddress: String(deliveryAddress || '').slice(0, 255),
      items: JSON.stringify(items),
      sellerId: Array.isArray(sellerIds) && sellerIds[0] ? String(sellerIds[0]) : 'campus_store',
      totalAmount: Number(totalAmount) || 0,
      paymentMethod: String(paymentMethod || 'COD'),
      paymentStatus: paymentMethod === 'UPI_QR' ? 'Verification Pending' : 'COD Pending',
      utrNumber: utrNumber ? String(utrNumber) : '',
      orderStatus: 'Pending Seller Approval',
      chat: JSON.stringify([]),
      placedAt: Date.now()
    };

    const created = await createRow(TABLES.orders, orderDoc);
    res.status(201).json({
      ...created,
      items,
      chat: []
    });
  } catch (err) {
    console.error('Place Order Error:', err.message);
    res.status(500).json({ message: 'Order place nahi ho paya: ' + err.message });
  }
});

// Get Orders (Customer / Seller / Admin)
router.get('/', async (req, res) => {
  try {
    const rows = await listRows(TABLES.orders);
    const role = String(req.query.role || '').toLowerCase();
    const userId = String(req.query.userId || '').trim();

    const parsed = rows.map(o => {
      let items = [];
      let chat = [];
      try { items = typeof o.items === 'string' ? JSON.parse(o.items) : (o.items || []); } catch {}
      try { chat = typeof o.chat === 'string' ? JSON.parse(o.chat) : (o.chat || []); } catch {}
      return { ...o, items, chat };
    });

    const filtered = parsed.filter(o => {
      if (role === 'customer' && userId) return String(o.customerId) === userId;
      if (role === 'seller' && userId) return String(o.sellerId) === userId;
      return true;
    }).sort((a, b) => (Number(b.placedAt) || 0) - (Number(a.placedAt) || 0));

    res.json(filtered);
  } catch (err) {
    console.error('Get Orders Error:', err.message);
    res.json([]);
  }
});

// Update Order Status
router.put('/status/:id', async (req, res) => {
  try {
    const order = await getRow(TABLES.orders, req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const updates = { orderStatus: String(req.body.orderStatus || order.orderStatus) };
    if (req.body.paymentStatus) updates.paymentStatus = String(req.body.paymentStatus);
    if (updates.orderStatus === 'Delivered') updates.deliveredAt = new Date().toISOString();

    await updateRow(TABLES.orders, order._id, updates);
    res.json({ message: 'Order status updated!', ...updates });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Add Chat Message to Order
router.post('/:id/chat', async (req, res) => {
  try {
    const order = await getRow(TABLES.orders, req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    let chat = [];
    try { chat = typeof order.chat === 'string' ? JSON.parse(order.chat) : (order.chat || []); } catch {}

    chat.push({
      sender: String(req.body.sender || 'User'),
      text: String(req.body.text || req.body.message || ''),
      time: Date.now()
    });

    await updateRow(TABLES.orders, order._id, { chat: JSON.stringify(chat) });
    res.json({ message: 'Sent', chat });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;

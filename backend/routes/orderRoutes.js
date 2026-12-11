const express = require('express');
const { db } = require('../firebase');

const router = express.Router();
const ordersCol = db.collection('orders');

router.post('/generate-upi', async (req, res) => {
  try {
    const { amount } = req.body;
    const upiId = process.env.MERCHANT_UPI_ID;
    const merchantName = process.env.MERCHANT_NAME || 'OnCampusFood';
    const note = `HB_${Date.now().toString().slice(-5)}`;
    const upiLink = `upi://pay?pa=${upiId}&pn=${encodeURIComponent(merchantName)}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${note}`;
    res.json({ upiLink, upiId, merchantName, amount: Number(amount).toFixed(2) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/place', async (req, res) => {
  try {
    const { customerId, customerName, customerPhone, deliveryAddress, items, totalAmount, paymentMethod, utrNumber } = req.body;
    const sellerIds = [...new Set(items.map(i => i.sellerId))];
    const orderData = {
      customerId, customerName, customerPhone, deliveryAddress, items, sellerIds,
      totalAmount: Number(totalAmount), paymentMethod,
      orderStatus: 'Pending Seller Approval', createdAt: Date.now()
    };

    if (paymentMethod === 'UPI_QR') {
      const cleanUtr = String(utrNumber || '').trim();
      if (!/^\d{12}$/.test(cleanUtr)) return res.status(400).json({ message: 'Invalid UTR! Enter exact 12-digit numeric UPI Ref ID.' });
      if (/^(\d)\1{11}$/.test(cleanUtr) || cleanUtr === '123456789012') return res.status(400).json({ message: 'Fake UTR pattern blocked!' });

      const duplicateCheck = await ordersCol.where('utrNumber', '==', cleanUtr).get();
      if (!duplicateCheck.empty) return res.status(400).json({ message: 'Duplicate UTR! This transaction ID has already been used.' });

      orderData.utrNumber = cleanUtr;
      orderData.paymentStatus = 'Verification Pending';
    } else if (paymentMethod === 'COD') {
      orderData.utrNumber = null;
      orderData.paymentStatus = 'COD Pending';
    } else {
      return res.status(400).json({ message: 'Invalid payment method.' });
    }

    const docRef = await ordersCol.add(orderData);
    res.status(201).json({ message: 'Request sent! Waiting for Seller approval.', order: { _id: docRef.id, ...orderData } });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const { role, userId } = req.query;
    const snapshot = await ordersCol.get();
    let orders = snapshot.docs
      .map(doc => ({ _id: doc.id, ...doc.data() }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (role === 'customer') orders = orders.filter(o => o.customerId === userId);
    else if (role === 'seller') orders = orders.filter(o => o.sellerIds && o.sellerIds.includes(userId));
    res.json(orders);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/status/:id', async (req, res) => {
  try {
    const { orderStatus, paymentStatus } = req.body;
    const docRef = ordersCol.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ message: 'Order not found' });

    const current = doc.data();
    const updates = {};
    if (orderStatus) updates.orderStatus = orderStatus;
    if (paymentStatus) updates.paymentStatus = paymentStatus;
    if (paymentStatus === 'Verified & Paid' && current.orderStatus === 'Pending Seller Approval') updates.orderStatus = 'Order Confirmed';
    if (paymentStatus === 'Rejected (Invalid UTR)') updates.orderStatus = 'Rejected by Seller';
    if (orderStatus === 'Delivered' && current.paymentMethod === 'COD') updates.paymentStatus = 'COD Collected';

    await docRef.update(updates);
    res.json({ _id: doc.id, ...current, ...updates });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
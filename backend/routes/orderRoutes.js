const express = require('express');
const admin = require('firebase-admin');
const { db } = require('../firebase');

const router = express.Router();
const ordersCol = db.collection('orders');
const usersCol = db.collection('users');
const adminSellerChatsCol = db.collection('admin_seller_chats');

function extractPhoneDigits(val = '') {
  return String(val || '').replace(/\D/g, '').trim();
}

async function resolveSellerContactMap(sellerIds = []) {
  const uniqueIds = [...new Set((Array.isArray(sellerIds) ? sellerIds : []).map(id => String(id || '').trim()).filter(Boolean))];
  const contactMap = new Map();

  for (const sid of uniqueIds) {
    try {
      const userDoc = await usersCol.doc(sid).get();
      if (userDoc.exists) {
        const u = userDoc.data() || {};
        const phone = extractPhoneDigits(u.whatsappNumber || u.phone || u.mobile || '');
        if (phone) {
          contactMap.set(sid, {
            phone,
            shopName: String(u.shopName || u.name || 'Campus Kitchen').trim()
          });
        }
      }
    } catch {
      // Ignore individual user lookup errors
    }
  }

  if (contactMap.size < uniqueIds.length) {
    try {
      const snap = await usersCol.where('role', '==', 'seller').get();
      snap.forEach(doc => {
        const u = doc.data() || {};
        const phone = extractPhoneDigits(u.whatsappNumber || u.phone || u.mobile || '');
        if (!phone) return;
        const entry = { phone, shopName: String(u.shopName || u.name || 'Campus Kitchen').trim() };
        if (uniqueIds.includes(doc.id) && !contactMap.has(doc.id)) {
          contactMap.set(doc.id, entry);
        }
        if (u.shopName) {
          const shopKey = String(u.shopName).trim().toLowerCase();
          if (!contactMap.has(shopKey)) contactMap.set(shopKey, entry);
        }
      });
    } catch {
      // Ignore fallback query errors
    }
  }

  return contactMap;
}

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
    const safeItems = Array.isArray(items) ? items : [];
    const sellerIds = [...new Set(safeItems.map(i => i.sellerId).filter(Boolean))];
    const contactMap = await resolveSellerContactMap(sellerIds);

    let primarySellerPhone = '';
    let primarySellerWhatsapp = '';
    const enrichedItems = safeItems.map(item => {
      const sid = String(item?.sellerId || '').trim();
      const shopKey = String(item?.shopName || '').trim().toLowerCase();
      const matched = contactMap.get(sid) || contactMap.get(shopKey) || null;
      const itemPhone = extractPhoneDigits(item?.sellerPhone || item?.sellerWhatsapp || matched?.phone || '');
      if (itemPhone && !primarySellerPhone) {
        primarySellerPhone = itemPhone;
        primarySellerWhatsapp = itemPhone;
      }
      return {
        ...item,
        sellerPhone: itemPhone || item?.sellerPhone || '',
        sellerWhatsapp: itemPhone || item?.sellerWhatsapp || ''
      };
    });

    const orderData = {
      customerId,
      customerName,
      customerPhone,
      sellerPhone: primarySellerPhone,
      sellerWhatsapp: primarySellerWhatsapp,
      deliveryAddress,
      items: enrichedItems,
      sellerIds,
      chat: [],
      totalAmount: Number(totalAmount),
      paymentMethod,
      orderStatus: 'Pending Seller Approval',
      createdAt: Date.now()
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

    const allSellerIds = orders.flatMap(o => Array.isArray(o.sellerIds) ? o.sellerIds : []);
    const contactMap = await resolveSellerContactMap(allSellerIds);

    orders = orders.map(o => {
      const firstItem = Array.isArray(o.items) && o.items.length ? o.items[0] : null;
      const sid = String(firstItem?.sellerId || (Array.isArray(o.sellerIds) ? o.sellerIds[0] : '') || '').trim();
      const shopKey = String(firstItem?.shopName || o.shopName || '').trim().toLowerCase();
      const matched = contactMap.get(sid) || contactMap.get(shopKey) || null;
      const resolvedPhone = extractPhoneDigits(
        o.sellerWhatsapp || o.sellerPhone || o.shopPhone || firstItem?.sellerPhone || matched?.phone || ''
      );
      return {
        ...o,
        sellerPhone: resolvedPhone || o.sellerPhone || '',
        sellerWhatsapp: resolvedPhone || o.sellerWhatsapp || ''
      };
    });

    res.json(orders);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

async function appendOrderChatMessage(req, res) {
  try {
    const orderId = String(req.params.id || req.body?.orderId || '').trim();
    const sender = String(req.body?.sender || req.body?.role || 'User').trim();
    const text = String(req.body?.text || req.body?.message || '').trim();

    if (!orderId) return res.status(400).json({ message: 'Order ID is required.' });
    if (!text) return res.status(400).json({ message: 'Message text is required.' });

    const docRef = ordersCol.doc(orderId);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ message: 'Order not found.' });

    const msgItem = {
      sender,
      text,
      time: Date.now()
    };

    const arrayUnion = admin?.firestore?.FieldValue?.arrayUnion;
    if (typeof arrayUnion === 'function') {
      await docRef.update({
        chat: arrayUnion(msgItem),
        updatedAt: Date.now()
      });
    } else {
      const currentData = doc.data() || {};
      const existingChat = Array.isArray(currentData.chat) ? currentData.chat : [];
      existingChat.push(msgItem);
      await docRef.update({
        chat: existingChat,
        updatedAt: Date.now()
      });
    }

    const updatedDoc = await docRef.get();
    const updatedData = updatedDoc.data() || {};
    res.status(201).json({
      message: 'Message sent',
      msg: msgItem,
      chat: Array.isArray(updatedData.chat) ? updatedData.chat : [msgItem]
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
}

router.post('/:id/chat', appendOrderChatMessage);
router.post('/:id/messages', appendOrderChatMessage);

router.get('/admin-seller-chat/:sellerId', async (req, res) => {
  try {
    const sellerId = String(req.params.sellerId || '').trim();
    if (!sellerId) return res.status(400).json({ message: 'Seller ID is required.' });

    const doc = await adminSellerChatsCol.doc(sellerId).get();
    const messages = doc.exists && Array.isArray(doc.data()?.messages)
      ? doc.data().messages
      : [];
    res.json({ sellerId, messages });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/admin-seller-chat/:sellerId', async (req, res) => {
  try {
    const sellerId = String(req.params.sellerId || '').trim();
    const sender = String(req.body?.sender || 'User').trim();
    const role = String(req.body?.role || 'seller').trim();
    const text = String(req.body?.text || req.body?.message || '').trim();

    if (!sellerId) return res.status(400).json({ message: 'Seller ID is required.' });
    if (!text) return res.status(400).json({ message: 'Message text is required.' });

    const msgItem = {
      sender,
      role,
      text,
      time: Date.now()
    };

    const docRef = adminSellerChatsCol.doc(sellerId);
    const arrayUnion = admin?.firestore?.FieldValue?.arrayUnion;
    if (typeof arrayUnion === 'function') {
      await docRef.set({
        sellerId,
        updatedAt: Date.now(),
        messages: arrayUnion(msgItem)
      }, { merge: true });
    } else {
      const snap = await docRef.get();
      const existing = snap.exists && Array.isArray(snap.data()?.messages) ? snap.data().messages : [];
      existing.push(msgItem);
      await docRef.set({
        sellerId,
        updatedAt: Date.now(),
        messages: existing
      }, { merge: true });
    }

    const updatedSnap = await docRef.get();
    const messages = updatedSnap.exists && Array.isArray(updatedSnap.data()?.messages)
      ? updatedSnap.data().messages
      : [msgItem];

    res.status(201).json({ message: 'Sent', msg: msgItem, messages });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/status/:id', async (req, res) => {
  try {
    const { orderStatus, paymentStatus, rejectionReason, rejectedAt, deliveredAt } = req.body;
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

    const effectiveStatus = updates.orderStatus || current.orderStatus;
    if (effectiveStatus === 'Rejected by Seller') {
      const cleanReason = String(rejectionReason || '').trim().slice(0, 80) || 'Item Unavailable';
      updates.rejectionReason = cleanReason;
      updates.rejectedAt = Number(rejectedAt) || current.rejectedAt || Date.now();
    }
    if (effectiveStatus === 'Delivered') {
      updates.deliveredAt = Number(deliveredAt) || current.deliveredAt || Date.now();
    }

    await docRef.update(updates);
    res.json({ _id: doc.id, ...current, ...updates });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
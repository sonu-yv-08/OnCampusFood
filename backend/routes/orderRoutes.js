const express = require('express');
const {
  TABLES,
  listRows,
  getRow,
  createRow,
  updateRow,
  upsertRow
} = require('../appwrite');

const router = express.Router();

function extractPhoneDigits(val = '') {
  return String(val || '').replace(/\D/g, '').trim();
}

function parseJsonArray(val, fallback = []) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function serializeJsonArray(val, maxLen = 9000) {
  const arr = Array.isArray(val) ? val : [];
  let raw = JSON.stringify(arr);
  if (raw.length <= maxLen) return raw;

  // Trim oldest entries if payload exceeds column size limit
  const copy = [...arr];
  while (copy.length > 0 && JSON.stringify(copy).length > maxLen) {
    copy.shift();
  }
  raw = JSON.stringify(copy);
  return raw.length <= maxLen ? raw : '[]';
}

function hydrateOrderRow(row = {}) {
  const id = row._id || row.id || '';
  const items = parseJsonArray(row.items, []);
  const sellerIds = parseJsonArray(row.sellerIds, []);
  const chat = parseJsonArray(row.chat, []);
  return {
    ...row,
    _id: id,
    id,
    items,
    sellerIds,
    chat,
    totalAmount: Number(row.totalAmount) || 0,
    createdAt: Number(row.createdAt) || 0,
    placedAt: Number(row.placedAt) || Number(row.createdAt) || 0,
    updatedAt: Number(row.updatedAt) || 0
  };
}

async function resolveSellerContactMap(sellerIds = []) {
  const uniqueIds = [...new Set((Array.isArray(sellerIds) ? sellerIds : []).map(id => String(id || '').trim()).filter(Boolean))];
  const contactMap = new Map();

  for (const sid of uniqueIds) {
    try {
      const u = await getRow(TABLES.users, sid);
      if (u) {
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
      const allUsers = await listRows(TABLES.users);
      allUsers.forEach((u) => {
        if (String(u?.role || '').toLowerCase() !== 'seller') return;
        const docId = String(u._id || u.id || '').trim();
        const phone = extractPhoneDigits(u.whatsappNumber || u.phone || u.mobile || '');
        if (!phone) return;
        const entry = { phone, shopName: String(u.shopName || u.name || 'Campus Kitchen').trim() };
        if (uniqueIds.includes(docId) && !contactMap.has(docId)) {
          contactMap.set(docId, entry);
        }
        if (u.shopName) {
          const shopKey = String(u.shopName).trim().toLowerCase();
          if (!contactMap.has(shopKey)) contactMap.set(shopKey, entry);
        }
      });
    } catch {
      // Ignore fallback lookup errors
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
    const {
      customerId,
      customerName,
      customerPhone,
      college,
      deliveryAddress,
      items,
      totalAmount,
      paymentMethod,
      utrNumber,
      placedAt
    } = req.body;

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

    const nowMs = Math.floor(Date.now());
    const orderPayload = {
      customerId: String(customerId || '').trim().slice(0, 120),
      customerName: String(customerName || '').trim().slice(0, 150),
      customerPhone: String(customerPhone || '').trim().slice(0, 30),
      sellerPhone: String(primarySellerPhone || '').slice(0, 30),
      sellerWhatsapp: String(primarySellerWhatsapp || '').slice(0, 30),
      college: String(college || '').trim().slice(0, 150),
      deliveryAddress: String(deliveryAddress || '').trim().slice(0, 300),
      items: serializeJsonArray(enrichedItems, 7800),
      sellerIds: serializeJsonArray(sellerIds, 1450),
      chat: serializeJsonArray([], 1900),
      totalAmount: Number(totalAmount) || 0,
      paymentMethod: String(paymentMethod || '').trim().slice(0, 30),
      orderStatus: 'Pending Seller Approval',
      placedAt: Number(placedAt) || nowMs,
      createdAt: nowMs,
      updatedAt: nowMs
    };

    if (paymentMethod === 'UPI_QR') {
      const cleanUtr = String(utrNumber || '').trim();
      if (!/^\d{12}$/.test(cleanUtr)) {
        return res.status(400).json({ message: 'Invalid UTR! Enter exact 12-digit numeric UPI Ref ID.' });
      }
      if (/^(\d)\1{11}$/.test(cleanUtr) || cleanUtr === '123456789012') {
        return res.status(400).json({ message: 'Fake UTR pattern blocked!' });
      }

      const existingOrders = await listRows(TABLES.orders);
      const duplicateCheck = existingOrders.some(o => String(o?.utrNumber || '').trim() === cleanUtr);
      if (duplicateCheck) {
        return res.status(400).json({ message: 'Duplicate UTR! This transaction ID has already been used.' });
      }

      orderPayload.utrNumber = cleanUtr.slice(0, 30);
      orderPayload.paymentStatus = 'Verification Pending';
    } else if (paymentMethod === 'COD') {
      orderPayload.utrNumber = '';
      orderPayload.paymentStatus = 'COD Pending';
    } else {
      return res.status(400).json({ message: 'Invalid payment method.' });
    }

    const created = await createRow(TABLES.orders, orderPayload);
    const hydratedOrder = {
      ...hydrateOrderRow(created),
      items: enrichedItems,
      sellerIds,
      chat: []
    };

    res.status(201).json({
      message: 'Request sent! Waiting for Seller approval.',
      order: hydratedOrder
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const { role, userId } = req.query;
    const rows = await listRows(TABLES.orders);
    let orders = rows
      .map(hydrateOrderRow)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (role === 'customer') {
      orders = orders.filter(o => String(o.customerId || '') === String(userId || ''));
    } else if (role === 'seller') {
      orders = orders.filter(o => Array.isArray(o.sellerIds) && o.sellerIds.includes(String(userId || '')));
    }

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

    const existingRow = await getRow(TABLES.orders, orderId);
    if (!existingRow) return res.status(404).json({ message: 'Order not found.' });

    const msgItem = {
      sender,
      text,
      time: Math.floor(Date.now())
    };

    const existingChat = parseJsonArray(existingRow.chat, []);
    existingChat.push(msgItem);
    const serializedChat = serializeJsonArray(existingChat, 1900);
    const updatedAt = Math.floor(Date.now());

    await updateRow(TABLES.orders, existingRow._id || existingRow.id, {
      chat: serializedChat,
      updatedAt
    });

    const parsedUpdatedChat = parseJsonArray(serializedChat, [msgItem]);
    res.status(201).json({
      message: 'Message sent',
      msg: msgItem,
      chat: parsedUpdatedChat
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

    let chatRow = await getRow(TABLES.adminSellerChats, sellerId);
    if (!chatRow) {
      const allChats = await listRows(TABLES.adminSellerChats);
      chatRow = allChats.find(r => String(r?.sellerId || '').trim() === sellerId) || null;
    }

    const messages = chatRow ? parseJsonArray(chatRow.messages, []) : [];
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

    let existingRow = await getRow(TABLES.adminSellerChats, sellerId);
    let targetDocId = sellerId;
    if (!existingRow) {
      const allChats = await listRows(TABLES.adminSellerChats);
      existingRow = allChats.find(r => String(r?.sellerId || '').trim() === sellerId) || null;
      if (existingRow) {
        targetDocId = existingRow._id || existingRow.id || sellerId;
      }
    }

    const msgItem = {
      sender,
      role,
      text,
      time: Math.floor(Date.now())
    };

    const existingMsgs = existingRow ? parseJsonArray(existingRow.messages, []) : [];
    existingMsgs.push(msgItem);
    const serializedMessages = serializeJsonArray(existingMsgs, 7800);
    const updatedAt = Math.floor(Date.now());

    await upsertRow(TABLES.adminSellerChats, targetDocId, {
      sellerId: sellerId.slice(0, 120),
      messages: serializedMessages,
      updatedAt
    });

    const messages = parseJsonArray(serializedMessages, [msgItem]);
    res.status(201).json({ message: 'Sent', msg: msgItem, messages });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/status/:id', async (req, res) => {
  try {
    const { orderStatus, paymentStatus } = req.body;
    const currentRow = await getRow(TABLES.orders, req.params.id);
    if (!currentRow) return res.status(404).json({ message: 'Order not found' });

    const current = hydrateOrderRow(currentRow);
    const updates = {
      updatedAt: Math.floor(Date.now())
    };

    if (orderStatus) updates.orderStatus = String(orderStatus).slice(0, 80);
    if (paymentStatus) updates.paymentStatus = String(paymentStatus).slice(0, 60);
    if (paymentStatus === 'Verified & Paid' && current.orderStatus === 'Pending Seller Approval') {
      updates.orderStatus = 'Order Confirmed';
    }
    if (paymentStatus === 'Rejected (Invalid UTR)') {
      updates.orderStatus = 'Rejected by Seller';
    }
    if (orderStatus === 'Delivered' && current.paymentMethod === 'COD') {
      updates.paymentStatus = 'COD Collected';
    }

    const docId = current._id || current.id;
    await updateRow(TABLES.orders, docId, updates);
    res.json({ ...current, ...updates, _id: docId });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
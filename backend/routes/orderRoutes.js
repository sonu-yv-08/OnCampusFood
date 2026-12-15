const express = require('express');
const jwt = require('jsonwebtoken');
const { TABLES, listRows, getRow, createRow, updateRow } = require('../appwrite');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'oncampusfood_super_secret_key_2026';
const TWO_MIN_CANCEL_MS = 2 * 60 * 1000;

const ALLOWED_ORDER_STATUSES = new Set([
  'Pending Seller Approval',
  'Order Confirmed',
  'Accepted',
  'Preparing',
  'On the Way',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
  'Cancelled by Customer',
  'Rejected',
  'Rejected by Seller'
]);

const ALLOWED_PAYMENT_STATUSES = new Set([
  'Verification Pending',
  'COD Pending',
  'Paid',
  'Failed',
  'Refunded'
]);

function authenticate(req, res, next) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Login required.' });
  }
  try {
    req.auth = jwt.verify(header.slice(7), JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ message: 'Session expired. Please login again.' });
  }
}

async function getCallerUser(req) {
  const user = await getRow(TABLES.users, req.auth.id);
  if (!user) return null;
  const role = String(user.role || '').trim().toLowerCase() || 'customer';
  return { ...user, role };
}

function getDocId(doc) {
  return String(doc?._id || doc?.$id || '').trim();
}

// Generate Dynamic UPI QR Link
router.post('/generate-upi', authenticate, (req, res) => {
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
    return res.status(400).json({ message: 'Valid order amount required.' });
  }
  const upiId = process.env.MERCHANT_UPI_ID || 'sonu@upi';
  const name = encodeURIComponent(process.env.MERCHANT_NAME || 'OnCampusFood');
  const upiLink = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${name}&am=${amount.toFixed(2)}&cu=INR`;

  res.json({ upiId, amount: amount.toFixed(2), upiLink });
});

// Place New Order
router.post('/place', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const callerId = getDocId(caller);
    const {
      customerName,
      customerPhone,
      college,
      deliveryAddress,
      items,
      sellerIds,
      paymentMethod,
      utrNumber,
      placedAt
    } = req.body;

    if (!Array.isArray(items) || !items.length || items.length > 50) {
      return res.status(400).json({ message: 'Cart empty hai ya items limit exceed hui hai!' });
    }

    let computedTotal = 0;
    const normalizedItems = [];
    for (const rawItem of items) {
      const qty = Number(rawItem?.qty ?? rawItem?.quantity ?? 1);
      const price = Number(rawItem?.price);
      if (!Number.isInteger(qty) || qty <= 0 || qty > 50 || !Number.isFinite(price) || price < 0 || price > 100000) {
        return res.status(400).json({ message: 'Cart mein invalid item quantity ya price hai.' });
      }
      computedTotal += price * qty;
      normalizedItems.push({
        ...rawItem,
        qty,
        price
      });
    }

    computedTotal = Math.round(computedTotal * 100) / 100;
    if (computedTotal <= 0) {
      return res.status(400).json({ message: 'Order total zero se zyada hona chahiye.' });
    }

    const method = String(paymentMethod || 'COD').toUpperCase() === 'UPI_QR' ? 'UPI_QR' : 'COD';
    const cleanUtr = String(utrNumber || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 30);
    const orderPlacedAt = Number(placedAt) > 0 ? Number(placedAt) : Date.now();

    const orderDoc = {
      customerId: callerId,
      customerName: String(customerName || caller.name || 'Student').trim().slice(0, 150),
      customerPhone: String(customerPhone || caller.phone || '').trim().slice(0, 20),
      college: String(college || caller.college || '').trim().slice(0, 150),
      deliveryAddress: String(deliveryAddress || '').trim().slice(0, 255),
      items: JSON.stringify(normalizedItems),
      sellerId: Array.isArray(sellerIds) && sellerIds[0] ? String(sellerIds[0]).trim().slice(0, 100) : 'campus_store',
      totalAmount: computedTotal,
      paymentMethod: method,
      paymentStatus: method === 'UPI_QR' ? 'Verification Pending' : 'COD Pending',
      utrNumber: cleanUtr,
      orderStatus: 'Pending Seller Approval',
      chat: JSON.stringify([]),
      placedAt: orderPlacedAt
    };

    const created = await createRow(TABLES.orders, orderDoc);
    res.status(201).json({
      ...created,
      items: normalizedItems,
      chat: []
    });
  } catch (err) {
    console.error('Place Order Error:', err.message);
    res.status(500).json({ message: 'Order place nahi ho paya: ' + err.message });
  }
});

// Get Orders (Strictly scoped to logged-in Customer, Seller, or Admin)
router.get('/', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const callerId = getDocId(caller);
    const rows = await listRows(TABLES.orders);
    const parsed = rows.map(o => {
      let items = [];
      let chat = [];
      try { items = typeof o.items === 'string' ? JSON.parse(o.items) : (o.items || []); } catch {}
      try { chat = typeof o.chat === 'string' ? JSON.parse(o.chat) : (o.chat || []); } catch {}
      return { ...o, items, chat };
    });

    const filtered = parsed.filter(o => {
      if (caller.role === 'admin') return true;
      if (caller.role === 'seller') return String(o.sellerId) === callerId;
      return String(o.customerId) === callerId;
    }).sort((a, b) => (Number(b.placedAt) || 0) - (Number(a.placedAt) || 0));

    res.json(filtered);
  } catch (err) {
    console.error('Get Orders Error:', err.message);
    res.status(500).json({ message: 'Orders load nahi ho sake.' });
  }
});

// Update Order Status (Order Customer cancelling within window, Order's Seller, or Admin)
router.put('/status/:id', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const order = await getRow(TABLES.orders, req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const callerId = getDocId(caller);
    const orderId = getDocId(order);
    const isSellerOwner = caller.role === 'seller' && String(order.sellerId) === callerId;
    const isCustomerOwner = String(order.customerId) === callerId;

    const nextOrderStatus = req.body.orderStatus ? String(req.body.orderStatus).trim() : order.orderStatus;
    if (!ALLOWED_ORDER_STATUSES.has(nextOrderStatus)) {
      return res.status(400).json({ message: 'Invalid orderStatus value.' });
    }

    const isCustomerCancelling =
      isCustomerOwner &&
      (nextOrderStatus === 'Cancelled by Customer' || nextOrderStatus === 'Cancelled');

    if (isCustomerCancelling) {
      const terminalStatuses = new Set([
        'Delivered',
        'Rejected',
        'Rejected by Seller',
        'Cancelled',
        'Cancelled by Customer'
      ]);
      if (terminalStatuses.has(String(order.orderStatus || ''))) {
        return res.status(400).json({ message: 'This order can no longer be cancelled.' });
      }
      const placedMs = Number(order.placedAt) || Date.parse(order.createdAt || '') || 0;
      if (placedMs && (Date.now() - placedMs) > TWO_MIN_CANCEL_MS) {
        return res.status(400).json({ message: '2-minute cancellation window has expired.' });
      }
    } else if (caller.role !== 'admin' && !isSellerOwner) {
      return res.status(403).json({ message: 'Forbidden: aap is order ka status update nahi kar sakte.' });
    }

    const updates = { orderStatus: nextOrderStatus };
    if (req.body.paymentStatus) {
      const nextPaymentStatus = String(req.body.paymentStatus).trim();
      if (!ALLOWED_PAYMENT_STATUSES.has(nextPaymentStatus)) {
        return res.status(400).json({ message: 'Invalid paymentStatus value.' });
      }
      updates.paymentStatus = nextPaymentStatus;
    }
    if (nextOrderStatus === 'Delivered') {
      updates.deliveredAt = new Date().toISOString();
    }

    await updateRow(TABLES.orders, orderId, updates);
    res.json({ message: 'Order status updated!', ...updates });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Add Chat Message to Order (Order customer, seller, or admin only)
router.post('/:id/chat', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const order = await getRow(TABLES.orders, req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const callerId = getDocId(caller);
    const orderId = getDocId(order);
    const isCustomer = String(order.customerId) === callerId;
    const isSeller = String(order.sellerId) === callerId;
    if (caller.role !== 'admin' && !isCustomer && !isSeller) {
      return res.status(403).json({ message: 'Forbidden: aap is order ki chat mein message nahi bhej sakte.' });
    }

    const messageText = String(req.body.text || req.body.message || '').trim().slice(0, 500);
    if (!messageText) {
      return res.status(400).json({ message: 'Message empty nahi ho sakta.' });
    }

    let chat = [];
    try { chat = typeof order.chat === 'string' ? JSON.parse(order.chat) : (order.chat || []); } catch {}

    chat.push({
      sender: String(caller.name || caller.role || 'User').slice(0, 80),
      text: messageText,
      time: Date.now()
    });

    await updateRow(TABLES.orders, orderId, { chat: JSON.stringify(chat) });
    res.json({ message: 'Sent', chat });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
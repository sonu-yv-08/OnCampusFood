const express = require('express');
const jwt = require('jsonwebtoken');
const { TABLES, listRows, getRow, createRow, updateRow } = require('../appwrite');

const router = express.Router();

const JWT_SECRET = String(process.env.JWT_SECRET || '').trim();
if (!JWT_SECRET) {
  throw new Error('CRITICAL SECURITY ERROR: JWT_SECRET environment variable is missing!');
}

const ADMIN_EMAIL_SET = new Set(
  String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)
);

const TWO_MIN_CANCEL_MS = 2 * 60 * 1000;

// In-memory cache/fallback for admin-seller chats (synced to Appwrite users.adminSellerChat if attribute exists)
const adminSellerChatCache = new Map();

const TERMINAL_ORDER_STATUSES = new Set([
  'Delivered',
  'Closed',
  'Closed by Seller',
  'Rejected',
  'Rejected by Seller',
  'Cancelled',
  'Cancelled by Customer'
]);

const ALLOWED_ORDER_STATUSES = new Set([
  'Pending Seller Approval',
  'Order Confirmed',
  'Accepted',
  'Preparing',
  'On the Way',
  'Out for Delivery',
  'Delivered',
  'Closed',
  'Closed by Seller',
  'Cancelled',
  'Cancelled by Customer',
  'Rejected',
  'Rejected by Seller'
]);

const ALLOWED_PAYMENT_STATUSES = new Set([
  'Verification Pending',
  'COD Pending',
  'Paid',
  'Verified & Paid',
  'Failed',
  'Rejected',
  'Refunded',
  'Cancelled'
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

function getDocId(doc) {
  return String(doc?._id || doc?.$id || '').trim();
}

async function getCallerUser(req) {
  const user = await getRow(TABLES.users, req.auth.id);
  if (!user) return null;
  const email = String(user.email || '').trim().toLowerCase();
  const dbRole = String(user.role || '').trim().toLowerCase() || 'customer';
  const isAdmin = ADMIN_EMAIL_SET.has(email) || dbRole === 'admin';
  const role = isAdmin ? 'admin' : dbRole;
  return { ...user, role };
}

function parseOrderSellerIds(order, parsedItems = []) {
  const ids = new Set();
  if (order?.sellerId) ids.add(String(order.sellerId).trim());
  if (Array.isArray(order?.sellerIds)) {
    order.sellerIds.forEach(id => id && ids.add(String(id).trim()));
  } else if (typeof order?.sellerIds === 'string' && order.sellerIds.trim()) {
    try {
      const arr = JSON.parse(order.sellerIds);
      if (Array.isArray(arr)) arr.forEach(id => id && ids.add(String(id).trim()));
    } catch {
      order.sellerIds.split(',').forEach(id => id.trim() && ids.add(id.trim()));
    }
  }
  if (Array.isArray(parsedItems)) {
    parsedItems.forEach(item => {
      if (item?.sellerId) ids.add(String(item.sellerId).trim());
    });
  }
  return Array.from(ids).filter(Boolean);
}

function isOrderForSeller(order, sellerSellerIds, caller) {
  const callerId = getDocId(caller).toLowerCase();
  const callerShop = String(caller?.shopName || '').trim().toLowerCase();
  const primarySeller = String(order?.sellerId || '').trim().toLowerCase();

  if (callerId && primarySeller === callerId) return true;
  if (callerId && sellerSellerIds.some(id => String(id).toLowerCase() === callerId)) return true;
  if (callerShop && primarySeller === callerShop) return true;
  if (callerShop && sellerSellerIds.some(id => String(id).toLowerCase() === callerShop)) return true;
  return false;
}

async function safeCreateOrderRow(orderDoc) {
  const payload = { ...orderDoc };
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await createRow(TABLES.orders, payload);
    } catch (err) {
      const msg = String(err?.message || '');
      const unknownAttrMatch = msg.match(/Unknown attribute:\s*"([^"]+)"/i);
      if (unknownAttrMatch && unknownAttrMatch[1] && Object.prototype.hasOwnProperty.call(payload, unknownAttrMatch[1])) {
        delete payload[unknownAttrMatch[1]];
        continue;
      }
      throw err;
    }
  }
  return createRow(TABLES.orders, payload);
}

async function safeUpdateOrderRow(orderId, updates) {
  const payload = { ...updates };
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await updateRow(TABLES.orders, orderId, payload);
    } catch (err) {
      const msg = String(err?.message || '');
      const unknownAttrMatch = msg.match(/Unknown attribute:\s*"([^"]+)"/i);
      if (unknownAttrMatch && unknownAttrMatch[1] && Object.prototype.hasOwnProperty.call(payload, unknownAttrMatch[1])) {
        delete payload[unknownAttrMatch[1]];
        continue;
      }
      throw err;
    }
  }
  return updateRow(TABLES.orders, orderId, payload);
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

// Place New Order (Server-side price verification against DB foodItems)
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
      return res.status(400).json({ message: 'Your cart is empty or the item limit has been exceeded!' });
    }

    let dbFoodRows = [];
    try {
      dbFoodRows = await listRows(TABLES.foodItems);
    } catch (dbErr) {
      console.error('Place Order food lookup failed:', dbErr.message);
      return res.status(503).json({ message: 'Could not verify menu prices right now. Please try again.' });
    }
    const foodById = new Map();
    const foodByName = new Map();
    for (const f of dbFoodRows) {
      const fid = getDocId(f);
      if (fid) foodById.set(fid, f);
      const fname = String(f?.name || '').trim().toLowerCase();
      if (fname && !foodByName.has(fname)) foodByName.set(fname, f);
    }

    let computedTotal = 0;
    const normalizedItems = [];
    const verifiedSellerIds = new Set();

    for (const rawItem of items) {
      const qty = Number(rawItem?.qty ?? rawItem?.quantity ?? 1);
      if (!Number.isInteger(qty) || qty <= 0 || qty > 50) {
        return res.status(400).json({ message: 'Invalid item quantity in the cart.' });
      }

      const rawId = String(rawItem?.foodId || rawItem?._id || '').trim();
      const rawName = String(rawItem?.name || '').trim();
      const matchedFood = (rawId && foodById.get(rawId)) || (rawName && foodByName.get(rawName.toLowerCase())) || null;

      if (matchedFood && matchedFood.inStock === false) {
        return res.status(400).json({ message: `"${matchedFood.name}" is currently out of stock.` });
      }

      const verifiedPrice = matchedFood
        ? Number(matchedFood.price)
        : Number(rawItem?.price);

      if (!Number.isFinite(verifiedPrice) || verifiedPrice <= 0 || verifiedPrice > 100000) {
        return res.status(400).json({ message: 'Invalid item price in the cart.' });
      }

      const itemSellerId = String(matchedFood?.sellerId || rawItem?.sellerId || '').trim();
      if (itemSellerId) verifiedSellerIds.add(itemSellerId);

      computedTotal += verifiedPrice * qty;
      normalizedItems.push({
        foodId: matchedFood ? getDocId(matchedFood) : rawId.slice(0, 100),
        name: String(matchedFood?.name || rawName || 'Item').slice(0, 150),
        qty,
        quantity: qty,
        price: Math.round(verifiedPrice * 100) / 100,
        sellerId: itemSellerId.slice(0, 100)
      });
    }

    computedTotal = Math.round(computedTotal * 100) / 100;
    if (computedTotal <= 0) {
      return res.status(400).json({ message: 'Order total must be greater than zero.' });
    }

    const method = String(paymentMethod || 'COD').toUpperCase() === 'UPI_QR' ? 'UPI_QR' : 'COD';
    const cleanUtr = String(utrNumber || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 30);
    if (method === 'UPI_QR' && !/^\d{12}$/.test(cleanUtr)) {
      return res.status(400).json({ message: 'Valid 12-digit UPI UTR number required.' });
    }

    if (method === 'UPI_QR') {
      try {
        const existingOrders = await listRows(TABLES.orders);
        const dup = existingOrders.find(o => String(o?.utrNumber || '').trim() === cleanUtr);
        if (dup) {
          return res.status(409).json({ message: 'This UPI UTR number has already been used for another order.' });
        }
      } catch {}
    }

    // Always use server timestamp to prevent client spoofing the 2-minute cancel window
    const orderPlacedAt = Date.now();
    const resolvedSellerIds = verifiedSellerIds.size > 0
      ? Array.from(verifiedSellerIds)
      : (Array.isArray(sellerIds) && sellerIds.length
          ? sellerIds.map(id => String(id).trim()).filter(Boolean)
          : parseOrderSellerIds({ sellerId: 'campus_store' }, normalizedItems));

    const orderDoc = {
      customerId: callerId,
      customerName: String(customerName || caller.name || 'Student').trim().slice(0, 150),
      customerPhone: String(customerPhone || caller.phone || '').trim().slice(0, 20),
      college: String(college || caller.college || '').trim().slice(0, 150),
      deliveryAddress: String(deliveryAddress || '').trim().slice(0, 255),
      items: JSON.stringify(normalizedItems),
      sellerId: resolvedSellerIds[0] ? String(resolvedSellerIds[0]).slice(0, 100) : 'campus_store',
      sellerIds: JSON.stringify(resolvedSellerIds),
      totalAmount: computedTotal,
      paymentMethod: method,
      paymentStatus: method === 'UPI_QR' ? 'Verification Pending' : 'COD Pending',
      utrNumber: cleanUtr,
      orderStatus: 'Pending Seller Approval',
      chat: JSON.stringify([]),
      placedAt: orderPlacedAt
    };

    const created = await safeCreateOrderRow(orderDoc);
    const createdId = getDocId(created);
    res.status(201).json({
      ...created,
      _id: createdId,
      items: normalizedItems,
      sellerIds: resolvedSellerIds,
      chat: []
    });
  } catch (err) {
    console.error('Place Order Error:', err.message);
    res.status(500).json({ message: 'Could not place the order. Please try again.' });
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
      const sIds = parseOrderSellerIds(o, items);
      return {
        ...o,
        _id: getDocId(o),
        items,
        sellerIds: sIds,
        chat: Array.isArray(chat) ? chat : []
      };
    });

    const filtered = parsed.filter(o => {
      if (caller.role === 'admin') return true;
      if (caller.role === 'seller') return isOrderForSeller(o, o.sellerIds, caller);
      return String(o.customerId) === callerId;
    }).sort((a, b) => (Number(b.placedAt) || 0) - (Number(a.placedAt) || 0));

    res.json(filtered);
  } catch (err) {
    console.error('Get Orders Error:', err.message);
    res.status(500).json({ message: 'Could not load orders.' });
  }
});

// Get Admin <-> Seller Direct Chat (Saved to users.adminSellerChat in Appwrite when attribute exists)
router.get('/admin-seller-chat/:sellerId', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const sellerId = String(req.params.sellerId || '').trim();
    if (!sellerId) return res.status(400).json({ message: 'Seller ID required.' });

    if (caller.role !== 'admin' && getDocId(caller) !== sellerId) {
      return res.status(403).json({ message: 'Forbidden: cannot access this chat.' });
    }

    let messages = adminSellerChatCache.get(sellerId) || [];
    try {
      const seller = await getRow(TABLES.users, sellerId);
      if (seller?.adminSellerChat) {
        const parsed = typeof seller.adminSellerChat === 'string'
          ? JSON.parse(seller.adminSellerChat)
          : seller.adminSellerChat;
        if (Array.isArray(parsed) && parsed.length >= messages.length) {
          messages = parsed;
          adminSellerChatCache.set(sellerId, messages);
        }
      }
    } catch {
      // Fallback to cache
    }

    return res.json({ sellerId, messages });
  } catch (err) {
    console.error('GET /admin-seller-chat error:', err.message);
    return res.status(500).json({ message: 'Could not load seller chat.' });
  }
});

// Send Admin <-> Seller Direct Chat Message
router.post('/admin-seller-chat/:sellerId', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const sellerId = String(req.params.sellerId || '').trim();
    if (!sellerId) return res.status(400).json({ message: 'Seller ID required.' });

    if (caller.role !== 'admin' && getDocId(caller) !== sellerId) {
      return res.status(403).json({ message: 'Forbidden: cannot send messages in this chat.' });
    }

    const text = String(req.body.text || req.body.message || '').trim().slice(0, 500);
    if (!text) {
      return res.status(400).json({ message: 'Message cannot be empty.' });
    }

    let messages = [];
    try {
      const seller = await getRow(TABLES.users, sellerId);
      if (seller?.adminSellerChat) {
        const parsed = typeof seller.adminSellerChat === 'string'
          ? JSON.parse(seller.adminSellerChat)
          : seller.adminSellerChat;
        if (Array.isArray(parsed)) messages = parsed;
      }
    } catch {}

    if (!messages.length) {
      messages = [...(adminSellerChatCache.get(sellerId) || [])];
    }

    const sender = String(
      req.body.sender ||
      (caller.role === 'admin' ? `${caller.name || 'Admin'} (admin)` : `${caller.shopName || caller.name || 'Seller'} (seller)`)
    ).slice(0, 80);

    messages.push({
      sender,
      role: caller.role === 'admin' ? 'admin' : 'seller',
      text,
      time: Date.now()
    });

    // Keep latest messages compact so JSON fits safely inside Appwrite column size (4000)
    if (messages.length > 100) messages = messages.slice(-100);
    while (messages.length > 1 && JSON.stringify(messages).length > 3850) {
      messages.shift();
    }
    adminSellerChatCache.set(sellerId, messages);

    try {
      await updateRow(TABLES.users, sellerId, {
        adminSellerChat: JSON.stringify(messages)
      });
    } catch (err) {
      console.warn('Could not persist adminSellerChat to Appwrite (ensure users.adminSellerChat string attribute exists):', err.message);
    }

    return res.json({ message: 'Sent', messages });
  } catch (err) {
    console.error('POST /admin-seller-chat error:', err.message);
    return res.status(500).json({ message: 'Could not send message.' });
  }
});

// Update Order Status (Customer 2-min cancel, Seller close/update until end, or Admin)
router.put('/status/:id', authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const order = await getRow(TABLES.orders, req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const callerId = getDocId(caller);
    const orderId = getDocId(order);
    let parsedItems = [];
    try { parsedItems = typeof order.items === 'string' ? JSON.parse(order.items) : (order.items || []); } catch {}
    const orderSellerIds = parseOrderSellerIds(order, parsedItems);

    const isSellerOwner = caller.role === 'seller' && isOrderForSeller(order, orderSellerIds, caller);
    const isCustomerOwner = String(order.customerId) === callerId;

    const nextOrderStatus = req.body.orderStatus ? String(req.body.orderStatus).trim() : order.orderStatus;
    if (!ALLOWED_ORDER_STATUSES.has(nextOrderStatus)) {
      return res.status(400).json({ message: 'Invalid orderStatus value.' });
    }

    const isCustomerCancelling =
      isCustomerOwner &&
      (nextOrderStatus === 'Cancelled by Customer' || nextOrderStatus === 'Cancelled');

    const isSellerClosing =
      (isSellerOwner || caller.role === 'admin') &&
      (nextOrderStatus === 'Closed by Seller' || nextOrderStatus === 'Closed');

    if (isCustomerCancelling) {
      if (TERMINAL_ORDER_STATUSES.has(String(order.orderStatus || ''))) {
        return res.status(400).json({ message: 'This order can no longer be cancelled.' });
      }
      const placedMs = Number(order.placedAt) || Date.parse(order.createdAt || '') || 0;
      if (placedMs && (Date.now() - placedMs) > TWO_MIN_CANCEL_MS) {
        return res.status(400).json({ message: '2-minute cancellation window has expired.' });
      }
    } else if (isSellerClosing) {
      if (TERMINAL_ORDER_STATUSES.has(String(order.orderStatus || ''))) {
        return res.status(400).json({ message: 'Order is already closed or completed.' });
      }
    } else if (caller.role !== 'admin' && !isSellerOwner) {
      return res.status(403).json({ message: 'Forbidden: You cannot update the status of this order.' });
    }

    const updates = { orderStatus: nextOrderStatus };
    if (req.body.paymentStatus) {
      const nextPaymentStatus = String(req.body.paymentStatus).trim();
      if (!ALLOWED_PAYMENT_STATUSES.has(nextPaymentStatus)) {
        return res.status(400).json({ message: 'Invalid paymentStatus value.' });
      }
      updates.paymentStatus = nextPaymentStatus;
    }
    if (req.body.closeReason) {
      updates.closeReason = String(req.body.closeReason).trim().slice(0, 200);
    }
    if (nextOrderStatus === 'Delivered') {
      updates.deliveredAt = new Date().toISOString();
    } else if (nextOrderStatus === 'Closed by Seller' || nextOrderStatus === 'Closed') {
      updates.closedAt = new Date().toISOString();
    }

    await safeUpdateOrderRow(orderId, updates);
    res.json({ message: 'Order status updated!', ...updates });
  } catch (err) {
    console.error('Update Order Status Error:', err.message);
    res.status(500).json({ message: 'Could not update order status.' });
  }
});

// Add Chat Message to Order (Order customer, seller, or admin only)
router.post(['/:id/chat', '/:id/messages'], authenticate, async (req, res) => {
  try {
    const caller = await getCallerUser(req);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const order = await getRow(TABLES.orders, req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const callerId = getDocId(caller);
    const orderId = getDocId(order);
    let parsedItems = [];
    try { parsedItems = typeof order.items === 'string' ? JSON.parse(order.items) : (order.items || []); } catch {}
    const orderSellerIds = parseOrderSellerIds(order, parsedItems);

    const isCustomer = String(order.customerId) === callerId;
    const isSeller = isOrderForSeller(order, orderSellerIds, caller);
    if (caller.role !== 'admin' && !isCustomer && !isSeller) {
      return res.status(403).json({ message: 'Forbidden: You cannot send messages in this order chat.' });
    }

    const messageText = String(req.body.text || req.body.message || '').trim().slice(0, 500);
    if (!messageText) {
      return res.status(400).json({ message: 'Message cannot be empty.' });
    }

    let chat = [];
    try { chat = typeof order.chat === 'string' ? JSON.parse(order.chat) : (order.chat || []); } catch {}
    if (!Array.isArray(chat)) chat = [];

    const senderName = String(req.body.sender || caller.shopName || caller.name || caller.role || 'User').slice(0, 80);
    chat.push({
      sender: senderName,
      text: messageText,
      time: Date.now()
    });

    // Keep chat compact so JSON fits safely inside Appwrite orders.chat column size (1500)
    while (chat.length > 1 && JSON.stringify(chat).length > 1420) {
      chat.shift();
    }

    await safeUpdateOrderRow(orderId, { chat: JSON.stringify(chat) });
    res.json({ message: 'Sent', chat });
  } catch (err) {
    console.error('Order Chat Error:', err.message);
    res.status(500).json({ message: 'Could not send the message.' });
  }
});

module.exports = router;
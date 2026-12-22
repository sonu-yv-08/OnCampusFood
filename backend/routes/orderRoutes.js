const express = require('express');
const jwt = require('jsonwebtoken');
const { TABLES, listRows, getRow, createRow, updateRow } = require('../appwrite');
const { resolveCollegeForUserRecord } = require('../collegeMatcher');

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

function isValidRowId(id) {
  const clean = String(id || '').trim();
  return clean.length > 0 && clean.length <= 64 && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(clean);
}

function authenticate(req, res, next) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Login required.' });
  }
  try {
    req.auth = jwt.verify(header.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
    return next();
  } catch {
    return res.status(401).json({ message: 'Session expired. Please login again.' });
  }
}

function getDocId(doc) {
  return String(doc?._id || doc?.$id || '').trim();
}

const ACTIVE_STATUS_RANK = {
  'Pending Seller Approval': 0,
  'Order Confirmed': 1,
  'Accepted': 1,
  'Preparing': 2,
  'On the Way': 3,
  'Out for Delivery': 3,
  'Delivered': 4
};

const RESTORING_TERMINAL_STATUSES = new Set([
  'Cancelled',
  'Cancelled by Customer',
  'Rejected',
  'Rejected by Seller',
  'Closed',
  'Closed by Seller'
]);

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return '';
}

async function getCallerUser(req) {
  const user = await getRow(TABLES.users, req.auth.id);
  if (!user) return null;
  const email = String(user.email || '').trim().toLowerCase();
  const dbRole = String(user.role || '').trim().toLowerCase() || 'customer';
  const isAdmin = ADMIN_EMAIL_SET.has(email);
  const role = isAdmin ? 'admin' : (dbRole === 'seller' ? 'seller' : 'customer');
  const emailCollege = isAdmin
    ? { college: String(user.college || '').trim(), collegeApproved: true }
    : resolveCollegeForUserRecord(email, user.college, user);
  return {
    ...user,
    role,
    college: emailCollege.college,
    collegeApproved: isAdmin ? true : Boolean(emailCollege.collegeApproved)
  };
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
  if (!callerId) return false;
  const primarySeller = String(order?.sellerId || '').trim().toLowerCase();
  if (primarySeller === callerId) return true;
  if (sellerSellerIds.some(id => String(id).toLowerCase() === callerId)) return true;
  return false;
}

async function adjustFoodStock(items = [], deltaSign = -1) {
  const qtyByFoodId = new Map();
  for (const item of (Array.isArray(items) ? items : [])) {
    const fid = String(item?.foodId || item?._id || '').trim();
    const qty = Number(item?.qty ?? item?.quantity ?? 0);
    if (!fid || !Number.isInteger(qty) || qty <= 0) continue;
    qtyByFoodId.set(fid, (qtyByFoodId.get(fid) || 0) + qty);
  }

  for (const [fid, totalQty] of qtyByFoodId.entries()) {
    try {
      const food = await getRow(TABLES.foodItems, fid);
      if (!food) continue;
      if (food.stockQuantity === undefined || food.stockQuantity === null || food.stockQuantity === '') continue;
      const currentQty = Number(food.stockQuantity);
      if (!Number.isFinite(currentQty)) continue;
      const nextQty = Math.max(0, Math.floor(currentQty) + deltaSign * totalQty);
      const nextInStock = deltaSign < 0
        ? (food.inStock !== false && nextQty > 0)
        : (nextQty > 0 ? true : Boolean(food.inStock));
      await updateRow(TABLES.foodItems, fid, { stockQuantity: nextQty, inStock: nextInStock });
    } catch (stockErr) {
      console.warn(`Stock adjust skipped for food ${fid}:`, stockErr?.message || stockErr);
    }
  }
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

    if (caller.role !== 'admin') {
      if (!caller.college || !caller.collegeApproved) {
        return res.status(403).json({
          message: 'Wait for admin confirmation of your college proof, or mail admin to get approval for shopping and selling products here.'
        });
      }
      const callerCol = String(caller.college).trim().toLowerCase();
      const orderCol = String(college || '').trim().toLowerCase();
      if (orderCol && orderCol !== callerCol) {
        return res.status(403).json({
          message: `You can browse other campuses, but you can only order from your own registered college (${caller.college}).`
        });
      }
    }

    let dbFoodRows = [];
    try {
      dbFoodRows = await listRows(TABLES.foodItems);
    } catch (dbErr) {
      console.error('Place Order food lookup failed:', dbErr.message);
      return res.status(503).json({ message: 'Could not verify menu prices right now. Please try again.' });
    }
    const cleanCustomerPhone = normalizePhone(customerPhone || caller.phone);
    if (!cleanCustomerPhone) {
      return res.status(400).json({ message: 'Please provide a valid 10-digit Indian mobile number for delivery.' });
    }

    const foodById = new Map();
    const foodsByName = new Map();
    for (const f of dbFoodRows) {
      const fid = getDocId(f);
      if (fid) foodById.set(fid, f);
      const fname = String(f?.name || '').trim().toLowerCase();
      if (fname) {
        if (!foodsByName.has(fname)) foodsByName.set(fname, []);
        foodsByName.get(fname).push(f);
      }
    }

    let computedTotal = 0;
    const normalizedItems = [];
    const verifiedSellerIds = new Set();
    const requestedQtyByFoodId = new Map();
    const sellerLookupCache = new Map();

    for (const rawItem of items) {
      const qty = Number(rawItem?.qty ?? rawItem?.quantity ?? 1);
      if (!Number.isInteger(qty) || qty <= 0 || qty > 50) {
        return res.status(400).json({ message: 'Invalid item quantity in the cart.' });
      }

      const rawId = String(rawItem?.foodId || rawItem?._id || '').trim();
      const rawName = String(rawItem?.name || '').trim();
      let matchedFood = rawId ? (foodById.get(rawId) || null) : null;
      if (!matchedFood && !rawId && rawName) {
        const candidates = foodsByName.get(rawName.toLowerCase()) || [];
        const collegeScoped = caller.college
          ? candidates.filter(c => String(c?.college || '').trim().toLowerCase() === String(caller.college).trim().toLowerCase())
          : candidates;
        if (collegeScoped.length === 1) {
          matchedFood = collegeScoped[0];
        } else if (collegeScoped.length > 1) {
          return res.status(400).json({ message: `Multiple sellers list "${rawName.slice(0, 80)}". Please re-add it from the menu.` });
        }
      }

      if (!matchedFood) {
        const missingName = String(rawName || rawId || 'Item').slice(0, 80);
        return res.status(400).json({ message: `"${missingName}" is no longer available on the menu.` });
      }

      if (matchedFood.inStock === false) {
        return res.status(400).json({ message: `"${matchedFood.name}" is currently out of stock.` });
      }

      const matchedFoodId = getDocId(matchedFood);
      const nextRequestedQty = (requestedQtyByFoodId.get(matchedFoodId) || 0) + qty;
      if (matchedFood.stockQuantity !== undefined && matchedFood.stockQuantity !== null && matchedFood.stockQuantity !== '') {
        const availQty = Number(matchedFood.stockQuantity);
        if (Number.isFinite(availQty) && nextRequestedQty > availQty) {
          return res.status(400).json({
            message: availQty <= 0
              ? `"${matchedFood.name}" is currently out of stock.`
              : `Only ${availQty} left in stock for "${matchedFood.name}".`
          });
        }
      }
      requestedQtyByFoodId.set(matchedFoodId, nextRequestedQty);

      if (caller.role !== 'admin' && caller.college && matchedFood?.college) {
        if (String(matchedFood.college).trim().toLowerCase() !== String(caller.college).trim().toLowerCase()) {
          return res.status(403).json({
            message: `"${matchedFood.name}" belongs to ${matchedFood.college}. You can only order from ${caller.college}.`
          });
        }
      }

      const itemSellerId = String(matchedFood?.sellerId || '').trim();
      if (caller.role !== 'admin' && itemSellerId && itemSellerId === callerId) {
        return res.status(403).json({ message: 'You cannot order items from your own shop.' });
      }

      if (itemSellerId && itemSellerId !== 'campus_store') {
        let sellerUser = sellerLookupCache.get(itemSellerId);
        if (sellerUser === undefined) {
          sellerUser = await getRow(TABLES.users, itemSellerId).catch(() => null);
          sellerLookupCache.set(itemSellerId, sellerUser || null);
        }
        if (
          sellerUser &&
          String(sellerUser.role || '').trim().toLowerCase() === 'seller' &&
          !(sellerUser.shopOpen === true || String(sellerUser.shopOpen).toLowerCase() === 'true')
        ) {
          return res.status(400).json({ message: 'This shop is currently closed and not accepting orders.' });
        }
      }

      const verifiedPrice = Number(matchedFood.price);

      if (!Number.isFinite(verifiedPrice) || verifiedPrice <= 0 || verifiedPrice > 100000) {
        return res.status(400).json({ message: 'Invalid item price in the cart.' });
      }

      if (itemSellerId) verifiedSellerIds.add(itemSellerId);
      if (verifiedSellerIds.size > 1) {
        return res.status(400).json({ message: 'Please order items from one shop at a time.' });
      }

      computedTotal += verifiedPrice * qty;
      normalizedItems.push({
        foodId: matchedFoodId,
        name: String(matchedFood.name || 'Item').slice(0, 150),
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
      } catch (utrErr) {
        console.error('Duplicate UTR check failed:', utrErr.message);
        return res.status(503).json({ message: 'Could not verify UPI UTR uniqueness right now. Please try again.' });
      }
    }

    // Always use server timestamp to prevent client spoofing the 2-minute cancel window
    const orderPlacedAt = Date.now();
    const resolvedSellerIds = verifiedSellerIds.size > 0
      ? Array.from(verifiedSellerIds)
      : parseOrderSellerIds({ sellerId: 'campus_store' }, normalizedItems);

    const serializedItems = JSON.stringify(normalizedItems);
    if (serializedItems.length > 3950) {
      return res.status(400).json({ message: 'Too many items in one order. Please split into two orders.' });
    }

    const orderDoc = {
      customerId: callerId,
      customerName: String(customerName || caller.name || 'Student').trim().slice(0, 150),
      customerPhone: cleanCustomerPhone,
      college: String(caller.role !== 'admin' && caller.college ? caller.college : (college || caller.college || '')).trim().slice(0, 150),
      deliveryAddress: String(deliveryAddress || '').trim().slice(0, 255),
      items: serializedItems,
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
    await adjustFoodStock(normalizedItems, -1);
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

    // Attach live seller/customer WhatsApp contact numbers so each side redirects to the OTHER party
    let usersById = new Map();
    try {
      const allUsers = await listRows(TABLES.users);
      usersById = new Map(allUsers.map(u => [String(getDocId(u)), u]));
    } catch {}

    const enriched = filtered.map(o => {
      const primarySellerId = String(o.sellerId || o.sellerIds?.[0] || '').trim();
      const sellerUser = usersById.get(primarySellerId) ||
        (Array.isArray(o.sellerIds) ? o.sellerIds.map(id => usersById.get(String(id))).find(Boolean) : null);
      const itemSellerPhone = Array.isArray(o.items)
        ? (o.items.find(i => i?.sellerWhatsapp || i?.sellerPhone)?.sellerWhatsapp ||
           o.items.find(i => i?.sellerPhone)?.sellerPhone || '')
        : '';
      const sellerPhone = String(
        sellerUser?.whatsappNumber ||
        sellerUser?.phone ||
        o.sellerWhatsapp ||
        o.sellerPhone ||
        itemSellerPhone ||
        ''
      ).trim();

      const customerUser = usersById.get(String(o.customerId || '').trim());
      const customerPhone = String(
        o.customerPhone ||
        customerUser?.whatsappNumber ||
        customerUser?.phone ||
        ''
      ).trim();

      return {
        ...o,
        sellerPhone,
        sellerWhatsapp: sellerPhone,
        customerPhone
      };
    });

    res.json(enriched);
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
    if (!isValidRowId(sellerId)) return res.status(400).json({ message: 'Valid Seller ID required.' });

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
    if (!isValidRowId(sellerId)) return res.status(400).json({ message: 'Valid Seller ID required.' });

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

    const isAdminSender = caller.role === 'admin';
    const baseSenderName = isAdminSender
      ? String(caller.name || 'Admin').trim().split(/\s+/)[0]
      : String(caller.shopName || caller.name || 'Seller').trim();
    const senderRole = isAdminSender ? 'admin' : 'seller';
    const sender = `${baseSenderName} (${senderRole})`.slice(0, 80);

    messages.push({
      sender,
      role: senderRole,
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
    if (!isValidRowId(req.params.id)) return res.status(400).json({ message: 'Invalid order ID.' });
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

    const currentStatus = String(order.orderStatus || '').trim();
    const wasTerminal = TERMINAL_ORDER_STATUSES.has(currentStatus);

    if (isCustomerCancelling) {
      if (wasTerminal) {
        return res.status(400).json({ message: 'This order can no longer be cancelled.' });
      }
      const placedMs = Number(order.placedAt) || Date.parse(order.createdAt || '') || 0;
      if (placedMs && (Date.now() - placedMs) > TWO_MIN_CANCEL_MS) {
        return res.status(400).json({ message: '2-minute cancellation window has expired.' });
      }
    } else if (isSellerClosing) {
      if (wasTerminal) {
        return res.status(400).json({ message: 'Order is already closed or completed.' });
      }
    } else if (caller.role !== 'admin' && !isSellerOwner) {
      return res.status(403).json({ message: 'Forbidden: You cannot update the status of this order.' });
    } else if (caller.role !== 'admin' && isSellerOwner) {
      if (wasTerminal) {
        return res.status(400).json({ message: 'Completed or closed orders cannot be modified.' });
      }
      const currentRank = ACTIVE_STATUS_RANK[currentStatus];
      const nextRank = ACTIVE_STATUS_RANK[nextOrderStatus];
      if (currentRank !== undefined && nextRank !== undefined && nextRank < currentRank) {
        return res.status(400).json({ message: `Cannot move order backward from "${currentStatus}" to "${nextOrderStatus}".` });
      }
    }

    const updates = { orderStatus: nextOrderStatus };
    if (req.body.paymentStatus && (caller.role === 'admin' || isSellerOwner)) {
      const nextPaymentStatus = String(req.body.paymentStatus).trim();
      if (!ALLOWED_PAYMENT_STATUSES.has(nextPaymentStatus)) {
        return res.status(400).json({ message: 'Invalid paymentStatus value.' });
      }
      updates.paymentStatus = nextPaymentStatus;
    }
    if (req.body.closeReason && (caller.role === 'admin' || isSellerOwner)) {
      updates.closeReason = String(req.body.closeReason).trim().slice(0, 200);
    }
    if (nextOrderStatus === 'Delivered') {
      updates.deliveredAt = new Date().toISOString();
    } else if (nextOrderStatus === 'Closed by Seller' || nextOrderStatus === 'Closed') {
      updates.closedAt = new Date().toISOString();
    }

    await safeUpdateOrderRow(orderId, updates);
    if (!wasTerminal && RESTORING_TERMINAL_STATUSES.has(nextOrderStatus)) {
      await adjustFoodStock(parsedItems, +1);
    }
    res.json({ message: 'Order status updated!', ...updates });
  } catch (err) {
    console.error('Update Order Status Error:', err.message);
    res.status(500).json({ message: 'Could not update order status.' });
  }
});

// Add Chat Message to Order (Order customer, seller, or admin only)
router.post(['/:id/chat', '/:id/messages'], authenticate, async (req, res) => {
  try {
    if (!isValidRowId(req.params.id)) return res.status(400).json({ message: 'Invalid order ID.' });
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

    const chatRole = caller.role === 'admin'
      ? 'admin'
      : (isCustomer && !isSeller ? 'customer' : (isSeller ? 'seller' : 'customer'));
    const baseChatName = chatRole === 'seller'
      ? String(caller.shopName || caller.name || 'Seller').trim()
      : String(caller.name || (chatRole === 'admin' ? 'Admin' : 'Customer')).trim().split(/\s+/)[0];
    const senderName = `${baseChatName} (${chatRole})`.slice(0, 80);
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
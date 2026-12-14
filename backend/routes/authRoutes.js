const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Client, Account } = require('node-appwrite');
const {
  TABLES,
  listRows,
  getRow,
  createRow,
  updateRow
} = require('../appwrite');

const router = express.Router();
const JWT_SIGNING_SECRET = process.env.JWT_SECRET || 'oncampusfood_dev_secret_change_in_prod';

const USERS_CACHE_TTL_MS = 20000;
let usersCache = {
  list: null,
  expiresAt: 0
};

function invalidateUsersCache() {
  usersCache = { list: null, expiresAt: 0 };
}

function isQuotaError(err) {
  const code = String(err?.code ?? '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '8' ||
    code === '429' ||
    code === 'resource-exhausted' ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('rate limit')
  );
}

function sendRouteError(res, err, fallbackMessage = 'Request failed.') {
  if (isQuotaError(err)) {
    return res.status(503).json({
      message: '8 RESOURCE_EXHAUSTED: Database quota exceeded. Please try again shortly.'
    });
  }
  return res.status(500).json({ message: err?.message || fallbackMessage });
}

function normalizeIndianPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return { cleanPhone: digits, valid: true };
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return { cleanPhone: digits.slice(2), valid: true };
  }
  return { valid: false };
}

function validateEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(cleanEmail) ? cleanEmail : null;
}

function sanitizeCollege(college) {
  const clean = String(college || '').trim();
  return clean || '';
}

function sanitizePhotoUrl(val = '') {
  const clean = String(val || '').trim();
  if (!clean) return '';
  if (clean.startsWith('data:image/') && clean.length > 480) return '';
  return clean.slice(0, 500);
}

async function findUsersByField(field, value) {
  const target = String(value ?? '').trim();
  const isEmailField = field === 'email';
  const normalizedTarget = isEmailField ? target.toLowerCase() : target;
  const rows = await listRows(TABLES.users);
  return rows.filter((u) => {
    const rawVal = String(u?.[field] ?? '').trim();
    return (isEmailField ? rawVal.toLowerCase() : rawVal) === normalizedTarget;
  });
}

async function setSellerMenuStock(sellerId, inStock) {
  if (!sellerId) return;
  try {
    const cleanId = String(sellerId).trim();
    const foods = await listRows(TABLES.foodItems);
    const matching = foods.filter((f) => String(f?.sellerId || '').trim() === cleanId);
    if (!matching.length) return;
    await Promise.all(
      matching.map((item) => updateRow(TABLES.foodItems, item._id || item.id, { inStock: Boolean(inStock) }))
    );
  } catch (err) {
    console.error('Seller menu stock sync:', err.message);
  }
}

function authenticate(req, res, next) {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authentication required.' });
  }

  try {
    const token = authHeader.slice(7).trim();
    req.auth = jwt.verify(token, JWT_SIGNING_SECRET);
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired session. Please login again.' });
  }
}

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

function canManageUser(req, res, userId) {
  return req.auth?.role === 'admin' || req.auth?.id === userId;
}

// Verify Appwrite user session via Appwrite JWT
async function verifyAppwriteAccount(appwriteJwt) {
  const endpoint = String(process.env.APPWRITE_ENDPOINT || '').trim();
  const projectId = String(process.env.APPWRITE_PROJECT_ID || '').trim();
  if (!endpoint || !projectId || !appwriteJwt) return null;

  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setJWT(String(appwriteJwt).trim());

  const account = new Account(client);
  return account.get();
}

// Serve public Appwrite Web Config from environment variables
router.get('/appwrite-config', (req, res) => {
  const endpoint = String(process.env.APPWRITE_ENDPOINT || '').trim();
  const projectId = String(process.env.APPWRITE_PROJECT_ID || '').trim();

  if (!endpoint || !projectId) {
    return res.status(500).json({
      message: 'Appwrite configuration is missing on server (APPWRITE_ENDPOINT / APPWRITE_PROJECT_ID).'
    });
  }

  res.json({ endpoint, projectId });
});

async function upsertOAuthOrAppwriteUser(req, res, defaultProvider = 'google') {
  const {
    appwriteJwt,
    name,
    email,
    appwriteUserId,
    role,
    college,
    phone,
    hostelTower,
    roomNumber,
    shopName,
    authProvider
  } = req.body;

  let verifiedUser = null;
  if (appwriteJwt) {
    try {
      verifiedUser = await verifyAppwriteAccount(appwriteJwt);
    } catch {
      verifiedUser = null;
    }
  }

  const rawEmail = verifiedUser?.email || email;
  const cleanEmail = validateEmail(rawEmail);
  if (!cleanEmail) {
    return res.status(400).json({ message: 'Valid email is required!' });
  }

  const resolvedAppwriteId = String(verifiedUser?.$id || appwriteUserId || '').trim();
  const resolvedName = String(verifiedUser?.name || name || cleanEmail.split('@')[0]).trim();
  const resolvedVerified = verifiedUser ? Boolean(verifiedUser.emailVerification) : true;
  const providerLabel = String(authProvider || defaultProvider).trim().slice(0, 50);

  const matches = await findUsersByField('email', cleanEmail);
  let docId = '';
  let userData = null;

  if (matches.length > 0) {
    const existing = matches[0];
    docId = existing._id || existing.id;

    const updates = {
      isEmailVerified: Boolean(existing.isEmailVerified || resolvedVerified)
    };
    if (resolvedAppwriteId && !existing.appwriteUserId) {
      updates.appwriteUserId = resolvedAppwriteId.slice(0, 150);
    }
    if (resolvedName && !existing.name) {
      updates.name = resolvedName.slice(0, 150);
    }
    if (!existing.authProvider) {
      updates.authProvider = providerLabel;
    }
    if (!existing.college && college) {
      updates.college = sanitizeCollege(college).slice(0, 150);
    }
    if (!existing.whatsappNumber && existing.phone) {
      updates.whatsappNumber = String(existing.phone).slice(0, 30);
    }

    await updateRow(TABLES.users, docId, updates);
    invalidateUsersCache();
    userData = { ...existing, ...updates };
  } else {
    const userRole = role === 'seller' ? 'seller' : 'customer';
    const phoneInfo = normalizeIndianPhone(phone);
    const cleanPhone = (phoneInfo.valid && !/^(\d)\1{9}$/.test(phoneInfo.cleanPhone))
      ? phoneInfo.cleanPhone
      : '';

    const randomSecret = crypto.randomBytes(24).toString('hex');
    const hashedPassword = await bcrypt.hash(randomSecret, 10);

    const newUser = {
      name: resolvedName.slice(0, 150),
      email: cleanEmail.slice(0, 180),
      password: hashedPassword.slice(0, 255),
      phone: cleanPhone.slice(0, 30),
      whatsappNumber: cleanPhone.slice(0, 30),
      appwriteUserId: resolvedAppwriteId.slice(0, 150),
      authProvider: providerLabel,
      isEmailVerified: resolvedVerified,
      role: userRole,
      college: sanitizeCollege(college).slice(0, 150),
      hostelTower: String(hostelTower || '').trim().slice(0, 100),
      roomNumber: String(roomNumber || '').trim().slice(0, 50),
      shopName: (userRole === 'seller' ? String(shopName || '').trim() : '').slice(0, 150),
      profilePhoto: '',
      verificationPhoto: '',
      hasHumanFace: false,
      isApproved: userRole === 'seller' ? false : true,
      sellerRequestPending: userRole === 'seller' ? true : false,
      createdAt: Math.floor(Date.now())
    };

    const created = await createRow(TABLES.users, newUser);
    invalidateUsersCache();
    docId = created._id || created.id;
    userData = newUser;
  }

  if (userData.role === 'seller' && !userData.isApproved) {
    return res.status(403).json({
      message: 'Account linked! Your Seller account is waiting for Admin approval.'
    });
  }

  const token = jwt.sign({ id: docId, role: userData.role }, JWT_SIGNING_SECRET, { expiresIn: '7d' });
  return res.json({
    token,
    user: {
      id: docId,
      name: userData.name,
      email: userData.email,
      phone: userData.phone || '',
      whatsappNumber: userData.whatsappNumber || userData.phone || '',
      isEmailVerified: Boolean(userData.isEmailVerified),
      role: userData.role,
      college: sanitizeCollege(userData.college),
      hostelTower: userData.hostelTower || '',
      roomNumber: userData.roomNumber || '',
      shopName: userData.shopName || '',
      profilePhoto: userData.profilePhoto || ''
    }
  });
}

// Sign in / Link with Google account
router.post('/google', async (req, res) => {
  try {
    return await upsertOAuthOrAppwriteUser(req, res, 'google');
  } catch (err) {
    console.error('❌ Google Auth Error:', err.message);
    return sendRouteError(res, err, 'Google sign-in failed!');
  }
});

// Exchange/link an authenticated Appwrite account into app JWT & DB row
router.post('/appwrite-session', async (req, res) => {
  try {
    return await upsertOAuthOrAppwriteUser(req, res, 'appwrite');
  } catch (err) {
    console.error('❌ Appwrite Session Error:', err.message);
    return sendRouteError(res, err, 'Session verification failed!');
  }
});

// Register user (creates user row in DB; email verification is completed via Appwrite verification link)
router.post('/register', async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      phone,
      appwriteUserId,
      role,
      college,
      hostelTower,
      roomNumber,
      shopName,
      adminKey
    } = req.body;

    const cleanEmail = validateEmail(email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter a valid Email Address!' });
    }

    if (!String(name || '').trim()) {
      return res.status(400).json({ message: 'Please enter your Full Name!' });
    }

    const phoneInfo = normalizeIndianPhone(phone);
    if (!phoneInfo.valid || /^(\d)\1{9}$/.test(phoneInfo.cleanPhone)) {
      return res.status(400).json({
        message: 'Enter a valid 10-digit Indian mobile number (starting with 6-9)!'
      });
    }

    if (!password || String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters!' });
    }

    const existingEmail = await findUsersByField('email', cleanEmail);
    if (existingEmail.length > 0) {
      return res.status(400).json({ message: 'This Email is already registered!' });
    }

    const existingPhone = await findUsersByField('phone', phoneInfo.cleanPhone);
    if (existingPhone.length > 0) {
      return res.status(400).json({ message: 'This Mobile Number is already registered with another account!' });
    }

    const requestedRole = String(role || 'customer').trim().toLowerCase();
    const userRole = ['customer', 'seller'].includes(requestedRole)
      ? requestedRole
      : 'customer';
    if (requestedRole === 'admin') {
      if (!process.env.ADMIN_MASTER_KEY || adminKey !== process.env.ADMIN_MASTER_KEY) {
        return res.status(403).json({ message: 'Unauthorized! You cannot create an Admin account.' });
      }
    }
    if (requestedRole === 'admin' && adminKey === process.env.ADMIN_MASTER_KEY) {
      const existingAdmin = await findUsersByField('role', 'admin');
      if (existingAdmin.length > 0) {
        return res.status(403).json({ message: 'An Admin account already exists.' });
      }
    }
    const finalRole = requestedRole === 'admin' && adminKey === process.env.ADMIN_MASTER_KEY
      ? 'admin'
      : userRole;
    if (requestedRole === 'admin' && finalRole !== 'admin') {
      return res.status(403).json({ message: 'Unauthorized! You cannot create an Admin account.' });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);

    const newUser = {
      name: String(name || '').trim().slice(0, 150),
      email: cleanEmail.slice(0, 180),
      password: hashedPassword.slice(0, 255),
      phone: phoneInfo.cleanPhone.slice(0, 30),
      whatsappNumber: phoneInfo.cleanPhone.slice(0, 30),
      appwriteUserId: String(appwriteUserId || '').slice(0, 150),
      authProvider: 'email',
      isEmailVerified: false,
      role: finalRole,
      college: sanitizeCollege(college).slice(0, 150),
      hostelTower: String(hostelTower || '').trim().slice(0, 100),
      roomNumber: String(roomNumber || '').trim().slice(0, 50),
      shopName: (userRole === 'seller' ? String(shopName || '').trim() : '').slice(0, 150),
      profilePhoto: '',
      verificationPhoto: '',
      hasHumanFace: false,
      isApproved: finalRole === 'seller' ? false : true,
      sellerRequestPending: finalRole === 'seller' ? true : false,
      createdAt: Math.floor(Date.now())
    };

    await createRow(TABLES.users, newUser);
    invalidateUsersCache();

    res.status(201).json({
      message: finalRole === 'seller'
        ? 'Registered! Check your email to verify, and ask Admin to approve your shop before login.'
        : 'Registered! Verification link sent to your email.'
    });
  } catch (err) {
    console.error('❌ Register Error:', err.message);
    return sendRouteError(res, err, 'Registration failed!');
  }
});

// Update editable user profile details (Customer / Seller / Admin)
router.put('/profile/:id', authenticate, async (req, res) => {
  try {
    if (!canManageUser(req, res, req.params.id)) {
      return res.status(403).json({ message: 'You can only update your own profile.' });
    }

    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'User not found!' });
    }

    const updates = {};

    if (typeof req.body.name === 'string' && req.body.name.trim()) {
      updates.name = req.body.name.trim().slice(0, 150);
    }

    if (typeof req.body.phone === 'string') {
      const trimmedPhone = req.body.phone.trim();
      if (trimmedPhone) {
        const phoneInfo = normalizeIndianPhone(trimmedPhone);
        if (!phoneInfo.valid || /^(\d)\1{9}$/.test(phoneInfo.cleanPhone)) {
          return res.status(400).json({ message: 'Enter a valid 10-digit Indian mobile number!' });
        }
        if (phoneInfo.cleanPhone !== (existing.phone || existing.whatsappNumber || '')) {
          const phoneMatches = await findUsersByField('phone', phoneInfo.cleanPhone);
          const takenByOther = phoneMatches.some((u) => (u._id || u.id) !== req.params.id);
          if (takenByOther) {
            return res.status(400).json({ message: 'This mobile number is already used by another account.' });
          }
        }
        updates.phone = phoneInfo.cleanPhone.slice(0, 30);
        updates.whatsappNumber = phoneInfo.cleanPhone.slice(0, 30);
      } else {
        updates.phone = '';
        updates.whatsappNumber = '';
      }
    }

    if (typeof req.body.college === 'string') {
      updates.college = sanitizeCollege(req.body.college).slice(0, 150);
    }

    if (typeof req.body.hostelTower === 'string') {
      updates.hostelTower = req.body.hostelTower.trim().slice(0, 100);
    }

    if (typeof req.body.roomNumber === 'string') {
      updates.roomNumber = req.body.roomNumber.trim().slice(0, 50);
    }

    if (typeof req.body.shopName === 'string') {
      updates.shopName = req.body.shopName.trim().slice(0, 150);
    }

    if (typeof req.body.profilePhoto === 'string') {
      updates.profilePhoto = sanitizePhotoUrl(req.body.profilePhoto);
    }

    if (typeof req.body.hasHumanFace === 'boolean') {
      updates.hasHumanFace = req.body.hasHumanFace;
    }

    const docId = existing._id || existing.id;
    await updateRow(TABLES.users, docId, updates);
    invalidateUsersCache();

    const merged = { ...existing, ...updates };
    delete merged.password;

    res.json({
      message: 'Profile updated successfully!',
      user: {
        id: docId,
        name: merged.name,
        email: merged.email,
        phone: merged.phone || '',
        whatsappNumber: merged.whatsappNumber || merged.phone || '',
        isEmailVerified: Boolean(merged.isEmailVerified),
        role: merged.role || 'customer',
        college: sanitizeCollege(merged.college),
        hostelTower: merged.hostelTower || '',
        roomNumber: merged.roomNumber || '',
        shopName: merged.shopName || '',
        profilePhoto: merged.profilePhoto || '',
        hasHumanFace: Boolean(merged.hasHumanFace)
      }
    });
  } catch (err) {
    return sendRouteError(res, err, 'Could not update profile.');
  }
});

// Customer requests Seller upgrade (sets role=seller, isApproved=false for Admin approval)
router.post('/request-seller/:id', authenticate, async (req, res) => {
  try {
    if (!canManageUser(req, res, req.params.id)) {
      return res.status(403).json({ message: 'You can only submit a seller request for your own account.' });
    }

    const user = await getRow(TABLES.users, req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found!' });
    }

    const shopName = String(req.body.shopName || '').trim();
    if (!shopName) {
      return res.status(400).json({ message: 'Please enter your Canteen / Shop Name!' });
    }

    const rawPhone = req.body.phone || user.phone || '';
    const phoneInfo = normalizeIndianPhone(rawPhone);
    if (!phoneInfo.valid || /^(\d)\1{9}$/.test(phoneInfo.cleanPhone)) {
      return res.status(400).json({ message: 'Please enter a valid 10-digit mobile number!' });
    }

    const updatePayload = {
      role: 'seller',
      shopName: shopName.slice(0, 150),
      phone: phoneInfo.cleanPhone.slice(0, 30),
      whatsappNumber: phoneInfo.cleanPhone.slice(0, 30),
      isApproved: false,
      sellerRequestPending: true
    };
    if (typeof req.body.college === 'string') {
      updatePayload.college = sanitizeCollege(req.body.college).slice(0, 150);
    }
    if (typeof req.body.verificationPhoto === 'string') {
      updatePayload.verificationPhoto = sanitizePhotoUrl(req.body.verificationPhoto);
    }

    await updateRow(TABLES.users, user._id || user.id, updatePayload);
    invalidateUsersCache();

    res.json({
      message: 'Seller request submitted! Once Admin approves your shop, login again to open Seller Dashboard.'
    });
  } catch (err) {
    return sendRouteError(res, err, 'Could not submit seller request.');
  }
});

// Sync email verification status after Appwrite updateVerification succeeds
router.post('/sync-email-verified', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Valid email is required!' });
    }

    const matches = await findUsersByField('email', cleanEmail);
    if (matches.length === 0) {
      return res.status(404).json({ message: 'User not found!' });
    }

    const targetUser = matches[0];
    const targetId = targetUser._id || targetUser.id;
    await updateRow(TABLES.users, targetId, { isEmailVerified: true });
    invalidateUsersCache();

    res.json({ message: 'Email verification status updated!', isEmailVerified: true });
  } catch (err) {
    return sendRouteError(res, err);
  }
});

async function handlePasswordResetSync(req, res) {
  try {
    const cleanEmail = validateEmail(req.body.email);
    const newPassword = String(req.body.newPassword || '');

    if (!cleanEmail || newPassword.length < 6) {
      return res.status(400).json({ message: 'Valid email and password (min 6 chars) required!' });
    }

    const matches = await findUsersByField('email', cleanEmail);
    if (matches.length === 0) {
      return res.status(404).json({ message: 'User not found!' });
    }

    const targetUser = matches[0];
    const targetId = targetUser._id || targetUser.id;
    const updatedHash = await bcrypt.hash(newPassword, 10);

    await updateRow(TABLES.users, targetId, {
      password: updatedHash.slice(0, 255),
      isEmailVerified: true
    });
    invalidateUsersCache();

    return res.json({ message: 'Password updated and synced successfully!' });
  } catch (err) {
    return sendRouteError(res, err);
  }
}

// Sync password hash after Appwrite updateRecovery succeeds
router.post('/sync-password-reset', handlePasswordResetSync);

// Direct password reset endpoint for recovery flows
router.post('/reset-password', handlePasswordResetSync);

// Login
router.post('/login', async (req, res) => {
  try {
    const { email, password, appwritePasswordVerified } = req.body;
    const cleanEmail = validateEmail(email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter a valid Email Address!' });
    }
    if (!password) {
      return res.status(400).json({ message: 'Password is required.' });
    }

    const matches = await findUsersByField('email', cleanEmail);
    if (matches.length === 0) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    const user = matches[0];
    const docId = user._id || user.id;

    let isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch && appwritePasswordVerified && String(password || '').length >= 6) {
      const updatedHash = await bcrypt.hash(String(password), 10);
      await updateRow(TABLES.users, docId, {
        password: updatedHash.slice(0, 255),
        isEmailVerified: true
      });
      invalidateUsersCache();
      isMatch = true;
    }

    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    if (user.role === 'seller' && !user.isApproved) {
      return res.status(403).json({ message: 'Your Seller account is waiting for Admin approval.' });
    }

    const token = jwt.sign({ id: docId, role: user.role }, JWT_SIGNING_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        id: docId,
        name: user.name,
        email: user.email,
        phone: user.phone,
        whatsappNumber: user.whatsappNumber || user.phone || '',
        isEmailVerified: Boolean(user.isEmailVerified),
        role: user.role,
        college: sanitizeCollege(user.college),
        hostelTower: user.hostelTower,
        roomNumber: user.roomNumber,
        shopName: user.shopName,
        profilePhoto: user.profilePhoto || '',
        hasHumanFace: Boolean(user.hasHumanFace)
      }
    });
  } catch (err) {
    return sendRouteError(res, err);
  }
});

// Admin: Get all users (cached for 20s to avoid repeated full-table reads)
router.get('/users', authenticate, authorizeRoles('admin'), async (req, res) => {
  try {
    const now = Date.now();
    if (Array.isArray(usersCache.list) && now < usersCache.expiresAt) {
      return res.json(usersCache.list);
    }

    const rows = await listRows(TABLES.users);
    const users = rows
      .map((row) => {
        const d = { ...row };
        delete d.password;
        const id = d._id || d.id;
        return { _id: id, college: sanitizeCollege(d.college), ...d };
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    usersCache = {
      list: users,
      expiresAt: now + USERS_CACHE_TTL_MS
    };
    res.json(users);
  } catch (err) {
    if (isQuotaError(err) && Array.isArray(usersCache.list)) {
      return res.json(usersCache.list);
    }
    return sendRouteError(res, err);
  }
});

// Admin: Accept or Suspend Seller (or explicit isApproved boolean)
router.put('/approve-seller/:id', authenticate, authorizeRoles('admin'), async (req, res) => {
  try {
    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found' });

    const docId = existing._id || existing.id;
    const nextStatus = typeof req.body?.isApproved === 'boolean'
      ? req.body.isApproved
      : !existing.isApproved;

    await updateRow(TABLES.users, docId, {
      role: 'seller',
      isApproved: nextStatus,
      sellerRequestPending: false
    });
    invalidateUsersCache();

    if (!nextStatus) {
      await setSellerMenuStock(docId, false);
    }

    res.json({
      message: nextStatus ? 'Seller accepted and active!' : 'Seller suspended; menu items marked unavailable.',
      isApproved: nextStatus
    });
  } catch (err) {
    return sendRouteError(res, err);
  }
});

// Admin: Promote Customer to Seller OR Reject / Remove Seller back to Customer
router.put('/set-role/:id', authenticate, authorizeRoles('admin'), async (req, res) => {
  try {
    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found' });

    if (existing.role === 'admin') {
      return res.status(403).json({ message: 'Cannot change Admin role.' });
    }

    const docId = existing._id || existing.id;
    const targetRole = req.body.role === 'seller' ? 'seller' : 'customer';

    if (targetRole === 'seller') {
      const shopName = String(req.body.shopName || existing.shopName || `${existing.name}'s Kitchen`).trim().slice(0, 150);
      await updateRow(TABLES.users, docId, {
        role: 'seller',
        shopName,
        isApproved: true,
        sellerRequestPending: false
      });
      invalidateUsersCache();
      return res.json({ message: 'User promoted to approved Seller!', role: 'seller', isApproved: true });
    }

    await updateRow(TABLES.users, docId, {
      role: 'customer',
      isApproved: true,
      sellerRequestPending: false
    });
    invalidateUsersCache();
    await setSellerMenuStock(docId, false);

    res.json({
      message: req.body.reason === 'rejected'
        ? 'Seller request rejected; user remains an active Student (Customer).'
        : 'Seller role removed; user converted back to Student (Customer).',
      role: 'customer'
    });
  } catch (err) {
    return sendRouteError(res, err);
  }
});

module.exports = router;
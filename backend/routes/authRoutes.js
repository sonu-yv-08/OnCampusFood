const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('../firebase');

const router = express.Router();
const usersCol = db.collection('users');
const foodCol = db.collection('food_items');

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
    code === 'resource-exhausted' ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota exceeded')
  );
}

function sendRouteError(res, err, fallbackMessage = 'Request failed.') {
  if (isQuotaError(err)) {
    return res.status(503).json({
      message: '8 RESOURCE_EXHAUSTED: Firestore quota exceeded. Please try again shortly.'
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

async function setSellerMenuStock(sellerId, inStock) {
  if (!sellerId) return;
  try {
    const snap = await foodCol.where('sellerId', '==', sellerId).get();
    if (snap.empty) return;
    await Promise.all(snap.docs.map(doc => doc.ref.update({ inStock: Boolean(inStock) })));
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
    req.auth = jwt.verify(token, process.env.JWT_SECRET);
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

// Serve public Firebase Web Config from environment variables
router.get('/firebase-config', (req, res) => {
  res.json({
    apiKey: String(process.env.FIREBASE_WEB_API_KEY || '').trim(),
    authDomain: String(process.env.FIREBASE_AUTH_DOMAIN || '').trim(),
    projectId: String(process.env.FIREBASE_PROJECT_ID || '').trim()
  });
});

// Register user (requires verified email)
router.post('/register', async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      phone,
      isEmailVerified,
      firebaseUid,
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

    if (!isEmailVerified) {
      return res.status(400).json({
        message: 'Please verify your email via the verification link before creating your account!'
      });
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

    const existingEmail = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    if (!existingEmail.empty) {
      return res.status(400).json({ message: 'This Email is already registered!' });
    }

    const existingPhone = await usersCol.where('phone', '==', phoneInfo.cleanPhone).limit(1).get();
    if (!existingPhone.empty) {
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
      const existingAdmin = await usersCol.where('role', '==', 'admin').limit(1).get();
      if (!existingAdmin.empty) {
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
      name: String(name || '').trim(),
      email: cleanEmail,
      password: hashedPassword,
      phone: phoneInfo.cleanPhone,
      whatsappNumber: phoneInfo.cleanPhone,
      firebaseUid: firebaseUid || '',
      authProvider: 'email',
      isEmailVerified: true,
      role: finalRole,
      college: sanitizeCollege(college),
      hostelTower: hostelTower || '',
      roomNumber: roomNumber || '',
      shopName: userRole === 'seller' ? (shopName || '') : '',
      profilePhoto: '',
      isApproved: finalRole === 'seller' ? false : true,
      sellerRequestPending: finalRole === 'seller' ? true : false,
      createdAt: Date.now()
    };

    await usersCol.add(newUser);
    invalidateUsersCache();

    res.status(201).json({
      message: finalRole === 'seller'
        ? 'Email Verified & Registered! Ask Admin to approve your shop before login.'
        : 'Email Verified & Registration Successful! Please login.'
    });
  } catch (err) {
    console.error('❌ Register Error:', err.message);
    return sendRouteError(res, err, 'Registration failed!');
  }
});

// Sign in / Link with Google account using the same Firestore users collection
router.post('/google', async (req, res) => {
  try {
    const { name, email, firebaseUid, role, college, phone, hostelTower, roomNumber, shopName } = req.body;
    const cleanEmail = validateEmail(email);

    if (!cleanEmail) {
      return res.status(400).json({ message: 'Valid Google email is required!' });
    }

    const snapshot = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    let docId = '';
    let userData = null;

    if (!snapshot.empty) {
      const doc = snapshot.docs[0];
      docId = doc.id;
      const existing = doc.data();

      const updates = {
        isEmailVerified: true
      };
      if (firebaseUid && !existing.firebaseUid) updates.firebaseUid = firebaseUid;
      if (!existing.authProvider) updates.authProvider = 'google';
      if (name && !existing.name) updates.name = String(name).trim();
      if (!existing.college && college) updates.college = sanitizeCollege(college);
      if (!existing.whatsappNumber && existing.phone) updates.whatsappNumber = existing.phone;

      await doc.ref.update(updates);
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

      const newGoogleUser = {
        name: String(name || cleanEmail.split('@')[0]).trim(),
        email: cleanEmail,
        password: hashedPassword,
        phone: cleanPhone,
        whatsappNumber: cleanPhone,
        firebaseUid: firebaseUid || '',
        authProvider: 'google',
        isEmailVerified: true,
        role: userRole,
        college: sanitizeCollege(college),
        hostelTower: hostelTower || '',
        roomNumber: roomNumber || '',
        shopName: userRole === 'seller' ? (shopName || '') : '',
        profilePhoto: '',
        isApproved: userRole === 'seller' ? false : true,
        sellerRequestPending: userRole === 'seller' ? true : false,
        createdAt: Date.now()
      };

      const createdRef = await usersCol.add(newGoogleUser);
      invalidateUsersCache();
      docId = createdRef.id;
      userData = newGoogleUser;
    }

    if (userData.role === 'seller' && !userData.isApproved) {
      return res.status(403).json({
        message: 'Google account linked! Your Seller account is waiting for Admin approval.'
      });
    }

    const token = jwt.sign({ id: docId, role: userData.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        id: docId,
        name: userData.name,
        email: userData.email,
        phone: userData.phone || '',
        whatsappNumber: userData.whatsappNumber || userData.phone || '',
        isEmailVerified: true,
        role: userData.role,
        college: sanitizeCollege(userData.college),
        hostelTower: userData.hostelTower || '',
        roomNumber: userData.roomNumber || '',
        shopName: userData.shopName || '',
        profilePhoto: userData.profilePhoto || ''
      }
    });
  } catch (err) {
    console.error('❌ Google Auth Error:', err.message);
    return sendRouteError(res, err, 'Google sign-in failed!');
  }
});

// Update editable user profile details (Customer / Seller / Admin)
router.put('/profile/:id', authenticate, async (req, res) => {
  try {
    if (!canManageUser(req, res, req.params.id)) {
      return res.status(403).json({ message: 'You can only update your own profile.' });
    }
    const docRef = usersCol.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ message: 'User not found!' });
    }

    const existing = doc.data();
    const updates = {};

    if (typeof req.body.name === 'string' && req.body.name.trim()) {
      updates.name = req.body.name.trim();
    }

    if (typeof req.body.phone === 'string') {
      const trimmedPhone = req.body.phone.trim();
      if (trimmedPhone) {
        const phoneInfo = normalizeIndianPhone(trimmedPhone);
        if (!phoneInfo.valid || /^(\d)\1{9}$/.test(phoneInfo.cleanPhone)) {
          return res.status(400).json({ message: 'Enter a valid 10-digit Indian mobile number!' });
        }
        if (phoneInfo.cleanPhone !== (existing.phone || existing.whatsappNumber || '')) {
          const phoneOwner = await usersCol.where('phone', '==', phoneInfo.cleanPhone).limit(1).get();
          if (!phoneOwner.empty && phoneOwner.docs[0].id !== req.params.id) {
            return res.status(400).json({ message: 'This mobile number is already used by another account.' });
          }
        }
        updates.phone = phoneInfo.cleanPhone;
        updates.whatsappNumber = phoneInfo.cleanPhone;
      } else {
        updates.phone = '';
        updates.whatsappNumber = '';
      }
    }

    if (typeof req.body.college === 'string') {
      updates.college = sanitizeCollege(req.body.college);
    }

    if (typeof req.body.hostelTower === 'string') {
      updates.hostelTower = req.body.hostelTower.trim();
    }

    if (typeof req.body.roomNumber === 'string') {
      updates.roomNumber = req.body.roomNumber.trim();
    }

    if (typeof req.body.shopName === 'string') {
      updates.shopName = req.body.shopName.trim();
    }

    if (typeof req.body.profilePhoto === 'string') {
      updates.profilePhoto = req.body.profilePhoto;
    }

    if (typeof req.body.hasHumanFace === 'boolean') {
      updates.hasHumanFace = req.body.hasHumanFace;
    }

    await docRef.update(updates);
    invalidateUsersCache();
    const merged = { ...existing, ...updates };
    delete merged.password;

    res.json({
      message: 'Profile updated successfully!',
      user: {
        id: doc.id,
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
    const docRef = usersCol.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ message: 'User not found!' });
    }

    const user = doc.data();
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
      shopName,
      phone: phoneInfo.cleanPhone,
      whatsappNumber: phoneInfo.cleanPhone,
      isApproved: false,
      sellerRequestPending: true
    };
    if (typeof req.body.college === 'string') {
      updatePayload.college = sanitizeCollege(req.body.college);
    }
    if (typeof req.body.verificationPhoto === 'string') {
      updatePayload.verificationPhoto = req.body.verificationPhoto;
    }

    await docRef.update(updatePayload);
    invalidateUsersCache();

    res.json({
      message: 'Seller request submitted! Once Admin approves your shop, login again to open Seller Dashboard.'
    });
  } catch (err) {
    return sendRouteError(res, err, 'Could not submit seller request.');
  }
});

// Sync email verification status
router.post('/sync-email-verified', authenticate, async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Valid email is required!' });
    }

    const snapshot = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    if (snapshot.empty) {
      return res.status(404).json({ message: 'User not found!' });
    }
    if (snapshot.docs[0].id !== req.auth.id) {
      return res.status(403).json({ message: 'You can only verify your own account.' });
    }

    await snapshot.docs[0].ref.update({ isEmailVerified: true });
    invalidateUsersCache();
    res.json({ message: 'Email verification status updated!', isEmailVerified: true });
  } catch (err) {
    return sendRouteError(res, err);
  }
});

// Login (also syncs password if user reset it via Firebase email reset link)
router.post('/login', async (req, res) => {
  try {
    const { email, password, firebasePasswordVerified } = req.body;
    const cleanEmail = validateEmail(email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter a valid Email Address!' });
    }
    if (!password) {
      return res.status(400).json({ message: 'Password is required.' });
    }

    const snapshot = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    if (snapshot.empty) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    const doc = snapshot.docs[0];
    const user = doc.data();

    let isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch && firebasePasswordVerified && String(password || '').length >= 6) {
      const updatedHash = await bcrypt.hash(String(password), 10);
      await doc.ref.update({ password: updatedHash, isEmailVerified: true });
      invalidateUsersCache();
      isMatch = true;
    }

    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    if (user.role === 'seller' && !user.isApproved) {
      return res.status(403).json({ message: 'Your Seller account is waiting for Admin approval.' });
    }

    const token = jwt.sign({ id: doc.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        id: doc.id,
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

// Admin: Get all users (cached for 20s to avoid repeated full-collection reads)
router.get('/users', authenticate, authorizeRoles('admin'), async (req, res) => {
  try {
    const now = Date.now();
    if (Array.isArray(usersCache.list) && now < usersCache.expiresAt) {
      return res.json(usersCache.list);
    }

    const snapshot = await usersCol.get();
    const users = snapshot.docs
      .map(doc => {
        const d = { ...doc.data() };
        delete d.password;
        return { _id: doc.id, college: sanitizeCollege(d.college), ...d };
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
    const docRef = usersCol.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ message: 'User not found' });

    const nextStatus = typeof req.body?.isApproved === 'boolean'
      ? req.body.isApproved
      : !doc.data().isApproved;

    await docRef.update({
      role: 'seller',
      isApproved: nextStatus,
      sellerRequestPending: false
    });
    invalidateUsersCache();

    if (!nextStatus) {
      await setSellerMenuStock(req.params.id, false);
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
    const docRef = usersCol.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ message: 'User not found' });

    const existing = doc.data();
    if (existing.role === 'admin') {
      return res.status(403).json({ message: 'Cannot change Admin role.' });
    }

    const targetRole = req.body.role === 'seller' ? 'seller' : 'customer';

    if (targetRole === 'seller') {
      const shopName = String(req.body.shopName || existing.shopName || `${existing.name}'s Kitchen`).trim();
      await docRef.update({
        role: 'seller',
        shopName,
        isApproved: true,
        sellerRequestPending: false
      });
      invalidateUsersCache();
      return res.json({ message: 'User promoted to approved Seller!', role: 'seller', isApproved: true });
    }

    await docRef.update({
      role: 'customer',
      isApproved: true,
      sellerRequestPending: false
    });
    invalidateUsersCache();
    await setSellerMenuStock(req.params.id, false);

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
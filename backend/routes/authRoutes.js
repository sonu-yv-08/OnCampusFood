const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('../firebase');

const router = express.Router();
const usersCol = db.collection('users');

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
      hostelTower,
      roomNumber,
      shopName,
      adminKey
    } = req.body;

    const cleanEmail = validateEmail(email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter a valid Email Address!' });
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

    const userRole = role || 'customer';
    if (userRole === 'admin' && adminKey !== process.env.ADMIN_MASTER_KEY) {
      return res.status(403).json({ message: 'Unauthorized! You cannot create an Admin account.' });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);

    const newUser = {
      name: String(name || '').trim(),
      email: cleanEmail,
      password: hashedPassword,
      phone: phoneInfo.cleanPhone,
      firebaseUid: firebaseUid || '',
      authProvider: 'email',
      isEmailVerified: true,
      role: userRole,
      hostelTower: hostelTower || '',
      roomNumber: roomNumber || '',
      shopName: userRole === 'seller' ? (shopName || '') : '',
      isApproved: userRole === 'seller' ? false : true,
      createdAt: Date.now()
    };

    await usersCol.add(newUser);

    res.status(201).json({
      message: userRole === 'seller'
        ? 'Email Verified & Registered! Ask Admin to approve your shop before login.'
        : 'Email Verified & Registration Successful! Please login.'
    });
  } catch (err) {
    console.error('❌ Register Error:', err.message);
    res.status(500).json({ message: err.message || 'Registration failed!' });
  }
});

// Sign in / Link with Google account using the same Firestore users collection
router.post('/google', async (req, res) => {
  try {
    const { name, email, firebaseUid, role, phone, hostelTower, roomNumber, shopName } = req.body;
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

      await doc.ref.update(updates);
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
        firebaseUid: firebaseUid || '',
        authProvider: 'google',
        isEmailVerified: true,
        role: userRole,
        hostelTower: hostelTower || '',
        roomNumber: roomNumber || '',
        shopName: userRole === 'seller' ? (shopName || '') : '',
        isApproved: userRole === 'seller' ? false : true,
        createdAt: Date.now()
      };

      const createdRef = await usersCol.add(newGoogleUser);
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
        isEmailVerified: true,
        role: userData.role,
        hostelTower: userData.hostelTower || '',
        roomNumber: userData.roomNumber || '',
        shopName: userData.shopName || ''
      }
    });
  } catch (err) {
    console.error('❌ Google Auth Error:', err.message);
    res.status(500).json({ message: err.message || 'Google sign-in failed!' });
  }
});

// Sync email verification status
router.post('/sync-email-verified', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Valid email is required!' });
    }

    const snapshot = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    if (snapshot.empty) {
      return res.status(404).json({ message: 'User not found!' });
    }

    await snapshot.docs[0].ref.update({ isEmailVerified: true });
    res.json({ message: 'Email verification status updated!', isEmailVerified: true });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Login (also syncs password if user reset it via Firebase email reset link)
router.post('/login', async (req, res) => {
  try {
    const { email, password, firebasePasswordVerified } = req.body;
    const cleanEmail = String(email || '').trim().toLowerCase();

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
        isEmailVerified: Boolean(user.isEmailVerified),
        role: user.role,
        hostelTower: user.hostelTower,
        roomNumber: user.roomNumber,
        shopName: user.shopName
      }
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Admin: Get all users
router.get('/users', async (req, res) => {
  try {
    const snapshot = await usersCol.get();
    const users = snapshot.docs
      .map(doc => {
        const d = doc.data();
        delete d.password;
        return { _id: doc.id, ...d };
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json(users);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Admin: Approve / Block Seller
router.put('/approve-seller/:id', async (req, res) => {
  try {
    const docRef = usersCol.doc(req.params.id);
    const doc = await docRef.get();
    if (!doc.exists) return res.status(404).json({ message: 'User not found' });

    const newStatus = !doc.data().isApproved;
    await docRef.update({ isApproved: newStatus });
    res.json({ message: 'Seller status updated', isApproved: newStatus });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
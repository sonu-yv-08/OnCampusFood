const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const admin = require('firebase-admin');
const { db } = require('../firebase');

const router = express.Router();
const usersCol = db.collection('users');

function normalizeIndianPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return { cleanPhone: digits, e164: `+91${digits}`, valid: true };
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    const cleanPhone = digits.slice(2);
    return { cleanPhone, e164: `+${digits}`, valid: true };
  }
  return { valid: false };
}

function validateEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(cleanEmail) ? cleanEmail : null;
}

// Register user after Firebase Phone OTP verification (Email verification link is optional)
router.post('/register', async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      phone,
      firebaseIdToken,
      isEmailVerified,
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

    const phoneInfo = normalizeIndianPhone(phone);
    if (!phoneInfo.valid || /^(\d)\1{9}$/.test(phoneInfo.cleanPhone)) {
      return res.status(400).json({
        message: 'Enter a valid 10-digit Indian mobile number (starting with 6-9)!'
      });
    }

    if (!password || String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters!' });
    }

    if (!firebaseIdToken) {
      return res.status(400).json({ message: 'Please verify your mobile OTP first!' });
    }

    // Verify Firebase Phone ID Token using Firebase Admin SDK
    const decodedToken = await admin.auth().verifyIdToken(String(firebaseIdToken));
    if (decodedToken.phone_number !== phoneInfo.e164) {
      return res.status(400).json({
        message: 'Verified phone number does not match the entered mobile number!'
      });
    }

    // Block duplicate email
    const existingEmail = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    if (!existingEmail.empty) {
      return res.status(400).json({ message: 'This Email is already registered!' });
    }

    // Block duplicate phone number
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
      firebaseUid: decodedToken.uid,
      isPhoneVerified: true,
      isEmailVerified: Boolean(isEmailVerified), // Optional: false by default, true if user clicked Firebase email link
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
        ? 'Phone Verified & Registered! Ask Admin to approve your shop before login.'
        : 'Phone Verified & Registration Successful! Please login.'
    });
  } catch (err) {
    console.error('❌ Register Error:', err.message);
    res.status(400).json({ message: err.message || 'OTP token verification failed!' });
  }
});

// Optional endpoint: Sync email verification status anytime (does not block login/orders)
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

// Login (Never blocked by optional isEmailVerified)
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const cleanEmail = String(email || '').trim().toLowerCase();

    const snapshot = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    if (snapshot.empty) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    const doc = snapshot.docs[0];
    const user = doc.data();

    const isMatch = await bcrypt.compare(password, user.password);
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
        isPhoneVerified: Boolean(user.isPhoneVerified),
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
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { db } = require('../firebase');

const router = express.Router();
const usersCol = db.collection('users');
const otpCol = db.collection('email_otps');

// Email Transporter Setup (Explicit Gmail SMTP + Timeouts for Cloud Hosting)
const cleanEmailUser = String(process.env.EMAIL_USER || '').trim();
const cleanEmailPass = String(process.env.EMAIL_PASS || '').trim();
const hasEmailConfig =
  Boolean(cleanEmailUser) &&
  Boolean(cleanEmailPass) &&
  !cleanEmailUser.toLowerCase().includes('yourgmail');

const transporter = hasEmailConfig
  ? nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false, // STARTTLS on port 587
      auth: {
        user: cleanEmailUser,
        pass: cleanEmailPass
      },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000
    })
  : null;

async function sendOtpEmail({ to, subject, html }) {
  if (!transporter) {
    return { mode: 'dev' };
  }

  try {
    await transporter.sendMail({
      from: `"OnCampusFood" <${cleanEmailUser}>`,
      to,
      subject,
      html
    });
    return { mode: 'smtp' };
  } catch (mailErr) {
    console.error('❌ OTP Mail Error:', {
      code: mailErr.code || 'UNKNOWN',
      responseCode: mailErr.responseCode || null,
      message: mailErr.message
    });
    const err = new Error(
      `Failed to send OTP email (${mailErr.code || mailErr.responseCode || 'SMTP_ERROR'}): ${mailErr.message}`
    );
    err.statusCode = 502;
    throw err;
  }
}

// Level 1: Validate Indian Mobile Number & Email Format
function validateContact(email, phone) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPhone = String(phone || '').replace(/\D/g, '');

  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!emailRegex.test(cleanEmail)) {
    return { valid: false, message: 'Please enter a valid Email Address!' };
  }

  // Must be 10 digits starting with 6, 7, 8, or 9 and not all identical digits
  if (!/^[6-9]\d{9}$/.test(cleanPhone) || /^(\d)\1{9}$/.test(cleanPhone)) {
    return { valid: false, message: 'Enter a valid 10-digit Indian mobile number (starting with 6-9)!' };
  }

  return { valid: true, cleanEmail, cleanPhone };
}

function isValidEmailOnly(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(cleanEmail) ? cleanEmail : null;
}

// Level 2 (Step 1): Send 6-Digit OTP to Email & Check Duplicates
router.post('/send-otp', async (req, res) => {
  try {
    const { email, phone } = req.body;
    const check = validateContact(email, phone);
    if (!check.valid) return res.status(400).json({ message: check.message });

    // Block duplicate email
    const existingEmail = await usersCol.where('email', '==', check.cleanEmail).get();
    if (!existingEmail.empty) {
      return res.status(400).json({ message: 'This Email is already registered!' });
    }

    // Block duplicate phone number
    const existingPhone = await usersCol.where('phone', '==', check.cleanPhone).get();
    if (!existingPhone.empty) {
      return res.status(400).json({ message: 'This Mobile Number is already registered with another account!' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes validity

    await otpCol.doc(check.cleanEmail).set({
      otp,
      phone: check.cleanPhone,
      purpose: 'register',
      expiresAt
    });

    const sent = await sendOtpEmail({
      to: check.cleanEmail,
      subject: 'Your OnCampusFood Sign Up OTP',
      html: `<h3>Verify your OnCampusFood Account</h3><p>Your 6-digit OTP is: <strong style="font-size:20px;">${otp}</strong></p><p>Valid for 5 minutes.</p>`
    });

    if (sent.mode === 'smtp') {
      return res.json({ message: `OTP sent to ${check.cleanEmail}! Check your inbox/spam.` });
    }

    console.log(`📩 [DEV MODE OTP] Email: ${check.cleanEmail} | OTP: ${otp}`);
    return res.json({ message: `OTP generated! (Dev Mode OTP: ${otp})` });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message });
  }
});

// Level 2 (Step 2): Verify Email OTP & Complete Registration
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, phone, otp, role, hostelTower, roomNumber, shopName, adminKey } = req.body;

    const check = validateContact(email, phone);
    if (!check.valid) return res.status(400).json({ message: check.message });

    const otpDoc = await otpCol.doc(check.cleanEmail).get();
    if (!otpDoc.exists) {
      return res.status(400).json({ message: 'Please click "Send OTP" and verify your email first!' });
    }

    const otpData = otpDoc.data();
    if (Date.now() > otpData.expiresAt) {
      return res.status(400).json({ message: 'OTP expired! Please request a new OTP.' });
    }
    if (otpData.phone && otpData.phone !== check.cleanPhone) {
      return res.status(400).json({ message: 'Mobile number changed after OTP request! Please resend OTP.' });
    }
    if (String(otp || '').trim() !== otpData.otp) {
      return res.status(400).json({ message: 'Incorrect OTP! Please check and try again.' });
    }

    const userRole = role || 'customer';
    if (userRole === 'admin' && adminKey !== process.env.ADMIN_MASTER_KEY) {
      return res.status(403).json({ message: 'Unauthorized! You cannot create an Admin account.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = {
      name: String(name || '').trim(),
      email: check.cleanEmail,
      password: hashedPassword,
      phone: check.cleanPhone,
      isEmailVerified: true,
      role: userRole,
      hostelTower: hostelTower || '',
      roomNumber: roomNumber || '',
      shopName: userRole === 'seller' ? (shopName || '') : '',
      isApproved: userRole === 'seller' ? false : true,
      createdAt: Date.now()
    };

    await usersCol.add(newUser);
    await otpCol.doc(check.cleanEmail).delete();

    res.status(201).json({
      message: userRole === 'seller'
        ? 'Verified & Registered! Ask Admin to approve your shop before login.'
        : 'Email Verified & Registration Successful! Please login.'
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Forgot Password Step 1: Send Reset OTP to Registered Email (No Mobile Number Required)
router.post('/forgot-password/send-otp', async (req, res) => {
  try {
    const cleanEmail = isValidEmailOnly(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter a valid Email Address!' });
    }

    const existingEmail = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    if (existingEmail.empty) {
      return res.status(404).json({ message: 'No account found with this Email!' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes validity

    await otpCol.doc(cleanEmail).set({
      otp,
      purpose: 'reset',
      expiresAt
    });

    const sent = await sendOtpEmail({
      to: cleanEmail,
      subject: 'Your OnCampusFood Password Reset OTP',
      html: `<h3>Reset Your OnCampusFood Password</h3><p>Your 6-digit reset OTP is: <strong style="font-size:20px;">${otp}</strong></p><p>Valid for 5 minutes.</p>`
    });

    if (sent.mode === 'smtp') {
      return res.json({ message: `Reset OTP sent to ${cleanEmail}! Check your inbox/spam.` });
    }

    console.log(`📩 [DEV MODE RESET OTP] Email: ${cleanEmail} | OTP: ${otp}`);
    return res.json({ message: `Reset OTP generated! (Dev Mode OTP: ${otp})` });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message });
  }
});

// Forgot Password Step 2: Verify Reset OTP & Update Password
router.post('/forgot-password', async (req, res) => {
  try {
    const cleanEmail = isValidEmailOnly(req.body.email);
    const otp = String(req.body.otp || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter a valid Email Address!' });
    }
    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({ message: 'Please enter the 6-digit Email OTP!' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters!' });
    }

    const otpDoc = await otpCol.doc(cleanEmail).get();
    if (!otpDoc.exists) {
      return res.status(400).json({ message: 'Please click "Send OTP" first!' });
    }

    const otpData = otpDoc.data();
    if (Date.now() > otpData.expiresAt) {
      return res.status(400).json({ message: 'OTP expired! Please request a new OTP.' });
    }
    if (otp !== otpData.otp) {
      return res.status(400).json({ message: 'Incorrect OTP! Please check and try again.' });
    }

    const snapshot = await usersCol.where('email', '==', cleanEmail).limit(1).get();
    if (snapshot.empty) {
      return res.status(404).json({ message: 'No account found with this Email!' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await snapshot.docs[0].ref.update({ password: hashedPassword });
    await otpCol.doc(cleanEmail).delete();

    res.json({ message: 'Password reset successful! Please login with your new password.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Login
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

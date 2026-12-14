const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { TABLES, listRows, getRow, createRow, updateRow } = require('../appwrite');
const { sendMail } = require('../mailer');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'oncampusfood_super_secret_key_2026';

// In-memory store for pre-signup email verification tokens
const pendingEmailVerifications = new Map();
const verifiedEmailsSet = new Set();

function getBaseUrl(req) {
  if (process.env.FRONTEND_URL) return process.env.FRONTEND_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  return `${proto}://${req.get('host')}`;
}

function validateEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) ? clean : null;
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return '';
}

async function findUserByEmail(email) {
  const clean = validateEmail(email);
  if (!clean) return null;
  const rows = await listRows(TABLES.users);
  return rows.find(u => String(u.email || '').trim().toLowerCase() === clean) || null;
}

function authenticate(req, res, next) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Login required.' });
  }
  try {
    req.auth = jwt.verify(header.slice(7), JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ message: 'Session expired. Please login again.' });
  }
}

// 1. Public Appwrite Config (Frontend compatibility ke liye)
router.get('/appwrite-config', (req, res) => {
  res.json({
    endpoint: process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1',
    projectId: process.env.APPWRITE_PROJECT_ID || ''
  });
});

// 2. Send Verification Link (Signup se pehle ya baad mein)
router.post('/send-verification', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Valid email address enter karein!' });
    }

    const existing = await findUserByEmail(cleanEmail);
    if (existing && existing.isEmailVerified) {
      verifiedEmailsSet.add(cleanEmail);
      return res.json({ message: 'Email already verified!', emailVerified: true });
    }

    const token = crypto.randomBytes(24).toString('hex');
    pendingEmailVerifications.set(token, {
      email: cleanEmail,
      expiresAt: Date.now() + 30 * 60 * 1000 // 30 mins
    });

    const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email-link?token=${token}&email=${encodeURIComponent(cleanEmail)}`;
    console.log(`🔗 Verification Link for ${cleanEmail}: ${verifyUrl}`);

    await sendMail({
      to: cleanEmail,
      subject: 'Verify your Email - OnCampusFood',
      html: `
        <div style="font-family:sans-serif;max-width:500px;margin:auto;padding:20px;border:1px solid #eee;border-radius:10px;">
          <h2 style="color:#ea580c;">OnCampusFood Email Verification</h2>
          <p>Apna account verify karne ke liye neeche diye gaye button par click karein:</p>
          <a href="${verifyUrl}" style="display:inline-block;padding:12px 24px;background:#ea580c;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Verify My Email</a>
          <p style="margin-top:16px;font-size:12px;color:#666;">Agar button kaam na kare toh is link ko browser mein open karein:<br>${verifyUrl}</p>
        </div>
      `
    });

    res.json({
      message: `Verification link ${cleanEmail} par bhej diya gaya hai!`,
      emailVerified: false
    });
  } catch (err) {
    console.error('Send Verification Error:', err.message);
    res.status(500).json({ message: 'Verification email bhejne mein error aaya: ' + err.message });
  }
});

// 3. Verify Email Link Click Handler (Redirects cleanly back to frontend)
router.get('/verify-email-link', async (req, res) => {
  try {
    const token = String(req.query.token || '').trim();
    const emailQuery = validateEmail(req.query.email);
    const record = pendingEmailVerifications.get(token);

    const targetEmail = record?.email || emailQuery;
    if (!targetEmail) {
      return res.redirect('/index.html?verifyError=invalid_link');
    }

    if (record && Date.now() > record.expiresAt) {
      pendingEmailVerifications.delete(token);
      return res.redirect('/index.html?verifyError=expired');
    }

    verifiedEmailsSet.add(targetEmail);
    pendingEmailVerifications.delete(token);

    // Agar user pehle se DB mein hai toh update kar do
    const existing = await findUserByEmail(targetEmail);
    if (existing) {
      await updateRow(TABLES.users, existing._id, { isEmailVerified: true });
    }

    return res.redirect(`/index.html?verifyEmail=1&email=${encodeURIComponent(targetEmail)}&verified=true`);
  } catch (err) {
    console.error('Verify Link Error:', err.message);
    return res.redirect('/index.html?verifyError=server');
  }
});

// 4. Check Verification Status (Polling ke liye)
router.post('/check-verification', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) return res.json({ emailVerified: false });

    if (verifiedEmailsSet.has(cleanEmail)) {
      return res.json({ emailVerified: true, email: cleanEmail });
    }

    const existing = await findUserByEmail(cleanEmail);
    if (existing && existing.isEmailVerified) {
      verifiedEmailsSet.add(cleanEmail);
      return res.json({ emailVerified: true, email: cleanEmail });
    }

    res.json({ emailVerified: false });
  } catch {
    res.json({ emailVerified: false });
  }
});

// 5. Register User
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, phone, role, college, hostelTower, roomNumber, shopName, adminKey } = req.body;

    const cleanEmail = validateEmail(email);
    if (!cleanEmail) return res.status(400).json({ message: 'Valid Email Address enter karein!' });
    if (!String(name || '').trim()) return res.status(400).json({ message: 'Full Name required hai!' });

    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) return res.status(400).json({ message: 'Valid 10-digit Indian mobile number enter karein!' });
    if (!password || String(password).length < 6) {
      return res.status(400).json({ message: 'Password kam se kam 6 characters ka hona chahiye!' });
    }

    const existingUser = await findUserByEmail(cleanEmail);
    if (existingUser) {
      return res.status(400).json({ message: 'Yeh Email pehle se registered hai!' });
    }

    const requestedRole = String(role || 'customer').toLowerCase();
    let finalRole = ['customer', 'seller'].includes(requestedRole) ? requestedRole : 'customer';
    if (requestedRole === 'admin' && process.env.ADMIN_MASTER_KEY && adminKey === process.env.ADMIN_MASTER_KEY) {
      finalRole = 'admin';
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);
    const isVerified = verifiedEmailsSet.has(cleanEmail) || Boolean(req.body.isEmailVerified);

    const newUser = {
      name: String(name).trim().slice(0, 150),
      email: cleanEmail,
      password: hashedPassword,
      phone: cleanPhone,
      whatsappNumber: cleanPhone,
      authProvider: 'email',
      isEmailVerified: isVerified,
      role: finalRole,
      college: String(college || '').trim().slice(0, 150),
      hostelTower: String(hostelTower || '').trim().slice(0, 100),
      roomNumber: String(roomNumber || '').trim().slice(0, 50),
      shopName: (finalRole === 'seller' ? String(shopName || '').trim() : '').slice(0, 150),
      profilePhoto: '',
      isApproved: finalRole === 'seller' ? false : true,
      sellerRequestPending: finalRole === 'seller' ? true : false,
      createdAt: Date.now()
    };

    await createRow(TABLES.users, newUser);
    res.status(201).json({
      message: finalRole === 'seller'
        ? 'Account ban gaya! Admin approval ke baad Seller Dashboard open hoga.'
        : 'Account successfully ban gaya! Ab aap Login kar sakte hain.'
    });
  } catch (err) {
    console.error('Register Error:', err.message);
    res.status(500).json({ message: 'Registration failed: ' + err.message });
  }
});

// 6. Forgot Password -> Send Reset Link
router.post('/forgot-password', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Apna registered Email Address enter karein!' });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      return res.status(404).json({ message: 'Is email se koi account nahi mila!' });
    }

    const resetToken = jwt.sign(
      { id: user._id, email: cleanEmail, purpose: 'password_reset' },
      JWT_SECRET,
      { expiresIn: '20m' }
    );

    const resetUrl = `${getBaseUrl(req)}/index.html?resetPassword=1&secret=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(cleanEmail)}`;
    console.log(`🔑 Password Reset Link for ${cleanEmail}: ${resetUrl}`);

    await sendMail({
      to: cleanEmail,
      subject: 'Reset Your Password - OnCampusFood',
      html: `
        <div style="font-family:sans-serif;max-width:500px;margin:auto;padding:20px;border:1px solid #eee;border-radius:10px;">
          <h2 style="color:#ea580c;">Password Reset Request</h2>
          <p>Naya password set karne ke liye neeche diye gaye button par click karein (Link 20 minutes tak valid hai):</p>
          <a href="${resetUrl}" style="display:inline-block;padding:12px 24px;background:#ea580c;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Reset Password</a>
          <p style="margin-top:16px;font-size:12px;color:#666;">Link: ${resetUrl}</p>
        </div>
      `
    });

    res.json({ message: `Password reset link ${cleanEmail} par bhej diya gaya hai!` });
  } catch (err) {
    console.error('Forgot Password Error:', err.message);
    res.status(500).json({ message: 'Reset email bhejne mein dikkat aayi: ' + err.message });
  }
});

// 7. Reset Password (Link se naya password save karna)
router.post('/reset-password', async (req, res) => {
  try {
    const { secret, email, newPassword } = req.body;
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ message: 'Naya password kam se kam 6 characters ka hona chahiye!' });
    }

    let targetEmail = validateEmail(email);
    if (secret) {
      try {
        const decoded = jwt.verify(String(secret), JWT_SECRET);
        if (decoded?.purpose === 'password_reset' && decoded?.email) {
          targetEmail = decoded.email;
        }
      } catch {
        return res.status(400).json({ message: 'Password reset link invalid ya expire ho chuka hai!' });
      }
    }

    if (!targetEmail) {
      return res.status(400).json({ message: 'Valid email ya reset token missing hai!' });
    }

    const user = await findUserByEmail(targetEmail);
    if (!user) {
      return res.status(404).json({ message: 'User nahi mila!' });
    }

    const hashedPassword = await bcrypt.hash(String(newPassword), 10);
    await updateRow(TABLES.users, user._id, {
      password: hashedPassword,
      isEmailVerified: true
    });

    res.json({ message: 'Password successfully reset ho gaya! Ab naye password se login karein.' });
  } catch (err) {
    console.error('Reset Password Error:', err.message);
    res.status(500).json({ message: 'Password reset failed: ' + err.message });
  }
});

// Compatibility aliases for existing frontend calls
router.post('/sync-email-verified', async (req, res) => {
  const cleanEmail = validateEmail(req.body.email);
  if (!cleanEmail) return res.status(400).json({ message: 'Valid email required' });
  verifiedEmailsSet.add(cleanEmail);
  const user = await findUserByEmail(cleanEmail);
  if (user) await updateRow(TABLES.users, user._id, { isEmailVerified: true });
  res.json({ message: 'Email verified!', isEmailVerified: true });
});

router.post('/sync-password-reset', async (req, res) => {
  const cleanEmail = validateEmail(req.body.email);
  const newPassword = String(req.body.newPassword || '');
  if (!cleanEmail || newPassword.length < 6) {
    return res.status(400).json({ message: 'Valid email and min 6 char password required.' });
  }
  const user = await findUserByEmail(cleanEmail);
  if (!user) return res.status(404).json({ message: 'User not found' });
  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await updateRow(TABLES.users, user._id, { password: hashedPassword, isEmailVerified: true });
  res.json({ message: 'Password updated!' });
});

// 8. Smooth Login
router.post('/login', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    const password = String(req.body.password || '');

    if (!cleanEmail || !password) {
      return res.status(400).json({ message: 'Email aur Password dono enter karein!' });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      return res.status(400).json({ message: 'Invalid email ya password!' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid email ya password!' });
    }

    if (user.role === 'seller' && !user.isApproved) {
      return res.status(403).json({ message: 'Aapka Seller account abhi Admin approval ke liye pending hai.' });
    }

    const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || '',
        whatsappNumber: user.whatsappNumber || user.phone || '',
        isEmailVerified: Boolean(user.isEmailVerified),
        role: user.role,
        college: user.college || '',
        hostelTower: user.hostelTower || '',
        roomNumber: user.roomNumber || '',
        shopName: user.shopName || '',
        profilePhoto: user.profilePhoto || ''
      }
    });
  } catch (err) {
    console.error('Login Error:', err.message);
    res.status(500).json({ message: 'Login error: ' + err.message });
  }
});

// 9. Google OAuth Login / Signup
router.post('/google', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) return res.status(400).json({ message: 'Valid email required!' });

    let user = await findUserByEmail(cleanEmail);
    if (!user) {
      const randomPass = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);
      const newUser = {
        name: String(req.body.name || cleanEmail.split('@')[0]).trim().slice(0, 150),
        email: cleanEmail,
        password: randomPass,
        phone: '',
        whatsappNumber: '',
        authProvider: 'google',
        isEmailVerified: true,
        role: 'customer',
        college: String(req.body.college || '').trim().slice(0, 150),
        hostelTower: '',
        roomNumber: '',
        shopName: '',
        profilePhoto: '',
        isApproved: true,
        sellerRequestPending: false,
        createdAt: Date.now()
      };
      user = await createRow(TABLES.users, newUser);
    }

    const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || '',
        whatsappNumber: user.whatsappNumber || user.phone || '',
        isEmailVerified: true,
        role: user.role,
        college: user.college || '',
        hostelTower: user.hostelTower || '',
        roomNumber: user.roomNumber || '',
        shopName: user.shopName || '',
        profilePhoto: user.profilePhoto || ''
      }
    });
  } catch (err) {
    res.status(500).json({ message: 'Google login error: ' + err.message });
  }
});

// 10. Update Profile
router.put('/profile/:id', authenticate, async (req, res) => {
  try {
    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found' });

    const updates = {};
    if (req.body.name) updates.name = String(req.body.name).trim().slice(0, 150);
    if (req.body.phone !== undefined) {
      const p = normalizePhone(req.body.phone);
      updates.phone = p;
      updates.whatsappNumber = p;
    }
    if (req.body.college !== undefined) updates.college = String(req.body.college).trim().slice(0, 150);
    if (req.body.hostelTower !== undefined) updates.hostelTower = String(req.body.hostelTower).trim().slice(0, 100);
    if (req.body.roomNumber !== undefined) updates.roomNumber = String(req.body.roomNumber).trim().slice(0, 50);
    if (req.body.shopName !== undefined) updates.shopName = String(req.body.shopName).trim().slice(0, 150);
    if (req.body.profilePhoto !== undefined) updates.profilePhoto = String(req.body.profilePhoto).slice(0, 500);

    const updated = await updateRow(TABLES.users, existing._id, updates);
    delete updated.password;
    res.json({ message: 'Profile updated!', user: updated });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// 11. Request Seller Account
router.post('/request-seller/:id', authenticate, async (req, res) => {
  try {
    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found' });

    const shopName = String(req.body.shopName || '').trim();
    const phone = normalizePhone(req.body.phone || existing.phone);
    if (!shopName || !phone) {
      return res.status(400).json({ message: 'Shop Name aur valid 10-digit mobile number zaroori hai!' });
    }

    await updateRow(TABLES.users, existing._id, {
      role: 'seller',
      shopName: shopName.slice(0, 150),
      phone,
      whatsappNumber: phone,
      isApproved: false,
      sellerRequestPending: true
    });

    res.json({ message: 'Seller request submit ho gayi! Admin approval ke baad login karein.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// 12. Admin: Get Users & Approve Seller
router.get('/users', authenticate, async (req, res) => {
  try {
    if (req.auth.role !== 'admin') return res.status(403).json({ message: 'Admin only' });
    const users = await listRows(TABLES.users);
    res.json(users.map(u => { delete u.password; return u; }));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/approve-seller/:id', authenticate, async (req, res) => {
  try {
    if (req.auth.role !== 'admin') return res.status(403).json({ message: 'Admin only' });
    const user = await getRow(TABLES.users, req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    const nextStatus = typeof req.body.isApproved === 'boolean' ? req.body.isApproved : !user.isApproved;
    await updateRow(TABLES.users, user._id, {
      role: 'seller',
      isApproved: nextStatus,
      sellerRequestPending: false
    });
    res.json({ message: nextStatus ? 'Seller approved!' : 'Seller suspended!', isApproved: nextStatus });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;

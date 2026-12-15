const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { TABLES, listRows, getRow, createRow, updateRow } = require('../appwrite');
const { sendMail } = require('../mailer');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'oncampusfood_super_secret_key_2026';

// Strictly only emails listed in ADMIN_EMAILS can be admin
const ADMIN_EMAIL_SET = new Set(
  String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)
);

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

function isDesignatedAdmin(email) {
  const clean = validateEmail(email);
  return Boolean(clean && ADMIN_EMAIL_SET.has(clean));
}

function resolveRoleForUser(userOrEmail, existingDbRole = 'customer', allowSeller = true) {
  const email = typeof userOrEmail === 'string' ? userOrEmail : userOrEmail?.email;
  const userObj = typeof userOrEmail === 'object' && userOrEmail !== null ? userOrEmail : null;

  if (isDesignatedAdmin(email)) {
    return 'admin';
  }

  const cleanDbRole = String(existingDbRole || userObj?.role || '').trim().toLowerCase();
  const isPendingSeller = Boolean(
    userObj?.sellerRequestPending === true ||
    String(userObj?.sellerRequestStatus || '').toLowerCase() === 'pending' ||
    (cleanDbRole === 'seller' && userObj?.isApproved === false)
  );

  if (isPendingSeller) {
    return 'customer';
  }

  if (allowSeller && cleanDbRole === 'seller') {
    return 'seller';
  }
  return 'customer';
}

function serializeUser(user, resolvedRole) {
  const role = resolvedRole || resolveRoleForUser(user, user.role, true);
  const isPendingSeller = Boolean(
    user.sellerRequestPending === true ||
    String(user.sellerRequestStatus || '').toLowerCase() === 'pending' ||
    (String(user.role || '').trim().toLowerCase() === 'seller' && user.isApproved === false)
  );

  return {
    id: user._id || user.$id,
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    whatsappNumber: user.whatsappNumber || user.phone || '',
    isEmailVerified: Boolean(user.isEmailVerified),
    role,
    isApproved: role === 'seller' ? Boolean(user.isApproved) : true,
    sellerRequestPending: role === 'customer' ? isPendingSeller : false,
    sellerRequestStatus: role === 'seller' ? 'approved' : (isPendingSeller ? 'pending' : 'none'),
    college: user.college || '',
    hostelTower: user.hostelTower || '',
    roomNumber: user.roomNumber || '',
    shopName: user.shopName || '',
    profilePhoto: user.profilePhoto || ''
  };
}

async function safeUpdateUserRow(userId, updates) {
  const payload = { ...updates };
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await updateRow(TABLES.users, userId, payload);
    } catch (err) {
      const msg = String(err?.message || '');
      const unknownAttrMatch = msg.match(/Unknown attribute:\s*"([^"]+)"/i);
      if (unknownAttrMatch && unknownAttrMatch[1] && Object.prototype.hasOwnProperty.call(payload, unknownAttrMatch[1])) {
        delete payload[unknownAttrMatch[1]];
        continue;
      }
      if (payload.profilePhoto && payload.profilePhoto.length > 500) {
        delete payload.profilePhoto;
        continue;
      }
      throw err;
    }
  }
  return updateRow(TABLES.users, userId, payload);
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

router.get('/appwrite-config', (req, res) => {
  res.json({
    endpoint: process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1',
    projectId: process.env.APPWRITE_PROJECT_ID || ''
  });
});

router.post('/check-email', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.json({ exists: false, registered: false });
    }
    const existing = await findUserByEmail(cleanEmail);
    const exists = Boolean(existing);
    return res.json({
      exists,
      registered: exists,
      alreadyRegistered: exists
    });
  } catch {
    return res.json({ exists: false, registered: false });
  }
});

router.post('/send-verification', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Valid email address enter karein!' });
    }

    const existing = await findUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({ message: 'Yeh Email pehle se registered hai! Kripya login karein.' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    pendingEmailVerifications.set(token, {
      email: cleanEmail,
      expiresAt: Date.now() + 30 * 60 * 1000
    });

    const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email-link?token=${token}&email=${encodeURIComponent(cleanEmail)}`;

    await sendMail({
      to: cleanEmail,
      subject: 'Verify your Email - OnCampusFood',
      html: `
        <div style="font-family:sans-serif;max-width:500px;margin:auto;padding:20px;border:1px solid #eee;border-radius:10px;">
          <h2 style="color:#ea580c;">OnCampusFood Email Verification</h2>
          <p>Apna account verify karne ke liye neeche diye gaye button par click karein:</p>
          <a href="${verifyUrl}" style="display:inline-block;padding:12px 24px;background:#ea580c;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Verify My Email</a>
          <p style="margin-top:16px;font-size:12px;color:#666;">Link: ${verifyUrl}</p>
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

    const existing = await findUserByEmail(targetEmail);
    if (existing) {
      await safeUpdateUserRow(existing._id || existing.$id, { isEmailVerified: true });
    }

    return res.redirect(`/index.html?verifyEmail=1&email=${encodeURIComponent(targetEmail)}&verified=true`);
  } catch (err) {
    console.error('Verify Link Error:', err.message);
    return res.redirect('/index.html?verifyError=server');
  }
});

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

// Signup Form: strictly assigns 'customer' or 'seller' (or 'admin' only if email is in ADMIN_EMAILS)
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, phone, role, college, hostelTower, roomNumber, shopName } = req.body;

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
      return res.status(409).json({ message: 'Yeh Email pehle se registered hai!' });
    }

    const requestedRole = String(role || 'customer').trim().toLowerCase();
    let finalRole = requestedRole === 'seller' ? 'seller' : 'customer';
    if (isDesignatedAdmin(cleanEmail)) {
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
        ? 'Seller account ban gaya! Admin approval ke baad Seller Dashboard open hoga.'
        : 'Account successfully ban gaya! Ab aap Login kar sakte hain.'
    });
  } catch (err) {
    console.error('Register Error:', err.message);
    res.status(500).json({ message: 'Registration failed: ' + err.message });
  }
});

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
      { id: user._id || user.$id, email: cleanEmail, purpose: 'password_reset' },
      JWT_SECRET,
      { expiresIn: '20m' }
    );

    const resetUrl = `${getBaseUrl(req)}/index.html?resetPassword=1&secret=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(cleanEmail)}`;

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
    await safeUpdateUserRow(user._id || user.$id, {
      password: hashedPassword,
      isEmailVerified: true
    });

    res.json({ message: 'Password successfully reset ho gaya! Ab naye password se login karein.' });
  } catch (err) {
    console.error('Reset Password Error:', err.message);
    res.status(500).json({ message: 'Password reset failed: ' + err.message });
  }
});

router.post('/sync-email-verified', authenticate, async (req, res) => {
  try {
    const caller = await getRow(TABLES.users, req.auth.id);
    if (!caller) return res.status(401).json({ message: 'User not found.' });

    const requestedEmail = validateEmail(req.body.email) || String(caller.email || '').trim().toLowerCase();
    const callerRole = resolveRoleForUser(caller, caller.role, true);
    if (requestedEmail !== String(caller.email || '').trim().toLowerCase() && callerRole !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: cannot verify another user email.' });
    }

    const targetUser = await findUserByEmail(requestedEmail);
    if (!targetUser) return res.status(404).json({ message: 'User not found' });

    verifiedEmailsSet.add(requestedEmail);
    await safeUpdateUserRow(targetUser._id || targetUser.$id, { isEmailVerified: true });
    return res.json({ message: 'Email verified!', isEmailVerified: true });
  } catch (err) {
    console.error('Sync Email Verified Error:', err.message);
    return res.status(500).json({ message: 'Could not sync email verification.' });
  }
});

router.post('/sync-password-reset', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    const secret = String(req.body.secret || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!cleanEmail || !secret || newPassword.length < 6) {
      return res.status(400).json({ message: 'Valid email, reset token, and min 6 char password required.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(secret, JWT_SECRET);
    } catch {
      return res.status(400).json({ message: 'Password reset link invalid ya expire ho chuka hai!' });
    }

    if (
      decoded?.purpose !== 'password_reset' ||
      String(decoded?.email || '').trim().toLowerCase() !== cleanEmail
    ) {
      return res.status(400).json({ message: 'Invalid password reset token.' });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user || (decoded?.id && String(user._id || user.$id) !== String(decoded.id))) {
      return res.status(404).json({ message: 'User not found' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await safeUpdateUserRow(user._id || user.$id, { password: hashedPassword, isEmailVerified: true });
    return res.json({ message: 'Password updated!' });
  } catch (err) {
    console.error('Sync Password Reset Error:', err.message);
    return res.status(500).json({ message: 'Password sync failed.' });
  }
});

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

    const userId = user._id || user.$id;
    const role = resolveRoleForUser(user, user.role, true);
    const token = jwt.sign({ id: userId, role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: serializeUser(user, role)
    });
  } catch (err) {
    console.error('Login Error:', err.message);
    res.status(500).json({ message: 'Login error: ' + err.message });
  }
});

// Continue with Google: defaults to 'customer' (or 'admin' only if email is in ADMIN_EMAILS)
router.post('/google', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) return res.status(400).json({ message: 'Valid email required!' });

    const targetRole = resolveRoleForUser(cleanEmail, 'customer', false);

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
        role: targetRole,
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

    const userId = user._id || user.$id;
    const finalRole = resolveRoleForUser(user, user.role, true);
    const token = jwt.sign({ id: userId, role: finalRole }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: serializeUser(user, finalRole)
    });
  } catch (err) {
    res.status(500).json({ message: 'Google login error: ' + err.message });
  }
});

router.put('/profile/:id', authenticate, async (req, res) => {
  try {
    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found' });

    const targetId = String(existing._id || existing.$id);
    const callerRole = String(req.auth?.role || '').trim().toLowerCase();
    if (String(req.auth?.id) !== targetId && callerRole !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: cannot update another user profile.' });
    }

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
    if (req.body.profilePhoto !== undefined) {
      const photoVal = String(req.body.profilePhoto || '').trim();
      if (photoVal.length <= 500) {
        updates.profilePhoto = photoVal;
      }
    }

    const updated = await safeUpdateUserRow(targetId, updates);
    const role = resolveRoleForUser(updated, updated.role, true);
    res.json({
      message: 'Profile updated!',
      user: {
        ...serializeUser(updated, role),
        profilePhoto: String(req.body.profilePhoto ?? updated.profilePhoto ?? '')
      }
    });
  } catch (err) {
    console.error('Profile Update Error:', err?.message || err);
    res.status(500).json({ message: 'Could not update profile.' });
  }
});

// User remains normal customer while seller request is pending admin approval
router.post('/request-seller/:id', authenticate, async (req, res) => {
  try {
    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found' });

    const targetId = String(existing._id || existing.$id);
    if (String(req.auth?.id) !== targetId && String(req.auth?.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Forbidden.' });
    }

    if (resolveRoleForUser(existing, existing.role, true) === 'admin') {
      return res.status(400).json({ message: 'Admin account ko seller request mein convert nahi kiya ja sakta.' });
    }

    const shopName = String(req.body.shopName || '').trim();
    const phone = normalizePhone(req.body.phone || existing.phone);
    if (!shopName || !phone) {
      return res.status(400).json({ message: 'Shop Name aur valid 10-digit mobile number zaroori hai!' });
    }

    const updated = await safeUpdateUserRow(targetId, {
      role: 'customer',
      shopName: shopName.slice(0, 150),
      phone,
      whatsappNumber: phone,
      isApproved: false,
      sellerRequestPending: true
    });

    res.json({
      message: 'Seller request submit ho gayi! Admin approval tak aap normal customer ke roop mein continue kar sakte hain.',
      user: serializeUser(updated, 'customer')
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/users', authenticate, async (req, res) => {
  try {
    if (String(req.auth.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Admin only' });
    }
    const users = await listRows(TABLES.users);
    res.json(users.map(u => { delete u.password; return u; }));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/approve-seller/:id', authenticate, async (req, res) => {
  try {
    if (String(req.auth.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Admin only' });
    }
    const user = await getRow(TABLES.users, req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    const targetId = String(user._id || user.$id);
    const nextStatus = typeof req.body.isApproved === 'boolean' ? req.body.isApproved : !user.isApproved;
    const updated = await safeUpdateUserRow(targetId, {
      role: 'seller',
      isApproved: nextStatus,
      sellerRequestPending: false
    });
    res.json({
      message: nextStatus ? 'Seller approved!' : 'Seller suspended!',
      isApproved: nextStatus,
      user: serializeUser(updated, 'seller')
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Admin can convert a seller back to normal customer (or set role)
router.put(['/set-role/:id', '/role/:id', '/users/:id/role'], authenticate, async (req, res) => {
  try {
    if (String(req.auth.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Admin only' });
    }
    const user = await getRow(TABLES.users, req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const targetId = String(user._id || user.$id);
    const requestedRole = String(req.body?.role || 'customer').trim().toLowerCase();
    const nextRole = ['customer', 'seller', 'admin'].includes(requestedRole)
      ? requestedRole
      : 'customer';

    const roleUpdates = nextRole === 'customer'
      ? {
          role: 'customer',
          isApproved: true,
          sellerRequestPending: false
        }
      : nextRole === 'seller'
        ? {
            role: 'seller',
            isApproved: typeof req.body?.isApproved === 'boolean' ? req.body.isApproved : true,
            sellerRequestPending: false
          }
        : {
            role: 'admin',
            isApproved: true,
            sellerRequestPending: false
          };

    const updated = await safeUpdateUserRow(targetId, roleUpdates);
    res.json({
      message: `User role updated to ${nextRole}.`,
      role: nextRole,
      user: serializeUser(updated, nextRole)
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Could not update role.' });
  }
});

module.exports = router;
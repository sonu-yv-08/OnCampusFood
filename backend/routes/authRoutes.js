const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { sdk, TABLES, listRows, getRow, createRow, updateRow } = require('../appwrite');
const { sendMail } = require('../mailer');
const { invalidateShopStateCache } = require('./foodRoutes');

const router = express.Router();

const JWT_SECRET = String(process.env.JWT_SECRET || '').trim();
if (!JWT_SECRET) {
  throw new Error('CRITICAL SECURITY ERROR: JWT_SECRET environment variable is missing!');
}

const ADMIN_MASTER_KEY = String(process.env.ADMIN_MASTER_KEY || '').trim();
const DEFAULT_USER_ROLE = 'customer';

const ALLOWED_USER_FIELDS = new Set([
  'name',
  'email',
  'password',
  'phone',
  'whatsappNumber',
  'appwriteUserId',
  'authProvider',
  'passwordSetByUser',
  'isEmailVerified',
  'role',
  'college',
  'hostelTower',
  'roomNumber',
  'shopName',
  'shopOpen',
  'sellerUpiHolderName',
  'upiHolderName',
  'sellerUpiId',
  'upiId',
  'profilePhoto',
  'verificationPhoto',
  'hasHumanFace',
  'isApproved',
  'sellerRequestPending',
  'sellerRequestStatus',
  'adminSellerChat',
  'createdAt'
]);

// Strictly only emails listed in ADMIN_EMAILS can be designated admin
const ADMIN_EMAIL_SET = new Set(
  String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)
);

const pendingEmailVerifications = new Map();
const verifiedEmailsSet = new Set();

function getDocId(doc) {
  return String(doc?._id || doc?.$id || '').trim();
}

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

function normalizeUpiId(upi) {
  const clean = String(upi || '').trim().toLowerCase();
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(clean) ? clean.slice(0, 256) : '';
}

function isDesignatedAdmin(email) {
  const clean = validateEmail(email);
  return Boolean(clean && ADMIN_EMAIL_SET.has(clean));
}

function verifyAdminMasterKey(req) {
  if (!ADMIN_MASTER_KEY) return false;
  const provided = String(
    req.body?.adminKey ??
    req.body?.masterKey ??
    req.headers['x-admin-key'] ??
    ''
  ).trim();
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(ADMIN_MASTER_KEY);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isPendingSellerRecord(userObj) {
  if (!userObj || typeof userObj !== 'object') return false;
  const cleanDbRole = String(userObj.role || '').trim().toLowerCase();
  const reqStatus = String(userObj.sellerRequestStatus || '').trim().toLowerCase();
  const hasShop = Boolean(String(userObj.shopName || '').trim());
  const isUnapproved = userObj.isApproved === false || String(userObj.isApproved).toLowerCase() === 'false';

  return Boolean(
    userObj.sellerRequestPending === true ||
    String(userObj.sellerRequestPending).toLowerCase() === 'true' ||
    reqStatus === 'pending' ||
    (cleanDbRole === 'seller' && isUnapproved) ||
    (cleanDbRole === 'customer' && isUnapproved && hasShop)
  );
}

function sanitizeUserPayload(rawPayload = {}, { stripPhotoIfLong = false } = {}) {
  const safe = {};
  for (const [key, val] of Object.entries(rawPayload || {})) {
    if (!ALLOWED_USER_FIELDS.has(key) || val === undefined) continue;
    safe[key] = val;
  }
  if (stripPhotoIfLong && typeof safe.profilePhoto === 'string' && safe.profilePhoto.length > 2000) {
    delete safe.profilePhoto;
  }
  if (stripPhotoIfLong && typeof safe.verificationPhoto === 'string' && safe.verificationPhoto.length > 2000) {
    delete safe.verificationPhoto;
  }
  return safe;
}

function resolveRoleForUser(userOrEmail, existingDbRole = DEFAULT_USER_ROLE, allowSeller = true) {
  const email = typeof userOrEmail === 'string' ? userOrEmail : userOrEmail?.email;
  const userObj = typeof userOrEmail === 'object' && userOrEmail !== null ? userOrEmail : null;

  if (isDesignatedAdmin(email)) {
    return 'admin';
  }

  const cleanDbRole = String(existingDbRole || userObj?.role || '').trim().toLowerCase();
  if (isPendingSellerRecord(userObj)) {
    return DEFAULT_USER_ROLE;
  }

  if (allowSeller && cleanDbRole === 'seller') {
    return 'seller';
  }
  return DEFAULT_USER_ROLE;
}

function serializeUser(user, resolvedRole) {
  const role = resolvedRole || resolveRoleForUser(user, user.role, true);
  const isPendingSeller = isPendingSellerRecord(user);
  const authProvider = String(user.authProvider || 'email').toLowerCase();
  const hasPassword = Boolean(
    user.passwordSetByUser === true ||
    authProvider.includes('email') ||
    !authProvider.includes('google')
  );
  const holderName = String(user.sellerUpiHolderName || user.upiHolderName || '').trim();
  const upiVal = String(user.sellerUpiId || user.upiId || '').trim();

  return {
    id: getDocId(user),
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    whatsappNumber: user.whatsappNumber || user.phone || '',
    isEmailVerified: Boolean(user.isEmailVerified),
    role,
    authProvider,
    hasPassword,
    isApproved: role === 'seller' ? Boolean(user.isApproved) : (isPendingSeller ? false : true),
    sellerRequestPending: role === 'customer' ? isPendingSeller : false,
    sellerRequestStatus: role === 'seller' ? 'approved' : (isPendingSeller ? 'pending' : 'none'),
    college: user.college || '',
    hostelTower: user.hostelTower || '',
    roomNumber: user.roomNumber || '',
    shopName: user.shopName || '',
    shopOpen: role === 'seller' ? Boolean(user.shopOpen) : false,
    sellerUpiHolderName: holderName,
    upiHolderName: holderName,
    sellerUpiId: upiVal,
    upiId: upiVal,
    profilePhoto: user.profilePhoto || '',
    hasHumanFace: Boolean(user.hasHumanFace)
  };
}

async function safeCreateUserRow(rawUser) {
  const payload = sanitizeUserPayload({
    ...rawUser,
    role: rawUser?.role === 'seller' ? 'seller' : DEFAULT_USER_ROLE
  });
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      return await createRow(TABLES.users, payload);
    } catch (err) {
      const msg = String(err?.message || '');
      const unknownAttrMatch = msg.match(/Unknown attribute:\s*"([^"]+)"/i);
      if (unknownAttrMatch && unknownAttrMatch[1] && Object.prototype.hasOwnProperty.call(payload, unknownAttrMatch[1])) {
        console.warn(`Dropped unknown attribute on createUserRow: ${unknownAttrMatch[1]}`);
        delete payload[unknownAttrMatch[1]];
        continue;
      }
      if (typeof payload.profilePhoto === 'string' && payload.profilePhoto.length > 2000) {
        delete payload.profilePhoto;
        continue;
      }
      throw err;
    }
  }
  return createRow(TABLES.users, payload);
}

async function safeUpdateUserRow(userId, updates) {
  const payload = sanitizeUserPayload(updates);
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      return await updateRow(TABLES.users, userId, payload);
    } catch (err) {
      const msg = String(err?.message || '');
      const unknownAttrMatch = msg.match(/Unknown attribute:\s*"([^"]+)"/i);
      if (unknownAttrMatch && unknownAttrMatch[1] && Object.prototype.hasOwnProperty.call(payload, unknownAttrMatch[1])) {
        console.warn(`Dropped unknown attribute on updateUserRow: ${unknownAttrMatch[1]}`);
        delete payload[unknownAttrMatch[1]];
        continue;
      }
      if (typeof payload.profilePhoto === 'string' && payload.profilePhoto.length > 2000) {
        delete payload.profilePhoto;
        continue;
      }
      if (typeof payload.verificationPhoto === 'string' && payload.verificationPhoto.length > 2000) {
        delete payload.verificationPhoto;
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
  try {
    const matched = await listRows(TABLES.users, [sdk.Query.equal('email', clean), sdk.Query.limit(1)]);
    if (matched.length > 0) return matched[0];
  } catch {
    // Fallback to full paginated scan if email index/query is unavailable
  }
  const rows = await listRows(TABLES.users);
  return rows.find(u => String(u.email || '').trim().toLowerCase() === clean) || null;
}

function pruneExpiredEmailVerifications() {
  const now = Date.now();
  for (const [tok, rec] of pendingEmailVerifications.entries()) {
    if (!rec || now > rec.expiresAt) {
      pendingEmailVerifications.delete(tok);
    }
  }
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

router.get('/me', authenticate, async (req, res) => {
  try {
    const user = await getRow(TABLES.users, req.auth.id);
    if (!user) {
      return res.status(401).json({ message: 'Session expired. Please login again.' });
    }
    const role = resolveRoleForUser(user, user.role, true);
    if (role === 'admin' && String(req.auth?.role || '').toLowerCase() !== 'admin') {
      return res.json({ user: serializeUser(user, DEFAULT_USER_ROLE) });
    }
    return res.json({ user: serializeUser(user, role) });
  } catch (err) {
    console.error('GET /api/auth/me Error:', err.message);
    return res.status(500).json({ message: 'Could not verify session.' });
  }
});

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
      return res.status(400).json({ message: 'Please enter a valid email address!' });
    }

    const existing = await findUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({ message: 'This email is already registered! Please log in.' });
    }

    pruneExpiredEmailVerifications();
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
          <p>Click the button below to verify your email address:</p>
          <a href="${verifyUrl}" style="display:inline-block;padding:12px 24px;background:#ea580c;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Verify My Email</a>
          <p style="margin-top:16px;font-size:12px;color:#666;">Link: ${verifyUrl}</p>
        </div>
      `
    });

    res.json({
      message: `Verification link has been sent to ${cleanEmail}!`,
      emailVerified: false
    });
  } catch (err) {
    console.error('Send Verification Error:', err.message);
    res.status(500).json({ message: 'Failed to send verification email.' });
  }
});

router.get('/verify-email-link', async (req, res) => {
  try {
    const token = String(req.query.token || '').trim();
    const record = pendingEmailVerifications.get(token);

    if (!token || !record) {
      return res.redirect('/index.html?verifyError=invalid_link');
    }

    if (Date.now() > record.expiresAt) {
      pendingEmailVerifications.delete(token);
      return res.redirect('/index.html?verifyError=expired');
    }

    const targetEmail = record.email;
    verifiedEmailsSet.add(targetEmail);
    pendingEmailVerifications.delete(token);

    const existing = await findUserByEmail(targetEmail);
    if (existing) {
      await safeUpdateUserRow(getDocId(existing), { isEmailVerified: true });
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

// Signup Form: never allows self-assigning 'admin'; defaults to 'customer'
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, phone, role, college, hostelTower, roomNumber, shopName } = req.body;

    const cleanEmail = validateEmail(email);
    if (!cleanEmail) return res.status(400).json({ message: 'Please enter a valid email address!' });
    if (!String(name || '').trim()) return res.status(400).json({ message: 'Full Name is required!' });

    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) return res.status(400).json({ message: 'Please enter a valid 10-digit Indian mobile number!' });
    if (!password || String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long!' });
    }

    const existingUser = await findUserByEmail(cleanEmail);
    if (existingUser) {
      return res.status(409).json({ message: 'This email is already registered! Please log in.' });
    }

    const requestedRole = String(role || DEFAULT_USER_ROLE).trim().toLowerCase();
    const finalRole = requestedRole === 'seller' ? 'seller' : DEFAULT_USER_ROLE;

    const hashedPassword = await bcrypt.hash(String(password), 10);
    const isVerified = verifiedEmailsSet.has(cleanEmail) || Boolean(req.body.isEmailVerified);

    const newUser = {
      name: String(name).trim().slice(0, 150),
      email: cleanEmail,
      password: hashedPassword,
      phone: cleanPhone,
      whatsappNumber: cleanPhone,
      authProvider: 'email',
      passwordSetByUser: true,
      isEmailVerified: isVerified,
      role: finalRole,
      college: String(college || '').trim().slice(0, 150),
      hostelTower: String(hostelTower || '').trim().slice(0, 100),
      roomNumber: String(roomNumber || '').trim().slice(0, 50),
      shopName: (finalRole === 'seller' ? String(shopName || '').trim() : '').slice(0, 150),
      shopOpen: false,
      profilePhoto: '',
      isApproved: finalRole === 'seller' ? false : true,
      sellerRequestPending: finalRole === 'seller' ? true : false,
      createdAt: Date.now()
    };

    await safeCreateUserRow(newUser);
    res.status(201).json({
      message: finalRole === 'seller'
        ? 'Seller account created! The Seller Dashboard will open after admin approval.'
        : 'Account created successfully! You can now log in.'
    });
  } catch (err) {
    console.error('Register Error:', err.message);
    res.status(500).json({ message: 'Registration failed.' });
  }
});

router.post('/forgot-password', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter your registered email address!' });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      return res.status(404).json({ message: 'No account found with this email!' });
    }

    if (isDesignatedAdmin(cleanEmail)) {
      return res.status(403).json({ message: 'Admin password reset via email is disabled for security.' });
    }

    const resetToken = jwt.sign(
      { id: getDocId(user), email: cleanEmail, purpose: 'password_reset' },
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
          <p>Click the button below to set a new password (this link is valid for 20 minutes):</p>
          <a href="${resetUrl}" style="display:inline-block;padding:12px 24px;background:#ea580c;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Reset Password</a>
          <p style="margin-top:16px;font-size:12px;color:#666;">Link: ${resetUrl}</p>
        </div>
      `
    });

    res.json({ message: `Password reset link has been sent to ${cleanEmail}!` });
  } catch (err) {
    console.error('Forgot Password Error:', err.message);
    res.status(500).json({ message: 'Failed to send password reset email.' });
  }
});

// Strict token-verified password reset (cannot reset without valid JWT secret)
router.post('/reset-password', async (req, res) => {
  try {
    const { secret, newPassword } = req.body;
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters long!' });
    }
    if (!secret) {
      return res.status(400).json({ message: 'Password reset token is missing!' });
    }

    let decoded;
    try {
      decoded = jwt.verify(String(secret), JWT_SECRET);
    } catch {
      return res.status(400).json({ message: 'Password reset link is invalid or has expired!' });
    }

    if (decoded?.purpose !== 'password_reset' || !decoded?.email) {
      return res.status(400).json({ message: 'Invalid password reset token.' });
    }

    const targetEmail = validateEmail(decoded.email);
    if (!targetEmail) {
      return res.status(400).json({ message: 'Invalid email in reset token.' });
    }

    if (isDesignatedAdmin(targetEmail)) {
      return res.status(403).json({ message: 'Admin password reset via token is not allowed.' });
    }

    const user = await findUserByEmail(targetEmail);
    if (!user || (decoded?.id && getDocId(user) !== String(decoded.id))) {
      return res.status(404).json({ message: 'User not found!' });
    }

    const hashedPassword = await bcrypt.hash(String(newPassword), 10);
    await safeUpdateUserRow(getDocId(user), {
      password: hashedPassword,
      passwordSetByUser: true,
      isEmailVerified: true
    });

    res.json({ message: 'Password reset successfully! Please log in with your new password.' });
  } catch (err) {
    console.error('Reset Password Error:', err.message);
    res.status(500).json({ message: 'Password reset failed.' });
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
    if (!targetUser) return res.status(404).json({ message: 'User not found.' });

    verifiedEmailsSet.add(requestedEmail);
    await safeUpdateUserRow(getDocId(targetUser), { isEmailVerified: true });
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

    if (isDesignatedAdmin(cleanEmail)) {
      return res.status(403).json({ message: 'Admin password reset via token is not allowed.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(secret, JWT_SECRET);
    } catch {
      return res.status(400).json({ message: 'Password reset link is invalid or has expired!' });
    }

    if (
      decoded?.purpose !== 'password_reset' ||
      String(decoded?.email || '').trim().toLowerCase() !== cleanEmail
    ) {
      return res.status(400).json({ message: 'Invalid password reset token.' });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user || (decoded?.id && getDocId(user) !== String(decoded.id))) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await safeUpdateUserRow(getDocId(user), {
      password: hashedPassword,
      passwordSetByUser: true,
      isEmailVerified: true
    });
    return res.json({ message: 'Password updated!' });
  } catch (err) {
    console.error('Sync Password Reset Error:', err.message);
    return res.status(500).json({ message: 'Password sync failed.' });
  }
});

// Sync password after Appwrite native recovery link (verified via Appwrite session JWT)
router.post('/sync-appwrite-password', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    const appwriteJwt = String(req.body.appwriteJwt || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!cleanEmail || !appwriteJwt || newPassword.length < 6 || newPassword.length > 100) {
      return res.status(400).json({ message: 'Valid email, session token, and min 6 char password required.' });
    }

    if (isDesignatedAdmin(cleanEmail)) {
      return res.status(403).json({ message: 'Admin password reset via token is not allowed.' });
    }

    const endpoint = process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1';
    const projectId = process.env.APPWRITE_PROJECT_ID || '';
    const verifyRes = await fetch(`${endpoint}/account`, {
      headers: {
        'X-Appwrite-Project': projectId,
        'X-Appwrite-JWT': appwriteJwt
      }
    });

    if (!verifyRes.ok) {
      return res.status(401).json({ message: 'Appwrite session verification failed.' });
    }

    const verifiedAccount = await verifyRes.json();
    if (validateEmail(verifiedAccount?.email) !== cleanEmail) {
      return res.status(403).json({ message: 'Email mismatch with verified session.' });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await safeUpdateUserRow(getDocId(user), {
      password: hashedPassword,
      passwordSetByUser: true,
      isEmailVerified: true
    });

    return res.json({ message: 'Password synced with backend!' });
  } catch (err) {
    console.error('Sync Appwrite Password Error:', err.message);
    return res.status(500).json({ message: 'Password sync failed.' });
  }
});

// Login with specific error feedback for unregistered email, Google-only account, or wrong password
router.post('/login', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    const password = String(req.body.password || '');

    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter a valid email address!' });
    }
    if (!password) {
      return res.status(400).json({ message: 'Please enter your password!' });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      return res.status(404).json({ message: 'No account found with this email. Please sign up first!' });
    }

    if (String(user.authProvider || '').includes('google') && user.passwordSetByUser === false) {
      return res.status(400).json({
        message: 'This account uses Google Sign-In. Click "Continue with Google" or reset your password first.'
      });
    }

    const isMatch = await bcrypt.compare(password, String(user.password || ''));
    if (!isMatch) {
      return res.status(401).json({ message: 'Incorrect password! Please check your password and try again.' });
    }

    const role = resolveRoleForUser(user, user.role, true);

    if (role === 'admin' && ADMIN_MASTER_KEY && !verifyAdminMasterKey(req)) {
      return res.status(403).json({
        message: 'Strict admin verification failed: valid Admin Master Key required.'
      });
    }

    const userId = getDocId(user);
    const token = jwt.sign({ id: userId, role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: serializeUser(user, role)
    });
  } catch (err) {
    console.error('Login Error:', err.message);
    res.status(500).json({ message: 'Login error. Please try again.' });
  }
});

// Continue with Google: verifies Appwrite JWT on backend; never assigns 'admin' role
router.post('/google', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    const appwriteJwt = String(req.body.appwriteJwt || '').trim();

    if (!cleanEmail || !appwriteJwt) {
      return res.status(400).json({ message: 'Valid email and Appwrite session JWT required!' });
    }

    const endpoint = process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1';
    const projectId = process.env.APPWRITE_PROJECT_ID || '';
    const verifyRes = await fetch(`${endpoint}/account`, {
      headers: {
        'X-Appwrite-Project': projectId,
        'X-Appwrite-JWT': appwriteJwt
      }
    });

    if (!verifyRes.ok) {
      return res.status(401).json({ message: 'Google session verification failed.' });
    }

    const verifiedAccount = await verifyRes.json();
    if (validateEmail(verifiedAccount?.email) !== cleanEmail) {
      return res.status(403).json({ message: 'Email mismatch with verified Google account.' });
    }

    let user = await findUserByEmail(cleanEmail);
    if (!user) {
      const randomPass = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);
      const newUser = {
        name: String(verifiedAccount.name || req.body.name || cleanEmail.split('@')[0]).trim().slice(0, 150),
        email: cleanEmail,
        password: randomPass,
        phone: '',
        whatsappNumber: '',
        authProvider: 'google',
        passwordSetByUser: false,
        isEmailVerified: true,
        role: DEFAULT_USER_ROLE,
        college: String(req.body.college || '').trim().slice(0, 150),
        hostelTower: '',
        roomNumber: '',
        shopName: '',
        shopOpen: false,
        profilePhoto: '',
        isApproved: true,
        sellerRequestPending: false,
        createdAt: Date.now()
      };
      user = await safeCreateUserRow(newUser);
    }

    const resolved = resolveRoleForUser(user, user.role, true);
    const finalRole = resolved === 'admin' ? DEFAULT_USER_ROLE : resolved;
    const userId = getDocId(user);
    const token = jwt.sign({ id: userId, role: finalRole }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: serializeUser(user, finalRole)
    });
  } catch (err) {
    console.error('Google Login Error:', err?.message || err);
    res.status(500).json({ message: 'Google login error.' });
  }
});

router.put('/profile/:id', authenticate, async (req, res) => {
  try {
    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found.' });

    const targetId = getDocId(existing);
    const callerRole = String(req.auth?.role || '').trim().toLowerCase();
    if (String(req.auth?.id) !== targetId && callerRole !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: cannot update another user profile.' });
    }

    const updates = {};
    if (req.body.name !== undefined) {
      const cleanName = String(req.body.name || '').trim().slice(0, 150);
      if (!cleanName) return res.status(400).json({ message: 'Name cannot be empty.' });
      updates.name = cleanName;
    }
    if (req.body.phone !== undefined) {
      const rawPhone = String(req.body.phone || '').trim();
      if (rawPhone) {
        const p = normalizePhone(rawPhone);
        if (!p) {
          return res.status(400).json({ message: 'Please enter a valid 10-digit Indian mobile number.' });
        }
        updates.phone = p;
        updates.whatsappNumber = p;
      } else {
        updates.phone = '';
        updates.whatsappNumber = '';
      }
    }
    if (req.body.college !== undefined) updates.college = String(req.body.college).trim().slice(0, 150);
    if (req.body.hostelTower !== undefined) updates.hostelTower = String(req.body.hostelTower).trim().slice(0, 100);
    if (req.body.roomNumber !== undefined) updates.roomNumber = String(req.body.roomNumber).trim().slice(0, 50);
    if (req.body.shopName !== undefined) updates.shopName = String(req.body.shopName).trim().slice(0, 150);
    if (req.body.shopOpen !== undefined) {
      const existingRole = resolveRoleForUser(existing, existing.role, true);
      if (existingRole === 'seller' || callerRole === 'admin') {
        updates.shopOpen = typeof req.body.shopOpen === 'boolean'
          ? req.body.shopOpen
          : String(req.body.shopOpen).toLowerCase() === 'true';
      }
    }

    const rawHolder = req.body.sellerUpiHolderName ?? req.body.upiHolderName;
    if (rawHolder !== undefined) {
      const cleanHolder = String(rawHolder || '').trim().slice(0, 120);
      updates.sellerUpiHolderName = cleanHolder;
      updates.upiHolderName = cleanHolder;
    }

    const rawUpi = req.body.sellerUpiId ?? req.body.upiId;
    if (rawUpi !== undefined) {
      const cleanUpi = normalizeUpiId(rawUpi);
      if (String(rawUpi || '').trim() && !cleanUpi) {
        return res.status(400).json({ message: 'please enter correct upi' });
      }
      updates.sellerUpiId = cleanUpi;
      updates.upiId = cleanUpi;
    }

    if (req.body.profilePhoto !== undefined) {
      const photoVal = String(req.body.profilePhoto || '').trim();
      if (photoVal.length <= 2000) {
        updates.profilePhoto = photoVal;
      }
    }
    if (req.body.hasHumanFace !== undefined) {
      updates.hasHumanFace = Boolean(req.body.hasHumanFace);
    }

    let passwordUpdated = false;
    if (req.body.newPassword !== undefined && String(req.body.newPassword).length > 0) {
      if (isDesignatedAdmin(existing.email)) {
        return res.status(403).json({ message: 'Admin password cannot be changed from profile.' });
      }
      const rawNewPass = String(req.body.newPassword);
      if (rawNewPass.length < 6 || rawNewPass.length > 100) {
        return res.status(400).json({ message: 'Password must be between 6 and 100 characters.' });
      }
      updates.password = await bcrypt.hash(rawNewPass, 10);
      updates.passwordSetByUser = true;
      const prevProvider = String(existing.authProvider || 'email');
      if (!prevProvider.includes('email')) {
        updates.authProvider = `${prevProvider},email`;
      }
      passwordUpdated = true;
    }

    const updated = await safeUpdateUserRow(targetId, updates);
    if (updates.shopOpen !== undefined) {
      invalidateShopStateCache();
    }
    const role = resolveRoleForUser(updated, updated.role, true);
    const updatedProvider = String(updated.authProvider || 'email').toLowerCase();
    res.json({
      message: passwordUpdated
        ? 'Profile & password saved! You can now log in with your email and password too.'
        : 'Profile updated!',
      user: {
        ...serializeUser(updated, role),
        shopOpen: role === 'seller'
          ? (typeof updates.shopOpen === 'boolean' ? updates.shopOpen : Boolean(updated.shopOpen))
          : false,
        hasPassword: passwordUpdated
          ? true
          : Boolean(updated.passwordSetByUser === true || updatedProvider.includes('email') || !updatedProvider.includes('google')),
        profilePhoto: String(req.body.profilePhoto ?? updated.profilePhoto ?? ''),
        hasHumanFace: typeof updates.hasHumanFace === 'boolean' ? updates.hasHumanFace : Boolean(updated.hasHumanFace)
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
    if (!existing) return res.status(404).json({ message: 'User not found.' });

    const targetId = getDocId(existing);
    if (String(req.auth?.id) !== targetId && String(req.auth?.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Forbidden.' });
    }

    if (resolveRoleForUser(existing, existing.role, true) === 'admin') {
      return res.status(400).json({ message: 'Admin accounts cannot be converted into seller requests.' });
    }

    const shopName = String(req.body.shopName || '').trim();
    const phone = normalizePhone(req.body.phone || existing.phone);
    if (!shopName || !phone) {
      return res.status(400).json({ message: 'Shop Name and a valid 10-digit mobile number are required!' });
    }

    const reqUpdates = {
      role: DEFAULT_USER_ROLE,
      shopName: shopName.slice(0, 150),
      shopOpen: false,
      phone,
      whatsappNumber: phone,
      isApproved: false,
      sellerRequestPending: true,
      sellerRequestStatus: 'pending'
    };
    if (req.body.college) {
      reqUpdates.college = String(req.body.college).trim().slice(0, 150);
    }
    if (req.body.verificationPhoto) {
      const vp = String(req.body.verificationPhoto).trim();
      if (vp.length <= 2000) reqUpdates.verificationPhoto = vp;
    }
    if (req.body.isLiveCameraVerified !== undefined) {
      reqUpdates.hasHumanFace = Boolean(req.body.isLiveCameraVerified);
    }
    const updated = await safeUpdateUserRow(targetId, reqUpdates);

    res.json({
      message: 'Seller request submitted! You can continue as a normal customer until admin approval.',
      user: serializeUser(updated, DEFAULT_USER_ROLE)
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not submit seller request.' });
  }
});

router.get('/users', authenticate, async (req, res) => {
  try {
    if (String(req.auth.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Admin only' });
    }
    const users = await listRows(TABLES.users);
    res.json(
      users.map(u => serializeUser(u))
    );
  } catch (err) {
    res.status(500).json({ message: 'Could not load users.' });
  }
});

router.put('/approve-seller/:id', authenticate, async (req, res) => {
  try {
    if (String(req.auth.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Admin only' });
    }
    const user = await getRow(TABLES.users, req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    const targetId = getDocId(user);
    const nextStatus = typeof req.body.isApproved === 'boolean' ? req.body.isApproved : !user.isApproved;
    const updated = await safeUpdateUserRow(targetId, {
      role: 'seller',
      isApproved: nextStatus,
      sellerRequestPending: false,
      ...(nextStatus ? {} : { shopOpen: false })
    });
    res.json({
      message: nextStatus ? 'Seller approved!' : 'Seller suspended!',
      isApproved: nextStatus,
      user: serializeUser(updated, 'seller')
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not update seller status.' });
  }
});

// Admin can convert a seller back to normal customer (or set role)
router.put(['/set-role/:id', '/role/:id', '/users/:id/role'], authenticate, async (req, res) => {
  try {
    if (String(req.auth.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Admin only' });
    }
    const user = await getRow(TABLES.users, req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const targetId = getDocId(user);
    const requestedRole = String(req.body?.role || DEFAULT_USER_ROLE).trim().toLowerCase();
    const nextRole = [DEFAULT_USER_ROLE, 'seller', 'admin'].includes(requestedRole)
      ? requestedRole
      : DEFAULT_USER_ROLE;

    const roleUpdates = nextRole === DEFAULT_USER_ROLE
      ? {
          role: DEFAULT_USER_ROLE,
          shopOpen: false,
          isApproved: true,
          sellerRequestPending: false,
          sellerRequestStatus: 'none'
        }
      : nextRole === 'seller'
        ? {
            role: 'seller',
            isApproved: typeof req.body?.isApproved === 'boolean' ? req.body.isApproved : true,
            sellerRequestPending: false,
            sellerRequestStatus: 'approved',
            ...(req.body?.shopName ? { shopName: String(req.body.shopName).trim().slice(0, 150) } : {})
          }
        : {
            role: 'admin',
            shopOpen: false,
            isApproved: true,
            sellerRequestPending: false,
            sellerRequestStatus: 'none'
          };

    const updated = await safeUpdateUserRow(targetId, roleUpdates);
    invalidateShopStateCache();
    res.json({
      message: `User role updated to ${nextRole}.`,
      role: nextRole,
      user: serializeUser(updated, nextRole)
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not update role.' });
  }
});

module.exports = router;
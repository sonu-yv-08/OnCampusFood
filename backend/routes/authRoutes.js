const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { sdk, client, TABLES, listRows, getRow, createRow, updateRow } = require('../appwrite');
const appwriteUsersApi = new sdk.Users(client);
const { sendMail } = require('../mailer');
const { invalidateShopStateCache } = require('./foodRoutes');
const {
  COLLEGE_EMAIL_DOMAINS,
  getMatchingCollegesForEmail,
  isGmailEmail,
  canonicalizeCollegeName,
  resolveCollegeForUserRecord
} = require('../collegeMatcher');

const COLLEGE_APPROVAL_SHORT_MSG = 'Wait for admin confirmation of your college proof, or mail admin to get approval for shopping and selling products here.';
const ONLY_COLLEGE_OR_GMAIL_MSG = 'Only official college email IDs or @gmail.com addresses are accepted.';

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
  'collegeApproved',
  'collegeRequestPending',
  'collegeRequestStatus',
  'requestedCollege',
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

const consumedVerifyJtis = new Set();
const MAX_CONSUMED_VERIFY_JTIS = 10000;
const verifiedEmailsSet = new Set();
const VERIFY_RESEND_COOLDOWN_MS = 40 * 1000;
const lastVerifySentByEmail = new Map();
const MAX_VERIFY_COOLDOWN_ENTRIES = 10000;
let smtpBackoffUntil = 0;
const SMTP_BACKOFF_MS = 2 * 60 * 1000;

function recordVerifyEmailSent(cleanEmail, now = Date.now()) {
  lastVerifySentByEmail.set(cleanEmail, now);
  if (lastVerifySentByEmail.size > MAX_VERIFY_COOLDOWN_ENTRIES) {
    for (const [k, ts] of lastVerifySentByEmail.entries()) {
      if (now - ts >= VERIFY_RESEND_COOLDOWN_MS) lastVerifySentByEmail.delete(k);
    }
    if (lastVerifySentByEmail.size > MAX_VERIFY_COOLDOWN_ENTRIES) {
      const oldest = lastVerifySentByEmail.keys().next().value;
      if (oldest) lastVerifySentByEmail.delete(oldest);
    }
  }
}

function isSmtpNetworkFailure(err) {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    ['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNRESET', 'ECONNREFUSED', 'EDNS'].includes(code) ||
    msg.includes('timed out') ||
    msg.includes('smtp configuration is missing')
  );
}

function markVerifyJtiConsumed(jti) {
  const clean = String(jti || '').trim();
  if (!clean) return;
  consumedVerifyJtis.add(clean);
  if (consumedVerifyJtis.size > MAX_CONSUMED_VERIFY_JTIS) {
    const oldest = consumedVerifyJtis.values().next().value;
    if (oldest) consumedVerifyJtis.delete(oldest);
  }
}

function verifyEmailProofJwt(proofToken, expectedEmail) {
  const cleanProof = String(proofToken || '').trim();
  const cleanExpected = validateEmail(expectedEmail);
  if (!cleanProof || !cleanExpected) return false;
  try {
    const decoded = jwt.verify(cleanProof, JWT_SECRET, { algorithms: ['HS256'] });
    return (
      decoded?.purpose === 'email_verified_proof' &&
      validateEmail(decoded?.email) === cleanExpected
    );
  } catch {
    return false;
  }
}

function getDocId(doc) {
  return String(doc?._id || doc?.$id || '').trim();
}

const BCRYPT_ROUNDS = 12;

const ALLOWED_EMAIL_HOSTS = new Set([
  'oncampusfood.me',
  'www.oncampusfood.me',
  'oncampusfood.onrender.com',
  'localhost',
  '127.0.0.1'
]);
for (const rawOrigin of String(process.env.ALLOWED_ORIGINS || '').split(',')) {
  try {
    const parsed = new URL(rawOrigin.trim());
    if (parsed.hostname) ALLOWED_EMAIL_HOSTS.add(parsed.hostname.toLowerCase());
  } catch {}
}

function escapeEmailHtml(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidRowId(id) {
  const clean = String(id || '').trim();
  return clean.length > 0 && clean.length <= 64 && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(clean);
}

function isSafePhotoValue(val) {
  const clean = String(val || '').trim();
  if (!clean) return true;
  if (clean.length > 2000) return false;
  if (clean.startsWith('/') && !clean.startsWith('//')) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getBaseUrl(req) {
  if (process.env.FRONTEND_URL) {
    try {
      const parsed = new URL(process.env.FRONTEND_URL.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {}
  }
  const rawHost = String(req.get('host') || '').trim();
  const hostOnly = rawHost.split(':')[0].toLowerCase();
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim().toLowerCase();
  const safeProto = rawProto === 'http' ? 'http' : 'https';
  if (hostOnly && ALLOWED_EMAIL_HOSTS.has(hostOnly) && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
    return `${safeProto}://${rawHost}`;
  }
  return 'https://oncampusfood.me';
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
  const isAdminUser = role === 'admin';
  const emailCollege = resolveCollegeForUserRecord(user.email, user.college, user);
  const resolvedCollege = isAdminUser
    ? String(user.college || '').trim()
    : (emailCollege.locked ? emailCollege.college : (emailCollege.collegeApproved ? String(user.college || '').trim() : ''));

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
    college: resolvedCollege,
    collegeLocked: !isAdminUser && emailCollege.locked,
    collegeApproved: isAdminUser ? true : Boolean(emailCollege.collegeApproved),
    collegeApprovedByAdmin: !isAdminUser && Boolean(emailCollege.approvedByAdmin),
    collegeRequestPending: !isAdminUser && Boolean(emailCollege.collegeRequestPending),
    collegeRequestStatus: isAdminUser ? 'approved' : emailCollege.collegeRequestStatus,
    requestedCollege: !isAdminUser ? String(emailCollege.requestedCollege || '') : '',
    detectedCollege: !isAdminUser ? emailCollege.detectedCollege : '',
    allowedColleges: isAdminUser ? null : emailCollege.allowedColleges,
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

function getPasswordFingerprint(passwordHash) {
  return crypto.createHash('sha256').update(String(passwordHash || '')).digest('hex').slice(0, 16);
}

async function isEmailVerifiedInAppwrite(cleanEmail) {
  try {
    if (!process.env.APPWRITE_PROJECT_ID || !process.env.APPWRITE_API_KEY) return false;
    const listRes = await appwriteUsersApi.list({
      queries: [sdk.Query.equal('email', cleanEmail), sdk.Query.limit(5)]
    });
    const matched = (listRes?.users || []).find(
      u => validateEmail(u?.email) === cleanEmail && u?.emailVerification === true
    );
    if (matched) {
      verifiedEmailsSet.add(cleanEmail);
      return true;
    }
  } catch (awErr) {
    console.warn('Appwrite Users verification check skipped:', awErr?.message || awErr);
  }
  return false;
}

function inspectEmailVerifyToken(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token) return { status: 'invalid', email: '', jti: '' };
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const email = validateEmail(decoded?.email);
    const jti = String(decoded?.jti || '').trim();
    if (decoded?.purpose !== 'email_verify' || !email || !jti) {
      return { status: 'invalid', email: '', jti: '' };
    }
    if (consumedVerifyJtis.has(jti)) {
      return { status: 'already_used', email, jti };
    }
    return { status: 'valid', email, jti };
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      let email = '';
      try {
        const payload = jwt.decode(token);
        email = validateEmail(payload?.email) || '';
      } catch {}
      return { status: 'expired', email, jti: '' };
    }
    return { status: 'invalid', email: '', jti: '' };
  }
}

function buildVerifyConfirmPageHtml({ token, email }) {
  const safeToken = escapeEmailHtml(token);
  const safeEmail = escapeEmailHtml(email);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Confirm Email — OnCampusFood</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; background: #FAF7F2; color: #1C1714; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    .card { width: 100%; max-width: 420px; background: #FFFFFF; border: 1px solid #E6DED4; border-radius: 16px; padding: 28px 24px; text-align: center; box-sizing: border-box; }
    h1 { margin: 0 0 8px; font-size: 1.35rem; color: #1C1714; }
    p { margin: 0 0 18px; font-size: 0.92rem; line-height: 1.5; color: #5D534B; }
    .email { display: inline-block; padding: 6px 12px; margin-bottom: 18px; border-radius: 8px; background: #FAF7F2; border: 1px solid #E6DED4; font-weight: 700; font-size: 0.88rem; word-break: break-all; }
    button { width: 100%; padding: 13px 18px; border: none; border-radius: 10px; background: #E8481D; color: #FFFFFF; font-size: 0.98rem; font-weight: 700; cursor: pointer; }
    button:active { opacity: 0.9; }
    .note { margin: 14px 0 0; font-size: 0.78rem; color: #7C7168; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Confirm Your Email</h1>
    <p>Tap the button below to verify your email for OnCampusFood:</p>
    <div class="email">${safeEmail}</div>
    <form method="POST" action="/api/auth/verify-email-link" onsubmit="var b=this.querySelector('button');if(b){b.disabled=true;b.textContent='Verifying...';}">
      <input type="hidden" name="token" value="${safeToken}" />
      <button type="submit">Verify My Email</button>
    </form>
    <p class="note">Valid for 60 minutes · Single-use link</p>
  </div>
</body>
</html>`;
}

function authenticate(req, res, next) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Login required.' });
  }
  try {
    req.auth = jwt.verify(header.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
    next();
  } catch {
    return res.status(401).json({ message: 'Session expired. Please login again.' });
  }
}

async function getVerifiedCaller(req) {
  if (!isValidRowId(req.auth?.id)) return null;
  const user = await getRow(TABLES.users, req.auth.id);
  if (!user) return null;
  const email = validateEmail(user.email);
  const isAdmin = Boolean(email && isDesignatedAdmin(email) && String(req.auth?.role || '').toLowerCase() === 'admin');
  return { user, id: getDocId(user), isAdmin };
}

router.get('/me', authenticate, async (req, res) => {
  try {
    let user = await getRow(TABLES.users, req.auth.id);
    if (!user) {
      return res.status(401).json({ message: 'Session expired. Please login again.' });
    }
    const role = resolveRoleForUser(user, user.role, true);
    if (role !== 'admin') {
      const emailCollege = resolveCollegeForUserRecord(user.email, user.college, user);
      if (emailCollege.locked && !emailCollege.approvedByAdmin && String(user.college || '').trim() !== emailCollege.college) {
        try {
          user = await safeUpdateUserRow(getDocId(user), { college: emailCollege.college });
        } catch (syncErr) {
          console.warn('Auto-sync college on /me skipped:', syncErr?.message || syncErr);
          user = { ...user, college: emailCollege.college };
        }
      }
    }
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

function isAllowedSignupEmail(email) {
  return Boolean(
    isDesignatedAdmin(email) ||
    getMatchingCollegesForEmail(email).length > 0 ||
    isGmailEmail(email)
  );
}

router.post('/send-verification', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Please enter a valid email address!' });
    }
    if (!isAllowedSignupEmail(cleanEmail)) {
      return res.status(400).json({ message: ONLY_COLLEGE_OR_GMAIL_MSG });
    }

    const existing = await findUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({ message: 'This email is already registered! Please log in.' });
    }

    const lastSentAt = lastVerifySentByEmail.get(cleanEmail) || 0;
    const elapsedMs = Date.now() - lastSentAt;
    if (lastSentAt > 0 && elapsedMs < VERIFY_RESEND_COOLDOWN_MS) {
      const retryAfterSec = Math.max(1, Math.ceil((VERIFY_RESEND_COOLDOWN_MS - elapsedMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        code: 'VERIFY_RESEND_COOLDOWN',
        retryAfterSec,
        cooldownSeconds: Math.ceil(VERIFY_RESEND_COOLDOWN_MS / 1000),
        message: `Please wait ${retryAfterSec}s before sending another verification link.`
      });
    }

    const jti = crypto.randomBytes(16).toString('hex');
    const token = jwt.sign(
      {
        purpose: 'email_verify',
        email: cleanEmail,
        jti
      },
      JWT_SECRET,
      { expiresIn: '60m', algorithm: 'HS256' }
    );

    const verifyUrl = `${getBaseUrl(req)}/api/auth/verify-email-link?token=${encodeURIComponent(token)}`;
    const safeVerifyUrl = escapeEmailHtml(verifyUrl);

    if (Date.now() < smtpBackoffUntil) {
      return res.status(503).json({
        message: 'Email relay is temporarily slow. Switching to fast backup verification...'
      });
    }

    await sendMail({
      to: cleanEmail,
      subject: 'Verify your Email - OnCampusFood',
      html: `
        <div style="font-family:sans-serif;max-width:500px;margin:auto;padding:20px;border:1px solid #eee;border-radius:10px;">
          <h2 style="color:#ea580c;">OnCampusFood Email Verification</h2>
          <p>Click the button below to verify your email address (valid for 60 minutes, single-use link):</p>
          <a href="${safeVerifyUrl}" style="display:inline-block;padding:12px 24px;background:#ea580c;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Verify My Email</a>
          <p style="margin-top:16px;font-size:12px;color:#666;">If you requested a new link, please use the newest email only.</p>
          <p style="margin-top:8px;font-size:12px;color:#666;word-break:break-all;">Link: ${safeVerifyUrl}</p>
        </div>
      `
    });
    smtpBackoffUntil = 0;
    recordVerifyEmailSent(cleanEmail);

    res.json({
      message: `Verification link has been sent to ${cleanEmail}! Valid for 60 minutes.`,
      emailVerified: false,
      cooldownSeconds: Math.ceil(VERIFY_RESEND_COOLDOWN_MS / 1000)
    });
  } catch (err) {
    if (isSmtpNetworkFailure(err)) {
      smtpBackoffUntil = Date.now() + SMTP_BACKOFF_MS;
    }
    console.error('Send Verification Error:', err.message);
    res.status(isSmtpNetworkFailure(err) ? 503 : 500).json({ message: 'Failed to send verification email.' });
  }
});

// GET never consumes the token so email security scanners / prefetch bots cannot burn it
router.get('/verify-email-link', async (req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const token = String(req.query.token || '').trim();
    const check = inspectEmailVerifyToken(token);

    if (check.status === 'invalid') {
      return res.redirect('/index.html?verifyError=invalid_link');
    }
    if (check.status === 'expired') {
      const em = check.email ? `&email=${encodeURIComponent(check.email)}` : '';
      return res.redirect(`/index.html?verifyError=expired${em}`);
    }
    if (check.status === 'already_used') {
      return res.redirect(`/index.html?verifyError=already_used&email=${encodeURIComponent(check.email)}`);
    }

    const existing = await findUserByEmail(check.email).catch(() => null);
    if (existing && existing.isEmailVerified) {
      return res.redirect(`/index.html?verifyError=already_used&email=${encodeURIComponent(check.email)}`);
    }

    return res.status(200).type('html').send(buildVerifyConfirmPageHtml({ token, email: check.email }));
  } catch (err) {
    console.error('Verify Link GET Error:', err.message);
    return res.redirect('/index.html?verifyError=server');
  }
});

// POST consumes the single-use token and mints a stateless signed proof surviving restarts
router.post('/verify-email-link', async (req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const token = String(req.body?.token || req.query.token || '').trim();
    const check = inspectEmailVerifyToken(token);

    if (check.status === 'invalid') {
      return res.redirect('/index.html?verifyError=invalid_link');
    }
    if (check.status === 'expired') {
      const em = check.email ? `&email=${encodeURIComponent(check.email)}` : '';
      return res.redirect(`/index.html?verifyError=expired${em}`);
    }
    if (check.status === 'already_used') {
      return res.redirect(`/index.html?verifyError=already_used&email=${encodeURIComponent(check.email)}`);
    }

    const targetEmail = check.email;
    markVerifyJtiConsumed(check.jti);
    verifiedEmailsSet.add(targetEmail);

    const existing = await findUserByEmail(targetEmail).catch(() => null);
    if (existing) {
      await safeUpdateUserRow(getDocId(existing), { isEmailVerified: true });
    }

    const proof = jwt.sign(
      { purpose: 'email_verified_proof', email: targetEmail },
      JWT_SECRET,
      { expiresIn: '60m', algorithm: 'HS256' }
    );

    return res.redirect(
      `/index.html?verifyEmail=1&email=${encodeURIComponent(targetEmail)}&verified=true&proof=${encodeURIComponent(proof)}`
    );
  } catch (err) {
    console.error('Verify Link POST Error:', err.message);
    return res.redirect('/index.html?verifyError=server');
  }
});

router.post('/confirm-appwrite-email-verified', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body?.email);
    const appwriteJwt = String(req.body?.appwriteJwt || '').trim();
    if (!cleanEmail || !appwriteJwt) {
      return res.status(400).json({ emailVerified: false, message: 'Valid email and Appwrite session JWT required.' });
    }

    const endpoint = String(process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1').trim();
    const projectId = String(process.env.APPWRITE_PROJECT_ID || '').trim();
    const verifyRes = await fetch(`${endpoint}/account`, {
      headers: {
        'X-Appwrite-Project': projectId,
        'X-Appwrite-JWT': appwriteJwt
      }
    });

    if (!verifyRes.ok) {
      return res.status(401).json({ emailVerified: false, message: 'Could not verify Appwrite email session.' });
    }

    const verifiedAccount = await verifyRes.json();
    const accountEmail = validateEmail(verifiedAccount?.email);
    if (accountEmail !== cleanEmail) {
      return res.status(403).json({ emailVerified: false, message: 'Email mismatch with verified session.' });
    }

    if (verifiedAccount?.emailVerification !== true) {
      return res.status(400).json({ emailVerified: false, message: 'Email is not marked verified yet.' });
    }

    verifiedEmailsSet.add(cleanEmail);
    try {
      const existing = await findUserByEmail(cleanEmail);
      if (existing && !existing.isEmailVerified) {
        await safeUpdateUserRow(getDocId(existing), { isEmailVerified: true });
      }
    } catch {}

    return res.json({
      emailVerified: true,
      email: cleanEmail,
      uid: String(verifiedAccount?.$id || '')
    });
  } catch (err) {
    console.error('Confirm Appwrite Email Verified Error:', err.message);
    return res.status(500).json({ emailVerified: false, message: 'Could not confirm email verification.' });
  }
});

router.post('/check-verification', async (req, res) => {
  try {
    const cleanEmail = validateEmail(req.body.email);
    if (!cleanEmail) return res.json({ emailVerified: false });

    if (verifiedEmailsSet.has(cleanEmail)) {
      return res.json({ emailVerified: true, email: cleanEmail });
    }

    const providedProof = String(req.body?.verificationProof || '').trim();
    if (providedProof && verifyEmailProofJwt(providedProof, cleanEmail)) {
      verifiedEmailsSet.add(cleanEmail);
      return res.json({ emailVerified: true, email: cleanEmail, verificationProof: providedProof });
    }

    const existing = await findUserByEmail(cleanEmail).catch(() => null);
    if (existing && existing.isEmailVerified) {
      verifiedEmailsSet.add(cleanEmail);
      return res.json({ emailVerified: true, email: cleanEmail });
    }

    // Check Appwrite Auth directly so verification done on another device (phone -> laptop) is detected
    try {
      if (process.env.APPWRITE_PROJECT_ID && process.env.APPWRITE_API_KEY) {
        const listRes = await appwriteUsersApi.list({
          queries: [sdk.Query.equal('email', cleanEmail), sdk.Query.limit(5)]
        });
        const matched = (listRes?.users || []).find(
          u => validateEmail(u?.email) === cleanEmail && u?.emailVerification === true
        );
        if (matched) {
          verifiedEmailsSet.add(cleanEmail);
          return res.json({ emailVerified: true, email: cleanEmail, uid: String(matched.$id || '') });
        }
      }
    } catch (awErr) {
      console.warn('Appwrite Users verification check skipped:', awErr?.message || awErr);
    }

    res.json({ emailVerified: false });
  } catch {
    res.json({ emailVerified: false });
  }
});

function checkSellerCollegeEmailDomain(email, college) {
  const matching = getMatchingCollegesForEmail(email);
  if (!matching.length) {
    return {
      ok: false,
      message: 'Only official college email IDs can register as a seller or choose a college. Normal email accounts (like Gmail/Yahoo) are not allowed.'
    };
  }
  if (matching.length === 1) {
    return { ok: true, college: matching[0], matching };
  }
  const cleanCollege = String(college || '').trim();
  if (!cleanCollege) {
    return {
      ok: false,
      message: `Please select your college matching your email domain (${matching.join(' or ')}).`
    };
  }
  const canonical = matching.find(c => c.toLowerCase() === cleanCollege.toLowerCase());
  if (!canonical) {
    return {
      ok: false,
      message: `Your email ID only allows: ${matching.join(' or ')}. You cannot select ${cleanCollege}.`
    };
  }
  return { ok: true, college: canonical, matching };
}

function checkCollegeEmailDomain(email, college) {
  const matching = getMatchingCollegesForEmail(email);
  if (matching.length === 1) {
    return { ok: true, college: matching[0], locked: true };
  }
  const cleanCollege = String(college || '').trim();
  if (matching.length > 1) {
    if (!cleanCollege) return { ok: true, college: '', locked: false };
    const canonical = matching.find(c => c.toLowerCase() === cleanCollege.toLowerCase());
    if (!canonical) {
      return {
        ok: false,
        message: `Your email ID only allows: ${matching.join(' or ')}.`
      };
    }
    return { ok: true, college: canonical, locked: false };
  }
  const allowed = COLLEGE_EMAIL_DOMAINS[cleanCollege];
  if (!allowed || !allowed.length) return { ok: true, college: cleanCollege, locked: false };
  const cleanEmail = String(email || '').trim().toLowerCase();
  const atIdx = cleanEmail.lastIndexOf('@');
  const domain = atIdx === -1 ? '' : cleanEmail.slice(atIdx + 1);
  const ok = Boolean(domain) && allowed.some(d => domain === d || domain.endsWith('.' + d));
  if (!ok) {
    const hint = allowed.map(d => '@' + d).join(' or ');
    return {
      ok: false,
      message: `For ${cleanCollege}, please use your official college email (${hint}).`
    };
  }
  return { ok: true, college: cleanCollege, locked: false };
}

// Signup Form: never allows self-assigning 'admin'; defaults to 'customer'
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, phone, role, college, hostelTower, roomNumber, shopName } = req.body;

    const cleanEmail = validateEmail(email);
    if (!cleanEmail) return res.status(400).json({ message: 'Please enter a valid email address!' });
    if (!isAllowedSignupEmail(cleanEmail)) {
      return res.status(400).json({ message: ONLY_COLLEGE_OR_GMAIL_MSG });
    }
    const emailMatches = getMatchingCollegesForEmail(cleanEmail);
    const isGmailNonCollege = !isDesignatedAdmin(cleanEmail) && !emailMatches.length && isGmailEmail(cleanEmail);
    let domainCheck = { ok: true, college: '', locked: false };
    if (!isGmailNonCollege) {
      domainCheck = checkCollegeEmailDomain(cleanEmail, college);
      if (!domainCheck.ok) return res.status(400).json({ message: domainCheck.message });
    }
    if (!String(name || '').trim()) return res.status(400).json({ message: 'Full Name is required!' });

    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) return res.status(400).json({ message: 'Please enter a valid 10-digit Indian mobile number!' });
    const rawPassword = String(password || '');
    if (rawPassword.length < 6 || rawPassword.length > 72) {
      return res.status(400).json({ message: 'Password must be between 6 and 72 characters long!' });
    }

    const existingUser = await findUserByEmail(cleanEmail);
    if (existingUser) {
      return res.status(409).json({ message: 'This email is already registered! Please log in.' });
    }

    let isVerified = verifiedEmailsSet.has(cleanEmail);
    if (!isVerified && req.body.verificationProof && verifyEmailProofJwt(req.body.verificationProof, cleanEmail)) {
      isVerified = true;
      verifiedEmailsSet.add(cleanEmail);
    }
    if (!isVerified) {
      isVerified = await isEmailVerifiedInAppwrite(cleanEmail);
    }
    if (!isVerified) {
      return res.status(400).json({ message: 'Please verify your email address before creating your account.' });
    }

    const requestedRole = String(role || DEFAULT_USER_ROLE).trim().toLowerCase();
    const finalRole = requestedRole === 'seller' ? 'seller' : DEFAULT_USER_ROLE;

    let finalCollege = String(domainCheck.college || college || '').trim().slice(0, 150);
    let requestedCollege = '';
    let collegeRequestPending = false;
    let collegeRequestStatus = 'none';
    let collegeApproved = false;
    if (isGmailNonCollege) {
      if (finalRole === 'seller') {
        return res.status(400).json({
          message: COLLEGE_APPROVAL_SHORT_MSG
        });
      }
      finalCollege = '';
      requestedCollege = canonicalizeCollegeName(college);
      if (requestedCollege) {
        collegeRequestPending = true;
        collegeRequestStatus = 'pending';
      }
    } else if (finalRole === 'seller') {
      const sellerDomainCheck = checkSellerCollegeEmailDomain(cleanEmail, finalCollege);
      if (!sellerDomainCheck.ok) {
        return res.status(400).json({ message: sellerDomainCheck.message });
      }
      finalCollege = sellerDomainCheck.college.slice(0, 150);
      collegeApproved = true;
    } else if (domainCheck.locked && domainCheck.college) {
      finalCollege = domainCheck.college.slice(0, 150);
      collegeApproved = true;
    } else if (emailMatches.length > 0) {
      collegeApproved = true;
    }

    const hashedPassword = await bcrypt.hash(rawPassword, BCRYPT_ROUNDS);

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
      college: finalCollege,
      collegeApproved,
      collegeRequestPending,
      collegeRequestStatus,
      requestedCollege,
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
      message: isGmailNonCollege && requestedCollege
        ? `Account created! ${COLLEGE_APPROVAL_SHORT_MSG}`
        : (finalRole === 'seller'
          ? 'Seller account created! The Seller Dashboard will open after admin approval.'
          : 'Account created successfully! You can now log in.')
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
      {
        id: getDocId(user),
        email: cleanEmail,
        purpose: 'password_reset',
        pwv: getPasswordFingerprint(user.password)
      },
      JWT_SECRET,
      { expiresIn: '20m', algorithm: 'HS256' }
    );

    const resetUrl = `${getBaseUrl(req)}/index.html?resetPassword=1&secret=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(cleanEmail)}`;
    const safeResetUrl = escapeEmailHtml(resetUrl);

    if (Date.now() < smtpBackoffUntil) {
      return res.status(503).json({
        message: 'Email relay is temporarily slow. Switching to backup reset link...'
      });
    }

    await sendMail({
      to: cleanEmail,
      subject: 'Reset Your Password - OnCampusFood',
      html: `
        <div style="font-family:sans-serif;max-width:500px;margin:auto;padding:20px;border:1px solid #eee;border-radius:10px;">
          <h2 style="color:#ea580c;">Password Reset Request</h2>
          <p>Click the button below to set a new password (this link is valid for 20 minutes):</p>
          <a href="${safeResetUrl}" style="display:inline-block;padding:12px 24px;background:#ea580c;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Reset Password</a>
          <p style="margin-top:16px;font-size:12px;color:#666;">Link: ${safeResetUrl}</p>
        </div>
      `
    });
    smtpBackoffUntil = 0;

    res.json({ message: `Password reset link has been sent to ${cleanEmail}!` });
  } catch (err) {
    if (isSmtpNetworkFailure(err)) {
      smtpBackoffUntil = Date.now() + SMTP_BACKOFF_MS;
    }
    console.error('Forgot Password Error:', err.message);
    res.status(isSmtpNetworkFailure(err) ? 503 : 500).json({ message: 'Failed to send password reset email.' });
  }
});

// Strict token-verified password reset (cannot reset without valid JWT secret)
router.post('/reset-password', async (req, res) => {
  try {
    const { secret, newPassword } = req.body;
    if (!newPassword || String(newPassword).length < 6 || String(newPassword).length > 72) {
      return res.status(400).json({ message: 'New password must be between 6 and 72 characters long!' });
    }
    if (!secret) {
      return res.status(400).json({ message: 'Password reset token is missing!' });
    }

    let decoded;
    try {
      decoded = jwt.verify(String(secret), JWT_SECRET, { algorithms: ['HS256'] });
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
    if (decoded?.pwv && decoded.pwv !== getPasswordFingerprint(user.password)) {
      return res.status(400).json({ message: 'Password reset link has already been used. Please request a new link.' });
    }

    const hashedPassword = await bcrypt.hash(String(newPassword), BCRYPT_ROUNDS);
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
    const verifiedCaller = await getVerifiedCaller(req);
    if (!verifiedCaller) return res.status(401).json({ message: 'User not found.' });
    const caller = verifiedCaller.user;

    const requestedEmail = validateEmail(req.body.email) || String(caller.email || '').trim().toLowerCase();
    if (requestedEmail !== String(caller.email || '').trim().toLowerCase() && !verifiedCaller.isAdmin) {
      return res.status(403).json({ message: 'Forbidden: cannot verify another user email.' });
    }

    const targetUser = await findUserByEmail(requestedEmail);
    if (!targetUser) return res.status(404).json({ message: 'User not found.' });

    let proofOk = verifiedCaller.isAdmin || verifiedEmailsSet.has(requestedEmail);
    if (!proofOk) {
      const appwriteJwt = String(req.body?.appwriteJwt || '').trim();
      if (appwriteJwt) {
        try {
          const endpoint = String(process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1').trim();
          const projectId = String(process.env.APPWRITE_PROJECT_ID || '').trim();
          const verifyRes = await fetch(`${endpoint}/account`, {
            headers: {
              'X-Appwrite-Project': projectId,
              'X-Appwrite-JWT': appwriteJwt
            }
          });
          if (verifyRes.ok) {
            const verifiedAccount = await verifyRes.json();
            if (
              validateEmail(verifiedAccount?.email) === requestedEmail &&
              verifiedAccount?.emailVerification === true
            ) {
              proofOk = true;
            }
          }
        } catch {}
      }
    }
    if (!proofOk) {
      proofOk = await isEmailVerifiedInAppwrite(requestedEmail);
    }
    if (!proofOk) {
      return res.status(400).json({ message: 'Email is not verified yet. Please click the verification link first.' });
    }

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

    if (!cleanEmail || !secret || newPassword.length < 6 || newPassword.length > 72) {
      return res.status(400).json({ message: 'Valid email, reset token, and 6-72 char password required.' });
    }

    if (isDesignatedAdmin(cleanEmail)) {
      return res.status(403).json({ message: 'Admin password reset via token is not allowed.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(secret, JWT_SECRET, { algorithms: ['HS256'] });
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
    if (decoded?.pwv && decoded.pwv !== getPasswordFingerprint(user.password)) {
      return res.status(400).json({ message: 'Password reset link has already been used. Please request a new link.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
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

    if (!cleanEmail || !appwriteJwt || newPassword.length < 6 || newPassword.length > 72) {
      return res.status(400).json({ message: 'Valid email, session token, and 6-72 char password required.' });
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

    const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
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
    if (!password || password.length > 128) {
      return res.status(400).json({ message: 'Please enter your password!' });
    }

    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      if (!isAllowedSignupEmail(cleanEmail)) {
        return res.status(400).json({ message: ONLY_COLLEGE_OR_GMAIL_MSG });
      }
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

    if (role === 'admin' && (ADMIN_MASTER_KEY || process.env.NODE_ENV === 'production') && !verifyAdminMasterKey(req)) {
      return res.status(403).json({
        message: 'Strict admin verification failed: valid Admin Master Key required.'
      });
    }

    const userId = getDocId(user);
    let currentUserRecord = user;
    if (role !== 'admin') {
      const emailCollege = resolveCollegeForUserRecord(cleanEmail, user.college, user);
      if (emailCollege.locked && !emailCollege.approvedByAdmin && String(user.college || '').trim() !== emailCollege.college) {
        try {
          currentUserRecord = await safeUpdateUserRow(userId, { college: emailCollege.college });
        } catch (syncErr) {
          console.warn('Auto-sync college on login skipped:', syncErr?.message || syncErr);
          currentUserRecord = { ...user, college: emailCollege.college };
        }
      }
    }
    const token = jwt.sign({ id: userId, role }, JWT_SECRET, { expiresIn: '7d', algorithm: 'HS256' });
    res.json({
      token,
      user: serializeUser(currentUserRecord, role)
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

    const emailCollege = resolveCollegeForUserRecord(cleanEmail, req.body.college);
    let user = await findUserByEmail(cleanEmail);
    if (!user) {
      if (!isAllowedSignupEmail(cleanEmail)) {
        return res.status(403).json({ message: ONLY_COLLEGE_OR_GMAIL_MSG });
      }
      const randomPass = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), BCRYPT_ROUNDS);
      const isOfficialEmail = emailCollege.allowedColleges.length > 0;
      const requestedCollege = !isOfficialEmail && !isDesignatedAdmin(cleanEmail)
        ? canonicalizeCollegeName(req.body.college)
        : '';
      const initialCollege = emailCollege.locked
        ? emailCollege.college
        : (emailCollege.allowedColleges.length > 1 ? emailCollege.college : '');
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
        college: initialCollege.slice(0, 150),
        collegeApproved: isOfficialEmail,
        collegeRequestPending: Boolean(requestedCollege),
        collegeRequestStatus: requestedCollege ? 'pending' : 'none',
        requestedCollege,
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
    const userCollegeInfo = resolveCollegeForUserRecord(cleanEmail, user.college, user);
    if (!isDesignatedAdmin(cleanEmail) && userCollegeInfo.locked && !userCollegeInfo.approvedByAdmin && String(user.college || '').trim() !== userCollegeInfo.college) {
      try {
        user = await safeUpdateUserRow(userId, { college: userCollegeInfo.college });
      } catch (syncErr) {
        console.warn('Auto-sync college on Google login skipped:', syncErr?.message || syncErr);
        user = { ...user, college: userCollegeInfo.college };
      }
    }
    const token = jwt.sign({ id: userId, role: finalRole }, JWT_SECRET, { expiresIn: '7d', algorithm: 'HS256' });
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
    if (!isValidRowId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    const verifiedCaller = await getVerifiedCaller(req);
    if (!verifiedCaller) return res.status(401).json({ message: 'Session expired. Please login again.' });

    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found.' });

    const targetId = getDocId(existing);
    const callerRole = verifiedCaller.isAdmin ? 'admin' : 'user';
    if (verifiedCaller.id !== targetId && !verifiedCaller.isAdmin) {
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
    const emailCollegeInfo = resolveCollegeForUserRecord(existing.email, existing.college, existing);
    let collegeRequestSubmitted = false;
    if (callerRole !== 'admin' && emailCollegeInfo.locked) {
      const submittedCollege = req.body.college !== undefined ? String(req.body.college || '').trim() : '';
      if (submittedCollege && submittedCollege.toLowerCase() !== emailCollegeInfo.college.toLowerCase()) {
        return res.status(403).json({
          message: emailCollegeInfo.approvedByAdmin
            ? `Your college is locked to your admin-approved campus (${emailCollegeInfo.college}) and cannot be changed.`
            : `Your college is automatically locked to ${emailCollegeInfo.college} based on your college email ID and cannot be changed.`
        });
      }
      if (String(existing.college || '').trim() !== emailCollegeInfo.college || req.body.college !== undefined) {
        updates.college = emailCollegeInfo.college.slice(0, 150);
      }
    } else if (req.body.college !== undefined) {
      const nextCollege = String(req.body.college).trim().slice(0, 150);
      const existingCollege = String(existing.college || '').trim();
      const isChangingCollege = nextCollege.toLowerCase() !== existingCollege.toLowerCase();
      if (callerRole !== 'admin') {
        const existingRole = resolveRoleForUser(existing, existing.role, true);
        if (!emailCollegeInfo.allowedColleges.length) {
          const reqCol = canonicalizeCollegeName(nextCollege);
          if (reqCol && reqCol.toLowerCase() !== String(existing.requestedCollege || '').trim().toLowerCase()) {
            updates.college = '';
            updates.collegeApproved = false;
            updates.collegeRequestPending = true;
            updates.collegeRequestStatus = 'pending';
            updates.requestedCollege = reqCol;
            collegeRequestSubmitted = true;
          } else if (reqCol && !emailCollegeInfo.collegeRequestPending && emailCollegeInfo.collegeRequestStatus === 'none') {
            updates.college = '';
            updates.collegeApproved = false;
            updates.collegeRequestPending = true;
            updates.collegeRequestStatus = 'pending';
            updates.requestedCollege = reqCol;
            collegeRequestSubmitted = true;
          }
        } else if (existingRole === 'seller' || isPendingSellerRecord(existing)) {
          const sellerDomainCheck = checkSellerCollegeEmailDomain(existing.email, nextCollege);
          if (!sellerDomainCheck.ok) {
            return res.status(403).json({ message: sellerDomainCheck.message });
          }
          if (existingCollege && isChangingCollege) {
            return res.status(403).json({
              message: `Your seller account is locked to your registered college (${existingCollege}).`
            });
          }
          updates.college = sellerDomainCheck.college.slice(0, 150);
        } else {
          if (isChangingCollege) {
            const domainCheck = checkCollegeEmailDomain(existing.email, nextCollege);
            if (!domainCheck.ok) {
              return res.status(400).json({ message: domainCheck.message });
            }
          }
          updates.college = nextCollege;
        }
      } else {
        updates.college = nextCollege;
      }
    }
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

    let photoNotPersisted = false;

    if (req.body.profilePhoto !== undefined) {
      const photoVal = String(req.body.profilePhoto || '').trim();
      if (photoVal.length <= 2000 && isSafePhotoValue(photoVal)) {
        updates.profilePhoto = photoVal;
      } else {
        photoNotPersisted = true;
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
      if (rawNewPass.length < 6 || rawNewPass.length > 72) {
        return res.status(400).json({ message: 'Password must be between 6 and 72 characters.' });
      }
      updates.password = await bcrypt.hash(rawNewPass, BCRYPT_ROUNDS);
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
      message: collegeRequestSubmitted
        ? COLLEGE_APPROVAL_SHORT_MSG
        : passwordUpdated
          ? 'Profile & password saved! You can now log in with your email and password too.'
          : (photoNotPersisted ? 'Profile saved, but photo was too large to store on server.' : 'Profile updated!'),
      collegeRequestSubmitted,
      photoSaved: !photoNotPersisted,
      user: {
        ...serializeUser(updated, role),
        shopOpen: role === 'seller'
          ? (typeof updates.shopOpen === 'boolean' ? updates.shopOpen : Boolean(updated.shopOpen))
          : false,
        hasPassword: passwordUpdated
          ? true
          : Boolean(updated.passwordSetByUser === true || updatedProvider.includes('email') || !updatedProvider.includes('google')),
        profilePhoto: String(updated.profilePhoto || ''),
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
    if (!isValidRowId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    const verifiedCaller = await getVerifiedCaller(req);
    if (!verifiedCaller) return res.status(401).json({ message: 'Session expired. Please login again.' });

    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found.' });

    const targetId = getDocId(existing);
    if (verifiedCaller.id !== targetId && !verifiedCaller.isAdmin) {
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
    const requestedCollege = String(req.body.college || existing.college || '').trim();
    if (!verifiedCaller.isAdmin) {
      const sellerEmailInfo = resolveCollegeForUserRecord(existing.email, existing.college, existing);
      if (sellerEmailInfo.locked) {
        const explicitReqCol = String(req.body.college || '').trim();
        if (explicitReqCol && explicitReqCol.toLowerCase() !== sellerEmailInfo.college.toLowerCase()) {
          return res.status(403).json({
            message: `Your college is locked to ${sellerEmailInfo.college}.`
          });
        }
        reqUpdates.college = sellerEmailInfo.college.slice(0, 150);
      } else if (sellerEmailInfo.allowedColleges.length > 1) {
        const sellerDomainCheck = checkSellerCollegeEmailDomain(existing.email, requestedCollege);
        if (!sellerDomainCheck.ok) {
          return res.status(403).json({ message: sellerDomainCheck.message });
        }
        reqUpdates.college = sellerDomainCheck.college.slice(0, 150);
      } else {
        return res.status(403).json({ message: COLLEGE_APPROVAL_SHORT_MSG });
      }
    } else if (req.body.college) {
      reqUpdates.college = String(req.body.college).trim().slice(0, 150);
    }
    if (req.body.verificationPhoto !== undefined) {
      const vp = String(req.body.verificationPhoto || '').trim();
      if (vp && vp.length <= 2000 && isSafePhotoValue(vp)) {
        reqUpdates.verificationPhoto = vp;
      } else if (!vp) {
        reqUpdates.verificationPhoto = '';
      }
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

// Non-college (@gmail.com) user submits a college approval request for admin review
router.post('/request-college/:id', authenticate, async (req, res) => {
  try {
    if (!isValidRowId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    const verifiedCaller = await getVerifiedCaller(req);
    if (!verifiedCaller) return res.status(401).json({ message: 'Session expired. Please login again.' });

    const existing = await getRow(TABLES.users, req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found.' });

    const targetId = getDocId(existing);
    if (verifiedCaller.id !== targetId && !verifiedCaller.isAdmin) {
      return res.status(403).json({ message: 'Forbidden.' });
    }
    if (resolveRoleForUser(existing, existing.role, true) === 'admin') {
      return res.status(400).json({ message: 'Admin accounts do not require college approval.' });
    }

    const emailCollegeInfo = resolveCollegeForUserRecord(existing.email, existing.college, existing);
    if (!verifiedCaller.isAdmin && (emailCollegeInfo.locked || emailCollegeInfo.allowedColleges.length > 0)) {
      return res.status(400).json({
        message: emailCollegeInfo.college
          ? `Your account is already verified and locked to ${emailCollegeInfo.college}.`
          : 'Official college email accounts do not need manual college approval.'
      });
    }

    const canonicalCollege = canonicalizeCollegeName(req.body.college);
    if (!canonicalCollege) {
      return res.status(400).json({ message: 'Please select a valid college from the list.' });
    }

    const updated = await safeUpdateUserRow(targetId, {
      college: '',
      collegeApproved: false,
      collegeRequestPending: true,
      collegeRequestStatus: 'pending',
      requestedCollege: canonicalCollege.slice(0, 150)
    });

    const role = resolveRoleForUser(updated, updated.role, true);
    res.json({
      message: COLLEGE_APPROVAL_SHORT_MSG,
      user: serializeUser(updated, role)
    });
  } catch (err) {
    console.error('Request College Error:', err?.message || err);
    res.status(500).json({ message: 'Could not submit college approval request.' });
  }
});

// Admin approves or rejects a @gmail.com user's college request
router.put('/approve-college/:id', authenticate, async (req, res) => {
  try {
    const verifiedCaller = await getVerifiedCaller(req);
    if (!verifiedCaller) return res.status(401).json({ message: 'Session expired. Please login again.' });
    if (!verifiedCaller.isAdmin) {
      return res.status(403).json({ message: 'Admin only' });
    }
    if (!isValidRowId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    const user = await getRow(TABLES.users, req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const targetId = getDocId(user);
    const action = String(req.body.action || (req.body.approved === false ? 'reject' : 'approve')).trim().toLowerCase();

    if (action === 'reject') {
      const updated = await safeUpdateUserRow(targetId, {
        college: '',
        collegeApproved: false,
        collegeRequestPending: false,
        collegeRequestStatus: 'rejected',
        requestedCollege: String(user.requestedCollege || req.body.college || '').trim().slice(0, 150)
      });
      return res.json({
        message: 'College request rejected.',
        user: serializeUser(updated)
      });
    }

    const targetCollege = canonicalizeCollegeName(req.body.college || user.requestedCollege || user.college);
    if (!targetCollege) {
      return res.status(400).json({ message: 'Valid requested college is required to approve.' });
    }

    const updated = await safeUpdateUserRow(targetId, {
      college: targetCollege.slice(0, 150),
      collegeApproved: true,
      collegeRequestPending: false,
      collegeRequestStatus: 'approved',
      requestedCollege: ''
    });

    return res.json({
      message: `College approved! User is now locked to ${targetCollege}.`,
      user: serializeUser(updated)
    });
  } catch (err) {
    console.error('Approve College Error:', err?.message || err);
    return res.status(500).json({ message: 'Could not update college approval status.' });
  }
});

router.get('/users', authenticate, async (req, res) => {
  try {
    const verifiedCaller = await getVerifiedCaller(req);
    if (!verifiedCaller) return res.status(401).json({ message: 'Session expired. Please login again.' });
    if (!verifiedCaller.isAdmin) {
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
    const verifiedCaller = await getVerifiedCaller(req);
    if (!verifiedCaller) return res.status(401).json({ message: 'Session expired. Please login again.' });
    if (!verifiedCaller.isAdmin) {
      return res.status(403).json({ message: 'Admin only' });
    }
    if (!isValidRowId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    const user = await getRow(TABLES.users, req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    const targetId = getDocId(user);
    const nextStatus = typeof req.body.isApproved === 'boolean' ? req.body.isApproved : !user.isApproved;
    const updated = await safeUpdateUserRow(targetId, {
      role: 'seller',
      isApproved: nextStatus,
      sellerRequestPending: false,
      sellerRequestStatus: nextStatus ? 'approved' : 'suspended',
      ...(nextStatus ? {} : { shopOpen: false })
    });
    invalidateShopStateCache();
    res.json({
      message: nextStatus ? 'Seller approved!' : 'Seller suspended!',
      isApproved: nextStatus,
      user: serializeUser(updated, nextStatus ? 'seller' : DEFAULT_USER_ROLE)
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not update seller status.' });
  }
});

// Admin can convert a seller back to normal customer (or set role)
router.put(['/set-role/:id', '/role/:id', '/users/:id/role'], authenticate, async (req, res) => {
  try {
    const verifiedCaller = await getVerifiedCaller(req);
    if (!verifiedCaller) return res.status(401).json({ message: 'Session expired. Please login again.' });
    if (!verifiedCaller.isAdmin) {
      return res.status(403).json({ message: 'Admin only' });
    }
    if (!isValidRowId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    const user = await getRow(TABLES.users, req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const targetId = getDocId(user);
    const requestedRole = String(req.body?.role || DEFAULT_USER_ROLE).trim().toLowerCase();
    const nextRole = [DEFAULT_USER_ROLE, 'seller', 'admin'].includes(requestedRole)
      ? requestedRole
      : DEFAULT_USER_ROLE;

    if (nextRole === 'admin' && !isDesignatedAdmin(user.email)) {
      return res.status(403).json({
        message: 'Only designated emails in ADMIN_EMAILS can be assigned admin role.'
      });
    }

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
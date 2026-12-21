const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
require('./instrument');

const Sentry = require('@sentry/node');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const expressRateLimitPkg = require('express-rate-limit');
const rateLimit = expressRateLimitPkg.rateLimit || expressRateLimitPkg;
require('./appwrite');

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const appwrite = require('./appwrite');
const { TABLES, getRow } = appwrite;
const authRoutes = require('./routes/authRoutes');
const foodRoutes = require('./routes/foodRoutes');
const orderRoutes = require('./routes/orderRoutes');
const { sendMail } = require('./mailer');
const { createGDriveModule } = require('./src/gdrive');
const { createCommunityModule } = require('./src/community');

const ADMIN_EMAIL_SET = new Set(
  String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)
);

const feedbackStore = [];

function escapeFeedbackHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getFeedbackRecipientEmail() {
  const direct = String(process.env.FEEDBACK_EMAIL || '').trim();
  if (direct) return direct;
  const firstAdmin = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim())
    .find(Boolean);
  if (firstAdmin) return firstAdmin;
  return String(process.env.SMTP_USER || '').trim();
}

const app = express();
const isProd = process.env.NODE_ENV === 'production';
const FRIENDLY_ERROR_MSG = 'Oops! Something went wrong. Please try again or try after sometime.';

app.disable('x-powered-by');

if (isProd) {
  app.set('trust proxy', 1);
}

const configuredJwtSecret = String(process.env.JWT_SECRET || '').trim();
if (configuredJwtSecret.length < 32) {
  console.warn('SECURITY WARNING: JWT_SECRET is shorter than 32 characters. Rotate to a strong random 64-hex secret in production.');
}
if (!String(process.env.ADMIN_MASTER_KEY || '').trim()) {
  console.warn('SECURITY WARNING: ADMIN_MASTER_KEY is not set.');
}
if (ADMIN_EMAIL_SET.size === 0) {
  console.warn('SECURITY WARNING: ADMIN_EMAILS is empty; no admin accounts will be authorized.');
}
if (!isProd) {
  console.warn('SECURITY NOTE: NODE_ENV is not "production". Set NODE_ENV=production on live deployments.');
}

const connectSrcList = [
  "'self'",
  'https://oncampusfood.me',
  'https://www.oncampusfood.me',
  'https://oncampusfood.onrender.com',
  'https://sgp.cloud.appwrite.io',
  'wss://sgp.cloud.appwrite.io',
  'https://cdn.jsdelivr.net',
  'https://api.openverse.org'
];
if (!isProd) {
  connectSrcList.push('http://localhost:5000', 'http://127.0.0.1:5000');
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
        scriptSrcAttr: ["'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: connectSrcList,
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
        upgradeInsecureRequests: isProd ? [] : null
      }
    },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    xContentTypeOptions: true,
    xFrameOptions: { action: 'sameorigin' },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }
  })
);

app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  next();
});

const allowedOrigins = new Set(
  String(
    process.env.ALLOWED_ORIGINS ||
      'https://oncampusfood.me,https://www.oncampusfood.me,https://oncampusfood.onrender.com,http://localhost:5000,http://127.0.0.1:5000,https://localhost,http://localhost,capacitor://localhost'
  )
    .split(',')
    .map(origin => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

const NATIVE_APP_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
  'http://localhost'
]);

function isAllowedCorsOrigin(origin) {
  if (!origin) return true;
  if (allowedOrigins.has(origin) || NATIVE_APP_ORIGINS.has(origin)) return true;
  if (!isProd) {
    try {
      const parsed = new URL(origin);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

app.use(
  cors({
    origin(origin, callback) {
      if (isAllowedCorsOrigin(origin)) {
        return callback(null, true);
      }
      const corsErr = new Error('Not allowed by CORS');
      corsErr.status = 403;
      return callback(corsErr);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Admin-Key']
  })
);

app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/admin/backups/scheduled-trigger')) {
      req.rawBodyString = buf.toString('utf8');
    }
  }
}));
app.use(express.urlencoded({ limit: '1mb', extended: false }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests. Please wait 15 minutes and try again.' }
});

const authCheckLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many verification checks. Please wait a few minutes.' }
});

const orderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many order requests. Please wait a few minutes and try again.' }
});

const chatLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many chat messages. Please slow down and try again.' }
});

const feedbackLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many feedback submissions. Please try again later.' }
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: FRIENDLY_ERROR_MSG }
});

app.use('/api', apiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/send-verification', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api/auth/google', authLimiter);
app.use('/api/auth/sync-password-reset', authLimiter);
app.use('/api/auth/sync-appwrite-password', authLimiter);
app.use('/api/auth/confirm-appwrite-email-verified', authLimiter);
app.use('/api/auth/sync-email-verified', authLimiter);
app.use('/api/auth/check-email', authCheckLimiter);
app.use('/api/auth/check-verification', authCheckLimiter);
app.use('/api/orders/place', orderLimiter);
app.use('/api/orders/generate-upi', orderLimiter);
app.use('/api/orders/:id/chat', chatLimiter);
app.use('/api/orders/:id/messages', chatLimiter);
app.use('/api/orders/admin-seller-chat/:sellerId', chatLimiter);
app.use('/api/feedback', feedbackLimiter);

const BLOCKED_STATIC_EXTS = [
  '.env', '.pem', '.key', '.bak', '.log', '.sql', '.md', '.map', '.sh', '.bat', '.ps1', '.keystore', '.jks'
];
const frontendDir = path.join(__dirname, '../frontend');
app.use((req, res, next) => {
  let decodedPath = '';
  try {
    decodedPath = decodeURIComponent(String(req.path || '')).replace(/\\/g, '/');
  } catch {
    return res.status(400).send('Bad request');
  }
  const normalized = path.posix.normalize(decodedPath).toLowerCase();
  const segments = normalized.split('/').filter(Boolean);
  const hasDotSegment = segments.some(seg => seg.startsWith('.'));
  const hasBlockedExt = BLOCKED_STATIC_EXTS.some(ext => normalized.endsWith(ext));
  if (
    hasDotSegment ||
    hasBlockedExt ||
    normalized === '/package.json' ||
    normalized === '/package-lock.json' ||
    normalized === '/node_modules' ||
    normalized.startsWith('/node_modules/')
  ) {
    return res.status(404).send('Not found');
  }
  return next();
});
app.use(
  express.static(frontendDir, {
    dotfiles: 'ignore'
  })
);

app.get('/favicon.ico', (req, res) => {
  res.redirect(301, '/fevicon.png');
});

app.get('/api/config', (req, res) => {
  res.json({
    appwrite: {
      endpoint: process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1',
      projectId: process.env.APPWRITE_PROJECT_ID || '6b1ee03500170d904dc6'
    }
  });
});

app.get('/api/app-version', (req, res) => {
  res.json({
    latestVersion: String(process.env.APP_LATEST_VERSION || '1.0.0').trim(),
    minVersion: String(process.env.APP_MIN_VERSION || '1.0.0').trim(),
    inAppReload: String(process.env.APP_IN_APP_RELOAD || 'true').trim().toLowerCase() !== 'false',
    updateUrl: String(process.env.APP_UPDATE_URL || '').trim(),
    releaseNotes: String(process.env.APP_RELEASE_NOTES || '').trim()
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'OnCampusFood Backend v2',
    time: new Date().toISOString()
  });
});

if (!isProd && process.env.ENABLE_DEBUG_ROUTES === 'true') {
  app.get('/api/test-sentry', async (req, res) => {
    const testErr = new Error('OnCampusFood Sentry verification test error');
    let eventId = null;
    if (process.env.SENTRY_DSN) {
      eventId = Sentry.captureException(testErr);
      if (typeof Sentry.flush === 'function') {
        await Sentry.flush(2000).catch(() => {});
      }
    }
    return res.status(500).json({
      message: FRIENDLY_ERROR_MSG,
      sentrySent: Boolean(process.env.SENTRY_DSN),
      eventId
    });
  });
}

const gdriveModule = createGDriveModule({
  env: process.env,
  appwrite,
  adminEmailSet: ADMIN_EMAIL_SET,
  jwtSecret: configuredJwtSecret
});

const communityModule = createCommunityModule({
  env: process.env,
  appwrite,
  driveClient: gdriveModule.driveClient,
  adminEmailSet: ADMIN_EMAIL_SET,
  jwtSecret: configuredJwtSecret,
  logStore: gdriveModule.logStore
});

app.use('/api', (req, res, next) => {
  res.on('finish', () => {
    const urlPath = String(req.originalUrl || '').split('?')[0];
    if (urlPath.startsWith('/api/admin/monitoring')) return;
    if (res.statusCode >= 500) {
      gdriveModule.logStore.recordSystemError({
        category: 'api_failure',
        severity: 'error',
        method: req.method,
        route: urlPath,
        statusCode: res.statusCode,
        errorCode: `HTTP_${res.statusCode}`,
        message: 'API request returned server error status.'
      }).catch(() => {});
    } else if (urlPath.includes('/webhooks/') && res.statusCode >= 400) {
      gdriveModule.logStore.recordSystemError({
        category: 'payment_webhook_failure',
        severity: 'warning',
        method: req.method,
        route: urlPath,
        statusCode: res.statusCode,
        errorCode: `WEBHOOK_${res.statusCode}`,
        message: 'Payment webhook returned non-success status.'
      }).catch(() => {});
    }
  });
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/food', foodRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/admin', gdriveModule.router);
app.use('/api/community', communityModule.router);

async function requireAdminForFeedback(req, res, next) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Login required.' });
  }
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret) {
    return res.status(500).json({ message: 'Server configuration error.' });
  }
  try {
    const decoded = jwt.verify(header.slice(7), secret, { algorithms: ['HS256'] });
    const caller = await getRow(TABLES.users, decoded?.id);
    if (!caller) {
      return res.status(401).json({ message: 'Session expired. Please login again.' });
    }
    const callerEmail = String(caller.email || '').trim().toLowerCase();
    if (!ADMIN_EMAIL_SET.has(callerEmail) || String(decoded?.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Admin only.' });
    }
    req.auth = decoded;
    return next();
  } catch {
    return res.status(401).json({ message: 'Session expired. Please login again.' });
  }
}

app.post('/api/feedback', async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 120);
  const phone = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
  const message = String(req.body?.message || '').trim().slice(0, 1000);
  if (!name || !/^[6-9]\d{9}$/.test(phone) || !message) {
    return res.status(400).json({ message: 'Valid name, 10-digit phone, and feedback message are required.' });
  }
  let verifiedRole = 'guest';
  const authHeader = String(req.headers.authorization || '');
  const jwtSecret = String(process.env.JWT_SECRET || '').trim();
  if (authHeader.startsWith('Bearer ') && jwtSecret) {
    try {
      const decoded = jwt.verify(authHeader.slice(7), jwtSecret, { algorithms: ['HS256'] });
      const tokenRole = String(decoded?.role || '').trim().toLowerCase();
      if (['customer', 'seller', 'admin'].includes(tokenRole)) {
        verifiedRole = tokenRole;
      }
    } catch {
      verifiedRole = 'guest';
    }
  }
  const entry = {
    id: `fb_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    name,
    phone,
    message,
    role: verifiedRole,
    college: String(req.body?.college || '').trim().slice(0, 150),
    at: Date.now()
  };
  feedbackStore.unshift(entry);
  if (feedbackStore.length > 200) feedbackStore.length = 200;

  let emailed = false;
  const recipient = getFeedbackRecipientEmail();
  if (recipient) {
    try {
      const safeName = escapeFeedbackHtml(entry.name);
      const safePhone = escapeFeedbackHtml(entry.phone);
      const safeRole = escapeFeedbackHtml(entry.role || 'guest');
      const safeCollege = escapeFeedbackHtml(entry.college || 'Not selected');
      const safeMsg = escapeFeedbackHtml(entry.message).replace(/\n/g, '<br/>');
      const timeStr = new Date(entry.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
      const safeSubjectName = entry.name.replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
      await sendMail({
        to: recipient,
        subject: `[OnCampusFood Feedback] from ${safeSubjectName} (${entry.phone})`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:560px;padding:18px;border:1px solid #e5e7eb;border-radius:10px;color:#1c1917;">
            <h2 style="margin:0 0 12px;font-size:18px;color:#1c1917;">New Feedback Received</h2>
            <p style="margin:4px 0;"><strong>Name:</strong> ${safeName}</p>
            <p style="margin:4px 0;"><strong>Phone:</strong> ${safePhone}</p>
            <p style="margin:4px 0;"><strong>Role:</strong> ${safeRole}</p>
            <p style="margin:4px 0;"><strong>College:</strong> ${safeCollege}</p>
            <p style="margin:4px 0;"><strong>Time (IST):</strong> ${escapeFeedbackHtml(timeStr)}</p>
            <hr style="border:none;border-top:1px solid #e5e7eb;margin:14px 0;"/>
            <p style="margin:0;white-space:normal;line-height:1.5;">${safeMsg}</p>
          </div>
        `
      });
      emailed = true;
    } catch (err) {
      console.error('Feedback Email Error:', err?.message || err);
    }
  }

  return res.status(201).json({ ok: true, emailed, feedback: entry });
});

app.get('/api/feedback', requireAdminForFeedback, (req, res) => {
  return res.json(feedbackStore);
});

app.delete('/api/feedback', requireAdminForFeedback, (req, res) => {
  feedbackStore.length = 0;
  return res.json({ ok: true, message: 'Feedbacks cleared.' });
});

app.use('/api', (req, res) => {
  return res.status(404).json({ message: FRIENDLY_ERROR_MSG });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

if (process.env.SENTRY_DSN && typeof Sentry.setupExpressErrorHandler === 'function') {
  Sentry.setupExpressErrorHandler(app);
}

app.use((err, req, res, next) => {
  const status = Number(err?.status || err?.statusCode) || 500;
  console.error('Server Error:', err?.message || err);

  gdriveModule.logStore.recordSystemError({
    category: 'backend_error',
    severity: status >= 500 ? 'error' : 'warning',
    method: req.method,
    route: String(req.originalUrl || '').split('?')[0],
    statusCode: status,
    errorCode: err?.code || `HTTP_${status}`,
    message: status >= 500 ? 'Unhandled backend error.' : (err?.message || 'Request error.')
  }).catch(() => {});

  if (err?.message === 'Not allowed by CORS') {
    return res.status(403).json({
      message: FRIENDLY_ERROR_MSG,
      code: 'CORS_BLOCKED'
    });
  }
  if (status === 400 && err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      message: FRIENDLY_ERROR_MSG,
      code: 'INVALID_PAYLOAD'
    });
  }
  if (status === 413 || err?.type === 'entity.too.large') {
    return res.status(413).json({
      message: FRIENDLY_ERROR_MSG,
      code: 'PAYLOAD_TOO_LARGE'
    });
  }

  const safeMessage =
    status >= 500
      ? FRIENDLY_ERROR_MSG
      : err?.message || FRIENDLY_ERROR_MSG;

  return res.status(status).json({ message: safeMessage });
});

process.on('unhandledRejection', reason => {
  console.error('Unhandled Promise Rejection:', reason);
  if (process.env.SENTRY_DSN) {
    Sentry.captureException(reason);
  }
});

process.on('uncaughtException', err => {
  console.error('Uncaught Exception:', err);
  if (process.env.SENTRY_DSN) {
    Sentry.captureException(err);
    if (typeof Sentry.flush === 'function') {
      Sentry.flush(2000).finally(() => process.exit(1));
      return;
    }
  }
  process.exit(1);
});

const PORT = Number(process.env.PORT) || 5000;
app.listen(PORT, () => {
  console.log(`OnCampusFood Backend Live at: http://localhost:${PORT}`);
  gdriveModule.scheduler.start();
  const communityPruneTimer = setInterval(() => {
    communityModule.store.pruneAllExpired().catch(() => {});
  }, 60 * 60 * 1000);
  if (typeof communityPruneTimer.unref === 'function') communityPruneTimer.unref();
});
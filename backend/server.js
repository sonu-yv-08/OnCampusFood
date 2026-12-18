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

const authRoutes = require('./routes/authRoutes');
const foodRoutes = require('./routes/foodRoutes');
const orderRoutes = require('./routes/orderRoutes');

const app = express();
const isProd = process.env.NODE_ENV === 'production';
const FRIENDLY_ERROR_MSG = 'Oops! Somethings Went Wrong try again or try after sometime.';

app.disable('x-powered-by');

if (isProd) {
  app.set('trust proxy', 1);
}

app.use(
  helmet({
    contentSecurityPolicy: false
  })
);

const allowedOrigins = new Set(
  String(
    process.env.ALLOWED_ORIGINS ||
      'https://oncampusfood.me,https://www.oncampusfood.me,https://oncampusfood.onrender.com,http://localhost:5000,http://127.0.0.1:5000,https://localhost,http://localhost,capacitor://localhost'
  )
    .split(',')
    .map(origin => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        allowedOrigins.has(origin) ||
        origin.startsWith('capacitor://') ||
        origin.startsWith('http://localhost') ||
        origin.startsWith('https://localhost') ||
        origin.startsWith('http://127.0.0.1')
      ) {
        return callback(null, true);
      }
      const corsErr = new Error('Not allowed by CORS');
      corsErr.status = 403;
      return callback(corsErr);
    },
    credentials: true
  })
);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ limit: '5mb', extended: true }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests. Please wait 15 minutes and try again.' }
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: FRIENDLY_ERROR_MSG }
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/send-verification', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api', apiLimiter);

const frontendDir = path.join(__dirname, '../frontend');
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

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'OnCampusFood Backend v2',
    time: new Date().toISOString()
  });
});

if (!isProd) {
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

app.use('/api/auth', authRoutes);
app.use('/api/food', foodRoutes);
app.use('/api/orders', orderRoutes);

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
    isProd && status >= 500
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
  }
});

const PORT = Number(process.env.PORT) || 5000;
app.listen(PORT, () => {
  console.log(`OnCampusFood Backend Live at: http://localhost:${PORT}`);
});
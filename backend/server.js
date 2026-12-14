const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
require('./appwrite');

const authRoutes = require('./routes/authRoutes');
const foodRoutes = require('./routes/foodRoutes');
const orderRoutes = require('./routes/orderRoutes');

const app = express();
app.use(cors());

// Single JSON & URL-encoded body parser with 10mb limit for uploaded photos
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

const frontendDir = path.join(__dirname, '../frontend');

function sendStaticAsset(res, next, relativeFile, fallbackText = '') {
  const fullPath = path.join(frontendDir, relativeFile);
  res.sendFile(fullPath, (err) => {
    if (!err) return;
    if (res.headersSent) return;
    if (fallbackText) {
      return res.type('text/plain').send(fallbackText);
    }
    return next(err);
  });
}

// Frontend folder ko direct serve karega (includes /colleges.js, /app.js, /seller.html, etc.)
app.use(
  express.static(frontendDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.js')) {
        res.setHeader('Content-Type', 'application/javascript; charset=UTF-8');
      }
    }
  })
);

// Logo & product fallback asset routes taaki direct serve ho sakein
app.get('/logo.png', (req, res, next) => {
  sendStaticAsset(res, next, 'logo.png');
});

app.get('/kurekure.jpg', (req, res, next) => {
  sendStaticAsset(res, next, 'kurekure.jpg');
});

// Quick health check route
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'OnCampusFood' });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/food', foodRoutes);
app.use('/api/orders', orderRoutes);

// Home route par index.html open karega
app.get('/', (req, res, next) => {
  sendStaticAsset(res, next, 'index.html');
});

// JSON Error Handler (Always returns valid JSON instead of HTML crash page)
app.use((err, req, res, next) => {
  console.error('Server Error:', err.message);
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Photo size is too large. Please select a smaller image.' });
  }
  res.status(err.status || 500).json({ message: err.message || 'Internal Server Error' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Website Live at: http://localhost:${PORT}`));
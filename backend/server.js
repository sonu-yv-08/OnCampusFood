require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
require('./firebase');

const authRoutes = require('./routes/authRoutes');
const foodRoutes = require('./routes/foodRoutes');
const orderRoutes = require('./routes/orderRoutes');

const app = express();
app.use(cors());

// Single JSON & URL-encoded body parser with 10mb limit for uploaded photos
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Frontend folder ko direct serve karega (includes /colleges.js, /app.js, /seller.html, etc.)
app.use(
  express.static(path.join(__dirname, '../frontend'), {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.js')) {
        res.setHeader('Content-Type', 'application/javascript; charset=UTF-8');
        res.setHeader('Cache-Control', 'no-cache');
      } else if (filePath.endsWith('.html') || filePath.endsWith('.css')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    }
  })
);

// Logo & product fallback asset routes taaki direct serve ho sakein
app.get('/logo.png', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/logo.png'));
});

app.get('/kurekure.jpg', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/kurekure.jpg'));
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/food', foodRoutes);
app.use('/api/orders', orderRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ message: 'API route not found.' });
});

// Home route par index.html open karega
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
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
// ModirForoosh — Node.js + Express + Prisma + SQLite
require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const settingsRoutes = require('./routes/settings');
const subscriptionRoutes = require('./routes/subscription');
const adminRoutes = require('./routes/admin');
const categoriesRoutes = require('./routes/categories');
const productsRoutes = require('./routes/products');
const customersRoutes = require('./routes/customers');
const ordersRoutes = require('./routes/orders');
const purchasesRoutes = require('./routes/purchases');
const expensesRoutes = require('./routes/expenses');
const analyticsRoutes = require('./routes/analytics');

const app = express();
const PORT = process.env.PORT || 3000;

// Behind Nginx / Cloudflare on the production server.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Same-origin by default (frontend is served by this app).
// Set CORS_ORIGIN only if the frontend lives on another domain.
if (process.env.CORS_ORIGIN) {
  app.use(cors({ origin: process.env.CORS_ORIGIN }));
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '1mb' }));

// Simple in-memory rate limit for login/register (per IP).
const authAttempts = new Map();
function authRateLimit(req, res, next) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const max = 30;
  const key = req.ip || 'unknown';
  const entry = authAttempts.get(key);
  if (!entry || now - entry.start > windowMs) {
    authAttempts.set(key, { start: now, count: 1 });
    return next();
  }
  entry.count += 1;
  if (entry.count > max) {
    return res.status(429).json({ message: 'تعداد تلاش‌ها زیاد است. کمی بعد دوباره امتحان کنید.' });
  }
  return next();
}

// Health check (for Nginx / uptime monitoring; does not touch the DB)
app.get('/api/health', (req, res) => {
  res.json({ name: 'مدیرفروش API', version: '1.0.0', status: 'running' });
});

// Routes
app.use('/api/auth', authRateLimit, authRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/subscription', subscriptionRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/categories', categoriesRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/customers', customersRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/purchases', purchasesRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/analytics', analyticsRoutes);

// Unknown API routes stay JSON 404s.
app.use('/api', (req, res) => {
  res.status(404).json({ message: 'مسیر مورد نظر یافت نشد.' });
});

// Frontend (single-file app in public/index.html)
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'خطای داخلی سرور' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('─'.repeat(50));
  console.log('  مدیرفروش');
  console.log(`  http://localhost:${PORT}`);
  console.log(`  Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log('─'.repeat(50));
});

module.exports = app;

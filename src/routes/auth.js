// ─────────────────────────────────────────────
// POST /api/auth/register — create a new shop (plan: FREE)
// POST /api/auth/login    — return JWT + shop info
// GET  /api/auth/me       — current authenticated shop
// ─────────────────────────────────────────────
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const { requireAuth, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

function sanitizeShop(shop) {
  const { passwordHash, ...rest } = shop;
  return rest;
}

function signToken(shop) {
  return jwt.sign({ shopId: shop.id, role: shop.role }, JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { name, ownerName, password } = req.body || {};
    const email = String(req.body?.email || '').trim().toLowerCase();

    if (!String(name || '').trim() || !String(ownerName || '').trim() || !email || !password) {
      return res.status(400).json({ message: 'نام فروشگاه، نام مالک، ایمیل و رمز عبور الزامی است.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'ایمیل معتبر نیست.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ message: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' });
    }

    const existing = await prisma.shop.findUnique({ where: { email } });
    if (existing) {
      return res.status(409).json({ message: 'این ایمیل قبلاً ثبت شده است.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const shop = await prisma.shop.create({
      data: { name: String(name).trim(), ownerName: String(ownerName).trim(), email, passwordHash, plan: 'FREE', role: 'USER' },
    });

    const token = signToken(shop);
    return res.status(201).json({ token, shop: sanitizeShop(shop) });
  } catch (err) {
    console.error('register error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const password = req.body?.password;
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !password) {
      return res.status(400).json({ message: 'ایمیل و رمز عبور الزامی است.' });
    }

    const shop = await prisma.shop.findUnique({ where: { email } });
    if (!shop) {
      return res.status(401).json({ message: 'ایمیل یا رمز عبور اشتباه است.' });
    }

    const match = await bcrypt.compare(password, shop.passwordHash);
    if (!match) {
      return res.status(401).json({ message: 'ایمیل یا رمز عبور اشتباه است.' });
    }

    const token = signToken(shop);
    return res.json({ token, shop: sanitizeShop(shop) });
  } catch (err) {
    console.error('login error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  return res.json({ shop: sanitizeShop(req.user) });
});

module.exports = router;

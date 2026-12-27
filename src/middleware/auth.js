// ─────────────────────────────────────────────
// Auth middlewares — verify JWT and attach req.user
// ─────────────────────────────────────────────
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32 || JWT_SECRET.includes('change-me')) {
  throw new Error('JWT_SECRET is missing or too weak. Set a random value of at least 32 characters in .env');
}

/**
 * Extracts and verifies the Bearer token, loads the shop from DB,
 * and attaches it to req.user. Rejects invalid/expired tokens.
 */
async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (!token) {
      return res.status(401).json({ message: 'دسترسی غیرمجاز. لطفاً وارد حساب خود شوید.' });
    }

    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(401).json({ message: 'نشست شما منقضی شده است. لطفاً مجدداً وارد شوید.' });
    }

    const shop = await prisma.shop.findUnique({ where: { id: payload.shopId } });
    if (!shop) {
      return res.status(401).json({ message: 'حساب کاربری یافت نشد.' });
    }

    req.user = shop;
    next();
  } catch (err) {
    console.error('requireAuth error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
}

/**
 * Allows only SUPER_ADMIN role. Must run after requireAuth.
 */
function requireAdmin(req, res, next) {
  if (req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ message: 'این بخش فقط برای مدیر کل سیستم قابل دسترسی است.' });
  }
  next();
}

module.exports = { requireAuth, requireAdmin, JWT_SECRET };

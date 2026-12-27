// ─────────────────────────────────────────────
// GET /api/settings — shop settings + plan status
// PUT /api/settings — update editable settings
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const { isPro } = require('../lib/helpers');

const router = express.Router();

// GET /api/settings
router.get('/', requireAuth, async (req, res) => {
  try {
    const { passwordHash, ...shop } = req.user;
    return res.json({
      shop,
      planStatus: {
        plan: isPro(req.user) ? 'PRO' : 'FREE',
        planExpiresAt: req.user.planExpiresAt,
        isProActive: isPro(req.user),
      },
    });
  } catch (err) {
    console.error('settings GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// PUT /api/settings
router.put('/', requireAuth, async (req, res) => {
  try {
    const { name, ownerName, instagram, whatsapp, website, defaultLeadDays, defaultPackagingCost } =
      req.body || {};

    const data = {};
    if (name !== undefined) {
      if (!String(name).trim()) return res.status(400).json({ message: 'نام فروشگاه نمی‌تواند خالی باشد.' });
      data.name = String(name).trim();
    }
    if (ownerName !== undefined) {
      if (!String(ownerName).trim()) return res.status(400).json({ message: 'نام مالک نمی‌تواند خالی باشد.' });
      data.ownerName = String(ownerName).trim();
    }
    if (instagram !== undefined) data.instagram = instagram ? String(instagram).trim() : null;
    if (whatsapp !== undefined) data.whatsapp = whatsapp ? String(whatsapp).trim() : null;
    if (website !== undefined) data.website = website ? String(website).trim() : null;
    if (defaultLeadDays !== undefined) {
      const v = parseInt(defaultLeadDays, 10);
      if (Number.isNaN(v) || v < 1 || v > 120) {
        return res.status(400).json({ message: 'روزهای تأمین (Lead Days) باید عددی بین ۱ تا ۱۲۰ باشد.' });
      }
      data.defaultLeadDays = v;
    }
    if (defaultPackagingCost !== undefined) {
      const v = parseInt(defaultPackagingCost, 10);
      if (Number.isNaN(v) || v < 0) {
        return res.status(400).json({ message: 'هزینه بسته‌بندی باید عددی نامنفی باشد.' });
      }
      data.defaultPackagingCost = v;
    }

    const updated = await prisma.shop.update({
      where: { id: req.user.id },
      data,
    });

    const { passwordHash, ...shop } = updated;
    return res.json({ shop, message: 'تنظیمات با موفقیت ذخیره شد.' });
  } catch (err) {
    console.error('settings PUT error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

// ─────────────────────────────────────────────
// SUPER ADMIN routes — all require requireAuth + requireAdmin
// GET  /api/admin/payments                — all payment requests with shop info
// POST /api/admin/payments/:id/approve   — approve + upgrade shop to PRO for 30 days
// POST /api/admin/payments/:id/reject    — reject with optional note
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth, requireAdmin);

// GET /api/admin/payments
router.get('/payments', async (req, res) => {
  try {
    const { status } = req.query; // optional filter: PENDING | APPROVED | REJECTED

    const payments = await prisma.subscriptionPayment.findMany({
      where: status ? { status: String(status).toUpperCase() } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        shop: {
          select: { id: true, name: true, email: true, ownerName: true, plan: true, planExpiresAt: true },
        },
      },
    });

    return res.json({ payments });
  } catch (err) {
    console.error('admin payments GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/admin/payments/:id/approve
router.post('/payments/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;

    const payment = await prisma.subscriptionPayment.findUnique({ where: { id } });
    if (!payment) {
      return res.status(404).json({ message: 'درخواست پرداخت یافت نشد.' });
    }
    if (payment.status !== 'PENDING') {
      return res.status(400).json({ message: 'این درخواست قبلاً بررسی شده است.' });
    }

    // Upgrade plan: add 30 days on top of any remaining PRO time.
    const now = new Date();
    const shop = await prisma.shop.findUnique({ where: { id: payment.shopId } });
    const base = shop && shop.planExpiresAt && new Date(shop.planExpiresAt) > now
      ? new Date(shop.planExpiresAt)
      : now;
    const expiresAt = new Date(base.getTime() + 30 * 24 * 60 * 60 * 1000);

    const [updatedPayment, updatedShop] = await prisma.$transaction([
      prisma.subscriptionPayment.update({
        where: { id },
        data: { status: 'APPROVED', reviewedAt: now },
      }),
      prisma.shop.update({
        where: { id: payment.shopId },
        data: { plan: 'PRO', planExpiresAt: expiresAt },
      }),
    ]);

    return res.json({
      payment: updatedPayment,
      shop: { id: updatedShop.id, name: updatedShop.name, plan: updatedShop.plan, planExpiresAt: updatedShop.planExpiresAt },
      message: 'پرداخت تأیید شد و پلن فروشگاه به PRO ارتقا یافت.',
    });
  } catch (err) {
    console.error('admin approve error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/admin/payments/:id/reject
router.post('/payments/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    const { note } = req.body || {};

    const payment = await prisma.subscriptionPayment.findUnique({ where: { id } });
    if (!payment) {
      return res.status(404).json({ message: 'درخواست پرداخت یافت نشد.' });
    }
    if (payment.status !== 'PENDING') {
      return res.status(400).json({ message: 'این درخواست قبلاً بررسی شده است.' });
    }

    const updatedPayment = await prisma.subscriptionPayment.update({
      where: { id },
      data: {
        status: 'REJECTED',
        reviewedAt: new Date(),
        note: note ? `${payment.note ? payment.note + ' | ' : ''}دلیل رد: ${String(note).trim()}` : payment.note,
      },
    });

    return res.json({ payment: updatedPayment, message: 'درخواست پرداخت رد شد.' });
  } catch (err) {
    console.error('admin reject error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

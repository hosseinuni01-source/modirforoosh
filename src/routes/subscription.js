// ─────────────────────────────────────────────
// GET  /api/subscription         — plan status, usage counts, own payment requests
// POST /api/subscription/request — submit card-to-card tracking code (PENDING)
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const {
  isPro,
  FREE_PLAN_PRODUCT_LIMIT,
  FREE_PLAN_ORDER_LIMIT,
} = require('../lib/helpers');

const PRO_MONTHLY_PRICE = 200000; // تومان

const router = express.Router();

// GET /api/subscription
router.get('/', requireAuth, async (req, res) => {
  try {
    const shopId = req.user.id;

    const [productCount, orderCount, payments] = await Promise.all([
      prisma.product.count({ where: { shopId } }),
      prisma.order.count({ where: { shopId } }),
      prisma.subscriptionPayment.findMany({
        where: { shopId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const proActive = isPro(req.user);

    return res.json({
      plan: proActive ? 'PRO' : 'FREE',
      planExpiresAt: req.user.planExpiresAt,
      isProActive: proActive,
      price: { planName: 'PRO_MONTHLY', amount: PRO_MONTHLY_PRICE },
      usage: {
        products: {
          count: productCount,
          limit: proActive ? null : FREE_PLAN_PRODUCT_LIMIT,
        },
        orders: {
          count: orderCount,
          limit: proActive ? null : FREE_PLAN_ORDER_LIMIT,
        },
      },
      payments,
    });
  } catch (err) {
    console.error('subscription GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/subscription/request
router.post('/request', requireAuth, async (req, res) => {
  try {
    const { amount, trackingCode, note } = req.body || {};

    if (!trackingCode || !String(trackingCode).trim()) {
      return res.status(400).json({ message: 'کد پیگیری یا ۴ رقم آخر کارت الزامی است.' });
    }
    // Amount is set by the server, never trusted from the client.
    if (amount !== undefined && parseInt(amount, 10) !== PRO_MONTHLY_PRICE) {
      return res.status(400).json({ message: `مبلغ اشتراک ماهانه ${PRO_MONTHLY_PRICE} تومان است.` });
    }
    const pending = await prisma.subscriptionPayment.findFirst({
      where: { shopId: req.user.id, status: 'PENDING' },
    });
    if (pending) {
      return res.status(409).json({ message: 'یک درخواست پرداخت در انتظار بررسی دارید.' });
    }
    const duplicateCode = await prisma.subscriptionPayment.findFirst({
      where: { shopId: req.user.id, trackingCode: String(trackingCode).trim() },
    });
    if (duplicateCode) {
      return res.status(409).json({ message: 'این کد پیگیری قبلاً ثبت شده است.' });
    }

    const payment = await prisma.subscriptionPayment.create({
      data: {
        shopId: req.user.id,
        amount: PRO_MONTHLY_PRICE,
        planName: 'PRO_MONTHLY',
        trackingCode: String(trackingCode).trim(),
        note: note ? String(note).trim() : null,
        status: 'PENDING',
      },
    });

    return res.status(201).json({
      payment,
      message: 'درخواست شما ثبت شد و پس از بررسی توسط پشتیبانی تأیید می‌شود.',
    });
  } catch (err) {
    console.error('subscription request error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

// ─────────────────────────────────────────────
// GET    /api/orders       — list (tenant-scoped, filters)
// POST   /api/orders       — create (FREE plan: max 20 orders) + auto stock decrement
// PUT    /api/orders/:id   — update (handles stock restoration on cancel)
// DELETE /api/orders/:id   — delete (restores stock)
//
// Stock rules:
//   - CREATE (non-cancelled): stock -= qty
//   - UPDATE to CANCELLED/RETURNED from active: stock += qty
//   - UPDATE from CANCELLED/RETURNED to active: stock -= qty (if enough)
//   - UPDATE qty change: adjust stock by difference
//   - DELETE active order: stock += qty
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const {
  isPro,
  generateOrderCode,
  FREE_PLAN_ORDER_LIMIT,
} = require('../lib/helpers');

const router = express.Router();
router.use(requireAuth);

const INACTIVE_STATUSES = ['CANCELLED', 'RETURNED'];
const isActive = (s) => !INACTIVE_STATUSES.includes(s);
const CHANNELS = ['INSTAGRAM', 'WEBSITE', 'WHATSAPP', 'TELEGRAM', 'OTHER'];
const PAYMENT_STATUSES = ['PENDING', 'PAID', 'REFUNDED'];
const SHIPPING_STATUSES = ['PROCESSING', 'PACKING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURNED'];

// Atomically decrement stock only if enough is available (no oversell).
async function decrementStock(tx, product, qty) {
  const updated = await tx.product.updateMany({
    where: { id: product.id, stock: { gte: qty } },
    data: { stock: { decrement: qty } },
  });
  if (updated.count === 0) {
    throw new Error(`موجودی محصول «${product.name}» کافی نیست. موجودی فعلی: ${product.stock}`);
  }
}

// GET /api/orders
router.get('/', async (req, res) => {
  try {
    const { paymentStatus, shippingStatus, customerId, productId, channel } = req.query;

    const where = { shopId: req.user.id };
    if (paymentStatus) where.paymentStatus = String(paymentStatus).toUpperCase();
    if (shippingStatus) where.shippingStatus = String(shippingStatus).toUpperCase();
    if (customerId) where.customerId = customerId;
    if (productId) where.productId = productId;
    if (channel) where.channel = String(channel).toUpperCase();

    const orders = await prisma.order.findMany({
      where,
      orderBy: { date: 'desc' },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        product: { select: { id: true, name: true, code: true } },
      },
    });
    return res.json({ orders });
  } catch (err) {
    console.error('orders GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/orders
router.post('/', async (req, res) => {
  try {
    const {
      customerId, productId, qty, unitPrice, unitCost, packagingCost, channel, paymentStatus,
      shippingStatus, date, note,
    } = req.body || {};

    // ── FREE plan limit: max 20 orders ──
    if (!isPro(req.user)) {
      const count = await prisma.order.count({ where: { shopId: req.user.id } });
      if (count >= FREE_PLAN_ORDER_LIMIT) {
        return res.status(403).json({
          message: 'ظرفیت پلن رایگان (۲۰ سفارش) تکمیل شده است. لطفاً اشتراک خود را ارتقا دهید.',
        });
      }
    }

    if (!customerId || !productId || !qty) {
      return res.status(400).json({ message: 'مشتری، محصول و تعداد الزامی است.' });
    }

    const qtyInt = Number(qty);
    if (!Number.isInteger(qtyInt) || qtyInt < 1) {
      return res.status(400).json({ message: 'تعداد باید عددی بزرگ‌تر از صفر باشد.' });
    }

    const finalShipping = String(shippingStatus || 'PROCESSING').toUpperCase();
    const finalChannel = String(channel || 'INSTAGRAM').toUpperCase();
    const finalPayment = String(paymentStatus || 'PENDING').toUpperCase();
    if (!SHIPPING_STATUSES.includes(finalShipping) || !CHANNELS.includes(finalChannel) || !PAYMENT_STATUSES.includes(finalPayment)) {
      return res.status(400).json({ message: 'کانال فروش یا وضعیت سفارش معتبر نیست.' });
    }
    if ((unitPrice !== undefined && (!Number.isInteger(Number(unitPrice)) || Number(unitPrice) < 0)) ||
        (unitCost !== undefined && (!Number.isInteger(Number(unitCost)) || Number(unitCost) < 0)) ||
        (packagingCost !== undefined && (!Number.isInteger(Number(packagingCost)) || Number(packagingCost) < 0))) {
      return res.status(400).json({ message: 'قیمت، بهای تمام‌شده و هزینه بسته‌بندی باید عدد صحیح نامنفی باشند.' });
    }
    if (date && Number.isNaN(new Date(date).getTime())) {
      return res.status(400).json({ message: 'تاریخ سفارش معتبر نیست.' });
    }

    // Tenant checks apply to every order, including cancelled ones.
    const [customer, product] = await Promise.all([
      prisma.customer.findFirst({ where: { id: customerId, shopId: req.user.id } }),
      prisma.product.findFirst({ where: { id: productId, shopId: req.user.id } }),
    ]);
    if (!customer) return res.status(404).json({ message: 'مشتری یافت نشد.' });
    if (!product) return res.status(404).json({ message: 'محصول یافت نشد.' });

    if (isActive(finalShipping)) {
      const order = await prisma.$transaction(async (tx) => {
        await decrementStock(tx, product, qtyInt);
        return tx.order.create({
          data: {
            shopId: req.user.id,
            orderCode: generateOrderCode(),
            customerId,
            productId,
            qty: qtyInt,
            unitPrice: unitPrice !== undefined ? Number(unitPrice) : product.sellPrice,
            unitCost: unitCost !== undefined ? Number(unitCost) : product.buyPrice,
            packagingCost: packagingCost !== undefined ? Number(packagingCost) : (req.user.defaultPackagingCost || 0),
            channel: finalChannel,
            paymentStatus: finalPayment,
            shippingStatus: finalShipping,
            date: date ? new Date(date) : new Date(),
            note: note ? String(note).trim() : null,
          },
        });
      }).catch((e) => {
        if (e.message && e.message.includes('موجودی')) {
          const err = new Error(e.message); err.statusCode = 400; throw err;
        }
        throw e;
      });

      return res.status(201).json({ order });
    }

    // Cancelled orders don't affect stock
    const order = await prisma.order.create({
      data: {
        shopId: req.user.id,
        orderCode: generateOrderCode(),
        customerId,
        productId,
        qty: qtyInt,
        unitPrice: unitPrice !== undefined ? Number(unitPrice) : product.sellPrice,
        unitCost: unitCost !== undefined ? Number(unitCost) : product.buyPrice,
        packagingCost: packagingCost !== undefined ? Number(packagingCost) : (req.user.defaultPackagingCost || 0),
        channel: finalChannel,
        paymentStatus: finalPayment,
        shippingStatus: finalShipping,
        date: date ? new Date(date) : new Date(),
        note: note ? String(note).trim() : null,
      },
    });
    return res.status(201).json({ order });
  } catch (err) {
    if (err.statusCode === 400) return res.status(400).json({ message: err.message });
    console.error('orders POST error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// PUT /api/orders/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      qty, unitPrice, unitCost, packagingCost, channel, paymentStatus, shippingStatus, date, note,
    } = req.body || {};

    const existing = await prisma.order.findFirst({
      where: { id, shopId: req.user.id },
    });
    if (!existing) {
      return res.status(404).json({ message: 'سفارش یافت نشد.' });
    }

    const product = await prisma.product.findUnique({ where: { id: existing.productId } });

    const newQty = qty !== undefined ? Number(qty) : existing.qty;
    if (!Number.isInteger(newQty) || newQty < 1) {
      return res.status(400).json({ message: 'تعداد باید عددی بزرگ‌تر از صفر باشد.' });
    }
    const newShipping =
      shippingStatus !== undefined ? String(shippingStatus).toUpperCase() : existing.shippingStatus;
    if (!SHIPPING_STATUSES.includes(newShipping) ||
        (channel !== undefined && !CHANNELS.includes(String(channel).toUpperCase())) ||
        (paymentStatus !== undefined && !PAYMENT_STATUSES.includes(String(paymentStatus).toUpperCase()))) {
      return res.status(400).json({ message: 'کانال فروش یا وضعیت سفارش معتبر نیست.' });
    }
    if ((unitPrice !== undefined && (!Number.isInteger(Number(unitPrice)) || Number(unitPrice) < 0)) ||
        (unitCost !== undefined && (!Number.isInteger(Number(unitCost)) || Number(unitCost) < 0)) ||
        (packagingCost !== undefined && (!Number.isInteger(Number(packagingCost)) || Number(packagingCost) < 0))) {
      return res.status(400).json({ message: 'قیمت، بهای تمام‌شده و هزینه بسته‌بندی باید عدد صحیح نامنفی باشند.' });
    }
    if (date !== undefined && Number.isNaN(new Date(date).getTime())) {
      return res.status(400).json({ message: 'تاریخ سفارش معتبر نیست.' });
    }

    const wasActive = isActive(existing.shippingStatus);
    const willBeActive = isActive(newShipping);

    // Build non-stock update data
    const data = {};
    if (unitPrice !== undefined) data.unitPrice = Number(unitPrice);
    if (unitCost !== undefined) data.unitCost = Number(unitCost);
    if (packagingCost !== undefined) data.packagingCost = Number(packagingCost);
    if (channel !== undefined) data.channel = String(channel).toUpperCase();
    if (paymentStatus !== undefined) data.paymentStatus = String(paymentStatus).toUpperCase();
    if (date !== undefined) data.date = new Date(date);
    if (note !== undefined) data.note = note ? String(note).trim() : null;

    // ── Auto stock transitions ──
    const order = await prisma.$transaction(async (tx) => {
      if (!wasActive && willBeActive) {
        // Cancelled → active: decrement by full newQty
        if (product) await decrementStock(tx, product, newQty);
        data.qty = newQty;
      } else if (wasActive && !willBeActive) {
        // Active → cancelled: restore old qty
        if (product) {
          await tx.product.update({
            where: { id: product.id },
            data: { stock: { increment: existing.qty } },
          });
        }
        data.qty = newQty;
      } else if (wasActive && willBeActive && newQty !== existing.qty) {
        // qty changed while active: adjust difference
        const diff = newQty - existing.qty;
        if (product && diff > 0) await decrementStock(tx, product, diff);
        else if (product && diff < 0) {
          await tx.product.update({
            where: { id: product.id },
            data: { stock: { increment: -diff } },
          });
        }
        data.qty = newQty;
      } else {
        data.qty = newQty;
      }

      data.shippingStatus = newShipping;
      return tx.order.update({ where: { id }, data });
    }).catch((e) => {
      throw e;
    });

    return res.json({ order });
  } catch (err) {
    if (err.message && err.message.includes('موجودی')) {
      return res.status(400).json({ message: err.message });
    }
    console.error('orders PUT error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// DELETE /api/orders/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.order.findFirst({
      where: { id, shopId: req.user.id },
    });
    if (!existing) {
      return res.status(404).json({ message: 'سفارش یافت نشد.' });
    }

    // ── Auto stock: restore if order was active ──
    await prisma.$transaction(async (tx) => {
      if (isActive(existing.shippingStatus)) {
        await tx.product.update({
          where: { id: existing.productId },
          data: { stock: { increment: existing.qty } },
        });
      }
      await tx.order.delete({ where: { id } });
    });

    return res.json({ message: 'سفارش حذف شد و موجودی انبار بازگردانده شد.' });
  } catch (err) {
    console.error('orders DELETE error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

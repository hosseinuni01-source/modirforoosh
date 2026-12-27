// ─────────────────────────────────────────────
// GET  /api/purchases      — list (tenant-scoped)
// POST /api/purchases      — create + auto stock increment + buyPrice update
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const { generatePurchaseCode } = require('../lib/helpers');

const router = express.Router();
router.use(requireAuth);

// GET /api/purchases
router.get('/', async (req, res) => {
  try {
    const { status, productId } = req.query;

    const where = { shopId: req.user.id };
    if (status) where.status = String(status).toUpperCase();
    if (productId) where.productId = productId;

    const purchases = await prisma.purchase.findMany({
      where,
      orderBy: { date: 'desc' },
      include: {
        product: { select: { id: true, name: true, code: true } },
      },
    });
    return res.json({ purchases });
  } catch (err) {
    console.error('purchases GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/purchases
router.post('/', async (req, res) => {
  try {
    const { supplier, productId, qty, unitCost, date, status } = req.body || {};

    if (!supplier || !String(supplier).trim()) {
      return res.status(400).json({ message: 'نام تأمین‌کننده الزامی است.' });
    }
    if (!productId) {
      return res.status(400).json({ message: 'محصول الزامی است.' });
    }

    const qtyInt = parseInt(qty, 10);
    if (!Number.isInteger(qtyInt) || qtyInt < 1) {
      return res.status(400).json({ message: 'تعداد باید عددی بزرگ‌تر از صفر باشد.' });
    }

    const unitCostInt = unitCost !== undefined ? parseInt(unitCost, 10) || 0 : undefined;
    if (unitCostInt === undefined || unitCostInt < 0) {
      return res.status(400).json({ message: 'قیمت خرید واحد باید عددی نامنفی باشد.' });
    }

    // Tenant check
    const product = await prisma.product.findFirst({
      where: { id: productId, shopId: req.user.id },
    });
    if (!product) {
      return res.status(404).json({ message: 'محصول یافت نشد.' });
    }

    const finalStatus = String(status || 'RECEIVED').toUpperCase();
    if (!['PENDING', 'RECEIVED', 'CANCELLED'].includes(finalStatus)) {
      return res.status(400).json({ message: 'وضعیت خرید معتبر نیست.' });
    }
    if (date && Number.isNaN(new Date(date).getTime())) {
      return res.status(400).json({ message: 'تاریخ خرید معتبر نیست.' });
    }

    // ── Auto stock: increment on RECEIVED purchase + update buyPrice ──
    const purchase = await prisma.$transaction(async (tx) => {
      if (finalStatus === 'RECEIVED') {
        await tx.product.update({
          where: { id: productId },
          data: {
            stock: { increment: qtyInt },
            buyPrice: unitCostInt,
          },
        });
      }
      return tx.purchase.create({
        data: {
          shopId: req.user.id,
          purchaseCode: generatePurchaseCode(),
          supplier: String(supplier).trim(),
          productId,
          qty: qtyInt,
          unitCost: unitCostInt,
          date: date ? new Date(date) : new Date(),
          status: finalStatus,
        },
      });
    });

    return res.status(201).json({ purchase });
  } catch (err) {
    console.error('purchases POST error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// Stock effect of a purchase exists only while it is RECEIVED.
// Editing/deleting reverses the old effect and applies the new one atomically.
async function reverseStock(tx, purchase) {
  if (purchase.status !== 'RECEIVED') return;
  const updated = await tx.product.updateMany({
    where: { id: purchase.productId, stock: { gte: purchase.qty } },
    data: { stock: { decrement: purchase.qty } },
  });
  if (updated.count === 0) {
    const err = new Error('موجودی فعلی محصول برای برگرداندن این خرید کافی نیست (بخشی از آن فروخته شده است).');
    err.statusCode = 400;
    throw err;
  }
}

// PUT /api/purchases/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { supplier, productId, qty, unitCost, date, status } = req.body || {};
    const existing = await prisma.purchase.findFirst({ where: { id, shopId: req.user.id } });
    if (!existing) return res.status(404).json({ message: 'فاکتور خرید یافت نشد.' });

    const data = {};
    if (supplier !== undefined) {
      if (!String(supplier).trim()) return res.status(400).json({ message: 'نام تأمین‌کننده الزامی است.' });
      data.supplier = String(supplier).trim();
    }
    if (qty !== undefined) {
      if (!Number.isInteger(Number(qty)) || Number(qty) < 1) {
        return res.status(400).json({ message: 'تعداد باید عددی بزرگ‌تر از صفر باشد.' });
      }
      data.qty = Number(qty);
    }
    if (unitCost !== undefined) {
      if (!Number.isInteger(Number(unitCost)) || Number(unitCost) < 0) {
        return res.status(400).json({ message: 'قیمت خرید واحد باید عددی نامنفی باشد.' });
      }
      data.unitCost = Number(unitCost);
    }
    if (status !== undefined) {
      const s = String(status).toUpperCase();
      if (!['PENDING', 'RECEIVED', 'CANCELLED'].includes(s)) {
        return res.status(400).json({ message: 'وضعیت خرید معتبر نیست.' });
      }
      data.status = s;
    }
    if (date !== undefined) {
      if (Number.isNaN(new Date(date).getTime())) return res.status(400).json({ message: 'تاریخ خرید معتبر نیست.' });
      data.date = new Date(date);
    }
    const newProductId = productId !== undefined ? productId : existing.productId;
    const product = await prisma.product.findFirst({ where: { id: newProductId, shopId: req.user.id } });
    if (!product) return res.status(404).json({ message: 'محصول یافت نشد.' });
    data.productId = newProductId;

    const merged = { ...existing, ...data };
    const purchase = await prisma.$transaction(async (tx) => {
      await reverseStock(tx, existing);
      if (merged.status === 'RECEIVED') {
        await tx.product.update({
          where: { id: merged.productId },
          data: { stock: { increment: merged.qty }, buyPrice: merged.unitCost },
        });
      }
      return tx.purchase.update({ where: { id }, data });
    });
    return res.json({ purchase });
  } catch (err) {
    if (err.statusCode === 400) return res.status(400).json({ message: err.message });
    console.error('purchases PUT error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// DELETE /api/purchases/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.purchase.findFirst({ where: { id, shopId: req.user.id } });
    if (!existing) return res.status(404).json({ message: 'فاکتور خرید یافت نشد.' });
    await prisma.$transaction(async (tx) => {
      await reverseStock(tx, existing);
      await tx.purchase.delete({ where: { id } });
    });
    return res.json({ message: 'فاکتور خرید حذف شد و موجودی اصلاح گردید.' });
  } catch (err) {
    if (err.statusCode === 400) return res.status(400).json({ message: err.message });
    console.error('purchases DELETE error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

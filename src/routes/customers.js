// ─────────────────────────────────────────────
// GET    /api/customers      — list (tenant-scoped, search by name/phone)
// POST   /api/customers      — create
// DELETE /api/customers/:id  — delete
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// GET /api/customers
router.get('/', async (req, res) => {
  try {
    const { search } = req.query;

    const where = { shopId: req.user.id };
    if (search) {
      where.OR = [
        { name: { contains: String(search) } },
        { phone: { contains: String(search) } },
        { instagram: { contains: String(search) } },
      ];
    }

    const customers = await prisma.customer.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { orders: true } } },
    });
    return res.json({ customers });
  } catch (err) {
    console.error('customers GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/customers
router.post('/', async (req, res) => {
  try {
    const { name, phone, city, address, instagram } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'نام مشتری الزامی است.' });
    }
    if (!phone || !String(phone).trim()) {
      return res.status(400).json({ message: 'شماره تماس مشتری الزامی است.' });
    }

    const phoneClean = String(phone).trim().replace(/[\s-]/g, '');
    if (!/^(\+98|0)?9\d{9}$/.test(phoneClean)) {
      return res.status(400).json({ message: 'شماره تماس معتبر نیست (مثال: 09121234567).' });
    }
    const duplicate = await prisma.customer.findFirst({
      where: { shopId: req.user.id, phone: phoneClean },
    });
    if (duplicate) {
      return res.status(409).json({ message: 'مشتری با این شماره تماس قبلاً ثبت شده است.' });
    }

    const customer = await prisma.customer.create({
      data: {
        shopId: req.user.id,
        name: String(name).trim(),
        phone: phoneClean,
        city: city ? String(city).trim() : null,
        address: address ? String(address).trim() : null,
        instagram: instagram ? String(instagram).trim() : null,
      },
    });
    return res.status(201).json({ customer });
  } catch (err) {
    console.error('customers POST error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// DELETE /api/customers/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.customer.findFirst({
      where: { id, shopId: req.user.id },
    });
    if (!existing) {
      return res.status(404).json({ message: 'مشتری یافت نشد.' });
    }

    const orderCount = await prisma.order.count({ where: { customerId: id } });
    if (orderCount > 0) {
      return res.status(400).json({
        message: `این مشتری ${orderCount} سفارش ثبت شده دارد و قابل حذف نیست.`,
      });
    }

    await prisma.customer.delete({ where: { id } });
    return res.json({ message: 'مشتری حذف شد.' });
  } catch (err) {
    console.error('customers DELETE error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// PUT /api/customers/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone, city, address, instagram } = req.body || {};
    const existing = await prisma.customer.findFirst({ where: { id, shopId: req.user.id } });
    if (!existing) return res.status(404).json({ message: 'مشتری یافت نشد.' });
    const data = {};
    if (name !== undefined) {
      if (!String(name).trim()) return res.status(400).json({ message: 'نام مشتری الزامی است.' });
      data.name = String(name).trim();
    }
    if (phone !== undefined) {
      const phoneClean = String(phone).trim().replace(/[\s-]/g, '');
      if (!/^(\+98|0)?9\d{9}$/.test(phoneClean)) {
        return res.status(400).json({ message: 'شماره تماس معتبر نیست (مثال: 09121234567).' });
      }
      const duplicate = await prisma.customer.findFirst({
        where: { shopId: req.user.id, phone: phoneClean, id: { not: id } },
      });
      if (duplicate) return res.status(409).json({ message: 'مشتری با این شماره تماس قبلاً ثبت شده است.' });
      data.phone = phoneClean;
    }
    if (city !== undefined) data.city = city ? String(city).trim() : null;
    if (address !== undefined) data.address = address ? String(address).trim() : null;
    if (instagram !== undefined) data.instagram = instagram ? String(instagram).trim() : null;
    const customer = await prisma.customer.update({ where: { id }, data });
    return res.json({ customer });
  } catch (err) {
    console.error('customers PUT error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

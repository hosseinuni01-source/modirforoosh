// ─────────────────────────────────────────────
// GET    /api/categories      — list (tenant-scoped)
// POST   /api/categories      — create
// DELETE /api/categories/:id  — delete
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// GET /api/categories
router.get('/', async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      where: { shopId: req.user.id },
      orderBy: { name: 'asc' },
      include: { _count: { select: { products: true } } },
    });
    return res.json({ categories });
  } catch (err) {
    console.error('categories GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/categories
router.post('/', async (req, res) => {
  try {
    const { name } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'نام دسته‌بندی الزامی است.' });
    }

    const duplicate = await prisma.category.findFirst({
      where: { shopId: req.user.id, name: String(name).trim() },
    });
    if (duplicate) {
      return res.status(409).json({ message: 'دسته‌بندی با این نام قبلاً ثبت شده است.' });
    }

    const category = await prisma.category.create({
      data: { shopId: req.user.id, name: String(name).trim() },
    });
    return res.status(201).json({ category });
  } catch (err) {
    console.error('categories POST error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// DELETE /api/categories/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const category = await prisma.category.findFirst({
      where: { id, shopId: req.user.id },
    });
    if (!category) {
      return res.status(404).json({ message: 'دسته‌بندی یافت نشد.' });
    }

    // Products keep existing (categoryId becomes null via SetNull)
    await prisma.category.delete({ where: { id } });
    return res.json({ message: 'دسته‌بندی حذف شد.' });
  } catch (err) {
    console.error('categories DELETE error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// PUT /api/categories/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ message: 'نام دسته‌بندی الزامی است.' });
    const existing = await prisma.category.findFirst({ where: { id, shopId: req.user.id } });
    if (!existing) return res.status(404).json({ message: 'دسته‌بندی یافت نشد.' });
    const duplicate = await prisma.category.findFirst({
      where: { shopId: req.user.id, name, id: { not: id } },
    });
    if (duplicate) return res.status(409).json({ message: 'دسته‌بندی با این نام قبلاً ثبت شده است.' });
    const category = await prisma.category.update({ where: { id }, data: { name } });
    return res.json({ category });
  } catch (err) {
    console.error('categories PUT error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

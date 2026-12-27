// ─────────────────────────────────────────────
// GET    /api/expenses      — list (tenant-scoped, filter by category, date range)
// POST   /api/expenses      — create
// DELETE /api/expenses/:id  — delete
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// GET /api/expenses
router.get('/', async (req, res) => {
  try {
    const { category, from, to } = req.query;

    const where = { shopId: req.user.id };
    if (category) where.category = String(category);
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) where.date.lte = new Date(to);
    }

    const expenses = await prisma.expense.findMany({
      where,
      orderBy: { date: 'desc' },
    });
    return res.json({ expenses });
  } catch (err) {
    console.error('expenses GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/expenses
router.post('/', async (req, res) => {
  try {
    const { title, category, amount, date, note } = req.body || {};

    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'عنوان هزینه الزامی است.' });
    }
    const amountInt = parseInt(amount, 10);
    if (!Number.isInteger(amountInt) || amountInt <= 0) {
      return res.status(400).json({ message: 'مبلغ باید عددی بزرگ‌تر از صفر باشد.' });
    }
    if (date && Number.isNaN(new Date(date).getTime())) {
      return res.status(400).json({ message: 'تاریخ معتبر نیست.' });
    }

    const expense = await prisma.expense.create({
      data: {
        shopId: req.user.id,
        title: String(title).trim(),
        category: category ? String(category).trim() : 'عمومی',
        amount: amountInt,
        date: date ? new Date(date) : new Date(),
        note: note ? String(note).trim() : null,
      },
    });
    return res.status(201).json({ expense });
  } catch (err) {
    console.error('expenses POST error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// DELETE /api/expenses/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.expense.findFirst({
      where: { id, shopId: req.user.id },
    });
    if (!existing) {
      return res.status(404).json({ message: 'هزینه یافت نشد.' });
    }

    await prisma.expense.delete({ where: { id } });
    return res.json({ message: 'هزینه حذف شد.' });
  } catch (err) {
    console.error('expenses DELETE error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// PUT /api/expenses/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { title, category, amount, date, note } = req.body || {};
    const existing = await prisma.expense.findFirst({ where: { id, shopId: req.user.id } });
    if (!existing) return res.status(404).json({ message: 'هزینه یافت نشد.' });
    const data = {};
    if (title !== undefined) {
      if (!String(title).trim()) return res.status(400).json({ message: 'عنوان هزینه الزامی است.' });
      data.title = String(title).trim();
    }
    if (category !== undefined) data.category = category ? String(category).trim() : 'عمومی';
    if (amount !== undefined) {
      const amountInt = Number(amount);
      if (!Number.isInteger(amountInt) || amountInt <= 0) {
        return res.status(400).json({ message: 'مبلغ باید عددی بزرگ‌تر از صفر باشد.' });
      }
      data.amount = amountInt;
    }
    if (date !== undefined) {
      if (Number.isNaN(new Date(date).getTime())) return res.status(400).json({ message: 'تاریخ معتبر نیست.' });
      data.date = new Date(date);
    }
    if (note !== undefined) data.note = note ? String(note).trim() : null;
    const expense = await prisma.expense.update({ where: { id }, data });
    return res.json({ expense });
  } catch (err) {
    console.error('expenses PUT error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

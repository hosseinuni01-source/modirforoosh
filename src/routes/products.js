// ─────────────────────────────────────────────
// GET    /api/products       — list (tenant-scoped, filter by categoryId, search)
// POST   /api/products       — create (FREE plan: max 5 products)
// PUT    /api/products/:id  — update
// DELETE /api/products/:id   — delete
// Supports dynamic `attributes` as JSON array [{key, value}]
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const {
  isPro,
  normalizeAttributes,
  parseAttributesSafe,
  FREE_PLAN_PRODUCT_LIMIT,
} = require('../lib/helpers');

const router = express.Router();
router.use(requireAuth);

// Prices/stock must be non-negative integers.
function nonNegInt(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// GET /api/products
router.get('/', async (req, res) => {
  try {
    const { categoryId, search, lowStock } = req.query;

    const where = { shopId: req.user.id };
    if (categoryId) where.categoryId = categoryId;
    if (search) {
      where.OR = [
        { name: { contains: String(search) } },
        { code: { contains: String(search) } },
      ];
    }

    let products = await prisma.product.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { category: { select: { id: true, name: true } } },
    });

    // Parse attributes JSON for response
    products = products.map((p) => ({ ...p, attributes: parseAttributesSafe(p.attributes) }));

    if (lowStock === 'true') {
      products = products.filter((p) => p.stock <= p.minStock);
    }

    return res.json({ products });
  } catch (err) {
    console.error('products GET error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// POST /api/products
router.post('/', async (req, res) => {
  try {
    const {
      categoryId, code, name, buyPrice, sellPrice, stock, minStock, baseSales30d, attributes,
    } = req.body || {};

    // ── FREE plan limit: max 5 products ──
    if (!isPro(req.user)) {
      const count = await prisma.product.count({ where: { shopId: req.user.id } });
      if (count >= FREE_PLAN_PRODUCT_LIMIT) {
        return res.status(403).json({
          message: 'ظرفیت پلن رایگان (۵ محصول) تکمیل شده است. لطفاً اشتراک خود را ارتقا دهید.',
        });
      }
    }

    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'نام محصول الزامی است.' });
    }

    // Validate category belongs to this shop
    if (categoryId) {
      const cat = await prisma.category.findFirst({
        where: { id: categoryId, shopId: req.user.id },
      });
      if (!cat) {
        return res.status(400).json({ message: 'دسته‌بندی نامعتبر است.' });
      }
    }

    // Safe-parse attributes
    let attributesJson = '[]';
    if (attributes !== undefined && attributes !== null) {
      try {
        attributesJson = normalizeAttributes(attributes);
      } catch (e) {
        return res.status(400).json({ message: e.message });
      }
    }

    const nums = {
      buyPrice: nonNegInt(buyPrice), sellPrice: nonNegInt(sellPrice),
      stock: nonNegInt(stock), minStock: nonNegInt(minStock),
      baseSales30d: nonNegInt(baseSales30d),
    };
    if (Object.values(nums).some((v) => v === null)) {
      return res.status(400).json({ message: 'قیمت، موجودی و حداقل موجودی باید عدد صحیح نامنفی باشند.' });
    }
    const codeClean = code ? String(code).trim() : '';
    if (codeClean) {
      const duplicate = await prisma.product.findFirst({
        where: { shopId: req.user.id, code: codeClean },
      });
      if (duplicate) {
        return res.status(409).json({ message: 'محصولی با این کد قبلاً ثبت شده است.' });
      }
    }

    const product = await prisma.product.create({
      data: {
        shopId: req.user.id,
        categoryId: categoryId || null,
        code: codeClean,
        name: String(name).trim(),
        ...nums,
        attributes: attributesJson,
      },
    });

    return res.status(201).json({
      product: { ...product, attributes: parseAttributesSafe(product.attributes) },
    });
  } catch (err) {
    console.error('products POST error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// PUT /api/products/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      categoryId, code, name, buyPrice, sellPrice, stock, minStock, baseSales30d, attributes,
    } = req.body || {};

    // Tenant check
    const existing = await prisma.product.findFirst({
      where: { id, shopId: req.user.id },
    });
    if (!existing) {
      return res.status(404).json({ message: 'محصول یافت نشد.' });
    }

    if (categoryId) {
      const cat = await prisma.category.findFirst({
        where: { id: categoryId, shopId: req.user.id },
      });
      if (!cat) {
        return res.status(400).json({ message: 'دسته‌بندی نامعتبر است.' });
      }
    }

    const data = {};
    if (categoryId !== undefined) data.categoryId = categoryId || null;
    if (code !== undefined) data.code = String(code).trim();
    if (name !== undefined) {
      if (!String(name).trim()) return res.status(400).json({ message: 'نام محصول نمی‌تواند خالی باشد.' });
      data.name = String(name).trim();
    }
    for (const [field, value] of Object.entries({ buyPrice, sellPrice, stock, minStock, baseSales30d })) {
      if (value !== undefined) {
        const n = nonNegInt(value, null);
        if (n === null) {
          return res.status(400).json({ message: 'قیمت، موجودی و حداقل موجودی باید عدد صحیح نامنفی باشند.' });
        }
        data[field] = n;
      }
    }
    if (data.code) {
      const duplicate = await prisma.product.findFirst({
        where: { shopId: req.user.id, code: data.code, id: { not: id } },
      });
      if (duplicate) {
        return res.status(409).json({ message: 'محصولی با این کد قبلاً ثبت شده است.' });
      }
    }
    if (attributes !== undefined) {
      try {
        data.attributes = normalizeAttributes(attributes);
      } catch (e) {
        return res.status(400).json({ message: e.message });
      }
    }

    const product = await prisma.product.update({ where: { id }, data });
    return res.json({
      product: { ...product, attributes: parseAttributesSafe(product.attributes) },
    });
  } catch (err) {
    console.error('products PUT error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

// DELETE /api/products/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.product.findFirst({
      where: { id, shopId: req.user.id },
    });
    if (!existing) {
      return res.status(404).json({ message: 'محصول یافت نشد.' });
    }

    const orderCount = await prisma.order.count({ where: { productId: id } });
    if (orderCount > 0) {
      return res.status(400).json({
        message: `این محصول در ${orderCount} سفارش استفاده شده و قابل حذف نیست. ابتدا سفارشات مرتبط را حذف کنید.`,
      });
    }

    await prisma.product.delete({ where: { id } });
    return res.json({ message: 'محصول حذف شد.' });
  } catch (err) {
    console.error('products DELETE error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

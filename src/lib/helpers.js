// ─────────────────────────────────────────────
// Shared helpers — plan limits, dynamic attributes (safe parse/stringify),
// reorder suggestion, date range for 30-day sales
// ─────────────────────────────────────────────
const prisma = require('./prisma');

const FREE_PLAN_PRODUCT_LIMIT = 5;
const FREE_PLAN_ORDER_LIMIT = 20;

/** Whether the shop currently has an active PRO plan (planExpiresAt in the future). */
function isPro(shop) {
  if (shop.plan !== 'PRO') return false;
  if (!shop.planExpiresAt) return false;
  return new Date(shop.planExpiresAt).getTime() > Date.now();
}

/**
 * Safely parse a JSON attributes string, validating it is an array
 * of { key, value } objects. Returns a normalized JSON string.
 */
function normalizeAttributes(raw) {
  // Accept array or JSON-string input
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('فرمت ویژگی‌ها (attributes) نامعتبر است.');
    }
  }
  if (parsed === null || parsed === undefined) parsed = [];
  if (!Array.isArray(parsed)) {
    throw new Error('attributes باید یک آرایه JSON باشد.');
  }
  const clean = parsed
    .filter((a) => a && typeof a === 'object' && !Array.isArray(a))
    .map((a) => ({
      key: String(a.key ?? '').slice(0, 100),
      value: String(a.value ?? '').slice(0, 200),
    }))
    .filter((a) => a.key.length > 0);
  return JSON.stringify(clean);
}

/** Safely parse a stored attributes JSON string into an array (never throws). */
function parseAttributesSafe(stored) {
  try {
    const parsed = JSON.parse(stored || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Generate a unique short order code per shop, e.g. "ORD-1F2A3B".
 */
function generateOrderCode() {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `ORD-${rand}`;
}

function generatePurchaseCode() {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `PRC-${rand}`;
}

/**
 * Compute reorder suggestions:
 * forecast30d = baseSales30d + active order qty (non-cancelled, last 30 days)
 * suggest reorder when stock < forecast * (leadDays/30) or stock <= minStock
 */
async function computeReorderSuggestions(shopId, leadDays) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const products = await prisma.product.findMany({ where: { shopId } });

  // Aggregate active-order qty per product over last 30 days
  const activeOrders = await prisma.order.findMany({
    where: {
      shopId,
      date: { gte: since },
      shippingStatus: { notIn: ['CANCELLED', 'RETURNED'] },
    },
    select: { productId: true, qty: true },
  });
  const soldByProduct = {};
  for (const o of activeOrders) {
    soldByProduct[o.productId] = (soldByProduct[o.productId] || 0) + o.qty;
  }

  const suggestions = [];
  for (const p of products) {
    const sold30d = soldByProduct[p.id] || 0;
    const forecast30d = p.baseSales30d + sold30d;
    const safetyStock = Math.ceil((forecast30d * leadDays) / 30);
    const needsReorder = p.stock <= p.minStock || (forecast30d > 0 && p.stock < safetyStock);
    if (needsReorder) {
      const suggestedQty = Math.max(safetyStock - p.stock, p.minStock - p.stock, 1);
      suggestions.push({
        productId: p.id,
        code: p.code,
        name: p.name,
        currentStock: p.stock,
        minStock: p.minStock,
        forecastSales30d: forecast30d,
        suggestedOrderQty: suggestedQty,
        reason:
          p.stock <= p.minStock
            ? 'موجودی به حداقل مجاز رسیده است'
            : 'موجودی برای پیش‌بینی فروش ۳۰ روزه کافی نیست',
      });
    }
  }
  // Best-sellers first
  suggestions.sort((a, b) => b.forecastSales30d - a.forecastSales30d);
  return suggestions;
}

module.exports = {
  FREE_PLAN_PRODUCT_LIMIT,
  FREE_PLAN_ORDER_LIMIT,
  isPro,
  normalizeAttributes,
  parseAttributesSafe,
  generateOrderCode,
  generatePurchaseCode,
  computeReorderSuggestions,
};

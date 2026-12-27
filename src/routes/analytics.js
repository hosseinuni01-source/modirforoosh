// ─────────────────────────────────────────────
// GET /api/analytics
// Financial dashboard:
//   - Revenue/profit count only PAID, non-cancelled orders (cash actually received)
//   - Net profit = paid revenue − COGS − packaging (per-order snapshot) − expenses
//   - Unpaid orders are reported separately as receivables
//   - Top products, sales by channel, order status breakdown
//   - Reorder suggestions for high-demand low-stock products
//   - Inventory valuation
// ─────────────────────────────────────────────
const express = require('express');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const { computeReorderSuggestions } = require('../lib/helpers');

const router = express.Router();
router.use(requireAuth);

// GET /api/analytics
router.get('/', async (req, res) => {
  try {
    const shopId = req.user.id;
    const { from, to } = req.query; // optional date range

    const dateFilter = {};
    if (from) dateFilter.gte = new Date(from);
    if (to) dateFilter.lte = new Date(to);
    const hasDate = from || to;

    // ── Orders (active = non-cancelled/returned) ──
    const ordersWhere = { shopId, shippingStatus: { notIn: ['CANCELLED', 'RETURNED'] } };
    if (hasDate) ordersWhere.date = dateFilter;

    const [orders, expensesRaw, products, allOrders, customersCount] = await Promise.all([
      prisma.order.findMany({
        where: ordersWhere,
        include: { product: { select: { id: true, name: true, code: true } } },
      }),
      prisma.expense.findMany({
        where: hasDate ? { shopId, date: dateFilter } : { shopId },
      }),
      prisma.product.findMany({ where: { shopId } }),
      prisma.order.findMany({ where: { shopId } }),
      prisma.customer.count({ where: { shopId } }),
    ]);

    // ── Core financials (paid orders only) ──
    const paidOrders = orders.filter((o) => o.paymentStatus === 'PAID');
    const unpaidOrders = orders.filter((o) => o.paymentStatus === 'PENDING');
    const totalRevenue = paidOrders.reduce((sum, o) => sum + o.unitPrice * o.qty, 0);
    const totalCOGS = paidOrders.reduce((sum, o) => sum + o.unitCost * o.qty, 0);
    const grossProfit = totalRevenue - totalCOGS;
    const totalPackagingCost = paidOrders.reduce((sum, o) => sum + (o.packagingCost || 0), 0);
    const totalExpenses = expensesRaw.reduce((sum, e) => sum + e.amount, 0);
    const netProfit = grossProfit - totalPackagingCost - totalExpenses;
    const unpaidRevenue = unpaidOrders.reduce((sum, o) => sum + o.unitPrice * o.qty, 0);

    // ── Order status breakdown (all orders, ignoring date filter for context) ──
    const statusCounts = {};
    for (const o of allOrders) {
      statusCounts[o.shippingStatus] = (statusCounts[o.shippingStatus] || 0) + 1;
    }

    // ── Sales by channel ──
    const channelStats = {};
    for (const o of paidOrders) {
      if (!channelStats[o.channel]) {
        channelStats[o.channel] = { count: 0, revenue: 0 };
      }
      channelStats[o.channel].count += 1;
      channelStats[o.channel].revenue += o.unitPrice * o.qty;
    }

    // ── Top products by revenue ──
    const productStats = {};
    for (const o of paidOrders) {
      if (!productStats[o.productId]) {
        productStats[o.productId] = {
          productId: o.productId,
          name: o.product?.name || 'نامشخص',
          code: o.product?.code || '',
          qtySold: 0,
          revenue: 0,
          profit: 0,
        };
      }
      productStats[o.productId].qtySold += o.qty;
      productStats[o.productId].revenue += o.unitPrice * o.qty;
      productStats[o.productId].profit += (o.unitPrice - o.unitCost) * o.qty - (o.packagingCost || 0);
    }
    const topProducts = Object.values(productStats)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    // ── Expenses by category ──
    const expenseByCategory = {};
    for (const e of expensesRaw) {
      const cat = e.category || 'عمومی';
      expenseByCategory[cat] = (expenseByCategory[cat] || 0) + e.amount;
    }

    // ── Inventory valuation ──
    const inventoryValue = products.reduce((sum, p) => sum + p.buyPrice * p.stock, 0);
    const totalStockUnits = products.reduce((sum, p) => sum + p.stock, 0);
    const lowStockCount = products.filter((p) => p.stock <= p.minStock).length;

    // ── Reorder suggestions ──
    const reorderSuggestions = await computeReorderSuggestions(shopId, req.user.defaultLeadDays);

    // ── Sales trend: last 7 days revenue ──
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const recentOrders = allOrders.filter(
      (o) =>
        new Date(o.date) >= sevenDaysAgo &&
        o.paymentStatus === 'PAID' &&
        !['CANCELLED', 'RETURNED'].includes(o.shippingStatus)
    );
    const dailyTrend = [];
    for (let i = 6; i >= 0; i--) {
      const dayStart = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
      const dayOrders = recentOrders.filter((o) => {
        const d = new Date(o.date);
        return d >= dayStart && d < dayEnd;
      });
      dailyTrend.push({
        date: dayStart.toISOString().slice(0, 10),
        orders: dayOrders.length,
        revenue: dayOrders.reduce((s, o) => s + o.unitPrice * o.qty, 0),
      });
    }

    return res.json({
      summary: {
        totalRevenue,
        totalCOGS,
        grossProfit,
        totalPackagingCost,
        totalExpenses,
        netProfit,
        paidOrderCount: paidOrders.length,
        unpaidOrderCount: unpaidOrders.length,
        unpaidRevenue,
        activeOrderCount: orders.length,
        totalOrderCount: allOrders.length,
        customersCount,
        productCount: products.length,
      },
      inventory: {
        inventoryValue,
        totalStockUnits,
        lowStockCount,
      },
      statusCounts,
      channelStats,
      topProducts,
      expenseByCategory,
      dailyTrend,
      reorderSuggestions,
    });
  } catch (err) {
    console.error('analytics error:', err);
    return res.status(500).json({ message: 'خطای داخلی سرور' });
  }
});

module.exports = router;

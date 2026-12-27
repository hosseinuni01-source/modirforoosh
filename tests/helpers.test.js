process.env.DATABASE_URL ||= 'file:./test.db?connection_limit=1';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  FREE_PLAN_PRODUCT_LIMIT,
  FREE_PLAN_ORDER_LIMIT,
  isPro,
  normalizeAttributes,
  parseAttributesSafe,
  generateOrderCode,
} = require('../src/lib/helpers');

test('free plan limits are 5 products and 20 orders', () => {
  assert.equal(FREE_PLAN_PRODUCT_LIMIT, 5);
  assert.equal(FREE_PLAN_ORDER_LIMIT, 20);
});

test('isPro only for PRO plan with future expiry', () => {
  assert.equal(isPro({ plan: 'FREE', planExpiresAt: new Date(Date.now() + 864e5) }), false);
  assert.equal(isPro({ plan: 'PRO', planExpiresAt: new Date(Date.now() - 864e5) }), false);
  assert.equal(isPro({ plan: 'PRO', planExpiresAt: new Date(Date.now() + 864e5) }), true);
  assert.equal(isPro({ plan: 'PRO', planExpiresAt: null }), false);
});

test('normalizeAttributes cleans and validates input', () => {
  assert.equal(normalizeAttributes(null), '[]');
  assert.equal(
    normalizeAttributes([{ key: 'رنگ', value: 'قرمز' }, { key: '', value: 'x' }, 'bad']),
    JSON.stringify([{ key: 'رنگ', value: 'قرمز' }])
  );
  assert.throws(() => normalizeAttributes('{not json'));
  assert.throws(() => normalizeAttributes('{"a":1}'));
});

test('parseAttributesSafe never throws', () => {
  assert.deepEqual(parseAttributesSafe('[]'), []);
  assert.deepEqual(parseAttributesSafe('broken'), []);
  assert.deepEqual(parseAttributesSafe(null), []);
});

test('order codes have ORD- prefix', () => {
  assert.match(generateOrderCode(), /^ORD-[A-Z0-9]{6}$/);
});

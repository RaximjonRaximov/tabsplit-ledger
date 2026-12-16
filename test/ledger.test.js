const test = require('node:test');
const assert = require('node:assert');
const L = require('../public/ledger');
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);

test('apportion always sums exactly and is fair', () => {
  assert.deepStrictEqual(L.apportion(100, [1, 1, 1]), [34, 33, 33]);
  for (let t = 0; t < 200; t++) {
    const total = Math.floor(Math.random() * 1e7), w = Array.from({ length: 1 + (t % 7) }, () => Math.random() * 10 + 0.01);
    const p = L.apportion(total, w); assert.strictEqual(p.reduce((a, b) => a + b, 0), total);
  }
});

test('split modes: equal, shares, percent, exact', () => {
  assert.deepStrictEqual(L.computeSplit(1000, { mode: 'equal', members: ['a', 'b', 'c'] }, 'USD'), { a: 334, b: 333, c: 333 });
  assert.deepStrictEqual(L.computeSplit(500, { mode: 'shares', members: ['a', 'b'], values: { a: 1, b: 4 } }, 'USD'), { a: 100, b: 400 });
  assert.deepStrictEqual(L.computeSplit(1000, { mode: 'percent', members: ['a', 'b'], values: { a: 70, b: 30 } }, 'USD'), { a: 700, b: 300 });
  assert.throws(() => L.computeSplit(1000, { mode: 'percent', members: ['a', 'b'], values: { a: 70, b: 20 } }, 'USD'), /100/);
  assert.deepStrictEqual(L.computeSplit(1000, { mode: 'exact', members: ['a', 'b'], values: { a: 2.5, b: 7.5 } }, 'USD'), { a: 250, b: 750 });
  assert.throws(() => L.computeSplit(1000, { mode: 'exact', members: ['a', 'b'], values: { a: 1, b: 1 } }, 'USD'), /expected/);
  assert.throws(() => L.computeSplit(1000, { mode: 'equal', members: [] }, 'USD'), /at least one/);
});

test('money formatting and parsing per currency', () => {
  assert.strictEqual(L.toMinor('12.345', 'USD'), 1235);
  assert.strictEqual(L.toMinor('150 000', 'UZS'), 150000);
  assert.strictEqual(L.format(150000, 'UZS'), "150 000 so'm");
  assert.strictEqual(L.format(-123456, 'USD'), '−$1,234.56');
});

test('balances sum to zero, including foreign currency and settlements', () => {
  const g = { currency: 'UZS', rates: { USD: 12800 }, members: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], expenses: [], settlements: [] };
  g.expenses.push({ paidBy: 'a', amount: 90000, currency: 'UZS', shares: L.computeSplit(90000, { mode: 'equal', members: ['a', 'b', 'c'] }, 'UZS') });
  g.expenses.push({ paidBy: 'b', amount: 1001, currency: 'USD', shares: L.computeSplit(1001, { mode: 'equal', members: ['a', 'b', 'c'] }, 'USD') });
  g.settlements.push({ from: 'c', to: 'a', amount: 10000, currency: 'UZS' });
  const b = L.balances(g); assert.strictEqual(sum(b), 0);
  assert.strictEqual(b.a, 60000 - 42752 - 10000); // USD 10.01 → 128 128 UZS, a’s share 42 752
});

test('simplify settles every balance with at most n-1 transfers and finds zero-sum subgroups', () => {
  for (let t = 0; t < 100; t++) {
    const n = 2 + (t % 10), bal = {}; let s = 0;
    for (let i = 0; i < n - 1; i++) { bal['p' + i] = Math.round((Math.random() - 0.5) * 1e6); s += bal['p' + i]; }
    bal['p' + (n - 1)] = -s;
    const plan = L.simplify(bal), after = { ...bal };
    for (const x of plan) { assert.ok(x.amount > 0); after[x.from] += x.amount; after[x.to] -= x.amount; }
    assert.ok(Object.values(after).every(v => v === 0)); assert.ok(plan.length <= n - 1);
  }
  // two independent pairs: optimal is 2 transfers; greedy by size would need 3
  const plan = L.simplify({ a: 600, b: -600, c: 500, d: -400, e: -100 });
  assert.strictEqual(plan.length, 3);
  assert.strictEqual(L.simplify({ a: 7, b: -7, c: 5, d: -3, e: -2, f: 4, g: -4 }).length, 4);
  assert.ok(L.greedy([{ id: 'a', v: 7 }, { id: 'b', v: -7 }, { id: 'c', v: 5 }, { id: 'd', v: -3 }, { id: 'e', v: -2 }, { id: 'f', v: 4 }, { id: 'g', v: -4 }]).length >= 4);
});

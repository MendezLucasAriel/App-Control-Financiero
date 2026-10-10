import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toUsd, toBase, conversionRate, computeUsdAverage,
  tradeCashAmount, replayPositions, valuate, daysBetween,
  validateAllocations, bucketize, compareAllocations, suggestRebalance, strategyOverlap
} from './portfolio.js';

// ---------------- F1A ----------------
test('toBase converts between ARS, USD and USDT', () => {
  assert.equal(toBase(1250, 'ARS', 'USD', 1250, 1), 1);
  assert.equal(toBase(10, 'USD', 'ARS', 1250, 1), 12500);
  assert.equal(toBase(10, 'USDT', 'USD', 1250, 0.99), 9.9);
  assert.equal(toBase(100, 'ARS', 'USD', null, 1), null);
  assert.equal(toBase(100, 'ARS', 'ARS', null, 1), 100);
  assert.equal(toUsd(5, 'USD', null), 5);
});

test('conversionRate is always ARS per USD, in both directions', () => {
  assert.equal(conversionRate({ from_currency: 'ARS', from_amount: 1200000, to_currency: 'USD', to_amount: 1000 }), 1200);
  assert.equal(conversionRate({ from_currency: 'USD', from_amount: 1000, to_currency: 'ARS', to_amount: 1300000 }), 1300);
  assert.equal(conversionRate({ from_currency: 'USD', from_amount: 100, to_currency: 'USDT', to_amount: 99 }), null);
});

test('USD average: two buys give 1250', () => {
  const r = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1200000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-02-01', from_currency: 'ARS', from_amount: 1300000, to_currency: 'USD', to_amount: 1000, fee: 0 }
  ]);
  assert.equal(r.avg_rate, 1250);
  assert.equal(r.usd_held, 2000);
});

test('USD average is over the CURRENT holding (buy, sell all, buy again)', () => {
  const r = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1000000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-02-01', from_currency: 'USD', from_amount: 1000, to_currency: 'ARS', to_amount: 1100000, fee: 0 },
    { id: 3, date: '2026-03-01', from_currency: 'ARS', from_amount: 1500000, to_currency: 'USD', to_amount: 1000, fee: 0 }
  ]);
  assert.equal(r.avg_rate, 1500);
  assert.equal(r.realized_ars, 100000);
});

test('USD average: partial sell keeps the average; ARS fee adds to cost', () => {
  const r = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1200000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-01-02', from_currency: 'ARS', from_amount: 1300000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 3, date: '2026-01-03', from_currency: 'USD', from_amount: 500, to_currency: 'ARS', to_amount: 700000, fee: 0 }
  ]);
  assert.equal(r.avg_rate, 1250);
  assert.equal(r.usd_held, 1500);
  assert.equal(r.realized_ars, 75000);

  const f = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1000000, to_currency: 'USD', to_amount: 1000, fee: 10000, fee_currency: 'ARS' }
  ]);
  assert.equal(f.avg_rate, 1010);
});

test('USD average: USDT counts as USD using usdt rate; swaps ignored; unmatched sells reported', () => {
  const r = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1250000, to_currency: 'USDT', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-01-02', from_currency: 'USDT', from_amount: 500, to_currency: 'USD', to_amount: 498, fee: 0 }
  ], 1);
  assert.equal(r.avg_rate, 1250);
  assert.equal(r.usd_held, 1000);

  const u = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'USD', from_amount: 100, to_currency: 'ARS', to_amount: 130000, fee: 0 }
  ]);
  assert.equal(u.unmatched_usd_sold, 100);
  assert.equal(u.avg_rate, null);
});

// ---------------- F2A ----------------
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);
const T = (id, trade_type, quantity, price, fee, date) => ({ id, trade_type, quantity, price, fee, date });

test('AAPL case from the original plan (PPP 150.15 -> 160.15, PnL 98.25)', () => {
  const t1 = T(1, 'buy', '10', 150, 1.5, '2026-01-01');
  const t2 = T(2, 'buy', '10', 170, 1.5, '2026-01-02');
  const t3 = T(3, 'sell', '5', 180, 1, '2026-01-03');
  assert.equal(replayPositions([t1]).avg_price, 150.15);
  assert.equal(replayPositions([t1, t2]).avg_price, 160.15);
  const r = replayPositions([t1, t2, t3]);
  assert.equal(r.trade_results[3].realized_pnl, 98.25);
  assert.equal(r.realized_pnl, 98.25);
  assert.equal(r.avg_price, 160.15);
  assert.equal(r.cost_basis, 2402.25);
  assert.equal(r.quantity, '15');
  assert.equal(r.trade_results[1].cash_amount, -1501.5);
  assert.equal(r.trade_results[3].cash_amount, 899);
});

test('BTC with 12 decimals keeps exact quantity', () => {
  const r = replayPositions([T(1, 'buy', '0.000045123987', 65000, 0.5, '2026-01-01')]);
  assert.equal(r.quantity, '0.000045123987');
  close(r.cost_basis, 3.433059155);
  close(r.avg_price, 76080.58115520688, 1e-6);
});

test('buy 0.1 + 0.2 and sell 0.3 closes the position exactly', () => {
  const r = replayPositions([
    T(1, 'buy', '0.1', 10, 0, '2026-01-01'),
    T(2, 'buy', '0.2', 10, 0, '2026-01-02'),
    T(3, 'sell', '0.3', 12, 0, '2026-01-03')
  ]);
  assert.equal(r.quantity, '0');
  assert.equal(r.is_closed, true);
  assert.equal(r.cost_basis, 0);
  assert.equal(r.avg_price, null);
  close(r.realized_pnl, 0.6);
});

test('big quantity keeps all digits', () => {
  const r = replayPositions([T(1, 'buy', '123456789.123456789012', 0.00001, 0, '2026-01-01')]);
  assert.equal(r.quantity, '123456789.123456789012');
});

test('selling more than held throws INSUFFICIENT_QUANTITY', () => {
  assert.throws(
    () => replayPositions([T(1, 'buy', '1', 10, 0, '2026-01-01'), T(2, 'sell', '2', 10, 0, '2026-01-02')]),
    (err) => err.code === 'INSUFFICIENT_QUANTITY' && err.tradeId === 2 && err.available === '1'
  );
});

test('trades are replayed by date, not by insertion order (backdated buy)', () => {
  const r = replayPositions([
    T(1, 'buy', '10', 100, 0, '2026-01-01'),
    T(2, 'sell', '10', 120, 0, '2026-03-01'),
    T(3, 'buy', '10', 80, 0, '2026-02-01') // loaded later but happened before the sell
  ]);
  assert.equal(r.trade_results[2].realized_pnl, 300);
  assert.equal(r.quantity, '10');
  assert.equal(r.avg_price, 90);
});

test('removing a middle trade recomputes the average', () => {
  const r = replayPositions([T(1, 'buy', '10', 150, 1.5, '2026-01-01'), T(3, 'sell', '5', 180, 1, '2026-01-03')]);
  assert.equal(r.avg_price, 150.15);
  assert.equal(r.trade_results[3].realized_pnl, 148.25);
});

test('bonds use price_divisor 100', () => {
  const cash = tradeCashAmount(T(1, 'buy', '1000', 58.2, 0, '2026-01-01'), 100);
  assert.equal(Number(cash.toString()), -582);
  const pos = replayPositions([T(1, 'buy', '1000', 58.2, 0, '2026-01-01')], 100);
  assert.equal(pos.cost_basis, 582);
  assert.equal(pos.avg_price, 58.2);
  const v = valuate(pos, { asset_type: 'bond', current_price: 61.3, price_divisor: 100 }, '2026-02-01');
  assert.equal(v.value, 613);
  close(v.unrealized_pnl, 31);
});

test('valuate: no price -> valued at cost; plazo fijo accrues TNA', () => {
  const pos = replayPositions([T(1, 'buy', '1000000', 1, 0, '2026-01-01')]);
  const noPrice = valuate(pos, { asset_type: 'stock', current_price: null, price_divisor: 1 }, '2026-02-01');
  assert.equal(noPrice.valued_at_cost, true);
  assert.equal(noPrice.value, 1000000);

  const pf = valuate(pos, { asset_type: 'plazo_fijo', current_price: null, price_divisor: 1, rate_tna: 36.5, maturity_date: '2026-01-31' }, '2026-03-01');
  close(pf.value, 1030000); // capped at maturity: 30 days * 36.5% / 365 = 3%
  assert.equal(daysBetween('2026-01-01', '2026-01-31'), 30);
});

// ---------------- F3A ----------------
const allWeather = [
  { asset_id: 1, asset_type: null, target_weight_pct: 40, label: 'VOO' },
  { asset_id: null, asset_type: 'bond', target_weight_pct: 30, label: 'Bonos' },
  { asset_id: null, asset_type: 'crypto', target_weight_pct: 15, label: 'Cripto' },
  { asset_id: null, asset_type: 'cash', target_weight_pct: 15, label: 'Liquidez' }
];

test('validateAllocations: sum tolerance and exclusivity', () => {
  assert.equal(validateAllocations(allWeather), null);
  assert.equal(validateAllocations([{ asset_type: 'stock', target_weight_pct: 99.995 }]), null);
  assert.match(validateAllocations([
    { asset_type: 'stock', target_weight_pct: 50 }, { asset_type: 'bond', target_weight_pct: 50.02 }
  ]), /100%/);
  assert.match(validateAllocations([{ asset_id: 1, asset_type: 'stock', target_weight_pct: 100 }]), /no ambos/);
  assert.match(validateAllocations([
    { asset_type: 'stock', target_weight_pct: 50 }, { asset_type: 'stock', target_weight_pct: 50 }
  ]), /repetidas/);
});

test('bucketize + compareAllocations', () => {
  const positions = [
    { asset_id: 1, asset_type: 'etf', value_base: 4800 },
    { asset_id: 2, asset_type: 'bond', value_base: 2100 },
    { asset_id: 3, asset_type: 'crypto', value_base: 1400 },
    { asset_id: 4, asset_type: 'stock', value_base: 0 }
  ];
  const { buckets, total } = bucketize(positions, 1700, allWeather);
  assert.equal(total, 10000);
  const rows = compareAllocations(buckets, total, allWeather);
  const voo = rows.find((r) => r.key === 'asset:1');
  assert.equal(voo.actual_pct, 48);
  assert.equal(voo.diff_pct, 8);
  close(rows.reduce((s, r) => s + r.actual_pct, 0), 100);
});

test('suggestRebalance only with contribution (no sells)', () => {
  const { buckets, total } = bucketize([
    { asset_id: 1, asset_type: 'etf', value_base: 4800 },
    { asset_id: 2, asset_type: 'bond', value_base: 2100 },
    { asset_id: 3, asset_type: 'crypto', value_base: 1400 }
  ], 1700, allWeather);
  const rows = compareAllocations(buckets, total, allWeather);
  const r = suggestRebalance(rows, total, 500, false);
  close(r.actions.reduce((s, a) => s + a.amount, 0), 500);
  assert.ok(r.actions.every((a) => a.action === 'buy'));
  assert.ok(!r.actions.find((a) => a.key === 'asset:1'));
});

test('suggestRebalance with sells balances to targets', () => {
  const rows = compareAllocations({ 'type:stock': 80, 'type:bond': 20, unassigned: 0 }, 100, [
    { asset_type: 'stock', asset_id: null, target_weight_pct: 50, label: 'Acciones' },
    { asset_type: 'bond', asset_id: null, target_weight_pct: 50, label: 'Bonos' }
  ]);
  const r = suggestRebalance(rows, 100, 0, true);
  assert.deepEqual(r.actions.map((a) => [a.key, a.action, a.amount]), [['type:stock', 'sell', 30], ['type:bond', 'buy', 30]]);
});

test('strategyOverlap', () => {
  assert.equal(strategyOverlap(allWeather, allWeather), 100);
  assert.equal(strategyOverlap(
    [{ asset_type: 'stock', asset_id: null, target_weight_pct: 70 }, { asset_type: 'bond', asset_id: null, target_weight_pct: 30 }],
    [{ asset_type: 'stock', asset_id: null, target_weight_pct: 40 }, { asset_type: 'crypto', asset_id: null, target_weight_pct: 60 }]
  ), 40);
});

test('USD average: same-date sorting tiebreakers and foreign currency fees', () => {
  // Same date: order must resolve by ID (buy with id 1 before sell with id 2)
  const cBuy = { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1000000, to_currency: 'USD', to_amount: 1000, fee: 0 };
  const cSell = { id: 2, date: '2026-01-01', from_currency: 'USD', from_amount: 500, to_currency: 'ARS', to_amount: 600000, fee: 0 };
  const sortedResult = computeUsdAverage([cSell, cBuy]);
  assert.equal(sortedResult.unmatched_usd_sold, 0);
  assert.equal(sortedResult.usd_held, 500);

  // Buy USD with foreign currency fee (USD or USDT fee deducted from USD received)
  const buyWithUsdFee = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1000000, to_currency: 'USD', to_amount: 1000, fee: 10, fee_currency: 'USD' }
  ]);
  assert.equal(buyWithUsdFee.usd_held, 990);
  close(buyWithUsdFee.avg_rate, 1000000 / 990);

  const buyWithUsdtFee = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1000000, to_currency: 'USD', to_amount: 1000, fee: 10, fee_currency: 'USDT' }
  ], 0.9);
  assert.equal(buyWithUsdtFee.usd_held, 991); // 1000 - (10 * 0.9)

  // Sell USD with foreign currency fee (adds to USD sold)
  const sellWithUsdFee = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1200000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-01-02', from_currency: 'USD', from_amount: 400, to_currency: 'ARS', to_amount: 500000, fee: 10, fee_currency: 'USD' }
  ]);
  assert.equal(sellWithUsdFee.usd_held, 590); // 1000 - (400 + 10)
});

test('valuate: zero cost basis and plazo fijo accrual edge cases', () => {
  // Zero cost basis position
  const zeroPos = { quantity: '10', cost_basis: 0, is_closed: false };
  const vZero = valuate(zeroPos, { asset_type: 'stock', current_price: 15, price_divisor: 1 }, '2026-01-01');
  assert.equal(vZero.unrealized_pnl_pct, null);
  assert.equal(vZero.unrealized_pnl, 150);

  // Plazo fijo without rate -> valued at cost
  const pfNoRate = valuate(
    { quantity: '1000', cost_basis: 1000, is_closed: false, opened_at: '2026-01-01' },
    { asset_type: 'plazo_fijo', rate_tna: null, current_price: null, price_divisor: 1 },
    '2026-02-01'
  );
  assert.equal(pfNoRate.valued_at_cost, true);
  assert.equal(pfNoRate.value, 1000);

  // Plazo fijo before maturity date (interest accrues until today, not maturity)
  const pfActive = valuate(
    { quantity: '1000000', cost_basis: 1000000, is_closed: false, opened_at: '2026-01-01' },
    { asset_type: 'plazo_fijo', rate_tna: 36.5, maturity_date: '2026-01-31' },
    '2026-01-15'
  );
  // 14 days accrual: 14 * 36.5% / 365 = 1.4% -> 1014000
  close(pfActive.value, 1014000);
});

test('validateAllocations edge cases: null array, 100% boundary, tolerance margin', () => {
  assert.match(validateAllocations(null), /al menos una asignación/);
  assert.match(validateAllocations([]), /al menos una asignación/);
  assert.equal(validateAllocations([{ asset_type: 'stock', target_weight_pct: 100 }]), null);
  // Sum of 100.009 across two allocations is within WEIGHT_TOLERANCE (0.01)
  assert.equal(validateAllocations([
    { asset_type: 'stock', target_weight_pct: 50.004 },
    { asset_type: 'bond', target_weight_pct: 50.005 }
  ]), null);
  assert.match(validateAllocations([{ asset_type: 'stock', target_weight_pct: 0 }]), /mayor a 0/);
});

test('compareAllocations: zero total and unassigned bucket handling', () => {
  // Empty portfolio (total 0)
  const rowsZero = compareAllocations({ 'type:stock': 0, unassigned: 0 }, 0, [
    { asset_type: 'stock', asset_id: null, target_weight_pct: 100, label: 'Acciones' }
  ]);
  assert.equal(rowsZero.length, 1);
  assert.equal(rowsZero[0].actual_pct, 0);

  // Non-zero unassigned bucket produces unassigned row
  const rowsUnassigned = compareAllocations({ 'type:stock': 80, unassigned: 20 }, 100, [
    { asset_type: 'stock', asset_id: null, target_weight_pct: 100, label: 'Acciones' }
  ]);
  assert.equal(rowsUnassigned.length, 2);
  const unassignedRow = rowsUnassigned.find((r) => r.key === 'unassigned');
  assert.ok(unassignedRow);
  assert.equal(unassignedRow.actual_value, 20);
  assert.equal(unassignedRow.actual_pct, 20);
});

test('suggestRebalance: zero contribution returns empty actions without allocating', () => {
  const rows = compareAllocations({ 'type:stock': 40, 'type:bond': 60, unassigned: 0 }, 100, [
    { asset_type: 'stock', asset_id: null, target_weight_pct: 50, label: 'Acciones' },
    { asset_type: 'bond', asset_id: null, target_weight_pct: 50, label: 'Bonos' }
  ]);
  // Deficit exists (D = 10 for stock), but contribution is 0
  const r = suggestRebalance(rows, 100, 0, false);
  assert.deepEqual(r.actions, []);
  assert.equal(r.unallocated, 0);
});



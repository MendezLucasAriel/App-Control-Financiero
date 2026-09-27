import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toUsd, toBase, conversionRate, computeUsdAverage,
  tradeCashAmount, replayPositions, valuate, daysBetween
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

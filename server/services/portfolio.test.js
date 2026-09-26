import test from 'node:test';
import assert from 'node:assert/strict';
import { toUsd, toBase, conversionRate, computeUsdAverage } from './portfolio.js';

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

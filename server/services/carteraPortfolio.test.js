import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregatePortfolio } from './carteraPortfolio.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// Invented positions in the shape of loadCarteraPositions.
const pos = (assetId, accountId, currency, quantity, cost, value, extra = {}) => ({
  asset_id: assetId, account_id: accountId, account_name: `Cuenta ${accountId}`, listing_id: assetId * 10,
  ticker: `ZZ${assetId}`, asset_name: `Activo ${assetId}`, asset_class: 'stock', currency, quantity,
  avg_price: null, cost_basis: cost, value, unrealized_pnl: value - cost, price_missing: false, is_closed: false, ...extra
});
const assets = [
  { id: 1, name: 'Activo 1', asset_class: 'stock', listings: [{ ticker: 'ZZ1', is_primary: 1 }], my_call: 'BUY' },
  { id: 2, name: 'Activo 2', asset_class: 'etf', listings: [{ ticker: 'ZZ2', is_primary: 1 }] }
];

test('aggregates per asset across accounts, with weights over positions plus cash', () => {
  const r = aggregatePortfolio({
    positions: [
      pos(1, 7, 'USD', '2', 200, 300),
      pos(1, 8, 'USD', '0.5', 50, 75),
      pos(2, 7, 'USD', '10', 600, 500, { price_missing: true })
    ],
    assets,
    cash: { ARS: 0, USD: 125, USDT: 0 },
    base: 'USD'
  });
  assert.equal(r.rows.length, 2);
  const [a1, a2] = r.rows;
  assert.equal(a1.asset_id, 2); // sorted by value: 500 (asset 2) before 375 (asset 1)
  assert.equal(a2.quantity, '2.5');
  assert.equal(a2.value_base, 375);
  assert.equal(a2.unrealized_pnl_base, 125);
  close(a2.unrealized_return, 0.5);
  assert.equal(a2.my_call, 'BUY');
  assert.equal(a2.positions.length, 2);
  assert.equal(r.summary.total_value, 1000);
  close(a1.weight, 0.5);
  close(r.summary.cash_weight, 0.125);
  assert.equal(r.summary.unrealized_pnl, 25);
  assert.equal(r.summary.positions_count, 2);
  assert.equal(r.summary.price_missing_count, 1);
  assert.equal(r.warnings.length, 1);
});

test('ARS amounts need the reference rate', () => {
  const input = {
    positions: [pos(1, 7, 'ARS', '1', 1000, 1500)],
    assets,
    cash: { ARS: 0, USD: 10, USDT: 0 },
    base: 'USD'
  };
  const noRate = aggregatePortfolio(input);
  assert.equal(noRate.summary.total_value, null);
  assert.equal(noRate.rows[0].weight, null);
  assert.match(noRate.warnings[0], /cotización/);
  const withRate = aggregatePortfolio({ ...input, arsPerUsd: 1000 });
  close(withRate.summary.total_value, 11.5);
  close(withRate.rows[0].value_base, 1.5);
});

test('closed positions and empty portfolios', () => {
  const r = aggregatePortfolio({ positions: [pos(1, 7, 'USD', '0', 0, 0, { is_closed: true })], assets, cash: {}, base: 'USD' });
  assert.equal(r.rows.length, 0);
  assert.equal(r.summary.total_value, 0);
  assert.equal(r.summary.unrealized_return, null);
});

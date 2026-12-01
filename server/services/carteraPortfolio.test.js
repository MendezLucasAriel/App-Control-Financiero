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
  close(a2.avg_price_base, 100);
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

test('computes cash_by_account, weight_account, avg_price_base, DCA fields and separates third-party custody', () => {
  const exclusionsMap = new Map([
    ['20:8', { custody_group_id: 99, group_name: 'Juli', group_color: '#f59e0b', notes: 'Ahorro Juli' }]
  ]);
  const r = aggregatePortfolio({
    positions: [
      pos(1, 7, 'USD', '4', 400, 600, {
        avg_price: 100,
        buy_count: 3,
        min_buy_price: 90,
        max_buy_price: 115,
        first_buy_date: '2026-01-10',
        last_buy_date: '2026-03-10'
      }),
      pos(2, 8, 'USD', '5', 250, 300, { listing_id: 20, avg_price: 50 }) // excluded -> Juli
    ],
    assets,
    cashByAccount: [
      { account_id: 7, account_name: 'IBKR', ARS: 0, USD: 400, USDT: 0 },
      { account_id: 8, account_name: 'Binance', ARS: 0, USD: 0, USDT: 0 }
    ],
    exclusionsMap,
    base: 'USD'
  });

  // Own portfolio only has Asset 1 ($600) + IBKR cash ($400) = $1000
  assert.equal(r.rows.length, 1);
  assert.equal(r.summary.total_value, 1000);
  const row = r.rows[0];
  close(row.avg_price_base, 100);
  const sp = row.positions[0];
  close(sp.value_base, 600);
  close(sp.cost_base, 400);
  close(sp.avg_price_base, 100);
  close(sp.weight_total, 0.6);
  close(sp.weight_account, 0.6); // 600 / (600 + 400)
  assert.equal(sp.buy_count, 3);
  assert.equal(sp.min_buy_price, 90);
  assert.equal(sp.max_buy_price, 115);
  assert.equal(sp.first_buy_date, '2026-01-10');
  assert.equal(sp.last_buy_date, '2026-03-10');

  // cash_by_account
  const ibkr = r.cash_by_account.find((a) => a.account_id === 7);
  assert.ok(ibkr);
  close(ibkr.cash_base, 400);
  close(ibkr.positions_base, 600);
  close(ibkr.account_total_base, 1000);
  close(ibkr.weight_total, 1);

  // third_party
  close(r.third_party.total_value_base, 300);
  assert.equal(r.third_party.groups.length, 1);
  assert.equal(r.third_party.groups[0].name, 'Juli');
  close(r.third_party.groups[0].total_value_base, 300);
  close(r.third_party.groups[0].total_cost_base, 250);
  close(r.third_party.groups[0].unrealized_pnl_base, 50);
  assert.equal(r.third_party.groups[0].positions.length, 1);
  assert.equal(r.third_party.groups[0].positions[0].custody_notes, 'Ahorro Juli');
});

test('computes daily variation (day_change_base, day_change_pct) and realized_pnl_total across open and closed positions', () => {
  const r = aggregatePortfolio({
    positions: [
      pos(1, 7, 'USD', '10', 1000, 1100, {
        realized_pnl: 50,
        price: { price: 110, prev_close: 100, change_pct: 10, currency: 'USD' }
      }),
      pos(2, 7, 'USD', '0', 0, 0, {
        is_closed: true,
        realized_pnl: 250
      })
    ],
    assets,
    cash: { ARS: 0, USD: 0, USDT: 0 },
    base: 'USD'
  });

  assert.equal(r.rows.length, 1);
  close(r.rows[0].day_change_base, 100);
  close(r.rows[0].day_change_pct, 10);
  close(r.summary.day_change_base, 100);
  close(r.summary.day_change_pct, 10);
  close(r.summary.realized_pnl_total, 300);
});

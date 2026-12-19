import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRADE_RANGE_KEYS,
  resolveDateRange,
  computeExternalCapitalFlows,
  computeCapitalOrigin
} from './carteraCapital.js';

test('resolveDateRange handles all 15 extended ranges accurately', () => {
  assert.equal(TRADE_RANGE_KEYS.length, 15);
  const today = '2026-05-15';
  assert.deepEqual(resolveDateRange('1s', today), { key: '1s', from: '2026-05-08', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('2s', today), { key: '2s', from: '2026-05-01', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('MTD', today), { key: 'MTD', from: '2026-05-01', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('1m', today), { key: '1m', from: '2026-04-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('3m', today), { key: '3m', from: '2026-02-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('6m', today), { key: '6m', from: '2025-11-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('YTD', today), { key: 'YTD', from: '2026-01-01', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('1a', today), { key: '1a', from: '2025-05-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('2a', today), { key: '2a', from: '2024-05-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('3a', today), { key: '3a', from: '2023-05-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('5a', today), { key: '5a', from: '2021-05-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('7a', today), { key: '7a', from: '2019-05-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('10a', today), { key: '10a', from: '2016-05-15', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('DTD', today), { key: 'DTD', from: '2020-01-01', to: '2026-05-15' });
  assert.deepEqual(resolveDateRange('DTD', '2031-03-10'), { key: 'DTD', from: '2030-01-01', to: '2031-03-10' });
  assert.deepEqual(resolveDateRange('Todo', today), { key: 'Todo', from: null, to: '2026-05-15' });

  // End-of-month clamping (March 31 -> 1m -> Feb 28; Leap day Feb 29 -> 2a -> Feb 28)
  assert.equal(resolveDateRange('1m', '2026-03-31').from, '2026-02-28');
  assert.equal(resolveDateRange('2a', '2024-02-29').from, '2022-02-28');
});

test('computeExternalCapitalFlows counts external flows, ignores internal broker transfers and subtracts third-party cost', () => {
  const res = computeExternalCapitalFlows({
    brokerAccountIds: [1, 2],
    thirdPartyCostBase: 500,
    base: 'USD',
    arsPerUsd: 1000,
    usdtRate: 1,
    movements: [
      { account_id: 1, currency: 'USD', amount: 5000, kind: 'opening', counterpart_account_id: null, counterpart_account_type: null },
      { account_id: 1, currency: 'USD', amount: 2000, kind: 'transfer_in', counterpart_account_id: 10, counterpart_account_type: 'bank' },
      // Internal transfer between broker 1 and broker 2 must be ignored
      { account_id: 1, currency: 'USD', amount: -1000, kind: 'transfer_out', counterpart_account_id: 2, counterpart_account_type: 'exchange' },
      { account_id: 2, currency: 'USD', amount: 1000, kind: 'transfer_in', counterpart_account_id: 1, counterpart_account_type: 'broker' },
      // External withdrawal to bank
      { account_id: 2, currency: 'USD', amount: -1000, kind: 'transfer_out', counterpart_account_id: 10, counterpart_account_type: 'bank' },
      // Adjustment in ARS (100,000 ARS = 100 USD)
      { account_id: 1, currency: 'ARS', amount: 100000, kind: 'adjustment', counterpart_account_id: null, counterpart_account_type: null },
      // Non-external trade movement ignored
      { account_id: 1, currency: 'USD', amount: -3000, kind: 'trade_buy', counterpart_account_id: null, counterpart_account_type: null }
    ]
  });

  // 5000 + 2000 - 1000 + 100 = 6100; minus 500 third-party cost = 5600
  assert.equal(res.has_external_flows, true);
  assert.equal(res.flow_count, 4);
  assert.equal(res.net_contributions_base, 5600);
});

test('computeCapitalOrigin exact formula: gain, loss (100% own), house money, zero, and estimated fallback', () => {
  // 1. Gain scenario
  const gain = computeCapitalOrigin({
    totalValue: 15000,
    netContributionsBase: 10000,
    hasExternalFlows: true
  });
  assert.equal(gain.is_estimated, false);
  assert.equal(gain.own_capital_base, 10000);
  assert.equal(gain.gain_capital_base, 5000);
  assert.ok(Math.abs(gain.own_capital_pct - 66.6667) < 0.01);
  assert.ok(Math.abs(gain.gain_capital_pct - 33.3333) < 0.01);

  // 2. Loss scenario -> 100% own capital, 0% gains
  const loss = computeCapitalOrigin({
    totalValue: 8000,
    netContributionsBase: 10000,
    hasExternalFlows: true
  });
  assert.equal(loss.own_capital_base, 8000);
  assert.equal(loss.gain_capital_base, 0);
  assert.equal(loss.own_capital_pct, 100);
  assert.equal(loss.gain_capital_pct, 0);

  // 3. House money (withdrawn more than deposited, netContributions <= 0)
  const houseMoney = computeCapitalOrigin({
    totalValue: 4000,
    netContributionsBase: -1000,
    hasExternalFlows: true
  });
  assert.equal(houseMoney.own_capital_base, 0);
  assert.equal(houseMoney.gain_capital_base, 4000);
  assert.equal(houseMoney.own_capital_pct, 0);
  assert.equal(houseMoney.gain_capital_pct, 100);

  // 4. Zero portfolio value
  const zero = computeCapitalOrigin({
    totalValue: 0,
    netContributionsBase: 5000,
    hasExternalFlows: true
  });
  assert.equal(zero.own_capital_base, 0);
  assert.equal(zero.gain_capital_base, 0);
  assert.equal(zero.own_capital_pct, 0);
  assert.equal(zero.gain_capital_pct, 0);

  // 5. Fallback estimation when no external flows exist: max(0, cost_basis_total - realized_pnl_total)
  const est = computeCapitalOrigin({
    totalValue: 12000,
    netContributionsBase: null,
    costBasisTotal: 10000,
    realizedPnlTotal: 2000,
    hasExternalFlows: false
  });
  assert.equal(est.is_estimated, true);
  assert.equal(est.net_contributions_base, 8000);
  assert.equal(est.own_capital_base, 8000);
  assert.equal(est.gain_capital_base, 4000);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fx from './fx.js';
import * as portfolio from './portfolio.js';

test('fx converts between ARS, USD and USDT', () => {
  assert.equal(fx.toBase(1500, 'ARS', 'USD', 1500), 1);
  assert.equal(fx.toUsd(10, 'USDT', null, 1), 10);
  assert.equal(fx.toBase(10, 'USD', 'ARS', null), null);
});

test('portfolio.js re-exports the same fx functions', () => {
  assert.equal(portfolio.toUsd, fx.toUsd);
  assert.equal(portfolio.toBase, fx.toBase);
  assert.equal(portfolio.conversionRate, fx.conversionRate);
  assert.equal(portfolio.computeUsdAverage, fx.computeUsdAverage);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as accountQueries from './accountQueries.js';
import * as portfolioQueries from './portfolioQueries.js';

test('accountQueries keeps the consolidation rate types', () => {
  assert.deepEqual(accountQueries.CONSOLIDATION_RATE_TYPES, ['ccl', 'cripto']);
  assert.equal(accountQueries.resolveRateType('cripto'), 'cripto');
});

test('portfolioQueries.js re-exports the same account queries', () => {
  for (const name of ['RATE_TYPES', 'CONSOLIDATION_RATE_TYPES', 'getSetting', 'getUsdtUsdRate', 'resolveRateType',
    'getLatestRate', 'getLatestRates', 'getAccount', 'getActiveAccount']) {
    assert.equal(portfolioQueries[name], accountQueries[name], name);
  }
});

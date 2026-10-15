import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerAssetValuationProvider, clearAssetValuationProvider, getAssetValuesByAccount
} from './assetValuation.js';

test('without provider there are no asset values', () => {
  clearAssetValuationProvider();
  assert.deepEqual(getAssetValuesByAccount(), {});
});

test('provider values are summed per account and currency', () => {
  registerAssetValuationProvider(() => [
    { account_id: 1, currency: 'USD', value: 100 },
    { account_id: 1, currency: 'USD', value: 50.5 },
    { account_id: 2, currency: 'ARS', value: 1000 },
    { account_id: 2, currency: 'EUR', value: 7 }
  ]);
  assert.deepEqual(getAssetValuesByAccount(), {
    1: { ARS: 0, USD: 150.5, USDT: 0 },
    2: { ARS: 1000, USD: 0, USDT: 0 }
  });
  clearAssetValuationProvider();
});

test('registering a provider replaces the previous one', () => {
  registerAssetValuationProvider(() => [{ account_id: 1, currency: 'USD', value: 1 }]);
  registerAssetValuationProvider(() => [{ account_id: 3, currency: 'USDT', value: 2 }]);
  assert.deepEqual(getAssetValuesByAccount(), { 3: { ARS: 0, USD: 0, USDT: 2 } });
  clearAssetValuationProvider();
});

test('a non-function provider is rejected', () => {
  assert.throws(() => registerAssetValuationProvider(null));
});

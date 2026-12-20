import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerAssetValuationProvider, clearAssetValuationProvider, getAssetValuesByAccount, getThirdPartyAssetValues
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

test('third-party custodied items are excluded from own values and grouped in getThirdPartyAssetValues', () => {
  registerAssetValuationProvider(() => [
    { account_id: 1, currency: 'USD', value: 500 },
    { account_id: 1, currency: 'USD', value: 200, custody_group_id: 10, custody_group_name: 'Juli', custody_group_color: '#f59e0b' },
    { account_id: 2, currency: 'USDT', value: 150, custody_group_id: 10, custody_group_name: 'Juli', custody_group_color: '#f59e0b' },
    { account_id: 2, currency: 'ARS', value: 10000, custody_group_id: 20, custody_group_name: 'Luna', custody_group_color: '#ec4899' }
  ]);
  assert.deepEqual(getAssetValuesByAccount(), {
    1: { ARS: 0, USD: 500, USDT: 0 }
  });
  const tp = getThirdPartyAssetValues();
  assert.deepEqual(tp.totalByCurrency, { ARS: 10000, USD: 200, USDT: 150 });
  assert.equal(tp.byGroup.length, 2);
  assert.equal(tp.byGroup[0].name, 'Juli');
  assert.deepEqual(tp.byGroup[0].byCurrency, { ARS: 0, USD: 200, USDT: 150 });
  assert.equal(tp.byGroup[1].name, 'Luna');
  assert.deepEqual(tp.byGroup[1].byCurrency, { ARS: 10000, USD: 0, USDT: 0 });
  clearAssetValuationProvider();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSearchResults } from './finnhub.js';
import { pickFigi } from './openfigi.js';

test('normalizeSearchResults keeps valid rows and renames fields', () => {
  const body = { count: 3, result: [
    { description: 'APPLE INC', displaySymbol: 'AAPL', symbol: 'AAPL', type: 'Common Stock' },
    { description: 'no symbol', displaySymbol: '', symbol: '', type: 'Common Stock' },
    null
  ] };
  assert.deepEqual(normalizeSearchResults(body), [
    { symbol: 'AAPL', display_symbol: 'AAPL', description: 'APPLE INC', type: 'Common Stock' }
  ]);
  assert.deepEqual(normalizeSearchResults({}), []);
});

test('pickFigi reads the first match and tolerates not-found shapes', () => {
  assert.deepEqual(
    pickFigi([{ data: [{ figi: 'BBG000B9XRY4', shareClassFIGI: 'BBG001S5N8V8' }] }]),
    { figi: 'BBG000B9XRY4', shareClassFIGI: 'BBG001S5N8V8' }
  );
  assert.equal(pickFigi([{ warning: 'No identifier found.' }]), null);
  assert.equal(pickFigi([{ error: 'No identifier found.' }]), null);
  assert.equal(pickFigi(null), null);
});

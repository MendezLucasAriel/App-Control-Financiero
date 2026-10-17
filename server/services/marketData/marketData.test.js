import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSearchResults, normalizeQuote } from './finnhub.js';
import { pickFigi } from './openfigi.js';
import { normalizeGlobalQuote, avErrorFromBody } from './alphavantage.js';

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

test('normalizeQuote reads c and t, and rejects empty quotes', () => {
  assert.deepEqual(normalizeQuote({ c: 150.5, t: 1760472000 }), { price: 150.5, as_of: new Date(1760472000 * 1000).toISOString() });
  assert.equal(normalizeQuote({ c: 0, d: null }), null);
  assert.equal(normalizeQuote(null), null);
});

test('normalizeGlobalQuote reads the numbered keys', () => {
  assert.deepEqual(
    normalizeGlobalQuote({ 'Global Quote': { '05. price': '231.4500', '07. latest trading day': '2026-10-14' } }),
    { price: 231.45, as_of: '2026-10-14' }
  );
  assert.equal(normalizeGlobalQuote({ 'Global Quote': {} }), null);
});

test('avErrorFromBody detects limit and unknown symbol messages', () => {
  assert.equal(avErrorFromBody({ Information: 'any text' }).status, 429);
  assert.equal(avErrorFromBody({ Note: 'any text' }).status, 429);
  assert.equal(avErrorFromBody({ 'Error Message': 'Invalid API call.' }).status, 400);
  assert.equal(avErrorFromBody({ Symbol: 'IBM' }), null);
});


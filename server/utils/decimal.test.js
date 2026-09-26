import test from 'node:test';
import assert from 'node:assert/strict';
import { dec, isValidQuantity, normalizeQty, roundMoney, isZero } from './decimal.js';

test('isValidQuantity accepts up to 12 decimals and rejects invalid values', () => {
  assert.equal(isValidQuantity('0.000045123987'), true);
  assert.equal(isValidQuantity('10'), true);
  assert.equal(isValidQuantity('0.0000451239871'), false); // 13 decimals
  assert.equal(isValidQuantity('0'), false);
  assert.equal(isValidQuantity('-1'), false);
  assert.equal(isValidQuantity('1,5'), false);
  assert.equal(isValidQuantity('abc'), false);
  assert.equal(isValidQuantity(1.5), false); // numbers are not accepted
});

test('normalizeQty keeps exact digits and never uses exponential notation', () => {
  assert.equal(normalizeQty('0.000045123987'), '0.000045123987');
  assert.equal(normalizeQty('123456789.123456789012'), '123456789.123456789012');
  assert.equal(normalizeQty('0.000000000001'), '0.000000000001');
  assert.equal(normalizeQty('10.500000000000'), '10.5');
  assert.equal(normalizeQty('0'), '0');
});

test('0.1 + 0.2 - 0.3 is exactly zero with dec()', () => {
  const r = dec('0.1').plus('0.2').minus('0.3');
  assert.equal(isZero(r), true);
  assert.equal(r.toString(), '0');
});

test('roundMoney uses 2 decimals for ARS/USD and 6 for USDT', () => {
  assert.equal(roundMoney('3.433059155', 'USD'), 3.43);
  assert.equal(roundMoney('1501.505', 'ARS'), 1501.51);
  assert.equal(roundMoney('10.1234567', 'USDT'), 10.123457);
});

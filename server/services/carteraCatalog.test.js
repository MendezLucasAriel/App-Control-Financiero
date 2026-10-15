import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTicker, isValidIsin, isValidHexColor, suggestAssetClass } from './carteraCatalog.js';

test('normalizeTicker uppercases and validates', () => {
  assert.equal(normalizeTicker(' aapl '), 'AAPL');
  assert.equal(normalizeTicker('BRK.B'), 'BRK.B');
  assert.equal(normalizeTicker(''), null);
  assert.equal(normalizeTicker('AA PL'), null);
  assert.equal(normalizeTicker(123), null);
});

test('isValidIsin checks format and check digit', () => {
  assert.equal(isValidIsin('US0378331005'), true);  // Apple
  assert.equal(isValidIsin('IE00B4L5Y983'), true);  // iShares Core MSCI World
  assert.equal(isValidIsin('US0378331006'), false); // wrong check digit
  assert.equal(isValidIsin('us0378331005'), false); // lowercase
  assert.equal(isValidIsin('US037833100'), false);  // too short
});

test('isValidHexColor', () => {
  assert.equal(isValidHexColor('#10b981'), true);
  assert.equal(isValidHexColor('10b981'), false);
  assert.equal(isValidHexColor('#10b98'), false);
});

test('suggestAssetClass maps Finnhub types', () => {
  assert.equal(suggestAssetClass('Common Stock'), 'stock');
  assert.equal(suggestAssetClass('ETP'), 'etf');
  assert.equal(suggestAssetClass('ADR'), 'other');
  assert.equal(suggestAssetClass(undefined), 'other');
});

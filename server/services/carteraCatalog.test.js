import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTicker,
  isValidIsin,
  isValidHexColor,
  suggestAssetClass,
  parseSymbolMarket,
  normalizeExchangeName,
  normalizeExchangeCode,
  FINNHUB_SUFFIX_EXCHANGE_MAP,
  LEDGER_TRADE_CURRENCIES,
  CARTERA_CURRENCIES,
  isTradeableCurrency,
  normalizeIbkrExchange
} from './carteraCatalog.js';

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

test('parseSymbolMarket parses international suffixes and defaults US', () => {
  assert.deepEqual(parseSymbolMarket('VWRA.L'), {
    ticker: 'VWRA',
    exchange: 'LSE',
    provider_symbol: 'VWRA.L'
  });
  assert.deepEqual(parseSymbolMarket('AAPL'), {
    ticker: 'AAPL',
    exchange: 'US',
    provider_symbol: 'AAPL'
  });
  assert.deepEqual(parseSymbolMarket('CSPX.SW'), {
    ticker: 'CSPX',
    exchange: 'SIX',
    provider_symbol: 'CSPX.SW'
  });
  assert.deepEqual(parseSymbolMarket('4GLD.DE'), {
    ticker: '4GLD',
    exchange: 'XETRA',
    provider_symbol: '4GLD.DE'
  });
  assert.deepEqual(parseSymbolMarket('GGAL.BA'), {
    ticker: 'GGAL',
    exchange: 'BCBA',
    provider_symbol: 'GGAL.BA'
  });
  assert.deepEqual(parseSymbolMarket('BRK.B'), {
    ticker: 'BRK.B',
    exchange: 'US',
    provider_symbol: 'BRK.B'
  });
  assert.equal(parseSymbolMarket(null), null);
  assert.equal(parseSymbolMarket(123), null);
});

test('normalizeExchangeName normalizes strings from Finnhub profiles', () => {
  assert.equal(normalizeExchangeName('NASDAQ NMS - GLOBAL MARKET'), 'NASDAQ');
  assert.equal(normalizeExchangeName('NEW YORK STOCK EXCHANGE, INC.'), 'NYSE');
  assert.equal(normalizeExchangeName('BATS EXCHANGE'), 'BATS');
  assert.equal(normalizeExchangeName('LONDON STOCK EXCHANGE'), 'LSE');
  assert.equal(normalizeExchangeName('SIX Swiss Exchange'), 'SIX');
  assert.equal(normalizeExchangeName('Deutsche Börse XETRA'), 'XETRA');
  assert.equal(normalizeExchangeName('Bolsa de Comercio de Buenos Aires'), 'BCBA');
  assert.equal(normalizeExchangeName('SOME_VERY_LONG_UNKNOWN_EXCHANGE'), 'SOMEVERYLO');
  assert.equal(normalizeExchangeName(''), null);
  assert.equal(normalizeExchangeName(null), null);
  assert.equal(normalizeExchangeCode('NASDAQ NMS'), 'NASDAQ');
});

test('CARTERA_CURRENCIES vs LEDGER_TRADE_CURRENCIES and isTradeableCurrency', () => {
  assert.deepEqual(LEDGER_TRADE_CURRENCIES, ['USD', 'ARS', 'USDT']);
  assert.ok(CARTERA_CURRENCIES.includes('EUR'));
  assert.ok(CARTERA_CURRENCIES.includes('GBP'));
  assert.ok(CARTERA_CURRENCIES.includes('CHF'));
  assert.equal(isTradeableCurrency('USD'), true);
  assert.equal(isTradeableCurrency('ars'), true);
  assert.equal(isTradeableCurrency('EUR'), false);
  assert.equal(isTradeableCurrency('GBP'), false);
  assert.equal(isTradeableCurrency(null), false);
});

test('normalizeIbkrExchange normalizes IBKR listing exchanges', () => {
  assert.equal(normalizeIbkrExchange('NMS'), 'NASDAQ');
  assert.equal(normalizeIbkrExchange('LSEETF'), 'LSE');
  assert.equal(normalizeIbkrExchange('IBIS'), 'XETRA');
  assert.equal(normalizeIbkrExchange('IBIS2'), 'XETRA');
  assert.equal(normalizeIbkrExchange('AEB'), 'AMS');
  assert.equal(normalizeIbkrExchange('SBF'), 'EPA');
  assert.equal(normalizeIbkrExchange('EBS'), 'SIX');
  assert.equal(normalizeIbkrExchange(''), null);
});


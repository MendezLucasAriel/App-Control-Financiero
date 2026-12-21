import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapHeader,
  parseIbkrDate,
  parseIbkrTime,
  normalizeIbkrQuantity,
  buildExternalId,
  inferAssetClass,
  parseTradeRow,
  parseFlexCsv,
  IBKR_REQUIRED
} from './ibkrFlex.js';

describe('ibkrFlex Service Unit Tests', () => {
  describe('mapHeader', () => {
    it('should map standard IBKR column headers correctly', () => {
      const header = [
        'Symbol',
        'CurrencyPrimary',
        'TradeDate',
        'TradeTime',
        'Buy/Sell',
        'Quantity',
        'TradePrice',
        'IBCommission',
        'IBExecID',
        'AssetClass',
        'LevelOfDetail'
      ];
      const mapping = mapHeader(header);
      assert.ok(mapping);
      assert.strictEqual(mapping.symbol, 0);
      assert.strictEqual(mapping.currency, 1);
      assert.strictEqual(mapping.trade_date, 2);
      assert.strictEqual(mapping.trade_time, 3);
      assert.strictEqual(mapping.buy_sell, 4);
      assert.strictEqual(mapping.quantity, 5);
      assert.strictEqual(mapping.price, 6);
      assert.strictEqual(mapping.ib_commission, 7);
      assert.strictEqual(mapping.exec_id, 8);
      assert.strictEqual(mapping.asset_class, 9);
      assert.strictEqual(mapping.level_of_detail, 10);
    });

    it('should resolve alternative aliases case-insensitively', () => {
      const header = ['Ticker', 'Currency', 'Date', 'Action', 'Qty', 'Price'];
      const mapping = mapHeader(header);
      assert.ok(mapping);
      assert.strictEqual(mapping.symbol, 0);
      assert.strictEqual(mapping.currency, 1);
      assert.strictEqual(mapping.trade_date, 2);
      assert.strictEqual(mapping.buy_sell, 3);
      assert.strictEqual(mapping.quantity, 4);
      assert.strictEqual(mapping.price, 5);
    });

    it('should map FIGI column and aliases correctly', () => {
      const header1 = ['Symbol', 'Currency', 'TradeDate', 'Buy/Sell', 'Quantity', 'Price', 'FIGI'];
      const m1 = mapHeader(header1);
      assert.strictEqual(m1.figi, 6);

      const header2 = ['Symbol', 'Currency', 'TradeDate', 'Buy/Sell', 'Quantity', 'Price', 'ShareClassFIGI'];
      const m2 = mapHeader(header2);
      assert.strictEqual(m2.figi, 6);

      const header3 = ['Symbol', 'Currency', 'TradeDate', 'Buy/Sell', 'Quantity', 'Price', 'Share Class FIGI'];
      const m3 = mapHeader(header3);
      assert.strictEqual(m3.figi, 6);
    });

    it('should return null if any required column is missing', () => {
      // Missing 'price'
      const header = ['Symbol', 'Currency', 'TradeDate', 'Buy/Sell', 'Quantity'];
      const mapping = mapHeader(header);
      assert.strictEqual(mapping, null);
    });

    it('should return null for empty or non-array inputs', () => {
      assert.strictEqual(mapHeader([]), null);
      assert.strictEqual(mapHeader(null), null);
      assert.strictEqual(mapHeader(undefined), null);
    });
  });

  describe('parseIbkrDate', () => {
    it('should normalize YYYYMMDD and YYYY-MM-DD formats to YYYY-MM-DD', () => {
      assert.strictEqual(parseIbkrDate('20261020'), '2026-10-20');
      assert.strictEqual(parseIbkrDate('2026-10-20'), '2026-10-20');
      assert.strictEqual(parseIbkrDate('2026/10/20'), '2026-10-20');
      assert.strictEqual(parseIbkrDate('20261020;143000'), '2026-10-20');
    });

    it('should return null for invalid or out-of-range dates', () => {
      assert.strictEqual(parseIbkrDate(''), null);
      assert.strictEqual(parseIbkrDate(null), null);
      assert.strictEqual(parseIbkrDate('not-a-date'), null);
      assert.strictEqual(parseIbkrDate('2026-13-10'), null);
      assert.strictEqual(parseIbkrDate('2026-05-35'), null);
      assert.strictEqual(parseIbkrDate('1850-01-01'), null);
    });
  });

  describe('parseIbkrTime', () => {
    it('should normalize HHMMSS, HHMM, HH:MM:SS and HH:MM to HH:MM:SS', () => {
      assert.strictEqual(parseIbkrTime('143000'), '14:30:00');
      assert.strictEqual(parseIbkrTime('1430'), '14:30:00');
      assert.strictEqual(parseIbkrTime('14:30:00'), '14:30:00');
      assert.strictEqual(parseIbkrTime('14:30'), '14:30:00');
      assert.strictEqual(parseIbkrTime('9:05:01'), '09:05:01');
      assert.strictEqual(parseIbkrTime('090501'), '09:05:01');
      assert.strictEqual(parseIbkrTime('2026-10-20 15:45:00 EDT'), '15:45:00');
      assert.strictEqual(parseIbkrTime('20261020;143522'), '14:35:22');
    });

    it('should return null for invalid or empty time', () => {
      assert.strictEqual(parseIbkrTime(''), null);
      assert.strictEqual(parseIbkrTime(null), null);
      assert.strictEqual(parseIbkrTime('invalid'), null);
      assert.strictEqual(parseIbkrTime('25:00:00'), null);
      assert.strictEqual(parseIbkrTime('14:65:00'), null);
    });
  });

  describe('normalizeIbkrQuantity', () => {
    it('should handle positive integers, negatives, and parenthesized values', () => {
      assert.strictEqual(normalizeIbkrQuantity('100'), '100');
      assert.strictEqual(normalizeIbkrQuantity('-50'), '50');
      assert.strictEqual(normalizeIbkrQuantity('(25)'), '25');
      assert.strictEqual(normalizeIbkrQuantity('+75'), '75');
    });

    it('should handle thousands separators and decimals (dot and comma)', () => {
      assert.strictEqual(normalizeIbkrQuantity('1,000'), '1000');
      assert.strictEqual(normalizeIbkrQuantity('-1,250.50'), '1250.5');
      assert.strictEqual(normalizeIbkrQuantity('10,5'), '10.5');
      assert.strictEqual(normalizeIbkrQuantity('0,125'), '0.125');
      assert.strictEqual(normalizeIbkrQuantity('1.500000000000'), '1.5');
    });

    it('should return null for zero or invalid inputs', () => {
      assert.strictEqual(normalizeIbkrQuantity('0'), null);
      assert.strictEqual(normalizeIbkrQuantity('-0'), null);
      assert.strictEqual(normalizeIbkrQuantity('abc'), null);
      assert.strictEqual(normalizeIbkrQuantity(''), null);
      assert.strictEqual(normalizeIbkrQuantity(null), null);
    });
  });

  describe('buildExternalId', () => {
    it('should return exec_id when present', () => {
      const row = {
        exec_id: 'EXEC-SYNTH-12345',
        symbol: 'ACME',
        trade_date: '2026-10-20',
        buy_sell: 'buy',
        quantity: '10',
        price: '150'
      };
      assert.strictEqual(buildExternalId(row), 'EXEC-SYNTH-12345');
    });

    it('should generate a deterministic 64-char sha256 hash when exec_id is missing', () => {
      const rowA = {
        symbol: 'ACME',
        trade_date: '2026-10-20',
        trade_time: '14:30:00',
        buy_sell: 'buy',
        quantity: '10',
        price: 150.5
      };
      const hashA1 = buildExternalId(rowA);
      const hashA2 = buildExternalId(rowA);

      assert.strictEqual(typeof hashA1, 'string');
      assert.strictEqual(hashA1.length, 64);
      assert.strictEqual(hashA1, hashA2);

      const rowB = { ...rowA, quantity: '11' };
      const hashB = buildExternalId(rowB);
      assert.notStrictEqual(hashA1, hashB);
    });
  });

  describe('inferAssetClass', () => {
    it('should identify ETFs by keyword in description or symbol', () => {
      assert.strictEqual(inferAssetClass('SPDR S&P 500 ETF TRUST', 'SPY'), 'etf');
      assert.strictEqual(inferAssetClass('ISHARES CORE S&P 500 ETF', 'IVV'), 'etf');
      assert.strictEqual(inferAssetClass('VANGUARD TOTAL STOCK MARKET', 'VTI'), 'etf');
      assert.strictEqual(inferAssetClass('INVESCO QQQ TRUST SERIES 1', 'QQQ'), 'etf');
      assert.strictEqual(inferAssetClass('SPDR GOLD SHARES', 'GLD'), 'etf');
      assert.strictEqual(inferAssetClass('VANGUARD S&P 500 UCITS ETF', 'VUSA'), 'etf');
      assert.strictEqual(inferAssetClass('MSCI TAIWAN INDEX FUND', 'EWT'), 'etf');
      assert.strictEqual(inferAssetClass('SOMETHING', 'XYZ-ETF'), 'etf');
    });

    it('should default to stock when no ETF keyword matches', () => {
      assert.strictEqual(inferAssetClass('APPLE INC', 'AAPL'), 'stock');
      assert.strictEqual(inferAssetClass('MICROSOFT CORP', 'MSFT'), 'stock');
      assert.strictEqual(inferAssetClass(null, 'GOOGL'), 'stock');
      assert.strictEqual(inferAssetClass(undefined, undefined), 'stock');
    });
  });

  describe('parseTradeRow', () => {
    const colMap = {
      symbol: 0,
      currency: 1,
      trade_date: 2,
      trade_time: 3,
      buy_sell: 4,
      quantity: 5,
      price: 6,
      ib_commission: 7,
      exec_id: 8,
      asset_class: 9,
      level_of_detail: 10,
      multiplier: 11,
      transaction_type: 12
    };

    it('should parse a valid stock purchase execution row', () => {
      const cells = [
        'ACME',
        'USD',
        '20261020',
        '143000',
        'BUY',
        '100',
        '150.25',
        '-1.00',
        'EX-101',
        'STK',
        'EXECUTION',
        '1',
        'ExchTrade'
      ];
      const res = parseTradeRow(cells, colMap, 1);
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.value.symbol, 'ACME');
      assert.strictEqual(res.value.currency, 'USD');
      assert.strictEqual(res.value.trade_date, '2026-10-20');
      assert.strictEqual(res.value.trade_time, '14:30:00');
      assert.strictEqual(res.value.trade_type, 'buy');
      assert.strictEqual(res.value.quantity, '100');
      assert.strictEqual(res.value.price, 150.25);
      assert.strictEqual(res.value.fee, 1);
      assert.strictEqual(res.value.external_id, 'EX-101');
      assert.strictEqual(res.value.inferred_asset_class, 'stock');
      assert.strictEqual(res.value.figi, null);
    });

    it('should capture FIGI and infer asset class properly (stock vs etf)', () => {
      const colMapWithFigi = {
        ...colMap,
        figi: 13,
        description: 14,
      };
      const cellsStock = [
        'AAPL', 'USD', '20261020', '143000', 'BUY', '10', '150.00', '-1.00',
        'EX-102', 'STK', 'EXECUTION', '1', 'ExchTrade', 'BBG000B9XRY4', 'APPLE INC'
      ];
      const resStock = parseTradeRow(cellsStock, colMapWithFigi, 1);
      assert.strictEqual(resStock.ok, true);
      assert.strictEqual(resStock.value.symbol, 'AAPL');
      assert.strictEqual(resStock.value.figi, 'BBG000B9XRY4');
      assert.strictEqual(resStock.value.description, 'APPLE INC');
      assert.strictEqual(resStock.value.inferred_asset_class, 'stock');

      const cellsEtf = [
        'CSPX', 'USD', '20261020', '143000', 'BUY', '5', '450.00', '-1.00',
        'EX-103', 'STK', 'EXECUTION', '1', 'ExchTrade', 'BBG000P6L0V3', 'ISHARES CORE S&P 500 UCITS ETF'
      ];
      const resEtf = parseTradeRow(cellsEtf, colMapWithFigi, 2);
      assert.strictEqual(resEtf.ok, true);
      assert.strictEqual(resEtf.value.symbol, 'CSPX');
      assert.strictEqual(resEtf.value.figi, 'BBG000P6L0V3');
      assert.strictEqual(resEtf.value.description, 'ISHARES CORE S&P 500 UCITS ETF');
      assert.strictEqual(resEtf.value.inferred_asset_class, 'etf');
    });

    it('should parse a valid stock sell execution row with negative quantity', () => {
      const cells = [
        'XYZ',
        'USD',
        '2026-10-21',
        '10:15:00',
        'SELL',
        '-50',
        '210.00',
        '-1.50',
        '',
        'STK',
        'EXECUTION',
        '1',
        'ExchTrade'
      ];
      const res = parseTradeRow(cells, colMap, 2);
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.value.symbol, 'XYZ');
      assert.strictEqual(res.value.trade_type, 'sell');
      assert.strictEqual(res.value.quantity, '50');
      assert.strictEqual(res.value.price, 210);
      assert.strictEqual(res.value.fee, 1.5);
      assert.strictEqual(res.value.external_id.length, 64);
    });

    it('should filter out non-stock assets (e.g. OPT)', () => {
      const cells = [
        'ACME261120C00150000',
        'USD',
        '20261020',
        '143000',
        'BUY',
        '1',
        '3.50',
        '-1.00',
        'EX-OPT-1',
        'OPT',
        'EXECUTION',
        '100',
        'ExchTrade'
      ];
      const res = parseTradeRow(cells, colMap, 3);
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.reason, 'skipped_not_stock_or_execution');
    });

    it('should filter out non-EXECUTION rows (e.g. SUMMARY)', () => {
      const cells = [
        'ACME',
        'USD',
        '20261020',
        '143000',
        'BUY',
        '100',
        '150.25',
        '-1.00',
        '',
        'STK',
        'SUMMARY',
        '1',
        'ExchTrade'
      ];
      const res = parseTradeRow(cells, colMap, 4);
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.reason, 'skipped_not_stock_or_execution');
    });

    it('should filter out multiplier != 1', () => {
      const cells = [
        'ACME',
        'USD',
        '20261020',
        '143000',
        'BUY',
        '100',
        '150.25',
        '-1.00',
        '',
        'STK',
        'EXECUTION',
        '10',
        'ExchTrade'
      ];
      const res = parseTradeRow(cells, colMap, 5);
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.reason, 'skipped_not_stock_or_execution');
    });

    it('should filter out non-ExchTrade transaction types', () => {
      const cells = [
        'ACME',
        'USD',
        '20261020',
        '143000',
        'BUY',
        '100',
        '150.25',
        '-1.00',
        '',
        'STK',
        'EXECUTION',
        '1',
        'FracShare'
      ];
      const res = parseTradeRow(cells, colMap, 6);
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.reason, 'skipped_not_stock_or_execution');
    });
  });

  describe('parseFlexCsv', () => {
    it('should parse synthetic CSV with buys, sells, skipped options and repeated headers', () => {
      const syntheticCsv = `
"FlexQueryResponse","Metadata","Created: 2026-10-20"
"Trades","Header","Symbol","CurrencyPrimary","AssetClass","TradeDate","TradeTime","Buy/Sell","Quantity","TradePrice","IBCommission","IBExecID","LevelOfDetail","Multiplier","TransactionType"
"Trades","Data","ACME","USD","STK","20261020","143000","BUY","100","150.25","-1.00","SYNTH-EX-001","EXECUTION","1","ExchTrade"
"Trades","Data","XYZ","USD","STK","20261021","101500","SELL","-50","210.00","-1.50","SYNTH-EX-002","EXECUTION","1","ExchTrade"
"Trades","Data","FOO","USD","OPT","20261022","110000","BUY","5","4.20","-2.00","SYNTH-EX-003","EXECUTION","100","ExchTrade"
"Trades","Header","Symbol","CurrencyPrimary","AssetClass","TradeDate","TradeTime","Buy/Sell","Quantity","TradePrice","IBCommission","IBExecID","LevelOfDetail","Multiplier","TransactionType"
"Trades","Data","FOO","USD","STK","20261023","120000","BUY","25","80.50","-1.00","","EXECUTION","1","ExchTrade"
"Trades","Total","","USD","","","","","75","","","","","",""
`.trim();

      const res = parseFlexCsv(syntheticCsv);
      assert.strictEqual(res.success, true);
      assert.ok(Array.isArray(res.rows));

      const validRows = res.rows.filter(r => r.ok);
      assert.strictEqual(validRows.length, 3);

      // 1. ACME Buy
      assert.strictEqual(validRows[0].value.symbol, 'ACME');
      assert.strictEqual(validRows[0].value.trade_type, 'buy');
      assert.strictEqual(validRows[0].value.quantity, '100');
      assert.strictEqual(validRows[0].value.price, 150.25);
      assert.strictEqual(validRows[0].value.fee, 1);
      assert.strictEqual(validRows[0].value.external_id, 'SYNTH-EX-001');

      // 2. XYZ Sell
      assert.strictEqual(validRows[1].value.symbol, 'XYZ');
      assert.strictEqual(validRows[1].value.trade_type, 'sell');
      assert.strictEqual(validRows[1].value.quantity, '50');
      assert.strictEqual(validRows[1].value.price, 210);

      // 3. FOO Buy (without exec_id, fallback sha256)
      assert.strictEqual(validRows[2].value.symbol, 'FOO');
      assert.strictEqual(validRows[2].value.quantity, '25');
      assert.strictEqual(validRows[2].value.external_id.length, 64);

      // Verify skipped rows
      const skippedRows = res.rows.filter(r => !r.ok);
      assert.ok(skippedRows.some(r => r.reason === 'skipped_not_stock_or_execution'));
    });

    it('should return error when CSV is empty', () => {
      const res = parseFlexCsv('');
      assert.strictEqual(res.success, false);
      assert.strictEqual(res.rows.length, 0);
    });

    it('should return error when required header columns are missing', () => {
      const badCsv = `"Symbol","CurrencyPrimary","TradeDate"\n"ACME","USD","20261020"`;
      const res = parseFlexCsv(badCsv);
      assert.strictEqual(res.success, false);
      assert.strictEqual(res.rows.length, 0);
      assert.ok(res.error.includes('encabezados obligatorios'));
    });
  });

  describe('inferAssetClass (word boundaries and UCITS abbreviations)', () => {
    it('does not misclassify NETFLIX INC as ETF due to substring ETF', () => {
      assert.strictEqual(inferAssetClass('NETFLIX INC', 'NFLX', 'NASDAQ'), 'stock');
      assert.strictEqual(inferAssetClass('APPLE INC', 'AAPL', 'NASDAQ'), 'stock');
    });

    it('detects abbreviated IBKR UCITS ETFs (VANG, ISHR, MSCI, FTSE, LSEETF)', () => {
      assert.strictEqual(inferAssetClass('VANG FTSE AW USDA', 'VWRA', 'LSE'), 'etf');
      assert.strictEqual(inferAssetClass('ISHR EDGE MSCI WRLD MOMENTUM', 'IWMO', 'LSE'), 'etf');
      assert.strictEqual(inferAssetClass('ISHR EDGE MSCI WRLD QLY FCTR', 'IWQU', 'LSE'), 'etf');
      assert.strictEqual(inferAssetClass('ISHARES MSCI WLD SMALL CAP', 'WSML', 'LSE'), 'etf');
      assert.strictEqual(inferAssetClass('SOME FUND', 'CSPX', 'LSEETF'), 'etf');
    });
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSearchResults, normalizeQuote } from './finnhub.js';
import { pickFigi } from './openfigi.js';
import { normalizeGlobalQuote, avErrorFromBody } from './alphavantage.js';
import { toBinancePair, normalizeBinanceQuote, getBinanceQuote } from './binance.js';
import yahooFinance, {
  getYahooQuote,
  getYahooEtfProfile,
  getYahooAssetProfile,
  getYahooFundamentals,
  getHistoricalCloses,
  resolveYahooSymbol,
  getYahooCandidateSymbols,
  isUcitsEuropeanEtf,
  isLondonPenceCurrency,
  searchYahooSymbolByIsin,
  resolveYahooQuoteForListing,
  searchYahooInstruments,
  normalizeYahooSectorWeights,
  getYahooFxRate,
  mapYahooExchange
} from './yahooFinance.js';
import { calculateCedearParity, getCedearRatio } from '../cedearValuation.js';
import { enqueueStatements, enqueueDeepDive, DEEP_DIVE_ENDPOINTS, getQueueStatus, processQueue, getStartOfEasternDay } from '../carteraQueue.js';
import { getMarketDb, upsertMarketPriceHistory, getMarketPriceHistory } from '../../marketDb.js';
import { db } from '../../db.js';

function getTestMarketDb() {
  const mdb = getMarketDb();
  try { mdb.exec('PRAGMA busy_timeout = 5000;'); } catch {}
  return mdb;
}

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

/* -------------------------------------------------------------------------- */
/*                                Binance Tests                               */
/* -------------------------------------------------------------------------- */

test('toBinancePair handles tickers and suffix normalization', () => {
  assert.equal(toBinancePair('BTC'), 'BTCUSDT');
  assert.equal(toBinancePair('eth'), 'ETHUSDT');
  assert.equal(toBinancePair('SOLUSDT'), 'SOLUSDT');
  assert.equal(toBinancePair('bnbbusd'), 'BNBBUSD');
  assert.equal(toBinancePair('adausdc'), 'ADAUSDC');
  assert.equal(toBinancePair(''), '');
  assert.equal(toBinancePair(null), '');
});

test('normalizeBinanceQuote formats numbers and as_of date', () => {
  const priceData = { price: '64500.50' };
  const statsData = {
    priceChange: '1200.00',
    priceChangePercent: '1.9',
    highPrice: '65000',
    lowPrice: '63000',
    volume: '15000'
  };

  const normalized = normalizeBinanceQuote(priceData, statsData);
  assert.equal(normalized.price, 64500.5);
  assert.equal(normalized.change, 1200);
  assert.equal(normalized.change_percent, 1.9);
  assert.equal(normalized.high, 65000);
  assert.equal(normalized.low, 63000);
  assert.equal(normalized.volume, 15000);
  assert.ok(normalized.as_of);

  assert.equal(normalizeBinanceQuote(null), null);
  assert.equal(normalizeBinanceQuote({ price: 'invalid' }), null);
});

test('getBinanceQuote fetches price and 24hr stats with mocks and saves to Data Lake', async () => {
  const originalFetch = globalThis.fetch;
  const marketDb = getTestMarketDb();

  marketDb.prepare("DELETE FROM raw_api_responses WHERE provider = 'binance' AND symbol = 'BTC'").run();

  try {
    globalThis.fetch = async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('/ticker/price')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ symbol: 'BTCUSDT', price: '65000.00' })
        };
      }
      if (urlStr.includes('/ticker/24hr')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            symbol: 'BTCUSDT',
            priceChange: '1500.00',
            priceChangePercent: '2.36',
            highPrice: '66000.00',
            lowPrice: '63500.00',
            volume: '25000.12'
          })
        };
      }
      throw new Error(`Unexpected url: ${urlStr}`);
    };

    const quote = await getBinanceQuote('BTC');
    assert.equal(quote.price, 65000);
    assert.equal(quote.change, 1500);
    assert.equal(quote.change_percent, 2.36);
    assert.equal(quote.high, 66000);
    assert.equal(quote.low, 63500);
    assert.equal(quote.volume, 25000.12);
    assert.ok(quote.as_of);

    const rawPrice = marketDb.prepare(
      "SELECT * FROM raw_api_responses WHERE provider = 'binance' AND symbol = 'BTC' AND endpoint = 'ticker/price' ORDER BY id DESC LIMIT 1"
    ).get();
    assert.ok(rawPrice);
    assert.equal(JSON.parse(rawPrice.payload_json).price, '65000.00');

    const rawStats = marketDb.prepare(
      "SELECT * FROM raw_api_responses WHERE provider = 'binance' AND symbol = 'BTC' AND endpoint = 'ticker/24hr' ORDER BY id DESC LIMIT 1"
    ).get();
    assert.ok(rawStats);
    assert.equal(JSON.parse(rawStats.payload_json).priceChange, '1500.00');
  } finally {
    globalThis.fetch = originalFetch;
    marketDb.prepare("DELETE FROM raw_api_responses WHERE provider = 'binance' AND symbol = 'BTC'").run();
  }
});

test('getBinanceQuote handles provider error responses and invalid symbols', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({
      ok: false,
      status: 400,
      json: async () => ({ code: -1121, msg: 'Invalid symbol.' })
    });

    await assert.rejects(async () => {
      await getBinanceQuote('BADSYMBOL');
    }, (err) => err.provider === 'binance' && err.status === 400);

    await assert.rejects(async () => {
      await getBinanceQuote('');
    }, (err) => err.provider === 'binance' && err.status === 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

/* -------------------------------------------------------------------------- */
/*                            Yahoo Finance Tests                             */
/* -------------------------------------------------------------------------- */

test('getYahooQuote parses quote and saves response to Data Lake', async () => {
  const origQuote = yahooFinance.quote;
  const marketDb = getTestMarketDb();
  marketDb.prepare("DELETE FROM raw_api_responses WHERE provider = 'yahoo' AND symbol = 'VUAA.L'").run();

  try {
    yahooFinance.quote = async (sym) => {
      if (sym === 'VUAA.L') {
        return {
          regularMarketPrice: 95.5,
          currency: 'USD',
          regularMarketChange: 1.25,
          regularMarketChangePercent: 1.32,
          regularMarketDayHigh: 96.0,
          regularMarketDayLow: 94.8,
          regularMarketVolume: 45000,
          regularMarketTime: 1760472000000
        };
      }
      return null;
    };

    const quote = await getYahooQuote('VUAA.L');
    assert.equal(quote.price, 95.5);
    assert.equal(quote.currency, 'USD');
    assert.equal(quote.change, 1.25);
    assert.equal(quote.change_percent, 1.32);
    assert.equal(quote.high, 96.0);
    assert.equal(quote.low, 94.8);
    assert.equal(quote.volume, 45000);
    assert.ok(quote.as_of);

    const raw = marketDb.prepare(
      "SELECT * FROM raw_api_responses WHERE provider = 'yahoo' AND symbol = 'VUAA.L' AND endpoint = 'quote' ORDER BY id DESC LIMIT 1"
    ).get();
    assert.ok(raw);
    assert.equal(JSON.parse(raw.payload_json).regularMarketPrice, 95.5);
  } finally {
    yahooFinance.quote = origQuote;
    marketDb.prepare("DELETE FROM raw_api_responses WHERE provider = 'yahoo' AND symbol = 'VUAA.L'").run();
  }
});

test('getYahooEtfProfile extracts TER, AUM, category and family', async () => {
  const origSummary = yahooFinance.quoteSummary;
  try {
    yahooFinance.quoteSummary = async (sym) => {
      if (sym === 'VWRA.L') {
        return {
          fundProfile: {
            feesExpensesInvestment: { annualReportExpenseRatio: 0.0022 },
            categoryName: 'Global Equity',
            family: 'Vanguard'
          },
          defaultKeyStatistics: {
            totalAssets: 12500000000
          }
        };
      }
      return null;
    };

    const etf = await getYahooEtfProfile('VWRA.L');
    assert.equal(etf.ter, 0.0022);
    assert.equal(etf.aum, 12500000000);
    assert.equal(etf.category, 'Global Equity');
    assert.equal(etf.family, 'Vanguard');
  } finally {
    yahooFinance.quoteSummary = origSummary;
  }
});

test('getYahooAssetProfile extracts qualitative business description', async () => {
  const origSummary = yahooFinance.quoteSummary;
  try {
    yahooFinance.quoteSummary = async (sym) => {
      if (sym === 'MSFT') {
        return {
          assetProfile: {
            longBusinessSummary: 'Microsoft Corporation develops and supports software, services, devices and solutions.',
            sector: 'Technology',
            industry: 'Software—Infrastructure',
            website: 'https://www.microsoft.com'
          }
        };
      }
      return null;
    };

    const profile = await getYahooAssetProfile('MSFT');
    assert.equal(profile.description, 'Microsoft Corporation develops and supports software, services, devices and solutions.');
    assert.equal(profile.sector, 'Technology');
    assert.equal(profile.industry, 'Software—Infrastructure');
    assert.equal(profile.website, 'https://www.microsoft.com');
  } finally {
    yahooFinance.quoteSummary = origSummary;
  }
});

test('UCITS Ireland ETF resolution handles LSEETF, SMART, OTHER and European exchanges', () => {
  assert.equal(resolveYahooSymbol({ ticker: 'VWRA', exchange: 'LSEETF', currency: 'USD', asset_class: 'etf', isin: 'IE00BK5BQT80' }), 'VWRA.L');
  assert.equal(resolveYahooSymbol({ ticker: 'IMID', exchange: 'SMART', currency: 'USD', asset_class: 'etf', isin: 'IE00B3YLTY66' }), 'IMID.L');
  assert.equal(resolveYahooSymbol({ ticker: 'CSPX', exchange: 'OTHER', currency: 'USD', asset_class: 'etf', isin: 'IE00B5BMR087' }), 'CSPX.L');
  assert.equal(resolveYahooSymbol({ ticker: 'SGLN', exchange: 'LSEETF', currency: 'USD', asset_class: 'etf', isin: 'IE00B4ND3602' }), 'SGLN.L');
  assert.equal(resolveYahooSymbol({ ticker: 'VWCE', exchange: 'SMART', currency: 'EUR', asset_class: 'etf', isin: 'IE00BK5BQT80' }), 'VWCE.DE');
  assert.equal(resolveYahooSymbol({ ticker: 'VWCE', exchange: 'IBIS2', currency: 'EUR', asset_class: 'etf', isin: 'IE00BK5BQT80' }), 'VWCE.DE');

  const vwceCandidates = getYahooCandidateSymbols({ ticker: 'VWCE', exchange: 'SMART', currency: 'EUR', asset_class: 'etf', isin: 'IE00BK5BQT80' });
  assert.deepEqual(vwceCandidates.slice(0, 3), ['VWCE.DE', 'VWCE.AS', 'VWCE.MI']);

  assert.equal(isUcitsEuropeanEtf({ ticker: 'VWRA', exchange: 'LSEETF', asset_class: 'etf' }), true);
  assert.equal(isUcitsEuropeanEtf({ ticker: 'IMID', exchange: 'SMART', asset_class: 'etf', isin: 'IE00B3YLTY66' }), true);
  assert.equal(isUcitsEuropeanEtf({ ticker: 'VOO', exchange: 'NYSE ARCA', asset_class: 'etf', isin: 'US9229083632' }), false);
});

test('getYahooQuote and getHistoricalCloses normalize GBp/GBX pence to GBP without touching standard GBP', async () => {
  const origQuote = yahooFinance.quote;
  const origChart = yahooFinance.chart;
  const marketDb = getTestMarketDb();

  assert.equal(isLondonPenceCurrency('GBp'), true);
  assert.equal(isLondonPenceCurrency('GBX'), true);
  assert.equal(isLondonPenceCurrency('GBP'), false);
  assert.equal(isLondonPenceCurrency('USD'), false);

  try {
    yahooFinance.quote = async (sym) => {
      if (sym === 'SGLN.L') {
        return {
          regularMarketPrice: 4520,
          regularMarketPreviousClose: 4480,
          regularMarketChange: 40,
          regularMarketChangePercent: 0.8929,
          regularMarketDayHigh: 4550,
          regularMarketDayLow: 4470,
          currency: 'GBp',
          regularMarketTime: 1760472000000
        };
      }
      if (sym === 'IGLN.L') {
        return {
          regularMarketPrice: 55.2,
          regularMarketPreviousClose: 54.8,
          currency: 'GBP',
          regularMarketTime: 1760472000000
        };
      }
      return null;
    };

    const penceQuote = await getYahooQuote('SGLN.L');
    assert.equal(penceQuote.price, 45.2);
    assert.equal(penceQuote.prev_close, 44.8);
    assert.equal(penceQuote.change, 0.4);
    assert.equal(penceQuote.high, 45.5);
    assert.equal(penceQuote.low, 44.7);
    assert.equal(penceQuote.currency, 'GBP');
    assert.equal(penceQuote.change_pct, 0.8929);

    const gbpQuote = await getYahooQuote('IGLN.L');
    assert.equal(gbpQuote.price, 55.2);
    assert.equal(gbpQuote.prev_close, 54.8);
    assert.equal(gbpQuote.currency, 'GBP');

    yahooFinance.chart = async (sym) => ({
      meta: { symbol: sym, currency: 'GBX' },
      quotes: [
        { date: new Date('2026-04-01T00:00:00Z'), close: 4410 },
        { date: new Date('2026-04-02T00:00:00Z'), close: 4520 }
      ]
    });

    const hist = await getHistoricalCloses('SGLN.L', '2026-04-01', '2026-04-03');
    assert.equal(hist.currency, 'GBP');
    assert.equal(hist.points.length, 2);
    assert.equal(hist.points[0].close, 44.1);
    assert.equal(hist.points[1].close, 45.2);
    assert.equal(hist.points[1].currency, 'GBP');
  } finally {
    yahooFinance.quote = origQuote;
    yahooFinance.chart = origChart;
    marketDb.prepare("DELETE FROM raw_api_responses WHERE provider = 'yahoo' AND symbol IN ('SGLN.L', 'IGLN.L')").run();
  }
});

test('resolveYahooQuoteForListing prioritizes USD listing via ISIN search when primary candidate is GBP', async () => {
  const origSearch = yahooFinance.search;
  try {
    yahooFinance.search = async () => ({
      quotes: [
        { symbol: 'SGLN.L', quoteType: 'ETF', currency: 'GBp' },
        { symbol: 'IGLN.L', quoteType: 'ETF', currency: 'USD' }
      ]
    });

    const foundByIsin = await searchYahooSymbolByIsin('IE00B4ND3602', 'USD');
    assert.equal(foundByIsin, 'IGLN.L');

    const listing = {
      ticker: 'SGLN',
      exchange: 'SMART',
      currency: 'USD',
      asset_class: 'etf',
      isin: 'IE00B4ND3602'
    };

    const res = await resolveYahooQuoteForListing(listing, {
      quoteFn: async (sym) => {
        if (sym === 'SGLN.L') return { price: 45.2, currency: 'GBP', prev_close: 44.8, change_pct: 0.89 };
        if (sym === 'IGLN.L') return { price: 58.1, currency: 'USD', prev_close: 57.5, change_pct: 1.04 };
        throw new Error('404');
      }
    });

    assert.equal(res.symbol, 'IGLN.L');
    assert.equal(res.quote.currency, 'USD');
    assert.equal(res.quote.price, 58.1);
  } finally {
    yahooFinance.search = origSearch;
  }
});

/* -------------------------------------------------------------------------- */
/*                            CEDEAR Parity Tests                             */
/* -------------------------------------------------------------------------- */

test('calculateCedearParity computes theoretical price, implicit USD, parity and spread', () => {
  const parity = calculateCedearParity({
    cedearPriceArs: 14000,
    underlyingPriceUsd: 180,
    cclRate: 1200,
    ratioCedear: 10,
    ratioUnderlying: 1
  });

  // theoreticalPriceArs = (180 * 1200 * 1) / 10 = 21600.00
  // implicitUsd = (14000 * 10) / (180 * 1) = 777.78
  // parityPct = (14000 / 21600) * 100 = 64.81
  // spreadPct = ((777.7777... - 1200) / 1200) * 100 = -35.19
  assert.equal(parity.theoreticalPriceArs, 21600);
  assert.equal(parity.implicitUsd, 777.78);
  assert.equal(parity.parityPct, 64.81);
  assert.equal(parity.spreadPct, -35.19);

  assert.throws(() => calculateCedearParity({ cedearPriceArs: -10, underlyingPriceUsd: 100, cclRate: 1000, ratioCedear: 1 }), /inválidos/);
  assert.throws(() => calculateCedearParity({ cedearPriceArs: 100, underlyingPriceUsd: 0, cclRate: 1000, ratioCedear: 1 }), /inválidos/);
});

test('getCedearRatio retrieves preloaded ratios and tolerates .BA suffix', () => {
  const aaplRatio = getCedearRatio('AAPL');
  assert.ok(aaplRatio);
  assert.equal(aaplRatio.ticker, 'AAPL');
  assert.ok(aaplRatio.ratioCedear > 0);
  assert.ok(aaplRatio.ratioUnderlying > 0);

  const aaplBaRatio = getCedearRatio('AAPL.BA');
  assert.ok(aaplBaRatio);
  assert.equal(aaplBaRatio.ticker, 'AAPL');

  assert.equal(getCedearRatio('NONEXISTENT_CEDEAR'), null);
});

/* -------------------------------------------------------------------------- */
/*                         Alpha Vantage Queue Tests                          */
/* -------------------------------------------------------------------------- */

test('getStartOfEasternDay returns valid YYYY-MM-DD HH:MM:SS string for America/New_York midnight', () => {
  const current = getStartOfEasternDay();
  assert.match(current, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  // Summer time (EDT, UTC-4): 00:00 EDT is 04:00 UTC
  const summerDate = new Date('2026-10-20T15:30:00.000Z');
  assert.equal(getStartOfEasternDay(summerDate), '2026-10-20 04:00:00');

  // Winter time (EST, UTC-5): 00:00 EST is 05:00 UTC
  const winterDate = new Date('2026-01-15T15:30:00.000Z');
  assert.equal(getStartOfEasternDay(winterDate), '2026-01-15 05:00:00');
});

test('enqueueStatements adds pending tasks without duplicates', () => {
  const marketDb = getTestMarketDb();
  marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol = 'TESTSYM'").run();

  try {
    const res1 = enqueueStatements('TESTSYM', 5);
    assert.equal(res1.symbol, 'TESTSYM');
    assert.equal(res1.enqueued, 3);
    assert.equal(res1.alreadyQueued, 0);

    const res2 = enqueueStatements('TESTSYM', 5);
    assert.equal(res2.symbol, 'TESTSYM');
    assert.equal(res2.enqueued, 0);
    assert.equal(res2.alreadyQueued, 3);
  } finally {
    marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol = 'TESTSYM'").run();
  }
});

test('queue halts when daily budget of 25 calls is reached and reports paused status', async () => {
  const marketDb = getTestMarketDb();
  marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol = 'BUDGETSYM'").run();
  db.prepare("DELETE FROM cartera_api_calls WHERE symbol = 'BUDGETSYM'").run();

  try {
    enqueueStatements('BUDGETSYM', 1);

    // Verify processQueue halts when dailyBudget is already met
    const pausedRes = await processQueue({
      dailyBudget: 0,
      delayMs: 0
    });
    assert.equal(pausedRes.paused, true);
    assert.equal(pausedRes.reason, 'DAILY_BUDGET_EXCEEDED');

    // Simulate 25 calls in cartera_api_calls
    for (let i = 0; i < 25; i++) {
      db.prepare(`
        INSERT INTO cartera_api_calls (provider, endpoint, symbol, status, called_at)
        VALUES ('alphavantage', 'OVERVIEW', 'BUDGETSYM', 'ok', datetime('now'))
      `).run();
    }

    const status = getQueueStatus();
    assert.ok(status.callsLast24h >= 25);
    assert.equal(status.callsToday, status.callsLast24h);
    assert.ok(Array.isArray(status.pendingTasks));
    assert.equal(status.isPaused, true);
    assert.equal(status.pausedReason, 'DAILY_BUDGET_EXCEEDED');
  } finally {
    marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol = 'BUDGETSYM'").run();
    db.prepare("DELETE FROM cartera_api_calls WHERE symbol = 'BUDGETSYM'").run();
  }
});

test('processQueue processes multiple symbols sequentially when budget is available', async () => {
  const marketDb = getTestMarketDb();
  marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol IN ('SYM1', 'SYM2')").run();
  db.prepare("DELETE FROM cartera_api_calls WHERE symbol IN ('SYM1', 'SYM2')").run();

  try {
    enqueueStatements('SYM1', 10);
    enqueueStatements('SYM2', 5);

    const statusBefore = getQueueStatus();
    const symTasks = statusBefore.pendingTasks.filter((t) => t.symbol === 'SYM1' || t.symbol === 'SYM2');
    assert.equal(symTasks.length, 6);
    assert.equal(symTasks[0].symbol, 'SYM1'); // Higher priority first

    const mockFetcher = async () => ({ annualReports: [] });
    const initialCalls = getQueueStatus().callsToday;
    const res = await processQueue({
      symbols: ['SYM1', 'SYM2'],
      dailyBudget: initialCalls + 10,
      delayMs: 0,
      fetchers: {
        getIncomeStatement: mockFetcher,
        getBalanceSheet: mockFetcher,
        getCashFlow: mockFetcher
      }
    });

    assert.equal(res.processedCount, 6);
    assert.equal(res.paused, false);

    const statusAfter = getQueueStatus();
    const remainingSymTasks = statusAfter.pendingTasks.filter((t) => t.symbol === 'SYM1' || t.symbol === 'SYM2');
    assert.equal(remainingSymTasks.length, 0);
  } finally {
    marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol IN ('SYM1', 'SYM2')").run();
    db.prepare("DELETE FROM cartera_api_calls WHERE symbol IN ('SYM1', 'SYM2')").run();
  }
});

test('enqueueDeepDive enqueues 4 endpoints and respects 7-day completed cache', () => {
  const marketDb = getTestMarketDb();
  marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol = 'DIVE_SYM'").run();

  try {
    assert.deepEqual(DEEP_DIVE_ENDPOINTS, ['INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW']);

    // First time: enqueues 3 tasks
    const res1 = enqueueDeepDive('DIVE_SYM', 5);
    assert.equal(res1.symbol, 'DIVE_SYM');
    assert.equal(res1.enqueued, 3);
    assert.equal(res1.alreadyQueued, 0);
    assert.equal(res1.cached, false);

    // Second time while pending: 0 enqueued, 3 already queued, cached: true
    const res2 = enqueueDeepDive('DIVE_SYM', 5);
    assert.equal(res2.enqueued, 0);
    assert.equal(res2.alreadyQueued, 3);
    assert.equal(res2.cached, true);

    // Simulate completion in last 7 days
    marketDb.prepare("UPDATE cartera_api_queue SET status = 'completed', executed_at = datetime('now') WHERE symbol = 'DIVE_SYM'").run();

    // Third time after completion: 0 enqueued because already completed in last 7 days
    const res3 = enqueueDeepDive('DIVE_SYM', 5);
    assert.equal(res3.enqueued, 0);
    assert.equal(res3.cached, true);

    // With force = true: re-enqueues 3 tasks despite recent completion
    const res4 = enqueueDeepDive('DIVE_SYM', 5, { force: true });
    assert.equal(res4.enqueued, 3);
    assert.equal(res4.cached, false);
  } finally {
    marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol = 'DIVE_SYM'").run();
  }
});

test('processQueue with statements endpoints processes statements and updates queue status', async () => {
  const marketDb = getTestMarketDb();
  marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol = 'AV_TEST'").run();
  db.prepare("DELETE FROM cartera_api_calls WHERE symbol = 'AV_TEST'").run();

  // Create an asset for AV_TEST
  const insertAsset = db.prepare("INSERT INTO cartera_assets (name, asset_class) VALUES ('Alpha Test Corp', 'stock')").run();
  const assetId = Number(insertAsset.lastInsertRowid);
  db.prepare("INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, is_primary) VALUES (?, 'AV_TEST', 'NASDAQ', 'USD', 1)").run(assetId);

  try {
    enqueueDeepDive('AV_TEST', 10);

    const mockStatements = async () => ({ annualReports: [] });

    const initialCalls = getQueueStatus().callsToday;
    const res = await processQueue({
      symbol: 'AV_TEST',
      dailyBudget: initialCalls + 10,
      delayMs: 0,
      fetchers: {
        getIncomeStatement: mockStatements,
        getBalanceSheet: mockStatements,
        getCashFlow: mockStatements
      }
    });

    assert.equal(res.processedCount, 3);
  } finally {
    marketDb.prepare("DELETE FROM cartera_api_queue WHERE symbol = 'AV_TEST'").run();
    db.prepare("DELETE FROM cartera_api_calls WHERE symbol = 'AV_TEST'").run();
    db.prepare('DELETE FROM cartera_fundamentals WHERE asset_id = ?').run(assetId);
    db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
    db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
  }
});

/* -------------------------------------------------------------------------- */
/*                     Plan 01 B1: Yahoo Search, ETF, FX, adj_close           */
/* -------------------------------------------------------------------------- */

test('market_price_history persists and returns adj_close with fallback to close', () => {
  const mdb = getTestMarketDb();
  mdb.prepare("DELETE FROM market_price_history WHERE symbol = 'ADJ_TEST'").run();
  try {
    const count = upsertMarketPriceHistory('ADJ_TEST', [
      { date: '2026-01-02', close: 100, adj_close: 95.5, currency: 'USD' },
      { date: '2026-01-03', close: 102, currency: 'USD' }
    ]);
    assert.equal(count, 2);
    const map = getMarketPriceHistory(['ADJ_TEST']);
    const rows = map.get('ADJ_TEST');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].close, 100);
    assert.equal(rows[0].adj_close, 95.5);
    assert.equal(rows[1].close, 102);
    assert.equal(rows[1].adj_close, 102);
  } finally {
    mdb.prepare("DELETE FROM market_price_history WHERE symbol = 'ADJ_TEST'").run();
  }
});

test('getHistoricalCloses extracts adj_close with GBp guard and fallback', async () => {
  const origChart = yahooFinance.chart;
  try {
    yahooFinance.chart = async () => ({
      meta: { symbol: 'TEST.L', currency: 'GBp' },
      quotes: [
        { date: '2026-01-02T00:00:00Z', close: 10000, adjclose: 9850 },
        { date: '2026-01-03T00:00:00Z', close: 10200 }
      ]
    });
    const res = await getHistoricalCloses('TEST.L', '2026-01-01', '2026-01-05');
    assert.equal(res.currency, 'GBP');
    assert.equal(res.points.length, 2);
    assert.equal(res.points[0].close, 100);
    assert.equal(res.points[0].adj_close, 98.5);
    assert.equal(res.points[1].close, 102);
    assert.equal(res.points[1].adj_close, 102);
  } finally {
    yahooFinance.chart = origChart;
  }
});

test('searchYahooInstruments maps exchanges, real quote currencies, GBp guard, and tradeable flag', async () => {
  const origSearch = yahooFinance.search;
  try {
    yahooFinance.search = async () => ({
      quotes: [
        { symbol: 'VWRA.L', shortname: 'Vanguard FTSE All-World USD', exchange: 'LSE', quoteType: 'ETF' },
        { symbol: 'VWCE.DE', shortname: 'Vanguard FTSE All-World EUR', exchange: 'GER', quoteType: 'ETF' },
        { symbol: 'AAPL.BA', shortname: 'Apple Inc CEDEAR', exchange: 'BUE', quoteType: 'EQUITY' },
        { symbol: 'VWRP.L', shortname: 'Vanguard FTSE All-World GBP', exchange: 'LSE', quoteType: 'ETF' }
      ]
    });

    const mockQuotes = {
      'VWRA.L': { price: 135.2, currency: 'USD', exchange: 'LSE', long_name: 'Vanguard FTSE All-World UCITS ETF USD' },
      'VWCE.DE': { price: 124.5, currency: 'EUR', exchange: 'GER', long_name: 'Vanguard FTSE All-World UCITS ETF EUR' },
      'AAPL.BA': { price: 24500, currency: 'ARS', exchange: 'BUE', long_name: 'Apple Inc CEDEAR' },
      'VWRP.L': { price: 106.4, currency: 'GBP', exchange: 'LSE', long_name: 'Vanguard FTSE All-World UCITS ETF GBP' }
    };

    const items = await searchYahooInstruments('VWRA', {
      quoteFn: async (sym) => mockQuotes[sym] || null
    });

    assert.equal(items.length, 4);
    assert.equal(items[0].ticker, 'VWRA');
    assert.equal(items[0].exchange, 'LSE');
    assert.equal(items[0].currency, 'USD');
    assert.equal(items[0].is_tradeable_currency, true);
    assert.equal(items[0].asset_class, 'etf');
    assert.equal(items[0].price, 135.2);

    assert.equal(items[1].exchange, 'XETRA');
    assert.equal(items[1].currency, 'EUR');
    assert.equal(items[1].is_tradeable_currency, false);

    assert.equal(items[2].ticker, 'AAPL');
    assert.equal(items[2].exchange, 'BCBA');
    assert.equal(items[2].asset_class, 'cedear');
    assert.equal(items[2].is_tradeable_currency, true);

    assert.equal(items[3].currency, 'GBP');
    assert.equal(items[3].is_tradeable_currency, false);

    assert.deepEqual(await searchYahooInstruments('   '), []);
    assert.equal(mapYahooExchange('NMS', 'AAPL'), 'NASDAQ');
    assert.equal(mapYahooExchange('NYQ', 'KO'), 'NYSE');
  } finally {
    yahooFinance.search = origSearch;
  }
});

test('normalizeYahooSectorWeights converts fractions to percentages and normalizes >100%', () => {
  assert.equal(normalizeYahooSectorWeights([]), null);
  assert.equal(normalizeYahooSectorWeights(null), null);

  const weights = normalizeYahooSectorWeights([
    { technology: 0.284 },
    { financial_services: 0.152 },
    { healthcare: 0.12 },
    { energy: 0 }
  ]);
  assert.deepEqual(weights, {
    Technology: 28.4,
    'Financial Services': 15.2,
    Healthcare: 12
  });

  const over = normalizeYahooSectorWeights([
    { technology: 0.6 },
    { healthcare: 0.5 }
  ]);
  const sum = Object.values(over).reduce((a, b) => a + b, 0);
  assert.ok(sum <= 100.01 && sum >= 99.99);
});

test('getYahooFxRate handles same currency, direct pair, inverse fallback and 12h cache', async () => {
  const mdb = getTestMarketDb();
  mdb.prepare("DELETE FROM raw_api_responses WHERE provider = 'yahoo_fx'").run();
  try {
    assert.equal(await getYahooFxRate('USD', 'USD'), 1);
    assert.equal(await getYahooFxRate(null, 'USD'), null);

    let calls = 0;
    const rate1 = await getYahooFxRate('TWD', 'USD', {
      quoteFn: async (sym) => {
        calls++;
        if (sym === 'TWDUSD=X') return { price: 0.03125 };
        throw new Error('not found');
      }
    });
    assert.equal(rate1, 0.03125);
    assert.equal(calls, 1);

    // Second call hits 12h cache
    const rate2 = await getYahooFxRate('TWD', 'USD', {
      quoteFn: async () => {
        calls++;
        return { price: 999 };
      }
    });
    assert.equal(rate2, 0.03125);
    assert.equal(calls, 1);

    // Inverse fallback when direct fails
    const rateInv = await getYahooFxRate('DKK', 'USD', {
      quoteFn: async (sym) => {
        if (sym === 'DKKUSD=X') throw new Error('404');
        if (sym === 'USDDKK=X') return { price: 7.0 };
        throw new Error('404');
      }
    });
    assert.ok(Math.abs(rateInv - 1 / 7) < 1e-9);
  } finally {
    mdb.prepare("DELETE FROM raw_api_responses WHERE provider = 'yahoo_fx'").run();
  }
});

test('getYahooFundamentals extracts financial_currency into overview and statements', async () => {
  const origSummary = yahooFinance.quoteSummary;
  try {
    yahooFinance.quoteSummary = async () => ({
      defaultKeyStatistics: { sharesOutstanding: 5180000000, beta: 1.15 },
      financialData: {
        financialCurrency: 'TWD',
        totalRevenue: 2500000000000,
        operatingCashflow: 1400000000000,
        freeCashflow: 600000000000,
        ebitda: 1600000000000,
        totalCash: 1800000000000,
        totalDebt: 900000000000,
        operatingMargins: 0.42
      },
      summaryDetail: { currency: 'USD', marketCap: 900000000000 },
      assetProfile: { sector: 'Technology', industry: 'Semiconductors' }
    });

    const res = await getYahooFundamentals('TSM');
    assert.equal(res.overview.financial_currency, 'TWD');
    assert.equal(res.overview.target_currency, 'USD');
    assert.equal(res.statements.financial_currency, 'TWD');
  } finally {
    yahooFinance.quoteSummary = origSummary;
  }
});




// Filter noisy internal deprecation & non-EU redirect warnings from yahoo-finance2
const origWarn = console.warn;
console.warn = function (...args) {
  if (typeof args[0] === 'string' && args[0].includes('[yahoo-finance2] v2 is no longer maintained')) {
    return;
  }
  return origWarn.apply(console, args);
};

const origError = console.error;
console.error = function (...args) {
  if (
    typeof args[0] === 'string' &&
    (args[0].includes('We expected a redirect to guce.yahoo.com') ||
     args[0].includes("We'll try to continue anyway"))
  ) {
    return;
  }
  return origError.apply(console, args);
};

const { default: yahooFinance } = await import('yahoo-finance2');
import { saveRawApiResponse } from '../../marketDb.js';
import { ProviderError } from './providerError.js';

// Suppress unneeded telemetry notices from yahoo-finance2
try {
  if (typeof yahooFinance?.suppressNotices === 'function') {
    yahooFinance.suppressNotices(['yahooSurvey']);
  }
  yahooFinance?.setGlobalConfig?.({
    logger: {
      info: () => {},
      warn: () => {},
      error: (...args) => console.error(...args),
      debug: () => {}
    }
  });
} catch {
  // Ignore notice suppression failure
}

const DEFAULT_FETCH_OPTIONS = {
  fetchOptions: {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    }
  }
};

export const YAHOO_EXCHANGE_SUFFIX_MAP = {
  LSE: '.L', LON: '.L', LSEETF: '.L',
  XETRA: '.DE', IBIS: '.DE', IBIS2: '.DE',
  FRA: '.F', FWB: '.F',
  SIX: '.SW', SWX: '.SW', EBS: '.SW', VIRTX: '.SW',
  AEB: '.AS', AMS: '.AS', ENXTAM: '.AS',
  SBF: '.PA', EPA: '.PA', PAR: '.PA', ENXTP: '.PA',
  BRU: '.BR', ENXTB: '.BR',
  LIS: '.LS', ENXTL: '.LS',
  BVME: '.MI', MIL: '.MI', MTA: '.MI',
  BME: '.MC', MCE: '.MC', BM: '.MC',
  TSX: '.TO', TSE: '.TO',
  TSXV: '.V', VENTURE: '.V',
  ASX: '.AX',
  HKEX: '.HK', SEHK: '.HK', HKG: '.HK',
  TYO: '.T', TSEJ: '.T',
  BCBA: '.BA', BYMA: '.BA', BA: '.BA',
  B3: '.SA', BVMF: '.SA', SAO: '.SA'
};

const US_EXCHANGES_SET = new Set(['US', 'NASDAQ', 'NYSE', 'AMEX', 'BATS', 'NYSE ARCA', 'ARCA']);

/**
 * Resuelve el símbolo canónico de Yahoo Finance para un listing determinado.
 */
export function resolveYahooSymbol(listing) {
  if (!listing) return null;
  const rawTicker = String(listing.ticker || '').trim().toUpperCase();
  const rawProvider = String(listing.provider_symbol || '').trim().toUpperCase();
  const exchange = String(listing.exchange || '').trim().toUpperCase();
  const assetClass = String(listing.asset_class || '').trim().toLowerCase();

  // 1. Si provider_symbol ya contiene un sufijo explícito (.L, .BA, .DE, etc.)
  if (rawProvider && rawProvider.includes('.')) {
    return rawProvider;
  }

  // 2. Si ticker ya contiene un sufijo explícito
  if (rawTicker && rawTicker.includes('.')) {
    return rawTicker;
  }

  // 3. Regla específica para Crypto
  if (assetClass === 'crypto' || exchange === 'BINANCE' || exchange === 'CRYPTO') {
    let base = rawTicker;
    if (base.endsWith('USDT')) base = base.slice(0, -4);
    else if (base.endsWith('BUSD') || base.endsWith('USDC')) base = base.slice(0, -4);
    return `${base}-USD`;
  }

  // 4. Regla específica para CEDEARs
  if (assetClass === 'cedear') {
    return `${rawTicker}.BA`;
  }

  // 5. Mapeo por tabla de exchange
  if (YAHOO_EXCHANGE_SUFFIX_MAP[exchange]) {
    return `${rawTicker}${YAHOO_EXCHANGE_SUFFIX_MAP[exchange]}`;
  }

  // 6. Mercados estadounidenses no llevan sufijo en Yahoo Finance
  if (US_EXCHANGES_SET.has(exchange)) {
    return rawTicker;
  }

  // 7. Fallback seguro
  return rawProvider || rawTicker;
}

/**
 * Maps any error caught during Yahoo Finance operations to a standardized ProviderError.
 *
 * @param {any} err - Caught error
 * @returns {ProviderError} Standardized ProviderError
 */
function mapYahooError(err) {
  if (err instanceof ProviderError) return err;
  const status = Number(err?.statusCode || err?.status) || 500;
  const rawMsg = err?.message || 'Error desconocido';
  const message = rawMsg.startsWith('Yahoo Finance') ? rawMsg : `Yahoo Finance: ${rawMsg}`;
  const providerErr = new ProviderError(message, status);
  providerErr.provider = 'yahoo';
  providerErr.statusCode = status;
  return providerErr;
}

/**
 * Validates and normalizes the ticker symbol.
 *
 * @param {string} symbol
 * @returns {string} Normalized uppercase symbol
 */
function normalizeSymbol(symbol) {
  if (!symbol || typeof symbol !== 'string') {
    const err = new ProviderError('Símbolo inválido para Yahoo Finance.', 400);
    err.provider = 'yahoo';
    err.statusCode = 400;
    throw err;
  }
  const clean = symbol.trim().toUpperCase();
  if (!clean) {
    const err = new ProviderError('Símbolo inválido para Yahoo Finance.', 400);
    err.provider = 'yahoo';
    err.statusCode = 400;
    throw err;
  }
  return clean;
}

/**
 * Fetches current market quote from Yahoo Finance for a given symbol (e.g. 'VWRA.L', 'AAPL.BA').
 * Saves raw response to the Data Lake.
 *
 * @param {string} symbol - Ticker symbol
 * @returns {Promise<{
 *   price: number,
 *   currency: string,
 *   change: number|null,
 *   change_percent: number|null,
 *   high: number|null,
 *   low: number|null,
 *   volume: number|null,
 *   as_of: string
 * }>} Normalized quote object
 */
export async function getYahooQuote(symbol) {
  const cleanSymbol = normalizeSymbol(symbol);
  try {
    const rawQuote = await yahooFinance.quote(cleanSymbol, {}, DEFAULT_FETCH_OPTIONS);
    saveRawApiResponse('yahoo', 'quote', cleanSymbol, rawQuote);

    if (!rawQuote || rawQuote.regularMarketPrice == null) {
      const err = new ProviderError(`Yahoo Finance: No se obtuvo precio para el símbolo ${cleanSymbol}.`, 404);
      err.provider = 'yahoo';
      err.statusCode = 404;
      throw err;
    }

    let as_of;
    try {
      as_of = rawQuote.regularMarketTime
        ? new Date(rawQuote.regularMarketTime).toISOString()
        : new Date().toISOString();
    } catch {
      as_of = new Date().toISOString();
    }

    const rawPrevClose = rawQuote.regularMarketPreviousClose != null ? Number(rawQuote.regularMarketPreviousClose) : NaN;
    const prev_close = Number.isFinite(rawPrevClose) && rawPrevClose > 0 ? rawPrevClose : null;
    const rawChangePct = rawQuote.regularMarketChangePercent != null ? Number(rawQuote.regularMarketChangePercent) : NaN;
    const change_pct = Number.isFinite(rawChangePct)
      ? rawChangePct
      : (prev_close ? ((rawQuote.regularMarketPrice - prev_close) / prev_close) * 100 : null);

    return {
      price: rawQuote.regularMarketPrice,
      currency: rawQuote.currency || 'USD',
      prev_close,
      change: rawQuote.regularMarketChange ?? null,
      change_pct,
      change_percent: change_pct,
      high: rawQuote.regularMarketDayHigh ?? null,
      low: rawQuote.regularMarketDayLow ?? null,
      volume: rawQuote.regularMarketVolume ?? null,
      as_of
    };
  } catch (err) {
    throw mapYahooError(err);
  }
}

/**
 * Fetches ETF profile details (TER, AUM, category, family) from Yahoo Finance.
 * Saves raw response to the Data Lake.
 *
 * @param {string} symbol - ETF ticker symbol (e.g. 'CSPX.L')
 * @returns {Promise<{
 *   ter: number|null,
 *   aum: number|null,
 *   category: string|null,
 *   family: string|null
 * }>}
 */
export async function getYahooEtfProfile(symbol) {
  const cleanSymbol = normalizeSymbol(symbol);
  try {
    const rawSummary = await yahooFinance.quoteSummary(cleanSymbol, {
      modules: ['fundProfile', 'defaultKeyStatistics']
    }, DEFAULT_FETCH_OPTIONS);
    saveRawApiResponse('yahoo', 'quoteSummary.etf', cleanSymbol, rawSummary);

    const fundProfile = rawSummary?.fundProfile;
    const defaultKeyStatistics = rawSummary?.defaultKeyStatistics;

    return {
      ter: fundProfile?.feesExpensesInvestment?.annualReportExpenseRatio ?? null,
      aum: defaultKeyStatistics?.totalAssets ?? null,
      category: fundProfile?.categoryName ?? null,
      family: fundProfile?.family ?? null
    };
  } catch (err) {
    throw mapYahooError(err);
  }
}

/**
 * Fetches qualitative company/asset profile (description, sector, industry, website) from Yahoo Finance.
 * Saves raw response to the Data Lake.
 *
 * @param {string} symbol - Asset ticker symbol (e.g. 'AAPL', 'MSFT')
 * @returns {Promise<{
 *   description: string|null,
 *   sector: string|null,
 *   industry: string|null,
 *   website: string|null
 * }>}
 */
export async function getYahooAssetProfile(symbol) {
  const cleanSymbol = normalizeSymbol(symbol);
  try {
    const rawProfile = await yahooFinance.quoteSummary(cleanSymbol, {
      modules: ['assetProfile']
    }, DEFAULT_FETCH_OPTIONS);
    saveRawApiResponse('yahoo', 'quoteSummary.assetProfile', cleanSymbol, rawProfile);

    const assetProfile = rawProfile?.assetProfile;

    return {
      description: assetProfile?.longBusinessSummary ?? null,
      sector: assetProfile?.sector ?? null,
      industry: assetProfile?.industry ?? null,
      website: assetProfile?.website ?? null
    };
  } catch (err) {
    throw mapYahooError(err);
  }
}

/**
 * Extrae tanto el snapshot de OVERVIEW como el de STATEMENTS de respaldo mediante quoteSummary.
 */
export async function getYahooFundamentals(symbol) {
  const cleanSymbol = normalizeSymbol(symbol);
  try {
    const rawSummary = await yahooFinance.quoteSummary(cleanSymbol, {
      modules: [
        'defaultKeyStatistics',
        'financialData',
        'summaryDetail',
        'recommendationTrend',
        'assetProfile',
        'incomeStatementHistoryQuarterly',
        'balanceSheetHistoryQuarterly',
        'cashflowStatementHistoryQuarterly'
      ]
    }, DEFAULT_FETCH_OPTIONS);

    saveRawApiResponse('yahoo', 'quoteSummary.fundamentals', cleanSymbol, rawSummary);

    const stats = rawSummary?.defaultKeyStatistics || {};
    const fin = rawSummary?.financialData || {};
    const sum = rawSummary?.summaryDetail || {};
    const profile = rawSummary?.assetProfile || {};
    const recTrend = Array.isArray(rawSummary?.recommendationTrend?.trend)
      ? rawSummary.recommendationTrend.trend[0]
      : null;

    // 1. Armado de Overview Snapshot
    const overview = {
      pe_trailing: sum.trailingPE ?? stats.trailingPE ?? null,
      pe_forward: fin.forwardPE ?? stats.forwardPE ?? sum.forwardPE ?? null,
      peg: stats.pegRatio ?? null,
      eps_ttm: stats.trailingEps ?? null,
      shares_outstanding: stats.sharesOutstanding ?? null,
      beta: stats.beta ?? null,
      ev_to_ebitda: stats.enterpriseToEbitda ?? null,
      roe: fin.returnOnEquity ?? null,
      gross_margin: fin.grossMargins ?? null,
      operating_margin: fin.operatingMargins ?? null,
      net_margin: fin.profitMargins ?? null,
      revenue_growth_yoy: fin.revenueGrowth ?? null,
      earnings_growth_yoy: fin.earningsGrowth ?? stats.earningsQuarterlyGrowth ?? null,
      dividend_yield: sum.dividendYield ?? null,
      week_52_high: sum.fiftyTwoWeekHigh ?? null,
      week_52_low: sum.fiftyTwoWeekLow ?? null,
      market_cap: sum.marketCap ?? stats.enterpriseValue ?? null,
      analyst_target: fin.targetMedianPrice ?? fin.targetMeanPrice ?? null,
      target_currency: fin.financialCurrency ?? 'USD',
      rec_strong_buy: recTrend?.strongBuy ?? null,
      rec_buy: recTrend?.buy ?? null,
      rec_hold: recTrend?.hold ?? null,
      rec_sell: recTrend?.sell ?? null,
      rec_strong_sell: recTrend?.strongSell ?? null,
      latest_quarter: null,
      sector: profile.sector || null,
      industry: profile.industry || null,
      description: profile.longBusinessSummary || null
    };

    // 2. Armado de Statements Snapshot de Respaldo
    const incHistory = rawSummary?.incomeStatementHistoryQuarterly?.incomeStatementHistory || [];
    const balHistory = rawSummary?.balanceSheetHistoryQuarterly?.balanceSheetStatements || [];
    const cfHistory = rawSummary?.cashflowStatementHistoryQuarterly?.cashflowStatements || [];

    let statements = null;
    if (incHistory.length >= 3 && cfHistory.length >= 3 && balHistory.length >= 1) {
      const sumField = (list, field) => {
        let total = 0;
        const count = Math.min(list.length, 4);
        for (let i = 0; i < count; i++) {
          const val = list[i][field];
          if (val == null) return null;
          total += val;
        }
        return count === 3 ? total * (4 / 3) : total;
      };

      const revenue_ttm = sumField(incHistory, 'totalRevenue') ?? fin.totalRevenue ?? null;
      const ocf = sumField(cfHistory, 'totalCashFromOperatingActivities') ?? fin.operatingCashflow ?? null;
      const capex = sumField(cfHistory, 'capitalExpenditures') ?? null;
      const fcf_ttm = (ocf !== null && capex !== null) ? ocf - Math.abs(capex) : (fin.freeCashflow ?? null);
      const ebit = sumField(incHistory, 'ebit') ?? null;
      const deprec = sumField(cfHistory, 'depreciation') ?? 0;
      const ebitda_ttm = ebit !== null ? ebit + deprec : (fin.ebitda ?? null);
      const interest_expense_ttm = sumField(incHistory, 'interestExpense');

      const bal0 = balHistory[0] || {};
      const total_cash = (bal0.cash != null || bal0.shortTermInvestments != null)
        ? (bal0.cash || 0) + (bal0.shortTermInvestments || 0)
        : (fin.totalCash ?? null);
      const total_debt = (bal0.shortLongTermDebt != null || bal0.longTermDebt != null)
        ? (bal0.shortLongTermDebt || 0) + (bal0.longTermDebt || 0)
        : (fin.totalDebt ?? null);
      const book_value_total = bal0.totalStockholderEquity ??
        (stats.bookValue && stats.sharesOutstanding ? stats.bookValue * stats.sharesOutstanding : null);

      const tax = sumField(incHistory, 'incomeTaxExpense');
      const pretax = sumField(incHistory, 'incomeBeforeTax');
      const taxRate = pretax !== null && tax !== null && pretax > 0
        ? Math.min(Math.max(tax / pretax, 0), 0.40)
        : 0.21;
      const nopat_ttm = ebit !== null ? ebit * (1 - taxRate) : null;

      let roic = null;
      if (nopat_ttm !== null && total_debt !== null && book_value_total !== null && total_cash !== null && revenue_ttm !== null) {
        const excessCash = Math.max(0, total_cash - 0.02 * revenue_ttm);
        const ic = total_debt + Math.max(book_value_total, 0) - excessCash;
        const icFloor = 0.10 * revenue_ttm;
        const finalIc = ic <= 0 ? icFloor : ic;
        if (finalIc > 0) roic = Math.min(Math.max(nopat_ttm / finalIc, -0.50), 0.60);
      }

      statements = {
        revenue_ttm,
        nopat_ttm,
        depreciation_ttm: deprec,
        sbc_ttm: 0,
        fcf_ttm,
        ebitda_ttm,
        total_debt,
        total_cash,
        interest_expense_ttm,
        effective_tax_rate: taxRate,
        book_value_total,
        operating_cashflow_ttm: ocf,
        avg_operating_margin_5y: fin.operatingMargins ?? null,
        buyback_yield: null,
        roic,
        statements_period: incHistory[0]?.endDate ? new Date(incHistory[0].endDate).toISOString().slice(0, 10) : null,
        shares_outstanding: stats.sharesOutstanding ?? null
      };
    } else if (fin.totalRevenue || fin.operatingCashflow || fin.freeCashflow) {
      // Fallback a financialData directo si no hay historias de 3+ trimestres
      const revenue_ttm = fin.totalRevenue ?? null;
      const ocf = fin.operatingCashflow ?? null;
      const fcf_ttm = fin.freeCashflow ?? null;
      const ebitda_ttm = fin.ebitda ?? null;
      const total_cash = fin.totalCash ?? null;
      const total_debt = fin.totalDebt ?? null;
      const book_value_total = stats.bookValue && stats.sharesOutstanding ? stats.bookValue * stats.sharesOutstanding : null;

      statements = {
        revenue_ttm,
        nopat_ttm: null,
        depreciation_ttm: null,
        sbc_ttm: 0,
        fcf_ttm,
        ebitda_ttm,
        total_debt,
        total_cash,
        interest_expense_ttm: null,
        effective_tax_rate: null,
        book_value_total,
        operating_cashflow_ttm: ocf,
        avg_operating_margin_5y: fin.operatingMargins ?? null,
        buyback_yield: null,
        roic: null,
        statements_period: null,
        shares_outstanding: stats.sharesOutstanding ?? null
      };
    }

    return { overview, statements };
  } catch (err) {
    throw mapYahooError(err);
  }
}

/**
 * Fetches daily historical closing prices from Yahoo Finance chart API for a public symbol.
 *
 * @param {string} symbol - Public ticker or index symbol (e.g. 'AAPL', 'VWRA.L', '^GSPC')
 * @param {string|Date} period1 - Start date ('YYYY-MM-DD' or Date)
 * @param {string|Date} period2 - End date ('YYYY-MM-DD' or Date)
 * @returns {Promise<{ symbol: string, currency: string, points: Array<{ date: string, close: number, currency: string }> }>}
 */
export async function getHistoricalCloses(symbol, period1, period2) {
  const cleanSymbol = normalizeSymbol(symbol);
  if (!period1 || !period2) {
    const err = new ProviderError('Yahoo Finance: period1 y period2 son requeridos para el histórico.', 400);
    err.provider = 'yahoo';
    err.statusCode = 400;
    throw err;
  }

  try {
    const rawChart = await yahooFinance.chart(cleanSymbol, {
      period1,
      period2,
      interval: '1d'
    }, DEFAULT_FETCH_OPTIONS);

    const rawQuotes = Array.isArray(rawChart?.quotes) ? rawChart.quotes : [];
    const currency = String(rawChart?.meta?.currency || 'USD').trim().toUpperCase();

    saveRawApiResponse('yahoo', 'chart.1d', cleanSymbol, {
      meta: rawChart?.meta ? { symbol: rawChart.meta.symbol, currency } : null,
      count: rawQuotes.length,
      period1: String(period1),
      period2: String(period2)
    });

    const byDate = new Map();
    for (const q of rawQuotes) {
      if (!q || q.date == null || q.close == null) continue;
      const closeVal = Number(q.close);
      if (!Number.isFinite(closeVal) || closeVal < 0) continue;
      let isoDate;
      try {
        isoDate = new Date(q.date).toISOString().slice(0, 10);
      } catch {
        continue;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) continue;
      byDate.set(isoDate, { date: isoDate, close: closeVal, currency });
    }

    const points = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    return { symbol: cleanSymbol, currency, points };
  } catch (err) {
    throw mapYahooError(err);
  }
}

export default yahooFinance;

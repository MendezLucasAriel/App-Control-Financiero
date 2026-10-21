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

    return {
      price: rawQuote.regularMarketPrice,
      currency: rawQuote.currency || 'USD',
      change: rawQuote.regularMarketChange ?? null,
      change_percent: rawQuote.regularMarketChangePercent ?? null,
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

export default yahooFinance;

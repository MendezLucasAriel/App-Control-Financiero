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
import { saveRawApiResponse, getCachedRawApiResponse } from '../../marketDb.js';
import { isValidIsin, isTradeableCurrency, parseSymbolMarket } from '../carteraCatalog.js';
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

export const EUROPEAN_ETF_EXCHANGES = new Set([
  'LSE', 'LON', 'LSEETF',
  'XETRA', 'IBIS', 'IBIS2', 'FRA', 'FWB',
  'SIX', 'SWX', 'EBS', 'VIRTX',
  'AEB', 'AMS', 'ENXTAM',
  'SBF', 'EPA', 'PAR', 'ENXTP',
  'BRU', 'ENXTB',
  'LIS', 'ENXTL',
  'BVME', 'MIL', 'MTA',
  'BME', 'MCE', 'BM'
]);

const UCITS_CURRENCY_SUFFIX_MAP = {
  USD: '.L',
  GBP: '.L',
  EUR: '.DE',
  CHF: '.SW'
};

export function isUcitsIsin(isin) {
  if (typeof isin !== 'string') return false;
  const clean = isin.trim().toUpperCase();
  return clean.startsWith('IE') || clean.startsWith('LU');
}

export function isUcitsEuropeanEtf(listing) {
  if (!listing) return false;
  if (isUcitsIsin(listing.isin)) return true;
  const assetClass = String(listing.asset_class || '').trim().toLowerCase();
  const exchange = String(listing.exchange || '').trim().toUpperCase();
  return assetClass === 'etf' && EUROPEAN_ETF_EXCHANGES.has(exchange);
}

/**
 * Detects London pence currency codes ('GBp' with lowercase 'p' or 'GBX'/'gbx').
 * Standard 'GBP' (all uppercase) represents pounds and must NOT be divided by 100.
 */
export function isLondonPenceCurrency(rawCurrency) {
  if (typeof rawCurrency !== 'string') return false;
  const trimmed = rawCurrency.trim();
  return trimmed === 'GBp' || trimmed.toUpperCase() === 'GBX';
}

/**
 * Resuelve el símbolo canónico de Yahoo Finance para un listing determinado.
 */
export function resolveYahooSymbol(listing) {
  if (!listing) return null;
  const rawTicker = String(listing.ticker || '').trim().toUpperCase();
  const rawProvider = String(listing.provider_symbol || '').trim().toUpperCase();
  const exchange = String(listing.exchange || '').trim().toUpperCase();
  const assetClass = String(listing.asset_class || '').trim().toLowerCase();
  const currency = String(listing.currency || '').trim().toUpperCase();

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

  // 5. Mapeo por tabla de exchange (incluye LSEETF -> .L, IBIS/IBIS2/XETRA -> .DE, EBS -> .SW, AEB -> .AS, BVME -> .MI, SBF -> .PA)
  if (YAHOO_EXCHANGE_SUFFIX_MAP[exchange]) {
    return `${rawTicker}${YAHOO_EXCHANGE_SUFFIX_MAP[exchange]}`;
  }

  // 6. ETFs UCITS domiciliados en Irlanda/Luxemburgo (ISIN IE.../LU...) con exchange SMART/OTHER/sin mapear
  if (rawTicker && isUcitsIsin(listing.isin)) {
    const suffix = UCITS_CURRENCY_SUFFIX_MAP[currency] || '.L';
    return `${rawTicker}${suffix}`;
  }

  // 7. Mercados estadounidenses no llevan sufijo en Yahoo Finance
  if (US_EXCHANGES_SET.has(exchange)) {
    return rawTicker;
  }

  // 8. Fallback seguro
  return rawProvider || rawTicker;
}

/**
 * Returns an ordered, deduplicated list of Yahoo Finance candidate symbols for a listing.
 * For UCITS European ETFs without an explicit suffix, includes currency-ordered exchange fallbacks.
 */
export function getYahooCandidateSymbols(listing) {
  if (!listing) return [];
  const candidates = [];
  const add = (sym) => {
    if (!sym) return;
    const clean = String(sym).trim().toUpperCase();
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };

  add(resolveYahooSymbol(listing));

  const rawTicker = String(listing.ticker || '').trim().toUpperCase();
  const currency = String(listing.currency || '').trim().toUpperCase();

  if (rawTicker && !rawTicker.includes('.') && isUcitsEuropeanEtf(listing)) {
    if (currency === 'EUR') {
      add(`${rawTicker}.DE`);
      add(`${rawTicker}.AS`);
      add(`${rawTicker}.MI`);
      add(`${rawTicker}.L`);
    } else if (currency === 'USD') {
      add(`${rawTicker}.L`);
      add(`${rawTicker}.SW`);
      add(`${rawTicker}.AS`);
      add(`${rawTicker}.DE`);
    } else if (currency === 'GBP') {
      add(`${rawTicker}.L`);
    } else if (currency === 'CHF') {
      add(`${rawTicker}.SW`);
      add(`${rawTicker}.L`);
    } else {
      add(`${rawTicker}.L`);
      add(`${rawTicker}.DE`);
      add(`${rawTicker}.AS`);
    }
  }

  return candidates;
}

/**
 * Searches Yahoo Finance by ISIN and selects the best matching ETF/equity symbol,
 * prioritizing quotes whose currency/exchange suffix matches preferredCurrency.
 */
export async function searchYahooSymbolByIsin(isin, preferredCurrency = null) {
  if (typeof isin !== 'string' || !isin.trim()) return null;
  const cleanIsin = isin.trim().toUpperCase();
  const prefCur = preferredCurrency ? String(preferredCurrency).trim().toUpperCase() : null;

  try {
    const res = await yahooFinance.search(cleanIsin, { quotesCount: 10, newsCount: 0 }, DEFAULT_FETCH_OPTIONS);
    const quotes = Array.isArray(res?.quotes) ? res.quotes.filter((q) => q && typeof q.symbol === 'string' && q.symbol.trim()) : [];
    if (quotes.length === 0) return null;

    const scoreQuote = (q) => {
      let score = 0;
      const sym = q.symbol.trim().toUpperCase();
      const rawCur = typeof q.currency === 'string' ? q.currency.trim() : '';
      const normCur = isLondonPenceCurrency(rawCur) ? 'GBP' : rawCur.toUpperCase();
      const qType = String(q.quoteType || '').toUpperCase();

      if (qType === 'ETF') score += 10;
      if (prefCur && normCur && normCur === prefCur) score += 20;
      if (prefCur === 'USD' && sym.endsWith('.L')) score += 8;
      if (prefCur === 'GBP' && sym.endsWith('.L')) score += 8;
      if (prefCur === 'EUR' && (sym.endsWith('.DE') || sym.endsWith('.AS') || sym.endsWith('.MI'))) score += 8;
      if (prefCur === 'CHF' && sym.endsWith('.SW')) score += 8;
      if (sym.includes('.')) score += 2;
      return score;
    };

    const ranked = [...quotes].sort((a, b) => scoreQuote(b) - scoreQuote(a));
    return ranked[0].symbol.trim().toUpperCase();
  } catch {
    return null;
  }
}

/**
 * Resolves and fetches a Yahoo Finance quote for a listing using ordered candidate symbols
 * and ISIN search fallback (prioritizing listing.currency, e.g. USD over GBP for UCITS ETFs).
 */
export async function resolveYahooQuoteForListing(listing, {
  quoteFn = getYahooQuote,
  searchByIsinFn = searchYahooSymbolByIsin
} = {}) {
  const candidates = getYahooCandidateSymbols(listing);
  const preferredCurrency = String(listing?.currency || '').trim().toUpperCase();
  const ucits = isUcitsEuropeanEtf(listing);
  const tried = new Set();
  let fallbackMatch = null;
  let lastError = null;

  for (const sym of candidates) {
    tried.add(sym);
    try {
      const quote = await quoteFn(sym);
      if (quote && quote.price !== undefined && quote.price !== null) {
        if (!ucits || !preferredCurrency || quote.currency === preferredCurrency) {
          return { symbol: sym, quote };
        }
        if (!fallbackMatch) {
          fallbackMatch = { symbol: sym, quote };
        }
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (isUcitsIsin(listing?.isin)) {
    const searchedSym = await searchByIsinFn(listing.isin, preferredCurrency || null);
    if (searchedSym && !tried.has(searchedSym)) {
      try {
        const quote = await quoteFn(searchedSym);
        if (quote && quote.price !== undefined && quote.price !== null) {
          if (!preferredCurrency || quote.currency === preferredCurrency || !fallbackMatch) {
            return { symbol: searchedSym, quote };
          }
        }
      } catch (err) {
        lastError = err;
      }
    }
  }

  if (fallbackMatch) return fallbackMatch;
  if (lastError) throw lastError;
  return null;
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

export const YAHOO_EXCHANGE_CODE_MAP = {
  NMS: 'NASDAQ', NGM: 'NASDAQ', NCM: 'NASDAQ', NAS: 'NASDAQ', NASDAQ: 'NASDAQ',
  NYQ: 'NYSE', NYSE: 'NYSE',
  PCX: 'NYSE ARCA', ARC: 'NYSE ARCA', ARCA: 'NYSE ARCA', 'NYSE ARCA': 'NYSE ARCA',
  ASE: 'AMEX', AMEX: 'AMEX',
  BTS: 'BATS', BATS: 'BATS', BZX: 'BATS',
  LSE: 'LSE', LON: 'LSE', IOB: 'LSE', LSEETF: 'LSE',
  GER: 'XETRA', ETR: 'XETRA', XETRA: 'XETRA', IBIS: 'XETRA', IBIS2: 'XETRA',
  FRA: 'FRA', FWB: 'FRA',
  EBS: 'SIX', SWX: 'SIX', SIX: 'SIX',
  AMS: 'AMS', AEB: 'AMS', ENXTAM: 'AMS',
  MIL: 'MIL', BVME: 'MIL', MTA: 'MIL',
  PAR: 'EPA', EPA: 'EPA', SBF: 'EPA',
  BRU: 'BRU',
  MCE: 'BME', BME: 'BME',
  TOR: 'TSX', TSX: 'TSX',
  VAN: 'TSXV', TSXV: 'TSXV',
  ASX: 'ASX',
  HKG: 'HKEX', HKEX: 'HKEX',
  BUE: 'BCBA', BCBA: 'BCBA', BYMA: 'BCBA',
  SAO: 'B3', B3: 'B3',
  CCC: 'CRYPTO', CRYPTO: 'CRYPTO'
};

export function mapYahooExchange(rawExchange, symbol = '') {
  const code = typeof rawExchange === 'string' ? rawExchange.trim().toUpperCase() : '';
  if (code && YAHOO_EXCHANGE_CODE_MAP[code]) {
    return YAHOO_EXCHANGE_CODE_MAP[code];
  }
  const parsed = parseSymbolMarket(symbol);
  if (parsed && parsed.exchange && parsed.exchange !== 'US') {
    return parsed.exchange;
  }
  if (code) return code;
  return 'US';
}

export function mapYahooQuoteType(quoteType, symbol = '', description = '', cedearTickers = null) {
  const qt = typeof quoteType === 'string' ? quoteType.trim().toUpperCase() : '';
  const cleanSym = typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
  const desc = typeof description === 'string' ? description : '';

  if (qt === 'ETF') return 'etf';
  if (qt === 'CRYPTOCURRENCY') return 'crypto';
  if (qt === 'MUTUALFUND') return 'fund';
  if (qt === 'EQUITY') {
    if (cleanSym.endsWith('.BA')) {
      const baseTicker = cleanSym.slice(0, -3);
      if (/\bCEDEAR\b/i.test(desc) || (cedearTickers instanceof Set && cedearTickers.has(baseTicker))) {
        return 'cedear';
      }
    }
    return 'stock';
  }
  return 'other';
}

const YAHOO_SECTOR_LABELS = {
  realestate: 'Real Estate',
  real_estate: 'Real Estate',
  consumer_cyclical: 'Consumer Cyclical',
  basic_materials: 'Basic Materials',
  consumer_defensive: 'Consumer Defensive',
  technology: 'Technology',
  communication_services: 'Communication Services',
  financial_services: 'Financial Services',
  utilities: 'Utilities',
  industrials: 'Industrials',
  energy: 'Energy',
  healthcare: 'Healthcare'
};

/**
 * Normalizes Yahoo Finance topHoldings.sectorWeightings array into a clean
 * { [SectorName]: percentage (0..100) } object, or null when empty.
 */
export function normalizeYahooSectorWeights(sectorWeightings) {
  if (!Array.isArray(sectorWeightings) || sectorWeightings.length === 0) return null;
  const rawEntries = [];
  for (const item of sectorWeightings) {
    if (!item || typeof item !== 'object') continue;
    for (const [k, v] of Object.entries(item)) {
      const val = Number(v);
      if (!Number.isFinite(val) || val <= 0) continue;
      const keyNorm = k.trim().toLowerCase();
      const label = YAHOO_SECTOR_LABELS[keyNorm] || k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      rawEntries.push([label, val]);
    }
  }
  if (rawEntries.length === 0) return null;

  const rawSum = rawEntries.reduce((acc, [, v]) => acc + v, 0);
  const scale = rawSum <= 1.5 ? 100 : 1;
  const scaled = rawEntries.map(([label, v]) => [label, v * scale]);
  const scaledSum = scaled.reduce((acc, [, v]) => acc + v, 0);
  const normFactor = scaledSum > 100 ? 100 / scaledSum : 1;

  const result = {};
  for (const [label, v] of scaled) {
    const pct = Math.round(v * normFactor * 100) / 100;
    if (pct > 0) {
      result[label] = (result[label] || 0) + pct;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

/**
 * Deterministic instrument search via Yahoo Finance (Speed 1).
 * Enriches the top candidates with real quote currency/price in parallel.
 */
export async function searchYahooInstruments(query, {
  enrichTop = 6,
  quoteFn = getYahooQuote,
  cedearTickers = null
} = {}) {
  if (typeof query !== 'string' || !query.trim()) return [];
  const cleanQuery = query.trim();
  const upperQuery = cleanQuery.toUpperCase();
  const queryIsIsin = isValidIsin(upperQuery);

  try {
    const res = await yahooFinance.search(cleanQuery, { quotesCount: 12, newsCount: 0 }, DEFAULT_FETCH_OPTIONS);
    const rawQuotes = Array.isArray(res?.quotes) ? res.quotes : [];

    const ALLOWED_TYPES = new Set(['EQUITY', 'ETF', 'CRYPTOCURRENCY', 'MUTUALFUND']);
    const filtered = rawQuotes.filter((q) => {
      if (!q || typeof q.symbol !== 'string' || !q.symbol.trim()) return false;
      const qt = String(q.quoteType || '').toUpperCase();
      return !qt || ALLOWED_TYPES.has(qt);
    });

    if (queryIsIsin) {
      filtered.sort((a, b) => {
        const aExact = String(a.isin || '').toUpperCase() === upperQuery ? 1 : 0;
        const bExact = String(b.isin || '').toUpperCase() === upperQuery ? 1 : 0;
        return bExact - aExact;
      });
    }

    const toEnrich = filtered.slice(0, Math.max(0, enrichTop));
    const quoteResults = await Promise.allSettled(
      toEnrich.map((q) => quoteFn(q.symbol.trim().toUpperCase()))
    );

    const items = filtered.map((q, idx) => {
      const cleanSym = q.symbol.trim().toUpperCase();
      const settled = idx < quoteResults.length ? quoteResults[idx] : null;
      const quote = settled && settled.status === 'fulfilled' ? settled.value : null;

      const rawName = quote?.long_name || quote?.short_name || q.longname || q.shortname || cleanSym;
      const rawExchange = quote?.exchange || q.exchange || '';
      const exchange = mapYahooExchange(rawExchange, cleanSym);
      const assetClass = mapYahooQuoteType(q.quoteType, cleanSym, rawName, cedearTickers);

      let ticker;
      if (assetClass === 'crypto' && cleanSym.includes('-')) {
        ticker = cleanSym.split('-')[0];
      } else {
        const parsed = parseSymbolMarket(cleanSym);
        ticker = parsed ? parsed.ticker : cleanSym;
      }

      const rawCur = quote?.currency || q.currency || (exchange === 'BCBA' ? 'ARS' : 'USD');
      const currency = isLondonPenceCurrency(rawCur) ? 'GBP' : String(rawCur).trim().toUpperCase();

      return {
        symbol: cleanSym,
        provider_symbol: cleanSym,
        ticker,
        name: rawName,
        exchange,
        currency,
        price: quote?.price ?? null,
        asset_class: assetClass,
        quote_type: q.quoteType || null,
        isin: q.isin ? String(q.isin).trim().toUpperCase() : (queryIsIsin ? upperQuery : null),
        is_tradeable_currency: isTradeableCurrency(currency),
        source: 'yahoo'
      };
    });

    return items;
  } catch (err) {
    throw mapYahooError(err);
  }
}

/**
 * Fetches an FX conversion rate (fromCurrency -> toCurrency) via Yahoo Finance
 * with a 12-hour SQLite cache in market_fundamentals.db.
 */
export async function getYahooFxRate(fromCurrency, toCurrency, { quoteFn = getYahooQuote } = {}) {
  if (!fromCurrency || !toCurrency) return null;
  const rawFrom = String(fromCurrency).trim();
  const rawTo = String(toCurrency).trim();
  const fromIsPence = isLondonPenceCurrency(rawFrom);
  const toIsPence = isLondonPenceCurrency(rawTo);
  const from = fromIsPence ? 'GBP' : rawFrom.toUpperCase();
  const to = toIsPence ? 'GBP' : rawTo.toUpperCase();

  let penceFactor = 1;
  if (fromIsPence && !toIsPence) penceFactor = 0.01;
  else if (!fromIsPence && toIsPence) penceFactor = 100;

  if (from === to) return 1 * penceFactor;

  const pairKey = `${from}_${to}`;
  const cached = getCachedRawApiResponse('yahoo_fx', 'fx_rate', pairKey, 12);
  if (cached && Number.isFinite(Number(cached.rate)) && Number(cached.rate) > 0) {
    return Number(cached.rate) * penceFactor;
  }

  let baseRate = null;
  try {
    const direct = await quoteFn(`${from}${to}=X`);
    if (direct && Number.isFinite(Number(direct.price)) && Number(direct.price) > 0) {
      baseRate = Number(direct.price);
    }
  } catch {
    // Fallback to inverse pair below
  }

  if (baseRate == null) {
    try {
      const inverse = await quoteFn(`${to}${from}=X`);
      if (inverse && Number.isFinite(Number(inverse.price)) && Number(inverse.price) > 0) {
        baseRate = 1 / Number(inverse.price);
      }
    } catch {
      return null;
    }
  }

  if (baseRate != null && Number.isFinite(baseRate) && baseRate > 0) {
    try {
      saveRawApiResponse('yahoo_fx', 'fx_rate', pairKey, { from, to, rate: baseRate });
    } catch {
      // Ignore cache write errors
    }
    return baseRate * penceFactor;
  }

  return null;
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

    const rawCurrency = String(rawQuote.currency || 'USD').trim();
    const isPence = isLondonPenceCurrency(rawCurrency);
    const divisor = isPence ? 100 : 1;
    const currency = isPence ? 'GBP' : rawCurrency.toUpperCase();

    const price = Number(rawQuote.regularMarketPrice) / divisor;
    const rawPrevClose = rawQuote.regularMarketPreviousClose != null ? Number(rawQuote.regularMarketPreviousClose) : NaN;
    const prev_close = Number.isFinite(rawPrevClose) && rawPrevClose > 0 ? rawPrevClose / divisor : null;
    const rawChangePct = rawQuote.regularMarketChangePercent != null ? Number(rawQuote.regularMarketChangePercent) : NaN;
    const change_pct = Number.isFinite(rawChangePct)
      ? rawChangePct
      : (prev_close ? ((price - prev_close) / prev_close) * 100 : null);

    return {
      price,
      currency,
      prev_close,
      change: rawQuote.regularMarketChange != null ? Number(rawQuote.regularMarketChange) / divisor : null,
      change_pct,
      change_percent: change_pct,
      high: rawQuote.regularMarketDayHigh != null ? Number(rawQuote.regularMarketDayHigh) / divisor : null,
      low: rawQuote.regularMarketDayLow != null ? Number(rawQuote.regularMarketDayLow) / divisor : null,
      volume: rawQuote.regularMarketVolume ?? null,
      short_name: rawQuote.shortName ?? null,
      long_name: rawQuote.longName ?? null,
      exchange: rawQuote.exchange ?? null,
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
      modules: ['assetProfile', 'topHoldings']
    }, DEFAULT_FETCH_OPTIONS);
    saveRawApiResponse('yahoo', 'quoteSummary.assetProfile', cleanSymbol, rawProfile);

    const assetProfile = rawProfile?.assetProfile;
    const sectorWeights = normalizeYahooSectorWeights(rawProfile?.topHoldings?.sectorWeightings);

    return {
      description: assetProfile?.longBusinessSummary ?? null,
      sector: assetProfile?.sector ?? null,
      industry: assetProfile?.industry ?? null,
      country: assetProfile?.country ?? null,
      website: assetProfile?.website ?? null,
      sector_weights: sectorWeights
    };
  } catch (err) {
    throw mapYahooError(err);
  }
}

/**
 * Fetches ETF sector breakdown and top holdings from Yahoo Finance topHoldings module.
 */
export async function getYahooEtfBreakdown(symbol) {
  const cleanSymbol = normalizeSymbol(symbol);
  try {
    const rawSummary = await yahooFinance.quoteSummary(cleanSymbol, {
      modules: ['topHoldings', 'fundProfile']
    }, DEFAULT_FETCH_OPTIONS);
    saveRawApiResponse('yahoo', 'quoteSummary.etfBreakdown', cleanSymbol, rawSummary);

    return {
      sector_weights: normalizeYahooSectorWeights(rawSummary?.topHoldings?.sectorWeightings),
      category: rawSummary?.fundProfile?.categoryName ?? null,
      family: rawSummary?.fundProfile?.family ?? null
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

    const financialCurrency = typeof fin.financialCurrency === 'string' && fin.financialCurrency.trim()
      ? fin.financialCurrency.trim().toUpperCase()
      : null;
    const quoteCurrency = typeof sum.currency === 'string' && sum.currency.trim()
      ? sum.currency.trim().toUpperCase()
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
      target_currency: quoteCurrency ?? financialCurrency ?? 'USD',
      financial_currency: financialCurrency,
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
        shares_outstanding: stats.sharesOutstanding ?? null,
        financial_currency: financialCurrency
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
        shares_outstanding: stats.sharesOutstanding ?? null,
        financial_currency: financialCurrency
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
    const rawCurrency = String(rawChart?.meta?.currency || 'USD').trim();
    const isPence = isLondonPenceCurrency(rawCurrency);
    const divisor = isPence ? 100 : 1;
    const currency = isPence ? 'GBP' : rawCurrency.toUpperCase();

    saveRawApiResponse('yahoo', 'chart.1d', cleanSymbol, {
      meta: rawChart?.meta ? { symbol: rawChart.meta.symbol, currency } : null,
      count: rawQuotes.length,
      period1: String(period1),
      period2: String(period2)
    });

    const byDate = new Map();
    for (const q of rawQuotes) {
      if (!q || q.date == null || q.close == null) continue;
      const closeVal = Number(q.close) / divisor;
      if (!Number.isFinite(closeVal) || closeVal < 0) continue;
      const rawAdj = q.adjclose != null ? Number(q.adjclose) / divisor : NaN;
      const adjCloseVal = Number.isFinite(rawAdj) && rawAdj >= 0 ? rawAdj : closeVal;
      let isoDate;
      try {
        isoDate = new Date(q.date).toISOString().slice(0, 10);
      } catch {
        continue;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) continue;
      byDate.set(isoDate, { date: isoDate, close: closeVal, adj_close: adjCloseVal, currency });
    }

    const points = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    return { symbol: cleanSymbol, currency, points };
  } catch (err) {
    throw mapYahooError(err);
  }
}

export default yahooFinance;

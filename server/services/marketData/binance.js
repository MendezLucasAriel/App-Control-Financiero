import { saveRawApiResponse } from '../../marketDb.js';
import { ProviderError } from './providerError.js';

const BINANCE_BASE_URL = 'https://api.binance.com';
const TIMEOUT_MS = 5000;

/**
 * Maps an asset or crypto symbol to a canonical Binance trading pair.
 * If symbol ends with USDT, BUSD, or USDC, it is returned as-is (uppercased).
 * Otherwise, 'USDT' is appended (e.g. 'BTC' -> 'BTCUSDT').
 *
 * @param {string} symbol
 * @returns {string}
 */
export function toBinancePair(symbol) {
  if (!symbol || typeof symbol !== 'string') return '';
  const clean = symbol.trim().toUpperCase();
  if (!clean) return '';
  if (clean.endsWith('USDT') || clean.endsWith('BUSD') || clean.endsWith('USDC')) {
    return clean;
  }
  return `${clean}USDT`;
}

/**
 * Normalizes raw Binance ticker price and 24hr statistics responses into a standard quote object.
 *
 * @param {object|null} priceData - Payload from /api/v3/ticker/price
 * @param {object|null} [statsData=null] - Payload from /api/v3/ticker/24hr
 * @returns {object|null}
 */
export function normalizeBinanceQuote(priceData, statsData = null) {
  if (!priceData || priceData.price == null) return null;
  const price = Number(priceData.price);
  if (!Number.isFinite(price)) return null;

  const rawPrevClose = statsData && statsData.prevClosePrice != null ? Number(statsData.prevClosePrice) : NaN;
  const prev_close = Number.isFinite(rawPrevClose) && rawPrevClose > 0 ? rawPrevClose : null;
  const rawChangePct = statsData && statsData.priceChangePercent != null ? Number(statsData.priceChangePercent) : NaN;
  const change_pct = Number.isFinite(rawChangePct)
    ? rawChangePct
    : (prev_close ? ((price - prev_close) / prev_close) * 100 : null);

  return {
    price,
    prev_close,
    change: statsData && statsData.priceChange != null ? Number(statsData.priceChange) : null,
    change_pct,
    change_percent: change_pct,
    high: statsData && statsData.highPrice != null ? Number(statsData.highPrice) : null,
    low: statsData && statsData.lowPrice != null ? Number(statsData.lowPrice) : null,
    volume: statsData && statsData.volume != null ? Number(statsData.volume) : null,
    as_of: new Date().toISOString()
  };
}

/**
 * Fetches a market quote from Binance for the specified crypto symbol or pair.
 * Stores raw responses in the Data Lake.
 *
 * @param {string} symbol - Crypto symbol (e.g. 'BTC', 'ETH', 'BTCUSDT')
 * @param {object} [options]
 * @param {boolean} [options.fetchStats=true] - Whether to fetch 24h stats alongside the price
 * @returns {Promise<object>} Normalized quote object
 */
export async function getBinanceQuote(symbol, { fetchStats = true } = {}) {
  const cleanSymbol = typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
  const pair = toBinancePair(cleanSymbol);
  if (!pair) {
    const err = new ProviderError('Símbolo inválido para Binance.', 400);
    err.provider = 'binance';
    throw err;
  }

  const priceEndpoint = 'ticker/price';
  const priceUrl = `${BINANCE_BASE_URL}/api/v3/${priceEndpoint}?symbol=${encodeURIComponent(pair)}`;

  let priceRes;
  try {
    priceRes = await fetch(priceUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    const providerErr = new ProviderError(`Binance no respondió (${err.name}).`);
    providerErr.provider = 'binance';
    throw providerErr;
  }

  let priceJson;
  try {
    priceJson = await priceRes.json();
  } catch {
    priceJson = null;
  }

  saveRawApiResponse('binance', priceEndpoint, cleanSymbol, priceJson, priceRes.status);

  if (!priceRes.ok || (priceJson && typeof priceJson.code === 'number' && priceJson.code !== 0)) {
    const msg = priceJson?.msg || `Binance respondió con error ${priceRes.status}.`;
    const err = new ProviderError(`Binance: ${msg}`, priceRes.status);
    err.provider = 'binance';
    err.code = priceJson?.code;
    throw err;
  }

  let statsJson = null;
  if (fetchStats) {
    const statsEndpoint = 'ticker/24hr';
    const statsUrl = `${BINANCE_BASE_URL}/api/v3/${statsEndpoint}?symbol=${encodeURIComponent(pair)}`;

    let statsRes;
    try {
      statsRes = await fetch(statsUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      const providerErr = new ProviderError(`Binance no respondió (${err.name}).`);
      providerErr.provider = 'binance';
      throw providerErr;
    }

    try {
      statsJson = await statsRes.json();
    } catch {
      statsJson = null;
    }

    saveRawApiResponse('binance', statsEndpoint, cleanSymbol, statsJson, statsRes.status);

    if (!statsRes.ok || (statsJson && typeof statsJson.code === 'number' && statsJson.code !== 0)) {
      const msg = statsJson?.msg || `Binance respondió con error ${statsRes.status}.`;
      const err = new ProviderError(`Binance: ${msg}`, statsRes.status);
      err.provider = 'binance';
      err.code = statsJson?.code;
      throw err;
    }
  }

  return normalizeBinanceQuote(priceJson, statsJson);
}

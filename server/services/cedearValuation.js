import { db } from '../db.js';
import { roundMoney } from '../utils/decimal.js';

/**
 * Normalizes a CEDEAR ticker symbol (e.g., 'AAPL.BA' -> 'AAPL').
 *
 * @param {string} ticker
 * @returns {string} Normalized uppercase ticker without '.BA' suffix
 */
export function normalizeCedearTicker(ticker) {
  if (!ticker || typeof ticker !== 'string') return '';
  return ticker.trim().toUpperCase().replace(/\.BA$/i, '');
}

/**
 * Calculates CEDEAR parity, theoretical price in ARS, implicit USD, and spread vs CCL rate.
 *
 * Formulas:
 *   theoreticalPriceArs = (underlyingPriceUsd * cclRate * ratioUnderlying) / ratioCedear
 *   implicitUsd = (cedearPriceArs * ratioCedear) / (underlyingPriceUsd * ratioUnderlying)
 *   parityPct = (cedearPriceArs / theoreticalPriceArs) * 100
 *   spreadPct = ((implicitUsd - cclRate) / cclRate) * 100
 *
 * @param {Object} params
 * @param {number|string} params.cedearPriceArs - Current CEDEAR price in ARS on BYMA
 * @param {number|string} params.underlyingPriceUsd - Current underlying asset price in USD
 * @param {number|string} params.cclRate - Current Contado con Liquidación (CCL) FX rate in ARS/USD
 * @param {number|string} params.ratioCedear - Number of CEDEARs equivalent to underlying
 * @param {number|string} [params.ratioUnderlying=1] - Number of underlying shares (defaults to 1)
 * @returns {{ theoreticalPriceArs: number, implicitUsd: number, parityPct: number, spreadPct: number }}
 */
export function calculateCedearParity({
  cedearPriceArs,
  underlyingPriceUsd,
  cclRate,
  ratioCedear,
  ratioUnderlying = 1
} = {}) {
  const cPrice = Number(cedearPriceArs);
  const uPrice = Number(underlyingPriceUsd);
  const ccl = Number(cclRate);
  const rCedear = Number(ratioCedear);
  const rUnder = Number(ratioUnderlying);

  if (
    !Number.isFinite(cPrice) || cPrice <= 0 ||
    !Number.isFinite(uPrice) || uPrice <= 0 ||
    !Number.isFinite(ccl) || ccl <= 0 ||
    !Number.isFinite(rCedear) || rCedear <= 0 ||
    !Number.isFinite(rUnder) || rUnder <= 0
  ) {
    throw new Error('Parámetros de paridad de CEDEAR inválidos: deben ser números finitos positivos.');
  }

  const theoreticalPriceArs = (uPrice * ccl * rUnder) / rCedear;
  const implicitUsd = (cPrice * rCedear) / (uPrice * rUnder);
  const parityPct = (cPrice / theoreticalPriceArs) * 100;
  const spreadPct = ((implicitUsd - ccl) / ccl) * 100;

  return {
    theoreticalPriceArs: roundMoney(theoreticalPriceArs, 'ARS'),
    implicitUsd: roundMoney(implicitUsd, 'USD'),
    parityPct: Number(parityPct.toFixed(2)),
    spreadPct: Number(spreadPct.toFixed(2))
  };
}

/**
 * Retrieves the conversion ratio for a given CEDEAR or underlying ticker from the database.
 * Matches exact CEDEAR ticker first, then underlying ticker.
 *
 * @param {string} ticker - CEDEAR ticker (e.g. 'AAPL', 'AAPL.BA') or underlying ticker ('AAPL')
 * @returns {Object|null} Ratio record or null if not found
 */
export function getCedearRatio(ticker) {
  const cleanTicker = normalizeCedearTicker(ticker);
  if (!cleanTicker) return null;

  const row = db.prepare(`
    SELECT ticker, underlying_ticker, ratio_cedear, ratio_underlying, updated_at
    FROM cartera_cedear_ratios
    WHERE ticker = ? COLLATE NOCASE OR underlying_ticker = ? COLLATE NOCASE
    ORDER BY (CASE WHEN ticker = ? COLLATE NOCASE THEN 0 ELSE 1 END) ASC
    LIMIT 1
  `).get(cleanTicker, cleanTicker, cleanTicker);

  if (!row) return null;

  return {
    ticker: row.ticker,
    underlyingTicker: row.underlying_ticker,
    underlying_ticker: row.underlying_ticker,
    ratioCedear: Number(row.ratio_cedear),
    ratio_cedear: Number(row.ratio_cedear),
    ratioUnderlying: Number(row.ratio_underlying),
    ratio_underlying: Number(row.ratio_underlying),
    updatedAt: row.updated_at,
    updated_at: row.updated_at
  };
}

/**
 * Retrieves all stored CEDEAR ratios ordered by ticker symbol.
 *
 * @returns {Array<Object>} List of all CEDEAR conversion ratios
 */
export function getAllCedearRatios() {
  const rows = db.prepare(`
    SELECT ticker, underlying_ticker, ratio_cedear, ratio_underlying, updated_at
    FROM cartera_cedear_ratios
    ORDER BY ticker ASC
  `).all();

  return rows.map((row) => ({
    ticker: row.ticker,
    underlyingTicker: row.underlying_ticker,
    underlying_ticker: row.underlying_ticker,
    ratioCedear: Number(row.ratio_cedear),
    ratio_cedear: Number(row.ratio_cedear),
    ratioUnderlying: Number(row.ratio_underlying),
    ratio_underlying: Number(row.ratio_underlying),
    updatedAt: row.updated_at,
    updated_at: row.updated_at
  }));
}

/**
 * Inserts or updates a CEDEAR conversion ratio.
 *
 * @param {Object} params
 * @param {string} params.ticker - CEDEAR ticker (e.g. 'AAPL')
 * @param {string} [params.underlyingTicker] - Underlying ticker (defaults to ticker)
 * @param {number} params.ratioCedear - Number of CEDEARs per underlying unit
 * @param {number} [params.ratioUnderlying=1] - Number of underlying units
 * @returns {Object} Updated ratio record
 */
export function upsertCedearRatio({
  ticker,
  underlyingTicker,
  ratioCedear,
  ratioUnderlying = 1
} = {}) {
  const cleanTicker = normalizeCedearTicker(ticker);
  const cleanUnderlying = typeof underlyingTicker === 'string' && underlyingTicker.trim()
    ? underlyingTicker.trim().toUpperCase()
    : cleanTicker;
  const rCedear = Number(ratioCedear);
  const rUnder = Number(ratioUnderlying);

  if (!cleanTicker || !cleanUnderlying || !Number.isFinite(rCedear) || rCedear <= 0 || !Number.isFinite(rUnder) || rUnder <= 0) {
    throw new Error('Parámetros de ratio de CEDEAR inválidos: ticker y ratios positivos son requeridos.');
  }

  db.prepare(`
    INSERT INTO cartera_cedear_ratios (ticker, underlying_ticker, ratio_cedear, ratio_underlying, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(ticker) DO UPDATE SET
      underlying_ticker = excluded.underlying_ticker,
      ratio_cedear = excluded.ratio_cedear,
      ratio_underlying = excluded.ratio_underlying,
      updated_at = datetime('now')
  `).run(cleanTicker, cleanUnderlying, rCedear, rUnder);

  return getCedearRatio(cleanTicker);
}

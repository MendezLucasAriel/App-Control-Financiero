import { db } from '../db.js';

// Accounts, settings and FX rate queries. Moved from portfolioQueries.js in C0;
// portfolioQueries.js re-exports them for the legacy module.

export const RATE_TYPES = ['ccl', 'cripto', 'mep', 'oficial', 'custom'];
export const CONSOLIDATION_RATE_TYPES = ['ccl', 'cripto'];

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function getUsdtUsdRate() {
  const n = parseFloat(getSetting('usdt_usd_rate', '1'));
  return Number.isFinite(n) && n > 0 ? n : 1;
}

// Returns the requested type if valid, otherwise the saved setting, otherwise 'ccl'.
export function resolveRateType(requested) {
  if (CONSOLIDATION_RATE_TYPES.includes(requested)) return requested;
  const saved = getSetting('consolidation_rate_type', 'ccl');
  return CONSOLIDATION_RATE_TYPES.includes(saved) ? saved : 'ccl';
}

// Latest rate row of a type, or null.
export function getLatestRate(rateType) {
  return db.prepare(`
    SELECT id, date, rate_type, ars_per_usd, source
    FROM fx_rates
    WHERE rate_type = ?
    ORDER BY date DESC, id DESC
    LIMIT 1
  `).get(rateType) || null;
}

export function getLatestRates() {
  const result = {};
  for (const t of RATE_TYPES) result[t] = getLatestRate(t);
  return result;
}

// Account row or null.
export function getAccount(id) {
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(id)) || null;
}

// Active account row or null.
export function getActiveAccount(id) {
  return db.prepare('SELECT * FROM accounts WHERE id = ? AND is_active = 1').get(Number(id)) || null;
}

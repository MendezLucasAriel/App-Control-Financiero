import { db } from '../db.js';
import { todayISO } from '../utils/validation.js';
import { replayPositions, valuate, daysBetween } from './portfolio.js';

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

export function getAsset(id) {
  return db.prepare('SELECT * FROM investment_assets WHERE id = ?').get(Number(id)) || null;
}

// All trades of one (asset, account) pair, ready for replayPositions.
export function getPositionTrades(assetId, accountId) {
  return db.prepare(`
    SELECT id, trade_type, quantity, price, fee, date
    FROM asset_trades
    WHERE asset_id = ? AND account_id = ?
  `).all(assetId, accountId);
}

// Positions grouped by (asset, account), replayed and valued in the asset currency.
// filters: { accountId, assetType, assetId, includeClosed }
export function loadPositions({ accountId = null, assetType = null, assetId = null, includeClosed = false } = {}) {
  const today = todayISO();
  let sql = `
    SELECT t.id, t.asset_id, t.account_id, t.trade_type, t.quantity, t.price, t.fee, t.date,
           a.ticker, a.name AS asset_name, a.asset_type, a.currency, a.exchange, a.isin,
           a.price_divisor, a.current_price, a.last_price_date, a.rate_tna, a.maturity_date,
           ac.name AS account_name, ac.include_in_portfolio
    FROM asset_trades t
    JOIN investment_assets a ON a.id = t.asset_id
    JOIN accounts ac ON ac.id = t.account_id
    WHERE 1=1
  `;
  const params = [];
  if (accountId) { sql += ' AND t.account_id = ?'; params.push(Number(accountId)); }
  if (assetType) { sql += ' AND a.asset_type = ?'; params.push(assetType); }
  if (assetId) { sql += ' AND t.asset_id = ?'; params.push(Number(assetId)); }

  const rows = db.prepare(sql).all(...params);
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.asset_id}:${r.account_id}`;
    if (!groups.has(key)) groups.set(key, { info: r, trades: [] });
    groups.get(key).trades.push(r);
  }

  const positions = [];
  for (const { info, trades } of groups.values()) {
    const replay = replayPositions(trades, info.price_divisor);
    if (replay.is_closed && !includeClosed) continue;
    const valuation = valuate(replay, info, today);
    positions.push({
      asset_id: info.asset_id,
      ticker: info.ticker,
      asset_name: info.asset_name,
      asset_type: info.asset_type,
      currency: info.currency,
      exchange: info.exchange,
      isin: info.isin,
      price_divisor: info.price_divisor,
      account_id: info.account_id,
      account_name: info.account_name,
      include_in_portfolio: info.include_in_portfolio,
      quantity: replay.quantity,
      avg_price: replay.avg_price,
      cost_basis: replay.cost_basis,
      realized_pnl: replay.realized_pnl,
      is_closed: replay.is_closed,
      opened_at: replay.opened_at,
      current_price: info.current_price,
      last_price_date: info.last_price_date,
      price_is_stale: info.asset_type !== 'plazo_fijo'
        && (!info.last_price_date || daysBetween(info.last_price_date, today) > 7),
      ...valuation,
      trade_results: replay.trade_results
    });
  }

  const typeOrder = ['stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other'];
  positions.sort((a, b) =>
    typeOrder.indexOf(a.asset_type) - typeOrder.indexOf(b.asset_type)
    || a.ticker.localeCompare(b.ticker)
    || a.account_name.localeCompare(b.account_name));
  return positions;
}

// Net contributions per currency into portfolio accounts (include_in_portfolio = 1):
// + opening/adjustment movements of portfolio accounts
// + transfers from non-portfolio accounts into portfolio accounts
// - transfers from portfolio accounts to non-portfolio accounts
export function getNetContributions(until = todayISO()) {
  const result = { ARS: 0, USD: 0, USDT: 0 };
  const own = db.prepare(`
    SELECT m.currency, COALESCE(SUM(m.amount), 0) AS total
    FROM account_movements m JOIN accounts a ON a.id = m.account_id
    WHERE a.include_in_portfolio = 1 AND m.kind IN ('opening', 'adjustment') AND m.date <= ?
    GROUP BY m.currency
  `).all(until);
  const transfers = (fromPortfolio, toPortfolio) => db.prepare(`
    SELECT t.currency, COALESCE(SUM(t.amount_credited), 0) AS total
    FROM account_transfers t
    JOIN accounts s ON s.id = t.source_account_id
    JOIN accounts d ON d.id = t.target_account_id
    WHERE s.include_in_portfolio = ? AND d.include_in_portfolio = ? AND t.date <= ?
    GROUP BY t.currency
  `).all(fromPortfolio, toPortfolio, until);

  for (const r of own) result[r.currency] += r.total;
  for (const r of transfers(0, 1)) result[r.currency] += r.total;
  for (const r of transfers(1, 0)) result[r.currency] -= r.total;

  // Incomes/expenses registered directly on portfolio accounts are contributions/withdrawals (ARS, USD).
  const txRows = db.prepare(`
    SELECT COALESCE(t.currency, 'ARS') AS currency,
           COALESCE(SUM(CASE WHEN t.type = 'ingreso' THEN t.amount ELSE -t.amount END), 0) AS total
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE a.include_in_portfolio = 1 AND t.date <= ?
      AND t.id NOT IN (SELECT transaction_id FROM asset_yields WHERE transaction_id IS NOT NULL)
    GROUP BY COALESCE(t.currency, 'ARS')
  `).all(until);
  for (const tx of txRows) {
    if (result[tx.currency] !== undefined) result[tx.currency] += tx.total;
  }

  return result;
}

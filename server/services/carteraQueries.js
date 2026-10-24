import { db } from '../db.js';
import { pickBestPrice, buildFundamentals } from './carteraFundamentals.js';
import { replayPositions, valuatePosition } from './positions.js';

// Listings of several assets, grouped by asset id.
function listingsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT id, asset_id, ticker, exchange, currency, figi, provider_symbol, is_primary, default_account_id
    FROM cartera_listings
    WHERE asset_id IN (${assetIds.map(() => '?').join(', ')})
    ORDER BY is_primary DESC, id ASC
  `).all(...assetIds);
  for (const r of rows) (result[r.asset_id] ||= []).push(r);
  return result;
}

// Watchlists of several assets, grouped by asset id: [{ id, name, note }].
function watchlistsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT i.asset_id, w.id, w.name, i.note
    FROM cartera_watchlist_items i JOIN cartera_watchlists w ON w.id = i.watchlist_id
    WHERE i.asset_id IN (${assetIds.map(() => '?').join(', ')})
    ORDER BY w.name COLLATE NOCASE ASC
  `).all(...assetIds);
  for (const r of rows) (result[r.asset_id] ||= []).push({ id: r.id, name: r.name, note: r.note });
  return result;
}

// Price rows of several listings, grouped by listing id.
function pricesByListing(listingIds) {
  const result = {};
  if (listingIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT listing_id, source, price, currency, as_of, fetched_at
    FROM cartera_prices WHERE listing_id IN (${listingIds.map(() => '?').join(', ')})
  `).all(...listingIds);
  for (const r of rows) (result[r.listing_id] ||= []).push(r);
  return result;
}

// Latest snapshot per kind ('overview' | 'statements') of several assets: { [assetId]: { overview, statements } }.
function latestFundamentalsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT f.* FROM cartera_fundamentals f
    WHERE f.asset_id IN (${assetIds.map(() => '?').join(', ')})
      AND f.id = (
        SELECT f2.id FROM cartera_fundamentals f2
        WHERE f2.asset_id = f.asset_id AND f2.kind = f.kind
        ORDER BY f2.fetched_at DESC, f2.id DESC LIMIT 1
      )
  `).all(...assetIds);
  for (const r of rows) (result[r.asset_id] ||= {})[r.kind] = r;
  return result;
}

// Latest LLM suggestion of several assets: { [assetId]: suggestionRow }.
function latestLlmSuggestionsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT s.* FROM cartera_llm_suggestions s
    WHERE s.asset_id IN (${assetIds.map(() => '?').join(', ')})
      AND s.id = (
        SELECT s2.id FROM cartera_llm_suggestions s2
        WHERE s2.asset_id = s.asset_id
        ORDER BY s2.created_at DESC, s2.id DESC LIMIT 1
      )
  `).all(...assetIds);
  for (const r of rows) {
    result[r.asset_id] = {
      ...r,
      bull_points: r.bull_points_json ? JSON.parse(r.bull_points_json) : [],
      bear_points: r.bear_points_json ? JSON.parse(r.bear_points_json) : []
    };
  }
  return result;
}

function withRelations(rows) {
  const ids = rows.map((r) => r.id);
  const listings = listingsByAsset(ids);
  const watchlists = watchlistsByAsset(ids);
  const listingIds = Object.values(listings).flat().map((l) => l.id);
  const prices = pricesByListing(listingIds);
  const fundamentals = latestFundamentalsByAsset(ids);
  const llmSuggestions = latestLlmSuggestionsByAsset(ids);
  return rows.map(({ category_name, category_color, ...a }) => {
    const assetListings = (listings[a.id] || []).map((l) => ({ ...l, price: pickBestPrice(prices[l.id]) }));
    const primary = assetListings.find((l) => l.is_primary === 1) || assetListings[0] || null;
    const price = primary?.price || null;
    const f = fundamentals[a.id] || {};
    const assetMetadata = {
      ticker: primary?.ticker || a.name,
      asset_class: a.asset_class,
      sector: a.sector,
      industry: a.industry,
      country: a.country,
      description: a.description
    };
    return {
      ...a,
      category: a.category_id ? { id: a.category_id, name: category_name, color: category_color } : null,
      listings: assetListings,
      watchlists: watchlists[a.id] || [],
      price,
      manual_price: (prices[primary?.id] || []).find((p) => p.source === 'manual') || null,
      fundamentals: buildFundamentals(f.overview || null, f.statements || null, price, assetMetadata),
      llm_suggestion: llmSuggestions[a.id] || null
    };
  });
}

const ASSET_SELECT = `
  SELECT a.*, c.name AS category_name, c.color AS category_color
  FROM cartera_assets a LEFT JOIN cartera_categories c ON c.id = a.category_id
`;

// filters: { q, categoryId (number | 'none'), assetClass, includeInactive, watchlistId }
export function listCarteraAssets({ q = null, categoryId = null, assetClass = null, includeInactive = false, watchlistId = null } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('a.is_active = 1');
  if (q) {
    where.push(`(a.name LIKE ? OR a.isin LIKE ? OR EXISTS (
      SELECT 1 FROM cartera_listings l WHERE l.asset_id = a.id AND l.ticker LIKE ?))`);
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  if (categoryId === 'none') where.push('a.category_id IS NULL');
  else if (categoryId) { where.push('a.category_id = ?'); params.push(categoryId); }
  if (assetClass) { where.push('a.asset_class = ?'); params.push(assetClass); }
  if (watchlistId === 'any') {
    where.push('EXISTS (SELECT 1 FROM cartera_watchlist_items i WHERE i.asset_id = a.id)');
  } else if (watchlistId) {
    where.push('EXISTS (SELECT 1 FROM cartera_watchlist_items i WHERE i.asset_id = a.id AND i.watchlist_id = ?)');
    params.push(watchlistId);
  }
  const sql = `${ASSET_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.name COLLATE NOCASE ASC`;
  return withRelations(db.prepare(sql).all(...params));
}

export function getCarteraAsset(id) {
  const row = db.prepare(`${ASSET_SELECT} WHERE a.id = ?`).get(Number(id));
  return row ? withRelations([row])[0] : null;
}

export function getListingByTicker(ticker, exchange) {
  return db.prepare('SELECT * FROM cartera_listings WHERE ticker = ? AND exchange = ?').get(ticker, exchange) || null;
}

export function getCarteraCategory(id) {
  return db.prepare('SELECT * FROM cartera_categories WHERE id = ?').get(Number(id)) || null;
}

export function getWatchlist(id) {
  return db.prepare('SELECT * FROM cartera_watchlists WHERE id = ?').get(Number(id)) || null;
}

// True if the legacy asset_trades table exists and has rows (their ref_ids would clash with Cartera, see D18).
export function legacyTradesExist() {
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'asset_trades'").get();
  return Boolean(table) && Boolean(db.prepare('SELECT 1 FROM asset_trades LIMIT 1').get());
}

const TRADE_SELECT = `
  SELECT t.*, l.ticker, l.exchange, l.currency, l.asset_id, a.name AS asset_name, a.asset_class, ac.name AS account_name
  FROM cartera_trades t
  JOIN cartera_listings l ON l.id = t.listing_id
  JOIN cartera_assets a ON a.id = l.asset_id
  JOIN accounts ac ON ac.id = t.account_id
`;

export function getCarteraTrade(id) {
  return db.prepare(`${TRADE_SELECT} WHERE t.id = ?`).get(Number(id)) || null;
}

// All trades of one (listing, account) pair, ready for replayPositions.
export function getCarteraPositionTrades(listingId, accountId) {
  return db.prepare(`
    SELECT id, trade_type, quantity, price, fee, date, time
    FROM cartera_trades WHERE listing_id = ? AND account_id = ?
  `).all(listingId, accountId);
}

function groupByPosition(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.listing_id}:${row.account_id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

// Trades with cash_amount and realized_pnl (from the replay of their whole position), newest first.
// filters: { listingId, accountId, assetId }
export function listCarteraTrades({ listingId = null, accountId = null, assetId = null } = {}) {
  const rows = db.prepare(TRADE_SELECT).all();
  const results = {};
  for (const trades of groupByPosition(rows).values()) {
    Object.assign(results, replayPositions(trades).trade_results);
  }
  return rows
    .filter((t) => (!listingId || t.listing_id === Number(listingId))
      && (!accountId || t.account_id === Number(accountId))
      && (!assetId || t.asset_id === Number(assetId)))
    .map((t) => ({ ...t, cash_amount: results[t.id]?.cash_amount ?? null, realized_pnl: results[t.id]?.realized_pnl ?? null }))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      const ta = a.time || '';
      const tb = b.time || '';
      if (ta !== tb) return ta < tb ? 1 : -1;
      return b.id - a.id;
    });
}

// Positions per (listing, account), replayed and valued with the best known price.
// filters: { accountId, includeClosed }
export function loadCarteraPositions({ accountId = null, includeClosed = false } = {}) {
  const params = [];
  let sql = TRADE_SELECT;
  if (accountId) {
    sql += ' WHERE t.account_id = ?';
    params.push(Number(accountId));
  }
  const groups = groupByPosition(db.prepare(sql).all(...params));
  const listingIds = [...new Set([...groups.values()].map((g) => g[0].listing_id))];
  const prices = pricesByListing(listingIds);
  const positions = [];
  for (const trades of groups.values()) {
    const first = trades[0];
    const replay = replayPositions(trades);
    if (replay.is_closed && !includeClosed) continue;
    const price = pickBestPrice(prices[first.listing_id]);
    positions.push({
      listing_id: first.listing_id,
      account_id: first.account_id,
      account_name: first.account_name,
      asset_id: first.asset_id,
      asset_name: first.asset_name,
      asset_class: first.asset_class,
      ticker: first.ticker,
      exchange: first.exchange,
      currency: first.currency,
      quantity: replay.quantity,
      cost_basis: replay.cost_basis,
      avg_price: replay.avg_price,
      realized_pnl: replay.realized_pnl,
      is_closed: replay.is_closed,
      opened_at: replay.opened_at,
      trade_count: trades.length,
      price,
      ...valuatePosition(replay, price)
    });
  }
  return positions.sort((a, b) => a.asset_name.localeCompare(b.asset_name, 'es') || a.account_id - b.account_id);
}


export function saveLlmSuggestion(assetId, suggestion) {
  const stmt = db.prepare(`
    INSERT INTO cartera_llm_suggestions (
      asset_id, provider, model, verdict, target_horizon, confidence,
      suggested_target_price, suggested_action, thesis_summary,
      bull_points_json, bear_points_json, raw_response_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const info = stmt.run(
    Number(assetId),
    suggestion.provider,
    suggestion.model,
    suggestion.verdict,
    suggestion.target_horizon || null,
    suggestion.confidence ?? null,
    suggestion.suggested_target_price ?? null,
    suggestion.suggested_action || null,
    suggestion.thesis_summary || null,
    suggestion.bull_points ? JSON.stringify(suggestion.bull_points) : null,
    suggestion.bear_points ? JSON.stringify(suggestion.bear_points) : null,
    suggestion.raw_response ? JSON.stringify(suggestion.raw_response) : null
  );
  return Number(info.lastInsertRowid);
}

export function getLatestLlmSuggestion(assetId) {
  const row = db.prepare(`
    SELECT * FROM cartera_llm_suggestions
    WHERE asset_id = ?
    ORDER BY created_at DESC, id DESC LIMIT 1
  `).get(Number(assetId));
  if (!row) return null;
  return {
    ...row,
    bull_points: row.bull_points_json ? JSON.parse(row.bull_points_json) : [],
    bear_points: row.bear_points_json ? JSON.parse(row.bear_points_json) : []
  };
}

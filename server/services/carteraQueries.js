import { db } from '../db.js';

// Listings of several assets, grouped by asset id.
function listingsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT id, asset_id, ticker, exchange, currency, figi, provider_symbol, is_primary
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

function withRelations(rows) {
  const ids = rows.map((r) => r.id);
  const listings = listingsByAsset(ids);
  const watchlists = watchlistsByAsset(ids);
  return rows.map(({ category_name, category_color, ...a }) => ({
    ...a,
    category: a.category_id ? { id: a.category_id, name: category_name, color: category_color } : null,
    listings: listings[a.id] || [],
    watchlists: watchlists[a.id] || []
  }));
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

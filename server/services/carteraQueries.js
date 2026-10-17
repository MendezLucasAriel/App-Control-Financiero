import { db } from '../db.js';
import { pickBestPrice, buildFundamentals } from './carteraFundamentals.js';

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

function withRelations(rows) {
  const ids = rows.map((r) => r.id);
  const listings = listingsByAsset(ids);
  const watchlists = watchlistsByAsset(ids);
  const listingIds = Object.values(listings).flat().map((l) => l.id);
  const prices = pricesByListing(listingIds);
  const fundamentals = latestFundamentalsByAsset(ids);
  return rows.map(({ category_name, category_color, ...a }) => {
    const assetListings = (listings[a.id] || []).map((l) => ({ ...l, price: pickBestPrice(prices[l.id]) }));
    const primary = assetListings.find((l) => l.is_primary === 1) || assetListings[0] || null;
    const price = primary?.price || null;
    const f = fundamentals[a.id] || {};
    return {
      ...a,
      category: a.category_id ? { id: a.category_id, name: category_name, color: category_color } : null,
      listings: assetListings,
      watchlists: watchlists[a.id] || [],
      price,
      manual_price: (prices[primary?.id] || []).find((p) => p.source === 'manual') || null,
      fundamentals: buildFundamentals(f.overview || null, f.statements || null, price)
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

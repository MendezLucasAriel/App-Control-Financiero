import { db, withTransaction } from '../db.js';
import {
  hasFinnhubKey, getQuote, getBasicFinancials, getCompanyProfile, getRecommendationTrends
} from './marketData/finnhub.js';
import {
  hasAlphaVantageKey, getOverview, getIncomeStatement, getBalanceSheet, getCashFlow, getGlobalQuote
} from './marketData/alphavantage.js';
import { ProviderError } from './marketData/providerError.js';
import { US_EXCHANGES } from './carteraCatalog.js';
import {
  OVERVIEW_COLUMNS, STATEMENTS_COLUMNS, overviewToSnapshot, finnhubMetricsToSnapshot,
  statementsToMetrics, needsStatements
} from './carteraFundamentals.js';
import { getBinanceQuote } from './marketData/binance.js';
import { getYahooQuote, getYahooAssetProfile } from './marketData/yahooFinance.js';
import { getStartOfEasternDay } from './carteraQueue.js';

export const PRICE_TTL_MINUTES = 15;
export const PRICE_BATCH_LIMIT = 50;
export const FUNDAMENTALS_TTL_DAYS = 7;
export const AV_DAILY_BUDGET = 25;
const AV_MIN_INTERVAL_MS = 1500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const rotation = { running: false, started_at: null, finished_at: null, updated: 0, warnings: [] };

const US_EXCHANGES_SQL = US_EXCHANGES.map((e) => `'${e}'`).join(', ');

export function recordApiCall(provider, endpoint, symbol, status) {
  db.prepare('INSERT INTO cartera_api_calls (provider, endpoint, symbol, status) VALUES (?, ?, ?, ?)')
    .run(provider, endpoint, symbol, status);
  db.prepare("DELETE FROM cartera_api_calls WHERE called_at < datetime('now', '-7 days')").run();
}

export function alphaVantageCallsLast24h() {
  const startOfEasternDay = getStartOfEasternDay();
  return db.prepare(`
    SELECT COUNT(*) AS n FROM cartera_api_calls
    WHERE provider = 'alphavantage' AND called_at >= ?
  `).get(startOfEasternDay).n;
}

const budgetLeft = () => Math.max(0, AV_DAILY_BUDGET - alphaVantageCallsLast24h());

// Every Alpha Vantage request goes through here, so it is always counted against the budget.
async function avCall(endpoint, symbol, fn) {
  try {
    const result = await fn(symbol);
    recordApiCall('alphavantage', endpoint, symbol, result ? 'ok' : 'empty');
    return result;
  } catch (err) {
    recordApiCall('alphavantage', endpoint, symbol, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
    throw err;
  }
}

function upsertPrice(listing, source, quote) {
  const currency = quote?.currency || listing.currency;
  const asOf = quote?.as_of || new Date().toISOString().slice(0, 10);
  db.prepare(`
    INSERT INTO cartera_prices (listing_id, source, price, currency, as_of, fetched_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(listing_id, source) DO UPDATE SET
      price = excluded.price, currency = excluded.currency, as_of = excluded.as_of, fetched_at = excluded.fetched_at
  `).run(listing.id, source, quote.price, currency, asOf);
}

const KNOWN_CRYPTOS = new Set([
  'BTC', 'ETH', 'SOL', 'USDT', 'BNB', 'ADA', 'XRP', 'DOGE', 'DOT', 'AVAX', 'LINK', 'MATIC'
]);

function isCryptoListing(listing) {
  const assetClass = String(listing.asset_class || '').toLowerCase();
  if (assetClass === 'crypto') return true;
  const ticker = String(listing.ticker || '').toUpperCase();
  if (KNOWN_CRYPTOS.has(ticker) || ticker.endsWith('USDT')) return true;
  const exchange = String(listing.exchange || '').toUpperCase();
  return exchange === 'BINANCE' || exchange === 'CRYPTO';
}

function isYahooListing(listing) {
  const assetClass = String(listing.asset_class || '').toLowerCase();
  if (assetClass === 'cedear') return true;
  const ticker = String(listing.ticker || '').toUpperCase();
  if (ticker.includes('.BA') || ticker.includes('.L') || ticker.endsWith('.BA') || ticker.endsWith('.L')) return true;
  const exchange = String(listing.exchange || '').toUpperCase();
  return ['BCBA', 'BYMA', 'LSE', 'LON'].includes(exchange);
}

// Active listings (primary or traded) whose price is missing or older than the TTL.
function listingsToPrice(force, listingIds = null) {
  if (Array.isArray(listingIds)) {
    if (listingIds.length === 0) return [];
    const placeholders = listingIds.map(() => '?').join(', ');
    return db.prepare(`
      SELECT l.id, l.ticker, l.exchange, l.provider_symbol, l.currency, a.asset_class,
             p.last_fetched
      FROM cartera_listings l
      JOIN cartera_assets a ON a.id = l.asset_id
      LEFT JOIN (
        SELECT listing_id, MAX(fetched_at) AS last_fetched
        FROM cartera_prices
        GROUP BY listing_id
      ) p ON p.listing_id = l.id
      WHERE l.id IN (${placeholders})
      ORDER BY l.id ASC
    `).all(...listingIds);
  }

  return db.prepare(`
    SELECT l.id, l.ticker, l.exchange, l.provider_symbol, l.currency, a.asset_class,
           p.last_fetched
    FROM cartera_listings l
    JOIN cartera_assets a ON a.id = l.asset_id
    LEFT JOIN (
      SELECT listing_id, MAX(fetched_at) AS last_fetched
      FROM cartera_prices
      GROUP BY listing_id
    ) p ON p.listing_id = l.id
    WHERE a.is_active = 1
      AND (l.is_primary = 1 OR EXISTS (SELECT 1 FROM cartera_trades t WHERE t.listing_id = l.id))
      AND (? = 1 OR p.last_fetched IS NULL OR p.last_fetched < datetime('now', ?))
    ORDER BY p.last_fetched IS NOT NULL, p.last_fetched ASC
    LIMIT ?
  `).all(force ? 1 : 0, `-${PRICE_TTL_MINUTES} minutes`, PRICE_BATCH_LIMIT);
}

// Non-US international listings (e.g. LSE, SIX, XETRA) eligible for Alpha Vantage GLOBAL_QUOTE when force=true.
function nonUsListingsToPrice() {
  return db.prepare(`
    SELECT l.id, l.ticker, l.exchange, l.provider_symbol, l.currency, a.asset_class
    FROM cartera_listings l
    JOIN cartera_assets a ON a.id = l.asset_id
    WHERE a.is_active = 1 AND l.is_primary = 1
      AND l.exchange NOT IN (${US_EXCHANGES_SQL}, 'BCBA', 'BYMA')
      AND a.asset_class NOT IN ('crypto', 'cedear')
    ORDER BY l.id ASC
    LIMIT ?
  `).all(PRICE_BATCH_LIMIT);
}

// Prices: multi-market dispatcher (Binance for crypto, Yahoo for CEDEAR/ETFs, Finnhub/AV for US).
export async function refreshPrices(arg = {}) {
  let force = false;
  let listingIds = null;
  if (Array.isArray(arg)) {
    listingIds = arg;
    force = true;
  } else if (typeof arg === 'number') {
    listingIds = [arg];
    force = true;
  } else if (arg && typeof arg === 'object') {
    force = Boolean(arg.force);
    if (Array.isArray(arg.listingIds)) {
      listingIds = arg.listingIds;
    }
  }

  const summary = { updated: 0, failed: 0, pending: 0 };
  const warnings = [];
  const listings = listingsToPrice(force, listingIds);
  const missing = [];

  for (let i = 0; i < listings.length; i++) {
    const listing = listings[i];

    // 1. Crypto -> Binance
    if (isCryptoListing(listing)) {
      try {
        const quote = await getBinanceQuote(listing.provider_symbol || listing.ticker);
        recordApiCall('binance', 'quote', listing.ticker, quote ? 'ok' : 'empty');
        if (quote && quote.price !== undefined && quote.price !== null) {
          upsertPrice(listing, 'binance', quote);
          summary.updated++;
        } else {
          summary.failed++;
        }
      } catch (err) {
        recordApiCall('binance', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
        if (err instanceof ProviderError && err.status === 429) {
          warnings.push(err.message);
        }
        summary.failed++;
      }
      continue;
    }

    // 2. CEDEAR or European / International ETF (.BA, .L) -> Yahoo Finance
    if (isYahooListing(listing)) {
      try {
        const quote = await getYahooQuote(listing.provider_symbol || listing.ticker);
        recordApiCall('yahoo', 'quote', listing.ticker, quote ? 'ok' : 'empty');
        if (quote && quote.price !== undefined && quote.price !== null) {
          upsertPrice(listing, 'yahoo', quote);
          summary.updated++;
        } else {
          summary.failed++;
        }
      } catch (err) {
        recordApiCall('yahoo', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
        if (err instanceof ProviderError && err.status === 429) {
          warnings.push(err.message);
        }
        summary.failed++;
      }
      continue;
    }

    // 3. US Standard Equities -> Finnhub with fallback to Alpha Vantage
    if (!hasFinnhubKey()) {
      missing.push(listing);
      continue;
    }

    try {
      const quote = await getQuote(listing.provider_symbol || listing.ticker);
      recordApiCall('finnhub', 'quote', listing.ticker, quote ? 'ok' : 'empty');
      if (quote) {
        upsertPrice(listing, 'finnhub', quote);
        summary.updated++;
      } else {
        missing.push(listing);
      }
    } catch (err) {
      recordApiCall('finnhub', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
      if (err instanceof ProviderError && err.status === 429) {
        warnings.push(err.message);
        summary.pending += (listings.length - i);
        break;
      }
      missing.push(listing);
    }
  }

  if (!hasFinnhubKey() && missing.length > 0 && !warnings.some((w) => w.includes('Finnhub'))) {
    warnings.push('No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env): no se actualizan precios.');
  }

  if (force) {
    const seenIds = new Set(missing.map((l) => l.id));
    for (const intl of nonUsListingsToPrice()) {
      if (!seenIds.has(intl.id) && !isCryptoListing(intl) && !isYahooListing(intl)) {
        missing.push(intl);
      }
    }
  }

  if (force && missing.length > 0 && hasAlphaVantageKey()) {
    for (const listing of missing) {
      if (budgetLeft() === 0) {
        warnings.push('Se agotó el presupuesto diario de Alpha Vantage: algunos precios quedaron sin actualizar.');
        break;
      }
      try {
        const quote = await avCall('GLOBAL_QUOTE', listing.provider_symbol || listing.ticker, getGlobalQuote);
        if (quote) {
          upsertPrice(listing, 'alphavantage', quote);
          summary.updated++;
          await sleep(AV_MIN_INTERVAL_MS);
          continue;
        }
      } catch (err) {
        if (err instanceof ProviderError && err.status === 429) {
          warnings.push(err.message);
          break;
        }
      }
      summary.failed++;
      await sleep(AV_MIN_INTERVAL_MS);
    }
  } else {
    summary.failed += missing.length;
  }

  if (summary.failed > 0) warnings.push(`${summary.failed} precio(s) no se pudieron actualizar. Podés cargarlos a mano desde el activo.`);
  return { summary, warnings };
}

function lastSnapshot(assetId, kind) {
  return db.prepare(`
    SELECT * FROM cartera_fundamentals WHERE asset_id = ? AND kind = ?
    ORDER BY fetched_at DESC, id DESC LIMIT 1
  `).get(assetId, kind) || null;
}

// Active stocks/ETFs with a US primary listing whose overview is missing or older than the TTL, oldest first.
function assetsDueForOverview() {
  return db.prepare(`
    SELECT a.id, a.asset_class, a.sector, a.industry, a.description, l.ticker, l.provider_symbol,
           (SELECT MAX(f.fetched_at) FROM cartera_fundamentals f WHERE f.asset_id = a.id AND f.kind = 'overview') AS last_overview
    FROM cartera_assets a
    JOIN cartera_listings l ON l.asset_id = a.id AND l.is_primary = 1 AND l.exchange IN (${US_EXCHANGES_SQL})
    WHERE a.is_active = 1 AND a.asset_class IN ('stock', 'etf')
      AND (last_overview IS NULL OR last_overview < datetime('now', ?))
    ORDER BY last_overview IS NOT NULL, last_overview ASC
  `).all(`-${FUNDAMENTALS_TTL_DAYS} days`);
}

export function saveOverview(asset, snapshot, source = 'alphavantage') {
  withTransaction(() => {
    const values = OVERVIEW_COLUMNS.map((c) => (snapshot ? snapshot[c] : null));
    db.prepare(`
      INSERT INTO cartera_fundamentals (asset_id, kind, source, ${OVERVIEW_COLUMNS.join(', ')})
      VALUES (?, 'overview', ?, ${OVERVIEW_COLUMNS.map(() => '?').join(', ')})
    `).run(asset.id, source, ...values);
    if (snapshot) {
      // Fill catalog fields only when they are empty (never overwrite what the user typed).
      db.prepare(`
        UPDATE cartera_assets SET
          sector = COALESCE(sector, ?), industry = COALESCE(industry, ?), description = COALESCE(description, ?),
          updated_at = datetime('now')
        WHERE id = ?
      `).run(snapshot.sector, snapshot.industry, snapshot.description ? snapshot.description.slice(0, 2000) : null, asset.id);

      if (source === 'alphavantage' && snapshot?.description) {
        db.prepare(`
          UPDATE cartera_assets SET
            description_alphavantage = COALESCE(?, description_alphavantage),
            sector = COALESCE(sector, ?),
            industry = COALESCE(industry, ?),
            updated_at = datetime('now')
          WHERE id = ?
        `).run(snapshot.description ? snapshot.description.slice(0, 4000) : null, snapshot.sector, snapshot.industry, asset.id);
      }
    }
  });
}

function saveStatements(asset, metrics) {
  const values = STATEMENTS_COLUMNS.map((c) => (metrics ? metrics[c] : null));
  db.prepare(`
    INSERT INTO cartera_fundamentals (asset_id, kind, source, ${STATEMENTS_COLUMNS.join(', ')})
    VALUES (?, 'statements', 'alphavantage', ${STATEMENTS_COLUMNS.map(() => '?').join(', ')})
  `).run(asset.id, ...values);
}

async function runRotation() {
  for (const asset of assetsDueForOverview()) {
    if (budgetLeft() === 0) {
      rotation.warnings.push('Se usó el presupuesto diario de Alpha Vantage; la rotación sigue en las próximas 24 h.');
      return;
    }
    const symbol = asset.provider_symbol || asset.ticker;
    let snapshot = null;
    try {
      snapshot = overviewToSnapshot(await avCall('OVERVIEW', symbol, getOverview));
      saveOverview(asset, snapshot, 'alphavantage');
      rotation.updated++;
    } catch (err) {
      if (err instanceof ProviderError && hasFinnhubKey()) {
        try {
          const [metrics, profile, recs] = await Promise.all([
            getBasicFinancials(symbol).catch((e) => { if (e instanceof ProviderError && e.status === 429) throw e; return null; }),
            getCompanyProfile(symbol).catch((e) => { if (e instanceof ProviderError && e.status === 429) throw e; return null; }),
            getRecommendationTrends(symbol).catch((e) => { if (e instanceof ProviderError && e.status === 429) throw e; return null; })
          ]);
          snapshot = finnhubMetricsToSnapshot(metrics, profile, recs);
          recordApiCall('finnhub', 'metrics', symbol, snapshot ? 'ok' : 'empty');
          saveOverview(asset, snapshot, 'finnhub');
          rotation.updated++;
        } catch (fhErr) {
          recordApiCall('finnhub', 'metrics', symbol, fhErr instanceof ProviderError && fhErr.status === 429 ? 'limit' : 'error');
          if (fhErr instanceof ProviderError && fhErr.status === 429) throw fhErr;
          rotation.warnings.push(`No se pudo actualizar OVERVIEW de ${asset.ticker}.`);
          await sleep(AV_MIN_INTERVAL_MS);
          continue;
        }
      } else {
        if (err instanceof ProviderError && err.status === 429) throw err;
        rotation.warnings.push(`No se pudo actualizar OVERVIEW de ${asset.ticker}.`);
        await sleep(AV_MIN_INTERVAL_MS);
        continue;
      }
    }
    await sleep(AV_MIN_INTERVAL_MS);

    if (asset.asset_class === 'stock' && snapshot && needsStatements(lastSnapshot(asset.id, 'statements'), snapshot.latest_quarter)) {
      if (budgetLeft() < 3) continue;
      try {
        const income = await avCall('INCOME_STATEMENT', symbol, getIncomeStatement);
        await sleep(AV_MIN_INTERVAL_MS);
        const balance = await avCall('BALANCE_SHEET', symbol, getBalanceSheet);
        await sleep(AV_MIN_INTERVAL_MS);
        const cashFlow = await avCall('CASH_FLOW', symbol, getCashFlow);
        await sleep(AV_MIN_INTERVAL_MS);
        saveStatements(asset, statementsToMetrics(income, balance, cashFlow));
      } catch (err) {
        if (err instanceof ProviderError && err.status === 429) throw err;
        rotation.warnings.push(`No se pudieron actualizar los balances de ${asset.ticker}.`);
        await sleep(AV_MIN_INTERVAL_MS);
      }
    }
  }
}

// Starts the fundamentals rotation in the background. Returns false if it is already running or there is no key.
export function startFundamentalsRotation() {
  if (rotation.running || !hasAlphaVantageKey()) return false;
  Object.assign(rotation, { running: true, started_at: new Date().toISOString(), finished_at: null, updated: 0, warnings: [] });
  runRotation()
    .catch((err) => {
      rotation.warnings.push(err instanceof ProviderError ? err.message : 'La actualización de fundamentales se interrumpió por un error inesperado.');
    })
    .finally(() => {
      rotation.running = false;
      rotation.finished_at = new Date().toISOString();
    });
  return true;
}

export function getRefreshStatus() {
  const callsToday = alphaVantageCallsLast24h();
  return {
    running: rotation.running,
    started_at: rotation.started_at,
    finished_at: rotation.finished_at,
    updated: rotation.updated,
    warnings: [...rotation.warnings],
    alphavantage_calls_today: callsToday,
    alphavantage_calls_24h: callsToday,
    alphavantage_budget: AV_DAILY_BUDGET,
    has_finnhub_key: hasFinnhubKey(),
    has_alphavantage_key: hasAlphaVantageKey()
  };
}

// Backfill qualitative descriptions for active assets missing Yahoo profile
export async function backfillYahooAssetProfiles() {
  try {
    const pending = db.prepare(`
      SELECT a.id, l.ticker
      FROM cartera_assets a
      JOIN cartera_listings l ON l.asset_id = a.id AND l.is_primary = 1
      WHERE a.is_active = 1 AND a.description_yahoo IS NULL
    `).all();

    if (pending.length === 0) return 0;

    let updatedCount = 0;
    for (const item of pending) {
      try {
        const profile = await getYahooAssetProfile(item.ticker);
        if (profile?.description && typeof profile.description === 'string' && profile.description.trim()) {
          const desc = profile.description.trim();
          const sectorVal = profile.sector && typeof profile.sector === 'string' ? profile.sector.trim() : null;
          const industryVal = profile.industry && typeof profile.industry === 'string' ? profile.industry.trim() : null;
          db.prepare(`
            UPDATE cartera_assets
            SET description_yahoo = ?,
                description = COALESCE(description, ?),
                sector = COALESCE(sector, ?),
                industry = COALESCE(industry, ?),
                updated_at = datetime('now')
            WHERE id = ?
          `).run(desc, desc, sectorVal, industryVal, item.id);
          updatedCount++;
        }
      } catch (err) {
        console.warn(`[backfillYahoo] No se pudo obtener perfil para ${item.ticker}:`, err?.message);
      }
    }
    return updatedCount;
  } catch (err) {
    console.error('[backfillYahoo] Error en backfill de perfiles:', err?.message);
    return 0;
  }
}

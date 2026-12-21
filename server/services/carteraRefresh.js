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
  statementsToMetrics, needsStatements,
  isOverviewIncomplete, isStatementsIncomplete,
  mergeOverviewSnapshots, mergeStatementsSnapshots,
  convertStatementsCurrency
} from './carteraFundamentals.js';
import { getBinanceQuote } from './marketData/binance.js';
import {
  getYahooQuote,
  getYahooAssetProfile,
  resolveYahooSymbol,
  getYahooFundamentals,
  getYahooFxRate,
  isUcitsEuropeanEtf,
  resolveYahooQuoteForListing,
  YAHOO_EXCHANGE_SUFFIX_MAP
} from './marketData/yahooFinance.js';
import { getSecCompanyFacts } from './marketData/secEdgar.js';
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
  const rawPrevClose = quote?.prev_close != null ? Number(quote.prev_close) : NaN;
  const prevClose = Number.isFinite(rawPrevClose) && rawPrevClose > 0 ? rawPrevClose : null;
  const rawChangePct = quote?.change_pct != null
    ? Number(quote.change_pct)
    : (quote?.change_percent != null ? Number(quote.change_percent) : NaN);
  const changePct = Number.isFinite(rawChangePct)
    ? rawChangePct
    : (prevClose && quote?.price != null ? ((Number(quote.price) - prevClose) / prevClose) * 100 : null);

  db.prepare(`
    INSERT INTO cartera_prices (listing_id, source, price, currency, as_of, prev_close, change_pct, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(listing_id, source) DO UPDATE SET
      price = excluded.price,
      currency = excluded.currency,
      as_of = excluded.as_of,
      prev_close = COALESCE(excluded.prev_close, cartera_prices.prev_close),
      change_pct = COALESCE(excluded.change_pct, cartera_prices.change_pct),
      fetched_at = excluded.fetched_at
  `).run(listing.id, source, quote.price, currency, asOf, prevClose, changePct);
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
  if (isUcitsEuropeanEtf(listing)) return true;
  const ticker = String(listing.ticker || '').toUpperCase();
  if (ticker.includes('.')) return true;
  const providerSym = String(listing.provider_symbol || '').toUpperCase();
  if (providerSym.includes('.')) return true;
  const exchange = String(listing.exchange || '').toUpperCase();
  return Boolean(YAHOO_EXCHANGE_SUFFIX_MAP[exchange]);
}

function persistResolvedProviderSymbol(listing, resolvedSym) {
  if (!listing?.id || !resolvedSym) return;
  const cleanResolved = String(resolvedSym).trim().toUpperCase();
  const current = String(listing.provider_symbol || '').trim().toUpperCase();
  if (cleanResolved && cleanResolved !== current) {
    db.prepare('UPDATE cartera_listings SET provider_symbol = ? WHERE id = ?').run(cleanResolved, listing.id);
    listing.provider_symbol = cleanResolved;
  }
}

// Active listings (primary or traded) whose price is missing or older than the TTL.
function listingsToPrice(force, listingIds = null) {
  if (Array.isArray(listingIds)) {
    if (listingIds.length === 0) return [];
    const placeholders = listingIds.map(() => '?').join(', ');
    return db.prepare(`
      SELECT l.id, l.ticker, l.exchange, l.provider_symbol, l.currency, a.asset_class, a.isin,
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
    SELECT l.id, l.ticker, l.exchange, l.provider_symbol, l.currency, a.asset_class, a.isin,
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
    SELECT l.id, l.ticker, l.exchange, l.provider_symbol, l.currency, a.asset_class, a.isin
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

    // 1. Cripto: Feeder 1 Binance -> Feeder 2 inmediato Yahoo Finance
    if (isCryptoListing(listing)) {
      let bQuote = null;
      try {
        bQuote = await getBinanceQuote(listing.provider_symbol || listing.ticker);
        recordApiCall('binance', 'quote', listing.ticker, bQuote ? 'ok' : 'empty');
      } catch (err) {
        recordApiCall('binance', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
        if (err instanceof ProviderError && err.status === 429) warnings.push(err.message);
      }

      if (bQuote && bQuote.price !== undefined && bQuote.price !== null) {
        upsertPrice(listing, 'binance', bQuote);
        summary.updated++;
        continue;
      }

      // Fallback Feeder 2 Cripto: Yahoo Finance (ej. BTC-USD, ETH-USD)
      try {
        const yahooSym = resolveYahooSymbol(listing);
        const yQuote = await getYahooQuote(yahooSym);
        recordApiCall('yahoo', 'quote', listing.ticker, yQuote ? 'ok' : 'empty');
        if (yQuote && yQuote.price !== undefined && yQuote.price !== null) {
          upsertPrice(listing, 'yahoo', yQuote);
          summary.updated++;
          continue;
        }
      } catch (err) {
        recordApiCall('yahoo', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
      }

      summary.failed++;
      continue;
    }

    // 2. Internacional / No-US / CEDEARs / ETFs UCITS: Feeder 1 Yahoo Finance con resolución inteligente + ISIN fallback
    const isUs = US_EXCHANGES.includes(String(listing.exchange || '').trim().toUpperCase());
    if (!isUs || isYahooListing(listing)) {
      try {
        const resolved = await resolveYahooQuoteForListing(listing);
        const quote = resolved?.quote || null;
        recordApiCall('yahoo', 'quote', listing.ticker, quote ? 'ok' : 'empty');
        if (quote && quote.price !== undefined && quote.price !== null) {
          persistResolvedProviderSymbol(listing, resolved.symbol);
          upsertPrice(listing, 'yahoo', quote);
          summary.updated++;
          continue;
        }
      } catch (err) {
        recordApiCall('yahoo', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
        if (err instanceof ProviderError && err.status === 429) warnings.push(err.message);
      }

      if (force && !isYahooListing(listing)) {
        missing.push(listing);
      } else {
        summary.failed++;
      }
      continue;
    }

    // 3. Acciones y ETFs US: Feeder 1 Finnhub (si hay key) -> Feeder 2 inmediato Yahoo Finance
    let finnhubQuote = null;
    let finnhubFailed = !hasFinnhubKey();
    if (hasFinnhubKey()) {
      try {
        finnhubQuote = await getQuote(listing.provider_symbol || listing.ticker);
        recordApiCall('finnhub', 'quote', listing.ticker, finnhubQuote ? 'ok' : 'empty');
        if (!finnhubQuote || !(finnhubQuote.price > 0)) {
          finnhubFailed = true;
        }
      } catch (err) {
        recordApiCall('finnhub', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
        if (err instanceof ProviderError && err.status === 429) {
          warnings.push(err.message);
        }
        finnhubFailed = true;
      }
    }

    if (finnhubQuote && finnhubQuote.price > 0) {
      upsertPrice(listing, 'finnhub', finnhubQuote);
      summary.updated++;
      continue;
    }

    // Feeder 2 Inmediato US ante falta de key, fallo, price === 0 o 429 de Finnhub: Yahoo Finance
    if (finnhubFailed) {
      try {
        const yahooSym = resolveYahooSymbol(listing);
        const yQuote = await getYahooQuote(yahooSym);
        recordApiCall('yahoo', 'quote', listing.ticker, yQuote ? 'ok' : 'empty');
        if (yQuote && yQuote.price !== undefined && yQuote.price !== null) {
          upsertPrice(listing, 'yahoo', yQuote);
          summary.updated++;
          continue;
        }
      } catch (err) {
        recordApiCall('yahoo', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
      }
    }

    if (force || !hasFinnhubKey()) {
      missing.push(listing);
    } else {
      summary.failed++;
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

// Active stocks/ETFs/CEDEARs whose overview is missing, older than TTL, or incomplete without cooldown.
function assetsDueForOverview() {
  return db.prepare(`
    SELECT a.id, a.asset_class, a.isin, a.sector, a.industry, a.description, l.ticker, l.provider_symbol, l.exchange, l.currency,
           (SELECT MAX(f.fetched_at) FROM cartera_fundamentals f WHERE f.asset_id = a.id AND f.kind = 'overview') AS last_overview
    FROM cartera_assets a
    JOIN cartera_listings l ON l.asset_id = a.id AND l.is_primary = 1
    WHERE a.is_active = 1 AND a.asset_class IN ('stock', 'etf', 'cedear')
      AND (
        last_overview IS NULL
        OR last_overview < datetime('now', ?)
        OR (
          EXISTS (
            SELECT 1 FROM cartera_fundamentals f
            WHERE f.asset_id = a.id AND f.kind = 'overview'
              AND (f.pe_forward IS NULL AND f.ev_to_ebitda IS NULL)
          )
          AND NOT EXISTS (
            SELECT 1 FROM cartera_api_calls c
            WHERE c.symbol = l.ticker
              AND c.called_at >= datetime('now', '-24 hours')
              AND c.status IN ('ok', 'empty')
            GROUP BY c.symbol
            HAVING COUNT(DISTINCT c.provider) >= 2
          )
        )
      )
    ORDER BY last_overview IS NOT NULL, last_overview ASC
  `).all(`-${FUNDAMENTALS_TTL_DAYS} days`);
}

export function saveOverview(asset, snapshot, source = 'alphavantage') {
  withTransaction(() => {
    const prev = lastSnapshot(asset.id, 'overview');
    const merged = mergeOverviewSnapshots(snapshot, null, null, prev) || snapshot;
    const values = OVERVIEW_COLUMNS.map((c) => (merged ? merged[c] : null));
    db.prepare(`
      INSERT INTO cartera_fundamentals (asset_id, kind, source, ${OVERVIEW_COLUMNS.join(', ')})
      VALUES (?, 'overview', ?, ${OVERVIEW_COLUMNS.map(() => '?').join(', ')})
    `).run(asset.id, source, ...values);
    if (merged) {
      // Fill catalog fields only when they are empty (never overwrite what the user typed).
      db.prepare(`
        UPDATE cartera_assets SET
          sector = COALESCE(sector, ?), industry = COALESCE(industry, ?), description = COALESCE(description, ?),
          updated_at = datetime('now')
        WHERE id = ?
      `).run(merged.sector, merged.industry, merged.description ? merged.description.slice(0, 2000) : null, asset.id);

      if (source === 'alphavantage' && merged?.description) {
        db.prepare(`
          UPDATE cartera_assets SET
            description_alphavantage = COALESCE(?, description_alphavantage),
            sector = COALESCE(sector, ?),
            industry = COALESCE(industry, ?),
            updated_at = datetime('now')
          WHERE id = ?
        `).run(merged.description ? merged.description.slice(0, 4000) : null, merged.sector, merged.industry, asset.id);
      }
    }
  });
}

export function saveStatements(asset, metrics, source = 'alphavantage') {
  withTransaction(() => {
    const prev = lastSnapshot(asset.id, 'statements');
    const merged = mergeStatementsSnapshots(metrics, null, null, null, prev) || metrics;
    const values = STATEMENTS_COLUMNS.map((c) => (merged ? merged[c] : null));
    db.prepare(`
      INSERT INTO cartera_fundamentals (asset_id, kind, source, ${STATEMENTS_COLUMNS.join(', ')})
      VALUES (?, 'statements', ?, ${STATEMENTS_COLUMNS.map(() => '?').join(', ')})
    `).run(asset.id, source, ...values);
  });
}

async function runRotation() {
  for (const asset of assetsDueForOverview()) {
    // For CEDEARs, resolve underlying US ticker from cartera_cedear_ratios so fundamentals/DCF are fetched in USD
    let cedearRatio = null;
    if (asset.asset_class === 'cedear') {
      cedearRatio = db.prepare('SELECT * FROM cartera_cedear_ratios WHERE ticker = ? COLLATE NOCASE').get(asset.ticker) || null;
    }
    const isCedearWithUnderlying = Boolean(asset.asset_class === 'cedear' && cedearRatio?.underlying_ticker);
    const effectiveTicker = isCedearWithUnderlying ? cedearRatio.underlying_ticker.toUpperCase() : asset.ticker;
    const symbol = isCedearWithUnderlying ? effectiveTicker : (asset.provider_symbol || asset.ticker);
    const targetQuoteCurrency = isCedearWithUnderlying ? 'USD' : (asset.currency || 'USD').toUpperCase();

    const listing = isCedearWithUnderlying
      ? { ticker: effectiveTicker, provider_symbol: effectiveTicker, exchange: 'US', currency: 'USD', asset_class: 'stock', isin: null }
      : {
          ticker: asset.ticker,
          provider_symbol: asset.provider_symbol,
          exchange: asset.exchange,
          currency: asset.currency,
          asset_class: asset.asset_class,
          isin: asset.isin
        };
    const yahooSym = resolveYahooSymbol(listing);

    // Feeder 1: Yahoo Finance quoteSummary
    let yFunda = null;
    try {
      yFunda = await getYahooFundamentals(yahooSym);
      recordApiCall('yahoo', 'quoteSummary.fundamentals', effectiveTicker, yFunda ? 'ok' : 'empty');
    } catch {
      // Continuar con siguientes alimentadores
    }

    // Bug #2 fix: normalize Yahoo statements from financialCurrency (e.g. TWD/EUR/CNY) into trading currency (e.g. USD)
    let normalizedYahooStatements = yFunda?.statements || null;
    if (normalizedYahooStatements?.financial_currency && targetQuoteCurrency) {
      const finCur = String(normalizedYahooStatements.financial_currency).trim().toUpperCase();
      if (finCur && finCur !== targetQuoteCurrency) {
        try {
          const fxRate = await getYahooFxRate(finCur, targetQuoteCurrency);
          if (fxRate && fxRate > 0) {
            normalizedYahooStatements = convertStatementsCurrency(normalizedYahooStatements, fxRate, targetQuoteCurrency);
          }
        } catch {
          // Keep original statements if FX lookup fails
        }
      }
    }

    // Feeder 2: Finnhub (si hay clave)
    let fhSnapshot = null;
    if (hasFinnhubKey()) {
      try {
        const [metrics, profile, recs] = await Promise.all([
          getBasicFinancials(symbol).catch((e) => { if (e instanceof ProviderError && e.status === 429) throw e; return null; }),
          getCompanyProfile(symbol).catch((e) => { if (e instanceof ProviderError && e.status === 429) throw e; return null; }),
          getRecommendationTrends(symbol).catch((e) => { if (e instanceof ProviderError && e.status === 429) throw e; return null; })
        ]);
        fhSnapshot = finnhubMetricsToSnapshot(metrics, profile, recs);
        recordApiCall('finnhub', 'metrics', symbol, fhSnapshot ? 'ok' : 'empty');
      } catch (fhErr) {
        recordApiCall('finnhub', 'metrics', symbol, fhErr instanceof ProviderError && fhErr.status === 429 ? 'limit' : 'error');
        if (fhErr instanceof ProviderError && fhErr.status === 429) throw fhErr;
      }
    }

    // Feeder 3: Alpha Vantage (solo si sigue incompleto, no es ETF UCITS europeo y hay presupuesto)
    const isUcits = isUcitsEuropeanEtf(listing);
    let avSnapshot = null;
    const prevOv = lastSnapshot(asset.id, 'overview');
    const currentMerged = mergeOverviewSnapshots(yFunda?.overview, fhSnapshot, null, prevOv);
    if (!isUcits && isOverviewIncomplete(currentMerged, isCedearWithUnderlying ? 'stock' : asset.asset_class) && hasAlphaVantageKey() && budgetLeft() > 0) {
      try {
        avSnapshot = overviewToSnapshot(await avCall('OVERVIEW', symbol, getOverview));
        await sleep(AV_MIN_INTERVAL_MS);
      } catch (err) {
        if (err instanceof ProviderError && err.status === 429) throw err;
      }
    }

    const finalOverview = mergeOverviewSnapshots(yFunda?.overview, fhSnapshot, avSnapshot, prevOv);
    if (finalOverview) {
      const primarySource = yFunda?.overview ? 'yahoo' : (fhSnapshot ? 'finnhub' : 'alphavantage');
      saveOverview(asset, finalOverview, primarySource);
      rotation.updated++;
    }

    // Statements para acciones (stocks no-UCITS) y CEDEARs con subyacente registrado
    if ((asset.asset_class === 'stock' && !isUcits) || isCedearWithUnderlying) {
      // Feeder 1: SEC EDGAR XBRL
      let secMetrics = null;
      try {
        secMetrics = await getSecCompanyFacts(effectiveTicker);
        if (secMetrics) {
          recordApiCall('sec_edgar', 'companyfacts', effectiveTicker, 'ok');
        }
      } catch {
        // Continuar con los siguientes alimentadores
      }

      // Feeder 4: Alpha Vantage Statements (solo si sigue incompleto y hay presupuesto >= 3)
      let avStatements = null;
      const prevSt = lastSnapshot(asset.id, 'statements');
      const interimSt = mergeStatementsSnapshots(secMetrics, normalizedYahooStatements, fhSnapshot, null, prevSt);

      if (isStatementsIncomplete(interimSt) && hasAlphaVantageKey() && budgetLeft() >= 3) {
        try {
          const income = await avCall('INCOME_STATEMENT', symbol, getIncomeStatement);
          await sleep(AV_MIN_INTERVAL_MS);
          const balance = await avCall('BALANCE_SHEET', symbol, getBalanceSheet);
          await sleep(AV_MIN_INTERVAL_MS);
          const cashFlow = await avCall('CASH_FLOW', symbol, getCashFlow);
          await sleep(AV_MIN_INTERVAL_MS);
          avStatements = statementsToMetrics(income, balance, cashFlow);
        } catch (err) {
          if (err instanceof ProviderError && err.status === 429) throw err;
          rotation.warnings.push(`No se pudieron actualizar los balances de ${effectiveTicker}.`);
        }
      }

      const finalStatements = mergeStatementsSnapshots(secMetrics, normalizedYahooStatements, fhSnapshot, avStatements, prevSt);
      if (finalStatements) {
        const stmtSource = secMetrics ? 'sec_edgar' : (normalizedYahooStatements ? 'yahoo' : (avStatements ? 'alphavantage' : 'finnhub'));
        saveStatements(asset, finalStatements, stmtSource);
      }
    }
  }
}

// Starts the fundamentals rotation in the background. Runs Yahoo + SEC EDGAR even without Alpha Vantage key.
export function startFundamentalsRotation() {
  if (rotation.running) return false;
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

// Backfill qualitative descriptions for active stocks missing Yahoo profile (ETFs/crypto do not expose Yahoo assetProfile)
export async function backfillYahooAssetProfiles() {
  try {
    const pending = db.prepare(`
      SELECT a.id, a.asset_class, a.isin, l.ticker, l.exchange, l.currency, l.provider_symbol
      FROM cartera_assets a
      JOIN cartera_listings l ON l.asset_id = a.id AND l.is_primary = 1
      WHERE a.is_active = 1
        AND a.asset_class = 'stock'
        AND a.description_yahoo IS NULL
    `).all();

    if (pending.length === 0) return 0;

    let updatedCount = 0;
    for (const item of pending) {
      const yahooSym = resolveYahooSymbol(item);
      if (!yahooSym) continue;
      try {
        const profile = await getYahooAssetProfile(yahooSym);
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
        console.warn(`[backfillYahoo] No se pudo obtener perfil para ${yahooSym}:`, err?.message);
      }
    }
    return updatedCount;
  } catch (err) {
    console.error('[backfillYahoo] Error en backfill de perfiles:', err?.message);
    return 0;
  }
}

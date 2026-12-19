import { db } from '../db.js';
import { getMarketPriceHistory, getLatestHistoryMeta, upsertMarketPriceHistory } from '../marketDb.js';
import { todayISO, isValidDate } from '../utils/validation.js';
import { resolveDateRange } from './carteraCapital.js';
import { addDaysIso, getLatestExpectedTradingDate, resolveBenchmark } from './carteraPerformance.js';
import {
  resolveYahooSymbol,
  getYahooCandidateSymbols,
  isUcitsIsin,
  searchYahooSymbolByIsin,
  getHistoricalCloses
} from './marketData/yahooFinance.js';

export const CORRELATION_WINDOWS = ['3m', '6m', 'YTD', '1a', '2a', '3a', '5a', '7a', '10a', 'DTD'];
export const CORRELATION_FREQUENCIES = ['daily', 'weekly', 'monthly'];
const MONTHLY_DISALLOWED_WINDOWS = new Set(['3m', '6m', 'YTD']);

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function isoWeekKey(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${pad2(weekNo)}`;
}

function isWeekdayIso(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow !== 0 && dow !== 6;
}

export function resolveCorrelationWindow(windowKey = '6m') {
  const clean = String(windowKey || '6m').trim();
  return CORRELATION_WINDOWS.includes(clean) ? clean : '6m';
}

export function isMonthlyAllowed(windowKey = '6m') {
  return !MONTHLY_DISALLOWED_WINDOWS.has(resolveCorrelationWindow(windowKey));
}

export function recommendedFrequencyForWindow(windowKey = '6m') {
  const w = resolveCorrelationWindow(windowKey);
  if (w === '3m') return 'daily';
  if (w === '6m' || w === 'YTD' || w === '1a' || w === '2a' || w === '3a') return 'weekly';
  return 'monthly';
}

export function resolveCorrelationFrequency(frequency = 'auto', windowKey = '6m') {
  const w = resolveCorrelationWindow(windowKey);
  const recommended = recommendedFrequencyForWindow(w);
  const monthlyAllowed = isMonthlyAllowed(w);
  const clean = String(frequency || 'auto').trim().toLowerCase();

  if (clean === 'auto' || !CORRELATION_FREQUENCIES.includes(clean)) {
    return recommended;
  }
  if (clean === 'monthly' && !monthlyAllowed) {
    return recommended;
  }
  return clean;
}

export function minObsForFrequency(frequency = 'weekly') {
  return frequency === 'daily' ? 15 : 10;
}

/**
 * Extracts observed period returns WITHOUT forward-fill.
 * - daily: consecutive real closes, keyed by 'YYYY-MM-DD'
 * - weekly: last real close of each ISO week, keyed by 'YYYY-Www'
 * - monthly: last real close of each month, keyed by 'YYYY-MM'
 *
 * Only returns whose observation date falls within [from, to] are included.
 *
 * @param {Array<{ date: string, close: number }>} points
 * @param {'daily'|'weekly'|'monthly'} frequency
 * @param {string} from
 * @param {string} to
 * @returns {Map<string, number>}
 */
export function computeObservedReturns(points, frequency, from, to) {
  const result = new Map();
  if (!Array.isArray(points) || points.length < 2) return result;

  // Deduplicate by date (keep last) and filter valid positive closes <= to
  const byDate = new Map();
  for (const pt of points) {
    if (!pt || typeof pt.date !== 'string' || !isValidDate(pt.date)) continue;
    if (to && pt.date > to) continue;
    const close = Number(pt.close);
    if (!Number.isFinite(close) || close <= 0) continue;
    byDate.set(pt.date, close);
  }

  const sortedDates = [...byDate.keys()].sort();
  if (sortedDates.length < 2) return result;

  if (frequency === 'daily') {
    for (let i = 1; i < sortedDates.length; i++) {
      const d = sortedDates[i];
      const prev = byDate.get(sortedDates[i - 1]);
      const curr = byDate.get(d);
      if (from && d < from) continue;
      if (to && d > to) continue;
      if (prev > 0 && curr > 0) {
        result.set(d, (curr / prev) - 1);
      }
    }
    return result;
  }

  // Group into ISO week or calendar month buckets keeping the LAST real close of each bucket
  const bucketFn = frequency === 'monthly'
    ? (d) => d.slice(0, 7)
    : isoWeekKey;

  const buckets = new Map();
  for (const d of sortedDates) {
    const key = bucketFn(d);
    buckets.set(key, { key, date: d, close: byDate.get(d) });
  }

  const ordered = [...buckets.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1];
    const curr = ordered[i];
    if (from && curr.date < from) continue;
    if (to && curr.date > to) continue;
    if (prev.close > 0 && curr.close > 0) {
      result.set(curr.key, (curr.close / prev.close) - 1);
    }
  }
  return result;
}

/**
 * Pure pairwise Pearson correlation on the exact intersection of observed period keys.
 * Never forward-fills missing periods.
 *
 * @param {Map<string, number>} mapA
 * @param {Map<string, number>} mapB
 * @param {number} minObs
 * @returns {{ r: number | null, n: number }}
 */
export function computePairwisePearson(mapA, mapB, minObs = 10) {
  if (!mapA || !mapB) return { r: null, n: 0 };

  const xs = [];
  const ys = [];
  const [smaller, larger] = mapA.size <= mapB.size ? [mapA, mapB] : [mapB, mapA];
  const swapped = mapA.size > mapB.size;

  for (const [key, val1] of smaller.entries()) {
    if (!larger.has(key)) continue;
    const val2 = larger.get(key);
    xs.push(swapped ? val2 : val1);
    ys.push(swapped ? val1 : val2);
  }

  const n = xs.length;
  if (n < minObs) return { r: null, n };

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sumXX += dx * dx;
    sumYY += dy * dy;
    sumXY += dx * dy;
  }

  if (sumXX <= 1e-14 || sumYY <= 1e-14) {
    return { r: null, n };
  }

  const rawR = sumXY / Math.sqrt(sumXX * sumYY);
  const clamped = Math.max(-1, Math.min(1, rawR));
  return { r: Number(clamped.toFixed(4)), n };
}

/**
 * Builds a synthetic weighted index series for a strategic block using ONLY real business days
 * (Mon-Fri) where constituents have real observed closes, without forward-fill.
 *
 * @param {Array<{ symbol: string, weightVal: number }>} constituents
 * @param {Map<string, Array<{ date: string, close: number }>>} priceHistoryBySymbol
 * @param {string} fromDate
 * @param {string} toDate
 * @returns {Array<{ date: string, close: number }>}
 */
export function buildWeightedBlockSeries(constituents, priceHistoryBySymbol, fromDate, toDate) {
  if (!Array.isArray(constituents) || constituents.length === 0) return [];

  const totalW = constituents.reduce((acc, c) => acc + (c.weightVal > 0 ? c.weightVal : 0), 0);
  const normalized = constituents
    .filter((c) => c.symbol)
    .map((c) => ({
      symbol: String(c.symbol).toUpperCase(),
      weight: totalW > 0 ? (c.weightVal > 0 ? c.weightVal : 0) / totalW : 1 / constituents.length
    }))
    .filter((c) => c.weight > 0);

  if (normalized.length === 0) return [];

  // Map symbol -> Map<date, close> for Mon-Fri real closes within [fromDate, toDate]
  const closeMaps = new Map();
  const allDatesSet = new Set();

  for (const c of normalized) {
    const pts = priceHistoryBySymbol.get(c.symbol) || [];
    const m = new Map();
    for (const pt of pts) {
      if (!pt || !isValidDate(pt.date)) continue;
      if (fromDate && pt.date < fromDate) continue;
      if (toDate && pt.date > toDate) continue;
      if (!isWeekdayIso(pt.date)) continue;
      const val = Number(pt.close);
      if (!Number.isFinite(val) || val <= 0) continue;
      m.set(pt.date, val);
      allDatesSet.add(pt.date);
    }
    closeMaps.set(c.symbol, m);
  }

  const sortedDates = [...allDatesSet].sort();
  if (sortedDates.length === 0) return [];

  const lastCloseBySymbol = new Map();
  let indexVal = 100;
  let initialized = false;
  const series = [];

  for (const d of sortedDates) {
    let weightedRet = 0;
    let activeWeight = 0;
    let anyObservedToday = false;

    for (const c of normalized) {
      const m = closeMaps.get(c.symbol);
      if (!m || !m.has(d)) continue;
      anyObservedToday = true;
      const curr = m.get(d);
      const prev = lastCloseBySymbol.get(c.symbol);
      if (prev !== undefined && prev > 0) {
        weightedRet += c.weight * ((curr / prev) - 1);
        activeWeight += c.weight;
      }
      lastCloseBySymbol.set(c.symbol, curr);
    }

    if (!anyObservedToday) continue;

    if (!initialized) {
      initialized = true;
      series.push({ date: d, close: indexVal });
    } else if (activeWeight > 0) {
      const periodRet = weightedRet / activeWeight;
      if (1 + periodRet > 0) {
        indexVal *= (1 + periodRet);
        series.push({ date: d, close: indexVal });
      }
    }
  }

  return series;
}

/**
 * Pure correlation matrix assembly, top correlated pairs and top diversifiers.
 * Top 3 lists exclude null cells and exclude the benchmark entity.
 */
export function computeCorrelationMatrix({
  entities = [],
  returnsById = new Map(),
  mode = 'assets',
  window = '6m',
  from = null,
  to = null,
  frequency = 'weekly',
  recommendedFrequency = 'weekly',
  monthlyAllowed = true,
  missingHistory = []
}) {
  const minObs = minObsForFrequency(frequency);
  const n = entities.length;
  const matrix = Array.from({ length: n }, () => new Array(n));
  const nonBenchPairs = [];

  for (let i = 0; i < n; i++) {
    const entI = entities[i];
    const mapI = returnsById.get(entI.id) || new Map();

    for (let j = i; j < n; j++) {
      if (i === j) {
        const obs = mapI.size;
        matrix[i][j] = { r: obs >= minObs ? 1 : null, n: obs };
      } else {
        const entJ = entities[j];
        const mapJ = returnsById.get(entJ.id) || new Map();
        const cell = computePairwisePearson(mapI, mapJ, minObs);
        matrix[i][j] = cell;
        matrix[j][i] = cell;

        if (cell.r !== null && !entI.is_benchmark && !entJ.is_benchmark) {
          nonBenchPairs.push({
            a_id: entI.id,
            b_id: entJ.id,
            a_label: entI.label,
            b_label: entJ.label,
            r: cell.r,
            n: cell.n
          });
        }
      }
    }
  }

  const topCorrelated = [...nonBenchPairs]
    .sort((a, b) => b.r - a.r || b.n - a.n)
    .slice(0, 3);

  const topDiversifiers = [...nonBenchPairs]
    .sort((a, b) => a.r - b.r || b.n - a.n)
    .slice(0, 3);

  return {
    mode,
    window,
    from,
    to,
    frequency,
    recommended_frequency: recommendedFrequency,
    monthly_allowed: monthlyAllowed,
    min_obs: minObs,
    entities,
    matrix,
    top_correlated: topCorrelated,
    top_diversifiers: topDiversifiers,
    missing_history: missingHistory
  };
}

// Helper: picks the best primary listing for an asset (prefer open position listing, then is_primary, then provider_symbol/USD, then id ASC).
function pickPrimaryListing(listings, openListingValueMap = new Map()) {
  if (!Array.isArray(listings) || listings.length === 0) return null;
  return [...listings].sort((a, b) => {
    const openA = openListingValueMap.get(a.id) ?? -1;
    const openB = openListingValueMap.get(b.id) ?? -1;
    if (openA !== openB) return openB - openA;
    const priA = a.is_primary ? 1 : 0;
    const priB = b.is_primary ? 1 : 0;
    if (priA !== priB) return priB - priA;
    const provA = a.provider_symbol ? 1 : 0;
    const provB = b.provider_symbol ? 1 : 0;
    if (provA !== provB) return provB - provA;
    const usdA = String(a.currency || '').toUpperCase() === 'USD' ? 1 : 0;
    const usdB = String(b.currency || '').toUpperCase() === 'USD' ? 1 : 0;
    if (usdA !== usdB) return usdB - usdA;
    return a.id - b.id;
  })[0];
}

// Resolves target asset IDs from explicit assetIds, setId, or watchlistId.
function resolveExplicitAssetIds({ assetIds = null, setId = null, watchlistId = null }) {
  if (Array.isArray(assetIds) && assetIds.length > 0) {
    return [...new Set(assetIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  }
  if (setId !== null && setId !== undefined && Number.isInteger(Number(setId)) && Number(setId) > 0) {
    const row = db.prepare('SELECT asset_ids_json FROM cartera_correlation_sets WHERE id = ?').get(Number(setId));
    if (row) {
      try {
        const parsed = JSON.parse(row.asset_ids_json || '[]');
        if (Array.isArray(parsed)) {
          return [...new Set(parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
        }
      } catch {
        return [];
      }
    }
    return [];
  }
  if (watchlistId !== null && watchlistId !== undefined && Number.isInteger(Number(watchlistId)) && Number(watchlistId) > 0) {
    const rows = db.prepare(`
      SELECT asset_id FROM cartera_watchlist_items
      WHERE watchlist_id = ?
      ORDER BY added_at ASC, asset_id ASC
    `).all(Number(watchlistId));
    return [...new Set(rows.map((r) => Number(r.asset_id)).filter((id) => Number.isInteger(id) && id > 0))];
  }
  return null;
}

// Loads all listings indexed by asset_id
function loadListingsByAssetId() {
  const rows = db.prepare(`
    SELECT l.id, l.asset_id, l.ticker, l.exchange, l.currency, l.provider_symbol, l.is_primary, a.asset_class, a.isin
    FROM cartera_listings l
    JOIN cartera_assets a ON a.id = l.asset_id
    ORDER BY l.is_primary DESC, l.id ASC
  `).all();
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.asset_id)) map.set(r.asset_id, []);
    map.get(r.asset_id).push(r);
  }
  return map;
}

/**
 * Loads portfolio correlation matrix from local DB + market_price_history.
 * Makes ZERO external network calls.
 */
export function loadPortfolioCorrelations({
  portfolio,
  mode = 'blocks',
  window = '6m',
  frequency = 'auto',
  benchmarkId = 'SP500',
  includeBenchmark = true,
  accountId = null,
  categoryId = null,
  assetIds = null,
  watchlistId = null,
  setId = null,
  today = todayISO()
} = {}) {
  const cleanMode = mode === 'assets' ? 'assets' : 'blocks';
  const cleanWindow = resolveCorrelationWindow(window);
  const { from, to } = resolveDateRange(cleanWindow, today);
  const recommendedFrequency = recommendedFrequencyForWindow(cleanWindow);
  const monthlyAllowed = isMonthlyAllowed(cleanWindow);
  const effectiveFrequency = resolveCorrelationFrequency(frequency, cleanWindow);
  const minObs = minObsForFrequency(effectiveFrequency);
  const historyFrom = addDaysIso(from, -45);
  const minDateThreshold = addDaysIso(from, 14);
  const benchmark = resolveBenchmark(benchmarkId);

  const categories = db.prepare(`
    SELECT id, name, color, parent_id, role_group, sort_order
    FROM cartera_categories
    ORDER BY sort_order ASC, name COLLATE NOCASE ASC
  `).all();
  const catById = new Map(categories.map((c) => [c.id, c]));

  let categoryIdsSet = null;
  if (categoryId !== null && Number.isFinite(Number(categoryId))) {
    const cid = Number(categoryId);
    categoryIdsSet = new Set([cid]);
    for (const c of categories) {
      if (c.parent_id === cid) categoryIdsSet.add(c.id);
    }
  }

  // Filter open own holdings from portfolio.rows
  const openRows = (portfolio?.rows || []).filter((r) => {
    if (categoryIdsSet && !categoryIdsSet.has(r.category_id)) return false;
    if (accountId !== null && Number.isFinite(Number(accountId))) {
      const aid = Number(accountId);
      return (r.positions || []).some((p) => p.account_id === aid);
    }
    return true;
  });

  // Map open listing values for primary listing selection
  const openListingValueMap = new Map();
  const openRowByAssetId = new Map();
  let totalOpenVal = 0;
  for (const r of openRows) {
    openRowByAssetId.set(r.asset_id, r);
    const val = Number(r.value_base || 0);
    if (val > 0) totalOpenVal += val;
    for (const p of r.positions || []) {
      if (accountId !== null && Number.isFinite(Number(accountId)) && p.account_id !== Number(accountId)) continue;
      const prev = openListingValueMap.get(p.listing_id) || 0;
      openListingValueMap.set(p.listing_id, prev + (Number(p.value_base || 0) > 0 ? Number(p.value_base) : 1));
    }
  }

  const listingsByAsset = loadListingsByAssetId();
  const entities = [];
  const returnsById = new Map();
  const missingHistory = [];
  const missingKeySet = new Set();

  const recordMissing = (item) => {
    const key = `${item.asset_id || 'x'}:${item.symbol || item.label}`;
    if (missingKeySet.has(key)) return;
    missingKeySet.add(key);
    missingHistory.push(item);
  };

  if (cleanMode === 'assets') {
    const explicitIds = resolveExplicitAssetIds({ assetIds, setId, watchlistId });
    let targetAssets = [];

    if (explicitIds !== null) {
      if (explicitIds.length > 0) {
        const placeholders = explicitIds.map(() => '?').join(', ');
        const dbAssets = db.prepare(`
          SELECT a.id, a.name, a.asset_class, a.category_id, c.name AS category_name
          FROM cartera_assets a
          LEFT JOIN cartera_categories c ON c.id = a.category_id
          WHERE a.id IN (${placeholders})
        `).all(...explicitIds);
        const byId = new Map(dbAssets.map((a) => [a.id, a]));
        // Preserve requested order
        targetAssets = explicitIds
          .map((id) => byId.get(id))
          .filter(Boolean);
      }
    } else {
      // Default: ALL open own positions sorted by weight descending (NO cap of 10)
      const sortedOpen = [...openRows].sort((a, b) => (b.value_base ?? -1) - (a.value_base ?? -1));
      targetAssets = sortedOpen.map((r) => ({
        id: r.asset_id,
        ticker: r.ticker,
        name: r.name,
        asset_class: r.asset_class,
        category_id: r.category_id,
        category_name: r.category_name || catById.get(r.category_id)?.name || null
      }));
    }

    // Resolve Yahoo symbol for each target asset
    const assetPlans = targetAssets.map((asset) => {
      const listings = listingsByAsset.get(asset.id) || [];
      const primary = pickPrimaryListing(listings, openListingValueMap);
      const symbol = primary ? resolveYahooSymbol(primary) : null;
      const upperSymbol = symbol ? symbol.toUpperCase() : null;
      const ticker = asset.ticker || primary?.ticker || asset.name;
      const openRow = openRowByAssetId.get(asset.id);
      const weightPct = openRow && totalOpenVal > 0 && openRow.value_base > 0
        ? Number(((openRow.value_base / totalOpenVal) * 100).toFixed(2))
        : null;
      return { asset: { ...asset, ticker }, symbol: upperSymbol, weightPct };
    });

    const symbolsToLoad = assetPlans.map((p) => p.symbol).filter(Boolean);
    if (includeBenchmark && benchmark.symbol) {
      symbolsToLoad.push(benchmark.symbol.toUpperCase());
    }

    const historyMap = getMarketPriceHistory(symbolsToLoad, historyFrom, to);

    for (const plan of assetPlans) {
      const pts = plan.symbol ? (historyMap.get(plan.symbol) || []) : [];
      const rets = computeObservedReturns(pts, effectiveFrequency, from, to);
      const entityId = `asset:${plan.asset.id}`;
      returnsById.set(entityId, rets);

      entities.push({
        id: entityId,
        asset_id: plan.asset.id,
        label: plan.asset.ticker,
        full_name: plan.asset.name || plan.asset.ticker,
        subtitle: plan.asset.category_name || plan.asset.asset_class || '',
        weight_pct: plan.weightPct,
        is_benchmark: false,
        symbol: plan.symbol,
        obs_count: rets.size
      });

      const meta = plan.symbol ? getLatestHistoryMeta(plan.symbol) : null;
      const needsBackfill = !meta || meta.min_date > minDateThreshold || rets.size < minObs;
      if (needsBackfill) {
        recordMissing({
          asset_id: plan.asset.id,
          label: plan.asset.ticker,
          symbol: plan.symbol,
          min_date: meta?.min_date || null,
          obs_count: rets.size
        });
      }
    }

    if (includeBenchmark && benchmark.symbol) {
      const benchSym = benchmark.symbol.toUpperCase();
      const pts = historyMap.get(benchSym) || [];
      const rets = computeObservedReturns(pts, effectiveFrequency, from, to);
      const entityId = `benchmark:${benchmark.id}`;
      returnsById.set(entityId, rets);

      entities.push({
        id: entityId,
        label: benchmark.label,
        full_name: `${benchmark.label} (${benchSym})`,
        subtitle: 'Benchmark',
        weight_pct: null,
        is_benchmark: true,
        symbol: benchSym,
        obs_count: rets.size
      });

      const meta = getLatestHistoryMeta(benchSym);
      if (!meta || meta.min_date > minDateThreshold || rets.size < minObs) {
        recordMissing({
          label: benchmark.label,
          symbol: benchSym,
          min_date: meta?.min_date || null,
          obs_count: rets.size
        });
      }
    }
  } else {
    // mode === 'blocks': group open own positions by parent strategic block
    const blockBuckets = new Map();
    const symbolsToLoad = new Set();

    for (const r of openRows) {
      const cat = r.category_id ? catById.get(r.category_id) : null;
      const rootCat = cat?.parent_id ? (catById.get(cat.parent_id) || cat) : cat;
      const blockKey = rootCat ? `cat:${rootCat.id}` : 'unclassified';
      const blockLabel = rootCat ? rootCat.name : 'Sin clasificar';
      const blockColor = rootCat?.color || '#64748b';

      const listings = listingsByAsset.get(r.asset_id) || [];
      const primary = pickPrimaryListing(listings, openListingValueMap);
      const symbol = primary ? resolveYahooSymbol(primary) : null;
      const upperSymbol = symbol ? symbol.toUpperCase() : null;
      if (upperSymbol) symbolsToLoad.add(upperSymbol);

      if (!blockBuckets.has(blockKey)) {
        blockBuckets.set(blockKey, {
          key: blockKey,
          category_id: rootCat?.id ?? null,
          label: blockLabel,
          color: blockColor,
          totalVal: 0,
          constituents: []
        });
      }
      const bucket = blockBuckets.get(blockKey);
      const val = Number(r.value_base || 0) > 0 ? Number(r.value_base) : (Number(r.cost_base || 0) > 0 ? Number(r.cost_base) : 1);
      bucket.totalVal += val;
      bucket.constituents.push({
        asset_id: r.asset_id,
        ticker: r.ticker,
        symbol: upperSymbol,
        weightVal: val
      });
    }

    if (includeBenchmark && benchmark.symbol) {
      symbolsToLoad.add(benchmark.symbol.toUpperCase());
    }

    const historyMap = getMarketPriceHistory([...symbolsToLoad], historyFrom, to);
    const orderedBlocks = [...blockBuckets.values()].sort((a, b) => b.totalVal - a.totalVal);

    for (const block of orderedBlocks) {
      const blockSeries = buildWeightedBlockSeries(block.constituents, historyMap, historyFrom, to);
      const rets = computeObservedReturns(blockSeries, effectiveFrequency, from, to);
      const entityId = `block:${block.category_id ?? 'unclassified'}`;
      returnsById.set(entityId, rets);

      const weightPct = totalOpenVal > 0
        ? Number(((block.totalVal / totalOpenVal) * 100).toFixed(2))
        : null;
      const count = block.constituents.length;
      entities.push({
        id: entityId,
        category_id: block.category_id,
        label: block.label,
        full_name: block.label,
        subtitle: `${count} activo${count === 1 ? '' : 's'}`,
        weight_pct: weightPct,
        is_benchmark: false,
        symbol: block.constituents.map((c) => c.symbol).filter(Boolean).join(', '),
        obs_count: rets.size
      });

      for (const c of block.constituents) {
        const meta = c.symbol ? getLatestHistoryMeta(c.symbol) : null;
        if (!meta || meta.min_date > minDateThreshold) {
          recordMissing({
            asset_id: c.asset_id,
            label: c.ticker,
            symbol: c.symbol,
            min_date: meta?.min_date || null,
            obs_count: rets.size
          });
        }
      }
    }

    if (includeBenchmark && benchmark.symbol) {
      const benchSym = benchmark.symbol.toUpperCase();
      const pts = historyMap.get(benchSym) || [];
      const rets = computeObservedReturns(pts, effectiveFrequency, from, to);
      const entityId = `benchmark:${benchmark.id}`;
      returnsById.set(entityId, rets);

      entities.push({
        id: entityId,
        label: benchmark.label,
        full_name: `${benchmark.label} (${benchSym})`,
        subtitle: 'Benchmark',
        weight_pct: null,
        is_benchmark: true,
        symbol: benchSym,
        obs_count: rets.size
      });

      const meta = getLatestHistoryMeta(benchSym);
      if (!meta || meta.min_date > minDateThreshold || rets.size < minObs) {
        recordMissing({
          label: benchmark.label,
          symbol: benchSym,
          min_date: meta?.min_date || null,
          obs_count: rets.size
        });
      }
    }
  }

  return computeCorrelationMatrix({
    entities,
    returnsById,
    mode: cleanMode,
    window: cleanWindow,
    from,
    to,
    frequency: effectiveFrequency,
    recommendedFrequency,
    monthlyAllowed,
    missingHistory
  });
}

/**
 * On-demand backward backfill + forward delta sync for correlation windows.
 * Sends ONLY public symbols and calendar date bounds to Yahoo Finance.
 * Reuses the E7 UCITS Ireland resolver & provider_symbol persistence.
 */
export async function syncCorrelationHistory({
  assetIds = null,
  watchlistId = null,
  setId = null,
  window = '1a',
  benchmarkId = 'SP500',
  force = false,
  today = todayISO(),
  fetchHistoryFn = getHistoricalCloses,
  searchByIsinFn = searchYahooSymbolByIsin
} = {}) {
  const cleanWindow = resolveCorrelationWindow(window);
  const { from } = resolveDateRange(cleanWindow, today);
  const neededFrom = addDaysIso(from, -45);
  const minDateThreshold = addDaysIso(from, 14);
  const latestExpected = getLatestExpectedTradingDate(today);
  const benchmark = resolveBenchmark(benchmarkId);

  const explicitIds = resolveExplicitAssetIds({ assetIds, setId, watchlistId });
  const listingsByAsset = loadListingsByAssetId();

  let targetListings = [];
  if (explicitIds !== null) {
    for (const aid of explicitIds) {
      const listings = listingsByAsset.get(aid) || [];
      const primary = pickPrimaryListing(listings);
      if (primary) targetListings.push(primary);
    }
  } else {
    // All listings with trades (same scope as open/traded portfolio)
    targetListings = db.prepare(`
      SELECT DISTINCT l.id, l.asset_id, l.ticker, l.exchange, l.currency, l.provider_symbol, a.asset_class, a.isin
      FROM cartera_trades t
      JOIN cartera_listings l ON l.id = t.listing_id
      JOIN cartera_assets a ON a.id = l.asset_id
    `).all();
  }

  const listingsBySymbol = new Map();
  const publicSymbols = new Set();
  for (const l of targetListings) {
    const sym = resolveYahooSymbol(l);
    if (sym) {
      const upper = sym.toUpperCase();
      publicSymbols.add(upper);
      if (!listingsBySymbol.has(upper)) listingsBySymbol.set(upper, []);
      listingsBySymbol.get(upper).push(l);
    }
  }
  if (benchmark.symbol) {
    publicSymbols.add(benchmark.symbol.toUpperCase());
  }

  const synced = [];
  const skipped = [];
  const failed = [];
  let pointsSaved = 0;

  const period2Today = addDaysIso(today, 1);

  for (const symbol of publicSymbols) {
    const meta = getLatestHistoryMeta(symbol);
    const segments = [];

    if (!meta) {
      segments.push({ kind: 'full', period1: neededFrom, period2: period2Today });
    } else {
      // Backward backfill ONLY for the missing earlier range [neededFrom .. min_date - 1]
      if (meta.min_date > minDateThreshold) {
        const backEnd = addDaysIso(meta.min_date, -1);
        if (neededFrom <= backEnd) {
          segments.push({ kind: 'backfill', period1: neededFrom, period2: backEnd });
        }
      }
      // Forward delta if stale or forced
      const alreadyCurrent = meta.max_date >= latestExpected;
      const fetchedToday = meta.last_fetched_at && meta.last_fetched_at.slice(0, 10) >= today;
      if (force || (!alreadyCurrent && !fetchedToday)) {
        const fwdStart = addDaysIso(meta.max_date, 1);
        if (fwdStart <= today) {
          segments.push({ kind: 'delta', period1: fwdStart, period2: period2Today });
        }
      }
    }

    if (segments.length === 0) {
      skipped.push(symbol);
      continue;
    }

    const associatedListings = listingsBySymbol.get(symbol) || [];
    const candidateSymbols = [symbol];
    for (const l of associatedListings) {
      for (const cand of getYahooCandidateSymbols(l)) {
        if (!candidateSymbols.includes(cand)) candidateSymbols.push(cand);
      }
    }

    let resolvedSym = null;
    let totalSavedForSym = 0;
    let anySuccess = false;
    let lastError = null;
    const syncedRanges = [];

    for (const seg of segments) {
      const tried = new Set();
      let segSym = null;
      let segPts = null;

      const listToTry = resolvedSym ? [resolvedSym] : candidateSymbols;
      for (const cand of listToTry) {
        tried.add(cand);
        try {
          const res = await fetchHistoryFn(cand, seg.period1, seg.period2);
          const pts = Array.isArray(res?.points) ? res.points : [];
          if (pts.length > 0 || listToTry.length === 1) {
            segSym = cand;
            segPts = pts;
            break;
          }
        } catch (err) {
          lastError = err;
        }
      }

      if (segSym === null && !resolvedSym) {
        const ucitsListing = associatedListings.find((l) => isUcitsIsin(l.isin));
        if (ucitsListing) {
          const searchedSym = await searchByIsinFn(ucitsListing.isin, ucitsListing.currency || null);
          if (searchedSym && !tried.has(searchedSym)) {
            try {
              const res = await fetchHistoryFn(searchedSym, seg.period1, seg.period2);
              const pts = Array.isArray(res?.points) ? res.points : [];
              if (pts.length > 0) {
                segSym = searchedSym;
                segPts = pts;
              }
            } catch (err) {
              lastError = err;
            }
          }
        }
      }

      if (segSym !== null) {
        resolvedSym = segSym;
        anySuccess = true;
        const saved = upsertMarketPriceHistory(segSym, segPts || [], 'yahoo');
        totalSavedForSym += saved;
        pointsSaved += saved;
        syncedRanges.push({ kind: seg.kind, from: seg.period1, to: seg.period2, points: saved });
      }
    }

    if (anySuccess && resolvedSym) {
      if (associatedListings.length > 0) {
        for (const l of associatedListings) {
          const curProv = String(l.provider_symbol || '').trim().toUpperCase();
          if (resolvedSym !== curProv) {
            db.prepare('UPDATE cartera_listings SET provider_symbol = ? WHERE id = ?').run(resolvedSym, l.id);
          }
        }
      }
      synced.push({ symbol: resolvedSym, points: totalSavedForSym, segments: syncedRanges });
    } else {
      failed.push({ symbol, error: lastError?.message || 'Error al sincronizar histórico' });
    }
  }

  return {
    window: cleanWindow,
    from,
    needed_from: neededFrom,
    benchmark,
    synced_symbols: synced,
    skipped_symbols: skipped,
    failed_symbols: failed,
    points_saved: pointsSaved,
    last_sync_at: new Date().toISOString()
  };
}

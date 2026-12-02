import { db } from '../db.js';
import { getMarketPriceHistory, getLatestHistoryMeta, upsertMarketPriceHistory } from '../marketDb.js';
import { dec, isZero, toNumber, roundMoney } from '../utils/decimal.js';
import { todayISO, isValidDate } from '../utils/validation.js';
import { toBase } from './fx.js';
import { TRADE_RANGE_KEYS, resolveDateRange } from './carteraCapital.js';
import {
  resolveYahooSymbol,
  getYahooCandidateSymbols,
  isUcitsIsin,
  searchYahooSymbolByIsin,
  getHistoricalCloses
} from './marketData/yahooFinance.js';

export const GRANULARITY_MODES = ['auto', 'daily', 'weekly', 'monthly'];
export const PEAK_MODES = ['window', 'all_time'];

export const PERFORMANCE_BENCHMARKS = [
  { id: 'NONE', label: 'Sin benchmark', symbol: null },
  { id: 'SP500', label: 'S&P 500', symbol: '^GSPC' },
  { id: 'NASDAQ', label: 'Nasdaq', symbol: '^IXIC' },
  { id: 'RUSSELL', label: 'Russell 2000', symbol: '^RUT' },
  { id: 'VWRA', label: 'VWRA (All-World)', symbol: 'VWRA.L' },
  { id: 'BTC', label: 'Bitcoin', symbol: 'BTC-USD' },
  { id: 'DAX', label: 'DAX', symbol: '^GDAXI' },
  { id: 'N225', label: 'Nikkei 225', symbol: '^N225' },
  { id: 'HSI', label: 'Hang Seng', symbol: '^HSI' }
];

const BENCHMARKS_BY_ID = new Map(PERFORMANCE_BENCHMARKS.map((b) => [b.id, b]));

export function resolveBenchmark(id = 'SP500') {
  const key = String(id || 'SP500').trim().toUpperCase();
  return BENCHMARKS_BY_ID.get(key) || BENCHMARKS_BY_ID.get('SP500');
}

export function resolveGranularity(mode = 'auto') {
  const clean = String(mode || 'auto').trim().toLowerCase();
  return GRANULARITY_MODES.includes(clean) ? clean : 'auto';
}

export function resolvePeakMode(mode = 'window') {
  const clean = String(mode || 'window').trim().toLowerCase();
  return PEAK_MODES.includes(clean) ? clean : 'window';
}

function diffCalendarDays(fromIso, toIso) {
  if (!fromIso || !toIso) return 0;
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatUtcDate(dt) {
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatUtcDate(dt);
}

export function getLatestExpectedTradingDate(today = todayISO()) {
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=Sun, 6=Sat
  if (dow === 6) return addDaysIso(today, -1);
  if (dow === 0) return addDaysIso(today, -2);
  return today;
}

export function generateDailyDates(fromDate, toDate) {
  if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) return [];
  const [y, m, d] = fromDate.split('-').map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d));
  const result = [];
  while (true) {
    const iso = formatUtcDate(cur);
    if (iso > toDate) break;
    result.push(iso);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return result;
}

// ISO week key ('YYYY-Www') for weekly downsampling.
function isoWeekKey(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${pad2(weekNo)}`;
}

// Downsamples a pre-computed daily performance series without ever altering daily TWR math.
// Preserves the minimum (worst floor) of dd_pct and bench_dd_pct inside each weekly/monthly bucket.
export function downsamplePerformanceSeries(dailyPoints, granularity = 'auto', _range = 'Todo') {
  const requested = resolveGranularity(granularity);
  const effective = requested === 'auto'
    ? (Array.isArray(dailyPoints) && dailyPoints.length > 400 ? 'weekly' : 'daily')
    : requested;

  if (!Array.isArray(dailyPoints) || dailyPoints.length === 0) {
    return { effective_granularity: effective, points: [] };
  }
  if (effective === 'daily' || dailyPoints.length <= 2) {
    return { effective_granularity: effective, points: dailyPoints };
  }

  const keyFn = effective === 'monthly'
    ? (d) => d.slice(0, 7)
    : isoWeekKey;

  const buckets = new Map();
  for (const pt of dailyPoints) {
    const key = keyFn(pt.date);
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        last: pt,
        minDd: typeof pt.dd_pct === 'number' ? pt.dd_pct : null,
        minBenchDd: typeof pt.bench_dd_pct === 'number' ? pt.bench_dd_pct : null
      });
    } else {
      existing.last = pt;
      if (typeof pt.dd_pct === 'number') {
        existing.minDd = existing.minDd === null ? pt.dd_pct : Math.min(existing.minDd, pt.dd_pct);
      }
      if (typeof pt.bench_dd_pct === 'number') {
        existing.minBenchDd = existing.minBenchDd === null ? pt.bench_dd_pct : Math.min(existing.minBenchDd, pt.bench_dd_pct);
      }
    }
  }

  const sampled = [...buckets.values()].map((b) => {
    const hasDdOverride = b.minDd !== null && 'dd_pct' in b.last && b.minDd !== b.last.dd_pct;
    const hasBenchOverride = b.minBenchDd !== null && 'bench_dd_pct' in b.last && b.minBenchDd !== b.last.bench_dd_pct;
    if (!hasDdOverride && !hasBenchOverride) return b.last;
    const pt = { ...b.last };
    if (hasDdOverride) pt.dd_pct = b.minDd;
    if (hasBenchOverride) pt.bench_dd_pct = b.minBenchDd;
    return pt;
  });

  const firstPt = dailyPoints[0];
  const lastPt = dailyPoints[dailyPoints.length - 1];

  if (sampled[0]?.date !== firstPt.date) {
    sampled.unshift(firstPt);
  }
  if (sampled[sampled.length - 1]?.date !== lastPt.date) {
    sampled.push(lastPt);
  }

  return { effective_granularity: effective, points: sampled };
}

/**
 * Pure drawdown KPIs & episode detector.
 * MUST always run on the full daily rebased series BEFORE downsampling.
 */
export function computeDrawdowns(dailyPoints, { minThresholdPct = 2, benchCloseByDate = null } = {}) {
  const threshold = Number.isFinite(Number(minThresholdPct))
    ? Math.max(0, Math.min(50, Number(minThresholdPct)))
    : 2;

  if (!Array.isArray(dailyPoints) || dailyPoints.length === 0) {
    return {
      kpis: {
        current_dd_pct: null,
        current_days_since_peak: 0,
        current_peak_date: null,
        max_dd_pct: null,
        max_dd_date: null,
        bench_max_dd_pct: null,
        longest_underwater_days: 0,
        longest_underwater_status: null,
        longest_underwater_peak_date: null,
        longest_underwater_end_date: null,
        pct_days_underwater: 0,
        avg_recovery_days: null,
        episode_count: 0
      },
      episodes: []
    };
  }

  // Build benchmark lookup from explicit map and/or dailyPoints
  const pointBenchClose = new Map();
  const pointBenchPct = new Map();
  for (const pt of dailyPoints) {
    if (typeof pt.benchmark_close === 'number' && pt.benchmark_close > 0) {
      pointBenchClose.set(pt.date, pt.benchmark_close);
    }
    if (typeof pt.benchmark_pct === 'number') {
      pointBenchPct.set(pt.date, pt.benchmark_pct);
    }
  }

  const computeBenchmarkWindowReturn = (peakDate, troughDate) => {
    const pClose = benchCloseByDate?.get(peakDate) ?? pointBenchClose.get(peakDate) ?? null;
    const tClose = benchCloseByDate?.get(troughDate) ?? pointBenchClose.get(troughDate) ?? null;
    if (pClose !== null && tClose !== null && pClose > 0) {
      return Number((((tClose / pClose) - 1) * 100).toFixed(4));
    }
    const pPct = pointBenchPct.get(peakDate);
    const tPct = pointBenchPct.get(troughDate);
    if (pPct !== undefined && tPct !== undefined) {
      const denom = 1 + (pPct / 100);
      if (denom > 0) {
        return Number(((((1 + (tPct / 100)) / denom) - 1) * 100).toFixed(4));
      }
    }
    return null;
  };

  let maxDdPct = 0;
  let maxDdDate = null;
  let benchMaxDdPct = null;
  let underwaterDayCount = 0;

  const allEpisodes = [];
  let current = null;

  for (let i = 0; i < dailyPoints.length; i++) {
    const pt = dailyPoints[i];
    const dd = typeof pt.dd_pct === 'number' ? pt.dd_pct : 0;

    if (dd < maxDdPct) {
      maxDdPct = dd;
      maxDdDate = pt.date;
    }
    if (typeof pt.bench_dd_pct === 'number') {
      benchMaxDdPct = benchMaxDdPct === null ? pt.bench_dd_pct : Math.min(benchMaxDdPct, pt.bench_dd_pct);
    }

    const isUnderwater = dd < -0.001;
    if (isUnderwater) {
      underwaterDayCount += 1;
      if (!current) {
        const prevDate = i > 0 ? dailyPoints[i - 1].date : pt.date;
        current = {
          peak_date: pt.peak_date || prevDate,
          trough_date: pt.date,
          max_dd_pct: dd
        };
      } else if (dd < current.max_dd_pct) {
        current.max_dd_pct = dd;
        current.trough_date = pt.date;
      }
    } else if (current) {
      allEpisodes.push({
        peak_date: current.peak_date,
        trough_date: current.trough_date,
        recovery_date: pt.date,
        max_dd_pct: Number(current.max_dd_pct.toFixed(4)),
        benchmark_dd_pct: computeBenchmarkWindowReturn(current.peak_date, current.trough_date),
        days_to_trough: Math.max(1, diffCalendarDays(current.peak_date, current.trough_date)),
        days_underwater: Math.max(1, diffCalendarDays(current.peak_date, pt.date)),
        status: 'recovered'
      });
      current = null;
    }
  }

  const lastPt = dailyPoints[dailyPoints.length - 1];
  if (current) {
    allEpisodes.push({
      peak_date: current.peak_date,
      trough_date: current.trough_date,
      recovery_date: null,
      max_dd_pct: Number(current.max_dd_pct.toFixed(4)),
      benchmark_dd_pct: computeBenchmarkWindowReturn(current.peak_date, current.trough_date),
      days_to_trough: Math.max(1, diffCalendarDays(current.peak_date, current.trough_date)),
      days_underwater: Math.max(1, diffCalendarDays(current.peak_date, lastPt.date)),
      status: 'ongoing'
    });
  }

  // Longest underwater episode across all episodes in window
  let longest = null;
  for (const ep of allEpisodes) {
    if (!longest || ep.days_underwater > longest.days_underwater) {
      longest = ep;
    }
  }

  // Filter episodes by threshold and sort worst (most negative) first
  const filteredEpisodes = allEpisodes
    .filter((ep) => Math.abs(ep.max_dd_pct) >= threshold)
    .sort((a, b) => (
      a.max_dd_pct - b.max_dd_pct ||
      b.days_underwater - a.days_underwater ||
      a.peak_date.localeCompare(b.peak_date)
    ));

  const recoveredFiltered = filteredEpisodes.filter((ep) => ep.status === 'recovered');
  const avgRecoveryDays = recoveredFiltered.length > 0
    ? Number((recoveredFiltered.reduce((sum, ep) => sum + ep.days_underwater, 0) / recoveredFiltered.length).toFixed(1))
    : null;

  const currentDdPct = typeof lastPt.dd_pct === 'number' ? Number(lastPt.dd_pct.toFixed(4)) : 0;
  const currentPeakDate = lastPt.peak_date || lastPt.date;
  const currentDaysSincePeak = currentDdPct < -0.001
    ? (typeof lastPt.days_since_peak === 'number'
      ? Math.max(1, lastPt.days_since_peak)
      : Math.max(1, diffCalendarDays(currentPeakDate, lastPt.date)))
    : 0;

  return {
    kpis: {
      current_dd_pct: currentDdPct,
      current_days_since_peak: currentDaysSincePeak,
      current_peak_date: currentPeakDate,
      max_dd_pct: Number(maxDdPct.toFixed(4)),
      max_dd_date: maxDdPct < -0.001 ? maxDdDate : null,
      bench_max_dd_pct: benchMaxDdPct === null ? null : Number(benchMaxDdPct.toFixed(4)),
      longest_underwater_days: longest ? longest.days_underwater : 0,
      longest_underwater_status: longest ? longest.status : null,
      longest_underwater_peak_date: longest ? longest.peak_date : null,
      longest_underwater_end_date: longest ? (longest.recovery_date || lastPt.date) : null,
      pct_days_underwater: Number(((underwaterDayCount / dailyPoints.length) * 100).toFixed(1)),
      avg_recovery_days: avgRecoveryDays,
      episode_count: filteredEpisodes.length
    },
    episodes: filteredEpisodes
  };
}

// Binary search for latest item with item.date <= targetDate in an ascending sorted array.
function findLatestOnOrBefore(sortedPoints, targetDate) {
  if (!sortedPoints || sortedPoints.length === 0) return null;
  let lo = 0;
  let hi = sortedPoints.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sortedPoints[mid].date <= targetDate) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? sortedPoints[ans] : null;
}

function isExternalBrokerFlow(movement, brokerSet) {
  if (!brokerSet.has(Number(movement.account_id))) return false;
  if (movement.kind === 'opening' || movement.kind === 'adjustment') return true;
  if (movement.kind === 'transfer_in' || movement.kind === 'transfer_out') {
    const counterpartIsBroker =
      (movement.counterpart_account_id != null && brokerSet.has(Number(movement.counterpart_account_id))) ||
      movement.counterpart_account_type === 'broker' ||
      movement.counterpart_account_type === 'exchange';
    return !counterpartIsBroker;
  }
  return false;
}

/**
 * Pure daily performance & chained TWR engine.
 * Always computes daily portfolio valuation and chained TWR internally first,
 * then slices to the requested range, rebases TWR & benchmark to 0%, and downsamples for display.
 */
export function buildDailyPerformanceSeries({
  trades = [],
  brokerMovements = [],
  brokerAccountIds = [],
  priceHistoryBySymbol = new Map(),
  latestPricesByListing = new Map(),
  benchmarkPoints = [],
  fxHistory = [],
  base = 'USD',
  currentArsPerUsd = null,
  usdtRate = 1,
  range = '1a',
  granularity = 'auto',
  peakMode = 'window',
  minDdPct = 2,
  today = todayISO()
}) {
  const validRange = TRADE_RANGE_KEYS.includes(range) ? range : '1a';
  const requestedGranularity = resolveGranularity(granularity);
  const effectivePeakMode = resolvePeakMode(peakMode);
  const effectiveMinDdPct = Number.isFinite(Number(minDdPct))
    ? Math.max(0, Math.min(50, Number(minDdPct)))
    : 2;
  const brokerSet = new Set((brokerAccountIds || []).map(Number));

  // Filter events up to today
  const validTrades = (trades || [])
    .filter((t) => t && isValidDate(t.date) && t.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.id || 0) - (b.id || 0));

  const validMovements = (brokerMovements || [])
    .filter((m) => m && isValidDate(m.date) && m.date <= today && brokerSet.has(Number(m.account_id)))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.id || 0) - (b.id || 0));

  const hasExternalFlows = validMovements.some((m) => isExternalBrokerFlow(m, brokerSet));

  // Determine earliest inception date
  let simStart = null;
  if (validTrades.length > 0) simStart = validTrades[0].date;
  if (hasExternalFlows && validMovements.length > 0) {
    const firstFlow = validMovements.find((m) => isExternalBrokerFlow(m, brokerSet));
    if (firstFlow && (!simStart || firstFlow.date < simStart)) {
      simStart = firstFlow.date;
    }
  }

  if (!simStart) {
    const emptyDown = downsamplePerformanceSeries([], requestedGranularity, validRange);
    const emptyDd = computeDrawdowns([], { minThresholdPct: effectiveMinDdPct });
    return {
      range: validRange,
      from: null,
      to: today,
      granularity: requestedGranularity,
      effective_granularity: emptyDown.effective_granularity,
      series: [],
      metrics: {
        start_value: null,
        end_value: null,
        value_change: null,
        twr_pct: null,
        benchmark_pct: null,
        excess_pct: null,
        net_flows_range: 0,
        point_count: 0,
        daily_point_count: 0
      },
      drawdown: {
        peak_mode: effectivePeakMode,
        min_dd_pct: effectiveMinDdPct,
        kpis: emptyDd.kpis,
        episodes: emptyDd.episodes
      },
      coverage: {
        coverage_pct: 100,
        fallback_tickers: [],
        has_external_flows: hasExternalFlows,
        benchmark_points: 0
      }
    };
  }

  const resolved = resolveDateRange(validRange, today);
  let viewFrom = resolved.from && resolved.from > simStart ? resolved.from : simStart;
  if (viewFrom > today) viewFrom = today;

  // Group trades and movements by date
  const tradesByDate = new Map();
  const listingMeta = new Map();
  for (const t of validTrades) {
    if (!tradesByDate.has(t.date)) tradesByDate.set(t.date, []);
    tradesByDate.get(t.date).push(t);
    if (!listingMeta.has(t.listing_id)) {
      listingMeta.set(t.listing_id, {
        listing_id: t.listing_id,
        ticker: t.ticker || `#${t.listing_id}`,
        currency: t.currency || 'USD',
        yahoo_symbol: t.yahoo_symbol || resolveYahooSymbol(t)
      });
    }
  }

  const movementsByDate = new Map();
  for (const m of validMovements) {
    if (!movementsByDate.has(m.date)) movementsByDate.set(m.date, []);
    movementsByDate.get(m.date).push(m);
  }

  const sortedFx = [...(fxHistory || [])]
    .filter((r) => r && isValidDate(r.date) && Number.isFinite(Number(r.ars_per_usd)) && Number(r.ars_per_usd) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const sortedBench = [...(benchmarkPoints || [])]
    .filter((b) => b && isValidDate(b.date) && Number.isFinite(Number(b.close)) && Number(b.close) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const allDates = generateDailyDates(simStart, today);

  // Daily state
  const holdings = new Map(); // listing_id -> Big
  const costNativeByListing = new Map(); // listing_id -> Big (open cycle cost basis in listing currency)
  const lastTradePrice = new Map(); // listing_id -> { price, currency }
  const cash = { ARS: 0, USD: 0, USDT: 0 };

  let prevValueTwr = 0;
  let prevPositiveCashBase = 0;
  let cumIndex = 1;
  let cumRealizedPnlBase = 0;
  let totalHeldListingDays = 0;
  let historicalHeldListingDays = 0;
  const fallbackTickersSet = new Set();

  const dailyRecords = [];

  for (const d of allDates) {
    const fxRow = findLatestOnOrBefore(sortedFx, d);
    const rateOnDay = fxRow ? Number(fxRow.ars_per_usd) : currentArsPerUsd;
    const conv = (amount, currency) => toBase(amount, currency, base, rateOnDay, usdtRate);

    // 1. Apply trades on day d (strictly using big.js for quantities and cost basis)
    const dayTrades = tradesByDate.get(d) || [];
    let tradeNetInflowBase = 0;

    for (const t of dayTrades) {
      const qty = dec(t.quantity);
      const priceDec = dec(t.price || 0);
      const feeDec = dec(t.fee || 0);
      const currency = t.currency || 'USD';
      const prevQty = holdings.get(t.listing_id) || dec(0);
      const prevCost = costNativeByListing.get(t.listing_id) || dec(0);

      if (t.trade_type === 'buy') {
        const addedCost = qty.times(priceDec).plus(feeDec);
        holdings.set(t.listing_id, prevQty.plus(qty));
        costNativeByListing.set(t.listing_id, prevCost.plus(addedCost));
        const flowBase = conv(toNumber(addedCost), currency);
        if (flowBase !== null) tradeNetInflowBase += flowBase;
      } else {
        const sellQty = prevQty.gt(0) && qty.gt(prevQty) ? prevQty : qty;
        const costSold = prevQty.gt(0) ? prevCost.times(sellQty).div(prevQty) : dec(0);
        const proceeds = sellQty.times(priceDec).minus(feeDec);
        const realizedNative = proceeds.minus(costSold);
        const realizedBase = conv(toNumber(realizedNative), currency);
        if (realizedBase !== null) cumRealizedPnlBase += realizedBase;

        const nextQty = prevQty.minus(sellQty);
        const nextCost = prevCost.minus(costSold);
        if (nextQty.lte(0) || isZero(nextQty)) {
          holdings.delete(t.listing_id);
          costNativeByListing.delete(t.listing_id);
        } else {
          holdings.set(t.listing_id, nextQty);
          costNativeByListing.set(t.listing_id, nextCost.lt(0) ? dec(0) : nextCost);
        }

        const flowBase = conv(toNumber(proceeds), currency);
        if (flowBase !== null) tradeNetInflowBase -= flowBase;
      }

      if (Number.isFinite(Number(t.price)) && Number(t.price) >= 0) {
        lastTradePrice.set(t.listing_id, { price: Number(t.price), currency });
      }
    }

    // 2. Apply broker movements on day d
    const dayMovements = movementsByDate.get(d) || [];
    for (const m of dayMovements) {
      const amt = Number(m.amount || 0);
      if (cash[m.currency] !== undefined) {
        cash[m.currency] += amt;
      }
    }

    // 3. Value all open own holdings on day d + compute open cost basis
    let positionsValueBase = 0;
    let costBasisBase = 0;
    let missingRate = false;

    for (const [listingId, qtyBig] of holdings.entries()) {
      if (qtyBig.lte(0)) continue;
      const meta = listingMeta.get(listingId);
      const symbol = meta?.yahoo_symbol ? String(meta.yahoo_symbol).toUpperCase() : null;
      const histSeries = symbol ? priceHistoryBySymbol.get(symbol) : null;
      const histPoint = histSeries ? findLatestOnOrBefore(histSeries, d) : null;
      const latestPrice = latestPricesByListing.get(listingId) || null;
      const fallbackTrade = lastTradePrice.get(listingId) || null;

      let chosenPrice = null;
      let chosenCurrency = meta?.currency || 'USD';
      let usedHistory = false;

      // On today, prefer fresh live quote from cartera_prices if it is as recent or newer than history
      const latestAsOfDate = latestPrice?.as_of ? String(latestPrice.as_of).slice(0, 10) : null;
      if (d === today && latestPrice && Number.isFinite(Number(latestPrice.price)) &&
          (!histPoint || !latestAsOfDate || latestAsOfDate >= histPoint.date)) {
        chosenPrice = Number(latestPrice.price);
        chosenCurrency = latestPrice.currency || chosenCurrency;
        usedHistory = Boolean(histPoint);
      } else if (histPoint) {
        chosenPrice = Number(histPoint.close);
        chosenCurrency = histPoint.currency || chosenCurrency;
        usedHistory = true;
      } else if (latestPrice && Number.isFinite(Number(latestPrice.price))) {
        chosenPrice = Number(latestPrice.price);
        chosenCurrency = latestPrice.currency || chosenCurrency;
      } else if (fallbackTrade) {
        chosenPrice = Number(fallbackTrade.price);
        chosenCurrency = fallbackTrade.currency || chosenCurrency;
      }

      if (d >= viewFrom) {
        totalHeldListingDays += 1;
        if (usedHistory) {
          historicalHeldListingDays += 1;
        } else if (meta?.ticker) {
          fallbackTickersSet.add(meta.ticker);
        }
      }

      if (chosenPrice !== null) {
        const nativeVal = toNumber(qtyBig.times(dec(chosenPrice)));
        const baseVal = conv(nativeVal, chosenCurrency);
        if (baseVal === null) {
          missingRate = true;
        } else {
          positionsValueBase += baseVal;
        }
      }

      const openCostNative = costNativeByListing.get(listingId);
      if (openCostNative && openCostNative.gt(0)) {
        const cBase = conv(toNumber(openCostNative), meta?.currency || 'USD');
        if (cBase === null) {
          missingRate = true;
        } else {
          costBasisBase += cBase;
        }
      }
    }

    // 4. Value broker cash (raw for total display; non-negative for TWR capital tracking)
    let rawCashBase = 0;
    if (hasExternalFlows) {
      for (const cur of ['ARS', 'USD', 'USDT']) {
        if (Math.abs(cash[cur]) < 1e-9) continue;
        const cVal = conv(cash[cur], cur);
        if (cVal === null) {
          missingRate = true;
        } else {
          rawCashBase += cVal;
        }
      }
    }

    const positiveCashBase = hasExternalFlows ? Math.max(0, rawCashBase) : 0;
    const totalValueBase = missingRate ? null : Math.max(0, positionsValueBase + rawCashBase);
    const twrValueBase = missingRate ? null : Math.max(0, positionsValueBase + positiveCashBase);

    // Exact net external capital flow into TWR portfolio on day d:
    // Handles funded, partially funded, and unfunded/IBKR-imported trades with zero distortion.
    const cfDay = tradeNetInflowBase + (positiveCashBase - prevPositiveCashBase);

    // 5. Daily chained TWR (Start-of-Day inflow / End-of-Day outflow, 0% = breakeven):
    // - When CF_t > 0 (inflow): capital at risk is V_{t-1} + CF_t -> r_t = V_t / (V_{t-1} + CF_t) - 1.
    //   This prevents a small V_{t-1} from amplifying an inflow's intraday/price delta by 10x.
    // - When CF_t <= 0 (no inflow or outflow): r_t = (V_t - CF_t) / V_{t-1} - 1.
    let dailyReturn = 0;
    if (twrValueBase !== null) {
      if (cfDay > 1e-6) {
        const denom = prevValueTwr + cfDay;
        if (denom > 1e-6 && twrValueBase > 0) {
          dailyReturn = (twrValueBase / denom) - 1;
          if (1 + dailyReturn > 0) {
            cumIndex *= (1 + dailyReturn);
          } else {
            dailyReturn = 0;
          }
        }
      } else if (prevValueTwr > 1e-6) {
        const adjustedEnd = twrValueBase - cfDay;
        if (adjustedEnd > 0) {
          dailyReturn = (adjustedEnd / prevValueTwr) - 1;
          if (1 + dailyReturn > 0) {
            cumIndex *= (1 + dailyReturn);
          } else {
            dailyReturn = 0;
          }
        }
      }
    }

    if (twrValueBase !== null) {
      prevValueTwr = twrValueBase;
      prevPositiveCashBase = positiveCashBase;
    }

    const pnlValueBase = missingRate ? null : (positionsValueBase - costBasisBase) + cumRealizedPnlBase;
    const benchPt = findLatestOnOrBefore(sortedBench, d);

    dailyRecords.push({
      date: d,
      value: totalValueBase === null ? null : roundMoney(totalValueBase, base),
      pnl_value: pnlValueBase === null ? null : roundMoney(pnlValueBase, base),
      positions_value: missingRate ? null : roundMoney(positionsValueBase, base),
      cash_value: missingRate ? null : roundMoney(rawCashBase, base),
      cash_flow: roundMoney(cfDay, base),
      daily_return: dailyReturn,
      cum_index: cumIndex,
      benchmark_close: benchPt ? Number(benchPt.close) : null
    });
  }

  // Slice to requested range and rebase TWR & benchmark to 0%
  const viewStartIdx = dailyRecords.findIndex((r) => r.date >= viewFrom);
  const sliced = viewStartIdx >= 0 ? dailyRecords.slice(viewStartIdx) : [];

  let baseTwrIndex = 1;
  if (viewStartIdx > 0 && dailyRecords[viewStartIdx - 1].value > 0) {
    baseTwrIndex = dailyRecords[viewStartIdx - 1].cum_index;
  }

  let baseBenchClose = null;
  if (viewStartIdx > 0 && dailyRecords[viewStartIdx - 1].benchmark_close > 0) {
    baseBenchClose = dailyRecords[viewStartIdx - 1].benchmark_close;
  } else {
    const firstBench = sliced.find((r) => r.benchmark_close !== null && r.benchmark_close > 0);
    baseBenchClose = firstBench ? firstBench.benchmark_close : null;
  }

  // Initialize running peak for drawdown ('window' vs 'all_time')
  let runningPeak = sliced.length > 0 ? sliced[0].cum_index : 1;
  let runningPeakDate = sliced.length > 0 ? sliced[0].date : null;
  let benchPeak = null;

  if (sliced.length > 0) {
    if (effectivePeakMode === 'all_time' && viewStartIdx >= 0) {
      runningPeak = -Infinity;
      for (let i = 0; i <= viewStartIdx; i++) {
        const rec = dailyRecords[i];
        if (rec.cum_index > runningPeak) {
          runningPeak = rec.cum_index;
          runningPeakDate = rec.date;
        }
        if (rec.benchmark_close !== null && rec.benchmark_close > 0) {
          if (benchPeak === null || rec.benchmark_close > benchPeak) {
            benchPeak = rec.benchmark_close;
          }
        }
      }
      if (!Number.isFinite(runningPeak) || runningPeak <= 0) {
        runningPeak = sliced[0].cum_index;
        runningPeakDate = sliced[0].date;
      }
    } else {
      benchPeak = (sliced[0].benchmark_close !== null && sliced[0].benchmark_close > 0)
        ? sliced[0].benchmark_close
        : null;
    }
  }

  // Benchmark close lookup across all history (needed for all_time peak_date -> trough_date return)
  const benchCloseByDate = new Map();
  for (const rec of dailyRecords) {
    if (rec.benchmark_close !== null && rec.benchmark_close > 0) {
      benchCloseByDate.set(rec.date, rec.benchmark_close);
    }
  }

  let netFlowsRange = 0;
  const rebasedDaily = sliced.map((r) => {
    netFlowsRange += r.cash_flow || 0;
    const twrPct = baseTwrIndex > 0 ? ((r.cum_index / baseTwrIndex) - 1) * 100 : 0;
    const benchPct = (baseBenchClose && r.benchmark_close !== null)
      ? ((r.benchmark_close / baseBenchClose) - 1) * 100
      : null;

    if (r.cum_index >= runningPeak) {
      runningPeak = r.cum_index;
      runningPeakDate = r.date;
    }
    const rawDd = runningPeak > 0 ? ((r.cum_index / runningPeak) - 1) * 100 : 0;
    const ddPct = rawDd > -0.0001 ? 0 : Number(rawDd.toFixed(4));
    if (ddPct === 0) {
      runningPeakDate = r.date;
    }

    let benchDdPct = null;
    if (r.benchmark_close !== null && r.benchmark_close > 0) {
      if (benchPeak === null || r.benchmark_close >= benchPeak) {
        benchPeak = r.benchmark_close;
      }
      const rawBenchDd = ((r.benchmark_close / benchPeak) - 1) * 100;
      benchDdPct = rawBenchDd > -0.0001 ? 0 : Number(rawBenchDd.toFixed(4));
    }

    const daysSincePeak = ddPct === 0 ? 0 : Math.max(0, diffCalendarDays(runningPeakDate, r.date));

    return {
      date: r.date,
      value: r.value,
      pnl_value: r.pnl_value,
      positions_value: r.positions_value,
      cash_value: r.cash_value,
      cash_flow: r.cash_flow,
      twr_pct: Number(twrPct.toFixed(4)),
      benchmark_pct: benchPct === null ? null : Number(benchPct.toFixed(4)),
      dd_pct: ddPct,
      bench_dd_pct: benchDdPct,
      peak_date: runningPeakDate,
      days_since_peak: daysSincePeak
    };
  });

  // Always compute drawdowns on full daily resolution BEFORE downsampling
  const ddResult = computeDrawdowns(rebasedDaily, {
    minThresholdPct: effectiveMinDdPct,
    benchCloseByDate
  });

  const downsampled = downsamplePerformanceSeries(rebasedDaily, requestedGranularity, validRange);
  const firstPt = rebasedDaily[0] || null;
  const lastPt = rebasedDaily[rebasedDaily.length - 1] || null;

  const startValue = firstPt?.value ?? null;
  const endValue = lastPt?.value ?? null;
  const valueChange = (startValue !== null && endValue !== null)
    ? roundMoney(endValue - startValue, base)
    : null;
  const startPnl = firstPt?.pnl_value ?? null;
  const endPnl = lastPt?.pnl_value ?? null;
  const pnlChange = (startPnl !== null && endPnl !== null)
    ? roundMoney(endPnl - startPnl, base)
    : null;
  const endTwr = lastPt?.twr_pct ?? null;
  const endBench = lastPt?.benchmark_pct ?? null;
  const excessPct = (endTwr !== null && endBench !== null)
    ? Number((endTwr - endBench).toFixed(4))
    : null;

  const coveragePct = totalHeldListingDays > 0
    ? Number(((historicalHeldListingDays / totalHeldListingDays) * 100).toFixed(1))
    : 100;

  return {
    range: validRange,
    from: firstPt?.date ?? viewFrom,
    to: lastPt?.date ?? today,
    granularity: requestedGranularity,
    effective_granularity: downsampled.effective_granularity,
    series: downsampled.points,
    metrics: {
      start_value: startValue,
      end_value: endValue,
      value_change: valueChange,
      start_pnl: startPnl,
      end_pnl: endPnl,
      pnl_change: pnlChange,
      twr_pct: endTwr,
      benchmark_pct: endBench,
      excess_pct: excessPct,
      net_flows_range: roundMoney(netFlowsRange, base),
      point_count: downsampled.points.length,
      daily_point_count: rebasedDaily.length
    },
    drawdown: {
      peak_mode: effectivePeakMode,
      min_dd_pct: effectiveMinDdPct,
      kpis: ddResult.kpis,
      episodes: ddResult.episodes
    },
    coverage: {
      coverage_pct: coveragePct,
      fallback_tickers: [...fallbackTickersSet].sort(),
      has_external_flows: hasExternalFlows,
      benchmark_points: sortedBench.length
    }
  };
}

// Resolves target asset IDs from explicit assetIds, setId, or watchlistId.
export function resolveSelectionAssetIds({ assetIds = null, setId = null, watchlistId = null } = {}) {
  if (Array.isArray(assetIds) && assetIds.length > 0) {
    const clean = [...new Set(assetIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
    if (clean.length > 0) return clean;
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

function collectExtraSyncAssetIds({ assetIds = null, setId = null, watchlistId = null } = {}) {
  const collected = new Set();
  if (Array.isArray(assetIds)) {
    for (const id of assetIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)) {
      collected.add(id);
    }
  }
  if (setId !== null && setId !== undefined && Number.isInteger(Number(setId)) && Number(setId) > 0) {
    const ids = resolveSelectionAssetIds({ setId }) || [];
    for (const id of ids) collected.add(id);
  }
  if (watchlistId !== null && watchlistId !== undefined && Number.isInteger(Number(watchlistId)) && Number(watchlistId) > 0) {
    const ids = resolveSelectionAssetIds({ watchlistId }) || [];
    for (const id of ids) collected.add(id);
  }
  return [...collected];
}

// Loads all inputs from SQLite + market_fundamentals.db and computes performance series.
export function loadPortfolioPerformance({
  base = 'USD',
  rateType = 'ccl',
  currentArsPerUsd = null,
  usdtRate = 1,
  range = '1a',
  granularity = 'auto',
  benchmarkId = 'SP500',
  accountId = null,
  categoryId = null,
  assetIds = null,
  setId = null,
  watchlistId = null,
  peakMode = 'window',
  minDdPct = 2,
  today = todayISO()
} = {}) {
  const benchmark = resolveBenchmark(benchmarkId);
  const filterAccountId = accountId != null && accountId !== '' && Number.isFinite(Number(accountId))
    ? Number(accountId)
    : null;
  const filterCategoryId = categoryId != null && categoryId !== '' && Number.isFinite(Number(categoryId))
    ? Number(categoryId)
    : null;
  const resolvedAssetIds = resolveSelectionAssetIds({ assetIds, setId, watchlistId });
  const hasAssetFilter = resolvedAssetIds !== null;

  // Resolve category tree (if a parent block is selected, include all its child sub-blocks)
  let categoryIdsFilter = null;
  if (filterCategoryId !== null) {
    const childRows = db.prepare('SELECT id FROM cartera_categories WHERE parent_id = ?').all(filterCategoryId);
    categoryIdsFilter = [filterCategoryId, ...childRows.map((r) => r.id)];
  }

  // Active broker/exchange accounts
  const brokerRows = db.prepare(`
    SELECT id FROM accounts
    WHERE is_active = 1 AND type IN ('broker', 'exchange')
  `).all();
  const brokerAccountIds = filterAccountId !== null
    ? brokerRows.map((r) => r.id).filter((id) => id === filterAccountId)
    : brokerRows.map((r) => r.id);

  // Own trades only (excluding cartera_position_exclusions)
  let trades = [];
  if (!hasAssetFilter || resolvedAssetIds.length > 0) {
    const tradeWhere = ['e.listing_id IS NULL', 't.date <= ?'];
    const tradeParams = [today];
    if (filterAccountId !== null) {
      tradeWhere.push('t.account_id = ?');
      tradeParams.push(filterAccountId);
    }
    if (categoryIdsFilter !== null) {
      tradeWhere.push(`a.category_id IN (${categoryIdsFilter.map(() => '?').join(', ')})`);
      tradeParams.push(...categoryIdsFilter);
    }
    if (hasAssetFilter) {
      tradeWhere.push(`a.id IN (${resolvedAssetIds.map(() => '?').join(', ')})`);
      tradeParams.push(...resolvedAssetIds);
    }

    trades = db.prepare(`
      SELECT t.id, t.listing_id, t.account_id, t.trade_type, t.quantity, t.price, t.fee, t.date,
             l.ticker, l.exchange, l.currency, l.provider_symbol, a.id AS asset_id, a.asset_class, a.isin, a.category_id
      FROM cartera_trades t
      JOIN cartera_listings l ON l.id = t.listing_id
      JOIN cartera_assets a ON a.id = l.asset_id
      LEFT JOIN cartera_position_exclusions e
        ON e.listing_id = t.listing_id AND e.account_id = t.account_id
      WHERE ${tradeWhere.join(' AND ')}
      ORDER BY t.date ASC, COALESCE(t.time, '00:00') ASC, t.id ASC
    `).all(...tradeParams).map((row) => ({
      ...row,
      yahoo_symbol: resolveYahooSymbol(row)
    }));
  }

  // Build selection_info when filtering by explicit assets / saved set / watchlist
  let selectionInfo = null;
  if (hasAssetFilter) {
    if (resolvedAssetIds.length === 0) {
      selectionInfo = { requested_count: 0, held_count: 0, unheld_tickers: [] };
    } else {
      const placeholders = resolvedAssetIds.map(() => '?').join(', ');
      const assetRows = db.prepare(`
        SELECT a.id, a.name,
               (SELECT l.ticker FROM cartera_listings l
                WHERE l.asset_id = a.id
                ORDER BY l.is_primary DESC, l.id ASC
                LIMIT 1) AS ticker
        FROM cartera_assets a
        WHERE a.id IN (${placeholders})
      `).all(...resolvedAssetIds);
      const assetById = new Map(assetRows.map((r) => [r.id, r]));
      const heldAssetIds = new Set(trades.map((t) => Number(t.asset_id)));
      const unheldTickers = [];
      let heldCount = 0;
      for (const aid of resolvedAssetIds) {
        if (heldAssetIds.has(aid)) {
          heldCount += 1;
        } else {
          const info = assetById.get(aid);
          unheldTickers.push(info?.ticker || info?.name || `#${aid}`);
        }
      }
      selectionInfo = {
        requested_count: resolvedAssetIds.length,
        held_count: heldCount,
        unheld_tickers: unheldTickers
      };
    }
  }

  // All movements on active brokers (skipped when filtering by strategic block or asset selection, since cash is per-broker)
  let brokerMovements = [];
  if (brokerAccountIds.length > 0 && categoryIdsFilter === null && !hasAssetFilter) {
    const movWhere = [
      'a.is_active = 1',
      "a.type IN ('broker', 'exchange')",
      'm.date <= ?'
    ];
    const movParams = [today];
    if (filterAccountId !== null) {
      movWhere.push('m.account_id = ?');
      movParams.push(filterAccountId);
    }

    brokerMovements = db.prepare(`
      SELECT m.id, m.account_id, m.currency, m.amount, m.kind, m.ref_type, m.ref_id, m.date,
             CASE
               WHEN m.kind = 'transfer_in' THEN tr.source_account_id
               WHEN m.kind = 'transfer_out' THEN tr.target_account_id
               ELSE NULL
             END AS counterpart_account_id,
             ca.type AS counterpart_account_type
      FROM account_movements m
      JOIN accounts a ON a.id = m.account_id
      LEFT JOIN account_transfers tr ON m.ref_type = 'transfer' AND tr.id = m.ref_id
      LEFT JOIN accounts ca ON ca.id = (
        CASE
          WHEN m.kind = 'transfer_in' THEN tr.source_account_id
          WHEN m.kind = 'transfer_out' THEN tr.target_account_id
          ELSE NULL
        END
      )
      WHERE ${movWhere.join(' AND ')}
      ORDER BY m.date ASC, m.id ASC
    `).all(...movParams);
  }

  // Latest prices from cartera_prices (best available per listing)
  const priceRows = db.prepare(`
    SELECT listing_id, source, price, currency, as_of, fetched_at
    FROM cartera_prices
    ORDER BY
      CASE source
        WHEN 'manual' THEN 1
        WHEN 'yahoo' THEN 2
        WHEN 'finnhub' THEN 3
        WHEN 'binance' THEN 4
        ELSE 5
      END ASC,
      as_of DESC, fetched_at DESC
  `).all();
  const latestPricesByListing = new Map();
  for (const r of priceRows) {
    if (!latestPricesByListing.has(r.listing_id)) {
      latestPricesByListing.set(r.listing_id, {
        price: Number(r.price),
        currency: r.currency,
        as_of: r.as_of
      });
    }
  }

  // Historical FX rates for rateType
  const fxHistory = db.prepare(`
    SELECT date, ars_per_usd
    FROM fx_rates
    WHERE rate_type = ? AND date <= ?
    ORDER BY date ASC
  `).all(rateType, today);

  // Collect all public symbols needed from market_price_history
  const symbolsNeeded = new Set();
  for (const t of trades) {
    if (t.yahoo_symbol) symbolsNeeded.add(String(t.yahoo_symbol).toUpperCase());
  }
  if (benchmark.symbol) {
    symbolsNeeded.add(benchmark.symbol.toUpperCase());
  }

  const priceHistoryBySymbol = getMarketPriceHistory([...symbolsNeeded], null, today);
  const benchmarkPoints = benchmark.symbol
    ? (priceHistoryBySymbol.get(benchmark.symbol.toUpperCase()) || [])
    : [];

  const computed = buildDailyPerformanceSeries({
    trades,
    brokerMovements,
    brokerAccountIds,
    priceHistoryBySymbol,
    latestPricesByListing,
    benchmarkPoints,
    fxHistory,
    base,
    currentArsPerUsd,
    usdtRate,
    range,
    granularity,
    peakMode,
    minDdPct,
    today
  });

  // Latest sync timestamp across needed symbols
  let lastSyncAt = null;
  for (const sym of symbolsNeeded) {
    const meta = getLatestHistoryMeta(sym);
    if (meta?.last_fetched_at && (!lastSyncAt || meta.last_fetched_at > lastSyncAt)) {
      lastSyncAt = meta.last_fetched_at;
    }
  }

  return {
    ...computed,
    base,
    benchmark,
    benchmarks: PERFORMANCE_BENCHMARKS,
    selection_info: selectionInfo,
    last_sync_at: lastSyncAt
  };
}

/**
 * Incrementally syncs daily closing prices into data/market_fundamentals.db (`market_price_history`).
 * Supports forward delta sync + backward backfill for extended ranges (`range`) and custom/watchlist assets.
 * Sends ONLY public symbols and public calendar windows to Yahoo Finance.
 */
export async function syncPerformanceHistory({
  benchmarkId = 'SP500',
  range = null,
  assetIds = null,
  setId = null,
  watchlistId = null,
  force = false,
  today = todayISO(),
  fetchHistoryFn = getHistoricalCloses,
  searchByIsinFn = searchYahooSymbolByIsin
} = {}) {
  const benchmark = resolveBenchmark(benchmarkId);
  const latestExpected = getLatestExpectedTradingDate(today);

  // Collect public symbols for all listings that have at least one trade
  const tradedListings = db.prepare(`
    SELECT DISTINCT l.id, l.asset_id, l.ticker, l.exchange, l.currency, l.provider_symbol, a.asset_class, a.isin
    FROM cartera_trades t
    JOIN cartera_listings l ON l.id = t.listing_id
    JOIN cartera_assets a ON a.id = l.asset_id
  `).all();

  // Also include primary listings of any explicit custom/set/watchlist assets (even if unheld)
  const extraAssetIds = collectExtraSyncAssetIds({ assetIds, setId, watchlistId });
  const extraListings = [];
  if (extraAssetIds.length > 0) {
    const placeholders = extraAssetIds.map(() => '?').join(', ');
    const rows = db.prepare(`
      SELECT l.id, l.asset_id, l.ticker, l.exchange, l.currency, l.provider_symbol, l.is_primary, a.asset_class, a.isin
      FROM cartera_listings l
      JOIN cartera_assets a ON a.id = l.asset_id
      WHERE l.asset_id IN (${placeholders})
      ORDER BY l.is_primary DESC, (l.provider_symbol IS NOT NULL) DESC, (UPPER(l.currency) = 'USD') DESC, l.id ASC
    `).all(...extraAssetIds);
    const seenAssets = new Set();
    for (const r of rows) {
      if (!seenAssets.has(r.asset_id)) {
        seenAssets.add(r.asset_id);
        extraListings.push(r);
      }
    }
  }

  const minTradeRow = db.prepare('SELECT MIN(date) AS min_date FROM cartera_trades WHERE date <= ?').get(today);
  const minTradeDate = (isValidDate(minTradeRow?.min_date) && minTradeRow.min_date <= today)
    ? minTradeRow.min_date
    : addDaysIso(today, -365);
  const defaultBackfillFrom = addDaysIso(minTradeDate, -7);

  // Determine optional range-based backward backfill boundary
  let neededFrom = defaultBackfillFrom;
  let minDateThreshold = null;
  let effectiveRange = null;
  if (range && TRADE_RANGE_KEYS.includes(range)) {
    effectiveRange = range === 'Todo' ? '10a' : range;
    const resolvedRange = resolveDateRange(effectiveRange, today);
    if (resolvedRange?.from && isValidDate(resolvedRange.from)) {
      const rangeNeededFrom = addDaysIso(resolvedRange.from, -45);
      if (rangeNeededFrom < neededFrom) {
        neededFrom = rangeNeededFrom;
      }
      minDateThreshold = addDaysIso(resolvedRange.from, 14);
    }
  }

  // Track primary resolved symbols plus any associated listings for UCITS fallback resolution
  const listingsBySymbol = new Map();
  const seenListingIds = new Set();
  const publicSymbols = new Set();
  for (const l of [...tradedListings, ...extraListings]) {
    if (seenListingIds.has(l.id)) continue;
    seenListingIds.add(l.id);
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
      // Backward backfill ONLY for the missing earlier range [neededFrom .. min_date - 1] when range requires earlier dates
      if (minDateThreshold && meta.min_date && meta.min_date > minDateThreshold) {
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

      // If still unresolved and any associated listing has a UCITS ISIN, try Yahoo ISIN search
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
      // Persist resolved provider_symbol for associated listings so loadPortfolioPerformance reads the exact symbol
      if (associatedListings.length > 0) {
        for (const l of associatedListings) {
          const curProv = String(l.provider_symbol || '').trim().toUpperCase();
          if (resolvedSym !== curProv) {
            db.prepare('UPDATE cartera_listings SET provider_symbol = ? WHERE id = ?').run(resolvedSym, l.id);
          }
        }
      }
      const firstFrom = syncedRanges[0]?.from || neededFrom;
      synced.push({ symbol: resolvedSym, points: totalSavedForSym, from: firstFrom, to: today, segments: syncedRanges });
    } else {
      failed.push({ symbol, error: lastError?.message || 'Error al sincronizar histórico' });
    }
  }

  return {
    benchmark,
    range: effectiveRange,
    needed_from: neededFrom,
    synced_symbols: synced,
    skipped_symbols: skipped,
    failed_symbols: failed,
    points_saved: pointsSaved,
    last_sync_at: new Date().toISOString()
  };
}

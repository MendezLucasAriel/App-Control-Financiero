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
export function downsamplePerformanceSeries(dailyPoints, granularity = 'auto', range = 'Todo') {
  const requested = resolveGranularity(granularity);
  const effective = requested === 'auto'
    ? (range === 'Todo' && dailyPoints.length > 400 ? 'weekly' : 'daily')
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

  const bucketLast = new Map();
  for (const pt of dailyPoints) {
    bucketLast.set(keyFn(pt.date), pt);
  }

  const sampled = [...bucketLast.values()];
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
  today = todayISO()
}) {
  const validRange = TRADE_RANGE_KEYS.includes(range) ? range : '1a';
  const requestedGranularity = resolveGranularity(granularity);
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
  const lastTradePrice = new Map(); // listing_id -> { price, currency }
  const cash = { ARS: 0, USD: 0, USDT: 0 };

  let prevValue = 0;
  let cumIndex = 1;
  let totalHeldListingDays = 0;
  let historicalHeldListingDays = 0;
  const fallbackTickersSet = new Set();

  const dailyRecords = [];

  for (const d of allDates) {
    const fxRow = findLatestOnOrBefore(sortedFx, d);
    const rateOnDay = fxRow ? Number(fxRow.ars_per_usd) : currentArsPerUsd;
    const conv = (amount, currency) => toBase(amount, currency, base, rateOnDay, usdtRate);

    // 1. Apply trades on day d (strictly using big.js for quantities)
    const dayTrades = tradesByDate.get(d) || [];
    let tradeNetInflowBase = 0;

    for (const t of dayTrades) {
      const qty = dec(t.quantity);
      const prevQty = holdings.get(t.listing_id) || dec(0);
      const nextQty = t.trade_type === 'buy' ? prevQty.plus(qty) : prevQty.minus(qty);
      if (nextQty.lte(0) || isZero(nextQty)) {
        holdings.delete(t.listing_id);
      } else {
        holdings.set(t.listing_id, nextQty);
      }

      if (Number.isFinite(Number(t.price)) && Number(t.price) >= 0) {
        lastTradePrice.set(t.listing_id, { price: Number(t.price), currency: t.currency || 'USD' });
      }

      if (!hasExternalFlows) {
        const gross = toNumber(qty.times(dec(t.price || 0)));
        const fee = Number(t.fee || 0);
        const nativeFlow = t.trade_type === 'buy' ? (gross + fee) : -(gross - fee);
        const flowBase = conv(nativeFlow, t.currency || 'USD');
        if (flowBase !== null) tradeNetInflowBase += flowBase;
      }
    }

    // 2. Apply broker movements on day d
    const dayMovements = movementsByDate.get(d) || [];
    let externalFlowBase = 0;

    for (const m of dayMovements) {
      const amt = Number(m.amount || 0);
      if (cash[m.currency] !== undefined) {
        cash[m.currency] += amt;
      }
      if (hasExternalFlows && isExternalBrokerFlow(m, brokerSet)) {
        const converted = conv(amt, m.currency);
        if (converted !== null) externalFlowBase += converted;
      }
    }

    const cfDay = hasExternalFlows ? externalFlowBase : tradeNetInflowBase;

    // 3. Value all open own holdings on day d
    let positionsValueBase = 0;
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
    }

    // 4. Value broker cash if using full portfolio (external flows present)
    let cashBase = 0;
    if (hasExternalFlows) {
      for (const cur of ['ARS', 'USD', 'USDT']) {
        if (Math.abs(cash[cur]) < 1e-9) continue;
        const cVal = conv(cash[cur], cur);
        if (cVal === null) {
          missingRate = true;
        } else {
          cashBase += cVal;
        }
      }
    }

    const totalValueBase = missingRate ? null : Math.max(0, positionsValueBase + cashBase);

    // 5. Daily chained TWR: r_t = (V_t - CF_t) / V_{t-1} - 1
    let dailyReturn = 0;
    if (totalValueBase !== null && prevValue > 1e-6) {
      const adjustedEnd = totalValueBase - cfDay;
      if (adjustedEnd > 0) {
        dailyReturn = (adjustedEnd / prevValue) - 1;
        // Guard against extreme negative ratio if unrecorded cash withdrawal happened
        if (1 + dailyReturn > 0) {
          cumIndex *= (1 + dailyReturn);
        } else {
          dailyReturn = 0;
        }
      }
    }

    if (totalValueBase !== null) {
      prevValue = totalValueBase;
    }

    const benchPt = findLatestOnOrBefore(sortedBench, d);

    dailyRecords.push({
      date: d,
      value: totalValueBase === null ? null : roundMoney(totalValueBase, base),
      positions_value: missingRate ? null : roundMoney(positionsValueBase, base),
      cash_value: missingRate ? null : roundMoney(cashBase, base),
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
  } else {
    const firstActive = sliced.find((r) => r.value !== null && r.value > 0);
    baseTwrIndex = firstActive ? firstActive.cum_index : 1;
  }

  let baseBenchClose = null;
  if (viewStartIdx > 0 && dailyRecords[viewStartIdx - 1].benchmark_close > 0) {
    baseBenchClose = dailyRecords[viewStartIdx - 1].benchmark_close;
  } else {
    const firstBench = sliced.find((r) => r.benchmark_close !== null && r.benchmark_close > 0);
    baseBenchClose = firstBench ? firstBench.benchmark_close : null;
  }

  let netFlowsRange = 0;
  const rebasedDaily = sliced.map((r) => {
    netFlowsRange += r.cash_flow || 0;
    const twrPct = baseTwrIndex > 0 ? ((r.cum_index / baseTwrIndex) - 1) * 100 : 0;
    const benchPct = (baseBenchClose && r.benchmark_close !== null)
      ? ((r.benchmark_close / baseBenchClose) - 1) * 100
      : null;

    return {
      date: r.date,
      value: r.value,
      positions_value: r.positions_value,
      cash_value: r.cash_value,
      cash_flow: r.cash_flow,
      twr_pct: Number(twrPct.toFixed(4)),
      benchmark_pct: benchPct === null ? null : Number(benchPct.toFixed(4))
    };
  });

  const downsampled = downsamplePerformanceSeries(rebasedDaily, requestedGranularity, validRange);
  const firstPt = rebasedDaily[0] || null;
  const lastPt = rebasedDaily[rebasedDaily.length - 1] || null;

  const startValue = firstPt?.value ?? null;
  const endValue = lastPt?.value ?? null;
  const valueChange = (startValue !== null && endValue !== null)
    ? roundMoney(endValue - startValue, base)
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
      twr_pct: endTwr,
      benchmark_pct: endBench,
      excess_pct: excessPct,
      net_flows_range: roundMoney(netFlowsRange, base),
      point_count: downsampled.points.length,
      daily_point_count: rebasedDaily.length
    },
    coverage: {
      coverage_pct: coveragePct,
      fallback_tickers: [...fallbackTickersSet].sort(),
      has_external_flows: hasExternalFlows,
      benchmark_points: sortedBench.length
    }
  };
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
  today = todayISO()
} = {}) {
  const benchmark = resolveBenchmark(benchmarkId);

  // Active broker/exchange accounts
  const brokerRows = db.prepare(`
    SELECT id FROM accounts
    WHERE is_active = 1 AND type IN ('broker', 'exchange')
  `).all();
  const brokerAccountIds = brokerRows.map((r) => r.id);

  // Own trades only (excluding cartera_position_exclusions)
  const trades = db.prepare(`
    SELECT t.id, t.listing_id, t.account_id, t.trade_type, t.quantity, t.price, t.fee, t.date,
           l.ticker, l.exchange, l.currency, l.provider_symbol, a.asset_class, a.isin
    FROM cartera_trades t
    JOIN cartera_listings l ON l.id = t.listing_id
    JOIN cartera_assets a ON a.id = l.asset_id
    LEFT JOIN cartera_position_exclusions e
      ON e.listing_id = t.listing_id AND e.account_id = t.account_id
    WHERE e.listing_id IS NULL
      AND t.date <= ?
    ORDER BY t.date ASC, COALESCE(t.time, '00:00') ASC, t.id ASC
  `).all(today).map((row) => ({
    ...row,
    yahoo_symbol: resolveYahooSymbol(row)
  }));

  // All movements on active brokers (including counterpart type for external flow detection)
  const brokerMovements = brokerAccountIds.length === 0 ? [] : db.prepare(`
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
    WHERE a.is_active = 1
      AND a.type IN ('broker', 'exchange')
      AND m.date <= ?
    ORDER BY m.date ASC, m.id ASC
  `).all(today);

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
    last_sync_at: lastSyncAt
  };
}

/**
 * Incrementally syncs daily closing prices into data/market_fundamentals.db (`market_price_history`).
 * Sends ONLY public symbols and public calendar windows to Yahoo Finance.
 */
export async function syncPerformanceHistory({
  benchmarkId = 'SP500',
  force = false,
  today = todayISO(),
  fetchHistoryFn = getHistoricalCloses,
  searchByIsinFn = searchYahooSymbolByIsin
} = {}) {
  const benchmark = resolveBenchmark(benchmarkId);
  const latestExpected = getLatestExpectedTradingDate(today);

  // Collect public symbols for all listings that have at least one trade
  const tradedListings = db.prepare(`
    SELECT DISTINCT l.id, l.ticker, l.exchange, l.currency, l.provider_symbol, a.asset_class, a.isin
    FROM cartera_trades t
    JOIN cartera_listings l ON l.id = t.listing_id
    JOIN cartera_assets a ON a.id = l.asset_id
  `).all();

  const minTradeRow = db.prepare('SELECT MIN(date) AS min_date FROM cartera_trades WHERE date <= ?').get(today);
  const minTradeDate = (isValidDate(minTradeRow?.min_date) && minTradeRow.min_date <= today)
    ? minTradeRow.min_date
    : addDaysIso(today, -365);
  const backfillFrom = addDaysIso(minTradeDate, -7);

  // Track primary resolved symbols plus any associated listings for UCITS fallback resolution
  const listingsBySymbol = new Map();
  const publicSymbols = new Set();
  for (const l of tradedListings) {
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

  const period2 = addDaysIso(today, 1);

  for (const symbol of publicSymbols) {
    const meta = getLatestHistoryMeta(symbol);
    const alreadyCurrent = meta && meta.max_date >= latestExpected;
    const fetchedToday = meta && meta.last_fetched_at && meta.last_fetched_at.slice(0, 10) >= today;

    if (!force && (alreadyCurrent || fetchedToday)) {
      skipped.push(symbol);
      continue;
    }

    const period1 = meta?.max_date ? addDaysIso(meta.max_date, 1) : backfillFrom;
    if (period1 > today) {
      skipped.push(symbol);
      continue;
    }

    const associatedListings = listingsBySymbol.get(symbol) || [];
    const tried = new Set();
    let resolvedSym = null;
    let resolvedPts = null;
    let lastError = null;

    // 1. Try primary symbol + any UCITS candidate fallbacks
    const candidateSymbols = [symbol];
    for (const l of associatedListings) {
      for (const cand of getYahooCandidateSymbols(l)) {
        if (!candidateSymbols.includes(cand)) candidateSymbols.push(cand);
      }
    }

    for (const cand of candidateSymbols) {
      tried.add(cand);
      try {
        const res = await fetchHistoryFn(cand, period1, period2);
        const pts = Array.isArray(res?.points) ? res.points : [];
        if (pts.length > 0 || candidateSymbols.length === 1) {
          resolvedSym = cand;
          resolvedPts = pts;
          break;
        }
      } catch (err) {
        lastError = err;
      }
    }

    // 2. If still unresolved and any associated listing has a UCITS ISIN, try Yahoo ISIN search
    if (resolvedSym === null) {
      const ucitsListing = associatedListings.find((l) => isUcitsIsin(l.isin));
      if (ucitsListing) {
        const searchedSym = await searchByIsinFn(ucitsListing.isin, ucitsListing.currency || null);
        if (searchedSym && !tried.has(searchedSym)) {
          try {
            const res = await fetchHistoryFn(searchedSym, period1, period2);
            const pts = Array.isArray(res?.points) ? res.points : [];
            if (pts.length > 0) {
              resolvedSym = searchedSym;
              resolvedPts = pts;
            }
          } catch (err) {
            lastError = err;
          }
        }
      }
    }

    if (resolvedSym !== null) {
      const saved = upsertMarketPriceHistory(resolvedSym, resolvedPts || [], 'yahoo');
      pointsSaved += saved;
      // Persist resolved provider_symbol for associated listings so loadPortfolioPerformance reads the exact symbol
      if (associatedListings.length > 0) {
        for (const l of associatedListings) {
          const curProv = String(l.provider_symbol || '').trim().toUpperCase();
          if (resolvedSym !== curProv) {
            db.prepare('UPDATE cartera_listings SET provider_symbol = ? WHERE id = ?').run(resolvedSym, l.id);
          }
        }
      }
      synced.push({ symbol: resolvedSym, points: saved, from: period1, to: today });
    } else {
      failed.push({ symbol, error: lastError?.message || 'Error al sincronizar histórico' });
    }
  }

  return {
    benchmark,
    synced_symbols: synced,
    skipped_symbols: skipped,
    failed_symbols: failed,
    points_saved: pointsSaved,
    last_sync_at: new Date().toISOString()
  };
}

import { getMarketDb, saveRawApiResponse } from '../marketDb.js';
import { db } from '../db.js';
import {
  getOverview as avGetOverview,
  getIncomeStatement as avGetIncomeStatement,
  getBalanceSheet as avGetBalanceSheet,
  getCashFlow as avGetCashFlow
} from './marketData/alphavantage.js';
import {
  overviewToSnapshot,
  statementsToMetrics,
  buildAutoValuation,
  pickBestPrice,
  STATEMENTS_COLUMNS
} from './carteraFundamentals.js';
import { saveOverview } from './carteraRefresh.js';

export const DEFAULT_DAILY_BUDGET = 25;
export const DEFAULT_DELAY_MS = 15000;
export const STATEMENT_ENDPOINTS = ['INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW'];
export const DEEP_DIVE_ENDPOINTS = ['OVERVIEW', 'INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Record an API call to finanzas.db for rate limiting and budget audit
export function recordApiCall(provider, endpoint, symbol, status) {
  db.prepare('INSERT INTO cartera_api_calls (provider, endpoint, symbol, status) VALUES (?, ?, ?, ?)')
    .run(provider, endpoint, symbol, status);
  db.prepare("DELETE FROM cartera_api_calls WHERE called_at < datetime('now', '-7 days')").run();
}

// Return the UTC timestamp ('YYYY-MM-DD HH:MM:SS') for 00:00:00 Eastern Time of refDate
export function getStartOfEasternDay(refDate = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false
  }).formatToParts(refDate);
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const h = parseInt(map.hour, 10) % 24;
  const min = parseInt(map.minute, 10);
  const s = parseInt(map.second, 10);
  const msSinceMidnight = ((h * 60 + min) * 60 + s) * 1000 + refDate.getMilliseconds();
  const startUtc = new Date(refDate.getTime() - msSinceMidnight);
  return startUtc.toISOString().replace('T', ' ').slice(0, 19);
}

// Get the number of API calls made to a provider today (since Eastern Time 00:00)
export function getCallsLast24h(provider = 'alphavantage') {
  const startOfEasternDay = getStartOfEasternDay();
  const row = db.prepare(`
    SELECT COUNT(*) AS count FROM cartera_api_calls
    WHERE provider = ? AND called_at >= ?
  `).get(provider, startOfEasternDay);
  return row?.count ?? 0;
}

export const getCallsToday = getCallsLast24h;

function getQueueDb() {
  const mdb = getMarketDb();
  try {
    mdb.exec('PRAGMA busy_timeout = 5000;');
  } catch {}
  return mdb;
}

// Count pending tasks in cartera_api_queue
function getPendingCount() {
  const marketDb = getQueueDb();
  const row = marketDb.prepare("SELECT COUNT(*) AS count FROM cartera_api_queue WHERE status = 'pending'").get();
  return row?.count ?? 0;
}

// Enqueue statement or deep dive queries for a symbol
export function enqueueStatements(symbol, priority = 0, { endpoints = STATEMENT_ENDPOINTS, force = false } = {}) {
  if (!symbol || typeof symbol !== 'string') {
    throw new Error('El símbolo es requerido');
  }

  const cleanSymbol = symbol.trim().toUpperCase();
  const marketDb = getQueueDb();

  const existing = marketDb.prepare(`
    SELECT endpoint FROM cartera_api_queue
    WHERE provider = 'alphavantage' AND symbol = ? AND status IN ('pending', 'processing')
  `).all(cleanSymbol);

  const activeEndpoints = new Set(existing.map((r) => r.endpoint));

  const recentCompletedEndpoints = new Set();
  if (!force) {
    const completedRows = marketDb.prepare(`
      SELECT endpoint FROM cartera_api_queue
      WHERE provider = 'alphavantage' AND symbol = ? AND status = 'completed'
        AND executed_at >= datetime('now', '-7 days')
    `).all(cleanSymbol);
    for (const row of completedRows) {
      recentCompletedEndpoints.add(row.endpoint);
    }

    if (endpoints.includes('OVERVIEW') && !recentCompletedEndpoints.has('OVERVIEW')) {
      const asset = db.prepare(`
        SELECT a.id
        FROM cartera_assets a
        JOIN cartera_listings l ON l.asset_id = a.id
        WHERE l.ticker = ? OR l.provider_symbol = ?
        LIMIT 1
      `).get(cleanSymbol, cleanSymbol);

      if (asset) {
        const recentOverview = db.prepare(`
          SELECT 1 FROM cartera_fundamentals
          WHERE asset_id = ? AND kind = 'overview' AND source = 'alphavantage'
            AND fetched_at >= datetime('now', '-7 days')
          LIMIT 1
        `).get(asset.id);
        if (recentOverview) {
          recentCompletedEndpoints.add('OVERVIEW');
        }
      }
    }
  }

  const insertStmt = marketDb.prepare(`
    INSERT INTO cartera_api_queue (provider, endpoint, symbol, priority, status)
    VALUES ('alphavantage', ?, ?, ?, 'pending')
  `);

  let enqueued = 0;
  for (const endpoint of endpoints) {
    if (!activeEndpoints.has(endpoint) && (force || !recentCompletedEndpoints.has(endpoint))) {
      insertStmt.run(endpoint, cleanSymbol, Number(priority) || 0);
      enqueued++;
    }
  }

  return {
    symbol: cleanSymbol,
    enqueued,
    alreadyQueued: endpoints.length - enqueued,
    cached: enqueued === 0
  };
}

export function enqueueDeepDive(symbol, priority = 0, options = {}) {
  return enqueueStatements(symbol, priority, { endpoints: DEEP_DIVE_ENDPOINTS, ...options });
}

// Return current queue status, counts and Alpha Vantage daily budget usage
export function getQueueStatus() {
  const marketDb = getQueueDb();
  const counts = marketDb.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pendingCount,
      COALESCE(SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END), 0) AS processingCount,
      COALESCE(SUM(CASE WHEN status = 'completed' AND executed_at >= datetime('now', 'start of day') THEN 1 ELSE 0 END), 0) AS completedToday,
      COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completedTotal,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failedCount
    FROM cartera_api_queue
  `).get() || { pendingCount: 0, processingCount: 0, completedToday: 0, completedTotal: 0, failedCount: 0 };

  const pendingTasks = marketDb.prepare(`
    SELECT id, symbol, endpoint, priority, status, attempts, error_message, created_at
    FROM cartera_api_queue
    WHERE status IN ('pending', 'processing')
    ORDER BY priority DESC, id ASC
  `).all();

  const callsLast24h = getCallsLast24h('alphavantage');
  const dailyBudget = DEFAULT_DAILY_BUDGET;
  const isPaused = callsLast24h >= dailyBudget;

  return {
    pendingCount: Number(counts.pendingCount || 0),
    processingCount: Number(counts.processingCount || 0),
    completedToday: Number(counts.completedToday || 0),
    callsLast24h,
    callsToday: callsLast24h,
    dailyBudget,
    isPaused,
    pausedReason: isPaused ? 'DAILY_BUDGET_EXCEEDED' : null,
    pendingTasks
  };
}

// Save statement metrics to cartera_fundamentals and trigger valuation update
function persistStatementsSnapshot(symbol, metrics) {
  const asset = db.prepare(`
    SELECT a.id, a.asset_class
    FROM cartera_assets a
    JOIN cartera_listings l ON l.asset_id = a.id
    WHERE l.ticker = ? OR l.provider_symbol = ?
    LIMIT 1
  `).get(symbol, symbol);

  if (!asset) return null;

  const values = STATEMENTS_COLUMNS.map((c) => (metrics ? metrics[c] : null));
  db.prepare(`
    INSERT INTO cartera_fundamentals (asset_id, kind, source, ${STATEMENTS_COLUMNS.join(', ')})
    VALUES (?, 'statements', 'alphavantage', ${STATEMENTS_COLUMNS.map(() => '?').join(', ')})
  `).run(asset.id, ...values);

  // Trigger DCF valuation analysis if overview and price are available
  const overview = db.prepare(`
    SELECT * FROM cartera_fundamentals
    WHERE asset_id = ? AND kind = 'overview'
    ORDER BY fetched_at DESC LIMIT 1
  `).get(asset.id);

  const prices = db.prepare(`
    SELECT * FROM cartera_prices
    WHERE listing_id IN (SELECT id FROM cartera_listings WHERE asset_id = ?)
  `).all(asset.id);

  const bestPrice = pickBestPrice(prices);
  const valuation = buildAutoValuation(overview, metrics, bestPrice);

  return { asset_id: asset.id, valuation };
}

let isProcessingQueue = false;

// Process pending tasks in queue respecting daily budget and interval delay
export async function processQueue({
  symbol: targetSymbol = null,
  symbols: targetSymbols = null,
  dailyBudget = DEFAULT_DAILY_BUDGET,
  delayMs = DEFAULT_DELAY_MS,
  fetchers = {}
} = {}) {
  const activeFetchers = {
    getOverview: avGetOverview,
    getIncomeStatement: avGetIncomeStatement,
    getBalanceSheet: avGetBalanceSheet,
    getCashFlow: avGetCashFlow,
    ...fetchers
  };
  if (isProcessingQueue) {
    return {
      paused: false,
      alreadyRunning: true,
      pendingCount: getPendingCount(),
      callsLast24h: getCallsLast24h('alphavantage'),
      callsToday: getCallsLast24h('alphavantage'),
      processedCount: 0
    };
  }

  isProcessingQueue = true;
  try {
    const marketDb = getQueueDb();
    let currentCalls = getCallsLast24h('alphavantage');

    if (currentCalls >= dailyBudget) {
      return {
        paused: true,
        pendingCount: getPendingCount(),
        callsLast24h: currentCalls,
        callsToday: currentCalls,
        processedCount: 0,
        reason: 'DAILY_BUDGET_EXCEEDED'
      };
    }

    let totalProcessedCount = 0;
    let lastSymbol = null;
    let isPaused = false;
    let pausedReason = null;
    let lastStatementsCompleted = false;
    let lastValuationResult = null;

    let symbolFilter = '';
    let symbolParams = [];
    if (targetSymbol) {
      symbolFilter = 'AND symbol = ?';
      symbolParams = [targetSymbol.trim().toUpperCase()];
    } else if (Array.isArray(targetSymbols) && targetSymbols.length > 0) {
      const cleanList = targetSymbols.map((s) => s.trim().toUpperCase());
      symbolFilter = `AND symbol IN (${cleanList.map(() => '?').join(', ')})`;
      symbolParams = cleanList;
    }

    while (currentCalls < dailyBudget) {
      // Select next symbol with pending tasks ordered by priority DESC, id ASC
      const nextTarget = marketDb.prepare(`
        SELECT symbol, priority
        FROM cartera_api_queue
        WHERE status = 'pending' ${symbolFilter}
        ORDER BY priority DESC, id ASC
        LIMIT 1
      `).get(...symbolParams);

      if (!nextTarget) {
        break;
      }

      const symbol = nextTarget.symbol;
      lastSymbol = symbol;

      const pendingTasks = marketDb.prepare(`
        SELECT *
        FROM cartera_api_queue
        WHERE symbol = ? AND status = 'pending'
        ORDER BY id ASC
      `).all(symbol);

      const taskResults = {};
      let hitRateLimit = false;

      for (let i = 0; i < pendingTasks.length; i++) {
        const task = pendingTasks[i];

        if (currentCalls >= dailyBudget) {
          isPaused = true;
          pausedReason = 'DAILY_BUDGET_EXCEEDED';
          break;
        }

        // Mark task as processing
        marketDb.prepare(`
          UPDATE cartera_api_queue
          SET status = 'processing', attempts = attempts + 1
          WHERE id = ?
        `).run(task.id);

        let fetcher = null;
        if (task.endpoint === 'OVERVIEW') fetcher = activeFetchers.getOverview;
        else if (task.endpoint === 'INCOME_STATEMENT') fetcher = activeFetchers.getIncomeStatement;
        else if (task.endpoint === 'BALANCE_SHEET') fetcher = activeFetchers.getBalanceSheet;
        else if (task.endpoint === 'CASH_FLOW') fetcher = activeFetchers.getCashFlow;

        if (!fetcher) {
          marketDb.prepare(`
            UPDATE cartera_api_queue
            SET status = 'failed', executed_at = datetime('now'), error_message = ?
            WHERE id = ?
          `).run(`Endpoint desconocido: ${task.endpoint}`, task.id);
          continue;
        }

        let data = null;
        let success = false;

        try {
          data = await fetcher(task.symbol);
          success = true;
        } catch (err) {
          const isRateLimit = Boolean(
            err.status === 429 ||
            err.message?.includes('429') ||
            err.message?.includes('call frequency') ||
            err.message?.includes('rate limit') ||
            err.message?.includes('límite') ||
            err.message?.includes('limite')
          );
          const callStatus = isRateLimit ? 'limit' : 'error';
          recordApiCall('alphavantage', task.endpoint, task.symbol, callStatus);
          currentCalls++;

          if (isRateLimit) {
            marketDb.prepare(`
              UPDATE cartera_api_queue
              SET status = 'pending', executed_at = datetime('now'), error_message = ?
              WHERE id = ?
            `).run('En pausa por límite de tasa (429)', task.id);

            hitRateLimit = true;
            isPaused = true;
            pausedReason = 'RATE_LIMIT';
            break;
          }

          marketDb.prepare(`
            UPDATE cartera_api_queue
            SET status = 'failed', executed_at = datetime('now'), error_message = ?
            WHERE id = ?
          `).run(err.message || 'Error al invocar API', task.id);

          totalProcessedCount++;
          continue;
        }

        if (success) {
          saveRawApiResponse('alphavantage', task.endpoint, task.symbol, data);
          recordApiCall('alphavantage', task.endpoint, task.symbol, 'ok');
          currentCalls++;

          marketDb.prepare(`
            UPDATE cartera_api_queue
            SET status = 'completed', executed_at = datetime('now'), error_message = NULL
            WHERE id = ?
          `).run(task.id);

          taskResults[task.endpoint] = data;
          totalProcessedCount++;

          if (task.endpoint === 'OVERVIEW') {
            const asset = db.prepare(`
              SELECT a.id, a.asset_class, a.sector, a.industry, a.description, a.description_alphavantage
              FROM cartera_assets a
              JOIN cartera_listings l ON l.asset_id = a.id
              WHERE l.ticker = ? OR l.provider_symbol = ?
              LIMIT 1
            `).get(task.symbol, task.symbol);

            if (asset && data) {
              const snapshot = overviewToSnapshot(data);
              if (snapshot) {
                saveOverview(asset, snapshot, 'alphavantage');
              }
            }
          }
        }

        if (currentCalls >= dailyBudget) {
          isPaused = true;
          pausedReason = 'DAILY_BUDGET_EXCEEDED';
          break;
        }

        // Wait before executing next call if more tasks remain in queue
        const hasMorePending = Boolean(
          marketDb.prepare("SELECT 1 FROM cartera_api_queue WHERE status = 'pending' LIMIT 1").get()
        );
        if (hasMorePending && delayMs > 0) {
          await sleep(delayMs);
        }
      }

      // Check if all 3 statements are completed for this symbol
      const completedRows = marketDb.prepare(`
        SELECT endpoint
        FROM cartera_api_queue
        WHERE symbol = ? AND provider = 'alphavantage' AND status = 'completed'
          AND endpoint IN ('INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW')
      `).all(symbol);

      const completedEndpoints = new Set(completedRows.map((r) => r.endpoint));
      const statementsCompleted = STATEMENT_ENDPOINTS.every((ep) => completedEndpoints.has(ep));
      lastStatementsCompleted = statementsCompleted;

      if (statementsCompleted) {
        // Retrieve latest raw payloads for any statements not in memory
        for (const endpoint of STATEMENT_ENDPOINTS) {
          if (!taskResults[endpoint]) {
            const rawRow = marketDb.prepare(`
              SELECT payload_json
              FROM raw_api_responses
              WHERE provider = 'alphavantage' AND symbol = ? AND endpoint = ?
              ORDER BY id DESC
              LIMIT 1
            `).get(symbol, endpoint);

            if (rawRow?.payload_json) {
              try {
                taskResults[endpoint] = JSON.parse(rawRow.payload_json);
              } catch {
                taskResults[endpoint] = null;
              }
            }
          }
        }

        if (taskResults.INCOME_STATEMENT && taskResults.BALANCE_SHEET && taskResults.CASH_FLOW) {
          const metrics = statementsToMetrics(
            taskResults.INCOME_STATEMENT,
            taskResults.BALANCE_SHEET,
            taskResults.CASH_FLOW
          );
          lastValuationResult = persistStatementsSnapshot(symbol, metrics);
        }
      }

      if (hitRateLimit || isPaused) {
        break;
      }
    }

    return {
      symbol: lastSymbol,
      processedCount: totalProcessedCount,
      pendingCount: getPendingCount(),
      callsLast24h: currentCalls,
      callsToday: currentCalls,
      paused: isPaused || currentCalls >= dailyBudget,
      reason: pausedReason || (currentCalls >= dailyBudget ? 'DAILY_BUDGET_EXCEEDED' : null),
      statementsCompleted: lastStatementsCompleted,
      valuationResult: lastValuationResult
    };
  } finally {
    isProcessingQueue = false;
  }
}

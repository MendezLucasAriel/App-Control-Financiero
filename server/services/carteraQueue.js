import { getMarketDb, saveRawApiResponse } from '../marketDb.js';
import { db } from '../db.js';
import {
  getIncomeStatement as avGetIncomeStatement,
  getBalanceSheet as avGetBalanceSheet,
  getCashFlow as avGetCashFlow
} from './marketData/alphavantage.js';
import {
  statementsToMetrics,
  buildAutoValuation,
  pickBestPrice,
  STATEMENTS_COLUMNS
} from './carteraFundamentals.js';

export const DEFAULT_DAILY_BUDGET = 25;
export const DEFAULT_DELAY_MS = 2500;
export const STATEMENT_ENDPOINTS = ['INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Record an API call to finanzas.db for rate limiting and budget audit
export function recordApiCall(provider, endpoint, symbol, status) {
  db.prepare('INSERT INTO cartera_api_calls (provider, endpoint, symbol, status) VALUES (?, ?, ?, ?)')
    .run(provider, endpoint, symbol, status);
  db.prepare("DELETE FROM cartera_api_calls WHERE called_at < datetime('now', '-7 days')").run();
}

// Get the number of API calls made to a provider in the last 24 hours
export function getCallsLast24h(provider = 'alphavantage') {
  const row = db.prepare(`
    SELECT COUNT(*) AS count FROM cartera_api_calls
    WHERE provider = ? AND called_at >= datetime('now', '-1 day')
  `).get(provider);
  return row?.count ?? 0;
}

// Count pending tasks in cartera_api_queue
function getPendingCount() {
  const marketDb = getMarketDb();
  const row = marketDb.prepare("SELECT COUNT(*) AS count FROM cartera_api_queue WHERE status = 'pending'").get();
  return row?.count ?? 0;
}

// Enqueue statement queries for a symbol (INCOME_STATEMENT, BALANCE_SHEET, CASH_FLOW)
export function enqueueStatements(symbol, priority = 0) {
  if (!symbol || typeof symbol !== 'string') {
    throw new Error('El símbolo es requerido');
  }

  const cleanSymbol = symbol.trim().toUpperCase();
  const marketDb = getMarketDb();

  const existing = marketDb.prepare(`
    SELECT endpoint FROM cartera_api_queue
    WHERE provider = 'alphavantage' AND symbol = ? AND status IN ('pending', 'processing')
  `).all(cleanSymbol);

  const activeEndpoints = new Set(existing.map((r) => r.endpoint));
  const insertStmt = marketDb.prepare(`
    INSERT INTO cartera_api_queue (provider, endpoint, symbol, priority, status)
    VALUES ('alphavantage', ?, ?, ?, 'pending')
  `);

  let enqueued = 0;
  for (const endpoint of STATEMENT_ENDPOINTS) {
    if (!activeEndpoints.has(endpoint)) {
      insertStmt.run(endpoint, cleanSymbol, Number(priority) || 0);
      enqueued++;
    }
  }

  return {
    symbol: cleanSymbol,
    enqueued,
    alreadyQueued: STATEMENT_ENDPOINTS.length - enqueued
  };
}

// Return current queue status, counts and Alpha Vantage daily budget usage
export function getQueueStatus() {
  const marketDb = getMarketDb();
  const counts = marketDb.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pendingCount,
      COALESCE(SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END), 0) AS processingCount,
      COALESCE(SUM(CASE WHEN status = 'completed' AND executed_at >= date('now', 'start of day') THEN 1 ELSE 0 END), 0) AS completedToday,
      COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completedTotal,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failedCount
    FROM cartera_api_queue
  `).get() || { pendingCount: 0, processingCount: 0, completedToday: 0, completedTotal: 0, failedCount: 0 };

  const callsLast24h = getCallsLast24h('alphavantage');
  const dailyBudget = DEFAULT_DAILY_BUDGET;
  const isPaused = callsLast24h >= dailyBudget;

  return {
    pendingCount: Number(counts.pendingCount || 0),
    processingCount: Number(counts.processingCount || 0),
    completedToday: Number(counts.completedToday || 0),
    callsLast24h,
    dailyBudget,
    isPaused,
    pausedReason: isPaused ? 'DAILY_BUDGET_EXCEEDED' : null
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

// Process pending tasks in queue respecting daily budget and interval delay
export async function processQueue({
  dailyBudget = DEFAULT_DAILY_BUDGET,
  delayMs = DEFAULT_DELAY_MS,
  fetchers = {
    getIncomeStatement: avGetIncomeStatement,
    getBalanceSheet: avGetBalanceSheet,
    getCashFlow: avGetCashFlow
  }
} = {}) {
  const marketDb = getMarketDb();
  let currentCalls = getCallsLast24h('alphavantage');

  if (currentCalls >= dailyBudget) {
    return {
      paused: true,
      pendingCount: getPendingCount(),
      callsLast24h: currentCalls,
      processedCount: 0,
      reason: 'DAILY_BUDGET_EXCEEDED'
    };
  }

  // Select next symbol with pending tasks ordered by priority DESC, id ASC
  const nextTarget = marketDb.prepare(`
    SELECT symbol, priority
    FROM cartera_api_queue
    WHERE status = 'pending'
    ORDER BY priority DESC, id ASC
    LIMIT 1
  `).get();

  if (!nextTarget) {
    return {
      paused: false,
      pendingCount: 0,
      callsLast24h: currentCalls,
      processedCount: 0
    };
  }

  const symbol = nextTarget.symbol;
  const pendingTasks = marketDb.prepare(`
    SELECT *
    FROM cartera_api_queue
    WHERE symbol = ? AND status = 'pending'
    ORDER BY id ASC
  `).all(symbol);

  let processedCount = 0;
  const taskResults = {};

  for (let i = 0; i < pendingTasks.length; i++) {
    const task = pendingTasks[i];

    if (currentCalls >= dailyBudget) {
      return {
        paused: true,
        symbol,
        pendingCount: getPendingCount(),
        callsLast24h: currentCalls,
        processedCount,
        reason: 'DAILY_BUDGET_EXCEEDED'
      };
    }

    // Mark task as processing
    marketDb.prepare(`
      UPDATE cartera_api_queue
      SET status = 'processing', attempts = attempts + 1
      WHERE id = ?
    `).run(task.id);

    let fetcher = null;
    if (task.endpoint === 'INCOME_STATEMENT') fetcher = fetchers.getIncomeStatement;
    else if (task.endpoint === 'BALANCE_SHEET') fetcher = fetchers.getBalanceSheet;
    else if (task.endpoint === 'CASH_FLOW') fetcher = fetchers.getCashFlow;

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

        return {
          paused: true,
          symbol,
          pendingCount: getPendingCount(),
          callsLast24h: currentCalls,
          processedCount,
          reason: 'RATE_LIMIT'
        };
      }

      marketDb.prepare(`
        UPDATE cartera_api_queue
        SET status = 'failed', executed_at = datetime('now'), error_message = ?
        WHERE id = ?
      `).run(err.message || 'Error al invocar API', task.id);

      processedCount++;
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
      processedCount++;
    }

    // Wait before executing next call if more tasks remain
    if (i < pendingTasks.length - 1 && delayMs > 0) {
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

  let valuationResult = null;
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
      valuationResult = persistStatementsSnapshot(symbol, metrics);
    }
  }

  return {
    symbol,
    processedCount,
    pendingCount: getPendingCount(),
    callsLast24h: currentCalls,
    paused: currentCalls >= dailyBudget,
    statementsCompleted,
    valuationResult
  };
}

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let marketDbInstance = null;

function addMarketColumnIfMissing(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

/**
 * Initializes the schema for the market fundamentals data lake and API queue.
 * @param {DatabaseSync} db
 */
export function initMarketSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sec_cik_map (
      ticker TEXT PRIMARY KEY COLLATE NOCASE,
      cik_str INTEGER NOT NULL,
      cik10 TEXT NOT NULL,
      title TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sec_cik_lookup ON sec_cik_map(ticker);

    CREATE TABLE IF NOT EXISTS raw_api_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      symbol TEXT NOT NULL,
      status_code INTEGER DEFAULT 200,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      payload_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_raw_api_lookup ON raw_api_responses(provider, symbol, fetched_at);

    CREATE TABLE IF NOT EXISTS cartera_api_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      symbol TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('pending', 'processing', 'completed', 'failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      executed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_api_queue_status ON cartera_api_queue(status, priority DESC, id ASC);

    CREATE TABLE IF NOT EXISTS market_price_history (
      symbol TEXT NOT NULL,
      date TEXT NOT NULL,
      close REAL NOT NULL CHECK(close >= 0),
      adj_close REAL,
      currency TEXT NOT NULL DEFAULT 'USD',
      source TEXT NOT NULL DEFAULT 'yahoo',
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (symbol, date)
    );
    CREATE INDEX IF NOT EXISTS idx_market_price_history_lookup ON market_price_history(symbol, date DESC);
  `);

  addMarketColumnIfMissing(db, 'market_price_history', 'adj_close', 'REAL');
}

/**
 * Returns the DatabaseSync instance for the market data lake, initializing it if needed.
 * @returns {DatabaseSync}
 */
export function getMarketDb() {
  if (!marketDbInstance) {
    const dbPath = process.env.MARKET_DB_PATH || path.join(__dirname, '..', 'data', 'market_fundamentals.db');
    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    marketDbInstance = new DatabaseSync(dbPath);
    initMarketSchema(marketDbInstance);
  }
  return marketDbInstance;
}

/**
 * Synchronously stores raw API response payloads into the data lake.
 *
 * @param {string} provider - Data provider (e.g. 'finnhub', 'alphavantage', 'binance', 'yahoo')
 * @param {string} endpoint - API endpoint/action (e.g. '/quote', 'INCOME_STATEMENT', 'ticker/24hr')
 * @param {string} symbol - Asset symbol or ticker
 * @param {any} data - Raw payload object or string to be JSON serialized
 * @param {number} [statusCode=200] - HTTP status code of the response
 * @returns {number} Inserted row ID
 */
export function saveRawApiResponse(provider, endpoint, symbol, data, statusCode = 200) {
  if (!provider || !endpoint || !symbol) {
    throw new Error('Los parámetros provider, endpoint y symbol son requeridos');
  }

  const db = getMarketDb();
  const payloadJson = typeof data === 'string' ? data : JSON.stringify(data ?? {});
  const stmt = db.prepare(`
    INSERT INTO raw_api_responses (provider, endpoint, symbol, status_code, payload_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  const info = stmt.run(provider, endpoint, symbol, statusCode, payloadJson);
  return Number(info.lastInsertRowid);
}

/**
 * Returns the latest cached JSON payload from raw_api_responses within maxAgeHours, or null.
 */
export function getCachedRawApiResponse(provider, endpoint, symbol, maxAgeHours = 12) {
  if (!provider || !endpoint || !symbol) return null;
  const db = getMarketDb();
  const hours = Number.isFinite(Number(maxAgeHours)) && Number(maxAgeHours) > 0 ? Number(maxAgeHours) : 12;
  const row = db.prepare(`
    SELECT payload_json, fetched_at
    FROM raw_api_responses
    WHERE provider = ? AND endpoint = ? AND symbol = ?
      AND fetched_at >= datetime('now', ?)
    ORDER BY id DESC
    LIMIT 1
  `).get(provider, endpoint, symbol, `-${hours} hours`);
  if (!row || !row.payload_json) return null;
  try {
    return JSON.parse(row.payload_json);
  } catch {
    return null;
  }
}

/**
 * Upserts daily historical closing prices for a public symbol into market_price_history.
 *
 * @param {string} symbol - Public ticker/index symbol (e.g. 'AAPL', '^GSPC', 'VWRA.L')
 * @param {Array<{ date: string, close: number, currency?: string }>} rows
 * @param {string} [source='yahoo']
 * @returns {number} Number of rows upserted
 */
export function upsertMarketPriceHistory(symbol, rows, source = 'yahoo') {
  if (!symbol || !Array.isArray(rows) || rows.length === 0) return 0;
  const cleanSymbol = String(symbol).trim().toUpperCase();
  if (!cleanSymbol) return 0;

  const db = getMarketDb();
  const stmt = db.prepare(`
    INSERT INTO market_price_history (symbol, date, close, adj_close, currency, source, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(symbol, date) DO UPDATE SET
      close = excluded.close,
      adj_close = excluded.adj_close,
      currency = excluded.currency,
      source = excluded.source,
      fetched_at = datetime('now')
  `);

  let count = 0;
  db.exec('BEGIN');
  try {
    for (const row of rows) {
      if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
      const closeVal = Number(row.close);
      if (!Number.isFinite(closeVal) || closeVal < 0) continue;
      const rawAdj = row.adj_close != null ? Number(row.adj_close) : NaN;
      const adjCloseVal = Number.isFinite(rawAdj) && rawAdj >= 0 ? rawAdj : closeVal;
      const curr = typeof row.currency === 'string' && row.currency.trim() ? row.currency.trim().toUpperCase() : 'USD';
      stmt.run(cleanSymbol, row.date, closeVal, adjCloseVal, curr, source);
      count += 1;
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
  return count;
}

/**
 * Returns the earliest/latest stored dates ('YYYY-MM-DD') and fetched_at for a symbol, or null if empty.
 *
 * @param {string} symbol
 * @returns {{ min_date: string, max_date: string, last_fetched_at: string } | null}
 */
export function getLatestHistoryMeta(symbol) {
  if (!symbol) return null;
  const cleanSymbol = String(symbol).trim().toUpperCase();
  const db = getMarketDb();
  const row = db.prepare(`
    SELECT MIN(date) AS min_date, MAX(date) AS max_date, MAX(fetched_at) AS last_fetched_at
    FROM market_price_history
    WHERE symbol = ?
  `).get(cleanSymbol);
  if (!row || !row.max_date) return null;
  return { min_date: row.min_date, max_date: row.max_date, last_fetched_at: row.last_fetched_at };
}

/**
 * Reads historical closing prices for a set of symbols, grouped by uppercase symbol.
 *
 * @param {string[]} symbols
 * @param {string|null} [fromDate=null]
 * @param {string|null} [toDate=null]
 * @returns {Map<string, Array<{ date: string, close: number, currency: string }>>}
 */
export function getMarketPriceHistory(symbols, fromDate = null, toDate = null) {
  const result = new Map();
  const cleanSymbols = [...new Set((symbols || []).map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))];
  if (cleanSymbols.length === 0) return result;

  const db = getMarketDb();
  const where = [`symbol IN (${cleanSymbols.map(() => '?').join(', ')})`];
  const params = [...cleanSymbols];
  if (fromDate) {
    where.push('date >= ?');
    params.push(fromDate);
  }
  if (toDate) {
    where.push('date <= ?');
    params.push(toDate);
  }

  const rows = db.prepare(`
    SELECT symbol, date, close, adj_close, currency
    FROM market_price_history
    WHERE ${where.join(' AND ')}
    ORDER BY symbol ASC, date ASC
  `).all(...params);

  for (const r of rows) {
    if (!result.has(r.symbol)) result.set(r.symbol, []);
    const closeVal = Number(r.close);
    const adjCloseVal = r.adj_close != null ? Number(r.adj_close) : closeVal;
    result.get(r.symbol).push({ date: r.date, close: closeVal, adj_close: adjCloseVal, currency: r.currency });
  }
  return result;
}

/**
 * Closes the active market database instance if open (useful for test teardown).
 */
export function closeMarketDb() {
  if (marketDbInstance) {
    try {
      marketDbInstance.close();
    } finally {
      marketDbInstance = null;
    }
  }
}

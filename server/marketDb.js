import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let marketDbInstance = null;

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
  `);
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

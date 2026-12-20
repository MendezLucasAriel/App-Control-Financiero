import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Runs the backend test suite against a throwaway SQLite file, never data/finanzas.db.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzas-test-'));
const dbPath = path.join(tmpDir, 'finanzas.test.db');
const marketDbPath = path.join(tmpDir, 'test-market.db');
process.env.FINANZAS_DB_PATH = dbPath;
process.env.MARKET_DB_PATH = marketDbPath;
process.env.NODE_ENV = 'test';

// Create the schema once, before the test files run in parallel.
const { db, initDatabase } = await import('../db.js');
initDatabase();

// Seed minimal test fixtures required by existing integration test suites
db.exec(`
  INSERT OR IGNORE INTO accounts (id, name, type, include_in_portfolio, is_active) VALUES
    (1, 'Efectivo', 'cash', 0, 1),
    (2, 'Mercado Pago', 'wallet', 0, 1),
    (3, 'Ualá', 'wallet', 0, 1),
    (4, 'Supervielle', 'bank', 0, 1);

  INSERT OR IGNORE INTO credit_cards (id, name, brand, closing_day, due_day, is_active) VALUES
    (1, 'Visa Galicia', 'visa', 20, 5, 1);
`);

db.close();

const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'server/**/*.test.js'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    FINANZAS_DB_PATH: dbPath,
    MARKET_DB_PATH: marketDbPath,
    NODE_ENV: 'test'
  }
});

fs.rmSync(tmpDir, { recursive: true, force: true });
process.exit(result.status ?? 1);

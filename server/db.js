import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getOrCreateObligationsCategory } from './utils/obligationsCategory.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import os from 'node:os';

// Ensure data directory exists
const dataDir = path.resolve(__dirname, '../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Ensure uploads directory exists
const uploadsDir = path.resolve(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

export function isTestRuntime() {
  if (process.env.NODE_ENV === 'test') return true;
  if (process.env.NODE_TEST_CONTEXT !== undefined) return true;
  if (Array.isArray(process.execArgv) && process.execArgv.some((a) => typeof a === 'string' && a.startsWith('--test'))) return true;
  if (Array.isArray(process.argv) && process.argv.some((a) => typeof a === 'string' && (/\.test\.[cm]?js$/i.test(a) || a.endsWith('run-tests.js')))) return true;
  return false;
}

let isStandaloneTest = false;

function resolveDbPath() {
  const isTest = isTestRuntime();
  const prodDbPath = path.resolve(dataDir, 'finanzas.db');

  if (process.env.FINANZAS_DB_PATH) {
    const resolvedPath = path.resolve(process.env.FINANZAS_DB_PATH);
    if (isTest && resolvedPath === prodDbPath) {
      throw new Error(`[SECURITY] Forbidden: Attempted to run tests against production database: ${prodDbPath}`);
    }
    return process.env.FINANZAS_DB_PATH;
  }

  if (isTest) {
    // Safety guard: tests must NEVER touch data/finanzas.db.
    // If FINANZAS_DB_PATH was not defined (e.g. node --test ran directly without run-tests.js),
    // automatically redirect to an isolated throwaway test database in os.tmpdir().
    const tmpTestDir = path.join(os.tmpdir(), 'finanzas-standalone-tests');
    if (!fs.existsSync(tmpTestDir)) {
      fs.mkdirSync(tmpTestDir, { recursive: true });
    }
    const fallbackTestPath = path.join(tmpTestDir, `finanzas.test-${process.pid}.db`);
    process.env.FINANZAS_DB_PATH = fallbackTestPath;
    isStandaloneTest = true;
    return fallbackTestPath;
  }

  return prodDbPath;
}

// FINANZAS_DB_PATH is set by server/scripts/run-tests.js or auto-created in os.tmpdir() during tests.
const dbPath = resolveDbPath();
export const db = new DatabaseSync(dbPath);

// Enable foreign keys
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('ingreso', 'gasto')),
      icon TEXT DEFAULT 'tag',
      color TEXT DEFAULT '#6366f1',
      is_default INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS subdivisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      is_default INTEGER DEFAULT 0,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS fixed_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category_id INTEGER,
      subdivision_id INTEGER,
      due_day INTEGER DEFAULT 10,
      notes TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (subdivision_id) REFERENCES subdivisions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS fixed_expense_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fixed_expense_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      effective_from TEXT NOT NULL, -- Format YYYY-MM
      effective_to TEXT,            -- Format YYYY-MM or NULL if open-ended
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (fixed_expense_id) REFERENCES fixed_expenses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS fixed_expense_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fixed_expense_id INTEGER NOT NULL,
      month TEXT NOT NULL,          -- Format YYYY-MM
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'paid')),
      paid_at TEXT,
      transaction_id INTEGER,
      UNIQUE(fixed_expense_id, month),
      FOREIGN KEY (fixed_expense_id) REFERENCES fixed_expenses(id) ON DELETE CASCADE,
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL,
      total_amount REAL NOT NULL,
      installment_amount REAL NOT NULL,
      total_installments INTEGER NOT NULL,
      start_month TEXT NOT NULL,          -- Format YYYY-MM
      end_month TEXT NOT NULL,            -- Format YYYY-MM
      due_day INTEGER DEFAULT 10,
      card_or_entity TEXT DEFAULT 'Tarjeta de Crédito',
      category_id INTEGER,
      subdivision_id INTEGER,
      notes TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (subdivision_id) REFERENCES subdivisions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS installment_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      installment_id INTEGER NOT NULL,
      month TEXT NOT NULL,                -- Format YYYY-MM
      installment_number INTEGER NOT NULL,
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'paid')),
      paid_at TEXT,
      transaction_id INTEGER,
      UNIQUE(installment_id, month),
      FOREIGN KEY (installment_id) REFERENCES installments(id) ON DELETE CASCADE,
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('ingreso', 'gasto')),
      amount REAL NOT NULL,
      date TEXT NOT NULL,           -- Format YYYY-MM-DD
      time TEXT,
      category_id INTEGER,
      subdivision_id INTEGER,
      description TEXT,
      payment_method TEXT DEFAULT 'Mercado Pago',
      is_microexpense INTEGER DEFAULT 0,
      fixed_expense_id INTEGER,
      receipt_url TEXT,
      extracted_data_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (subdivision_id) REFERENCES subdivisions(id) ON DELETE SET NULL,
      FOREIGN KEY (fixed_expense_id) REFERENCES fixed_expenses(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS credit_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      brand TEXT DEFAULT 'visa',
      closing_day INTEGER NOT NULL,
      due_day INTEGER NOT NULL,
      color TEXT DEFAULT '#6366f1',
      notes TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_credit_cards_active ON credit_cards(is_active);
    CREATE INDEX IF NOT EXISTS idx_installments_card ON installments(card_or_entity);
    CREATE INDEX IF NOT EXISTS idx_transactions_payment_method ON transactions(payment_method);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  // --- Patrimonio module: accounts, ledger and FX ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      type TEXT NOT NULL CHECK(type IN ('bank', 'wallet', 'broker', 'exchange', 'cash')),
      include_in_portfolio INTEGER NOT NULL DEFAULT 0,
      color TEXT DEFAULT '#6366f1',
      is_active INTEGER NOT NULL DEFAULT 1,
      display_order INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS account_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      currency TEXT NOT NULL CHECK(currency IN ('ARS', 'USD', 'USDT')),
      amount REAL NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN (
        'opening', 'adjustment',
        'transfer_in', 'transfer_out', 'transfer_fee',
        'fx_in', 'fx_out', 'fx_fee',
        'trade_buy', 'trade_sell', 'yield'
      )),
      ref_type TEXT CHECK(ref_type IS NULL OR ref_type IN ('transfer', 'conversion', 'trade', 'yield')),
      ref_id INTEGER,
      date TEXT NOT NULL,              -- Format YYYY-MM-DD
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_movements_account ON account_movements(account_id, currency, date);
    CREATE INDEX IF NOT EXISTS idx_movements_ref ON account_movements(ref_type, ref_id);

    CREATE TABLE IF NOT EXISTS account_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_account_id INTEGER NOT NULL,
      target_account_id INTEGER NOT NULL,
      currency TEXT NOT NULL CHECK(currency IN ('ARS', 'USD', 'USDT')),
      amount_debited REAL NOT NULL,
      amount_credited REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      CHECK(source_account_id <> target_account_id),
      CHECK(amount_credited > 0 AND amount_debited >= amount_credited),
      FOREIGN KEY (source_account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
      FOREIGN KEY (target_account_id) REFERENCES accounts(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS currency_conversions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      from_currency TEXT NOT NULL CHECK(from_currency IN ('ARS', 'USD', 'USDT')),
      from_amount REAL NOT NULL CHECK(from_amount > 0),
      to_currency TEXT NOT NULL CHECK(to_currency IN ('ARS', 'USD', 'USDT')),
      to_amount REAL NOT NULL CHECK(to_amount > 0),
      fee REAL NOT NULL DEFAULT 0 CHECK(fee >= 0),
      fee_currency TEXT CHECK(fee_currency IS NULL OR fee_currency IN ('ARS', 'USD', 'USDT')),
      rate_ars_per_usd REAL,           -- normalized ARS per 1 USD, NULL for USD<->USDT swaps
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      CHECK(from_currency <> to_currency),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS fx_rates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      rate_type TEXT NOT NULL CHECK(rate_type IN ('ccl', 'cripto', 'mep', 'oficial', 'custom')),
      ars_per_usd REAL NOT NULL CHECK(ars_per_usd > 0),
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(date, rate_type)
    );
  `);

  // --- Investments module: instruments, trades and yields ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS investment_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker TEXT NOT NULL COLLATE NOCASE,
      name TEXT,
      asset_type TEXT NOT NULL CHECK(asset_type IN ('stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other')),
      currency TEXT NOT NULL CHECK(currency IN ('ARS', 'USD', 'USDT')),
      isin TEXT,
      exchange TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
      price_source TEXT NOT NULL DEFAULT 'manual' CHECK(price_source IN ('manual', 'coingecko', 'yahoo_finance', 'binance')),
      price_divisor REAL NOT NULL DEFAULT 1 CHECK(price_divisor > 0),
      current_price REAL CHECK(current_price IS NULL OR current_price >= 0),
      last_price_date TEXT,
      maturity_date TEXT,           -- plazo_fijo / bonds
      rate_tna REAL,                -- plazo_fijo annual nominal rate, in % (e.g. 36.5)
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(ticker, exchange)
    );

    CREATE TABLE IF NOT EXISTS asset_trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      trade_type TEXT NOT NULL CHECK(trade_type IN ('buy', 'sell')),
      quantity TEXT NOT NULL,       -- exact decimal string, up to 12 decimals
      price REAL NOT NULL CHECK(price >= 0),
      fee REAL NOT NULL DEFAULT 0 CHECK(fee >= 0),
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES investment_assets(id) ON DELETE RESTRICT,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_trades_position ON asset_trades(asset_id, account_id, date, id);

    CREATE TABLE IF NOT EXISTS asset_yields (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      yield_type TEXT NOT NULL CHECK(yield_type IN ('dividend', 'coupon', 'interest', 'amortization', 'other')),
      gross_amount REAL NOT NULL CHECK(gross_amount > 0),
      withholding_tax REAL NOT NULL DEFAULT 0 CHECK(withholding_tax >= 0),
      currency TEXT NOT NULL CHECK(currency IN ('ARS', 'USD', 'USDT')),
      transaction_id INTEGER,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES investment_assets(id) ON DELETE RESTRICT,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
    );
  `);

  // --- Strategies module ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS investment_strategies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS strategy_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      strategy_id INTEGER NOT NULL,
      asset_id INTEGER,
      asset_type TEXT CHECK(asset_type IS NULL OR asset_type IN ('stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other', 'cash')),
      target_weight_pct REAL NOT NULL CHECK(target_weight_pct > 0 AND target_weight_pct <= 100),
      notes TEXT,
      CHECK((asset_id IS NULL) <> (asset_type IS NULL)),
      UNIQUE(strategy_id, asset_id),
      UNIQUE(strategy_id, asset_type),
      FOREIGN KEY (strategy_id) REFERENCES investment_strategies(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES investment_assets(id) ON DELETE RESTRICT
    );
  `);

  // --- Integration: transactions <-> accounts ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS payment_method_accounts (
      payment_method TEXT PRIMARY KEY COLLATE NOCASE,
      account_id INTEGER,            -- NULL = ignore this payment method
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );
  `);
  addColumnIfMissing('transactions', 'account_id', 'INTEGER REFERENCES accounts(id) ON DELETE SET NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id, date);');
  addColumnIfMissing('transactions', 'currency', "TEXT NOT NULL DEFAULT 'ARS'");
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_account_currency ON transactions(account_id, currency, date);');
  addColumnIfMissing('transactions', 'is_credit_note', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing('transactions', 'parent_transaction_id', 'INTEGER REFERENCES transactions(id) ON DELETE SET NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tx_parent_id ON transactions(parent_transaction_id);');

  // --- Fixed expenses payment method and account versioning ---
  addColumnIfMissing('fixed_expense_versions', 'payment_method', "TEXT DEFAULT 'Mercado Pago'");
  addColumnIfMissing('fixed_expense_versions', 'account_id', 'INTEGER REFERENCES accounts(id) ON DELETE SET NULL');
  db.exec("UPDATE fixed_expense_versions SET payment_method = 'Mercado Pago' WHERE payment_method IS NULL;");

  // --- Fixed expenses currency support ---
  addColumnIfMissing('fixed_expenses', 'currency', "TEXT NOT NULL DEFAULT 'ARS'");
  addColumnIfMissing('fixed_expense_versions', 'currency', "TEXT NOT NULL DEFAULT 'ARS'");
  db.exec("UPDATE fixed_expenses SET currency = 'ARS' WHERE currency IS NULL;");
  db.exec("UPDATE fixed_expense_versions SET currency = 'ARS' WHERE currency IS NULL;");

  // --- Telegram due reminders tracking ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS due_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reminder_type TEXT NOT NULL CHECK(reminder_type IN ('fixed_expense', 'installment')),
      ref_id INTEGER NOT NULL,
      month TEXT NOT NULL,
      threshold_days INTEGER NOT NULL,
      sent_at TEXT DEFAULT (datetime('now')),
      UNIQUE(reminder_type, ref_id, month, threshold_days)
    );
    CREATE INDEX IF NOT EXISTS idx_due_reminders_lookup ON due_reminders(reminder_type, ref_id, month, threshold_days);
  `);

  // --- Accounts display order ---
  addColumnIfMissing('accounts', 'display_order', 'INTEGER DEFAULT 0');
  db.exec('CREATE INDEX IF NOT EXISTS idx_accounts_display_order ON accounts(display_order);');

  // Initialize display_order for existing accounts if none has an order > 0
  const hasCustomOrder = db.prepare('SELECT COUNT(*) as count FROM accounts WHERE display_order > 0').get().count > 0;
  const existingAccounts = db.prepare('SELECT id FROM accounts ORDER BY is_active DESC, type ASC, name ASC').all();
  if (!hasCustomOrder && existingAccounts.length > 0) {
    const updateOrderStmt = db.prepare('UPDATE accounts SET display_order = ? WHERE id = ?');
    existingAccounts.forEach((acc, idx) => {
      updateOrderStmt.run(idx + 1, acc.id);
    });
  }

  // --- Cartera: catalog and watchlists (C1) ---
  // Safe runtime migration for cartera_fundamentals: drop if missing revenue_ttm to recreate clean schema
  try {
    const fundCols = db.prepare("PRAGMA table_info(cartera_fundamentals)").all();
    const hasRevenueTtm = fundCols.some((c) => c.name === 'revenue_ttm');
    if (fundCols.length > 0 && !hasRevenueTtm) {
      db.exec("DROP TABLE IF EXISTS cartera_fundamentals;");
    }
  } catch {
    // If table doesn't exist yet, proceed
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS cartera_strategy_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 0,
      band_margin_pct REAL NOT NULL DEFAULT 0.5 CHECK(band_margin_pct >= 0 AND band_margin_pct <= 10),
      max_single_asset_block_pct REAL CHECK(max_single_asset_block_pct IS NULL OR (max_single_asset_block_pct > 0 AND max_single_asset_block_pct <= 100)),
      max_single_asset_portfolio_pct REAL CHECK(max_single_asset_portfolio_pct IS NULL OR (max_single_asset_portfolio_pct > 0 AND max_single_asset_portfolio_pct <= 100)),
      cash_min_pct REAL NOT NULL DEFAULT 0 CHECK(cash_min_pct >= 0 AND cash_min_pct <= 100),
      cash_max_pct REAL NOT NULL DEFAULT 0 CHECK(cash_max_pct >= 0 AND cash_max_pct <= 100),
      notes TEXT,
      playbook_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cartera_role_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id INTEGER NOT NULL,
      slug TEXT NOT NULL COLLATE NOCASE,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#3b82f6',
      behavior TEXT NOT NULL DEFAULT 'structural' CHECK(behavior IN ('structural', 'tactical', 'discarded')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(profile_id, slug),
      FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cartera_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id INTEGER NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      color TEXT NOT NULL DEFAULT '#6366f1',
      parent_id INTEGER,
      role_group TEXT NOT NULL DEFAULT 'risk',
      sort_order INTEGER NOT NULL DEFAULT 0,
      exit_rule TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(profile_id, name),
      FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE,
      FOREIGN KEY (parent_id) REFERENCES cartera_categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS cartera_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      asset_class TEXT NOT NULL CHECK(asset_class IN ('stock', 'etf', 'crypto', 'cedear', 'bond', 'fund', 'other')),
      category_id INTEGER,
      isin TEXT UNIQUE,
      share_class_figi TEXT UNIQUE,
      cik TEXT,
      country TEXT,
      sector TEXT,
      industry TEXT,
      description TEXT,
      description_yahoo TEXT,
      description_alphavantage TEXT,
      my_call TEXT CHECK(my_call IS NULL OR my_call IN ('BUY', 'HOLD', 'HOLD_ROTATE', 'SELL')),
      my_thesis TEXT,
      my_call_updated_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES cartera_categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS cartera_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      ticker TEXT NOT NULL,
      exchange TEXT NOT NULL,
      currency TEXT NOT NULL,
      figi TEXT,
      provider_symbol TEXT,
      is_primary INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(ticker, exchange),
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_listings_asset ON cartera_listings(asset_id);

    CREATE TABLE IF NOT EXISTS cartera_watchlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cartera_watchlist_items (
      watchlist_id INTEGER NOT NULL,
      asset_id INTEGER NOT NULL,
      note TEXT,
      added_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (watchlist_id, asset_id),
      FOREIGN KEY (watchlist_id) REFERENCES cartera_watchlists(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_watchlist_items_asset ON cartera_watchlist_items(asset_id);

    CREATE TABLE IF NOT EXISTS cartera_prices (
      listing_id INTEGER NOT NULL,
      source TEXT NOT NULL,
      price REAL NOT NULL CHECK(price >= 0),
      currency TEXT NOT NULL,
      as_of TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (listing_id, source),
      FOREIGN KEY (listing_id) REFERENCES cartera_listings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cartera_fundamentals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      source TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      pe_trailing REAL,
      pe_forward REAL,
      peg REAL,
      eps_ttm REAL,
      shares_outstanding REAL,
      beta REAL,
      ev_to_ebitda REAL,
      roe REAL,
      gross_margin REAL,
      operating_margin REAL,
      net_margin REAL,
      revenue_growth_yoy REAL,
      earnings_growth_yoy REAL,
      dividend_yield REAL,
      week_52_high REAL,
      week_52_low REAL,
      market_cap REAL,
      analyst_target REAL,
      target_currency TEXT,
      rec_strong_buy INTEGER,
      rec_buy INTEGER,
      rec_hold INTEGER,
      rec_sell INTEGER,
      rec_strong_sell INTEGER,
      latest_quarter TEXT,
      description TEXT,
      -- 16 Columnas Cuantitativas de STATEMENTS (SPEC_VALUACION_DCF.md §1 & SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md):
      roic REAL,
      fcf_ttm REAL,
      ebitda_ttm REAL,
      total_cash REAL,
      total_debt REAL,
      interest_expense_ttm REAL,
      effective_tax_rate REAL,
      buyback_yield REAL,
      statements_period TEXT,
      revenue_ttm REAL,
      nopat_ttm REAL,
      depreciation_ttm REAL,
      sbc_ttm REAL,
      book_value_total REAL,
      operating_cashflow_ttm REAL,
      avg_operating_margin_5y REAL,
      financial_currency TEXT,
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_fundamentals_lookup ON cartera_fundamentals(asset_id, kind, fetched_at);

    CREATE TABLE IF NOT EXISTS cartera_api_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      symbol TEXT,
      status TEXT NOT NULL,
      called_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_api_calls_lookup ON cartera_api_calls(provider, called_at);

    CREATE TABLE IF NOT EXISTS cartera_import_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      file_name TEXT,
      rows_total INTEGER NOT NULL DEFAULT 0,
      rows_new INTEGER NOT NULL DEFAULT 0,
      rows_duplicate INTEGER NOT NULL DEFAULT 0,
      rows_skipped INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cartera_trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      trade_type TEXT NOT NULL CHECK(trade_type IN ('buy', 'sell')),
      quantity TEXT NOT NULL,
      price REAL NOT NULL CHECK(price >= 0),
      fee REAL NOT NULL DEFAULT 0 CHECK(fee >= 0),
      date TEXT NOT NULL,
      time TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (listing_id) REFERENCES cartera_listings(id) ON DELETE RESTRICT,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_trades_position ON cartera_trades(listing_id, account_id, date, id);

    CREATE TABLE IF NOT EXISTS cartera_cedear_ratios (
      ticker TEXT PRIMARY KEY,
      underlying_ticker TEXT NOT NULL,
      ratio_cedear INTEGER NOT NULL,
      ratio_underlying INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cartera_llm_suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK(verdict IN ('BUY', 'HOLD', 'WAIT', 'SELL')),
      target_horizon TEXT CHECK(target_horizon IS NULL OR target_horizon IN ('short', 'medium', 'long')),
      confidence REAL,
      suggested_target_price REAL,
      suggested_action TEXT,
      thesis_summary TEXT,
      bull_points_json TEXT,
      bear_points_json TEXT,
      raw_response_json TEXT,
      final_recommendation TEXT,
      bull_case TEXT,
      bear_case TEXT,
      riesgos_ruina_json TEXT,
      delta_g5y_bps INTEGER,
      delta_wacc_bps INTEGER,
      cap_years INTEGER,
      adjustment_rationale TEXT,
      base_intrinsic_value REAL,
      stressed_intrinsic_value REAL,
      reasoning_audit TEXT,
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'edited', 'dismissed')),
      decided_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_llm_suggestions_asset ON cartera_llm_suggestions(asset_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS cartera_custody_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      color TEXT NOT NULL DEFAULT '#f59e0b',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cartera_position_exclusions (
      listing_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      custody_group_id INTEGER NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (listing_id, account_id),
      FOREIGN KEY (listing_id) REFERENCES cartera_listings(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (custody_group_id) REFERENCES cartera_custody_groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cartera_profile_assets (
      profile_id INTEGER NOT NULL,
      asset_id INTEGER NOT NULL,
      category_id INTEGER,
      model_weight_pct REAL CHECK(model_weight_pct IS NULL OR (model_weight_pct >= 0 AND model_weight_pct <= 100)),
      conviction_tier TEXT CHECK(conviction_tier IS NULL OR conviction_tier IN ('tier_1', 'tier_2', 'tier_3')),
      exit_rule TEXT,
      notes TEXT,
      updated_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (profile_id, asset_id),
      FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES cartera_categories(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_profile_assets_cat ON cartera_profile_assets(profile_id, category_id);

    CREATE TABLE IF NOT EXISTS cartera_strategy_targets (
      profile_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      min_pct REAL NOT NULL DEFAULT 0 CHECK(min_pct >= 0 AND min_pct <= 100),
      target_pct REAL NOT NULL DEFAULT 0 CHECK(target_pct >= 0 AND target_pct <= 100),
      max_pct REAL NOT NULL DEFAULT 0 CHECK(max_pct >= 0 AND max_pct <= 100),
      PRIMARY KEY (profile_id, category_id),
      FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES cartera_categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cartera_cash_reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      currency TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      target_asset_id INTEGER,
      target_category_id INTEGER,
      note TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (target_asset_id) REFERENCES cartera_assets(id) ON DELETE SET NULL,
      FOREIGN KEY (target_category_id) REFERENCES cartera_categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS cartera_correlation_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      asset_ids_json TEXT NOT NULL DEFAULT '[]',
      include_benchmark INTEGER NOT NULL DEFAULT 1,
      default_window TEXT NOT NULL DEFAULT '6m',
      default_frequency TEXT NOT NULL DEFAULT 'weekly',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS savings_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE,
      currency TEXT NOT NULL CHECK(currency IN ('ARS', 'USD', 'USDT')),
      target_amount REAL NOT NULL CHECK(target_amount > 0),
      start_date TEXT NOT NULL,
      target_date TEXT,
      color TEXT NOT NULL DEFAULT '#6366f1',
      icon TEXT NOT NULL DEFAULT 'target',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed', 'cancelled')),
      notes TEXT,
      cancelled_at TEXT,
      cancel_resolution TEXT CHECK(cancel_resolution IS NULL OR cancel_resolution IN ('no_spent', 'total_loss', 'partial_refund', 'full_refund')),
      completed_at TEXT,
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_savings_goals_status ON savings_goals(status, display_order, id);

    CREATE TABLE IF NOT EXISTS savings_goal_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      currency TEXT NOT NULL CHECK(currency IN ('ARS', 'USD', 'USDT')),
      amount REAL NOT NULL CHECK(amount > 0),
      kind TEXT NOT NULL CHECK(kind IN (
        'contribute',
        'withdraw',
        'spend',
        'auto_deduct',
        'cancel_release',
        'refund'
      )),
      is_initial INTEGER NOT NULL DEFAULT 0,
      transaction_id INTEGER,
      conversion_id INTEGER,
      transfer_id INTEGER,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (goal_id) REFERENCES savings_goals(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,
      FOREIGN KEY (conversion_id) REFERENCES currency_conversions(id) ON DELETE SET NULL,
      FOREIGN KEY (transfer_id) REFERENCES account_transfers(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sg_movements_goal ON savings_goal_movements(goal_id, date, id);
    CREATE INDEX IF NOT EXISTS idx_sg_movements_account ON savings_goal_movements(account_id, currency, kind);

    INSERT OR IGNORE INTO cartera_cedear_ratios (ticker, underlying_ticker, ratio_cedear, ratio_underlying) VALUES
      ('AAPL', 'AAPL', 10, 1),
      ('SPY', 'SPY', 20, 1),
      ('QQQ', 'QQQ', 20, 1),
      ('MELI', 'MELI', 60, 1),
      ('NVDA', 'NVDA', 8, 1),
      ('MSFT', 'MSFT', 30, 1),
      ('KO', 'KO', 5, 1),
      ('AMZN', 'AMZN', 144, 1),
      ('GOOGL', 'GOOGL', 58, 1),
      ('TSLA', 'TSLA', 15, 1);
  `);

  // Cartera: default platform / account per listing (C3.1)
  addColumnIfMissing('cartera_listings', 'default_account_id', 'INTEGER REFERENCES accounts(id) ON DELETE SET NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_cartera_listings_default_account ON cartera_listings(default_account_id);');

  // Cartera: multi-source qualitative profiles (Yahoo, Alpha Vantage, manual)
  addColumnIfMissing('cartera_assets', 'description_yahoo', 'TEXT');
  addColumnIfMissing('cartera_assets', 'description_alphavantage', 'TEXT');
  addColumnIfMissing('cartera_fundamentals', 'description', 'TEXT');
  db.exec('UPDATE cartera_assets SET description_yahoo = description WHERE description_yahoo IS NULL AND description IS NOT NULL;');
  db.exec(`
    UPDATE cartera_assets
    SET description_alphavantage = (
      SELECT description FROM cartera_fundamentals
      WHERE asset_id = cartera_assets.id AND kind = 'overview' AND source = 'alphavantage' AND description IS NOT NULL
      ORDER BY fetched_at DESC, id DESC LIMIT 1
    )
    WHERE description_alphavantage IS NULL
      AND EXISTS (
        SELECT 1 FROM cartera_fundamentals
        WHERE asset_id = cartera_assets.id AND kind = 'overview' AND source = 'alphavantage' AND description IS NOT NULL
      );
  `);

  // Cartera: IBKR importer batches & trade source tracking (C4)
  addColumnIfMissing('cartera_listings', 'ibkr_conid', 'TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_cartera_listings_ibkr_conid ON cartera_listings(ibkr_conid) WHERE ibkr_conid IS NOT NULL;');
  addColumnIfMissing('cartera_trades', 'source', "TEXT NOT NULL DEFAULT 'manual'");
  addColumnIfMissing('cartera_trades', 'external_id', 'TEXT');
  addColumnIfMissing('cartera_trades', 'batch_id', 'INTEGER REFERENCES cartera_import_batches(id) ON DELETE SET NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_cartera_trades_external ON cartera_trades(source, external_id) WHERE external_id IS NOT NULL;');

  // Cartera: SEC EDGAR CIK and 16 STATEMENTS columns (C5.2 B1)
  addColumnIfMissing('cartera_assets', 'cik', 'TEXT');
  addColumnIfMissing('cartera_fundamentals', 'revenue_ttm', 'REAL');
  addColumnIfMissing('cartera_fundamentals', 'nopat_ttm', 'REAL');
  addColumnIfMissing('cartera_fundamentals', 'depreciation_ttm', 'REAL');
  addColumnIfMissing('cartera_fundamentals', 'sbc_ttm', 'REAL');
  addColumnIfMissing('cartera_fundamentals', 'book_value_total', 'REAL');
  addColumnIfMissing('cartera_fundamentals', 'operating_cashflow_ttm', 'REAL');
  addColumnIfMissing('cartera_fundamentals', 'avg_operating_margin_5y', 'REAL');

  // Cartera: 3-pass LLM suggestions columns
  addColumnIfMissing('cartera_llm_suggestions', 'final_recommendation', 'TEXT');
  addColumnIfMissing('cartera_llm_suggestions', 'bull_case', 'TEXT');
  addColumnIfMissing('cartera_llm_suggestions', 'bear_case', 'TEXT');
  addColumnIfMissing('cartera_llm_suggestions', 'riesgos_ruina_json', 'TEXT');
  addColumnIfMissing('cartera_llm_suggestions', 'delta_g5y_bps', 'INTEGER');
  addColumnIfMissing('cartera_llm_suggestions', 'delta_wacc_bps', 'INTEGER');
  addColumnIfMissing('cartera_llm_suggestions', 'cap_years', 'INTEGER');
  addColumnIfMissing('cartera_llm_suggestions', 'adjustment_rationale', 'TEXT');
  addColumnIfMissing('cartera_llm_suggestions', 'base_intrinsic_value', 'REAL');
  addColumnIfMissing('cartera_llm_suggestions', 'stressed_intrinsic_value', 'REAL');
  addColumnIfMissing('cartera_llm_suggestions', 'reasoning_audit', 'TEXT');
  addColumnIfMissing('cartera_llm_suggestions', 'status', "TEXT DEFAULT 'pending'");
  addColumnIfMissing('cartera_llm_suggestions', 'decided_at', 'TEXT');

  // Cartera: Core-Satellite 2-level categories & ETF sector look-through (C6-E2)
  addColumnIfMissing('cartera_categories', 'parent_id', 'INTEGER REFERENCES cartera_categories(id) ON DELETE SET NULL');
  addColumnIfMissing('cartera_categories', 'role_group', "TEXT NOT NULL DEFAULT 'risk'");
  addColumnIfMissing('cartera_categories', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing('cartera_categories', 'exit_rule', 'TEXT');
  addColumnIfMissing('cartera_assets', 'sector_weights_json', 'TEXT');

  // Cartera: Conviction tier & exit rule per asset (C6-E3)
  addColumnIfMissing('cartera_assets', 'conviction_tier', 'TEXT');
  addColumnIfMissing('cartera_assets', 'exit_rule', 'TEXT');

  // Cartera: Daily price variation (C6-E4)
  addColumnIfMissing('cartera_prices', 'prev_close', 'REAL');
  addColumnIfMissing('cartera_prices', 'change_pct', 'REAL');

  // Cartera: Watchlist radar target buy price (C6-E5)
  addColumnIfMissing('cartera_watchlist_items', 'target_buy_price', 'REAL');

  // Cartera: Financial reporting currency for ADR/non-US DCF FX normalization
  addColumnIfMissing('cartera_fundamentals', 'financial_currency', 'TEXT');

  // Cartera: Per-profile strategy playbook & self-contained roles/categories/assets migration (Plan 02)
  addColumnIfMissing('cartera_strategy_profiles', 'playbook_json', 'TEXT');
  migrateStrategyToPerProfile(db);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_cartera_role_groups_profile ON cartera_role_groups(profile_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_cartera_categories_profile ON cartera_categories(profile_id, sort_order);
  `);

  // Cartera: Asset-level risk model (Plan 02b)
  addColumnIfMissing('cartera_assets', 'risk_level', 'TEXT');
  addColumnIfMissing('cartera_categories', 'default_risk_level', 'TEXT');
  addColumnIfMissing('cartera_strategy_profiles', 'risk_caps_json', 'TEXT');

  seedInitialData();
  seedDefaultCashAccount();
}

// Clones roles, 2-level categories (remapping parent_id), strategy targets and profile assets
// from a source profile (or source arrays) into a target secondary profile.
export function cloneLegacyStrategyDataToProfile(dbInstance, {
  targetProfileId,
  sourceRoles,
  sourceCategories,
  sourceProfileAssets
}) {
  const insRole = dbInstance.prepare(`
    INSERT OR IGNORE INTO cartera_role_groups (profile_id, slug, name, color, behavior, sort_order, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const r of sourceRoles) {
    insRole.run(
      targetProfileId,
      r.slug,
      r.name,
      r.color ?? '#3b82f6',
      r.behavior ?? 'structural',
      r.sort_order ?? 0,
      r.created_at ?? new Date().toISOString()
    );
  }

  const insCat = dbInstance.prepare(`
    INSERT INTO cartera_categories (profile_id, name, color, parent_id, role_group, sort_order, exit_rule, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const oldToNewCatId = new Map();

  // Pass 1: top-level categories (parent_id IS NULL)
  for (const c of sourceCategories.filter((x) => x.parent_id == null)) {
    const info = insCat.run(
      targetProfileId,
      c.name,
      c.color ?? '#6366f1',
      null,
      c.role_group ?? 'risk',
      c.sort_order ?? 0,
      c.exit_rule ?? null,
      c.created_at ?? new Date().toISOString()
    );
    oldToNewCatId.set(c.id, Number(info.lastInsertRowid));
  }

  // Pass 2: child categories (parent_id IS NOT NULL)
  for (const c of sourceCategories.filter((x) => x.parent_id != null)) {
    const mappedParent = oldToNewCatId.get(c.parent_id) ?? null;
    const info = insCat.run(
      targetProfileId,
      c.name,
      c.color ?? '#6366f1',
      mappedParent,
      c.role_group ?? 'risk',
      c.sort_order ?? 0,
      c.exit_rule ?? null,
      c.created_at ?? new Date().toISOString()
    );
    oldToNewCatId.set(c.id, Number(info.lastInsertRowid));
  }

  // Remap cartera_strategy_targets for targetProfileId
  const existingTargets = dbInstance.prepare('SELECT * FROM cartera_strategy_targets WHERE profile_id = ?').all(targetProfileId);
  if (existingTargets.length > 0) {
    dbInstance.prepare('DELETE FROM cartera_strategy_targets WHERE profile_id = ?').run(targetProfileId);
    const insTarget = dbInstance.prepare(`
      INSERT OR IGNORE INTO cartera_strategy_targets (profile_id, category_id, min_pct, target_pct, max_pct)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const t of existingTargets) {
      const mappedCat = oldToNewCatId.get(t.category_id);
      if (mappedCat !== undefined) {
        insTarget.run(targetProfileId, mappedCat, t.min_pct, t.target_pct, t.max_pct);
      }
    }
  }

  // Clone cartera_profile_assets with remapped category_id
  const insProfAsset = dbInstance.prepare(`
    INSERT OR IGNORE INTO cartera_profile_assets (profile_id, asset_id, category_id, model_weight_pct, conviction_tier, exit_rule, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const pa of sourceProfileAssets) {
    const mappedCat = pa.category_id != null ? (oldToNewCatId.get(pa.category_id) ?? null) : null;
    insProfAsset.run(
      targetProfileId,
      pa.asset_id,
      mappedCat,
      pa.model_weight_pct ?? null,
      pa.conviction_tier ?? null,
      pa.exit_rule ?? null,
      pa.notes ?? null
    );
  }

  return oldToNewCatId;
}

// Idempotent table-rebuild migration: scopes cartera_role_groups and cartera_categories by profile_id
// (replacing global UNIQUE constraints with UNIQUE(profile_id, slug/name)) and populates cartera_profile_assets.
export function migrateStrategyToPerProfile(dbInstance = db) {
  const catCols = dbInstance.prepare('PRAGMA table_info(cartera_categories)').all();
  const roleCols = dbInstance.prepare('PRAGMA table_info(cartera_role_groups)').all();
  const catHasProfile = catCols.some((c) => c.name === 'profile_id');
  const roleHasProfile = roleCols.some((c) => c.name === 'profile_id');

  if (catHasProfile && roleHasProfile) {
    return { migrated: false };
  }

  // Ensure playbook_json and cartera_profile_assets exist on legacy DBs
  const profCols = dbInstance.prepare('PRAGMA table_info(cartera_strategy_profiles)').all();
  if (!profCols.some((c) => c.name === 'playbook_json')) {
    dbInstance.exec('ALTER TABLE cartera_strategy_profiles ADD COLUMN playbook_json TEXT');
  }
  dbInstance.exec(`
    CREATE TABLE IF NOT EXISTS cartera_profile_assets (
      profile_id INTEGER NOT NULL,
      asset_id INTEGER NOT NULL,
      category_id INTEGER,
      model_weight_pct REAL CHECK(model_weight_pct IS NULL OR (model_weight_pct >= 0 AND model_weight_pct <= 100)),
      conviction_tier TEXT CHECK(conviction_tier IS NULL OR conviction_tier IN ('tier_1', 'tier_2', 'tier_3')),
      exit_rule TEXT,
      notes TEXT,
      updated_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (profile_id, asset_id),
      FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES cartera_categories(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_profile_assets_cat ON cartera_profile_assets(profile_id, category_id);
  `);

  const VALID_TIERS = new Set(['tier_1', 'tier_2', 'tier_3']);

  dbInstance.exec('PRAGMA foreign_keys = OFF;');
  dbInstance.exec('BEGIN;');
  try {
    const oldRoles = dbInstance.prepare('SELECT * FROM cartera_role_groups ORDER BY id ASC').all();
    const oldCats = dbInstance.prepare('SELECT * FROM cartera_categories ORDER BY id ASC').all();
    const profiles = dbInstance.prepare('SELECT * FROM cartera_strategy_profiles ORDER BY is_active DESC, id ASC').all();
    const playbookRow = dbInstance.prepare("SELECT value FROM settings WHERE key = 'cartera_strategy_playbook'").get();
    const classifiedAssets = dbInstance.prepare(`
      SELECT id AS asset_id, category_id, conviction_tier, exit_rule
      FROM cartera_assets
      WHERE category_id IS NOT NULL OR conviction_tier IS NOT NULL OR exit_rule IS NOT NULL
    `).all();

    const hasPrevData = oldRoles.length > 0 || oldCats.length > 0 || classifiedAssets.length > 0 || Boolean(playbookRow?.value);
    let activeProfileId = null;

    if (profiles.length === 0) {
      if (hasPrevData) {
        const info = dbInstance.prepare(`
          INSERT INTO cartera_strategy_profiles (name, is_active, band_margin_pct, cash_min_pct, cash_max_pct, playbook_json)
          VALUES ('Principal', 1, 0.5, 0, 0, ?)
        `).run(playbookRow?.value ?? null);
        activeProfileId = Number(info.lastInsertRowid);
      }
    } else {
      const activeProf = profiles.find((p) => p.is_active === 1) || profiles[0];
      activeProfileId = activeProf.id;
      if (activeProf.is_active !== 1) {
        dbInstance.prepare('UPDATE cartera_strategy_profiles SET is_active = 1 WHERE id = ?').run(activeProfileId);
      }
      if (playbookRow?.value && !activeProf.playbook_json) {
        dbInstance.prepare('UPDATE cartera_strategy_profiles SET playbook_json = ? WHERE id = ?').run(playbookRow.value, activeProfileId);
      }
    }

    // Rebuild cartera_role_groups preserving exact IDs for activeProfileId
    if (!roleHasProfile) {
      dbInstance.exec(`
        CREATE TABLE cartera_role_groups_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          profile_id INTEGER NOT NULL,
          slug TEXT NOT NULL COLLATE NOCASE,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#3b82f6',
          behavior TEXT NOT NULL DEFAULT 'structural' CHECK(behavior IN ('structural', 'tactical', 'discarded')),
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(profile_id, slug),
          FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE
        );
      `);
      if (activeProfileId !== null && oldRoles.length > 0) {
        const ins = dbInstance.prepare(`
          INSERT INTO cartera_role_groups_new (id, profile_id, slug, name, color, behavior, sort_order, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const r of oldRoles) {
          ins.run(
            r.id,
            activeProfileId,
            r.slug,
            r.name,
            r.color ?? '#3b82f6',
            r.behavior ?? 'structural',
            r.sort_order ?? 0,
            r.created_at ?? new Date().toISOString()
          );
        }
      }
      dbInstance.exec('DROP TABLE cartera_role_groups;');
      dbInstance.exec('ALTER TABLE cartera_role_groups_new RENAME TO cartera_role_groups;');
      dbInstance.exec('CREATE INDEX IF NOT EXISTS idx_cartera_role_groups_profile ON cartera_role_groups(profile_id, sort_order);');
    }

    // Rebuild cartera_categories preserving exact IDs for activeProfileId
    if (!catHasProfile) {
      dbInstance.exec(`
        CREATE TABLE cartera_categories_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          profile_id INTEGER NOT NULL,
          name TEXT NOT NULL COLLATE NOCASE,
          color TEXT NOT NULL DEFAULT '#6366f1',
          parent_id INTEGER,
          role_group TEXT NOT NULL DEFAULT 'risk',
          sort_order INTEGER NOT NULL DEFAULT 0,
          exit_rule TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(profile_id, name),
          FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE,
          FOREIGN KEY (parent_id) REFERENCES cartera_categories(id) ON DELETE SET NULL
        );
      `);
      if (activeProfileId !== null && oldCats.length > 0) {
        const ins = dbInstance.prepare(`
          INSERT INTO cartera_categories_new (id, profile_id, name, color, parent_id, role_group, sort_order, exit_rule, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const c of oldCats) {
          ins.run(
            c.id,
            activeProfileId,
            c.name,
            c.color ?? '#6366f1',
            c.parent_id ?? null,
            c.role_group ?? 'risk',
            c.sort_order ?? 0,
            c.exit_rule ?? null,
            c.created_at ?? new Date().toISOString()
          );
        }
      }
      dbInstance.exec('DROP TABLE cartera_categories;');
      dbInstance.exec('ALTER TABLE cartera_categories_new RENAME TO cartera_categories;');
      dbInstance.exec('CREATE INDEX IF NOT EXISTS idx_cartera_categories_profile ON cartera_categories(profile_id, sort_order);');
    }

    // Populate cartera_profile_assets for activeProfileId
    const activeProfileAssets = [];
    if (activeProfileId !== null && classifiedAssets.length > 0) {
      const insPA = dbInstance.prepare(`
        INSERT OR IGNORE INTO cartera_profile_assets (profile_id, asset_id, category_id, conviction_tier, exit_rule)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const a of classifiedAssets) {
        const tier = VALID_TIERS.has(a.conviction_tier) ? a.conviction_tier : null;
        insPA.run(activeProfileId, a.asset_id, a.category_id ?? null, tier, a.exit_rule ?? null);
        activeProfileAssets.push({
          asset_id: a.asset_id,
          category_id: a.category_id ?? null,
          model_weight_pct: null,
          conviction_tier: tier,
          exit_rule: a.exit_rule ?? null,
          notes: null
        });
      }
    }

    // Clone roles, categories, remapped targets and profile assets for any secondary profiles
    for (const p of profiles) {
      if (p.id === activeProfileId) continue;
      cloneLegacyStrategyDataToProfile(dbInstance, {
        targetProfileId: p.id,
        sourceRoles: oldRoles,
        sourceCategories: oldCats,
        sourceProfileAssets: activeProfileAssets
      });
    }

    dbInstance.exec('COMMIT;');
  } catch (err) {
    dbInstance.exec('ROLLBACK;');
    throw err;
  } finally {
    dbInstance.exec('PRAGMA foreign_keys = ON;');
  }

  return { migrated: true };
}

export function seedDefaultCashAccount(dbInstance = db) {
  const seededRow = dbInstance
    .prepare("SELECT value FROM settings WHERE key = 'default_accounts_seeded'")
    .get();
  if (seededRow) return false;

  const accCount = dbInstance.prepare('SELECT COUNT(*) AS count FROM accounts').get()?.count || 0;
  const txCount = dbInstance.prepare('SELECT COUNT(*) AS count FROM transactions').get()?.count || 0;

  let created = false;
  dbInstance.exec('BEGIN');
  try {
    if (accCount === 0 && txCount === 0) {
      dbInstance.prepare(`
        INSERT OR IGNORE INTO accounts (name, type, include_in_portfolio, color, is_active, display_order)
        VALUES ('Efectivo', 'cash', 0, '#10b981', 1, 1)
      `).run();

      const efectivoAcc = dbInstance
        .prepare("SELECT id FROM accounts WHERE name = 'Efectivo' COLLATE NOCASE")
        .get();
      if (efectivoAcc) {
        dbInstance.prepare(`
          INSERT OR IGNORE INTO payment_method_accounts (payment_method, account_id)
          VALUES ('Efectivo', ?)
        `).run(efectivoAcc.id);
        created = true;
      }
    }

    dbInstance.prepare(`
      INSERT OR IGNORE INTO settings (key, value)
      VALUES ('default_accounts_seeded', '1')
    `).run();

    dbInstance.exec('COMMIT');
  } catch (err) {
    dbInstance.exec('ROLLBACK');
    throw err;
  }

  return created;
}

function seedInitialData() {
  const catCountStmt = db.prepare('SELECT COUNT(*) as count FROM categories');
  const countRow = catCountStmt.get();
  if (!countRow || countRow.count === 0) {
    const insertCategory = db.prepare(`
      INSERT INTO categories (name, type, icon, color, is_default)
      VALUES (?, ?, ?, ?, 1)
    `);

    const insertSubdivision = db.prepare(`
    INSERT INTO subdivisions (category_id, name, is_default)
    VALUES (?, ?, 1)
  `);

    // Default Categories & Subdivisions for Ingresos
    const defaultIncomes = [
      {
        name: 'Sueldo / Salario Fijo',
        icon: 'Briefcase',
        color: '#10b981', // green
        subdivisions: ['Sueldo Neto', 'Aguinaldo (SAC)', 'Bono / Incentivo', 'Horas Extras']
      },
      {
        name: 'Ganancia Irregular',
        icon: 'TrendingUp',
        color: '#06b6d4', // cyan
        subdivisions: ['Freelance / Proyectos', 'Comisiones de Venta', 'Changas / Asesorías', 'Ventas Particulares']
      },
      {
        name: 'Inversiones y Rentas',
        icon: 'Landmark',
        color: '#8b5cf6', // purple
        subdivisions: ['Rendimientos Billeteras (MP/Lemon)', 'Plazo Fijo / Intereses', 'Cripto / Acciones', 'Alquiler Cobrado']
      },
      {
        name: 'Otros Ingresos',
        icon: 'Gift',
        color: '#14b8a6', // teal
        subdivisions: ['Regalos / Premios', 'Reintegros / Cashback', 'Préstamos Recibidos', 'Varios']
      }
    ];

    // Default Categories & Subdivisions for Gastos
    const defaultExpenses = [
      {
        name: 'Vivienda y Servicios',
        icon: 'Home',
        color: '#f97316', // orange
        subdivisions: ['Alquiler', 'Expensas', 'Luz / Electricidad', 'Gas', 'Agua', 'Internet / Cable', 'Mantenimiento Hogar']
      },
      {
        name: 'Alimentación',
        icon: 'ShoppingBag',
        color: '#ef4444', // red
        subdivisions: ['Supermercado', 'Carnicería / Verdulería', 'Panadería / Kiosco', 'Delivery / Comida al paso', 'Almacén']
      },
      {
        name: 'Transporte',
        icon: 'Car',
        color: '#3b82f6', // blue
        subdivisions: ['Combustible', 'Transporte Público (SUBE)', 'Taxi / Uber / Cabify', 'Mantenimiento / Taller', 'Seguro Auto/Moto', 'Peajes / Estacionamiento']
      },
      {
        name: 'Salud y Cuidado Personal',
        icon: 'HeartPulse',
        color: '#ec4899', // pink
        subdivisions: ['Farmacia / Medicamentos', 'Prepaga / Obra Social', 'Consultas Médicas', 'Peluquería / Estética', 'Gimnasio']
      },
      {
        name: 'Ocio y Salidas',
        icon: 'Film',
        color: '#a855f7', // purple-pink
        subdivisions: ['Salidas / Restaurantes / Bares', 'Streaming (Netflix, Spotify, etc.)', 'Cine / Teatro / Eventos', 'Juegos / Hobbies']
      },
      {
        name: 'Gastos Hormiga',
        icon: 'Coffee',
        color: '#f59e0b', // amber
        subdivisions: ['Café al paso', 'Kiosco / Golosinas / Alfajor', 'Propinas', 'Antojos y Snacks', 'Cigarrillos', 'Compras impulsivas menores']
      },
      {
        name: 'Educación',
        icon: 'GraduationCap',
        color: '#6366f1', // indigo
        subdivisions: ['Cursos / Capacitaciones', 'Libros / Cuadernos', 'Cuota Instituto / Universidad']
      },
      {
        name: 'Finanzas e Impuestos',
        icon: 'FileText',
        color: '#64748b', // slate
        subdivisions: ['Monotributo / Impuestos', 'Mantenimiento de Cuenta', 'Cuotas de Tarjeta de Crédito']
      }
    ];

    for (const cat of defaultIncomes) {
      const res = insertCategory.run(cat.name, 'ingreso', cat.icon, cat.color);
      const catId = res.lastInsertRowid;
      for (const sub of cat.subdivisions) {
        insertSubdivision.run(catId, sub);
      }
    }

    for (const cat of defaultExpenses) {
      const res = insertCategory.run(cat.name, 'gasto', cat.icon, cat.color);
      const catId = res.lastInsertRowid;
      for (const sub of cat.subdivisions) {
        insertSubdivision.run(catId, sub);
      }
    }
  }

  /*

  // Insert default settings
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('currency_symbol', '$');
  insertSetting.run('currency_code', 'ARS');
  insertSetting.run('monthly_budget_target', '0');
  insertSetting.run('ant_expense_threshold', '5000'); // transactions under $5000 can be considered micro-expenses
  insertSetting.run('consolidation_rate_type', 'ccl'); // 'ccl' | 'cripto'
  insertSetting.run('usdt_usd_rate', '1');             // USDT -> USD multiplier

  // Seed initial sample fixed expenses if none exist
  const feCount = db.prepare('SELECT COUNT(*) as count FROM fixed_expenses').get();
  if (!feCount || feCount.count === 0) {
    const vivCat = db.prepare("SELECT id FROM categories WHERE name = 'Vivienda y Servicios'").get();
    const ocioCat = db.prepare("SELECT id FROM categories WHERE name = 'Ocio y Salidas'").get();
    const alqSub = db.prepare("SELECT id FROM subdivisions WHERE name = 'Alquiler'").get();
    const expSub = db.prepare("SELECT id FROM subdivisions WHERE name = 'Expensas'").get();
    const netSub = db.prepare("SELECT id FROM subdivisions WHERE name = 'Internet / Cable'").get();
    const streamSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Streaming%'").get();

    const sampleFEs = [
      { name: 'Alquiler Depto', cat: vivCat?.id, sub: alqSub?.id, day: 10, amount: 250000 },
      { name: 'Expensas Edificio', cat: vivCat?.id, sub: expSub?.id, day: 15, amount: 45000 },
      { name: 'Internet Fibra Óptica', cat: vivCat?.id, sub: netSub?.id, day: 12, amount: 18500 },
      { name: 'Spotify / Streaming', cat: ocioCat?.id, sub: streamSub?.id, day: 5, amount: 4500 }
    ];

    const currentMonth = new Date().toISOString().slice(0, 7);
    const insertFE = db.prepare('INSERT INTO fixed_expenses (name, category_id, subdivision_id, due_day) VALUES (?, ?, ?, ?)');
    const insertFEV = db.prepare('INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from, effective_to) VALUES (?, ?, ?, NULL)');

    for (const sfe of sampleFEs) {
      const info = insertFE.run(sfe.name, sfe.cat || null, sfe.sub || null, sfe.day);
      insertFEV.run(info.lastInsertRowid, sfe.amount, currentMonth);
    }
  }

  // Seed a couple of initial sample transactions if empty
  const txCount = db.prepare('SELECT COUNT(*) as count FROM transactions').get();
  if (!txCount || txCount.count === 0) {
    const sueldoCat = db.prepare("SELECT id FROM categories WHERE name LIKE '%Sueldo%'").get();
    const sueldoSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Sueldo Neto%'").get();
    const irregCat = db.prepare("SELECT id FROM categories WHERE name LIKE '%Ganancia Irregular%'").get();
    const freeSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Freelance%'").get();
    const hormigaCat = db.prepare("SELECT id FROM categories WHERE name = 'Gastos Hormiga'").get();
    const cafeSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Café%'").get();
    const kioscoSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Kiosco%'").get();
    const comidaCat = db.prepare("SELECT id FROM categories WHERE name = 'Alimentación'").get();
    const superSub = db.prepare("SELECT id FROM subdivisions WHERE name = 'Supermercado'").get();

    const today = new Date().toISOString().slice(0, 10);
    const insertTx = db.prepare(`
      INSERT INTO transactions (type, amount, date, time, category_id, subdivision_id, description, payment_method, is_microexpense)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Incomes
    insertTx.run('ingreso', 680000, today, '09:00', sueldoCat?.id, sueldoSub?.id, 'Cobro de Sueldo Mensual', 'Banco Santander', 0);
    insertTx.run('ingreso', 95000, today, '14:30', irregCat?.id, freeSub?.id, 'Cobro Proyecto Diseño Freelance', 'Mercado Pago', 0);

    // Variable & Ant expenses
    insertTx.run('gasto', 38200, today, '11:15', comidaCat?.id, superSub?.id, 'Compra semanal Supermercado Coto', 'Mercado Pago', 0);
    insertTx.run('gasto', 2800, today, '10:00', hormigaCat?.id, cafeSub?.id, 'Café latte + medialuna al paso', 'Mercado Pago', 1);
    insertTx.run('gasto', 1500, today, '16:45', hormigaCat?.id, kioscoSub?.id, 'Alfajor y gaseosa en el kiosco', 'Efectivo', 1);
  }

  // Seed sample installment plans if empty
  const instCount = db.prepare('SELECT COUNT(*) as count FROM installments').get();
  if (!instCount || instCount.count === 0) {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const insertInst = db.prepare(`
      INSERT INTO installments (
        description, total_amount, installment_amount, total_installments,
        start_month, end_month, due_day, card_or_entity, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    // Plan 1: 6 cuotas de $60.000 = $360.000 (Mes actual a Mes actual + 5)
    const [currY, currM] = currentMonth.split('-').map(Number);
    const endM1Date = new Date(currY, currM - 1 + 5, 1);
    const endM1 = `${endM1Date.getFullYear()}-${String(endM1Date.getMonth() + 1).padStart(2, '0')}`;
    insertInst.run('Smart TV Samsung 55 UHD', 360000, 60000, 6, currentMonth, endM1, 10, 'Visa Santander');

    // Plan 2: 3 cuotas de $40.000 = $120.000
    const endM2Date = new Date(currY, currM - 1 + 2, 1);
    const endM2 = `${endM2Date.getFullYear()}-${String(endM2Date.getMonth() + 1).padStart(2, '0')}`;
    insertInst.run('Zapatillas Running Asics', 120000, 40000, 3, currentMonth, endM2, 15, 'Mastercard Mercado Pago');
  }

  // Ensure "Pago de obligaciones" category and subdivisions for all active cards exist, and backfill installments
  try {
    const { categoryId: obligationsCatId } = getOrCreateObligationsCategory(db, 'Tarjeta de Crédito');

    // Create subdivisions for all active credit cards
    const activeCards = db.prepare('SELECT name FROM credit_cards WHERE is_active = 1').all();
    for (const card of activeCards) {
      getOrCreateObligationsCategory(db, card.name);
    }

    // Reassign/backfill installments to their specific card subdivision
    const allInsts = db.prepare('SELECT id, card_or_entity FROM installments').all();
    for (const inst of allInsts) {
      const { categoryId, subdivisionId } = getOrCreateObligationsCategory(db, inst.card_or_entity);
      db.prepare(`
        UPDATE installments 
        SET category_id = ?, subdivision_id = ? 
        WHERE id = ?
      `).run(categoryId, subdivisionId, inst.id);
    }

    // Synchronize any existing transactions linked to installment payments
    const linkedTx = db.prepare(`
      SELECT p.transaction_id, i.category_id, i.subdivision_id
      FROM installment_payments p
      JOIN installments i ON p.installment_id = i.id
      WHERE p.transaction_id IS NOT NULL
    `).all();
    for (const ltx of linkedTx) {
      db.prepare('UPDATE transactions SET category_id = ?, subdivision_id = ? WHERE id = ?')
        .run(ltx.category_id, ltx.subdivision_id, ltx.transaction_id);
    }
  } catch (err) {
    console.error('Error initializing Pago de obligaciones category and subdivisions:', err);
  }

  console.log('Database seeded with default categories, subdivisions, sample records, and installments.');
  */
}

// Runs fn inside a SQLite transaction. Rolls back and rethrows on error.
export function withTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Idempotent ALTER TABLE ... ADD COLUMN (CREATE TABLE IF NOT EXISTS does not add columns).
export function addColumnIfMissing(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

// When a test file is executed standalone without run-tests.js, auto-initialize
// the schema and minimal fixtures on the throwaway database.
if (isStandaloneTest) {
  initDatabase();
  db.exec(`
    INSERT OR IGNORE INTO accounts (id, name, type, include_in_portfolio, is_active) VALUES
      (1, 'Efectivo', 'cash', 0, 1),
      (2, 'Mercado Pago', 'wallet', 0, 1),
      (3, 'Ualá', 'wallet', 0, 1),
      (4, 'Supervielle', 'bank', 0, 1);

    INSERT OR IGNORE INTO credit_cards (id, name, brand, closing_day, due_day, is_active) VALUES
      (1, 'Visa Galicia', 'visa', 20, 5, 1);
  `);
  process.on('exit', () => {
    try {
      if (fs.existsSync(dbPath)) {
        fs.unlinkSync(dbPath);
      }
    } catch {
      // Ignore cleanup error on process exit
    }
  });
}



# F2A · Activos, trades, posiciones y rentas (backend)

**Branch:** `feat/inv-f2a-inversiones-backend`
**Objetivo:** catálogo de instrumentos, compras y ventas con **PPP calculado por replay**, posiciones valuadas, dividendos y cupones (con ingreso espejo opcional) y resumen de cartera. Completar los activos en `/net-worth`. **Sin frontend.**

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-inversiones/F1A_cuentas_backend.md` (patrones de rutas, ledger y warnings)
- `server/routes/accounts.js`, `server/utils/ledger.js`, `server/services/portfolio.js`, `server/services/portfolioQueries.js`, `server/routes/settings.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR: 3 tablas nuevas |
| `server/services/portfolio.js` | MODIFICAR: agregar funciones **al final** |
| `server/services/portfolio.test.js` | MODIFICAR: cambiar import + agregar tests al final |
| `server/services/portfolioQueries.js` | MODIFICAR: agregar funciones al final + 1 import |
| `server/routes/investments.js` | CREAR |
| `server/routes/accounts.js` | MODIFICAR: solo `/net-worth` (T6) |
| `server/index.js` | MODIFICAR: registrar router |
| `server/routes/settings.js` | MODIFICAR: `PATRIMONIO_TABLES` y versión |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No persistir PPP, costo, cantidad total ni PnL: se calculan siempre con `replayPositions`.
- No usar `Number()`/`parseFloat()` sobre `quantity`. Usar `dec()`, `normalizeQty()` e `isValidQuantity()`.
- No implementar obtención automática de precios (price_source queda siempre `'manual'`).
- No crear tablas de estrategias.

---

## T1 · Tablas en `server/db.js`
En `initDatabase()`, **después** del bloque `// --- Patrimonio module ...` de F1A y **antes** de `seedInitialData();`:

```js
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
```
**Commit:** `feat(inv-f2a): T1 tablas de activos, trades y rentas`

---

## T2 · Funciones puras en `server/services/portfolio.js` + tests

Agregar **al final** de `server/services/portfolio.js`, exactamente:

```js
// ===================== F2A: trades, positions, valuation =====================

// Cash impact of one trade in the asset currency (negative = debit). Returns a Big.
export function tradeCashAmount(trade, priceDivisor = 1) {
  const gross = dec(trade.quantity).times(dec(trade.price)).div(dec(priceDivisor));
  const fee = dec(trade.fee || 0);
  return trade.trade_type === 'buy' ? gross.plus(fee).times(-1) : gross.minus(fee);
}

export class InsufficientQuantityError extends Error {
  constructor({ tradeId, date, requested, available }) {
    super(`Insufficient quantity on ${date}: requested ${requested}, available ${available}`);
    this.code = 'INSUFFICIENT_QUANTITY';
    this.tradeId = tradeId;
    this.date = date;
    this.requested = requested;
    this.available = available;
  }
}

// Replays the trades of ONE (asset, account) pair using weighted average cost.
// trades: [{ id, trade_type, quantity (string), price, fee, date }]
export function replayPositions(trades, priceDivisor = 1) {
  const sorted = [...trades].sort((a, b) =>
    a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1));

  let qty = dec(0);
  let cost = dec(0);
  let realized = dec(0);
  let openedAt = null;
  const tradeResults = {};

  for (const t of sorted) {
    const q = dec(t.quantity);
    const cash = tradeCashAmount(t, priceDivisor);

    if (t.trade_type === 'buy') {
      cost = cost.plus(cash.times(-1));
      qty = qty.plus(q);
      if (openedAt === null) openedAt = t.date;
      tradeResults[t.id] = { cash_amount: toNumber(cash), realized_pnl: null };
    } else {
      if (q.gt(qty)) {
        throw new InsufficientQuantityError({
          tradeId: t.id, date: t.date, requested: normalizeQty(q), available: normalizeQty(qty)
        });
      }
      const costOut = q.eq(qty) ? cost : cost.times(q).div(qty);
      const pnl = cash.minus(costOut);
      realized = realized.plus(pnl);
      cost = cost.minus(costOut);
      qty = qty.minus(q);
      if (qty.eq(0)) {
        cost = dec(0);
        openedAt = null;
      }
      tradeResults[t.id] = { cash_amount: toNumber(cash), realized_pnl: toNumber(pnl) };
    }
  }

  return {
    quantity: normalizeQty(qty),
    cost_basis: toNumber(cost),
    avg_price: qty.gt(0) ? toNumber(cost.times(dec(priceDivisor)).div(qty)) : null,
    realized_pnl: toNumber(realized),
    is_closed: qty.eq(0),
    opened_at: openedAt,
    trade_results: tradeResults
  };
}

// Whole days between two 'YYYY-MM-DD' dates (b - a), never negative.
export function daysBetween(a, b) {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86400000));
}

// Market value of a position (in the asset currency).
// asset: { asset_type, current_price, price_divisor, rate_tna, maturity_date }
export function valuate(position, asset, today) {
  if (position.is_closed) {
    return { value: 0, valued_at_cost: false, unrealized_pnl: 0, unrealized_pnl_pct: null };
  }
  let value = null;
  if (asset.asset_type === 'plazo_fijo' && asset.rate_tna != null && position.opened_at) {
    const end = asset.maturity_date && asset.maturity_date < today ? asset.maturity_date : today;
    const days = daysBetween(position.opened_at, end);
    value = position.cost_basis * (1 + (asset.rate_tna / 100) * (days / 365));
  } else if (asset.current_price != null) {
    value = toNumber(dec(position.quantity).times(dec(asset.current_price)).div(dec(asset.price_divisor || 1)));
  }
  const valuedAtCost = value === null;
  if (valuedAtCost) value = position.cost_basis;
  const unrealized = value - position.cost_basis;
  return {
    value,
    valued_at_cost: valuedAtCost,
    unrealized_pnl: unrealized,
    unrealized_pnl_pct: position.cost_basis > 0 ? (unrealized / position.cost_basis) * 100 : null
  };
}
```

En `server/services/portfolio.test.js`:
1. Reemplazar la línea de import por:
```js
import {
  toUsd, toBase, conversionRate, computeUsdAverage,
  tradeCashAmount, replayPositions, valuate, daysBetween
} from './portfolio.js';
```
2. Agregar **al final**:
```js
// ---------------- F2A ----------------
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);
const T = (id, trade_type, quantity, price, fee, date) => ({ id, trade_type, quantity, price, fee, date });

test('AAPL case from the original plan (PPP 150.15 -> 160.15, PnL 98.25)', () => {
  const t1 = T(1, 'buy', '10', 150, 1.5, '2026-01-01');
  const t2 = T(2, 'buy', '10', 170, 1.5, '2026-01-02');
  const t3 = T(3, 'sell', '5', 180, 1, '2026-01-03');
  assert.equal(replayPositions([t1]).avg_price, 150.15);
  assert.equal(replayPositions([t1, t2]).avg_price, 160.15);
  const r = replayPositions([t1, t2, t3]);
  assert.equal(r.trade_results[3].realized_pnl, 98.25);
  assert.equal(r.realized_pnl, 98.25);
  assert.equal(r.avg_price, 160.15);
  assert.equal(r.cost_basis, 2402.25);
  assert.equal(r.quantity, '15');
  assert.equal(r.trade_results[1].cash_amount, -1501.5);
  assert.equal(r.trade_results[3].cash_amount, 899);
});

test('BTC with 12 decimals keeps exact quantity', () => {
  const r = replayPositions([T(1, 'buy', '0.000045123987', 65000, 0.5, '2026-01-01')]);
  assert.equal(r.quantity, '0.000045123987');
  close(r.cost_basis, 3.433059155);
  close(r.avg_price, 76080.58115520688, 1e-6);
});

test('buy 0.1 + 0.2 and sell 0.3 closes the position exactly', () => {
  const r = replayPositions([
    T(1, 'buy', '0.1', 10, 0, '2026-01-01'),
    T(2, 'buy', '0.2', 10, 0, '2026-01-02'),
    T(3, 'sell', '0.3', 12, 0, '2026-01-03')
  ]);
  assert.equal(r.quantity, '0');
  assert.equal(r.is_closed, true);
  assert.equal(r.cost_basis, 0);
  assert.equal(r.avg_price, null);
  close(r.realized_pnl, 0.6);
});

test('big quantity keeps all digits', () => {
  const r = replayPositions([T(1, 'buy', '123456789.123456789012', 0.00001, 0, '2026-01-01')]);
  assert.equal(r.quantity, '123456789.123456789012');
});

test('selling more than held throws INSUFFICIENT_QUANTITY', () => {
  assert.throws(
    () => replayPositions([T(1, 'buy', '1', 10, 0, '2026-01-01'), T(2, 'sell', '2', 10, 0, '2026-01-02')]),
    (err) => err.code === 'INSUFFICIENT_QUANTITY' && err.tradeId === 2 && err.available === '1'
  );
});

test('trades are replayed by date, not by insertion order (backdated buy)', () => {
  const r = replayPositions([
    T(1, 'buy', '10', 100, 0, '2026-01-01'),
    T(2, 'sell', '10', 120, 0, '2026-03-01'),
    T(3, 'buy', '10', 80, 0, '2026-02-01') // loaded later but happened before the sell
  ]);
  assert.equal(r.trade_results[2].realized_pnl, 300);
  assert.equal(r.quantity, '10');
  assert.equal(r.avg_price, 90);
});

test('removing a middle trade recomputes the average', () => {
  const r = replayPositions([T(1, 'buy', '10', 150, 1.5, '2026-01-01'), T(3, 'sell', '5', 180, 1, '2026-01-03')]);
  assert.equal(r.avg_price, 150.15);
  assert.equal(r.trade_results[3].realized_pnl, 148.25);
});

test('bonds use price_divisor 100', () => {
  const cash = tradeCashAmount(T(1, 'buy', '1000', 58.2, 0, '2026-01-01'), 100);
  assert.equal(Number(cash.toString()), -582);
  const pos = replayPositions([T(1, 'buy', '1000', 58.2, 0, '2026-01-01')], 100);
  assert.equal(pos.cost_basis, 582);
  assert.equal(pos.avg_price, 58.2);
  const v = valuate(pos, { asset_type: 'bond', current_price: 61.3, price_divisor: 100 }, '2026-02-01');
  assert.equal(v.value, 613);
  close(v.unrealized_pnl, 31);
});

test('valuate: no price -> valued at cost; plazo fijo accrues TNA', () => {
  const pos = replayPositions([T(1, 'buy', '1000000', 1, 0, '2026-01-01')]);
  const noPrice = valuate(pos, { asset_type: 'stock', current_price: null, price_divisor: 1 }, '2026-02-01');
  assert.equal(noPrice.valued_at_cost, true);
  assert.equal(noPrice.value, 1000000);

  const pf = valuate(pos, { asset_type: 'plazo_fijo', current_price: null, price_divisor: 1, rate_tna: 36.5, maturity_date: '2026-01-31' }, '2026-03-01');
  close(pf.value, 1030000); // capped at maturity: 30 days * 36.5% / 365 = 3%
  assert.equal(daysBetween('2026-01-01', '2026-01-31'), 30);
});
```

**Check:** `npm test` → 19 pass, 0 fail.
**Commit:** `feat(inv-f2a): T2 replay de trades, valuación y tests`

---

## T3 · Consultas de posiciones en `server/services/portfolioQueries.js`
1. Cambiar los imports del archivo a:
```js
import { db } from '../db.js';
import { todayISO } from '../utils/validation.js';
import { replayPositions, valuate, daysBetween } from './portfolio.js';
```
2. Agregar **al final**, exactamente:
```js
export function getAsset(id) {
  return db.prepare('SELECT * FROM investment_assets WHERE id = ?').get(Number(id)) || null;
}

// All trades of one (asset, account) pair, ready for replayPositions.
export function getPositionTrades(assetId, accountId) {
  return db.prepare(`
    SELECT id, trade_type, quantity, price, fee, date
    FROM asset_trades
    WHERE asset_id = ? AND account_id = ?
  `).all(assetId, accountId);
}

// Positions grouped by (asset, account), replayed and valued in the asset currency.
// filters: { accountId, assetType, assetId, includeClosed }
export function loadPositions({ accountId = null, assetType = null, assetId = null, includeClosed = false } = {}) {
  const today = todayISO();
  let sql = `
    SELECT t.id, t.asset_id, t.account_id, t.trade_type, t.quantity, t.price, t.fee, t.date,
           a.ticker, a.name AS asset_name, a.asset_type, a.currency, a.exchange, a.isin,
           a.price_divisor, a.current_price, a.last_price_date, a.rate_tna, a.maturity_date,
           ac.name AS account_name, ac.include_in_portfolio
    FROM asset_trades t
    JOIN investment_assets a ON a.id = t.asset_id
    JOIN accounts ac ON ac.id = t.account_id
    WHERE 1=1
  `;
  const params = [];
  if (accountId) { sql += ' AND t.account_id = ?'; params.push(Number(accountId)); }
  if (assetType) { sql += ' AND a.asset_type = ?'; params.push(assetType); }
  if (assetId) { sql += ' AND t.asset_id = ?'; params.push(Number(assetId)); }

  const rows = db.prepare(sql).all(...params);
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.asset_id}:${r.account_id}`;
    if (!groups.has(key)) groups.set(key, { info: r, trades: [] });
    groups.get(key).trades.push(r);
  }

  const positions = [];
  for (const { info, trades } of groups.values()) {
    const replay = replayPositions(trades, info.price_divisor);
    if (replay.is_closed && !includeClosed) continue;
    const valuation = valuate(replay, info, today);
    positions.push({
      asset_id: info.asset_id,
      ticker: info.ticker,
      asset_name: info.asset_name,
      asset_type: info.asset_type,
      currency: info.currency,
      exchange: info.exchange,
      isin: info.isin,
      price_divisor: info.price_divisor,
      account_id: info.account_id,
      account_name: info.account_name,
      include_in_portfolio: info.include_in_portfolio,
      quantity: replay.quantity,
      avg_price: replay.avg_price,
      cost_basis: replay.cost_basis,
      realized_pnl: replay.realized_pnl,
      is_closed: replay.is_closed,
      opened_at: replay.opened_at,
      current_price: info.current_price,
      last_price_date: info.last_price_date,
      price_is_stale: info.asset_type !== 'plazo_fijo'
        && (!info.last_price_date || daysBetween(info.last_price_date, today) > 7),
      ...valuation,
      trade_results: replay.trade_results
    });
  }

  const typeOrder = ['stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other'];
  positions.sort((a, b) =>
    typeOrder.indexOf(a.asset_type) - typeOrder.indexOf(b.asset_type)
    || a.ticker.localeCompare(b.ticker)
    || a.account_name.localeCompare(b.account_name));
  return positions;
}

// Net contributions per currency into portfolio accounts (include_in_portfolio = 1):
// + opening/adjustment movements of portfolio accounts
// + transfers from non-portfolio accounts into portfolio accounts
// - transfers from portfolio accounts to non-portfolio accounts
export function getNetContributions(until = todayISO()) {
  const result = { ARS: 0, USD: 0, USDT: 0 };
  const own = db.prepare(`
    SELECT m.currency, COALESCE(SUM(m.amount), 0) AS total
    FROM account_movements m JOIN accounts a ON a.id = m.account_id
    WHERE a.include_in_portfolio = 1 AND m.kind IN ('opening', 'adjustment') AND m.date <= ?
    GROUP BY m.currency
  `).all(until);
  const transfers = (fromPortfolio, toPortfolio) => db.prepare(`
    SELECT t.currency, COALESCE(SUM(t.amount_credited), 0) AS total
    FROM account_transfers t
    JOIN accounts s ON s.id = t.source_account_id
    JOIN accounts d ON d.id = t.target_account_id
    WHERE s.include_in_portfolio = ? AND d.include_in_portfolio = ? AND t.date <= ?
    GROUP BY t.currency
  `).all(fromPortfolio, toPortfolio, until);

  for (const r of own) result[r.currency] += r.total;
  for (const r of transfers(0, 1)) result[r.currency] += r.total;
  for (const r of transfers(1, 0)) result[r.currency] -= r.total;
  return result;
}
```

**Check:** `node -e "import('./server/services/portfolioQueries.js').then(m => console.log(m.loadPositions().length))"` no tira error.
**Commit:** `feat(inv-f2a): T3 consultas de posiciones y aportes netos`

---

## T4 · Router `server/routes/investments.js`: activos y posiciones

Imports:
```js
import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { dec, isValidQuantity, normalizeQty, roundMoney, toNumber } from '../utils/decimal.js';
import { todayISO, isValidCurrency, isValidDate, parseMoney, parseBoolInt, cleanText } from '../utils/validation.js';
import { insertMovement, deleteMovementsFor, getAllBalances, negativeBalanceWarnings } from '../utils/ledger.js';
import { tradeCashAmount, replayPositions, toBase } from '../services/portfolio.js';
import {
  getUsdtUsdRate, resolveRateType, getLatestRate, getAccount, getActiveAccount,
  getAsset, getPositionTrades, loadPositions, getNetContributions
} from '../services/portfolioQueries.js';

const router = Router();
const ASSET_TYPES = ['stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other'];
const YIELD_TYPES = ['dividend', 'coupon', 'interest', 'amortization', 'other'];
const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
const round8 = (n) => (n === null || n === undefined ? null : Math.round(n * 1e8) / 1e8);
const round2 = (n) => (n === null || n === undefined ? null : Math.round(n * 100) / 100);
```

**Orden de rutas en el archivo:** `/assets…` → `/positions` → `/trades…` → `/yields…` → `/summary`.

### 4.1 `GET /api/investments/assets`
Query: `asset_type?`, `q?` (busca con `LIKE` en `ticker`, `name` e `isin`), `include_inactive?` (`'1'`). `ORDER BY ticker ASC, exchange ASC`. Agregar a cada fila `has_trades` (0/1) con una subconsulta `EXISTS(SELECT 1 FROM asset_trades WHERE asset_id = a.id)`.

### 4.2 `POST /api/investments/assets`
Body:
```json
{ "ticker": "aapl", "name": "Apple Inc.", "asset_type": "stock", "currency": "USD",
  "exchange": "NASDAQ", "isin": "US0378331005", "price_divisor": 1,
  "current_price": 230.5, "last_price_date": "2026-09-26",
  "maturity_date": null, "rate_tna": null, "notes": null }
```
Normalización y validaciones (400), en este orden:
1. `ticker` = `String(ticker || '').trim().toUpperCase()`; vacío o más de 20 caracteres → `'El ticker es requerido (máx. 20 caracteres).'`
2. `asset_type` en `ASSET_TYPES` → `'Tipo de activo inválido.'`
3. `currency` válida → `'Moneda inválida.'`
4. `exchange` = `cleanText(exchange, 40) || ''`.
5. `isin`: si viene, `toUpperCase().trim()` y debe matchear `ISIN_REGEX` → `'ISIN inválido (12 caracteres, ej: US0378331005).'`; si no viene, `null`.
6. `price_divisor`: si no viene, `100` para `bond` y `1` para el resto; si viene, `parseMoney(v)` > 0 → `'El divisor de precio debe ser mayor a 0.'`
7. `current_price`: opcional, `parseMoney(v, { allowZero: true })`. Si viene sin `last_price_date`, usar `todayISO()`.
8. Si `asset_type === 'plazo_fijo'`: `rate_tna` > 0 **y** `maturity_date` válida → `'Para plazos fijos, la TNA y el vencimiento son obligatorios.'`
9. Duplicado `(ticker, exchange)` (case-insensitive) → **409** `'Ya existe un activo con ese ticker en esa bolsa/mercado.'`

`price_source` se guarda siempre `'manual'` (ignorar lo que venga en el body). Respuesta: el activo creado.

### 4.3 `PUT /api/investments/assets/:id`
- 404 `'Activo no encontrado.'`
- Actualización parcial (solo campos presentes) con las mismas validaciones, más `is_active`.
- Si el activo tiene trades y el body cambia `currency` o `price_divisor` → 400 `'No se puede cambiar la moneda ni el divisor de precio de un activo con operaciones.'`
- Respuesta: el activo actualizado.

### 4.4 `PUT /api/investments/assets/:id/price`
Body `{ "price": 231.1, "date": "2026-09-26" }` (`date` default hoy). `price` ≥ 0. Actualiza `current_price` y `last_price_date`. Respuesta: el activo.

### 4.5 `DELETE /api/investments/assets/:id`
404 si no existe. Si tiene filas en `asset_trades` **o** en `asset_yields` → **409** `'El activo tiene operaciones. Desactivalo en lugar de borrarlo.'` Si no, borrar.

### 4.6 `GET /api/investments/positions`
Query: `account_id?`, `asset_type?`, `asset_id?`, `include_closed?` (`'1'`).
`loadPositions(...)` y devolver cada posición **sin** `trade_results`, con redondeos: `cost_basis`, `value`, `unrealized_pnl` y `realized_pnl` con `roundMoney(x, currency)`; `avg_price` con `round8`; `unrealized_pnl_pct` con `round2`.

**Commit:** `feat(inv-f2a): T4 endpoints de activos y posiciones`

---

## T5 · Trades, rentas y resumen

### 5.1 Helpers locales (en `investments.js`, no exportados)
```js
// Validates a trade payload. mode: 'create' requires an active account.
function parseTrade(body, mode = 'create') {
  const asset = getAsset(body.asset_id);
  if (!asset) return { error: 'El activo no existe.' };
  const account = mode === 'create' ? getActiveAccount(body.account_id) : getAccount(body.account_id);
  if (!account) return { error: 'La cuenta no existe o está inactiva.' };
  if (!['buy', 'sell'].includes(body.trade_type)) return { error: 'Tipo de operación inválido (buy o sell).' };
  if (typeof body.quantity !== 'string' || !isValidQuantity(body.quantity)) {
    return { error: 'La cantidad debe enviarse como texto, mayor a 0 y con hasta 12 decimales (ej: "0.000045123987").' };
  }
  const price = parseMoney(body.price, { allowZero: body.trade_type === 'buy' });
  if (price === null) return { error: 'El precio debe ser mayor a 0 (0 solo en compras sin costo, ej. staking).' };
  const fee = body.fee === undefined || body.fee === null || body.fee === '' ? 0 : parseMoney(body.fee, { allowZero: true });
  if (fee === null) return { error: 'La comisión debe ser 0 o mayor.' };
  if (!isValidDate(body.date)) return { error: 'Fecha inválida (YYYY-MM-DD).' };
  return {
    value: {
      asset, account,
      trade_type: body.trade_type,
      quantity: normalizeQty(body.quantity),
      price, fee,
      date: body.date,
      notes: cleanText(body.notes)
    }
  };
}

// Throws InsufficientQuantityError if the position becomes invalid.
function assertPositionIsValid(assetId, accountId, priceDivisor) {
  replayPositions(getPositionTrades(assetId, accountId), priceDivisor);
}

function writeTradeMovement(tradeId, t) {
  const cash = tradeCashAmount(t, t.asset.price_divisor);
  insertMovement({
    account_id: t.account.id,
    currency: t.asset.currency,
    amount: toNumber(cash),
    kind: t.trade_type === 'buy' ? 'trade_buy' : 'trade_sell',
    ref_type: 'trade',
    ref_id: tradeId,
    date: t.date,
    notes: `${t.trade_type === 'buy' ? 'Compra' : 'Venta'} ${t.quantity} ${t.asset.ticker}`
  });
}

function insufficientMessage(err) {
  return `Tenencia insuficiente: el ${err.date} se venden ${err.requested} pero había ${err.available}.`;
}

// Trade row + computed cash_amount and realized_pnl.
function getTradeWithResult(tradeId) {
  const row = db.prepare(`
    SELECT t.*, a.ticker, a.asset_type, a.currency, a.price_divisor, ac.name AS account_name
    FROM asset_trades t
    JOIN investment_assets a ON a.id = t.asset_id
    JOIN accounts ac ON ac.id = t.account_id
    WHERE t.id = ?
  `).get(tradeId);
  if (!row) return null;
  const replay = replayPositions(getPositionTrades(row.asset_id, row.account_id), row.price_divisor);
  const result = replay.trade_results[row.id];
  return {
    ...row,
    cash_amount: roundMoney(result.cash_amount, row.currency),
    realized_pnl: result.realized_pnl === null ? null : roundMoney(result.realized_pnl, row.currency)
  };
}
```

### 5.2 `POST /api/investments/trades`: implementación de referencia
```js
router.post('/trades', (req, res) => {
  try {
    const parsed = parseTrade(req.body, 'create');
    if (parsed.error) return res.status(400).json({ success: false, error: parsed.error });
    const t = parsed.value;

    const tradeId = withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO asset_trades (asset_id, account_id, trade_type, quantity, price, fee, date, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(t.asset.id, t.account.id, t.trade_type, t.quantity, t.price, t.fee, t.date, t.notes);
      const id = Number(info.lastInsertRowid);
      assertPositionIsValid(t.asset.id, t.account.id, t.asset.price_divisor);
      writeTradeMovement(id, t);
      return id;
    });

    // Decision 2: buying without liquidity is allowed, but warned.
    const warnings = t.trade_type === 'buy' ? negativeBalanceWarnings(t.account, [t.asset.currency]) : [];
    res.json({ success: true, data: getTradeWithResult(tradeId), warnings });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_QUANTITY') {
      return res.status(400).json({ success: false, error: insufficientMessage(err) });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});
```

### 5.3 `PUT /api/investments/trades/:id`
- 404 `'Operación no encontrada.'`
- Armar `merged` = trade existente + campos presentes en el body entre `trade_type`, `quantity`, `price`, `fee`, `date` y `notes`. **`asset_id` y `account_id` no se pueden cambiar** (si vienen distintos → 400 `'Para cambiar el activo o la cuenta, borrá la operación y cargala de nuevo.'`).
- `parseTrade(merged, 'edit')`.
- `withTransaction`: `UPDATE asset_trades …`, `deleteMovementsFor('trade', id)`, `assertPositionIsValid(...)`, `writeTradeMovement(id, t)`.
- Mismo manejo de `INSUFFICIENT_QUANTITY` y `warnings` que el POST.

### 5.4 `DELETE /api/investments/trades/:id`
- 404 si no existe.
- `withTransaction`: `deleteMovementsFor('trade', id)`, `DELETE FROM asset_trades WHERE id = ?`, `assertPositionIsValid(asset_id, account_id, divisor)`.
- Si tira `INSUFFICIENT_QUANTITY` → 400 `'No se puede borrar: una venta posterior quedaría sin tenencia suficiente.'` (el rollback deja todo como estaba).
- Respuesta: `{ success: true, message: 'Operación eliminada.' }`.

### 5.5 `GET /api/investments/trades`
- Query: `asset_id?`, `account_id?`, `from?`, `to?`, `limit` (default 200), `offset`.
- Filas con `JOIN` (igual que `getTradeWithResult`), `ORDER BY t.date DESC, t.id DESC`.
- Para agregar `cash_amount` y `realized_pnl`: agrupar las filas por `asset_id:account_id`, hacer **un** `replayPositions(getPositionTrades(...))` por grupo y leer `trade_results[row.id]`. Redondear con `roundMoney(…, currency)`.

### 5.6 Rentas

**`POST /api/investments/yields`**. Body:
```json
{ "asset_id": 1, "account_id": 2, "yield_type": "dividend",
  "gross_amount": 12, "withholding_tax": 3, "currency": "USD",
  "date": "2026-09-20", "notes": null,
  "mirror_as_income": true, "mirror_ars_amount": 11250 }
```
Validaciones (400):
- activo existe; cuenta activa; `yield_type` en `YIELD_TYPES` (`'Tipo de renta inválido.'`).
- `gross_amount` > 0; `withholding_tax` ≥ 0 (default 0) y `< gross_amount` (`'La retención no puede ser mayor o igual al monto bruto.'`).
- `currency` válida (default `asset.currency`); `date` válida.
- Si `mirror_as_income` es verdadero y `currency !== 'ARS'`: `mirror_ars_amount` > 0 (`'Indicá el monto en pesos para registrar el ingreso.'`). Si `currency === 'ARS'`, el monto espejo es el neto.

Dentro de `withTransaction`:
1. `net = roundMoney(gross - withholding, currency)`.
2. Si `mirror_as_income`:
   - `category = SELECT id FROM categories WHERE type = 'ingreso' AND name = 'Inversiones y Rentas'` (puede ser `undefined` → `null`).
   - Subdivisión: nombre `'Cripto / Acciones'` si `asset_type` está en `['stock','cedear','etf','crypto']`, si no `'Plazo Fijo / Intereses'`: `SELECT id FROM subdivisions WHERE category_id = ? AND name = ?` (puede ser `null`).
   - `INSERT INTO transactions (type, amount, date, time, category_id, subdivision_id, description, payment_method, is_microexpense) VALUES ('ingreso', ?, ?, NULL, ?, ?, ?, ?, 0)` con amount = monto espejo, description = `` `Renta ${YIELD_LABELS[yield_type]}: ${asset.ticker} (${account.name})` `` y payment_method = `account.name`.
   - `YIELD_LABELS = { dividend: 'Dividendo', coupon: 'Cupón', interest: 'Interés', amortization: 'Amortización', other: 'Otro' }` (constante local).
3. `INSERT INTO asset_yields (…, transaction_id)`.
4. `insertMovement({ account_id, currency, amount: net, kind: 'yield', ref_type: 'yield', ref_id, date, notes: `${YIELD_LABELS[yield_type]} ${asset.ticker}` })`.

Respuesta: la renta creada con `ticker`, `account_name`, `net_amount` y `transaction_id`, y `warnings: []`.

**`GET /api/investments/yields`**: query `asset_id?`, `account_id?`, `from?`, `to?`. Filas con `ticker`, `account_name` y `net_amount = gross_amount - withholding_tax`. `ORDER BY date DESC, id DESC`.

**`DELETE /api/investments/yields/:id`**: 404 si no existe. `withTransaction`: `deleteMovementsFor('yield', id)`; si `transaction_id` no es null → `DELETE FROM transactions WHERE id = ?`; `DELETE FROM asset_yields WHERE id = ?`. Mensaje: `'Renta eliminada (y su ingreso asociado, si existía).'`

### 5.7 `GET /api/investments/summary?base=USD&rate_type=ccl`
1. `base`, `rateType`, `rate = getLatestRate(rateType)`, `usdtRate` (igual que `/net-worth`).
2. `positions = loadPositions({ includeClosed: true })`.
3. `by_currency[c]` para c en ARS/USD/USDT:
   - `cost_basis` = Σ `cost_basis` de las posiciones abiertas en c
   - `value` = Σ `value` de las abiertas en c
   - `unrealized_pnl` = `value − cost_basis`
   - `realized_pnl` = Σ `realized_pnl` de **todas** las posiciones en c
   - `yields_net` = `SELECT currency, SUM(gross_amount - withholding_tax) FROM asset_yields GROUP BY currency`
4. Cartera (solo cuentas con `include_in_portfolio = 1`):
   - `portfolio_liquidity[c]` = Σ saldos (`getAllBalances()`) de esas cuentas
   - `portfolio_value[c]` = Σ `value` de las posiciones abiertas cuyo `include_in_portfolio = 1`
   - `net_contributions[c]` = `getNetContributions()`
5. `consolidated` (en `base`): para cada métrica (`cost_basis`, `value`, `unrealized_pnl`, `realized_pnl`, `yields_net`, `portfolio_liquidity`, `portfolio_value`, `net_contributions`), sumar `toBase(monto_c, c, base, rate?.ars_per_usd, usdtRate)` de las 3 monedas. Si algún `toBase` da `null` con monto ≠ 0 → `consolidated = null`.
   - `consolidated.total_result = portfolio_liquidity + portfolio_value − net_contributions`
   - `consolidated.total_result_pct = net_contributions > 0 ? total_result / net_contributions * 100 : null`
6. `warnings`:
   - sin cotización → `` `No hay cotización ${rateType.toUpperCase()} cargada. Cargala para ver el consolidado.` ``
   - `n` posiciones abiertas con `valued_at_cost` → `` `${n} posición(es) sin cotización se valúan al costo.` ``
7. Respuesta:
```json
{
  "base": "USD", "rate_type": "ccl", "rate": { "...": "..." }, "usdt_usd_rate": 1,
  "by_currency": { "ARS": { "cost_basis": 0, "value": 0, "unrealized_pnl": 0, "realized_pnl": 0, "yields_net": 0 }, "USD": {}, "USDT": {} },
  "portfolio": { "liquidity": { "ARS": 0, "USD": 0, "USDT": 0 }, "value": {}, "net_contributions": {} },
  "consolidated": { "cost_basis": 0, "value": 0, "unrealized_pnl": 0, "realized_pnl": 0, "yields_net": 0,
                    "portfolio_liquidity": 0, "portfolio_value": 0, "net_contributions": 0,
                    "total_result": 0, "total_result_pct": null },
  "open_positions": 3, "positions_valued_at_cost": 0
}
```
Redondear montos por moneda con `roundMoney`, los consolidados según `base` y los porcentajes con `round2`.

**Commit:** `feat(inv-f2a): T5 trades, rentas y resumen de cartera`

---

## T6 · Activos en `/api/accounts/net-worth` (`server/routes/accounts.js`)
- Importar `loadPositions` desde `../services/portfolioQueries.js`.
- En el handler de `/net-worth`, reemplazar el `assets` fijo en 0 por:
```js
    const assetsByAccount = {};
    for (const p of loadPositions({ includeClosed: false })) {
      if (!assetsByAccount[p.account_id]) assetsByAccount[p.account_id] = { ARS: 0, USD: 0, USDT: 0 };
      assetsByAccount[p.account_id][p.currency] += p.value;
    }
```
  y usar `assetsByAccount[account.id] || { ARS: 0, USD: 0, USDT: 0 }` por cuenta. `assets` total = suma por moneda (redondeada con `roundMoney`).
- Regla de inclusión en `by_account`: agregar "**o** tiene activos distintos de 0".
- **No cambiar** nada más del endpoint.

**Commit:** `feat(inv-f2a): T6 incluir activos en el patrimonio`

---

## T7 · Registro, backup y PROJECT_INDEX
- `server/index.js`: `import investmentsRouter from './routes/investments.js';` y `app.use('/api/investments', investmentsRouter);` debajo de `/api/accounts`.
- `server/routes/settings.js`:
  - `PATRIMONIO_TABLES` pasa a: `['accounts', 'fx_rates', 'account_transfers', 'currency_conversions', 'account_movements', 'investment_assets', 'asset_trades', 'asset_yields']`
  - `version: '1.3'`
- `PROJECT_INDEX.md`: tablas nuevas (aclarar **"posiciones, PPP y PnL NO se guardan: se calculan con replayPositions()"**), sección `I. Inversiones (server/routes/investments.js)` con los endpoints, `portfolioQueries.loadPositions` y backup v1.3.

**Commit:** `feat(inv-f2a): T7 registrar router y backup v1.3` y luego `docs(inv-f2a): actualizar PROJECT_INDEX`

---

## Smoke test manual (PowerShell, con backup previo de la base)
```powershell
$acc = 'http://127.0.0.1:3001/api/accounts'; $inv = 'http://127.0.0.1:3001/api/investments'
function Post($u,$b){ Invoke-RestMethod -Method Post -Uri $u -ContentType 'application/json' -Body ($b|ConvertTo-Json -Depth 6) }

$ibkr = (Post $acc @{ name='IBKR test'; type='broker'; opening_balances=@(@{currency='USD'; amount=5000; date='2026-01-01'}) }).data
$aapl = (Post "$inv/assets" @{ ticker='aapl'; name='Apple'; asset_type='stock'; currency='USD'; exchange='NASDAQ' }).data
$aapl.ticker   # AAPL

Post "$inv/trades" @{ asset_id=$aapl.id; account_id=$ibkr.id; trade_type='buy'; quantity='10'; price=150; fee=1.5; date='2026-01-01' } | Out-Null
Post "$inv/trades" @{ asset_id=$aapl.id; account_id=$ibkr.id; trade_type='buy'; quantity='10'; price=170; fee=1.5; date='2026-01-02' } | Out-Null
(Post "$inv/trades" @{ asset_id=$aapl.id; account_id=$ibkr.id; trade_type='sell'; quantity='5'; price=180; fee=1; date='2026-01-03' }).data.realized_pnl   # 98.25
(Invoke-RestMethod "$inv/positions").data | Select-Object ticker, quantity, avg_price, cost_basis   # 15, 160.15, 2402.25

# Cantidad como número -> 400
try { Post "$inv/trades" @{ asset_id=$aapl.id; account_id=$ibkr.id; trade_type='buy'; quantity=1; price=1; date='2026-01-04' } } catch { $_.Exception.Response.StatusCode }
# Vender de más -> 400
try { Post "$inv/trades" @{ asset_id=$aapl.id; account_id=$ibkr.id; trade_type='sell'; quantity='100'; price=1; date='2026-01-05' } } catch { $_.Exception.Response.StatusCode }
# Compra sin liquidez -> OK + warning
(Post "$inv/trades" @{ asset_id=$aapl.id; account_id=$ibkr.id; trade_type='buy'; quantity='1000'; price=200; date='2026-01-06' }).warnings

# Bono con divisor 100
$al30 = (Post "$inv/assets" @{ ticker='AL30D'; asset_type='bond'; currency='USD'; exchange='BYMA' }).data
$al30.price_divisor   # 100
(Post "$inv/trades" @{ asset_id=$al30.id; account_id=$ibkr.id; trade_type='buy'; quantity='1000'; price=58.2; date='2026-01-07' }).data.cash_amount   # -582

# Precio + resumen
Invoke-RestMethod -Method Put -Uri "$inv/assets/$($aapl.id)/price" -ContentType 'application/json' -Body '{"price":200}' | Out-Null
(Invoke-RestMethod "$inv/summary?base=USD").data.consolidated | ConvertTo-Json
(Invoke-RestMethod "$acc/net-worth?base=USD").data.assets   # USD > 0

# Borrar la primera compra -> 400 (la venta quedaría sin tenencia) o OK según el caso; verificar el mensaje
```

## Verificación manual de la fase
- [ ] `npm test` → 19 pass.
- [ ] Smoke test con los resultados esperados.
- [ ] Borrar un trade intermedio recalcula PPP y PnL (ver `/positions`).
- [ ] Renta USD con `mirror_as_income` crea un ingreso visible en la pestaña Transacciones (categoría "Inversiones y Rentas"). Al borrar la renta, el ingreso desaparece.
- [ ] Backup → restore deja `/positions` idéntico. `version` = `1.3`.

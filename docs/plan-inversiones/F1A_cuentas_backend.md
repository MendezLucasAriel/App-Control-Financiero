# F1A · Cuentas, ledger, transferencias y FX (backend)

**Branch:** `feat/inv-f1a-cuentas-backend`
**Objetivo:** API completa de cuentas/entidades con saldos multimoneda calculados desde un **ledger** (`account_movements`), transferencias con comisión, conversiones de divisas, cotizaciones de referencia (CCL/Cripto), dólar promedio y patrimonio (solo liquidez). **Sin frontend.**

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md` (sobre todo la sección 5)
- `server/db.js`, `server/index.js`, `server/routes/transactions.js` (estilo de rutas), `server/routes/settings.js`
- `server/utils/decimal.js`, `server/utils/validation.js` (creados en F0)

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR: tablas nuevas + 2 settings |
| `server/utils/ledger.js` | CREAR |
| `server/services/portfolio.js` | CREAR (solo funciones F1A) |
| `server/services/portfolio.test.js` | CREAR (solo tests F1A) |
| `server/services/portfolioQueries.js` | CREAR |
| `server/routes/accounts.js` | CREAR |
| `server/index.js` | MODIFICAR: registrar router |
| `server/routes/settings.js` | MODIFICAR: backup/restore |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No crear las tablas de inversiones ni de estrategias (son de F2A/F3A).
- No agregar datos demo ni seeds de cuentas.
- No tocar `transactions`, `analytics.js` ni ninguna ruta existente, salvo `settings.js` en T8.
- No agregar una columna `icon` a `accounts` (el ícono se deriva del tipo en el frontend).

---

## T1 · Tablas y settings en `server/db.js`

En `initDatabase()`, **después** del `db.exec(` existente y **antes** de `seedInitialData();`, agregar un segundo bloque:

```js
  // --- Patrimonio module: accounts, ledger and FX ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      type TEXT NOT NULL CHECK(type IN ('bank', 'wallet', 'broker', 'exchange', 'cash')),
      include_in_portfolio INTEGER NOT NULL DEFAULT 0,
      color TEXT DEFAULT '#6366f1',
      is_active INTEGER NOT NULL DEFAULT 1,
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
```

En `seedInitialData()`, **debajo** de `insertSetting.run('ant_expense_threshold', '5000');`, agregar:
```js
  insertSetting.run('consolidation_rate_type', 'ccl'); // 'ccl' | 'cripto'
  insertSetting.run('usdt_usd_rate', '1');             // USDT -> USD multiplier
```

**Check:** `npm run server` arranca. Correr dos veces seguidas no da errores (idempotente).
**Commit:** `feat(inv-f1a): T1 tablas de cuentas, ledger y FX`

---

## T2 · `server/utils/ledger.js`
Crear con **exactamente** este contenido:

```js
import { db } from '../db.js';
import { roundMoney } from './decimal.js';
import { todayISO } from './validation.js';

const EMPTY_BALANCES = () => ({ ARS: 0, USD: 0, USDT: 0 });
export const FAR_FUTURE = '9999-12-31';

// Inserts one ledger row. Amount is signed (negative = debit). Returns the new id.
export function insertMovement({ account_id, currency, amount, kind, ref_type = null, ref_id = null, date, notes = null }) {
  const info = db.prepare(`
    INSERT INTO account_movements (account_id, currency, amount, kind, ref_type, ref_id, date, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(account_id, currency, roundMoney(amount, currency), kind, ref_type, ref_id, date, notes);
  return Number(info.lastInsertRowid);
}

export function deleteMovementsFor(refType, refId) {
  db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id = ?').run(refType, refId);
}

// Balances of one account per currency, counting movements with date <= until.
export function getBalances(accountId, until = todayISO()) {
  const rows = db.prepare(`
    SELECT currency, COALESCE(SUM(amount), 0) AS total
    FROM account_movements
    WHERE account_id = ? AND date <= ?
    GROUP BY currency
  `).all(accountId, until);
  const balances = EMPTY_BALANCES();
  for (const r of rows) balances[r.currency] = roundMoney(r.total, r.currency);
  return balances;
}

// Balances of all accounts: { [accountId]: { ARS, USD, USDT } }
export function getAllBalances(until = todayISO()) {
  const rows = db.prepare(`
    SELECT account_id, currency, COALESCE(SUM(amount), 0) AS total
    FROM account_movements
    WHERE date <= ?
    GROUP BY account_id, currency
  `).all(until);
  const result = {};
  for (const r of rows) {
    if (!result[r.account_id]) result[r.account_id] = EMPTY_BALANCES();
    result[r.account_id][r.currency] = roundMoney(r.total, r.currency);
  }
  return result;
}

// Warnings for currencies whose balance (including future-dated movements) is negative.
export function negativeBalanceWarnings(account, currencies) {
  const balances = getBalances(account.id, FAR_FUTURE);
  const warnings = [];
  for (const c of [...new Set(currencies)]) {
    if (balances[c] < 0) {
      warnings.push(`Saldo insuficiente en ${account.name}: el saldo en ${c} queda en ${balances[c].toLocaleString('es-AR')}.`);
    }
  }
  return warnings;
}
```

**Commit:** `feat(inv-f1a): T2 utilidades del ledger`

---

## T3 · `server/services/portfolio.js` (parte F1A) + tests

Crear `server/services/portfolio.js` con **exactamente** este contenido (F2A y F3A van a agregar más funciones **al final** de este archivo):

```js
import { dec, normalizeQty, toNumber } from '../utils/decimal.js';

// ===================== F1A: currency helpers & USD average =====================

// Convert an amount in `currency` to its USD equivalent.
// Returns null when an ARS amount needs a rate and there is none.
export function toUsd(amount, currency, arsPerUsd, usdtUsdRate = 1) {
  if (currency === 'USD') return amount;
  if (currency === 'USDT') return amount * usdtUsdRate;
  if (currency === 'ARS') return arsPerUsd ? amount / arsPerUsd : null;
  throw new Error(`Unknown currency: ${currency}`);
}

// Convert an amount in `currency` to `base` ('ARS' | 'USD').
// Returns null when a rate is required and missing.
export function toBase(amount, currency, base, arsPerUsd, usdtUsdRate = 1) {
  if (base === 'USD') return toUsd(amount, currency, arsPerUsd, usdtUsdRate);
  if (base === 'ARS') {
    if (currency === 'ARS') return amount;
    if (!arsPerUsd) return null;
    return toUsd(amount, currency, arsPerUsd, usdtUsdRate) * arsPerUsd;
  }
  throw new Error(`Unknown base: ${base}`);
}

// Normalized rate (ARS per 1 USD) of a conversion, or null if there is no ARS side.
export function conversionRate(conv, usdtUsdRate = 1) {
  const { from_currency, from_amount, to_currency, to_amount } = conv;
  if (from_currency === 'ARS' && to_currency !== 'ARS') {
    return from_amount / toUsd(to_amount, to_currency, null, usdtUsdRate);
  }
  if (to_currency === 'ARS' && from_currency !== 'ARS') {
    return to_amount / toUsd(from_amount, from_currency, null, usdtUsdRate);
  }
  return null;
}

// Weighted average cost (ARS per USD) of the USD bought through FX conversions.
// Sells reduce the holding at average cost (average stays the same) and realize a result.
// USD<->USDT swaps are ignored. Other USD inflows/outflows are NOT part of this calculation.
export function computeUsdAverage(conversions, usdtUsdRate = 1) {
  const sorted = [...conversions].sort((a, b) =>
    a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1));

  let qty = 0;          // USD held via FX
  let cost = 0;         // ARS cost of that holding
  let realized = 0;     // ARS realized result on USD sells
  let unmatched = 0;    // USD sold that were never bought via FX
  const purchases = [];

  const feeIn = (conv, currency) => (conv.fee > 0 && conv.fee_currency === currency ? conv.fee : 0);

  for (const c of sorted) {
    const fee = c.fee || 0;
    if (c.from_currency === 'ARS' && c.to_currency !== 'ARS') {
      // Buy USD
      const feeUsd = c.fee_currency !== 'ARS' && fee > 0 ? toUsd(fee, c.fee_currency, null, usdtUsdRate) : 0;
      const usd = toUsd(c.to_amount, c.to_currency, null, usdtUsdRate) - feeUsd;
      const ars = c.from_amount + feeIn(c, 'ARS');
      if (usd <= 0) continue;
      qty += usd;
      cost += ars;
      purchases.push({ id: c.id, date: c.date, account_id: c.account_id, usd, ars, rate: ars / usd });
    } else if (c.to_currency === 'ARS' && c.from_currency !== 'ARS') {
      // Sell USD
      const feeUsd = c.fee_currency !== 'ARS' && fee > 0 ? toUsd(fee, c.fee_currency, null, usdtUsdRate) : 0;
      const usdSold = toUsd(c.from_amount, c.from_currency, null, usdtUsdRate) + feeUsd;
      const arsReceived = c.to_amount - feeIn(c, 'ARS');
      if (qty <= 0) {
        unmatched += usdSold;
        continue;
      }
      const sold = Math.min(usdSold, qty);
      const avg = cost / qty;
      const proceeds = arsReceived * (sold / usdSold);
      realized += proceeds - sold * avg;
      cost -= sold * avg;
      qty -= sold;
      if (usdSold > sold) unmatched += usdSold - sold;
      if (qty <= 0.000001) { qty = 0; cost = 0; }
    }
    // USD <-> USDT swaps: ignored on purpose.
  }

  return {
    usd_held: qty,
    ars_cost: cost,
    avg_rate: qty > 0 ? cost / qty : null,
    realized_ars: realized,
    unmatched_usd_sold: unmatched,
    purchases
  };
}
```

> El `import { dec, normalizeQty, toNumber }` todavía no se usa en F1A. Dejalo igual: lo usa F2A. Si oxlint marca "unused import" en el backend no importa, porque el lint solo corre sobre `client/`.

Crear `server/services/portfolio.test.js` con **exactamente** este contenido:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { toUsd, toBase, conversionRate, computeUsdAverage } from './portfolio.js';

// ---------------- F1A ----------------
test('toBase converts between ARS, USD and USDT', () => {
  assert.equal(toBase(1250, 'ARS', 'USD', 1250, 1), 1);
  assert.equal(toBase(10, 'USD', 'ARS', 1250, 1), 12500);
  assert.equal(toBase(10, 'USDT', 'USD', 1250, 0.99), 9.9);
  assert.equal(toBase(100, 'ARS', 'USD', null, 1), null);
  assert.equal(toBase(100, 'ARS', 'ARS', null, 1), 100);
  assert.equal(toUsd(5, 'USD', null), 5);
});

test('conversionRate is always ARS per USD, in both directions', () => {
  assert.equal(conversionRate({ from_currency: 'ARS', from_amount: 1200000, to_currency: 'USD', to_amount: 1000 }), 1200);
  assert.equal(conversionRate({ from_currency: 'USD', from_amount: 1000, to_currency: 'ARS', to_amount: 1300000 }), 1300);
  assert.equal(conversionRate({ from_currency: 'USD', from_amount: 100, to_currency: 'USDT', to_amount: 99 }), null);
});

test('USD average: two buys give 1250', () => {
  const r = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1200000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-02-01', from_currency: 'ARS', from_amount: 1300000, to_currency: 'USD', to_amount: 1000, fee: 0 }
  ]);
  assert.equal(r.avg_rate, 1250);
  assert.equal(r.usd_held, 2000);
});

test('USD average is over the CURRENT holding (buy, sell all, buy again)', () => {
  const r = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1000000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-02-01', from_currency: 'USD', from_amount: 1000, to_currency: 'ARS', to_amount: 1100000, fee: 0 },
    { id: 3, date: '2026-03-01', from_currency: 'ARS', from_amount: 1500000, to_currency: 'USD', to_amount: 1000, fee: 0 }
  ]);
  assert.equal(r.avg_rate, 1500);
  assert.equal(r.realized_ars, 100000);
});

test('USD average: partial sell keeps the average; ARS fee adds to cost', () => {
  const r = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1200000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-01-02', from_currency: 'ARS', from_amount: 1300000, to_currency: 'USD', to_amount: 1000, fee: 0 },
    { id: 3, date: '2026-01-03', from_currency: 'USD', from_amount: 500, to_currency: 'ARS', to_amount: 700000, fee: 0 }
  ]);
  assert.equal(r.avg_rate, 1250);
  assert.equal(r.usd_held, 1500);
  assert.equal(r.realized_ars, 75000);

  const f = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1000000, to_currency: 'USD', to_amount: 1000, fee: 10000, fee_currency: 'ARS' }
  ]);
  assert.equal(f.avg_rate, 1010);
});

test('USD average: USDT counts as USD using usdt rate; swaps ignored; unmatched sells reported', () => {
  const r = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'ARS', from_amount: 1250000, to_currency: 'USDT', to_amount: 1000, fee: 0 },
    { id: 2, date: '2026-01-02', from_currency: 'USDT', from_amount: 500, to_currency: 'USD', to_amount: 498, fee: 0 }
  ], 1);
  assert.equal(r.avg_rate, 1250);
  assert.equal(r.usd_held, 1000);

  const u = computeUsdAverage([
    { id: 1, date: '2026-01-01', from_currency: 'USD', from_amount: 100, to_currency: 'ARS', to_amount: 130000, fee: 0 }
  ]);
  assert.equal(u.unmatched_usd_sold, 100);
  assert.equal(u.avg_rate, null);
});
```

**Check:** `npm test` → 10 pass (4 de decimal + 6 de portfolio), 0 fail.
**Commit:** `feat(inv-f1a): T3 servicio de cálculo FX y dólar promedio`

---

## T4 · `server/services/portfolioQueries.js`
Crear con **exactamente** este contenido (F2A agrega más funciones al final):

```js
import { db } from '../db.js';

export const RATE_TYPES = ['ccl', 'cripto', 'mep', 'oficial', 'custom'];
export const CONSOLIDATION_RATE_TYPES = ['ccl', 'cripto'];

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function getUsdtUsdRate() {
  const n = parseFloat(getSetting('usdt_usd_rate', '1'));
  return Number.isFinite(n) && n > 0 ? n : 1;
}

// Returns the requested type if valid, otherwise the saved setting, otherwise 'ccl'.
export function resolveRateType(requested) {
  if (CONSOLIDATION_RATE_TYPES.includes(requested)) return requested;
  const saved = getSetting('consolidation_rate_type', 'ccl');
  return CONSOLIDATION_RATE_TYPES.includes(saved) ? saved : 'ccl';
}

// Latest rate row of a type, or null.
export function getLatestRate(rateType) {
  return db.prepare(`
    SELECT id, date, rate_type, ars_per_usd, source
    FROM fx_rates
    WHERE rate_type = ?
    ORDER BY date DESC, id DESC
    LIMIT 1
  `).get(rateType) || null;
}

export function getLatestRates() {
  const result = {};
  for (const t of RATE_TYPES) result[t] = getLatestRate(t);
  return result;
}

// Account row or null.
export function getAccount(id) {
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(id)) || null;
}

// Active account row or null.
export function getActiveAccount(id) {
  return db.prepare('SELECT * FROM accounts WHERE id = ? AND is_active = 1').get(Number(id)) || null;
}
```

**Commit:** `feat(inv-f1a): T4 consultas comunes de patrimonio`

---

## T5 · Router `server/routes/accounts.js`: cuentas, ajustes y movimientos

Crear el router con los imports:
```js
import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { CURRENCIES, todayISO, isValidCurrency, isValidDate, parseMoney, parseBoolInt, cleanText } from '../utils/validation.js';
import { insertMovement, deleteMovementsFor, getBalances, getAllBalances, negativeBalanceWarnings } from '../utils/ledger.js';
import { toBase, conversionRate, computeUsdAverage } from '../services/portfolio.js';
import { RATE_TYPES, getUsdtUsdRate, resolveRateType, getLatestRate, getLatestRates, getAccount, getActiveAccount } from '../services/portfolioQueries.js';

const router = Router();
const ACCOUNT_TYPES = ['bank', 'wallet', 'broker', 'exchange', 'cash'];
```

**Orden obligatorio de declaración de rutas en el archivo** (primero las literales):
1. `/movements…` (T5) → 2. `/transfers…` (T6) → 3. `/conversions…` (T6) → 4. `/fx-rates…` (T7) → 5. `/usd-stats` (T7) → 6. `/net-worth` (T7) → 7. `/`, `/:id`, `/:id/adjustments` (T5, **al final del archivo**).

Helper local (no exportado) para devolver una cuenta con saldos:
```js
function accountWithBalances(account, balancesMap) {
  return { ...account, balances: balancesMap[account.id] || { ARS: 0, USD: 0, USDT: 0 } };
}
```

### 5.1 `GET /api/accounts/movements`
- Query: `account_id?`, `currency?`, `kind?`, `from?`, `to?` (fechas), `limit` (default 200, máx 1000), `offset` (default 0).
- SQL: `SELECT m.*, a.name AS account_name FROM account_movements m JOIN accounts a ON a.id = m.account_id WHERE 1=1 …` y filtros con `?` (mismo estilo que `transactions.js`). `ORDER BY m.date DESC, m.id DESC LIMIT ? OFFSET ?`.
- Respuesta: `{ success: true, data: rows }`.

### 5.2 `DELETE /api/accounts/movements/:id`
- 404 si no existe: `'Movimiento no encontrado.'`
- Si `ref_type` no es NULL → 400: `'Este movimiento pertenece a una operación. Borrá la operación desde su historial.'`
- Si no, borrar. Respuesta: `{ success: true, message: 'Movimiento eliminado.' }`.

### 5.3 `GET /api/accounts`
- Query: `include_inactive` (`'1'` para incluir inactivas; default solo activas).
- `SELECT * FROM accounts [WHERE is_active = 1] ORDER BY is_active DESC, type ASC, name ASC`.
- Cada fila con `balances` usando `getAllBalances()` (una sola consulta) + `accountWithBalances`.
- Respuesta: `{ success: true, data: [ { id, name, type, include_in_portfolio, color, is_active, notes, created_at, balances: { ARS, USD, USDT } } ] }`.

### 5.4 `POST /api/accounts`
Body:
```json
{
  "name": "ARQ",                       // requerido, 1..60 caracteres después de trim
  "type": "wallet",                    // requerido, uno de ACCOUNT_TYPES
  "include_in_portfolio": true,        // opcional; default: 1 si type es broker o exchange, si no 0
  "color": "#10b981",                  // opcional; si no matchea /^#[0-9a-fA-F]{6}$/ se usa '#6366f1'
  "notes": "Cuenta USD",               // opcional
  "opening_balances": [                // opcional
    { "currency": "USD", "amount": 1000, "date": "2026-09-01" }
  ]
}
```
Validaciones (400, en este orden):
- `'El nombre es requerido (máx. 60 caracteres).'`
- `'Tipo de cuenta inválido.'`
- Cada `opening_balances[i]`: moneda válida (`'Moneda inválida en saldos iniciales.'`), `amount` numérico y distinto de 0 (`parseMoney(amount, { allowNegative: true })`; los 0 se **ignoran** sin error), `date` válida o se usa `todayISO()`.
- Nombre duplicado (case-insensitive) → **409** `'Ya existe una cuenta con ese nombre.'` (chequear con `SELECT id FROM accounts WHERE name = ? COLLATE NOCASE` antes de insertar).

Dentro de `withTransaction`: insertar la cuenta y, por cada saldo inicial, `insertMovement({ account_id, currency, amount, kind: 'opening', date, notes: 'Saldo inicial' })`.
Respuesta: `{ success: true, data: <cuenta con balances> }`.

### 5.5 `PUT /api/accounts/:id`
- 404 `'Cuenta no encontrada.'`.
- Campos opcionales: `name`, `type`, `include_in_portfolio`, `color`, `notes`, `is_active`. Solo se actualizan los que vienen en el body (`!== undefined`). Mismas validaciones que el POST. Duplicado de nombre (otra cuenta) → 409.
- Implementar construyendo el `SET` dinámico con los campos presentes (no usar `COALESCE`, porque `notes` puede querer vaciarse con `null`).
- Respuesta: la cuenta con `balances`.

### 5.6 `DELETE /api/accounts/:id`
- 404 si no existe.
- Si existe al menos una fila en `account_movements` con ese `account_id` → **409** `'La cuenta tiene movimientos. Desactivala en lugar de borrarla.'`
- Si no, `DELETE`. Respuesta: `{ success: true, message: 'Cuenta eliminada.' }`.

### 5.7 `POST /api/accounts/:id/adjustments`
Body: `{ "currency": "ARS", "amount": -1500.5, "date": "2026-09-20", "notes": "Diferencia con home banking", "kind": "adjustment" }`
- La cuenta tiene que estar activa (`getActiveAccount`) → si no, 404 `'Cuenta no encontrada o inactiva.'`.
- `kind`: `'adjustment'` (default) u `'opening'`; otro valor → 400 `'Tipo de ajuste inválido.'`.
- `amount`: `parseMoney(amount, { allowNegative: true })`; null → 400 `'El monto debe ser un número distinto de 0.'`.
- `date`: válida o `todayISO()`.
- Insertar un movimiento con `ref_type` NULL.
- Respuesta: `{ success: true, data: <cuenta con balances>, warnings: negativeBalanceWarnings(account, [currency]) }`.

**Check:** smoke test T9, pasos 1 a 3.
**Commit:** `feat(inv-f1a): T5 endpoints de cuentas, ajustes y movimientos`

---

## T6 · Transferencias y conversiones

### 6.1 `GET /api/accounts/transfers`
- Query: `account_id?` (matchea origen **o** destino), `from?`, `to?`.
- SQL con `JOIN accounts s ON s.id = t.source_account_id JOIN accounts d ON d.id = t.target_account_id`. Devolver `t.*`, `s.name AS source_account_name`, `d.name AS target_account_name` y `(t.amount_debited - t.amount_credited) AS fee`. `ORDER BY t.date DESC, t.id DESC`.

### 6.2 `POST /api/accounts/transfers`: implementación de referencia (copiar este patrón)
```js
router.post('/transfers', (req, res) => {
  try {
    const { source_account_id, target_account_id, currency, amount, fee, date, notes } = req.body;

    const source = getActiveAccount(source_account_id);
    const target = getActiveAccount(target_account_id);
    if (!source || !target) {
      return res.status(400).json({ success: false, error: 'La cuenta de origen o destino no existe o está inactiva.' });
    }
    if (source.id === target.id) {
      return res.status(400).json({ success: false, error: 'La cuenta de origen y destino deben ser distintas.' });
    }
    if (!isValidCurrency(currency)) {
      return res.status(400).json({ success: false, error: 'Moneda inválida.' });
    }
    const credited = parseMoney(amount);
    if (credited === null) {
      return res.status(400).json({ success: false, error: 'El monto debe ser mayor a 0.' });
    }
    const feeValue = fee === undefined || fee === null || fee === '' ? 0 : parseMoney(fee, { allowZero: true });
    if (feeValue === null) {
      return res.status(400).json({ success: false, error: 'La comisión debe ser 0 o mayor.' });
    }
    if (!isValidDate(date)) {
      return res.status(400).json({ success: false, error: 'Fecha inválida (YYYY-MM-DD).' });
    }

    const amountCredited = roundMoney(credited, currency);
    const feeRounded = roundMoney(feeValue, currency);
    const amountDebited = roundMoney(amountCredited + feeRounded, currency);
    const cleanNotes = cleanText(notes);

    const transferId = withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO account_transfers (source_account_id, target_account_id, currency, amount_debited, amount_credited, date, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(source.id, target.id, currency, amountDebited, amountCredited, date, cleanNotes);
      const id = Number(info.lastInsertRowid);

      insertMovement({ account_id: source.id, currency, amount: -amountCredited, kind: 'transfer_out', ref_type: 'transfer', ref_id: id, date, notes: `Transferencia a ${target.name}` });
      if (feeRounded > 0) {
        insertMovement({ account_id: source.id, currency, amount: -feeRounded, kind: 'transfer_fee', ref_type: 'transfer', ref_id: id, date, notes: `Comisión transferencia a ${target.name}` });
      }
      insertMovement({ account_id: target.id, currency, amount: amountCredited, kind: 'transfer_in', ref_type: 'transfer', ref_id: id, date, notes: `Transferencia desde ${source.name}` });
      return id;
    });

    const created = db.prepare(`
      SELECT t.*, s.name AS source_account_name, d.name AS target_account_name,
             (t.amount_debited - t.amount_credited) AS fee
      FROM account_transfers t
      JOIN accounts s ON s.id = t.source_account_id
      JOIN accounts d ON d.id = t.target_account_id
      WHERE t.id = ?
    `).get(transferId);

    res.json({ success: true, data: created, warnings: negativeBalanceWarnings(source, [currency]) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
```
> Nota: el body usa `amount` (lo que **llega** al destino) y `fee` (lo que se cobra **además** en origen). En la base se guardan `amount_credited` y `amount_debited = amount + fee`.

### 6.3 `DELETE /api/accounts/transfers/:id`
- 404 `'Transferencia no encontrada.'`.
- `withTransaction(() => { deleteMovementsFor('transfer', id); DELETE FROM account_transfers WHERE id = ? })`.
- Respuesta: `{ success: true, message: 'Transferencia eliminada.' }`.

### 6.4 `GET /api/accounts/conversions`
- Query: `account_id?`, `from?`, `to?`.
- Devolver `c.*`, `a.name AS account_name` y un campo calculado en JS `direction`: `'buy_usd'` si `from_currency === 'ARS'`, `'sell_usd'` si `to_currency === 'ARS'`, si no `'swap'`. `ORDER BY c.date DESC, c.id DESC`.

### 6.5 `POST /api/accounts/conversions`
Body:
```json
{
  "account_id": 3,
  "from_currency": "ARS", "from_amount": 1200000,
  "to_currency": "USD",   "to_amount": 1000,
  "fee": 0, "fee_currency": "ARS",
  "date": "2026-09-10", "notes": "MEP Balanz"
}
```
Validaciones (400):
- cuenta activa: `'La cuenta no existe o está inactiva.'`
- monedas válidas y distintas: `'Las monedas deben ser válidas y distintas.'`
- `from_amount` y `to_amount` > 0: `'Los montos deben ser mayores a 0.'`
- `fee` ≥ 0 (default 0); `fee_currency` debe ser `from_currency` o `to_currency` (default `from_currency`): `'La moneda de la comisión debe ser la de origen o la de destino.'`
- `date` válida.

Proceso dentro de `withTransaction`:
1. `rate_ars_per_usd = conversionRate({ from_currency, from_amount, to_currency, to_amount }, getUsdtUsdRate())`, redondeado a 4 decimales con `Math.round(x * 10000) / 10000` (null si no aplica).
2. INSERT en `currency_conversions` (montos con `roundMoney` según su moneda; guardar `fee_currency` aunque la comisión sea 0).
3. Movimientos (`ref_type: 'conversion'`):
   - `fx_out`: `-from_amount` en `from_currency`
   - `fx_in`: `+to_amount` en `to_currency`
   - `fx_fee`: `-fee` en `fee_currency` (**solo si fee > 0**)
   - notes: `` `Conversión ${from_currency} → ${to_currency}` ``

Respuesta: la conversión creada (con `account_name` y `direction`) + `warnings: negativeBalanceWarnings(account, [from_currency, fee_currency])`.

### 6.6 `DELETE /api/accounts/conversions/:id`
Igual que 6.3, con `'conversion'` y el mensaje `'Conversión eliminada.'`.

**Check:** smoke test T9, pasos 4 a 6.
**Commit:** `feat(inv-f1a): T6 transferencias y conversiones de divisas`

---

## T7 · Cotizaciones, dólar promedio y patrimonio

### 7.1 `GET /api/accounts/fx-rates/latest`
Respuesta: `{ success: true, data: getLatestRates() }` → `{ ccl: {…}|null, cripto: {…}|null, mep, oficial, custom }`.

### 7.2 `GET /api/accounts/fx-rates`
Query `rate_type?` (si viene, validar contra `RATE_TYPES`), `limit` (default 60). `ORDER BY date DESC, id DESC`.

### 7.3 `POST /api/accounts/fx-rates`
Body `{ "date": "2026-09-26", "rate_type": "ccl", "ars_per_usd": 1250.5 }`.
- Validar fecha, tipo y valor > 0.
- Upsert (una cotización por día y tipo):
```sql
INSERT INTO fx_rates (date, rate_type, ars_per_usd, source) VALUES (?, ?, ?, 'manual')
ON CONFLICT(date, rate_type) DO UPDATE SET ars_per_usd = excluded.ars_per_usd, source = excluded.source
```
- Respuesta: la fila resultante.

### 7.4 `DELETE /api/accounts/fx-rates/:id`
404 si no existe; si no, borrar.

### 7.5 `GET /api/accounts/usd-stats?rate_type=ccl`
1. `rateType = resolveRateType(req.query.rate_type)`, `ref = getLatestRate(rateType)`, `usdtRate = getUsdtUsdRate()`.
2. `conversions = SELECT c.*, a.name AS account_name FROM currency_conversions c JOIN accounts a ON a.id = c.account_id`.
3. `stats = computeUsdAverage(conversions, usdtRate)`.
4. Respuesta:
```json
{
  "rate_type": "ccl",
  "reference_rate": { "date": "…", "ars_per_usd": 1250, "rate_type": "ccl" } ,
  "usd_held": 1500.00,
  "ars_cost": 1875000.00,
  "avg_rate": 1250.00,
  "realized_ars": 75000.00,
  "unrealized_ars": 0.00,
  "unmatched_usd_sold": 0,
  "purchases": [ { "id": 1, "date": "…", "account_name": "Balanz", "usd": 1000, "ars": 1200000, "rate": 1200 } ]
}
```
- `unrealized_ars = ref && stats.usd_held > 0 ? usd_held * ref.ars_per_usd - ars_cost : null`.
- Redondeos: montos USD con `roundMoney(x,'USD')`, ARS con `roundMoney(x,'ARS')`, tasas a 2 decimales. `avg_rate` puede ser `null`.
- `purchases[].account_name`: buscarlo en `conversions` por id.

### 7.6 `GET /api/accounts/net-worth?base=USD&rate_type=ccl`
1. `base = req.query.base === 'ARS' ? 'ARS' : 'USD'`; `rateType = resolveRateType(req.query.rate_type)`; `rate = getLatestRate(rateType)`; `usdtRate = getUsdtUsdRate()`.
2. Cuentas: todas (`SELECT * FROM accounts ORDER BY type, name`) con `getAllBalances()`. Incluir una cuenta en `by_account` si `is_active = 1` **o** si tiene algún saldo distinto de 0.
3. En F1A `assets` es siempre `{ ARS: 0, USD: 0, USDT: 0 }` (F2A lo completa).
4. Cálculos:
   - `liquidity[c] = Σ balances[c]` de las cuentas incluidas.
   - `subtotal_ars = liquidity.ARS + assets.ARS`
   - `subtotal_usd = liquidity.USD + assets.USD + (liquidity.USDT + assets.USDT) * usdtRate`
   - `consolidated`:
     - si `base === 'USD'`: `rate ? subtotal_usd + subtotal_ars / rate.ars_per_usd : (subtotal_ars === 0 ? subtotal_usd : null)`
     - si `base === 'ARS'`: `rate ? subtotal_ars + subtotal_usd * rate.ars_per_usd : (subtotal_usd === 0 ? subtotal_ars : null)`
   - por cuenta: `total_base` = suma de `toBase(monto, moneda, base, rate?.ars_per_usd, usdtRate)` de liquidity + assets; `null` si algún `toBase` da `null` para un monto distinto de 0.
5. `warnings`: si `rate` es null → `` `No hay cotización ${rateType.toUpperCase()} cargada. Cargala para ver el consolidado.` ``
6. Respuesta (redondear montos con `roundMoney` según su moneda; consolidados según `base`):
```json
{
  "base": "USD", "rate_type": "ccl",
  "rate": { "date": "2026-09-26", "ars_per_usd": 1250, "rate_type": "ccl" },
  "usdt_usd_rate": 1,
  "liquidity": { "ARS": 0, "USD": 0, "USDT": 0 },
  "assets": { "ARS": 0, "USD": 0, "USDT": 0 },
  "subtotal_ars": 0, "subtotal_usd": 0, "consolidated": 0,
  "by_account": [
    { "id": 1, "name": "ARQ", "type": "wallet", "include_in_portfolio": 0, "color": "#6366f1", "is_active": 1,
      "liquidity": { "ARS": 0, "USD": 497, "USDT": 0 }, "assets": { "ARS": 0, "USD": 0, "USDT": 0 }, "total_base": 497 }
  ]
}
```
con `warnings` al mismo nivel que `data`.

**Commit:** `feat(inv-f1a): T7 cotizaciones, dólar promedio y patrimonio`

---

## T8 · Registrar el router y backup/restore

### 8.1 `server/index.js`
- `import accountsRouter from './routes/accounts.js';` junto a los otros imports de routers.
- `app.use('/api/accounts', accountsRouter);` debajo de `app.use('/api/settings', settingsRouter);`.

### 8.2 `server/routes/settings.js`
1. Arriba del archivo, debajo de `const router = Router();`, agregar:
```js
// Tables of the "patrimonio" module in parent -> child order (insert order).
// Later phases append their tables to this list.
const PATRIMONIO_TABLES = ['accounts', 'fx_rates', 'account_transfers', 'currency_conversions', 'account_movements'];

// Generic insert keeping the ids. Only uses columns present both in the table and in the row.
function insertRows(table, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const tableColumns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  let inserted = 0;
  for (const row of rows) {
    const keys = tableColumns.filter((c) => row[c] !== undefined);
    if (keys.length === 0) continue;
    db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
      .run(...keys.map((k) => row[k]));
    inserted++;
  }
  return inserted;
}
```
2. En `GET /backup`: cambiar `version: '1.1'` por `version: '1.2'` y, antes de armar `backupData`, agregar las tablas del módulo:
```js
    const patrimonio = {};
    for (const table of PATRIMONIO_TABLES) {
      patrimonio[table] = db.prepare(`SELECT * FROM ${table}`).all();
    }
```
   y hacer spread `...patrimonio` dentro de `backupData` (después de `settings`).
3. En `POST /restore`, **dentro** del `try` interno, justo **antes** del bloque `// 9. Settings`, agregar:
```js
      // 10. Patrimonio module (accounts, ledger, FX, investments...).
      // Replaced only if the backup includes it (v1.2+); older backups preserve current data.
      const hasPatrimonioInBackup = Array.isArray(backupData.accounts);
      if (hasPatrimonioInBackup) {
        for (const table of [...PATRIMONIO_TABLES].reverse()) {
          db.exec(`DELETE FROM ${table};`);
        }
        for (const table of PATRIMONIO_TABLES) {
          insertRows(table, backupData[table]);
        }
      }
```
   Como `hasPatrimonioInBackup` se usa después en `stats`, declarar `let hasPatrimonioInBackup = false;` **antes** de `db.exec('PRAGMA foreign_keys = OFF;')` y asignarla adentro (sin `const`).
4. En `stats` de la respuesta, agregar:
```js
        accounts: hasPatrimonioInBackup ? backupData.accounts.length : 0,
        patrimonio_preserved: !hasPatrimonioInBackup
```

**Check:** smoke test T9, paso 8.
**Commit:** `feat(inv-f1a): T8 registrar router y backup v1.2`

---

## T9 · Smoke test manual (PowerShell) y PROJECT_INDEX
Con `npm run server` corriendo y **backup previo de `data/finanzas.db`**:

```powershell
$api = 'http://127.0.0.1:3001/api/accounts'
function Post($url, $body) { Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body ($body | ConvertTo-Json -Depth 6) }

# 1. Crear cuentas
$arq  = (Post $api @{ name='ARQ'; type='wallet'; opening_balances=@(@{ currency='USD'; amount=1000; date='2026-09-01' }) }).data
$ibkr = (Post $api @{ name='IBKR'; type='broker' }).data
$bal  = (Post $api @{ name='Balanz'; type='broker'; opening_balances=@(@{ currency='ARS'; amount=3000000; date='2026-09-01' }) }).data
# Esperado: $arq.balances.USD = 1000, $ibkr.include_in_portfolio = 1, $arq.include_in_portfolio = 0

# 2. Nombre duplicado -> 409
try { Post $api @{ name='arq'; type='bank' } } catch { $_.Exception.Response.StatusCode }   # Conflict

# 3. Ajuste
(Post "$api/$($arq.id)/adjustments" @{ currency='USD'; amount=-10; notes='test' }).data.balances.USD   # 990

# 4. Transferencia ARQ -> IBKR 500 + fee 3
$t = Post "$api/transfers" @{ source_account_id=$arq.id; target_account_id=$ibkr.id; currency='USD'; amount=500; fee=3; date='2026-09-10' }
$t.data.fee          # 3
(Invoke-RestMethod $api).data | Select-Object name, @{n='USD';e={$_.balances.USD}}   # ARQ 487, IBKR 500
# Transferencia a sí misma -> 400
try { Post "$api/transfers" @{ source_account_id=$arq.id; target_account_id=$arq.id; currency='USD'; amount=1; date='2026-09-10' } } catch { $_.Exception.Response.StatusCode }

# 5. Borrar la transferencia -> saldos vuelven (ARQ 990, IBKR 0)
Invoke-RestMethod -Method Delete "$api/transfers/$($t.data.id)"

# 6. Dólar promedio
Post "$api/conversions" @{ account_id=$bal.id; from_currency='ARS'; from_amount=1200000; to_currency='USD'; to_amount=1000; date='2026-09-11' } | Out-Null
Post "$api/conversions" @{ account_id=$bal.id; from_currency='ARS'; from_amount=1300000; to_currency='USD'; to_amount=1000; date='2026-09-12' } | Out-Null
(Invoke-RestMethod "$api/usd-stats").data.avg_rate          # 1250
# Conversión sin saldo -> se guarda con warning
(Post "$api/conversions" @{ account_id=$ibkr.id; from_currency='ARS'; from_amount=10; to_currency='USD'; to_amount=0.01; date='2026-09-12' }).warnings

# 7. Cotización y patrimonio
Post "$api/fx-rates" @{ date='2026-09-26'; rate_type='ccl'; ars_per_usd=1250 } | Out-Null
(Invoke-RestMethod "$api/net-worth?base=USD").data | ConvertTo-Json -Depth 5

# 8. Backup / restore
Invoke-RestMethod 'http://127.0.0.1:3001/api/settings/backup' -OutFile "$env:TEMP\bk.json"
(Get-Content "$env:TEMP\bk.json" -Raw | ConvertFrom-Json).version     # 1.2
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:3001/api/settings/restore' -ContentType 'application/json' -InFile "$env:TEMP\bk.json"
(Invoke-RestMethod "$api/net-worth?base=USD").data.consolidated        # igual que antes del restore
```
Después del smoke test, **restaurar la base de datos original** desde tu copia.

**PROJECT_INDEX.md**:
- Árbol: `server/routes/accounts.js`, `server/utils/ledger.js`, `server/services/portfolio.js`, `server/services/portfolio.test.js`, `server/services/portfolioQueries.js`.
- Sección 2 (tablas): `accounts`, `account_movements`, `account_transfers`, `currency_conversions`, `fx_rates`, con una línea de descripción cada una. Aclarar: **"Los saldos NO se guardan: se calculan como SUM(account_movements.amount)"**.
- Sección 3: nueva subsección `H. Cuentas y Patrimonio (server/routes/accounts.js)` con la lista de endpoints de este archivo.
- Settings: `consolidation_rate_type`, `usdt_usd_rate`.
- Backup: versión 1.2 + tablas del módulo.

**Commit:** `docs(inv-f1a): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
- [ ] `npm test` → 10 pass.
- [ ] Smoke test T9 completo con los resultados esperados.
- [ ] `npm run dev` → la app existente funciona igual.
- [ ] Restore de un backup **v1.1 viejo** (generado antes de esta fase): las cuentas creadas se preservan (`patrimonio_preserved: true`).

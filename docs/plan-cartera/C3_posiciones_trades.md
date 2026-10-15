# C3 · Posiciones y operaciones

**Branch:** `feat/cartera-c3-trades`
**Tamaño:** L
**Objetivo:** registrar **compras y ventas** de activos del catálogo en una cuenta broker o exchange de Cuentas, y calcular las **posiciones** (cantidad, PPP, costo, valor de mercado, resultado realizado y no realizado) **sin guardarlas**, con el replay de siempre.

Cada operación mueve el saldo de la cuenta (D4), así el "cash" del broker en Cuentas queda bien. Desde esta fase:
- **Cartera** pasa a ser la que informa el valor de las inversiones al patrimonio de Cuentas (D2).
- El **módulo viejo** de inversiones queda en **solo lectura** para operaciones (D18).

**Sin migración:** ninguno de los dos integrantes tiene datos en el módulo viejo (ver `01_DECISIONES_Y_MODELO.md` §6.1). Por eso esta fase no copia nada de `asset_trades` ni de `investment_assets`, y D11 queda sin efecto.

**Fuera de alcance:** importador IBKR (C4: agrega `source`, `external_id` y lote), tabla de posiciones con métricas y tarjetas de resumen (C6), dividendos (D10), CEDEARs y cripto. No agregar placeholders de esas fases.

---

## Decisión D18, tal como se aplica
`account_movements.ref_type` solo admite `'transfer'`, `'conversion'`, `'trade'` y `'yield'` (`CHECK` que no se puede cambiar). Cartera usa **`ref_type = 'trade'`** con `ref_id = cartera_trades.id`. Para que un `ref_id` nunca apunte a dos operaciones distintas:
1. El módulo viejo **deja de crear, editar y borrar operaciones** (`POST/PUT/DELETE /api/investments/trades` responden 409). Lo demás del módulo viejo queda igual.
2. Cartera **no registra operaciones** si la tabla `asset_trades` tiene filas (409). Hoy está vacía en las dos bases: esto es solo una red de seguridad. El chequeo tolera que la tabla no exista (se borra en C8).

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] C2 mergeada en `main`: existen `cartera_prices`, `cartera_fundamentals`, `server/services/carteraRefresh.js` y `server/routes/carteraMarket.js`.
- [ ] No existe la tabla `cartera_trades`.
- [ ] `server/index.js` registra el proveedor de valuación del módulo viejo (`registerAssetValuationProvider(() => loadPositions({ includeClosed: false }))`, de C0).
- [ ] En la base local del que implementa, `asset_trades` está vacía. Verificarlo **sin leer montos**:
  ```powershell
  node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('data/finanzas.db',{readOnly:true});console.log(d.prepare('SELECT COUNT(*) n FROM asset_trades').get().n)"
  ```
  Debe imprimir `0`. Si no, **detenerse y avisar**: este plan asume que no hay datos viejos.

## Contexto a leer
- `AGENTS.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §1.2b (`CHECK` de `account_movements`), §4.3 (reglas derivadas), §5 (D1, D2, D4, D5, D18) y §6.1
- `server/services/portfolio.js` (`tradeCashAmount`, `InsufficientQuantityError`, `replayPositions`) y `server/services/portfolio.test.js`
- `server/routes/investments.js` (`parseTrade`, `writeTradeMovement`, `POST/PUT/DELETE /trades`): son la referencia de estilo para los handlers nuevos
- `server/utils/ledger.js` (`insertMovement`, `deleteMovementsFor`, `negativeBalanceWarnings`), `server/utils/decimal.js`, `server/utils/validation.js`
- `server/services/assetValuation.js`, `server/index.js`
- `server/services/carteraQueries.js`, `server/services/carteraRefresh.js`, `server/routes/carteraCatalog.js`
- `client/src/components/cartera/*`, `client/src/services/api.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR (solo agregar `cartera_trades` al bloque de Cartera) |
| `server/routes/settings.js` | MODIFICAR (solo `PATRIMONIO_TABLES` y `version`) |
| `server/services/positions.js` | CREAR (con código movido desde `portfolio.js`) |
| `server/services/positions.test.js` | CREAR |
| `server/services/portfolio.js` | MODIFICAR (sacar 3 exports y re-exportarlos) |
| `server/services/carteraQueries.js` | MODIFICAR (agregar consultas de operaciones y posiciones) |
| `server/services/carteraRefresh.js` | MODIFICAR (solo la consulta `listingsToPrice`) |
| `server/routes/carteraTrades.js` | CREAR |
| `server/routes/carteraTrades.test.js` | CREAR |
| `server/routes/carteraCatalog.js` | MODIFICAR (solo los `DELETE` de activo y de cotización) |
| `server/routes/investments.js` | MODIFICAR (solo el comienzo de `POST/PUT/DELETE /trades`) |
| `server/index.js` | MODIFICAR (router nuevo y proveedor de valuación) |
| `client/src/services/api.js` | MODIFICAR (solo agregar funciones al final) |
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR (tercera vista) |
| `client/src/components/cartera/OperationsView.jsx` | CREAR |
| `client/src/components/cartera/modals/TradeModal.jsx` | CREAR |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- **No** tocar `server/services/portfolio.test.js` ni ningún otro test existente.
- **No** cambiar el `CREATE TABLE` de `account_movements` ni de ninguna tabla que ya esté en `main`.
- No guardar posiciones, PPP, costo ni resultados: se calculan con `replayPositions()`.
- No usar `Number()`, `parseFloat()` ni `+x` sobre cantidades en el backend: `isValidQuantity`, `normalizeQty`, `dec`.
- No usar `await` dentro de `withTransaction` (esta fase no llama a APIs externas).
- No agregar `source`, `external_id`, `batch_id` ni `fee_currency` a `cartera_trades` (los agrega C4 si los necesita).
- No tocar Cuentas (salvo lo que ya hace el ledger), `analytics.js`, ni las rentas ni las estrategias del módulo viejo.

---

## T1 · Tabla `cartera_trades` y backup
### 1.1 `server/db.js`
Dentro del `db.exec` del bloque de Cartera, **después** del índice `idx_cartera_api_calls_lookup` (C2), agregar **exactamente**:
```sql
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
```
`quantity` es `TEXT` (string exacto, hasta 12 decimales). `price` y `fee` están en la moneda de la cotización (`cartera_listings.currency`). `time` es `HH:MM` o `HH:MM:SS`, opcional; ordena operaciones del mismo día.

### 1.2 `server/routes/settings.js`
1. Agregar `'cartera_trades'` al final de `PATRIMONIO_TABLES` (sus padres, `accounts` y `cartera_listings`, ya están antes).
2. `version: '1.7'` → `version: '1.8'`.

**Checks:** `npm test` verde; `GET /api/settings/backup` → `version: '1.8'` con `cartera_trades: []`.
**Commit:** `feat(cartera-c3): T1 tabla de operaciones`

---

## T2 · Replay en `server/services/positions.js`
### 2.1 Mover
Crear `server/services/positions.js` con este encabezado **exacto**:
```js
import { dec, normalizeQty, toNumber } from '../utils/decimal.js';

// Trade cash, weighted-average replay and valuation. Pure (no db).
// Moved from portfolio.js in C3; portfolio.js re-exports the moved functions for the legacy module.

```
y **mover** a continuación, desde `server/services/portfolio.js`, **sin cambios salvo el punto 2.2**: `tradeCashAmount`, la clase `InsufficientQuantityError` y `replayPositions` (con sus comentarios).

En `portfolio.js`:
1. Borrar esos tres bloques.
2. Debajo de la línea de re-export de `fx.js` (de C0), agregar **exactamente**:
```js
// Trade replay moved to positions.js (C3). Re-exported until the legacy module is removed (C8).
export { tradeCashAmount, InsufficientQuantityError, replayPositions } from './positions.js';
```
(Revisado al escribir el plan: lo que queda en `portfolio.js` —`valuate`, `daysBetween` y las funciones de estrategias— no usa esas tres funciones, así que alcanza con el re-export.)
3. No tocar el import de `decimal.js` de `portfolio.js` (`valuate` sigue usando `dec` y `toNumber`; `normalizeQty` queda sin uso, y eso no rompe nada: el backend no pasa por `oxlint`).

### 2.2 Único cambio de comportamiento: desempate por hora
En `replayPositions`, reemplazar **solo** el ordenamiento:
```js
  const sorted = [...trades].sort((a, b) =>
    a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1));
```
por **exactamente**:
```js
  // Order: date, then time (trades without time first), then id.
  const sorted = [...trades].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const ta = a.time || '';
    const tb = b.time || '';
    if (ta !== tb) return ta < tb ? -1 : 1;
    return a.id - b.id;
  });
```
Para las operaciones del módulo viejo (sin `time`) el orden queda idéntico: `portfolio.test.js` tiene que seguir pasando **sin tocarlo**.

### 2.3 Valuación de Cartera
Agregar al final de `positions.js`, **exacto**:
```js
// Market value of a Cartera position in the listing currency. Without price, it is valued at cost.
// price: { price, ... } from pickBestPrice, or null. unrealized_return is a fraction (0.25 = 25 %).
export function valuatePosition(position, price) {
  if (position.is_closed) {
    return { value: 0, price_missing: false, unrealized_pnl: 0, unrealized_return: null };
  }
  const hasPrice = Boolean(price && price.price > 0);
  const value = hasPrice ? toNumber(dec(position.quantity).times(dec(price.price))) : position.cost_basis;
  const unrealized = value - position.cost_basis;
  return {
    value,
    price_missing: !hasPrice,
    unrealized_pnl: unrealized,
    unrealized_return: position.cost_basis > 0 ? unrealized / position.cost_basis : null
  };
}
```

### 2.4 `server/services/positions.test.js` (exacto)
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { replayPositions, valuatePosition } from './positions.js';
import * as portfolio from './portfolio.js';
import * as positions from './positions.js';

test('same-day trades are replayed by time, then id', () => {
  // Inserted out of order: the sell (id 1) happens after the buy (id 2) on the same day.
  const trades = [
    { id: 1, trade_type: 'sell', quantity: '5', price: 110, fee: 0, date: '2026-10-01', time: '15:00' },
    { id: 2, trade_type: 'buy', quantity: '10', price: 100, fee: 0, date: '2026-10-01', time: '10:30' }
  ];
  const r = replayPositions(trades);
  assert.equal(r.quantity, '5');
  assert.equal(r.realized_pnl, 50);
});

test('without time the order is date, then id (legacy behaviour)', () => {
  const trades = [
    { id: 2, trade_type: 'sell', quantity: '5', price: 110, fee: 0, date: '2026-10-01' },
    { id: 1, trade_type: 'buy', quantity: '10', price: 100, fee: 0, date: '2026-10-01' }
  ];
  assert.equal(replayPositions(trades).quantity, '5');
});

test('valuatePosition uses the price, or the cost when there is none', () => {
  const pos = replayPositions([{ id: 1, trade_type: 'buy', quantity: '2', price: 100, fee: 1, date: '2026-10-01' }]);
  const withPrice = valuatePosition(pos, { price: 120 });
  assert.equal(withPrice.value, 240);
  assert.equal(withPrice.unrealized_pnl, 39);
  assert.equal(withPrice.price_missing, false);
  const noPrice = valuatePosition(pos, null);
  assert.equal(noPrice.value, 201);
  assert.equal(noPrice.price_missing, true);
});

test('portfolio.js re-exports the moved replay functions', () => {
  assert.equal(portfolio.replayPositions, positions.replayPositions);
  assert.equal(portfolio.tradeCashAmount, positions.tradeCashAmount);
  assert.equal(portfolio.InsufficientQuantityError, positions.InsufficientQuantityError);
});
```
**Check:** `npm test` → todo verde, **incluido `portfolio.test.js` sin modificar**, +4 tests.
**Commit:** `feat(cartera-c3): T2 replay con desempate por hora y valuación de Cartera`

---

## T3 · Consultas de operaciones y posiciones (`server/services/carteraQueries.js`)
1. Agregar los imports:
```js
import { replayPositions, valuatePosition } from './positions.js';
```
(`pickBestPrice` ya está importado desde C2.)
2. Agregar al final del archivo, **exacto**:
```js
// True if the legacy asset_trades table exists and has rows (their ref_ids would clash with Cartera, see D18).
export function legacyTradesExist() {
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'asset_trades'").get();
  return Boolean(table) && Boolean(db.prepare('SELECT 1 FROM asset_trades LIMIT 1').get());
}

const TRADE_SELECT = `
  SELECT t.*, l.ticker, l.exchange, l.currency, l.asset_id, a.name AS asset_name, a.asset_class, ac.name AS account_name
  FROM cartera_trades t
  JOIN cartera_listings l ON l.id = t.listing_id
  JOIN cartera_assets a ON a.id = l.asset_id
  JOIN accounts ac ON ac.id = t.account_id
`;

export function getCarteraTrade(id) {
  return db.prepare(`${TRADE_SELECT} WHERE t.id = ?`).get(Number(id)) || null;
}

// All trades of one (listing, account) pair, ready for replayPositions.
export function getCarteraPositionTrades(listingId, accountId) {
  return db.prepare(`
    SELECT id, trade_type, quantity, price, fee, date, time
    FROM cartera_trades WHERE listing_id = ? AND account_id = ?
  `).all(listingId, accountId);
}

function groupByPosition(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.listing_id}:${row.account_id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

// Trades with cash_amount and realized_pnl (from the replay of their whole position), newest first.
// filters: { listingId, accountId, assetId }
export function listCarteraTrades({ listingId = null, accountId = null, assetId = null } = {}) {
  const rows = db.prepare(TRADE_SELECT).all();
  const results = {};
  for (const trades of groupByPosition(rows).values()) {
    Object.assign(results, replayPositions(trades).trade_results);
  }
  return rows
    .filter((t) => (!listingId || t.listing_id === Number(listingId))
      && (!accountId || t.account_id === Number(accountId))
      && (!assetId || t.asset_id === Number(assetId)))
    .map((t) => ({ ...t, cash_amount: results[t.id]?.cash_amount ?? null, realized_pnl: results[t.id]?.realized_pnl ?? null }))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      const ta = a.time || '';
      const tb = b.time || '';
      if (ta !== tb) return ta < tb ? 1 : -1;
      return b.id - a.id;
    });
}

// Positions per (listing, account), replayed and valued with the best known price.
// filters: { accountId, includeClosed }
export function loadCarteraPositions({ accountId = null, includeClosed = false } = {}) {
  const params = [];
  let sql = TRADE_SELECT;
  if (accountId) {
    sql += ' WHERE t.account_id = ?';
    params.push(Number(accountId));
  }
  const groups = groupByPosition(db.prepare(sql).all(...params));
  const listingIds = [...new Set([...groups.values()].map((g) => g[0].listing_id))];
  const prices = pricesByListing(listingIds);
  const positions = [];
  for (const trades of groups.values()) {
    const first = trades[0];
    const replay = replayPositions(trades);
    if (replay.is_closed && !includeClosed) continue;
    const price = pickBestPrice(prices[first.listing_id]);
    positions.push({
      listing_id: first.listing_id,
      account_id: first.account_id,
      account_name: first.account_name,
      asset_id: first.asset_id,
      asset_name: first.asset_name,
      asset_class: first.asset_class,
      ticker: first.ticker,
      exchange: first.exchange,
      currency: first.currency,
      quantity: replay.quantity,
      cost_basis: replay.cost_basis,
      avg_price: replay.avg_price,
      realized_pnl: replay.realized_pnl,
      is_closed: replay.is_closed,
      opened_at: replay.opened_at,
      trade_count: trades.length,
      price,
      ...valuatePosition(replay, price)
    });
  }
  return positions.sort((a, b) => a.asset_name.localeCompare(b.asset_name, 'es') || a.account_id - b.account_id);
}
```
Notas: `pricesByListing` es la función interna de C2 (mismo archivo). `replayPositions` acepta filas con campos de más.

**Check:** `node -e "import('./server/services/carteraQueries.js').then(m=>console.log(Array.isArray(m.loadCarteraPositions()), m.legacyTradesExist()))"` imprime `true false` (con el server parado).
**Commit:** `feat(cartera-c3): T3 consultas de operaciones y posiciones`

---

## T4 · Router de operaciones (`server/routes/carteraTrades.js`)
Un `Router()` montado en `/api/cartera` (junto con el del catálogo, ver T6). Mismas convenciones que C1. Rutas en este orden:

| Método y ruta | Entrada | Respuesta OK | Errores |
|---|---|---|---|
| `GET /positions` | `?account_id=&include_closed=1` | `data: loadCarteraPositions(...)` | — |
| `GET /trades` | `?listing_id=&account_id=&asset_id=` | `data: listCarteraTrades(...)` | — |
| `POST /trades` | ver 4.1 | 201, `data: trade` (forma de `listCarteraTrades`, filtrando por `id`), `warnings` | 400, 404, 409 |
| `PUT /trades/:id` | ver 4.2 | `data: trade`, `warnings` | 400, 404, 409 |
| `DELETE /trades/:id` | — | `data: { id }` | 404, 400 si deja ventas sin tenencia, 409 |

### 4.1 Validación (función `parseCarteraTrade(body)`, que devuelve `{ error }` o `{ value }`)
| Campo | Regla | Mensaje de error (400) |
|---|---|---|
| `listing_id` | existe en `cartera_listings` | `'La cotización no existe.'` (404 si el id es válido pero no existe) |
| moneda de la cotización | en `CURRENCIES` de `validation.js` (`ARS`, `USD`, `USDT`) | `'Solo se pueden registrar operaciones en ARS, USD o USDT.'` (D5) |
| `account_id` | `getActiveAccount(id)` de `accountQueries.js` y `type` en `('broker', 'exchange')` | `'Elegí una cuenta activa de tipo Broker o Exchange.'` |
| `trade_type` | `'buy'` o `'sell'` | `'Tipo de operación inválido.'` |
| `quantity` | **string**, `isValidQuantity(quantity)` → se guarda `normalizeQty(quantity)` | `'Cantidad inválida (número positivo, hasta 12 decimales, como texto).'` |
| `price` | `parseMoney(price)` (> 0) | `'El precio tiene que ser mayor a cero.'` |
| `fee` | `parseMoney(fee ?? 0, { allowZero: true })` | `'La comisión no puede ser negativa.'` |
| `date` | `isValidDate(date)` y `date <= todayISO()` | `'Fecha inválida.'` / `'La fecha no puede ser futura.'` |
| `time` | opcional; `/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/` | `'Hora inválida (HH:MM).'` |
| `notes` | `cleanText(notes, 500)` | — |

`fee` se guarda con `roundMoney(fee, currency)`. `price` se guarda **tal cual** (puede tener más decimales que la moneda, igual que en el módulo viejo).

### 4.2 Escritura
Antes de cualquier escritura (`POST`, `PUT`, `DELETE`): si `legacyTradesExist()` → 409 `'Hay operaciones en el módulo viejo de inversiones. Avisá antes de seguir: Cartera no puede registrar operaciones mientras existan.'`

**`POST /trades`**, dentro de `withTransaction`:
1. `INSERT INTO cartera_trades (listing_id, account_id, trade_type, quantity, price, fee, date, time, notes)`; `id = Number(info.lastInsertRowid)`.
2. `replayPositions(getCarteraPositionTrades(listing_id, account_id))` (si tira `InsufficientQuantityError`, el rollback deshace todo).
3. `insertMovement({ account_id, currency, amount: toNumber(tradeCashAmount(t)), kind: trade_type === 'buy' ? 'trade_buy' : 'trade_sell', ref_type: 'trade', ref_id: id, date, notes: \`${trade_type === 'buy' ? 'Compra' : 'Venta'} ${quantity} ${ticker}\` })`.

Después de la transacción: `warnings = trade_type === 'buy' ? negativeBalanceWarnings(account, [currency]) : []` (D2 del plan viejo: comprar sin liquidez se avisa, no se bloquea).

**`PUT /trades/:id`**: 404 si no existe. `listing_id` y `account_id` **no** se pueden cambiar: si vienen distintos → 400 `'Para cambiar el activo o la cuenta, borrá la operación y cargala de nuevo.'`. Los demás campos se validan como en 4.1 (completando con los valores guardados los que no vienen). Dentro de `withTransaction`: `UPDATE`, replay de la posición, `deleteMovementsFor('trade', id)` e `insertMovement(...)` de nuevo. `warnings` igual que en `POST`.

**`DELETE /trades/:id`**: 404 si no existe. Dentro de `withTransaction`: `DELETE FROM cartera_trades WHERE id = ?`, `deleteMovementsFor('trade', id)` y replay de lo que queda de la posición.

**Errores de replay** (`err.code === 'INSUFFICIENT_QUANTITY'`), en los tres casos → 400 con: `\`Tenencia insuficiente: el ${err.date} se venden ${err.requested} pero había ${err.available}.\``. En `DELETE`, el mensaje es `'No se puede borrar: dejaría ventas posteriores sin tenencia.'`.

Imports del router: `db`, `withTransaction` (`../db.js`); `isValidQuantity`, `normalizeQty`, `roundMoney`, `toNumber` (`../utils/decimal.js`); `CURRENCIES`, `todayISO`, `isValidDate`, `parseMoney`, `cleanText` (`../utils/validation.js`); `insertMovement`, `deleteMovementsFor`, `negativeBalanceWarnings` (`../utils/ledger.js`); `getActiveAccount` (`../services/accountQueries.js`); `tradeCashAmount`, `replayPositions` (`../services/positions.js`); `legacyTradesExist`, `getCarteraPositionTrades`, `listCarteraTrades`, `loadCarteraPositions` (`../services/carteraQueries.js`). **No** importar nada de `portfolio.js` ni `portfolioQueries.js`.

**Check:** `npm test` verde (los tests HTTP llegan en T7).
**Commit:** `feat(cartera-c3): T4 endpoints de operaciones y posiciones`

---

## T5 · Módulo viejo en solo lectura (D18) y bloqueos del catálogo
### 5.1 `server/routes/investments.js`
En `POST /trades`, `PUT /trades/:id` y `DELETE /trades/:id`, agregar como **primera línea dentro del `try`**, **exacto**:
```js
    // C3 (D18): trades moved to Cartera; this legacy module is read-only for trades.
    return res.status(409).json({ success: false, error: 'Las operaciones ahora se registran en la pestaña Cartera. Este módulo quedó de solo lectura.' });
```
El resto del handler queda como está (código inalcanzable que se borra en C8; el backend no pasa por `oxlint`, así que no genera errores de lint).

### 5.2 `server/routes/carteraCatalog.js`
- `DELETE /assets/:id`: antes de borrar, si existe alguna fila en `cartera_trades` cuyo `listing_id` pertenezca al activo → 409 `'El activo tiene operaciones. Desactivalo en lugar de borrarlo.'`
- `DELETE /listings/:id`: antes de la regla de "única cotización", si la cotización tiene operaciones → 409 `'La cotización tiene operaciones registradas.'`

### 5.3 `server/services/carteraRefresh.js`
En `listingsToPrice`, reemplazar la condición `AND l.is_primary = 1` por:
```sql
AND (l.is_primary = 1 OR EXISTS (SELECT 1 FROM cartera_trades t WHERE t.listing_id = l.id))
```
(Así también se actualiza el precio de cotizaciones no principales que tienen operaciones.) Nada más cambia.

**Check:** `npm test` verde. `Invoke-RestMethod -Method Post http://127.0.0.1:3001/api/investments/trades -ContentType 'application/json' -Body '{}'` → error 409 con el mensaje de solo lectura.
**Commit:** `feat(cartera-c3): T5 módulo viejo en solo lectura y bloqueos de borrado`

---

## T6 · Registro del router y proveedor de valuación (`server/index.js`)
1. Debajo de `import carteraMarketRouter from './routes/carteraMarket.js';` agregar `import carteraTradesRouter from './routes/carteraTrades.js';`
2. **Antes** de `app.use('/api/cartera', carteraCatalogRouter);` agregar `app.use('/api/cartera', carteraTradesRouter);`
3. Reemplazar las líneas de C0:
```js
import { loadPositions } from './services/portfolioQueries.js';
```
por:
```js
import { loadCarteraPositions } from './services/carteraQueries.js';
```
y el bloque:
```js
// Legacy investments module reports its open positions to Accounts net-worth.
// Cartera replaces this registration when it takes over positions (C3).
registerAssetValuationProvider(() => loadPositions({ includeClosed: false }));
```
por **exactamente**:
```js
// Cartera reports the market value of its open positions to Accounts net-worth (C3).
registerAssetValuationProvider(() => loadCarteraPositions({ includeClosed: false })
  .map((p) => ({ account_id: p.account_id, currency: p.currency, value: p.value })));
```

**Checks:**
1. `npm run server` arranca; `GET /api/cartera/positions` → `data: []`.
2. `GET /api/accounts/net-worth` responde igual que antes (el módulo viejo no tenía posiciones, así que `assets` sigue en 0).

**Commit:** `feat(cartera-c3): T6 Cartera informa el valor de inversiones al patrimonio`

---

## T7 · Tests HTTP (`server/routes/carteraTrades.test.js`)
Mismo estilo que `server/routes/cartera.test.js`. Montar `carteraTradesRouter` y `carteraCatalogRouter` en `/api/cartera` (en ese orden) y `accountsRouter` en `/api/accounts`. Crear lo necesario con la API (cuenta broker con `POST /api/accounts`, activo con `enrich: false`) y limpiar todo al final en `finally`: borrar las operaciones con `DELETE /api/cartera/trades/:id` **antes** que el activo y la cuenta. Sin red.

Casos obligatorios:
1. **Compra y venta:** compra `'10'` a 100 con comisión 1 → 201; el saldo de la cuenta (`GET /api/accounts` → `balances.USD`) baja 1001 y la respuesta trae `warnings` de saldo insuficiente (la cuenta arranca en 0). Venta `'4'` a 120 con comisión 1 → 201; `GET /api/cartera/positions` → `quantity: '6'`, `avg_price` ≈ 100,1 y `realized_pnl` ≈ 78,6 (479 − 400,4).
2. **Cantidades exactas:** comprar `'0.000045123987'` y vender `'0.000045123987'` → la posición queda cerrada (`include_closed=1` la muestra con `is_closed: true`, `quantity: '0'`).
3. **Vender de más:** vender `'100'` → 400 "Tenencia insuficiente"; ni la operación ni el movimiento quedaron (contar movimientos `ref_type = 'trade'` con `db` antes y después).
4. **Orden por hora:** el mismo día, venta a las `15:00` cargada **antes** que la compra de las `10:00` → la venta da 400 al cargarla primero (todavía no hay tenencia); cargando primero la compra y después la venta con hora anterior (`09:00`) → 400. Con la venta a las `15:00` → 201.
5. **Editar:** cambiar el precio de la compra → el movimiento de la cuenta se recalcula (un solo movimiento por operación, con el monto nuevo); intentar cambiar `account_id` → 400.
6. **Borrar:** borrar la compra cuando hay una venta posterior → 400 "No se puede borrar"; borrar la venta y después la compra → 200 y no queda ningún movimiento de esas operaciones.
7. **Validaciones:** cantidad como número (`10`) → 400; cuenta de tipo `bank` → 400; fecha futura → 400; hora `'25:00'` → 400; cotización en `EUR` (activo manual con `currency: 'USD'` y después cambiar la moneda **directo con `db`** a `'EUR'`) → 400.
8. **Bloqueos:** con una operación cargada, `DELETE /api/cartera/assets/:id` → 409 y `DELETE /api/cartera/listings/:id` → 409.
9. **Módulo viejo:** montar también `investmentsRouter` en `/api/investments`; `POST /api/investments/trades` → 409.
10. **Red de seguridad D18:** insertar con `db` una fila en `asset_trades` (con un `investment_assets` y una cuenta de prueba), comprobar que `POST /api/cartera/trades` → 409, y borrar esas filas en `finally`.

**Check:** `npm test` → todo verde.
**Commit:** `test(cartera-c3): T7 tests HTTP de operaciones y posiciones`

---

## T8 · Frontend: vista "Operaciones"
### 8.1 `client/src/services/api.js`: agregar al final
```js
// ---------------- Cartera: trades and positions (C3) ----------------
export async function fetchCarteraPositions(filters = {}) {
  const res = await fetch(`${API_BASE}/cartera/positions${buildQuery(filters)}`);
  return res.json();
}
export async function fetchCarteraTrades(filters = {}) {
  const res = await fetch(`${API_BASE}/cartera/trades${buildQuery(filters)}`);
  return res.json();
}
export const createCarteraTrade = (data) => sendJson('POST', `${API_BASE}/cartera/trades`, data);
export const updateCarteraTrade = (id, data) => sendJson('PUT', `${API_BASE}/cartera/trades/${id}`, data);
export const deleteCarteraTrade = (id) => sendJson('DELETE', `${API_BASE}/cartera/trades/${id}`);
```

### 8.2 `CarteraView.jsx`
Agregar la opción `{ value: 'operations', label: 'Operaciones' }` al `SegmentedControl` (después de "Watchlists") y renderizar `<OperationsView reloadToken={reloadToken} />`.

### 8.3 `OperationsView.jsx`
- Carga `fetchCarteraTrades(filtros)`, `fetchCarteraAssets()` (para los selects) y `fetchAccounts()` (de Cuentas; se usan solo las activas de tipo `broker` y `exchange`).
- **Botonera:** "Nueva operación" (`primaryButtonClass`, ícono `Plus`), deshabilitado si no hay cuentas broker/exchange activas o no hay activos. Si falta la cuenta, debajo en `text-xs text-slate-400`: "Creá una cuenta de tipo Broker o Exchange en la pestaña Cuentas para registrar operaciones." Si faltan activos: "Primero registrá activos en el Catálogo."
- **Filtros:** select "Todos los activos" + activos (por `asset_id`), select "Todas las cuentas" + cuentas broker/exchange.
- **Tabla** (tarjeta con `overflow-x-auto`): "Fecha" (`formatDate(date)` + `time` en `text-slate-500` si hay), "Tipo" ("Compra" en `text-emerald-400`, "Venta" en `text-rose-400`), "Activo" (`ticker` en negrita + `asset_name` en `text-xs text-slate-500`), "Cuenta", "Cantidad" (`formatQuantity(quantity)`), "Precio" (`formatMoney(price, currency, { maxDecimals: price < 1 ? 6 : 2 })`), "Comisión", "Total" (`formatMoney(cash_amount, currency)` con `amountColor`), "Resultado" (solo ventas: `formatMoney(realized_pnl, currency)` con `amountColor`; compras "—"), y botones `Edit3` (abre `TradeModal` en modo edición) y `Trash2` (`window.confirm('¿Borrar esta operación? Se revierte su movimiento en la cuenta.')`).
- Error al borrar → `ErrorBox` arriba de la tabla.
- **Vacío:** "Todavía no registraste operaciones. Usá «Nueva operación»."

### 8.4 `modals/TradeModal.jsx` (título "Nueva operación" o "Editar operación")
- Campos (`Field`):
  - "Activo": select de cotizaciones del catálogo (cada listing de cada activo activo: "AAPL · Apple Inc. (US · USD)"). En edición, deshabilitado.
  - "Cuenta": select de cuentas broker/exchange activas. En edición, deshabilitado.
  - "Tipo": `SegmentedControl` Compra / Venta.
  - "Fecha" (`type="date"`, default hoy, `max` hoy) y "Hora (opcional)" (`type="time"`).
  - "Cantidad" (`inputMode="decimal"`, se normaliza con `normalizeDecimalInput` y se envía **como string**; validación en el cliente con `/^\d+(\.\d{1,12})?$/`).
  - "Precio" y "Comisión" (`inputMode="decimal"`, `normalizeDecimalInput`, default comisión `0`).
  - "Notas".
- **Vista previa** (`text-xs text-slate-400`), solo informativa:
  - "Tenencia actual: {formatQuantity(quantity)} · PPP {formatMoney(avg_price, currency)}" de la posición abierta de esa cotización y cuenta (`fetchCarteraPositions({ account_id })`, buscando por `listing_id`), o "Sin tenencia en esta cuenta".
  - "Total estimado: {formatMoney(total, currency)}" con `total = cantidad × precio + comisión` (compra) o `− comisión` (venta). En el frontend se puede usar `Number` para esta estimación: es solo visual.
  - Si es venta y la cantidad supera la tenencia: aviso ámbar "Estás vendiendo más de lo que tenés: el servidor la va a rechazar."
- Guardar: error → `ErrorBox`; con `warnings` → "Operación guardada con advertencias" + `WarningBox` + "Entendido"; sin warnings → cerrar y refrescar.

**Checks:** `npm run build` y `npm --prefix client run lint` sin errores nuevos.
**Commit:** `feat(cartera-c3): T8 vista Operaciones`

---

## T9 · Documentación (`PROJECT_INDEX.md`)
- Árbol: `server/services/positions.js` (+ test), `server/routes/carteraTrades.js` (+ test), `client/src/components/cartera/OperationsView.jsx` y `modals/TradeModal.jsx`. En `portfolio.js`, anotar que re-exporta lo movido a `positions.js`.
- Sección 2: tabla `cartera_trades`; regla "cada operación escribe un movimiento con `ref_type = 'trade'`, `ref_id = cartera_trades.id` (D18)".
- Sección 3: endpoints de `carteraTrades.js`; en `I. Inversiones`, anotar que `POST/PUT/DELETE /api/investments/trades` responden 409 (solo lectura desde C3). En `GET /api/accounts/net-worth`, el proveedor de valuación pasa a ser Cartera.
- Sección 3.G: backup `version 1.8`.
- Sección 4.A: la pestaña Cartera suma la vista "Operaciones".
- Actualizar "Última actualización".

**Commit:** `docs(cartera-c3): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Con backup previo: `Copy-Item data\finanzas.db data\finanzas.pre-c3.db`.

- [ ] `npm test` → todo verde, **`portfolio.test.js` sin modificar**. `npm run build` OK. Lint sin errores nuevos.
- [ ] En Cuentas, crear una cuenta "IBKR prueba" de tipo Broker con saldo inicial de USD 5.000.
- [ ] Cartera → Operaciones → comprar 10 AAPL a 200 con comisión 1 → el saldo USD de "IBKR prueba" en Cuentas baja a 2.999.
- [ ] Vender 4 a 250 → el saldo sube 999; la venta muestra "Resultado" positivo; `GET /api/cartera/positions` muestra 6 AAPL con PPP 200,1.
- [ ] El patrimonio de Cuentas (y la franja del Dashboard) suma el valor de las 6 AAPL a precio de mercado (o a costo, si no hay precio).
- [ ] Editar la compra (precio 210) → la venta recalcula su resultado y el saldo de la cuenta se ajusta.
- [ ] Intentar borrar la compra → mensaje "No se puede borrar…". Borrar la venta y después la compra → el saldo vuelve a USD 5.000.
- [ ] Comprar sin saldo suficiente → se guarda con "Operación guardada con advertencias".
- [ ] Intentar borrar el activo con operaciones desde el Catálogo → mensaje de que tiene operaciones.
- [ ] Patrimonio & Inversiones (modo Pro): sus pantallas cargan; cargar una operación ahí muestra el mensaje de solo lectura.
- [ ] Borrar la cuenta "IBKR prueba" con operaciones → Cuentas responde que tiene movimientos (409).
- [ ] `GET /api/settings/backup` → `version: '1.8'` con `cartera_trades`.
- [ ] El resto de la app sigue igual.
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c3.db`.

---

## Diferencias con el modelo del Paso 1 (`01_DECISIONES_Y_MODELO.md` §4.2 y §4.4)
| Cambio | Motivo |
|---|---|
| `cartera_trades` sin `source`, `external_id`, `batch_id` ni `fee_currency` | Solo los usa el importador de IBKR (C4). Se agregan ahí con `addColumnIfMissing` y, para la unicidad de `(source, external_id)`, un `CREATE UNIQUE INDEX IF NOT EXISTS` (`ALTER TABLE ADD COLUMN` no admite `UNIQUE`). |
| `ref_type = 'trade'` en vez de `'cartera_trade'` | El `CHECK` de `account_movements` no admite valores nuevos (D18). |
| Sin migración del módulo viejo | Está vacío en las dos bases (§6.1). |
| `replayPositions` se mueve a `positions.js` sin renombrar `priceDivisor` a `price_ratio` | Cartera llama siempre con divisor 1; el ratio de CEDEARs se diseña en su fase. Renombrar tocaría al módulo viejo sin necesidad. |
| La cuenta tiene que ser de tipo `broker` o `exchange` | Aplica D1 tal como lo describe §4.2 ("el broker es una cuenta de Cuentas con `type IN ('broker','exchange')`"). |

## Qué queda para fases siguientes (no hacer acá)
- C4: importador IBKR (agrega `source`, `external_id`, lote y la deduplicación).
- C6: tabla de posiciones con métricas, tarjetas de resumen (valor total, P&L no realizado, cash, cantidad de posiciones) y watchlists con métricas.
- C8: sacar el bloqueo de solo lectura junto con todo el módulo viejo, `legacyTradesExist()` y los re-exports.

# CONTEXTO SINTETIZADO: Cartera C4 · Importador IBKR
> Generado por scouts atómicos cuantitativos (<= 2 archivos por lote).
> Prohibido a los implementadores y diseñadores escanear el repositorio fuera de este documento.

## 1. Rutas y Módulos Relevantes
- `server/utils/csvParser.js`: parsing RFC-4180 de CSV y detección de delimitadores.
- `server/utils/decimal.js`: aritmética de precisión (Big.js), `isValidQuantity`, `normalizeQty`, `roundMoney`, `toNumber`.
- `server/utils/validation.js`: validadores de moneda (`CURRENCIES = ['ARS', 'USD', 'USDT']`), fechas y montos.
- `server/utils/ledger.js`: movimientos de cuenta (`insertMovement`, `deleteMovementsFor`, `negativeBalanceWarnings`).
- `server/services/positions.js`: cálculo y replay de posiciones (`replayPositions`, `tradeCashAmount`, `InsufficientQuantityError`).
- `server/services/carteraQueries.js`: consultas SQL de trades y posiciones (`getCarteraPositionTrades`, `legacyTradesExist`).
- `server/services/carteraCatalog.js`: normalización de tickers (`normalizeTicker`) y catálogo de activos.
- `server/routes/carteraTrades.js`: CRUD y validaciones de operaciones de cartera.
- `server/routes/import.js`: arquitectura de preview y confirmación del importador de extractos existente.
- `server/db.js`: inicialización de BD (`DatabaseSync`), `addColumnIfMissing`, `withTransaction`.
- `server/routes/settings.js`: `PATRIMONIO_TABLES` (orden de tablas para backup/restore) y versión de backup.
- `client/src/services/api.js`: cliente HTTP frontend (`sendJson`, `API_BASE = '/api'`).
- `client/src/components/cartera/OperationsView.jsx`: vista de operaciones, filtros y acciones.
- `client/src/components/cartera/modals/AssetSearchModal.jsx`: modal de búsqueda y alta de activos en el catálogo.

## 2. Contratos, Firmas y Funciones Exportadas

### CSV y Parsing
```javascript
export function parseCSV(text, delimiter = null) // string[][]
export function detectDelimiter(text) // ';' | ',' | '\t'
```

### Precisión y Decimales (`server/utils/decimal.js`)
```javascript
export function isValidQuantity(str) // boolean: ^\d+(\.\d{1,12})?$ y > 0
export function normalizeQty(value) // string: canoniza hasta 12 decimales
export function roundMoney(value, currency) // number: 2 dec (ARS/USD) o 6 dec (USDT)
export function toNumber(value) // number: solo para precios/montos, NUNCA cantidades
export function dec(value) // Big
export function isZero(value) // boolean
```

### Ledger y Movimientos (`server/utils/ledger.js`)
```javascript
export function insertMovement({ account_id, currency, amount, kind, ref_type = null, ref_id = null, date, notes = null }) // number (lastInsertRowid)
export function deleteMovementsFor(refType, refId) // void (dentro de withTransaction)
export function negativeBalanceWarnings(account, currencies) // string[]
```

### Replay y Posiciones (`server/services/positions.js`, `carteraQueries.js`)
```javascript
export function tradeCashAmount(trade, priceDivisor = 1) // Big (negativo en buy, positivo en sell)
export class InsufficientQuantityError extends Error { code = 'INSUFFICIENT_QUANTITY' }
export function replayPositions(trades, priceDivisor = 1) // { quantity, cost_basis, avg_price, realized_pnl, is_closed, trade_results }
export function getCarteraPositionTrades(listingId, accountId) // Array<Trade>
export function legacyTradesExist() // boolean (409 si existe migración pendiente)
```

### Catálogo y API (`server/services/carteraCatalog.js`, `client/src/services/api.js`)
```javascript
export function normalizeTicker(value) // string | null (regex /^[A-Z0-9][A-Z0-9.\-]{0,19}$/)
export const sendJson = (method, url, data) => Promise<any>
export const API_BASE = '/api'
```

## 3. Esquemas de Datos, DDL y Constantes

### DDL Existente en `server/db.js`
```sql
CREATE TABLE IF NOT EXISTS cartera_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL REFERENCES cartera_assets(id) ON DELETE CASCADE,
  ticker TEXT NOT NULL,
  exchange TEXT NOT NULL,
  currency TEXT NOT NULL,
  figi TEXT,
  provider_symbol TEXT,
  is_primary INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(ticker, exchange)
);

CREATE TABLE IF NOT EXISTS cartera_trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES cartera_listings(id) ON DELETE RESTRICT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  trade_type TEXT NOT NULL CHECK(trade_type IN ('buy', 'sell')),
  quantity TEXT NOT NULL,
  price REAL NOT NULL CHECK(price >= 0),
  fee REAL NOT NULL DEFAULT 0 CHECK(fee >= 0),
  date TEXT NOT NULL,
  time TEXT,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cartera_trades_position ON cartera_trades(listing_id, account_id, date, id);
```

### Nuevas Estructuras C4 para `server/db.js`
```sql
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

-- Migraciones evolutivas con addColumnIfMissing:
addColumnIfMissing('cartera_listings', 'ibkr_conid', 'TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_cartera_listings_ibkr_conid ON cartera_listings(ibkr_conid) WHERE ibkr_conid IS NOT NULL;');
addColumnIfMissing('cartera_trades', 'source', "TEXT NOT NULL DEFAULT 'manual'");
addColumnIfMissing('cartera_trades', 'external_id', 'TEXT');
addColumnIfMissing('cartera_trades', 'batch_id', 'INTEGER REFERENCES cartera_import_batches(id) ON DELETE SET NULL');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_cartera_trades_external ON cartera_trades(source, external_id) WHERE external_id IS NOT NULL;');
```

### Constantes de Moneda
`CURRENCIES = ['ARS', 'USD', 'USDT']`

## 4. Alertas y Casos Borde Relevados
- **Invariante de Cantidades:** `quantity` en BD es `TEXT` y en código se opera exclusivamente con `isValidQuantity` y `normalizeQty` de `decimal.js`. PROHIBIDO `Number()` o `parseFloat()` en backend.
- **Transaccionalidad Síncrona:** `withTransaction(() => { ... })` es síncrono nativo (`DatabaseSync`). Prohibido `async`/`await` adentro.
- **Rollback por Sobreventa:** `confirmIbkrImport` y `undoImportBatch` deben capturar `InsufficientQuantityError` (`code: 'INSUFFICIENT_QUANTITY'`) y rechazar con HTTP 400.
- **Saldo Insuficiente:** Advertencias no bloqueantes en `account_movements` se devuelven en `warnings: [...]`.
- **Privacidad Estricta de IBKR:** PROHIBIDO registrar o commitear datos reales o logs de contenidos de CSV. Tickers y valores inventados en tests.
- **Backup y Restore:** `cartera_import_batches` debe ubicarse en `PATRIMONIO_TABLES` antes de `cartera_trades` (padre antes que hijo). Versión de backup evoluciona a `'1.9'`.

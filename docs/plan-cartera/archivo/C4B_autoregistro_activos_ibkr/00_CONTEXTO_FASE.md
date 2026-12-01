# CONTEXTO SINTETIZADO: Cartera C4B · Auto-registro de Activos IBKR
> Contexto de contratos y firmas para aislamiento estricto de contexto v5.
> Prohibido a los implementadores escanear el repositorio fuera de este documento.

## 1. Rutas y Módulos Relevantes
- `server/services/ibkrFlex.js`: parser de CSV Flex Query Trades/Executions.
- `server/services/carteraImport.js`: servicio de clasificación, importación atómica y deshecho de lotes.
- `server/routes/carteraImport.js`: endpoints Express (`POST /ibkr/preview`, `POST /ibkr/confirm`).
- `client/src/components/cartera/modals/IbkrImportModal.jsx`: interfaz modal del importador.
- `PROJECT_INDEX.md`: catálogo maestro del proyecto.

## 2. Contratos, Firmas y Funciones Exportadas

### Parser IBKR (`server/services/ibkrFlex.js`)
```javascript
export const IBKR_COLUMN_ALIASES = {
  symbol: ['Symbol', 'Ticker'],
  description: ['Description'],
  conid: ['Conid', 'Contract ID', 'ContractId'],
  isin: ['ISIN'],
  figi: ['FIGI', 'ShareClassFIGI'], // Nuevo C4B
  listing_exchange: ['ListingExchange', 'Exchange'],
  currency: ['Currency', 'CurrencyPrimary'],
  asset_class: ['AssetClass', 'Asset Class'],
  ...
};

export function parseTradeRow(cells, colMapOrIndex, maybeIndex)
// Retorna { ok: true, value: { symbol, description, conid, isin, figi, listing_exchange, currency, ... } }
```

### DDL Existente en `server/db.js`
```sql
CREATE TABLE IF NOT EXISTS cartera_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  asset_class TEXT NOT NULL CHECK(asset_class IN ('stock', 'etf', 'crypto', 'cedear', 'bond', 'fund', 'other')),
  category_id INTEGER,
  isin TEXT UNIQUE,
  share_class_figi TEXT UNIQUE,
  country TEXT,
  sector TEXT,
  industry TEXT,
  description TEXT,
  my_call TEXT CHECK(my_call IS NULL OR my_call IN ('BUY', 'HOLD', 'HOLD_ROTATE', 'SELL')),
  my_thesis TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cartera_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL REFERENCES cartera_assets(id) ON DELETE CASCADE,
  ticker TEXT NOT NULL,
  exchange TEXT NOT NULL,
  currency TEXT NOT NULL,
  figi TEXT,
  provider_symbol TEXT,
  is_primary INTEGER NOT NULL DEFAULT 1,
  default_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL, -- Plataforma preferida
  ibkr_conid TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(ticker, exchange)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cartera_listings_ibkr_conid ON cartera_listings(ibkr_conid) WHERE ibkr_conid IS NOT NULL;
```

### Reglas de Auto-Alta en `server/services/carteraImport.js`
```javascript
export function autoRegisterAssetFromIbkr(row, targetAccountId, db)
// 1. Busca si ya existe activo por row.isin o row.figi (cartera_assets).
// 2. Si no existe, inserta en cartera_assets (name: row.description || row.symbol, isin, share_class_figi: row.figi, asset_class: 'stock' | 'etf').
// 3. Busca si existe listing (ticker = row.symbol, exchange = row.listing_exchange || 'US').
// 4. Si no existe, inserta en cartera_listings con default_account_id = targetAccountId, ibkr_conid = row.conid, figi = row.figi, currency = row.currency.
// 5. Retorna { asset_id, listing_id, ticker, is_new_asset: boolean }
```

## 3. Invariantes Técnicos
- SQLite `withTransaction` 100% síncrono (sin `async`/`await`).
- Cantidades tratadas exclusivamente como `string` vía `server/utils/decimal.js`.
- Cero logs con datos privados del CSV.
- `server/routes/analytics.js` y `data/finanzas.db` intocables.

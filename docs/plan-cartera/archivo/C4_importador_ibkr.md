# C4 · Importador de operaciones de IBKR

**Branch:** `feat/cartera-c4-ibkr`
**Tamaño:** M
**Objetivo:** importar las compras y ventas de acciones y ETF de Interactive Brokers desde un **Activity Flex Query en CSV** que el usuario descarga a mano (D9), sin duplicar nada si el mismo archivo (o uno con fechas superpuestas) se importa dos veces.

Flujo en dos pasos, como el importador de extractos existente:
1. **Vista previa:** cada fila del archivo queda como **nueva**, **duplicada**, **sin activo** (no está en el catálogo) o **inválida** (con el motivo).
2. **Confirmar:** se insertan solo las nuevas, en un **lote** que se puede **deshacer**.

Reglas:
- Los activos que no están en el catálogo **no se dan de alta solos** (D8). El usuario los registra con el buscador de C1, prellenado con el ISIN o el símbolo, y vuelve a analizar el archivo.
- Una vez importada una fila, su cotización recuerda el **conid** de IBKR, así la próxima vez se reconoce directo.
- Cada operación importada mueve el saldo de la cuenta broker igual que una manual (D4, D18).
- Solo se importan **ejecuciones de acciones/ETF (`STK`) en ARS, USD o USDT**. Opciones, futuros, forex, bonos, dividendos y retenciones quedan afuera (D10) y se informan como "inválidas" con su motivo.

**Fuera de alcance:** Flex Web Service / descarga automática (D9), dividendos (D10), otras secciones del Flex Query (Cash Transactions, Open Positions), conversión de comisiones en otra moneda.

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] C3 mergeada en `main`: existen `cartera_trades`, `server/services/positions.js`, `server/routes/carteraTrades.js` y `client/src/components/cartera/OperationsView.jsx`.
- [ ] `cartera_trades` todavía **no** tiene las columnas `source`, `external_id` ni `batch_id`, y `cartera_listings` no tiene `ibkr_conid`.
- [ ] **El usuario** tiene una cuenta de IBKR y puede crear un Flex Query (T1). El agente **no** entra a IBKR ni maneja credenciales.

## Contexto a leer
- `AGENTS.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §3 (importador: opciones, deduplicación y mapeo), §5 (D8, D9, D10, D18)
- `docs/plan-cartera/C3_posiciones_trades.md` (contrato de operaciones y ledger)
- `server/utils/csvParser.js` (`parseCSV`), `server/utils/decimal.js`, `server/utils/validation.js`, `server/utils/ledger.js`
- `server/routes/import.js` (estilo de preview/confirm del importador existente)
- `server/services/carteraQueries.js`, `server/services/positions.js`, `server/services/carteraCatalog.js`, `server/routes/carteraTrades.js`
- `client/src/components/cartera/OperationsView.jsx`, `client/src/components/cartera/modals/AssetSearchModal.jsx`, `client/src/services/api.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `docs/plan-cartera/C4_spike.md` | CREAR |
| `server/db.js` | MODIFICAR (tabla `cartera_import_batches` y 4 columnas nuevas con `addColumnIfMissing`) |
| `server/routes/settings.js` | MODIFICAR (solo `PATRIMONIO_TABLES` y `version`) |
| `server/services/ibkrFlex.js` | CREAR |
| `server/services/ibkrFlex.test.js` | CREAR |
| `server/services/carteraImport.js` | CREAR |
| `server/routes/carteraImport.js` | CREAR |
| `server/routes/carteraImport.test.js` | CREAR |
| `server/index.js` | MODIFICAR (solo registrar el router) |
| `client/src/services/api.js` | MODIFICAR (solo agregar funciones al final) |
| `client/src/components/cartera/OperationsView.jsx` | MODIFICAR (botón de importar y etiqueta "IBKR") |
| `client/src/components/cartera/modals/IbkrImportModal.jsx` | CREAR |
| `client/src/components/cartera/modals/AssetSearchModal.jsx` | MODIFICAR (solo la prop `initialQuery`) |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- **Nunca** commitear, copiar al repo ni pegar en el reporte un archivo real de IBKR. Tampoco números de cuenta, símbolos, cantidades ni montos reales. Los tests usan **solo datos inventados**.
- No loguear el contenido del CSV (ni en `console.log`, ni en mensajes de error).
- No agregar dependencias (el CSV se lee con `parseCSV`; el hash, con `node:crypto`).
- No llamar a IBKR ni a ninguna API (D9).
- No dar de alta activos automáticamente (D8).
- No convertir comisiones de otra moneda: esas filas quedan inválidas.
- No usar `Number()`/`parseFloat()` sobre cantidades en el backend.
- No tocar el módulo viejo, Cuentas ni `analytics.js`.

---

## T1 · Spike con un export real (sin exponer datos)
Las fuentes oficiales verificadas al escribir el plan (2026-10-15) confirman **qué campos** tiene la sección Trades, pero no **cómo se llaman las columnas en el CSV** ni el formato de fechas:
- IBKR Guides, creación de un Activity Flex Query: Performance & Reports → Flex Queries → "+" en Activity Flex Query → secciones y campos → Delivery Configuration con formato **CSV** y período. https://www.ibkrguides.com/orgportal/performanceandstatements/activityflex.htm
- IBKR Reporting Reference, sección Trades: campos *Account ID, Asset Class, Symbol, Description, Conid, Security ID, CUSIP, ISIN, FIGI, ListingExchange, Currency, Trade ID, IB Execution ID, Transaction Type, Trade Date, Trade Time, Buy/Sell, Quantity, Trade Price, IB Commission, IB Commission Currency, Net Cash, Multiplier, Level of Detail* (Executions, Orders, Closed Lots…). https://ibkrguides.com/reportingreference/reportguide/tradesfq.htm
- Un importador de terceros (Tapeboard) espera los encabezados `Symbol`, `AssetClass`, `CurrencyPrimary`, `TradeDate`, `DateTime`, `Quantity`, `Price`, `IBCommission` y `Buy/Sell` (fuente secundaria): https://tapeboard.com/manual/import-ibkr-flex-csv

Por eso el parser (T3) reconoce cada columna por una **lista de alias**, y este spike la confirma.

### 1.1 Lo hace el usuario en IBKR (el agente no entra)
1. Performance & Reports → Flex Queries → "+" en **Activity Flex Query**. Nombre: `App Control Financiero - Trades`.
2. Sección **Trades**: si pide nivel de detalle, elegir **Executions**. Campos: *Account ID, Asset Class, Symbol, Description, Conid, ISIN, Listing Exchange, Currency, IB Execution ID, Transaction Type, Level of Detail, Trade Date, Trade Time* (o *Date/Time* si no está), *Buy/Sell, Quantity, Trade Price, IB Commission, IB Commission Currency, Multiplier*.
3. Delivery Configuration: **Format: CSV**. Period: el que quieras (por ejemplo, Last 365 Calendar Days).
4. General Configuration: si aparecen, "Include column headers" = **Sí**; "Include header and trailer records" y "Include section code and line descriptor" = **No**. Anotar qué formato de fecha y hora quedó elegido.
5. Correr la query, descargar el CSV y dejarlo **fuera del repo** (por ejemplo, en Descargas).

### 1.2 Lo hace el agente: inspección que no muestra datos
Guardar este script en `$env:TEMP\ibkr_shape.mjs` (**no** en el repo) y correrlo con la ruta del archivo: `node $env:TEMP\ibkr_shape.mjs "C:\Users\<usuario>\Downloads\<archivo>.csv"`.
```js
import fs from 'node:fs';
import { parseCSV } from 'file:///<ruta-absoluta-del-repo>/server/utils/csvParser.js';

// Prints only the structure of an IBKR Flex CSV: column names, counts and value shapes. No amounts, no symbols.
const rows = parseCSV(fs.readFileSync(process.argv[2], 'utf8'), ',');
const headerAt = rows.findIndex((r) => r.includes('Buy/Sell') || r.includes('Quantity'));
const header = rows[headerAt] || [];
const col = (name) => header.indexOf(name);
const data = rows.slice(headerAt + 1).filter((r) => r.length === header.length && r[0] !== header[0]);
const count = (name) => {
  const i = col(name);
  const out = {};
  if (i >= 0) for (const r of data) out[r[i]] = (out[r[i]] || 0) + 1;
  return out;
};
const shapes = (name) => {
  const i = col(name);
  return i < 0 ? 'no existe' : [...new Set(data.map((r) => r[i].replace(/\d/g, 'd')))].slice(0, 5);
};
const sign = (name, side) => {
  const i = col(name);
  const s = col('Buy/Sell');
  if (i < 0 || s < 0) return 'no existe';
  const sel = data.filter((r) => r[s].toUpperCase().startsWith(side));
  return { total: sel.length, negativos: sel.filter((r) => r[i].trim().startsWith('-')).length };
};
console.log('Lineas antes del encabezado:', headerAt);
console.log('Columnas:', header.join(' | '));
console.log('Filas de datos:', data.length, '| Filas con otro ancho:', rows.length - headerAt - 1 - data.length);
console.log('AssetClass:', count('AssetClass'));
console.log('LevelOfDetail:', count('LevelOfDetail'));
console.log('TransactionType:', count('TransactionType'));
console.log('Buy/Sell:', count('Buy/Sell'));
console.log('Currency:', count('Currency'), '| CurrencyPrimary:', count('CurrencyPrimary'));
console.log('IBCommissionCurrency:', count('IBCommissionCurrency'));
console.log('Formas de TradeDate:', shapes('TradeDate'));
console.log('Formas de TradeTime:', shapes('TradeTime'), '| DateTime:', shapes('DateTime'));
console.log('Signo de Quantity en ventas:', sign('Quantity', 'SELL'), '| en compras:', sign('Quantity', 'BUY'));
console.log('Signo de IBCommission en compras:', sign('IBCommission', 'BUY'));
console.log('Filas sin IBExecID:', col('IBExecID') < 0 ? 'no existe' : data.filter((r) => !r[col('IBExecID')]).length);
```
Al terminar, borrar el script (`Remove-Item $env:TEMP\ibkr_shape.mjs`).

### 1.3 `docs/plan-cartera/C4_spike.md`
Copiar la salida del script (no tiene montos ni símbolos) y agregar: qué opciones de General Configuration aparecieron y cuáles se eligieron, y la tabla "campo de IBKR → encabezado en el CSV".

Si algún encabezado real difiere de los alias de `IBKR_COLUMN_ALIASES` (T3), **agregar el nombre real como alias** en esa constante y anotarlo en el spike y en "Desvíos" (es la única adaptación permitida sin preguntar).

**Reglas de corte** (detenerse y avisar):
- No hay forma de que el archivo traiga una columna obligatoria (`Symbol`, moneda, `TradeDate`, `Buy/Sell`, `Quantity`, precio).
- Hay líneas antes del encabezado que **no** se pueden apagar en la configuración (códigos de sección `BOF`/`HEADER`/`DATA` en la primera columna): el parser no las contempla.
- Las formas de `TradeDate` no empiezan con 8 dígitos de fecha (`dddddddd` o `dddd-dd-dd`).
- En las ventas, el signo de `Quantity` no es consistente (algunas negativas y otras no).

**Commit:** `docs(cartera-c4): T1 resultado del spike del Flex Query`

---

## T2 · Esquema y backup
### 2.1 `server/db.js`
1. Dentro del `db.exec` del bloque de Cartera, **después** del índice `idx_cartera_trades_position` (C3), agregar **exactamente**:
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
```
2. **Después** del cierre de ese `db.exec(...)` y **antes** de `seedInitialData();`, agregar **exactamente** (las tablas `cartera_listings` y `cartera_trades` ya están en `main`, por eso se usa `addColumnIfMissing` y no se edita su `CREATE TABLE`):
```js
  // --- Cartera: IBKR import columns (C4) ---
  addColumnIfMissing('cartera_listings', 'ibkr_conid', 'TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_cartera_listings_ibkr_conid ON cartera_listings(ibkr_conid) WHERE ibkr_conid IS NOT NULL;');
  addColumnIfMissing('cartera_trades', 'source', "TEXT NOT NULL DEFAULT 'manual'");
  addColumnIfMissing('cartera_trades', 'external_id', 'TEXT');
  addColumnIfMissing('cartera_trades', 'batch_id', 'INTEGER REFERENCES cartera_import_batches(id) ON DELETE SET NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_cartera_trades_external ON cartera_trades(source, external_id) WHERE external_id IS NOT NULL;');

```
`ALTER TABLE ADD COLUMN` no admite `UNIQUE`: por eso la unicidad va en índices parciales. `source` no tiene `CHECK` (valores en código: `'manual'`, `'ibkr'`).

### 2.2 `server/routes/settings.js`
1. En `PATRIMONIO_TABLES`, insertar `'cartera_import_batches'` **inmediatamente antes** de `'cartera_trades'` (padre antes que hijo: el restore borra en orden inverso e inserta en orden).
2. `version: '1.8'` → `version: '1.9'`.

**Checks:** `npm test` verde. Con backup de la base, `npm run server` arranca dos veces seguidas sin errores (las migraciones son idempotentes). `GET /api/settings/backup` → `version: '1.9'`.
**Commit:** `feat(cartera-c4): T2 lotes de importación y columnas de IBKR`

---

## T3 · Parser puro (`server/services/ibkrFlex.js`)
Crear con **exactamente** este contenido (probado al escribir el plan contra `csvParser.js` y `decimal.js` reales):
```js
import { createHash } from 'node:crypto';
import { parseCSV } from '../utils/csvParser.js';
import { isValidQuantity, normalizeQty } from '../utils/decimal.js';

// Pure parser for IBKR Activity Flex Query CSV files, Trades section (no db, no network).
// Column names follow the Flex Query attribute names; aliases cover known variants (see C4_spike.md).
export const IBKR_COLUMN_ALIASES = {
  account: ['ClientAccountID'],
  asset_class: ['AssetClass'],
  symbol: ['Symbol'],
  description: ['Description'],
  conid: ['Conid'],
  isin: ['ISIN'],
  listing_exchange: ['ListingExchange'],
  currency: ['Currency', 'CurrencyPrimary'],
  exec_id: ['IBExecID'],
  transaction_type: ['TransactionType'],
  level_of_detail: ['LevelOfDetail'],
  trade_date: ['TradeDate'],
  trade_time: ['TradeTime', 'DateTime'],
  buy_sell: ['Buy/Sell'],
  quantity: ['Quantity'],
  price: ['TradePrice', 'Price'],
  commission: ['IBCommission'],
  commission_currency: ['IBCommissionCurrency'],
  multiplier: ['Multiplier']
};
export const IBKR_REQUIRED = ['symbol', 'currency', 'trade_date', 'buy_sell', 'quantity', 'price'];

// Index of every known column in a header row: { key: columnIndex }.
export function mapHeader(header) {
  const index = {};
  for (const [key, names] of Object.entries(IBKR_COLUMN_ALIASES)) {
    const i = header.findIndex((h) => names.includes(String(h).trim()));
    if (i >= 0) index[key] = i;
  }
  return index;
}

// 'YYYYMMDD', 'YYYY-MM-DD' or a date-time starting with them -> 'YYYY-MM-DD', or null.
export function parseIbkrDate(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  const d = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d ? d : null;
}

// 'HHMMSS', 'HHMM', 'HH:MM:SS' or the time part of a date-time ('20261001;143000') -> 'HH:MM:SS', or null.
export function parseIbkrTime(value) {
  const s = String(value ?? '').trim();
  if (s === '') return null;
  const part = s.split(/[;,\sT]+/).pop();
  const digits = part.replace(/\D/g, '');
  if (digits.length !== 6 && digits.length !== 4) return null;
  const hh = digits.slice(0, 2);
  const mm = digits.slice(2, 4);
  const ss = digits.length === 6 ? digits.slice(4, 6) : '00';
  if (Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return null;
  return `${hh}:${mm}:${ss}`;
}

// Absolute quantity as a normalized string (IBKR may sign sells and use thousands commas), or null.
export function normalizeIbkrQuantity(value) {
  const s = String(value ?? '').trim().replace(/,/g, '').replace(/^[-+]/, '');
  return isValidQuantity(s) ? normalizeQty(s) : null;
}

function toNumberOrNull(value) {
  const s = String(value ?? '').trim().replace(/,/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Stable id of an execution: IBExecID when present, otherwise a hash of its identifying fields.
export function buildExternalId(row) {
  if (row.exec_id) return row.exec_id;
  const key = [row.account, row.conid, row.symbol, row.date, row.time, row.trade_type, row.quantity, row.price].join('|');
  return `h:${createHash('sha256').update(key).digest('hex')}`;
}

// Parses one data row. Returns { ok: true, value } or { ok: false, reason, value } (reason in Spanish, for the UI).
export function parseTradeRow(cells, index) {
  const get = (key) => (index[key] === undefined ? '' : String(cells[index[key]] ?? '').trim());
  const base = {
    symbol: get('symbol'),
    isin: get('isin') || null,
    conid: get('conid') || null,
    description: get('description') || null,
    account: get('account') || null
  };
  const fail = (reason) => ({ ok: false, reason, value: base });

  const level = get('level_of_detail').toUpperCase();
  if (level && level !== 'EXECUTION') return fail('No es una ejecución (nivel de detalle distinto de EXECUTION).');
  const assetClass = get('asset_class').toUpperCase();
  if (assetClass && assetClass !== 'STK') return fail(`Clase de activo no soportada (${assetClass}).`);
  const multiplier = get('multiplier');
  if (multiplier && toNumberOrNull(multiplier) !== 1) return fail('Multiplicador distinto de 1.');
  const txType = get('transaction_type');
  if (txType && txType !== 'ExchTrade') return fail(`Tipo de transacción no soportado (${txType}).`);

  const side = get('buy_sell').toUpperCase();
  const tradeType = side.startsWith('BUY') ? 'buy' : side.startsWith('SELL') ? 'sell' : null;
  if (!tradeType) return fail('No se reconoce si es compra o venta.');
  const quantity = normalizeIbkrQuantity(get('quantity'));
  if (!quantity) return fail('Cantidad inválida.');
  const price = toNumberOrNull(get('price'));
  if (price === null || price <= 0) return fail('Precio inválido.');
  const date = parseIbkrDate(get('trade_date'));
  if (!date) return fail('Fecha inválida.');
  const currency = get('currency').toUpperCase();
  if (!currency) return fail('Falta la moneda.');
  const commission = toNumberOrNull(get('commission')) ?? 0;

  const value = {
    ...base,
    listing_exchange: get('listing_exchange') || null,
    currency,
    trade_type: tradeType,
    quantity,
    price,
    fee: Math.abs(commission),
    fee_currency: (get('commission_currency') || currency).toUpperCase(),
    date,
    time: parseIbkrTime(get('trade_time')),
    exec_id: get('exec_id') || null
  };
  value.external_id = buildExternalId(value);
  return { ok: true, value };
}

// Parses a whole Flex CSV. Returns { error } when the Trades header is missing, otherwise
// { rows: [{ line, ok, value, reason }] }. Repeated header lines and lines of another width are skipped.
export function parseFlexCsv(text) {
  const table = parseCSV(String(text ?? ''), ',');
  const headerAt = table.findIndex((r) => {
    const idx = mapHeader(r);
    return IBKR_REQUIRED.every((k) => idx[k] !== undefined);
  });
  if (headerAt < 0) {
    const names = IBKR_REQUIRED.map((k) => IBKR_COLUMN_ALIASES[k][0]).join(', ');
    return { error: `No se encontró el encabezado de la sección Trades. Columnas obligatorias: ${names}.` };
  }
  const header = table[headerAt];
  const index = mapHeader(header);
  const rows = [];
  for (let i = headerAt + 1; i < table.length; i++) {
    const cells = table[i];
    if (cells.length !== header.length) continue;
    if (cells[index.symbol] === header[index.symbol]) continue;
    rows.push({ line: i + 1, ...parseTradeRow(cells, index) });
  }
  return { rows };
}
```

Crear `server/services/ibkrFlex.test.js` con **exactamente** este contenido (datos inventados):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFlexCsv, parseIbkrDate, parseIbkrTime, normalizeIbkrQuantity, buildExternalId } from './ibkrFlex.js';

// Synthetic file with invented values (shape of an Activity Flex Query, Trades section, Executions).
const HEADER = '"ClientAccountID","AssetClass","Symbol","Description","Conid","ISIN","ListingExchange","Currency","IBExecID","TransactionType","LevelOfDetail","TradeDate","TradeTime","Buy/Sell","Quantity","TradePrice","IBCommission","IBCommissionCurrency","Multiplier"';
const CSV = [
  HEADER,
  '"U0000000","STK","ZZTA","ZZ TEST A","1001","US0000000001","NASDAQ","USD","0001.aaaa.01.01","ExchTrade","EXECUTION","20260901","103000","BUY","10","100.5","-1","USD","1"',
  '"U0000000","STK","ZZTA","ZZ TEST A","1001","US0000000001","NASDAQ","USD","0001.aaaa.02.01","ExchTrade","EXECUTION","2026-09-02","15:45:10","SELL","-4","110","-1.05","USD","1"',
  '"U0000000","OPT","ZZTA 261218C00100000","ZZ OPTION","2002","","CBOE","USD","0001.aaaa.03.01","ExchTrade","EXECUTION","20260903","100000","BUY","1","2.5","-0.65","USD","100"',
  HEADER,
  '"U0000000","STK","ZZTB","ZZ TEST B","1002","","NYSE","USD","","ExchTrade","EXECUTION","20260904","","BUY","1,000","5","-2","USD","1"'
].join('\n');

test('parseFlexCsv reads executions and skips repeated headers', () => {
  const { rows, error } = parseFlexCsv(CSV);
  assert.equal(error, undefined);
  assert.equal(rows.length, 4);
  const [buy, sell, option, noExecId] = rows;
  assert.equal(buy.ok, true);
  assert.equal(buy.value.trade_type, 'buy');
  assert.equal(buy.value.quantity, '10');
  assert.equal(buy.value.price, 100.5);
  assert.equal(buy.value.fee, 1);
  assert.equal(buy.value.date, '2026-09-01');
  assert.equal(buy.value.time, '10:30:00');
  assert.equal(buy.value.external_id, '0001.aaaa.01.01');
  assert.equal(buy.value.isin, 'US0000000001');
  assert.equal(sell.value.trade_type, 'sell');
  assert.equal(sell.value.quantity, '4');
  assert.equal(sell.value.fee, 1.05);
  assert.equal(sell.value.date, '2026-09-02');
  assert.equal(sell.value.time, '15:45:10');
  assert.equal(option.ok, false);
  assert.match(option.reason, /OPT/);
  assert.equal(noExecId.ok, true);
  assert.equal(noExecId.value.quantity, '1000');
  assert.equal(noExecId.value.time, null);
  assert.match(noExecId.value.external_id, /^h:[0-9a-f]{64}$/);
});

test('parseFlexCsv reports a missing Trades header', () => {
  assert.match(parseFlexCsv('a,b,c\n1,2,3').error, /encabezado/);
});

test('date, time and quantity helpers', () => {
  assert.equal(parseIbkrDate('20261001'), '2026-10-01');
  assert.equal(parseIbkrDate('2026-10-01;14:30:00'), '2026-10-01');
  assert.equal(parseIbkrDate('20261332'), null);
  assert.equal(parseIbkrTime('20261001;143000'), '14:30:00');
  assert.equal(parseIbkrTime('2026-10-01, 14:30:00'), '14:30:00');
  assert.equal(parseIbkrTime('0930'), '09:30:00');
  assert.equal(parseIbkrTime(''), null);
  assert.equal(normalizeIbkrQuantity('-0.000045123987'), '0.000045123987');
  assert.equal(normalizeIbkrQuantity('abc'), null);
});

test('buildExternalId is stable and prefers IBExecID', () => {
  const row = { account: 'U1', conid: '1', symbol: 'X', date: '2026-01-01', time: null, trade_type: 'buy', quantity: '1', price: 1 };
  assert.equal(buildExternalId(row), buildExternalId({ ...row }));
  assert.equal(buildExternalId({ ...row, exec_id: 'E1' }), 'E1');
});
```
Si T1 agregó alias, el test no cambia (usa los nombres originales).

**Check:** `npm test` → +4 tests.
**Commit:** `feat(cartera-c4): T3 parser del Flex Query de IBKR`

---

## T4 · Clasificación, importación y lotes (`server/services/carteraImport.js`)
Implementación de referencia (copiar tal cual):
```js
import { db, withTransaction } from '../db.js';
import { CURRENCIES } from '../utils/validation.js';
import { roundMoney, toNumber } from '../utils/decimal.js';
import { insertMovement, deleteMovementsFor, negativeBalanceWarnings } from '../utils/ledger.js';
import { getActiveAccount } from './accountQueries.js';
import { tradeCashAmount, replayPositions } from './positions.js';
import { getCarteraPositionTrades } from './carteraQueries.js';
import { normalizeTicker } from './carteraCatalog.js';
import { parseFlexCsv } from './ibkrFlex.js';

// Catalog listing of an IBKR row: by conid, then by ISIN (same currency), then by US ticker.
export function findListingForIbkrRow(row) {
  if (row.conid) {
    const byConid = db.prepare('SELECT * FROM cartera_listings WHERE ibkr_conid = ?').get(row.conid);
    if (byConid) return byConid;
  }
  if (row.isin) {
    const byIsin = db.prepare(`
      SELECT l.* FROM cartera_listings l JOIN cartera_assets a ON a.id = l.asset_id
      WHERE a.isin = ? AND l.currency = ?
      ORDER BY l.is_primary DESC, l.id ASC LIMIT 1
    `).get(row.isin, row.currency);
    if (byIsin) return byIsin;
  }
  // IBKR writes class shares with a space ("BRK B"); the catalog uses a dot ("BRK.B").
  const ticker = normalizeTicker(String(row.symbol || '').replace(/\s+/g, '.'));
  if (ticker && row.currency === 'USD') {
    return db.prepare("SELECT * FROM cartera_listings WHERE ticker = ? AND exchange = 'US'").get(ticker) || null;
  }
  return null;
}

function publicRow(line, status, reason, v, extra = {}) {
  return {
    line, status, reason,
    symbol: v.symbol, isin: v.isin, conid: v.conid, description: v.description, account: v.account,
    trade_type: v.trade_type ?? null, quantity: v.quantity ?? null, price: v.price ?? null, fee: v.fee ?? null,
    currency: v.currency ?? null, date: v.date ?? null, time: v.time ?? null, external_id: v.external_id ?? null,
    listing_id: null, ticker: null, account_id: null,
    ...extra
  };
}

// Classifies every row: 'new' | 'duplicate' | 'unmapped' | 'invalid'. accountMap: { [ibkrAccount or '']: account_id }.
export function classifyIbkrFile(text, accountMap = {}) {
  const parsed = parseFlexCsv(text);
  if (parsed.error) return { error: parsed.error };
  const existing = db.prepare("SELECT 1 FROM cartera_trades WHERE source = 'ibkr' AND external_id = ?");
  const seen = new Set();
  const ibkrAccounts = new Set();
  const rows = parsed.rows.map((r) => {
    const v = r.value;
    ibkrAccounts.add(v.account || '');
    if (!r.ok) return publicRow(r.line, 'invalid', r.reason, v);
    if (!CURRENCIES.includes(v.currency)) return publicRow(r.line, 'invalid', `Moneda no soportada (${v.currency}).`, v);
    if (v.fee_currency !== v.currency) {
      return publicRow(r.line, 'invalid', `La comisión está en otra moneda (${v.fee_currency}): cargá esta operación a mano.`, v);
    }
    if (seen.has(v.external_id) || existing.get(v.external_id)) return publicRow(r.line, 'duplicate', 'Ya importada.', v);
    seen.add(v.external_id);
    const listing = findListingForIbkrRow(v);
    if (!listing) return publicRow(r.line, 'unmapped', 'El activo no está en el catálogo.', v);
    if (listing.currency !== v.currency) {
      return publicRow(r.line, 'invalid', 'La moneda no coincide con la de la cotización del catálogo.', v);
    }
    const accountId = accountMap[v.account || ''] ?? null;
    return publicRow(r.line, 'new', null, v, { listing_id: listing.id, ticker: listing.ticker, account_id: accountId ? Number(accountId) : null });
  });

  const summary = { total: rows.length, new: 0, duplicate: 0, unmapped: 0, invalid: 0 };
  for (const row of rows) summary[row.status]++;
  const unmapped = new Map();
  for (const row of rows.filter((x) => x.status === 'unmapped')) {
    const key = row.isin || row.symbol;
    if (!unmapped.has(key)) unmapped.set(key, { symbol: row.symbol, isin: row.isin, description: row.description, currency: row.currency });
  }
  return { rows, summary, ibkr_accounts: [...ibkrAccounts], unmapped_assets: [...unmapped.values()] };
}

// Inserts the 'new' rows in one batch. Returns { error } or { batch_id, imported, warnings }.
// Throws InsufficientQuantityError (code INSUFFICIENT_QUANTITY) if a position goes negative (everything rolls back).
export function confirmIbkrImport(text, fileName, accountMap = {}) {
  const result = classifyIbkrFile(text, accountMap);
  if (result.error) return result;
  const toInsert = result.rows.filter((r) => r.status === 'new');
  if (toInsert.length === 0) return { error: 'No hay operaciones nuevas para importar.' };

  const accounts = new Map();
  for (const r of toInsert) {
    const account = r.account_id ? getActiveAccount(r.account_id) : null;
    if (!account || !['broker', 'exchange'].includes(account.type)) {
      return { error: `Elegí una cuenta activa de tipo Broker o Exchange para la cuenta IBKR ${r.account || '(sin número)'}.` };
    }
    accounts.set(account.id, account);
  }

  const s = result.summary;
  const touched = new Map();
  const batchId = withTransaction(() => {
    const info = db.prepare(`
      INSERT INTO cartera_import_batches (source, file_name, rows_total, rows_new, rows_duplicate, rows_skipped)
      VALUES ('ibkr', ?, ?, ?, ?, ?)
    `).run(fileName || null, s.total, s.new, s.duplicate, s.unmapped + s.invalid);
    const id = Number(info.lastInsertRowid);
    const insertTrade = db.prepare(`
      INSERT INTO cartera_trades (listing_id, account_id, trade_type, quantity, price, fee, date, time, source, external_id, batch_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ibkr', ?, ?)
    `);
    const rememberConid = db.prepare(`
      UPDATE cartera_listings SET ibkr_conid = ?
      WHERE id = ? AND ibkr_conid IS NULL AND NOT EXISTS (SELECT 1 FROM cartera_listings WHERE ibkr_conid = ?)
    `);
    for (const r of toInsert) {
      const fee = roundMoney(r.fee, r.currency);
      const tradeId = Number(insertTrade.run(
        r.listing_id, r.account_id, r.trade_type, r.quantity, r.price, fee, r.date, r.time, r.external_id, id
      ).lastInsertRowid);
      insertMovement({
        account_id: r.account_id,
        currency: r.currency,
        amount: toNumber(tradeCashAmount({ trade_type: r.trade_type, quantity: r.quantity, price: r.price, fee })),
        kind: r.trade_type === 'buy' ? 'trade_buy' : 'trade_sell',
        ref_type: 'trade',
        ref_id: tradeId,
        date: r.date,
        notes: `${r.trade_type === 'buy' ? 'Compra' : 'Venta'} ${r.quantity} ${r.ticker} (IBKR)`
      });
      if (r.conid) rememberConid.run(r.conid, r.listing_id, r.conid);
      touched.set(`${r.listing_id}:${r.account_id}`, { listing_id: r.listing_id, account_id: r.account_id });
    }
    for (const p of touched.values()) replayPositions(getCarteraPositionTrades(p.listing_id, p.account_id));
    return id;
  });

  const warnings = [];
  for (const account of accounts.values()) {
    const currencies = toInsert.filter((r) => r.account_id === account.id && r.trade_type === 'buy').map((r) => r.currency);
    if (currencies.length > 0) warnings.push(...negativeBalanceWarnings(account, currencies));
  }
  return { batch_id: batchId, imported: toInsert.length, warnings };
}

export function listImportBatches() {
  return db.prepare(`
    SELECT b.*, (SELECT COUNT(*) FROM cartera_trades t WHERE t.batch_id = b.id) AS trades_left
    FROM cartera_import_batches b ORDER BY b.created_at DESC, b.id DESC LIMIT 20
  `).all();
}

// Deletes the trades of a batch (and their ledger movements) and the batch itself.
// Returns false if the batch does not exist. Throws INSUFFICIENT_QUANTITY if a later sale would be left uncovered.
export function undoImportBatch(id) {
  const batch = db.prepare('SELECT id FROM cartera_import_batches WHERE id = ?').get(Number(id));
  if (!batch) return false;
  withTransaction(() => {
    const trades = db.prepare('SELECT id, listing_id, account_id FROM cartera_trades WHERE batch_id = ?').all(batch.id);
    const touched = new Map();
    for (const t of trades) {
      db.prepare('DELETE FROM cartera_trades WHERE id = ?').run(t.id);
      deleteMovementsFor('trade', t.id);
      touched.set(`${t.listing_id}:${t.account_id}`, t);
    }
    for (const t of touched.values()) replayPositions(getCarteraPositionTrades(t.listing_id, t.account_id));
    db.prepare('DELETE FROM cartera_import_batches WHERE id = ?').run(batch.id);
  });
  return true;
}
```
Notas:
- El contenido del archivo se vuelve a analizar en el servidor al confirmar: **no** se confía en las filas que manda el navegador.
- Una operación importada se puede editar o borrar suelta desde "Operaciones" (C3). Si se borra suelta y se reimporta el archivo, vuelve a entrar como nueva: es lo esperado.

**Check:** `npm test` verde.
**Commit:** `feat(cartera-c4): T4 clasificación, importación y deshacer lotes`

---

## T5 · Router (`server/routes/carteraImport.js`) y registro
Montado en `/api/cartera/import`. Mismas convenciones que C1.

| Método y ruta | Entrada | Respuesta OK | Errores |
|---|---|---|---|
| `POST /ibkr/preview` | `{ csv_text, account_map? }` | `data: classifyIbkrFile(...)` | 400 si `csv_text` no es string, está vacío o supera 10.000.000 caracteres (`'Subí un archivo CSV de IBKR (máximo 10 MB).'`). 400 con el `error` del parser |
| `POST /ibkr/confirm` | `{ csv_text, file_name?, account_map }` | 201, `data: { batch_id, imported }`, `warnings` | 400 como arriba, o con el `error` de `confirmIbkrImport`. 400 `INSUFFICIENT_QUANTITY` con el mensaje de C3. 409 si `legacyTradesExist()` (mensaje de C3) |
| `GET /batches` | — | `data: listImportBatches()` | — |
| `DELETE /batches/:id` | — | `data: { id }` | 404 `'Lote no encontrado.'`. 400 `'No se puede deshacer: dejaría ventas posteriores sin tenencia.'`. 409 si `legacyTradesExist()` |

- `file_name` se limpia con `cleanText(file_name, 200)`. `account_map` tiene que ser un objeto plano (si no, se usa `{}`).
- El `catch` genérico responde 500 con `err.message`, pero **ningún** mensaje incluye contenido del CSV.

En `server/index.js`:
1. Debajo de `import carteraTradesRouter from './routes/carteraTrades.js';`: `import carteraImportRouter from './routes/carteraImport.js';`
2. **Antes** de `app.use('/api/cartera/market', carteraMarketRouter);`: `app.use('/api/cartera/import', carteraImportRouter);`

**Check:** `Invoke-RestMethod http://127.0.0.1:3001/api/cartera/import/batches` → `success: True`.
**Commit:** `feat(cartera-c4): T5 endpoints del importador de IBKR`

---

## T6 · Tests HTTP (`server/routes/carteraImport.test.js`)
Mismo estilo que `carteraTrades.test.js`; monta `carteraImportRouter` en `/api/cartera/import`, `carteraTradesRouter` y `carteraCatalogRouter` en `/api/cartera`, y `accountsRouter` en `/api/accounts`. CSV armado en el test con el mismo encabezado que `ibkrFlex.test.js` y **datos inventados** (tickers `ZZI1`, `ZZI2`, `ZZI3`; cuenta IBKR `U0000000`; ids de ejecución `T-...`). Limpieza en `finally`: deshacer los lotes, borrar operaciones manuales, activos y cuenta.

Casos obligatorios:
1. **Preview:** con `ZZI1` en el catálogo (alta manual, `currency: 'USD'`) y `ZZI2` no → una compra de `ZZI1` es `new` (con `listing_id`), una de `ZZI2` es `unmapped` y aparece en `unmapped_assets`, una fila `OPT` es `invalid`, una fila con comisión en `EUR` es `invalid`; `ibkr_accounts` = `['U0000000']`.
2. **Confirmar sin cuenta:** `account_map: {}` → 400 "Elegí una cuenta…".
3. **Confirmar:** `account_map: { U0000000: <id de cuenta broker> }` → 201, `imported` = 1; `GET /api/cartera/trades` muestra la operación con `source: 'ibkr'`; el saldo de la cuenta bajó; la cotización de `ZZI1` quedó con `ibkr_conid` (verificar con `db`).
4. **Idempotencia:** volver a hacer preview del mismo CSV → la fila pasa a `duplicate`; confirmar otra vez → 400 "No hay operaciones nuevas".
5. **Mapeo por conid:** cambiar con `db` el ticker de la cotización de `ZZI1` a `ZZI1X` y hacer preview de un CSV con otra ejecución de `ZZI1` (mismo `Conid`) → `new` con el mismo `listing_id`.
6. **Venta sin tenencia:** CSV con solo una venta de `ZZI3` (en catálogo, sin compras) → confirmar da 400 de tenencia insuficiente y no queda lote (`GET /batches` igual que antes).
7. **Deshacer:** `DELETE /batches/:id` → 200, la operación y su movimiento desaparecen; segundo `DELETE` → 404. Con una venta manual posterior que depende de la compra importada → 400 "No se puede deshacer".
8. **Validación:** `csv_text` vacío → 400; CSV sin encabezado de Trades → 400 con "encabezado".

**Check:** `npm test` verde.
**Commit:** `test(cartera-c4): T6 tests HTTP del importador`

---

## T7 · Frontend
### 7.1 `client/src/services/api.js`: agregar al final
```js
// ---------------- Cartera: IBKR import (C4) ----------------
export const previewIbkrImport = (data) => sendJson('POST', `${API_BASE}/cartera/import/ibkr/preview`, data);
export const confirmIbkrImport = (data) => sendJson('POST', `${API_BASE}/cartera/import/ibkr/confirm`, data);
export async function fetchImportBatches() {
  const res = await fetch(`${API_BASE}/cartera/import/batches`);
  return res.json();
}
export const undoImportBatch = (id) => sendJson('DELETE', `${API_BASE}/cartera/import/batches/${id}`);
```

### 7.2 `AssetSearchModal.jsx`: prop `initialQuery`
Nueva prop opcional `initialQuery` (string). Si viene, el input arranca con ese texto y se ejecuta **una** búsqueda al montar (igual que apretar "Buscar"). Nada más cambia.

### 7.3 `OperationsView.jsx`
- En la botonera, después de "Nueva operación": botón "Importar de IBKR" (`secondaryButtonClass`, ícono `ArrowDownLeft`), con las mismas condiciones de habilitación. Abre `IbkrImportModal`; al cerrarlo, refresca.
- En la columna "Tipo", si `source === 'ibkr'`, agregar una etiqueta `IBKR` (`text-[10px] px-1.5 rounded bg-slate-800 text-slate-300 border border-slate-700`).

### 7.4 `modals/IbkrImportModal.jsx` (título "Importar operaciones de IBKR", `maxWidth="max-w-4xl"`)
**Paso 1 · Archivo**
- Texto de ayuda (`text-xs text-slate-400`): "Descargá un Activity Flex Query en CSV con la sección Trades a nivel Executions. Se importan solo compras y ventas de acciones y ETF."
- `<input type="file" accept=".csv,text/csv">`. Al elegir: `const csv_text = await file.text()`, se guarda en estado junto con `file.name`, y se llama a `previewIbkrImport({ csv_text })`.
- Sección "Importaciones anteriores" (`fetchImportBatches()`): fecha (`formatDate(created_at.slice(0, 10))`), archivo, "N nuevas · N duplicadas · N omitidas", y botón `Trash2` "Deshacer" con `window.confirm('¿Deshacer esta importación? Se borran sus ' + trades_left + ' operaciones y sus movimientos en la cuenta.')`. Vacío: "Todavía no importaste archivos."

**Paso 2 · Vista previa**
- Chips de resumen: "Nuevas {new}" (emerald), "Duplicadas {duplicate}" (slate), "Sin activo {unmapped}" (amber), "Inválidas {invalid}" (rose).
- **Cuenta de destino:** por cada valor de `ibkr_accounts`, un select "Cuenta IBKR {valor o 'sin número'} →" con las cuentas activas de tipo broker/exchange. Si hay una sola cuenta broker/exchange, viene preseleccionada. Al cambiar, se vuelve a pedir el preview con `account_map`.
- **Activos sin registrar** (`unmapped_assets`): lista con símbolo, ISIN y descripción, y botón "Registrar" que abre `AssetSearchModal` con `initialQuery = isin || symbol`. Al cerrarlo, se vuelve a pedir el preview.
- **Tabla de filas** (con `overflow-x-auto` y altura máxima con scroll): "Estado" (etiqueta de color), "Fecha" (+ hora), "Tipo", "Símbolo", "Cantidad" (`formatQuantity`), "Precio", "Comisión", "Motivo". Filtro rápido por estado (`SegmentedControl`: Todas / Nuevas / Sin activo / Inválidas / Duplicadas).
- Botones: "Volver", "Volver a analizar" y "Importar {new} operaciones" (`primaryButtonClass`; deshabilitado si `new === 0` o falta cuenta para alguna fila nueva).

**Paso 3 · Resultado**
- Al confirmar: error → `ErrorBox` (queda en el paso 2). OK → "Se importaron {imported} operaciones." y, si hay `warnings`, `WarningBox` con el título "Operación guardada con advertencias". Botón "Entendido" cierra y refresca.

**Checks:** `npm run build` y `npm --prefix client run lint` sin errores nuevos.
**Commit:** `feat(cartera-c4): T7 importador de IBKR en la vista Operaciones`

---

## T8 · Documentación (`PROJECT_INDEX.md`)
- Árbol: `ibkrFlex.js` (+ test), `carteraImport.js`, `routes/carteraImport.js` (+ test), `modals/IbkrImportModal.jsx`.
- Sección 2: tabla `cartera_import_batches`; columnas nuevas `cartera_listings.ibkr_conid` (único si no es nulo), `cartera_trades.source`, `external_id` (único por `source`) y `batch_id`.
- Sección 3: endpoints de `carteraImport.js`.
- Sección 3.G: backup `version 1.9` (`cartera_import_batches` antes de `cartera_trades`).
- Cómo armar el Flex Query (resumen de T1.1) y qué filas se importan.
- Actualizar "Última actualización".

**Commit:** `docs(cartera-c4): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Con backup previo: `Copy-Item data\finanzas.db data\finanzas.pre-c4.db`.

- [ ] `npm test` → todo verde. `npm run build` OK. Lint sin errores nuevos.
- [ ] Con el CSV real del usuario (que **no** sale de su máquina): Operaciones → "Importar de IBKR" → elegir el archivo → la vista previa muestra los conteos.
- [ ] Registrar desde la vista previa un activo "sin activo" → al volver, sus filas pasan a "Nuevas".
- [ ] Elegir la cuenta de destino e importar → las operaciones aparecen con la etiqueta IBKR; el saldo de la cuenta broker en Cuentas cambió; `GET /api/cartera/positions` muestra las posiciones.
- [ ] Comparar a ojo cantidades y PPP de 2 o 3 posiciones contra lo que muestra IBKR (lo hace el usuario).
- [ ] Volver a importar el mismo archivo → todo "Duplicadas", nada nuevo.
- [ ] Deshacer el lote → las operaciones y sus movimientos desaparecen y el saldo vuelve a como estaba.
- [ ] `GET /api/settings/backup` → `version: '1.9'`.
- [ ] El resto de la app sigue igual.
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c4.db`.

---

## Diferencias con `01_DECISIONES_Y_MODELO.md` §3 y §4.2
| Cambio | Motivo |
|---|---|
| El mapeo no usa "ISIN + ListingExchange" | Las cotizaciones del catálogo guardan `exchange = 'US'` (código compuesto de Finnhub/OpenFIGI), no el mercado de IBKR (`NASDAQ`, `NYSE`). Se mapea por conid, después por ISIN + moneda, después por ticker de EE.UU. |
| Sin `fee_currency` | Las filas con comisión en otra moneda quedan inválidas: no hay que guardar una moneda de comisión distinta. |
| El hash de respaldo incluye `Symbol` y la hora | Sin `IBExecID`, dos ejecuciones idénticas del mismo día solo se distinguen por la hora; el símbolo cubre filas sin `Conid`. |
| La plantilla del Flex Query no incluye `TradeID`, `NetCash`, `SubCategory` ni `FIGI` | No se usan (el FIGI lo resuelve OpenFIGI en C1; `NetCash` se recalcula desde cantidad, precio y comisión). |
| La cuenta IBKR → cuenta de Cuentas no se guarda | Se elige en cada importación (con preselección si hay una sola cuenta broker). Evita una tabla más para un dato que cambia poco. |

## Qué queda para fases siguientes (no hacer acá)
- Dividendos y retenciones (D10) y Flex Web Service (D9): fase futura, fuera de C0-C8.
- C6: tablero con posiciones y resumen.

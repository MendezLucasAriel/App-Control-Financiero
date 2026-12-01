# C1 · Catálogo de activos, buscador y watchlists

**Branch:** `feat/cartera-c1-catalogo`
**Tamaño:** L
**Objetivo:** crear la pestaña **Cartera** con dos vistas:
1. **Catálogo**: la lista central de activos registrados, con categorías editables, búsqueda y filtros. Se registran con un **buscador** (Finnhub) o a mano.
2. **Watchlists**: varias listas ("Considerables", "En el radar", …) armadas con activos del catálogo, vistas de a una o todas juntas.

Cada activo guarda también el **call propio** (`BUY` / `HOLD` / `HOLD → ROTAR` / `SELL`) y la **tesis** en texto libre (borrador §4.5).

**Fuera de alcance (no hacer acá):** precios, fundamentales, sector/descripción automáticos (C2), trades y posiciones (C3), importador IBKR (C4), calls de la LLM (C5), resumen y tabla de posiciones (C6), calendario (C7). No agregar sub-pestañas ni botones de esas fases.

Decisiones que aplica: D1 a D5 y D8 en lo que toca al catálogo (ver `00_FLUJO_DE_TRABAJO.md` §1). Desvíos respecto del modelo de `01_DECISIONES_Y_MODELO.md` §4.2: ver §"Diferencias con el modelo del Paso 1" al final.

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] C0 mergeada en `main`: existen `server/services/fx.js`, `server/services/accountQueries.js`, `server/services/assetValuation.js`, `server/scripts/run-tests.js`, `client/src/components/common/ui.jsx` y `client/src/components/accounts/`.
- [ ] `npm test` corre sobre base temporal (`package.json` → `"test": "node server/scripts/run-tests.js"`).
- [ ] No existe ninguna tabla `cartera_*` en `server/db.js` ni la carpeta `client/src/components/cartera/`.
- [ ] **El usuario** creó una API key gratuita de Finnhub (https://finnhub.io/register) y la puso en `.env` como `FINNHUB_API_KEY=...`. El agente **no** crea cuentas ni edita `.env` (AGENTS.md §11). Opcional: `OPENFIGI_API_KEY` (sin key funciona con límites más bajos). Si la key no está, T1 se frena y el resto de la fase igual se puede implementar, porque los tests no usan la red.

## Contexto a leer
- `AGENTS.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §2 (proveedores), §4 (modelo) y §5 (decisiones)
- `server/db.js` (final de `initDatabase()`), `server/index.js`, `server/routes/settings.js` (`PATRIMONIO_TABLES`, `version`, `insertRows`)
- `server/routes/accounts.js` y `server/routes/accounts.test.js` (estilo de router y de test HTTP)
- `server/utils/validation.js`
- `client/src/App.jsx`, `client/src/components/Header.jsx`, `client/src/utils/viewModes.js`
- `client/src/components/common/ui.jsx`, `client/src/services/api.js` (`buildQuery`, `sendJson`)
- `client/src/components/AccountsView.jsx` (estilo de vista con botonera y modales)

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `docs/plan-cartera/C1_spike.md` | CREAR (resultado del spike de T1) |
| `server/db.js` | MODIFICAR (solo agregar las 5 tablas al final de `initDatabase()`) |
| `server/routes/settings.js` | MODIFICAR (solo `PATRIMONIO_TABLES` y `version`) |
| `server/services/carteraCatalog.js` | CREAR |
| `server/services/carteraCatalog.test.js` | CREAR |
| `server/services/marketData/providerError.js` | CREAR |
| `server/services/marketData/finnhub.js` | CREAR |
| `server/services/marketData/openfigi.js` | CREAR |
| `server/services/marketData/marketData.test.js` | CREAR |
| `server/services/carteraQueries.js` | CREAR |
| `server/routes/carteraCatalog.js` | CREAR |
| `server/routes/carteraWatchlists.js` | CREAR |
| `server/routes/cartera.test.js` | CREAR |
| `server/index.js` | MODIFICAR (solo importar y registrar los 2 routers) |
| `client/src/services/api.js` | MODIFICAR (solo agregar funciones al final) |
| `client/src/components/cartera/labels.js` | CREAR |
| `client/src/components/cartera/CarteraView.jsx` | CREAR |
| `client/src/components/cartera/CatalogView.jsx` | CREAR |
| `client/src/components/cartera/WatchlistsView.jsx` | CREAR |
| `client/src/components/cartera/modals/AssetSearchModal.jsx` | CREAR |
| `client/src/components/cartera/modals/AssetModal.jsx` | CREAR |
| `client/src/components/cartera/modals/CategoriesModal.jsx` | CREAR |
| `client/src/components/cartera/modals/WatchlistModal.jsx` | CREAR |
| `client/src/components/cartera/modals/AddToWatchlistModal.jsx` | CREAR |
| `client/src/App.jsx` | MODIFICAR (import + render de la pestaña) |
| `client/src/components/Header.jsx` | MODIFICAR (botón de la pestaña) |
| `client/src/utils/viewModes.js` | MODIFICAR (agregar `'cartera'`) |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No tocar el módulo viejo (`investments.js`, `strategies.js`, `components/investments/`), ni Cuentas, ni `analytics.js`.
- No llamar a ninguna API desde el navegador. **No mostrar logos** ni imágenes de terceros (cargarlos desde el navegador le avisaría al proveedor qué activos mirás).
- No loguear URLs de Finnhub (llevan la key en `token`). No devolver keys al frontend.
- No enviar a las APIs nada que no sea texto de búsqueda, ticker o ISIN.
- No llamar a la API en cada tecla: la búsqueda se dispara con el botón "Buscar" o con Enter.
- No agregar seeds de categorías ni de watchlists (AGENTS.md §5).
- No usar íconos fuera de la lista de AGENTS.md §8.

---

## T1 · Spike de proveedores (Finnhub + OpenFIGI)
Objetivo: confirmar con la key real lo que la documentación oficial dice, **antes** de escribir los clientes. Fuentes ya verificadas al escribir este plan (2026-10-15):
- Finnhub, especificación oficial (`https://finnhub.io/static/swagger.json`): host `finnhub.io`, base `/api/v1`, key como query param **`token`**. `/search` acepta `q` (texto, ticker, ISIN o CUSIP) y `exchange`; responde `{ count, result: [{ description, displaySymbol, symbol, type }] }`, con `type: "Common Stock"` en el ejemplo. `/stock/profile2` acepta `symbol`, `isin` o `cusip`; responde `country`, `currency` (moneda **de los balances**, no de cotización), `exchange` (texto, ej. `"NASDAQ/NMS (GLOBAL MARKET)"`), `name`, `ticker`, `ipo`, `marketCapitalization`, `shareOutstanding`, `logo`, `phone`, `weburl`, `finnhubIndustry`. **No trae ISIN, sector ni descripción.**
- OpenFIGI (`https://www.openfigi.com/api/documentation`): `POST https://api.openfigi.com/v3/mapping`, header opcional `X-OPENFIGI-APIKEY`, body `[{"idType":"TICKER","idValue":"IBM","exchCode":"US"}]`. Cada resultado trae `data: [{ figi, compositeFIGI, shareClassFIGI, ticker, name, exchCode, securityType, securityType2, marketSector, securityDescription }]`. Si no encuentra, la doc dice `warning` pero el ejemplo muestra `error`: el cliente trata **ambos** como "no encontrado".

Pasos (PowerShell, con la key ya en `.env`; **no** pegar la key en ningún archivo ni en el reporte; si un comando falla, anotar solo el código de error, no el mensaje completo, porque puede incluir la URL con la key):
```powershell
$key = (Select-String -Path .env -Pattern '^FINNHUB_API_KEY=(.+)$').Matches[0].Groups[1].Value
Invoke-RestMethod "https://finnhub.io/api/v1/search?q=apple&exchange=US&token=$key" | ConvertTo-Json -Depth 4
Invoke-RestMethod "https://finnhub.io/api/v1/search?q=US0378331005&token=$key" | ConvertTo-Json -Depth 4
Invoke-RestMethod "https://finnhub.io/api/v1/search?q=SPY&exchange=US&token=$key" | ConvertTo-Json -Depth 4
Invoke-RestMethod "https://finnhub.io/api/v1/stock/profile2?symbol=AAPL&token=$key" | ConvertTo-Json -Depth 4
Invoke-RestMethod "https://finnhub.io/api/v1/stock/profile2?symbol=SPY&token=$key" | ConvertTo-Json -Depth 4
$body = '[{"idType":"TICKER","idValue":"AAPL","exchCode":"US"},{"idType":"TICKER","idValue":"BRK.B","exchCode":"US"},{"idType":"TICKER","idValue":"ZZZZZZ","exchCode":"US"}]'
Invoke-RestMethod -Method Post -Uri "https://api.openfigi.com/v3/mapping" -ContentType "application/json" -Body $body | ConvertTo-Json -Depth 5
Remove-Variable key
```
Crear `docs/plan-cartera/C1_spike.md` con una tabla que registre, **solo con datos públicos** (tickers, nombres de campos, valores de `type`, sí/no):
1. ¿`/search` con `exchange=US` devuelve los 4 campos documentados? ¿Qué valores de `type` aparecen para AAPL y para SPY?
2. ¿`/search` con un ISIN devuelve AAPL?
3. ¿`/stock/profile2` de AAPL trae `name`, `country`, `finnhubIndustry`? ¿El de SPY viene vacío (`{}`)?
4. ¿OpenFIGI devuelve `figi` y `shareClassFIGI` para AAPL? ¿Qué devuelve para `BRK.B` y para el ticker inexistente (`warning`, `error` u otro)?

**Reglas de corte** (si pasa algo de esto, **detenerse y avisar** antes de seguir con T4):
- Algún campo usado por `finnhub.js` u `openfigi.js` (T4) no existe en la respuesta real.
- El `type` de SPY no es `"ETP"`. En ese caso hay que actualizar el mapeo de `suggestAssetClass` (T3), y eso lo decide el usuario.
- Finnhub responde 401/403 en `/search` o `/stock/profile2` con la key gratuita.

Que SPY no tenga perfil (`{}`) **no** es motivo de corte: el plan ya lo contempla.

**Check:** `C1_spike.md` existe y no contiene la key (`Select-String -Path docs/plan-cartera/C1_spike.md -Pattern 'token='` no devuelve nada).
**Commit:** `docs(cartera-c1): T1 resultado del spike de Finnhub y OpenFIGI`

---

## T2 · Tablas en `server/db.js` y backup
### 2.1 Tablas
Al final de `initDatabase()`, **inmediatamente antes** de la línea `seedInitialData();`, agregar **exactamente**:
```js
  // --- Cartera: catalog and watchlists (C1) ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS cartera_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      color TEXT NOT NULL DEFAULT '#6366f1',
      created_at TEXT DEFAULT (datetime('now'))
    );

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
  `);

```
Notas para el agente: `currency` **no** tiene `CHECK` a propósito (D5: se valida en código). `isin` y `share_class_figi` son `UNIQUE` pero admiten varios `NULL` (comportamiento de SQLite).

### 2.2 Backup (`server/routes/settings.js`)
1. Agregar al **final** de `PATRIMONIO_TABLES`, en este orden (padre → hijo): `'cartera_categories', 'cartera_assets', 'cartera_listings', 'cartera_watchlists', 'cartera_watchlist_items'`.
2. Cambiar `version: '1.5'` por `version: '1.6'`.

No tocar nada más del restore. Comportamiento resultante, que se documenta en PROJECT_INDEX: restaurar un backup **anterior a 1.6** que trae cuentas borra también el catálogo y las watchlists (porque el restore vacía toda la lista `PATRIMONIO_TABLES` antes de insertar). Es el mismo criterio que hoy tienen las demás tablas del módulo.

**Checks:**
1. `npm test` → todo verde.
2. Con backup previo de la base (`Copy-Item data\finanzas.db data\finanzas.pre-c1.db`), `npm run server` arranca sin errores.
3. `GET /api/settings/backup` devuelve `version: '1.6'` y las 5 claves nuevas (`cartera_categories`, `cartera_assets`, `cartera_listings`, `cartera_watchlists`, `cartera_watchlist_items`) como arrays vacíos. Como el backup lee cada tabla, esto también confirma que se crearon.

**Commit:** `feat(cartera-c1): T2 tablas de catálogo y watchlists`

---

## T3 · Lógica pura del catálogo (`server/services/carteraCatalog.js`)
Crear con **exactamente** este contenido:
```js
// Pure helpers for the Cartera catalog (no db, no network).

export const CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT'];
export const ASSET_CLASSES = ['stock', 'etf', 'crypto', 'cedear', 'bond', 'fund', 'other'];
export const CALLS = ['BUY', 'HOLD', 'HOLD_ROTATE', 'SELL'];

const TICKER_REGEX = /^[A-Z0-9][A-Z0-9.\-]{0,19}$/;
const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

// Uppercased, trimmed ticker, or null if it is not a valid ticker.
export function normalizeTicker(value) {
  if (typeof value !== 'string') return null;
  const t = value.trim().toUpperCase();
  return TICKER_REGEX.test(t) ? t : null;
}

// ISIN format plus check digit (letters -> numbers, then Luhn over the whole string).
export function isValidIsin(value) {
  if (typeof value !== 'string' || !ISIN_REGEX.test(value)) return false;
  const digits = value.split('').map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)).join('');
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function isValidHexColor(value) {
  return typeof value === 'string' && HEX_COLOR_REGEX.test(value);
}

// Suggested asset class from a Finnhub symbol type. The user can change it before saving.
// Values confirmed in the C1 spike (docs/plan-cartera/C1_spike.md).
export function suggestAssetClass(finnhubType) {
  if (finnhubType === 'Common Stock') return 'stock';
  if (finnhubType === 'ETP') return 'etf';
  return 'other';
}
```

Crear `server/services/carteraCatalog.test.js` con **exactamente**:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTicker, isValidIsin, isValidHexColor, suggestAssetClass } from './carteraCatalog.js';

test('normalizeTicker uppercases and validates', () => {
  assert.equal(normalizeTicker(' aapl '), 'AAPL');
  assert.equal(normalizeTicker('BRK.B'), 'BRK.B');
  assert.equal(normalizeTicker(''), null);
  assert.equal(normalizeTicker('AA PL'), null);
  assert.equal(normalizeTicker(123), null);
});

test('isValidIsin checks format and check digit', () => {
  assert.equal(isValidIsin('US0378331005'), true);  // Apple
  assert.equal(isValidIsin('IE00B4L5Y983'), true);  // iShares Core MSCI World
  assert.equal(isValidIsin('US0378331006'), false); // wrong check digit
  assert.equal(isValidIsin('us0378331005'), false); // lowercase
  assert.equal(isValidIsin('US037833100'), false);  // too short
});

test('isValidHexColor', () => {
  assert.equal(isValidHexColor('#10b981'), true);
  assert.equal(isValidHexColor('10b981'), false);
  assert.equal(isValidHexColor('#10b98'), false);
});

test('suggestAssetClass maps Finnhub types', () => {
  assert.equal(suggestAssetClass('Common Stock'), 'stock');
  assert.equal(suggestAssetClass('ETP'), 'etf');
  assert.equal(suggestAssetClass('ADR'), 'other');
  assert.equal(suggestAssetClass(undefined), 'other');
});
```
Si el spike (T1) mostró otro `type` para los ETF y el usuario aprobó el cambio, ajustar **solo** `suggestAssetClass` y su test, y anotarlo en "Desvíos".

**Check:** `npm test` → +4 tests.
**Commit:** `feat(cartera-c1): T3 lógica pura del catálogo`

---

## T4 · Clientes de Finnhub y OpenFIGI (`server/services/marketData/`)
### 4.1 `providerError.js` (exacto)
```js
// Error raised by external market data providers. `status` is the HTTP status when there is one.
export class ProviderError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}
```

### 4.2 `finnhub.js` (exacto)
```js
import { ProviderError } from './providerError.js';

// Finnhub client (spec: https://finnhub.io/static/swagger.json). Only search text, tickers or ISINs are sent.
// The API key travels as the `token` query param: never log request URLs.
const BASE_URL = 'https://finnhub.io/api/v1';
const TIMEOUT_MS = 8000;

export function hasFinnhubKey() {
  return Boolean(process.env.FINNHUB_API_KEY);
}

async function finnhubGet(path, params) {
  const key = process.env.FINNHUB_API_KEY;
  if (!key) throw new ProviderError('No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env).');
  const url = new URL(`${BASE_URL}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('token', key);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new ProviderError(`Finnhub no respondió (${err.name}).`);
  }
  if (res.status === 429) throw new ProviderError('Finnhub: se alcanzó el límite de consultas. Esperá un minuto.', 429);
  if (!res.ok) throw new ProviderError(`Finnhub respondió con error ${res.status}.`, res.status);
  return res.json();
}

// Keeps only well-formed search results.
export function normalizeSearchResults(body) {
  const list = Array.isArray(body?.result) ? body.result : [];
  return list
    .filter((r) => r && typeof r.symbol === 'string' && r.symbol !== '')
    .map((r) => ({
      symbol: r.symbol,
      display_symbol: r.displaySymbol || r.symbol,
      description: r.description || '',
      type: r.type || ''
    }));
}

// Symbol lookup limited to US listings.
export async function searchSymbols(query) {
  return normalizeSearchResults(await finnhubGet('/search', { q: query, exchange: 'US' }));
}

// Company profile, or null when Finnhub has none (e.g. many ETFs return {}).
export async function getCompanyProfile(symbol) {
  const body = await finnhubGet('/stock/profile2', { symbol });
  return body && typeof body.name === 'string' && body.name !== '' ? body : null;
}
```

### 4.3 `openfigi.js` (exacto)
```js
import { ProviderError } from './providerError.js';

// OpenFIGI mapping client (docs: https://www.openfigi.com/api/documentation). Only the ticker is sent.
const MAPPING_URL = 'https://api.openfigi.com/v3/mapping';
const TIMEOUT_MS = 8000;

// First FIGI match of the first job, or null. "Not found" may come as `warning` or `error`.
export function pickFigi(body) {
  const first = Array.isArray(body) && Array.isArray(body[0]?.data) ? body[0].data[0] : null;
  if (!first) return null;
  return { figi: first.figi || null, shareClassFIGI: first.shareClassFIGI || null };
}

// Maps a US ticker (composite exchange code 'US') to { figi, shareClassFIGI } or null.
export async function mapUsTicker(ticker) {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.OPENFIGI_API_KEY) headers['X-OPENFIGI-APIKEY'] = process.env.OPENFIGI_API_KEY;
  let res;
  try {
    res = await fetch(MAPPING_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify([{ idType: 'TICKER', idValue: ticker, exchCode: 'US' }]),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (err) {
    throw new ProviderError(`OpenFIGI no respondió (${err.name}).`);
  }
  if (res.status === 429) throw new ProviderError('OpenFIGI: se alcanzó el límite de consultas.', 429);
  if (!res.ok) throw new ProviderError(`OpenFIGI respondió con error ${res.status}.`, res.status);
  return pickFigi(await res.json());
}
```

### 4.4 `marketData.test.js` (exacto; no usa la red)
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSearchResults } from './finnhub.js';
import { pickFigi } from './openfigi.js';

test('normalizeSearchResults keeps valid rows and renames fields', () => {
  const body = { count: 3, result: [
    { description: 'APPLE INC', displaySymbol: 'AAPL', symbol: 'AAPL', type: 'Common Stock' },
    { description: 'no symbol', displaySymbol: '', symbol: '', type: 'Common Stock' },
    null
  ] };
  assert.deepEqual(normalizeSearchResults(body), [
    { symbol: 'AAPL', display_symbol: 'AAPL', description: 'APPLE INC', type: 'Common Stock' }
  ]);
  assert.deepEqual(normalizeSearchResults({}), []);
});

test('pickFigi reads the first match and tolerates not-found shapes', () => {
  assert.deepEqual(
    pickFigi([{ data: [{ figi: 'BBG000B9XRY4', shareClassFIGI: 'BBG001S5N8V8' }] }]),
    { figi: 'BBG000B9XRY4', shareClassFIGI: 'BBG001S5N8V8' }
  );
  assert.equal(pickFigi([{ warning: 'No identifier found.' }]), null);
  assert.equal(pickFigi([{ error: 'No identifier found.' }]), null);
  assert.equal(pickFigi(null), null);
});
```
(Los FIGI del test son strings de ejemplo para probar la forma; el test no afirma que correspondan a ningún activo.)

**Check:** `npm test` → +2 tests. Con la key cargada, prueba manual opcional desde Node: `node -e "import('dotenv/config').then(()=>import('./server/services/marketData/finnhub.js')).then(m=>m.searchSymbols('apple')).then(r=>console.log(r.length>0))"` imprime `true`.
**Commit:** `feat(cartera-c1): T4 clientes de Finnhub y OpenFIGI`

---

## T5 · Consultas (`server/services/carteraQueries.js`)
Implementación de referencia (copiar tal cual):
```js
import { db } from '../db.js';

// Listings of several assets, grouped by asset id.
function listingsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT id, asset_id, ticker, exchange, currency, figi, provider_symbol, is_primary
    FROM cartera_listings
    WHERE asset_id IN (${assetIds.map(() => '?').join(', ')})
    ORDER BY is_primary DESC, id ASC
  `).all(...assetIds);
  for (const r of rows) (result[r.asset_id] ||= []).push(r);
  return result;
}

// Watchlists of several assets, grouped by asset id: [{ id, name, note }].
function watchlistsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT i.asset_id, w.id, w.name, i.note
    FROM cartera_watchlist_items i JOIN cartera_watchlists w ON w.id = i.watchlist_id
    WHERE i.asset_id IN (${assetIds.map(() => '?').join(', ')})
    ORDER BY w.name COLLATE NOCASE ASC
  `).all(...assetIds);
  for (const r of rows) (result[r.asset_id] ||= []).push({ id: r.id, name: r.name, note: r.note });
  return result;
}

function withRelations(rows) {
  const ids = rows.map((r) => r.id);
  const listings = listingsByAsset(ids);
  const watchlists = watchlistsByAsset(ids);
  return rows.map(({ category_name, category_color, ...a }) => ({
    ...a,
    category: a.category_id ? { id: a.category_id, name: category_name, color: category_color } : null,
    listings: listings[a.id] || [],
    watchlists: watchlists[a.id] || []
  }));
}

const ASSET_SELECT = `
  SELECT a.*, c.name AS category_name, c.color AS category_color
  FROM cartera_assets a LEFT JOIN cartera_categories c ON c.id = a.category_id
`;

// filters: { q, categoryId (number | 'none'), assetClass, includeInactive, watchlistId }
export function listCarteraAssets({ q = null, categoryId = null, assetClass = null, includeInactive = false, watchlistId = null } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('a.is_active = 1');
  if (q) {
    where.push(`(a.name LIKE ? OR a.isin LIKE ? OR EXISTS (
      SELECT 1 FROM cartera_listings l WHERE l.asset_id = a.id AND l.ticker LIKE ?))`);
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  if (categoryId === 'none') where.push('a.category_id IS NULL');
  else if (categoryId) { where.push('a.category_id = ?'); params.push(categoryId); }
  if (assetClass) { where.push('a.asset_class = ?'); params.push(assetClass); }
  if (watchlistId === 'any') {
    where.push('EXISTS (SELECT 1 FROM cartera_watchlist_items i WHERE i.asset_id = a.id)');
  } else if (watchlistId) {
    where.push('EXISTS (SELECT 1 FROM cartera_watchlist_items i WHERE i.asset_id = a.id AND i.watchlist_id = ?)');
    params.push(watchlistId);
  }
  const sql = `${ASSET_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.name COLLATE NOCASE ASC`;
  return withRelations(db.prepare(sql).all(...params));
}

export function getCarteraAsset(id) {
  const row = db.prepare(`${ASSET_SELECT} WHERE a.id = ?`).get(Number(id));
  return row ? withRelations([row])[0] : null;
}

export function getListingByTicker(ticker, exchange) {
  return db.prepare('SELECT * FROM cartera_listings WHERE ticker = ? AND exchange = ?').get(ticker, exchange) || null;
}

export function getCarteraCategory(id) {
  return db.prepare('SELECT * FROM cartera_categories WHERE id = ?').get(Number(id)) || null;
}

export function getWatchlist(id) {
  return db.prepare('SELECT * FROM cartera_watchlists WHERE id = ?').get(Number(id)) || null;
}
```
**Check:** `node -e "import('./server/services/carteraQueries.js').then(m=>console.log(Array.isArray(m.listCarteraAssets())))"` imprime `true` (con el server parado, para no competir por la base).
**Commit:** `feat(cartera-c1): T5 consultas del catálogo`

---

## T6 · Router del catálogo (`server/routes/carteraCatalog.js`)
Un `Router()`, montado en `/api/cartera`. Handlers en `try/catch` con 500 (AGENTS.md §7); errores con clave `error`. Los handlers que llaman a APIs son `async`: **primero** se hacen las llamadas externas y **después** se escribe en la base de forma sincrónica (nunca `await` dentro de `withTransaction`). Orden de declaración de rutas: el de esta tabla (literales antes que con parámetro).

| Método y ruta | Entrada | Respuesta OK | Errores |
|---|---|---|---|
| `GET /categories` | — | `data: [{ id, name, color, asset_count }]`, orden por `name` (NOCASE) | — |
| `POST /categories` | `{ name, color? }` | 201, `data: { id, name, color }` | 400 nombre vacío o > 40 caracteres, color inválido. 409 nombre repetido (sin distinguir mayúsculas) |
| `PUT /categories/:id` | `{ name?, color? }` | `data: { id, name, color }` | 404, 400, 409 como arriba |
| `DELETE /categories/:id` | — | `data: { id }` (los activos quedan sin categoría por la FK `SET NULL`) | 404 |
| `GET /search` | `?q=` (1 a 50 caracteres tras `trim`) | `data: [{ symbol, display_symbol, description, type, suggested_asset_class, registered_asset_id }]`, `warnings: []` | 400 `q` inválida |
| `GET /assets` | `?q=&category_id=<id\|none>&asset_class=&include_inactive=1&watchlist_id=<id\|any>` | `data: [asset]` (forma de `listCarteraAssets`) | 400 `asset_class` fuera de `ASSET_CLASSES` |
| `POST /assets` | ver 6.2 | 201, `data: asset`, `warnings: [...]` | ver 6.2 |
| `DELETE /listings/:id` | — | `data: { id }` | 404. 409 si es la única cotización del activo |
| `GET /assets/:id` | — | `data: asset` | 404 |
| `PUT /assets/:id` | ver 6.3 | `data: asset` | ver 6.3 |
| `DELETE /assets/:id` | — | `data: { id }` (borra cotizaciones y lo saca de las watchlists por `CASCADE`) | 404 |

### 6.1 `GET /search`
1. Sin key (`hasFinnhubKey()` falso) → `{ success: true, data: [], warnings: ['No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env). Podés registrar el activo a mano.'] }`.
2. Con key: `searchSymbols(q)`. Si lanza `ProviderError` → `{ success: true, data: [], warnings: [err.message + ' Podés registrar el activo a mano.'] }`. Otros errores → 500.
3. Por cada resultado: `suggested_asset_class = suggestAssetClass(type)` y `registered_asset_id` = `asset_id` del listing con `ticker = normalizeTicker(symbol)` y `exchange = 'US'`, o `null`.

### 6.2 `POST /assets` (registrar)
Body:
| Campo | Regla |
|---|---|
| `ticker` | obligatorio, `normalizeTicker` ≠ null. Si no → 400 `'Ticker inválido.'` |
| `exchange` | opcional, default `'US'`; `trim().toUpperCase()`, 1 a 10 caracteres |
| `currency` | opcional, default `'USD'`; debe estar en `CARTERA_CURRENCIES`. Si no → 400 `'Moneda no soportada.'` |
| `name` | opcional si hay perfil; `cleanText(name, 120)` |
| `asset_class` | obligatorio, en `ASSET_CLASSES`. Si no → 400 `'Elegí la clase del activo.'` |
| `category_id` | opcional; si viene, debe existir (400 `'La categoría no existe.'`) |
| `isin` | opcional; `trim().toUpperCase()`; si viene, `isValidIsin` (400 `'El ISIN no es válido.'`) |
| `provider_symbol` | opcional (el `symbol` de Finnhub); `cleanText(…, 20)` |
| `enrich` | opcional, `parseBoolInt(enrich, provider_symbol ? 1 : 0)` |
| `notes` | opcional, `cleanText(notes, 500)` |

Pasos:
1. Validar. Si ya existe un listing con ese `(ticker, exchange)` → 409 `'Ese activo ya está registrado en el catálogo.'`
2. `warnings = []`. Si `enrich` y `exchange === 'US'`:
   - Si hay key de Finnhub: `profile = await getCompanyProfile(provider_symbol || ticker)`. `ProviderError` → `warnings.push('No se pudo traer el perfil: ' + err.message)`. Perfil `null` → sin aviso (es normal en ETFs).
   - `figis = await mapUsTicker(ticker)`. `ProviderError` → `warnings.push('No se pudo obtener el FIGI: ' + err.message)`. `null` → `warnings.push('OpenFIGI no encontró el ticker; el activo se registra sin FIGI.')`.
3. `name = cleanName || profile?.name`. Si sigue vacío → 400 `'Falta el nombre del activo.'`
4. Buscar un activo existente para **agrupar** la cotización: primero por `isin` (si vino), si no por `figis?.shareClassFIGI`. 
5. Dentro de `withTransaction` (sincrónico):
   - **Activo existente:** insertar solo el listing con `is_primary = 0` y `warnings.push(\`Se agregó como otra cotización de «${asset.name}».\`)`. Si vino `isin` y el activo no tenía, completarlo.
   - **Activo nuevo:** insertar en `cartera_assets` (`name`, `asset_class`, `category_id`, `isin`, `share_class_figi = figis?.shareClassFIGI ?? null`, `country = profile?.country ?? null`, `industry = profile?.finnhubIndustry ?? null`, `notes`) y el listing con `is_primary = 1`.
   - Listing: `ticker`, `exchange`, `currency`, `figi = figis?.figi ?? null`, `provider_symbol`.
   - `currency` sale del body (default `'USD'`); **no** se usa `profile.currency` (es la moneda de los balances de la empresa, no la de cotización).
6. Si un `UNIQUE` falla (por ejemplo, `share_class_figi` ya usado por otro activo sin ISIN coincidente) → 409 `'Ya hay otro activo con ese ISIN o FIGI.'`
7. Responder 201 con `getCarteraAsset(id)` y `warnings`.

### 6.3 `PUT /assets/:id` (editar)
Campos editables (todos opcionales; solo se actualiza lo que viene): `name` (1 a 120), `asset_class` (en `ASSET_CLASSES`), `category_id` (`null` para quitar; si es número, debe existir), `isin` (`null` o válido), `country`, `sector`, `industry` (`cleanText(…, 80)`), `description` (`cleanText(…, 2000)`), `my_call` (`null` o en `CALLS`), `my_thesis` (`cleanText(…, 4000)`), `notes` (`cleanText(…, 500)`), `is_active` (`parseBoolInt`).
- Si `my_call` viene y es distinto del guardado → `my_call_updated_at = datetime('now')`.
- Siempre `updated_at = datetime('now')`.
- 404 si no existe. 400 con el mensaje del campo inválido. 409 `'Ya hay otro activo con ese ISIN.'` si el `isin` choca.
- No se editan cotizaciones (`ticker`, `exchange`, `currency`) en C1: para corregir una, se borra y se vuelve a registrar.

### 6.4 `DELETE /listings/:id`
Dentro de `withTransaction`: si es la única del activo → 409 `'Un activo necesita al menos una cotización. Si querés, borrá el activo.'`. Si era `is_primary = 1`, marcar como primaria la de menor `id` que quede.

**Check:** `npm test` (los tests HTTP llegan en T8). `npm run server` arranca; `Invoke-RestMethod http://127.0.0.1:3001/api/cartera/assets` → `success: True`, `data` vacío.
**Commit:** `feat(cartera-c1): T6 endpoints del catálogo y buscador`

---

## T7 · Router de watchlists (`server/routes/carteraWatchlists.js`) y registro en `index.js`
Un `Router()`, montado en `/api/cartera/watchlists`. Mismas convenciones que T6.

| Método y ruta | Entrada | Respuesta OK | Errores |
|---|---|---|---|
| `GET /` | — | `data: [{ id, name, item_count }]`, orden por `name` (NOCASE) | — |
| `POST /` | `{ name }` | 201, `data: { id, name, item_count: 0 }` | 400 nombre vacío o > 40. 409 `'Ya existe una watchlist con ese nombre.'` |
| `GET /items` | `?watchlist_id=<id>` (opcional) | `data: [asset]` usando `listCarteraAssets({ watchlistId: id ?? 'any', includeInactive: true })`. Cada asset trae `watchlists: [{ id, name, note }]` | 404 si `watchlist_id` no existe |
| `PUT /:id` | `{ name }` | `data: { id, name }` | 404, 400, 409 |
| `DELETE /:id` | — | `data: { id }` (los ítems se borran por `CASCADE`; los activos siguen en el catálogo) | 404 |
| `POST /:id/items` | `{ asset_id, note? }` | 201, `data: { watchlist_id, asset_id, note }` | 404 watchlist o activo. 409 `'Ese activo ya está en la watchlist.'` |
| `PUT /:id/items/:assetId` | `{ note }` | `data: { watchlist_id, asset_id, note }` | 404 |
| `DELETE /:id/items/:assetId` | — | `data: { watchlist_id, asset_id }` | 404 |

`note` se limpia con `cleanText(note, 300)`.

En `server/index.js`:
1. Debajo de `import eventsRouter from './routes/events.js';` agregar **exactamente**:
```js
import carteraCatalogRouter from './routes/carteraCatalog.js';
import carteraWatchlistsRouter from './routes/carteraWatchlists.js';
```
2. Debajo de `app.use('/api/events', eventsRouter);` agregar **exactamente** (watchlists primero, para que `/api/cartera/watchlists` no lo capture el otro router):
```js
app.use('/api/cartera/watchlists', carteraWatchlistsRouter);
app.use('/api/cartera', carteraCatalogRouter);
```

**Check:** `Invoke-RestMethod http://127.0.0.1:3001/api/cartera/watchlists` → `success: True`, `data` vacío.
**Commit:** `feat(cartera-c1): T7 endpoints de watchlists`

---

## T8 · Tests HTTP (`server/routes/cartera.test.js`)
Mismo estilo que `server/routes/accounts.test.js` (express + `app.listen(0, '127.0.0.1')` + `fetch`), montando los dos routers igual que en `index.js`. Corren sobre la base temporal de C0. **No usan la red**: todas las altas van con `enrich: false` y sin `provider_symbol`. Cada test limpia lo que crea (`DELETE` por id al final, en `finally`), porque los archivos de test corren en paralelo sobre la misma base temporal.

Casos obligatorios (uno o más `test(...)` por grupo; nombres en inglés):
1. **Categorías:** crear `'Tecnología'` → 201; crear `'tecnología'` → 409; color `'verde'` → 400; renombrar → 200; borrar con un activo asignado → 200 y el activo queda con `category: null`.
2. **Alta manual:** `POST /assets` `{ ticker: 'zzt1', asset_class: 'stock', name: 'Test Uno', enrich: false }` → 201, `listings[0]` con `ticker: 'ZZT1'`, `exchange: 'US'`, `currency: 'USD'`, `is_primary: 1`; repetir → 409; sin `asset_class` → 400; `currency: 'EUR'` → 400; `isin: 'US0378331006'` → 400.
3. **Agrupación por ISIN:** alta `ZZT2` con `isin: 'US0378331005'`; alta `ZZT2X` en `exchange: 'MX'` con el mismo ISIN → 201, mismo `id` de activo, 2 listings, y `warnings` con "otra cotización".
4. **Borrar cotización:** borrar la única de un activo → 409; con dos, borrar la primaria → 200 y la otra queda `is_primary: 1`.
5. **Editar:** `PUT` con `my_call: 'HOLD_ROTATE'` → `my_call_updated_at` no nulo; `my_call: 'MAYBE'` → 400; `asset_class: 'xyz'` → 400.
6. **Filtros:** `GET /assets?q=zzt` encuentra por ticker; `?category_id=none` trae solo sin categoría; `?asset_class=etf` no trae los `stock`.
7. **Watchlists:** crear `'Radar test'` → 201; repetida → 409; agregar activo → 201; repetirlo → 409; `GET /watchlists/items?watchlist_id=<id>` lo trae con `watchlists[0].name === 'Radar test'`; `GET /watchlists/items` (todas) también; quitar → 200; borrar watchlist → 200 y el activo sigue en `GET /assets`.
8. **Buscador sin key:** con `process.env.FINNHUB_API_KEY` borrado al inicio del test (y restaurado al final), `GET /search?q=apple` → 200, `data: []`, `warnings` con "FINNHUB_API_KEY"; `GET /search?q=` → 400.
9. **Borrar activo:** lo saca de las watchlists (el `item_count` baja).

**Check:** `npm test` → todo verde (los 6 anteriores de esta fase + los nuevos de este archivo).
**Commit:** `test(cartera-c1): T8 tests HTTP de catálogo y watchlists`

---

## T9 · API del frontend (`client/src/services/api.js`)
Agregar **al final** del archivo, con el estilo existente:
```js
// ---------------- Cartera (C1) ----------------
export async function fetchCarteraCategories() {
  const res = await fetch(`${API_BASE}/cartera/categories`);
  return res.json();
}
export const createCarteraCategory = (data) => sendJson('POST', `${API_BASE}/cartera/categories`, data);
export const updateCarteraCategory = (id, data) => sendJson('PUT', `${API_BASE}/cartera/categories/${id}`, data);
export const deleteCarteraCategory = (id) => sendJson('DELETE', `${API_BASE}/cartera/categories/${id}`);

export async function searchCarteraSymbols(q) {
  const res = await fetch(`${API_BASE}/cartera/search${buildQuery({ q })}`);
  return res.json();
}

export async function fetchCarteraAssets(filters = {}) {
  const res = await fetch(`${API_BASE}/cartera/assets${buildQuery(filters)}`);
  return res.json();
}
export const createCarteraAsset = (data) => sendJson('POST', `${API_BASE}/cartera/assets`, data);
export const updateCarteraAsset = (id, data) => sendJson('PUT', `${API_BASE}/cartera/assets/${id}`, data);
export const deleteCarteraAsset = (id) => sendJson('DELETE', `${API_BASE}/cartera/assets/${id}`);
export const deleteCarteraListing = (id) => sendJson('DELETE', `${API_BASE}/cartera/listings/${id}`);

export async function fetchWatchlists() {
  const res = await fetch(`${API_BASE}/cartera/watchlists`);
  return res.json();
}
export async function fetchWatchlistItems(watchlistId = null) {
  const res = await fetch(`${API_BASE}/cartera/watchlists/items${buildQuery({ watchlist_id: watchlistId })}`);
  return res.json();
}
export const createWatchlist = (data) => sendJson('POST', `${API_BASE}/cartera/watchlists`, data);
export const updateWatchlist = (id, data) => sendJson('PUT', `${API_BASE}/cartera/watchlists/${id}`, data);
export const deleteWatchlist = (id) => sendJson('DELETE', `${API_BASE}/cartera/watchlists/${id}`);
export const addWatchlistItem = (id, data) => sendJson('POST', `${API_BASE}/cartera/watchlists/${id}/items`, data);
export const updateWatchlistItem = (id, assetId, data) => sendJson('PUT', `${API_BASE}/cartera/watchlists/${id}/items/${assetId}`, data);
export const removeWatchlistItem = (id, assetId) => sendJson('DELETE', `${API_BASE}/cartera/watchlists/${id}/items/${assetId}`);
```
**Check:** `npm run build` OK.
**Commit:** `feat(cartera-c1): T9 funciones de API del frontend`

---

## T10 · Pestaña, etiquetas y vista contenedora
### 10.1 `client/src/components/cartera/labels.js` (exacto)
```js
export const CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT'];

export const ASSET_CLASSES = [
  { value: 'stock', label: 'Acción' },
  { value: 'etf', label: 'ETF' },
  { value: 'crypto', label: 'Cripto' },
  { value: 'cedear', label: 'CEDEAR' },
  { value: 'bond', label: 'Bono' },
  { value: 'fund', label: 'Fondo' },
  { value: 'other', label: 'Otro' }
];
export const assetClassLabel = (v) => ASSET_CLASSES.find((x) => x.value === v)?.label || v;

export const CALLS = [
  { value: 'BUY', label: 'BUY', className: 'text-emerald-400' },
  { value: 'HOLD', label: 'HOLD', className: 'text-slate-300' },
  { value: 'HOLD_ROTATE', label: 'HOLD → ROTAR', className: 'text-amber-300' },
  { value: 'SELL', label: 'SELL', className: 'text-rose-400' }
];
export const callLabel = (v) => CALLS.find((x) => x.value === v)?.label || '—';
export const callClass = (v) => CALLS.find((x) => x.value === v)?.className || 'text-slate-500';

export const DEFAULT_CATEGORY_COLOR = '#6366f1';
```

### 10.2 Pestaña
- `client/src/utils/viewModes.js`: en `VIEW_PROFILES.pro.tabs`, agregar `'cartera'` **después** de `'investments'`. En `ALL_NAV_TABS`, agregar `{ id: 'cartera', label: 'Cartera', required: false }` **después** de la entrada `'investments'`. No tocar los perfiles `simple` ni `standard`.
- `client/src/components/Header.jsx`: agregar `Layers` al import de `lucide-react` y, **después** del bloque `{isTabVisible('investments') && ( … )}`, un bloque igual con: `isTabVisible('cartera')`, `onTabChange('cartera')`, `activeTab === 'cartera'`, ícono `<Layers className="w-3.5 h-3.5 text-emerald-300" />` y texto `Cartera`. Mismas clases que el botón de inversiones.
- `client/src/App.jsx`: importar `import CarteraView from './components/cartera/CarteraView';` y, **después** del bloque `{activeTab === 'investments' && ( … )}`, agregar:
```jsx
        {activeTab === 'cartera' && (
          <CarteraView />
        )}
```

### 10.3 `client/src/components/cartera/CarteraView.jsx`
- Encabezado: `<h1>` "Cartera" con ícono `Layers` (`w-6 h-6 text-emerald-400`), badge "Foto al día de hoy" (igual que en `AccountsView`) y subtítulo `text-sm text-slate-400`: "Tus activos registrados y tus watchlists."
- `SegmentedControl` con `[{ value: 'catalog', label: 'Catálogo' }, { value: 'watchlists', label: 'Watchlists' }]`, default `'catalog'`.
- Renderiza `CatalogView` o `WatchlistsView`. Sin otras sub-pestañas.

**Check:** `npm run build` y lint OK. En modo Pro aparece la pestaña "Cartera" después de "Patrimonio & Inversiones" y abre con las dos vistas (aunque todavía vacías: las vistas se completan en T11 y T12; en este commit pueden ser componentes que solo renderizan el título de la vista).
**Commit:** `feat(cartera-c1): T10 pestaña Cartera`

---

## T11 · Vista Catálogo y sus modales
### 11.1 `CatalogView.jsx`
- Carga `fetchCarteraAssets(filtros)` y `fetchCarteraCategories()` al montar y cuando cambian los filtros. Spinner `Loader2` mientras carga.
- **Filtros** (fila con `flex flex-wrap gap-2`): input de texto (placeholder "Buscar por nombre, ticker o ISIN"; filtra al apretar Enter o al salir del campo, no en cada tecla), select de categoría ("Todas las categorías", "Sin categoría" → `none`, y cada categoría), select de clase ("Todas las clases" + `ASSET_CLASSES`), checkbox "Mostrar inactivos".
- **Botonera:** "Agregar activo" (`primaryButtonClass`, ícono `Plus`) abre `AssetSearchModal`; "Categorías" (`secondaryButtonClass`, ícono `Tags`) abre `CategoriesModal`.
- **Tabla** (tarjeta `bg-slate-900 border border-slate-800 rounded-2xl`, con `overflow-x-auto`): columnas "Ticker" (primario en negrita; si hay más listings, `+N` en `text-slate-500`), "Nombre", "Clase", "Categoría" (punto de color + nombre, o "—"), "ISIN" (o "—"), "Call" (`callLabel` con `callClass`), "Watchlists" (cantidad), y un botón `Edit3` que abre `AssetModal`. Los inactivos se muestran con `opacity-50`.
- **Vacío:** "Todavía no registraste activos. Usá «Agregar activo» para buscarlos." (o, si hay filtros activos, "No hay activos que coincidan con los filtros.").

### 11.2 `modals/AssetSearchModal.jsx` (título "Agregar activo", `maxWidth="max-w-2xl"`)
Dos pasos:
1. **Buscar:** input (placeholder "Ej.: Apple, AAPL o US0378331005") + botón "Buscar" (también con Enter; deshabilitado con menos de 1 carácter o mientras busca). Muestra `WarningBox` con los `warnings` de la respuesta. Resultados en lista: `display_symbol` en negrita, `description`, `type` en `text-xs text-slate-500`; a la derecha, "Ya registrado" (`text-xs text-slate-500`) si `registered_asset_id`, o botón "Elegir" (`secondaryButtonClass`). Sin resultados (y sin warnings): "No se encontraron activos de EE.UU. con ese texto." Debajo, siempre, el botón de texto "Registrar a mano".
2. **Confirmar** (al elegir un resultado o "Registrar a mano"): campos con `Field`:
   - "Ticker": prellenado con `symbol` y **solo lectura** si viene del buscador; editable a mano.
   - "Bolsa": solo a mano, default `US`.
   - "Nombre": prellenado con `description` (editable).
   - "Clase": select de `ASSET_CLASSES`, prellenado con `suggested_asset_class`.
   - "Moneda": select de `CARTERA_CURRENCIES`, default `USD`.
   - "Categoría": select opcional ("Sin categoría" + categorías).
   - "ISIN": prellenado con el texto buscado **si** era un ISIN válido de 12 caracteres (validación de formato en el cliente con `/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/`; el dígito verificador lo valida el backend).
   - "Notas".
   - Botones "Volver" y "Registrar". Envía `{ ticker, exchange, currency, name, asset_class, category_id, isin, notes, provider_symbol: symbol }` (desde el buscador) o lo mismo **sin** `provider_symbol` y con `enrich: false` (a mano).
   - Error → `ErrorBox`. Con `warnings` → "Operación guardada con advertencias" + `WarningBox` + botón "Entendido" que cierra y refresca. Sin warnings → cerrar y refrescar.

### 11.3 `modals/AssetModal.jsx` (título "Editar activo", `maxWidth="max-w-2xl"`)
- Campos: "Nombre", "Clase", "Categoría", "ISIN", "País", "Sector", "Industria", "Descripción" (textarea), "Call propio" (select: "Sin call" + `CALLS`), "Tesis / lectura" (textarea, 4 filas), "Notas", checkbox "Activo".
- Debajo de "Call propio", si `my_call_updated_at`: "Actualizado el {formatDate(my_call_updated_at.slice(0, 10))}" en `text-xs text-slate-500`.
- Sección "Cotizaciones": lista de listings (`ticker` · `exchange` · `currency`, "Principal" si `is_primary`). Si hay más de una, botón `Trash2` por fila con `window.confirm('¿Quitar la cotización ' + ticker + '?')`.
- Botones: "Eliminar activo" (rojo, a la izquierda) con `window.confirm('¿Eliminar «' + name + '» del catálogo? También se quita de las watchlists.')`; "Cancelar" y "Guardar".
- Envía solo los campos editables de 6.3 (`category_id: null` y `isin: null` si quedan vacíos).

### 11.4 `modals/CategoriesModal.jsx` (título "Categorías")
- Lista de categorías: input de color (`type="color"`), nombre editable, cantidad de activos en `text-xs text-slate-500`, botón "Guardar" por fila (solo si cambió) y `Trash2` con `window.confirm('¿Eliminar la categoría «' + name + '»? Los activos quedan sin categoría.')`.
- Fila para agregar: color (default `DEFAULT_CATEGORY_COLOR`), nombre (placeholder "Nueva categoría") y botón "Agregar".
- Vacío: "Todavía no creaste categorías. Por ejemplo: «Tecnología», «Dividendos», «Especulativas»."
- Al cerrar, refresca el catálogo.

**Check:** `npm run build` y lint OK. Prueba manual de 11.1 a 11.4 (ver Verificación manual).
**Commit:** `feat(cartera-c1): T11 vista Catálogo y modales`

---

## T12 · Vista Watchlists
### 12.1 `WatchlistsView.jsx`
- Carga `fetchWatchlists()` y `fetchWatchlistItems(seleccionada)`.
- **Selector:** botones tipo chip: "Todas" + una por watchlist (con `item_count`). Activo: `bg-emerald-600 text-white`; inactivo: `bg-slate-800 text-slate-300`.
- **Botonera:** "Nueva watchlist" (`Plus`, abre `WatchlistModal`), "Agregar activo" (`secondaryButtonClass`, abre `AddToWatchlistModal`; deshabilitado si no hay watchlists). Con una watchlist seleccionada, también "Renombrar" (`Edit3`) y "Eliminar" (`Trash2`, `window.confirm('¿Eliminar la watchlist «' + name + '»? Los activos siguen en el catálogo.')`).
- **Tabla:** "Ticker", "Nombre", "Clase", "Categoría", "Call", "Watchlists" (chips con los nombres; en "Todas" sirve para ver en cuáles está), "Nota" (de la watchlist seleccionada; en "Todas", vacío) y botón `X` para quitarlo de la watchlist seleccionada (no se muestra en "Todas").
- La nota se edita con un clic sobre la celda (input + Enter para guardar, con `updateWatchlistItem`).
- **Vacíos:** sin watchlists: "Todavía no creaste watchlists. Creá una, por ejemplo «Considerables» o «En el radar»." Watchlist vacía: "Esta watchlist está vacía. Agregá activos desde el catálogo."

### 12.2 `modals/WatchlistModal.jsx`
Título "Nueva watchlist" o "Renombrar watchlist"; campo "Nombre" (máx. 40); botones "Cancelar" y "Guardar"; error del backend en `ErrorBox`.

### 12.3 `modals/AddToWatchlistModal.jsx` (título "Agregar a watchlist")
- Select "Watchlist" (prellenado con la seleccionada, obligatorio si se abrió desde "Todas").
- Input de filtro (placeholder "Filtrar el catálogo") sobre `fetchCarteraAssets()` (solo activos activos).
- Lista de activos con botón "Agregar" (o "Ya está" si ya pertenece a esa watchlist, según `asset.watchlists`).
- Campo "Nota (opcional)" que se envía con el activo elegido.
- Si el catálogo está vacío: "Primero registrá activos en el Catálogo."

**Check:** `npm run build` y lint OK.
**Commit:** `feat(cartera-c1): T12 vista Watchlists`

---

## T13 · Documentación (`PROJECT_INDEX.md`)
- Árbol: agregar `server/routes/carteraCatalog.js`, `carteraWatchlists.js`, `cartera.test.js`; `server/services/carteraCatalog.js` (+ test), `carteraQueries.js`, `marketData/` (`providerError.js`, `finnhub.js`, `openfigi.js`, `marketData.test.js`); `client/src/components/cartera/` con sus archivos.
- Sección 2: las 5 tablas `cartera_*` con columnas, FKs y la nota de D5 (`currency` sin `CHECK`).
- Sección 3: nueva subsección "N. Cartera (`carteraCatalog.js`, `carteraWatchlists.js`)" con todos los endpoints de T6 y T7.
- Sección 3.G: backup `version 1.6` con las 5 tablas nuevas y la advertencia de restore de backups anteriores (§2.2).
- Sección 4.A: pestaña `'cartera'` (`CarteraView.jsx`: Catálogo / Watchlists), solo en el perfil Pro.
- Nota de privacidad: el backend llama a `finnhub.io` y `api.openfigi.com` solo con texto de búsqueda o ticker; keys en `.env` (`FINNHUB_API_KEY`, `OPENFIGI_API_KEY` opcional).
- Actualizar "Última actualización".

**Commit:** `docs(cartera-c1): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Con backup previo: `Copy-Item data\finanzas.db data\finanzas.pre-c1.db`.

- [ ] `npm test` → todo verde (incluye los 6 tests puros nuevos y `cartera.test.js`).
- [ ] `npm run build` OK. `npm --prefix client run lint` sin errores nuevos.
- [ ] **Con key:** "Agregar activo" → buscar "apple" → aparece AAPL → "Elegir" → clase sugerida "Acción" → "Registrar". Queda en el catálogo con país e industria completos.
- [ ] Buscar por ISIN `US0378331005` → aparece AAPL marcado "Ya registrado".
- [ ] Registrar un ETF (ej.: SPY): clase sugerida "ETF" (si el spike lo confirmó), se guarda aunque no tenga perfil.
- [ ] **Sin key** (comentar temporalmente `FINNHUB_API_KEY` en `.env` y reiniciar el server; lo hace el usuario): el buscador muestra el aviso y "Registrar a mano" funciona. Volver a poner la key.
- [ ] Categorías: crear dos, asignar una a un activo, filtrar por categoría y por "Sin categoría", borrar la categoría → el activo queda "—".
- [ ] Editar activo: call "HOLD → ROTAR" + tesis → se ve en la tabla con color ámbar y la fecha de actualización.
- [ ] Watchlists: crear "Considerables" y "En el radar", agregar un activo a las dos, ver "Todas" (chips con las dos), quitar de una, editar una nota, renombrar y borrar una watchlist.
- [ ] Borrar un activo → desaparece del catálogo y de las watchlists.
- [ ] Backup: `GET /api/settings/backup` trae `version: '1.6'` y las tablas `cartera_*` con lo cargado.
- [ ] La pestaña no aparece en los perfiles Simple ni Estándar.
- [ ] La app existente (Dashboard, Transacciones, Cuentas, Gastos Fijos, Cuotas, Patrimonio & Inversiones) sigue igual.
- [ ] En la pestaña Network del navegador, ninguna petición sale a dominios externos (solo `/api/...`).
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c1.db`.

---

## Diferencias con el modelo del Paso 1 (`01_DECISIONES_Y_MODELO.md` §4.2)
Manda este archivo (regla de `00_FLUJO_DE_TRABAJO.md`). Motivos:
| Cambio | Motivo |
|---|---|
| Sin `sort_order` en `cartera_categories` ni `cartera_watchlists` | Ninguna pantalla de C1 permite reordenarlas; una columna sin uso sería un placeholder (AGENTS.md §3). Se ordenan por nombre. |
| Sin `logo_url` en `cartera_assets` | Mostrar logos de Finnhub obligaría al navegador a pedirlos a un tercero (filtra qué activos mirás). Sin uso, no se guarda. |
| `ibkr_conid` y `price_ratio` de `cartera_listings` se posponen | Los usan C4 (IBKR) y la fase de CEDEARs. Se agregan ahí con `addColumnIfMissing` (y un `CREATE UNIQUE INDEX IF NOT EXISTS` para `ibkr_conid`, porque `ALTER TABLE ADD COLUMN` no admite `UNIQUE`). |
| `share_class_figi` pasa a ser `UNIQUE` | Es la clave de agrupación de cotizaciones cuando no hay ISIN. |
| Sector y descripción no se llenan solos en C1 | Finnhub `profile2` no los trae (verificado en la especificación oficial). Se completan en C2 con `OVERVIEW` de Alpha Vantage, que sí trae `Sector`, `Industry` y `Description`. Mientras tanto, son editables a mano. |
| ISIN no se obtiene solo | Ninguna fuente gratuita verificada lo devuelve para un ticker. Se guarda si el usuario buscó por ISIN, lo carga a mano, o llega por IBKR (C4). |

## Qué queda para fases siguientes (no hacer acá)
- C2: precios, fundamentales, completar `sector`/`industry`/`description` vacíos desde Alpha Vantage, spike de Alpha Vantage.
- C3: `DELETE /api/cartera/assets/:id` y `DELETE /api/cartera/listings/:id` tienen que responder 409 si hay trades (hoy la FK lo frenaría con 500). Se agrega ahí, junto con D18.
- C6: las métricas en la tabla de activos y en las watchlists ("mismas métricas para comparar").

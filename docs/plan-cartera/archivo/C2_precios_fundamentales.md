# C2 · Precios y fundamentales

**Branch:** `feat/cartera-c2-precios`
**Tamaño:** L
**Objetivo:** que cada activo del catálogo tenga **precio** (con fuente y antigüedad) y **fundamentales** (PE forward, PEG, ROE, ROIC, márgenes, FCF yield, precio objetivo, consenso de analistas), guardados como cache para no gastar llamadas.

Reglas de refresco (D15):
- **Precios:** al abrir la pestaña Cartera, se piden a Finnhub los que tengan más de 15 minutos. El botón **"Actualizar"** fuerza todos y, si Finnhub falla, prueba Alpha Vantage (D6).
- **Fundamentales:** al abrir la pestaña arranca, en segundo plano, una **rotación** que actualiza los activos cuyo `OVERVIEW` tiene más de 7 días, respetando un **presupuesto de 20 llamadas a Alpha Vantage cada 24 horas** (dejando 5 de margen del límite gratuito de 25 para altas manuales o noticias). Los estados contables (ROIC y FCF yield, D7) se piden solo cuando hay un balance trimestral nuevo.
- **Precio manual:** siempre disponible como respaldo.

Además completa `sector`, `industry` y `description` vacíos del catálogo con los datos de `OVERVIEW` (pendiente de C1).

**Fuera de alcance:** posiciones, valor de mercado y P&L (C3/C6), tabla de posiciones y resumen (C6), métricas en watchlists (C6), calendario de earnings (C7), Binance/cripto. No agregar botones ni columnas de esas fases.

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] C1 mergeada en `main`: existen las tablas `cartera_assets` y `cartera_listings`, `server/services/carteraQueries.js`, `server/services/marketData/finnhub.js` y `client/src/components/cartera/CarteraView.jsx`.
- [ ] `docs/plan-cartera/C1_spike.md` existe y su resultado no frenó C1.
- [ ] No existen las tablas `cartera_prices`, `cartera_fundamentals` ni `cartera_api_calls`.
- [ ] **El usuario** creó una API key gratuita de Alpha Vantage (https://www.alphavantage.co/support/#api-key) y la puso en `.env` como `ALPHAVANTAGE_API_KEY=...`, además de la `FINNHUB_API_KEY` de C1. El agente no crea cuentas ni edita `.env`.

## Contexto a leer
- `AGENTS.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §2 (proveedores, en especial §2.1b), §4.2-4.3, §5 (D6, D7, D15) y §6.2 (fórmulas de ROIC y FCF yield)
- `docs/plan-cartera/C1_catalogo_buscador.md` y `docs/plan-cartera/C1_spike.md`
- `server/db.js` (bloque de Cartera), `server/routes/settings.js`, `server/index.js`
- `server/services/carteraQueries.js`, `server/services/marketData/*.js`, `server/routes/carteraCatalog.js`, `server/routes/cartera.test.js`
- `client/src/components/cartera/*`, `client/src/services/api.js`, `client/src/utils/format.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `docs/plan-cartera/C2_spike.md` | CREAR |
| `server/db.js` | MODIFICAR (solo agregar 3 tablas al bloque de Cartera) |
| `server/routes/settings.js` | MODIFICAR (solo `PATRIMONIO_TABLES` y `version`) |
| `server/services/carteraFundamentals.js` | CREAR |
| `server/services/carteraFundamentals.test.js` | CREAR |
| `server/services/marketData/finnhub.js` | MODIFICAR (solo agregar `normalizeQuote` y `getQuote`) |
| `server/services/marketData/alphavantage.js` | CREAR |
| `server/services/marketData/marketData.test.js` | MODIFICAR (solo agregar tests) |
| `server/services/carteraRefresh.js` | CREAR |
| `server/services/carteraQueries.js` | MODIFICAR (agregar precio y fundamentales a cada activo) |
| `server/routes/carteraMarket.js` | CREAR |
| `server/routes/carteraMarket.test.js` | CREAR |
| `server/index.js` | MODIFICAR (solo registrar el router) |
| `client/src/services/api.js` | MODIFICAR (solo agregar funciones al final) |
| `client/src/utils/format.js` | MODIFICAR (solo agregar `formatDecimal`) |
| `client/src/components/cartera/labels.js` | MODIFICAR (solo agregar etiquetas de fuentes y `ageLabel`) |
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR (refresco al abrir, botón "Actualizar" y estado) |
| `client/src/components/cartera/CatalogView.jsx` | MODIFICAR (columnas de mercado y `reloadToken`) |
| `client/src/components/cartera/WatchlistsView.jsx` | MODIFICAR (solo aceptar `reloadToken`) |
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR (sección "Datos de mercado" y precio manual) |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No llamar a APIs desde el navegador. No loguear URLs (Finnhub y Alpha Vantage llevan la key en la URL).
- No enviar a las APIs nada más que el ticker o símbolo del proveedor.
- No superar el presupuesto de Alpha Vantage: **toda** llamada a Alpha Vantage pasa por `recordApiCall` y se cuenta, haya salido bien o mal.
- No usar `await` dentro de `withTransaction`.
- No tocar el módulo viejo, Cuentas ni `analytics.js`.
- No guardar valores calculados que dependen del precio (upside, FCF yield): se calculan al leer.
- No usar íconos fuera de la lista de AGENTS.md §8.

---

## T1 · Spike de Alpha Vantage y quote de Finnhub
Fuentes ya verificadas al escribir este plan (2026-10-15):
- Finnhub `/quote` (especificación oficial `https://finnhub.io/static/swagger.json`): campos `c` (precio actual), `d`, `dp`, `h`, `l`, `o`, `pc`. La especificación **no** lista `t` (hora del dato); si la respuesta real lo trae, se usa.
- Alpha Vantage con la key pública `demo` (símbolo IBM):
  - `GLOBAL_QUOTE` → `"Global Quote"` con `"05. price"` y `"07. latest trading day"`.
  - `OVERVIEW` → `ForwardPE`, `PEGRatio`, `ReturnOnEquityTTM`, `GrossProfitTTM`, `RevenueTTM`, `OperatingMarginTTM`, `ProfitMargin`, `MarketCapitalization`, `AnalystTargetPrice`, `AnalystRatingStrongBuy`/`Buy`/`Hold`/`Sell`/`StrongSell`, `LatestQuarter`, `Currency`, `Sector`, `Industry`, `Description`.
  - `INCOME_STATEMENT` (`quarterlyReports`) → `fiscalDateEnding`, `ebit`, `incomeBeforeTax`, `incomeTaxExpense`.
  - `BALANCE_SHEET` → `totalShareholderEquity`, `shortLongTermDebtTotal`, `cashAndCashEquivalentsAtCarryingValue`.
  - `CASH_FLOW` → `operatingCashflow`, `capitalExpenditures` (positivo en el ejemplo).
  - Cuando se pasa el límite, responde 200 con una clave `Information` (observado con la key `demo`).

Pasos (PowerShell; no pegar keys en archivos ni en el reporte; si algo falla, anotar solo el código de error). Este spike gasta **6 de las 25** llamadas diarias de Alpha Vantage:
```powershell
$fh = (Select-String -Path .env -Pattern '^FINNHUB_API_KEY=(.+)$').Matches[0].Groups[1].Value
$av = (Select-String -Path .env -Pattern '^ALPHAVANTAGE_API_KEY=(.+)$').Matches[0].Groups[1].Value
Invoke-RestMethod "https://finnhub.io/api/v1/quote?symbol=AAPL&token=$fh" | ConvertTo-Json
Invoke-RestMethod "https://finnhub.io/api/v1/quote?symbol=ZZZZZZ&token=$fh" | ConvertTo-Json
foreach ($f in 'OVERVIEW','INCOME_STATEMENT','BALANCE_SHEET','CASH_FLOW','GLOBAL_QUOTE') {
  $r = Invoke-RestMethod "https://www.alphavantage.co/query?function=$f&symbol=AAPL&apikey=$av"
  "$f -> " + (($r | Get-Member -MemberType NoteProperty).Name -join ',')
}
$etf = Invoke-RestMethod "https://www.alphavantage.co/query?function=OVERVIEW&symbol=SPY&apikey=$av"
"SPY OVERVIEW -> " + (($etf | Get-Member -MemberType NoteProperty).Name -join ',')
Remove-Variable fh, av
```
Crear `docs/plan-cartera/C2_spike.md` registrando (solo nombres de campos y sí/no):
1. ¿`/quote` trae `c`? ¿Trae `t`? ¿Qué devuelve para un ticker inexistente (`c: 0`)?
2. Para AAPL, ¿las 5 funciones de Alpha Vantage devolvieron datos con la key gratuita, o alguna respondió `Information` diciendo que es premium?
3. ¿Los campos usados por `overviewToSnapshot` y `statementsToMetrics` (T3) existen?
4. ¿Qué devuelve `OVERVIEW` para SPY (vacío `{}`, datos parciales u otro)?
5. ¿El texto de `Information` cuando se pasa el límite distingue "límite diario" de "premium"? (Si no se llegó al límite, anotar "no observado".)

**Reglas de corte** (detenerse y avisar antes de T4):
- `OVERVIEW` o alguno de los 3 estados contables es premium con la key gratuita (cambia D7: el usuario decide).
- Falta algún campo que usa T3.
- `/quote` de Finnhub no trae `c`.

**Commit:** `docs(cartera-c2): T1 resultado del spike de Alpha Vantage y quote`

---

## T2 · Tablas y backup
### 2.1 `server/db.js`
Dentro del `db.exec` del bloque `// --- Cartera: catalog and watchlists (C1) ---`, **después** del índice `idx_cartera_watchlist_items_asset`, agregar **exactamente**:
```sql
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
      pe_forward REAL,
      peg REAL,
      roe REAL,
      gross_margin REAL,
      operating_margin REAL,
      net_margin REAL,
      market_cap REAL,
      analyst_target REAL,
      target_currency TEXT,
      rec_strong_buy INTEGER,
      rec_buy INTEGER,
      rec_hold INTEGER,
      rec_sell INTEGER,
      rec_strong_sell INTEGER,
      latest_quarter TEXT,
      roic REAL,
      fcf_ttm REAL,
      statements_period TEXT,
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
```
Notas: `source`, `kind`, `provider` y `status` **no** tienen `CHECK` a propósito (se validan en código; así se pueden sumar fuentes como Binance sin rehacer la tabla). `cartera_prices.as_of` es ISO UTC (`2026-10-14T20:00:00.000Z`) para Finnhub y fecha (`YYYY-MM-DD`) para Alpha Vantage y manual. Los ratios se guardan como **fracción** (`0.25` = 25 %).

### 2.2 `server/routes/settings.js`
1. Agregar al final de `PATRIMONIO_TABLES`: `'cartera_prices', 'cartera_fundamentals'`. **No** agregar `cartera_api_calls` (es un registro operativo de consumo de APIs, no datos del usuario).
2. `version: '1.6'` → `version: '1.7'`.

**Checks:** `npm test` verde; `GET /api/settings/backup` → `version: '1.7'` con `cartera_prices` y `cartera_fundamentals` vacíos.
**Commit:** `feat(cartera-c2): T2 tablas de precios, fundamentales y consumo de APIs`

---

## T3 · Lógica pura (`server/services/carteraFundamentals.js`)
Crear con **exactamente** este contenido:
```js
// Pure helpers for Cartera prices and fundamentals (no db, no network).
// Ratios (margins, ROE, ROIC, FCF yield, upside) are fractions: 0.25 = 25 %.

export const PRICE_SOURCES = ['finnhub', 'alphavantage', 'manual'];
export const STATEMENTS_MAX_AGE_DAYS = 100;

// Alpha Vantage sends numbers as strings and uses 'None', '-' or '' when a value is missing.
export function parseAvNumber(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (s === '' || s === 'None' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function cleanString(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return s === '' || s === 'None' ? null : s;
}

function ratio(num, den) {
  return num === null || num === undefined || den === null || den === undefined || den === 0 ? null : num / den;
}

// SQLite 'YYYY-MM-DD HH:MM:SS' (UTC) or ISO string -> epoch ms.
export function parseDbDate(value) {
  if (!value) return NaN;
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  return new Date(iso).getTime();
}

// Snapshot columns from an OVERVIEW response, or null when it has no data (e.g. {}).
export function overviewToSnapshot(body) {
  if (!body || typeof body !== 'object' || !body.Symbol) return null;
  const n = (key) => parseAvNumber(body[key]);
  return {
    pe_forward: n('ForwardPE'),
    peg: n('PEGRatio'),
    roe: n('ReturnOnEquityTTM'),
    gross_margin: ratio(n('GrossProfitTTM'), n('RevenueTTM')),
    operating_margin: n('OperatingMarginTTM'),
    net_margin: n('ProfitMargin'),
    market_cap: n('MarketCapitalization'),
    analyst_target: n('AnalystTargetPrice'),
    target_currency: cleanString(body.Currency),
    rec_strong_buy: n('AnalystRatingStrongBuy'),
    rec_buy: n('AnalystRatingBuy'),
    rec_hold: n('AnalystRatingHold'),
    rec_sell: n('AnalystRatingSell'),
    rec_strong_sell: n('AnalystRatingStrongSell'),
    latest_quarter: cleanString(body.LatestQuarter),
    sector: cleanString(body.Sector),
    industry: cleanString(body.Industry),
    description: cleanString(body.Description)
  };
}

function lastQuarters(body, count) {
  const list = Array.isArray(body?.quarterlyReports) ? body.quarterlyReports : [];
  return [...list]
    .filter((r) => r && typeof r.fiscalDateEnding === 'string')
    .sort((a, b) => (a.fiscalDateEnding < b.fiscalDateEnding ? 1 : -1))
    .slice(0, count);
}

function sumField(reports, field) {
  let total = 0;
  for (const r of reports) {
    const v = parseAvNumber(r[field]);
    if (v === null) return null;
    total += v;
  }
  return total;
}

// ROIC and trailing FCF from the last 4 quarters (see 01_DECISIONES_Y_MODELO.md §6.2).
// ROIC = EBIT_ttm * (1 - tax rate) / (debt + equity - cash). Tax rate = tax_ttm / pretax_ttm, clamped
// to [0, 1]; 0 when pretax income is not positive. Missing debt or cash count as 0; missing equity -> null.
export function statementsToMetrics(income, balance, cashFlow) {
  const inc = lastQuarters(income, 4);
  const cf = lastQuarters(cashFlow, 4);
  const bal = lastQuarters(balance, 1)[0] || null;
  const result = { roic: null, fcf_ttm: null, statements_period: inc[0]?.fiscalDateEnding || null };

  if (cf.length === 4) {
    const ocf = sumField(cf, 'operatingCashflow');
    const capex = sumField(cf, 'capitalExpenditures');
    if (ocf !== null && capex !== null) result.fcf_ttm = ocf - Math.abs(capex);
  }

  if (inc.length === 4 && bal) {
    const ebit = sumField(inc, 'ebit');
    const pretax = sumField(inc, 'incomeBeforeTax');
    const tax = sumField(inc, 'incomeTaxExpense');
    const equity = parseAvNumber(bal.totalShareholderEquity);
    const debt = parseAvNumber(bal.shortLongTermDebtTotal) ?? 0;
    const cash = parseAvNumber(bal.cashAndCashEquivalentsAtCarryingValue) ?? 0;
    if (ebit !== null && equity !== null) {
      const taxRate = pretax !== null && tax !== null && pretax > 0 ? Math.min(Math.max(tax / pretax, 0), 1) : 0;
      const invested = debt + equity - cash;
      if (invested > 0) result.roic = (ebit * (1 - taxRate)) / invested;
    }
  }
  return result;
}

// True when the statements snapshot is missing, older than the latest reported quarter, or too old.
export function needsStatements(lastStatements, latestQuarter, now = Date.now()) {
  if (!lastStatements) return true;
  if (latestQuarter && lastStatements.statements_period && latestQuarter > lastStatements.statements_period) return true;
  const age = now - parseDbDate(lastStatements.fetched_at);
  return !Number.isFinite(age) || age > STATEMENTS_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

// Freshest price row ({ source, price, currency, as_of, fetched_at }); ties follow PRICE_SOURCES order.
export function pickBestPrice(rows) {
  const valid = (rows || []).filter((r) => r && PRICE_SOURCES.includes(r.source) && r.price > 0);
  if (valid.length === 0) return null;
  return [...valid].sort((a, b) => {
    if (a.as_of !== b.as_of) return a.as_of < b.as_of ? 1 : -1;
    return PRICE_SOURCES.indexOf(a.source) - PRICE_SOURCES.indexOf(b.source);
  })[0];
}

// Merged view of the latest overview and statements snapshots, plus price-dependent ratios.
export function buildFundamentals(overview, statements, price) {
  if (!overview && !statements) return null;
  const o = overview || {};
  const s = statements || {};
  const samePriceCurrency = price && price.price > 0 && o.target_currency && price.currency === o.target_currency;
  const hasRecs = [o.rec_strong_buy, o.rec_buy, o.rec_hold, o.rec_sell, o.rec_strong_sell].some((v) => v !== null && v !== undefined);
  return {
    pe_forward: o.pe_forward ?? null,
    peg: o.peg ?? null,
    roe: o.roe ?? null,
    gross_margin: o.gross_margin ?? null,
    operating_margin: o.operating_margin ?? null,
    net_margin: o.net_margin ?? null,
    market_cap: o.market_cap ?? null,
    analyst_target: o.analyst_target ?? null,
    target_currency: o.target_currency ?? null,
    recommendations: hasRecs
      ? {
          strong_buy: o.rec_strong_buy ?? 0,
          buy: o.rec_buy ?? 0,
          hold: o.rec_hold ?? 0,
          sell: o.rec_sell ?? 0,
          strong_sell: o.rec_strong_sell ?? 0
        }
      : null,
    upside: samePriceCurrency && o.analyst_target !== null && o.analyst_target !== undefined
      ? o.analyst_target / price.price - 1
      : null,
    roic: s.roic ?? null,
    fcf_yield: ratio(s.fcf_ttm ?? null, o.market_cap ?? null),
    statements_period: s.statements_period ?? null,
    overview_fetched_at: o.fetched_at ?? null,
    statements_fetched_at: s.fetched_at ?? null
  };
}
```

Crear `server/services/carteraFundamentals.test.js` con **exactamente**:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAvNumber, overviewToSnapshot, statementsToMetrics, needsStatements, pickBestPrice, buildFundamentals
} from './carteraFundamentals.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// Example payloads with made-up numbers (shape of Alpha Vantage responses).
const OVERVIEW = {
  Symbol: 'TEST', Currency: 'USD', ForwardPE: '25.5', PEGRatio: 'None', ReturnOnEquityTTM: '0.3',
  GrossProfitTTM: '400', RevenueTTM: '1000', OperatingMarginTTM: '0.25', ProfitMargin: '0.2',
  MarketCapitalization: '9600', AnalystTargetPrice: '120', AnalystRatingStrongBuy: '5', AnalystRatingBuy: '10',
  AnalystRatingHold: '3', AnalystRatingSell: '1', AnalystRatingStrongSell: '0', LatestQuarter: '2026-06-30',
  Sector: 'TECHNOLOGY', Industry: 'SOFTWARE', Description: 'Example company'
};
const quarter = (date, fields) => ({ fiscalDateEnding: date, ...fields });
const DATES = ['2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30'];
const INCOME = { quarterlyReports: [
  ...DATES.map((d) => quarter(d, { ebit: '100', incomeBeforeTax: '90', incomeTaxExpense: '18' })),
  quarter('2025-06-30', { ebit: '9999', incomeBeforeTax: '1', incomeTaxExpense: '1' }) // older, ignored
] };
const BALANCE = { quarterlyReports: [
  quarter('2026-06-30', { totalShareholderEquity: '1500', shortLongTermDebtTotal: '700', cashAndCashEquivalentsAtCarryingValue: '200' })
] };
const CASH = { quarterlyReports: DATES.map((d) => quarter(d, { operatingCashflow: '150', capitalExpenditures: '30' })) };

test('parseAvNumber handles Alpha Vantage placeholders', () => {
  assert.equal(parseAvNumber('25.5'), 25.5);
  assert.equal(parseAvNumber('None'), null);
  assert.equal(parseAvNumber('-'), null);
  assert.equal(parseAvNumber(''), null);
  assert.equal(parseAvNumber(undefined), null);
});

test('overviewToSnapshot maps fields and computes gross margin', () => {
  const s = overviewToSnapshot(OVERVIEW);
  assert.equal(s.pe_forward, 25.5);
  assert.equal(s.peg, null);
  close(s.gross_margin, 0.4);
  assert.equal(s.market_cap, 9600);
  assert.equal(s.rec_buy, 10);
  assert.equal(s.latest_quarter, '2026-06-30');
  assert.equal(s.sector, 'TECHNOLOGY');
  assert.equal(overviewToSnapshot({}), null);
});

test('statementsToMetrics computes ROIC and trailing FCF from the last 4 quarters', () => {
  const m = statementsToMetrics(INCOME, BALANCE, CASH);
  close(m.roic, 0.16);       // 400 * (1 - 0.2) / (700 + 1500 - 200)
  assert.equal(m.fcf_ttm, 480); // 4 * (150 - 30)
  assert.equal(m.statements_period, '2026-06-30');
});

test('statementsToMetrics returns nulls with incomplete data', () => {
  const m = statementsToMetrics({ quarterlyReports: [] }, BALANCE, { quarterlyReports: [] });
  assert.equal(m.roic, null);
  assert.equal(m.fcf_ttm, null);
});

test('needsStatements: missing, new quarter, too old, fresh', () => {
  const now = Date.parse('2026-10-15T00:00:00Z');
  assert.equal(needsStatements(null, '2026-06-30', now), true);
  assert.equal(needsStatements({ statements_period: '2026-03-31', fetched_at: '2026-10-01 00:00:00' }, '2026-06-30', now), true);
  assert.equal(needsStatements({ statements_period: '2026-06-30', fetched_at: '2026-06-01 00:00:00' }, '2026-06-30', now), true);
  assert.equal(needsStatements({ statements_period: '2026-06-30', fetched_at: '2026-10-01 00:00:00' }, '2026-06-30', now), false);
});

test('pickBestPrice prefers the freshest quote, then the chain order', () => {
  const best = pickBestPrice([
    { source: 'manual', price: 10, currency: 'USD', as_of: '2026-10-10' },
    { source: 'finnhub', price: 11, currency: 'USD', as_of: '2026-10-14T20:00:00.000Z' }
  ]);
  assert.equal(best.source, 'finnhub');
  const tie = pickBestPrice([
    { source: 'alphavantage', price: 10, currency: 'USD', as_of: '2026-10-14' },
    { source: 'manual', price: 9, currency: 'USD', as_of: '2026-10-14' }
  ]);
  assert.equal(tie.source, 'alphavantage');
  assert.equal(pickBestPrice([]), null);
});

test('buildFundamentals merges snapshots and computes upside and FCF yield', () => {
  const overview = { ...overviewToSnapshot(OVERVIEW), fetched_at: '2026-10-14 10:00:00' };
  const statements = { ...statementsToMetrics(INCOME, BALANCE, CASH), fetched_at: '2026-10-14 10:01:00' };
  const f = buildFundamentals(overview, statements, { price: 100, currency: 'USD' });
  close(f.upside, 0.2);
  close(f.fcf_yield, 0.05);
  close(f.roic, 0.16);
  assert.deepEqual(f.recommendations, { strong_buy: 5, buy: 10, hold: 3, sell: 1, strong_sell: 0 });
  assert.equal(buildFundamentals(overview, null, { price: 100, currency: 'EUR' }).upside, null);
  assert.equal(buildFundamentals(null, null, null), null);
});
```
**Check:** `npm test` → +7 tests.
**Commit:** `feat(cartera-c2): T3 cálculo de fundamentales y elección de precio`

---

## T4 · Clientes de mercado
### 4.1 `finnhub.js`: agregar al final, **exacto**
```js
// Price from a /quote response, or null when Finnhub has no quote (it answers c: 0 for unknown symbols).
export function normalizeQuote(body) {
  const price = Number(body?.c);
  if (!Number.isFinite(price) || price <= 0) return null;
  const t = Number(body?.t);
  return { price, as_of: Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : new Date().toISOString() };
}

export async function getQuote(symbol) {
  return normalizeQuote(await finnhubGet('/quote', { symbol }));
}
```

### 4.2 `alphavantage.js`: crear, **exacto**
```js
import { ProviderError } from './providerError.js';

// Alpha Vantage client (docs: https://www.alphavantage.co/documentation/). Only the symbol is sent.
// The API key travels as the `apikey` query param: never log request URLs.
const BASE_URL = 'https://www.alphavantage.co/query';
const TIMEOUT_MS = 15000;

export function hasAlphaVantageKey() {
  return Boolean(process.env.ALPHAVANTAGE_API_KEY);
}

// Alpha Vantage answers HTTP 200 with an `Information`, `Note` or `Error Message` key on problems.
export function avErrorFromBody(body) {
  if (!body || typeof body !== 'object') return new ProviderError('Alpha Vantage devolvió una respuesta vacía.');
  if (typeof body.Information === 'string' || typeof body.Note === 'string') {
    return new ProviderError('Alpha Vantage: límite de consultas alcanzado o función no disponible en el plan gratuito.', 429);
  }
  if (typeof body['Error Message'] === 'string') return new ProviderError('Alpha Vantage no reconoce el símbolo.', 400);
  return null;
}

async function avGet(fn, symbol) {
  const key = process.env.ALPHAVANTAGE_API_KEY;
  if (!key) throw new ProviderError('No hay clave de Alpha Vantage configurada (ALPHAVANTAGE_API_KEY en .env).');
  const url = new URL(BASE_URL);
  url.searchParams.set('function', fn);
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('apikey', key);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new ProviderError(`Alpha Vantage no respondió (${err.name}).`);
  }
  if (!res.ok) throw new ProviderError(`Alpha Vantage respondió con error ${res.status}.`, res.status);
  const body = await res.json();
  const error = avErrorFromBody(body);
  if (error) throw error;
  return body;
}

// Price from a GLOBAL_QUOTE response, or null.
export function normalizeGlobalQuote(body) {
  const q = body?.['Global Quote'];
  const price = Number(q?.['05. price']);
  if (!Number.isFinite(price) || price <= 0) return null;
  const day = q['07. latest trading day'];
  return { price, as_of: typeof day === 'string' && day !== '' ? day : new Date().toISOString().slice(0, 10) };
}

export const getOverview = (symbol) => avGet('OVERVIEW', symbol);
export const getIncomeStatement = (symbol) => avGet('INCOME_STATEMENT', symbol);
export const getBalanceSheet = (symbol) => avGet('BALANCE_SHEET', symbol);
export const getCashFlow = (symbol) => avGet('CASH_FLOW', symbol);
export async function getGlobalQuote(symbol) {
  return normalizeGlobalQuote(await avGet('GLOBAL_QUOTE', symbol));
}
```

### 4.3 `marketData.test.js`: agregar al final, **exacto**
```js
import { normalizeQuote } from './finnhub.js';
import { normalizeGlobalQuote, avErrorFromBody } from './alphavantage.js';

test('normalizeQuote reads c and t, and rejects empty quotes', () => {
  assert.deepEqual(normalizeQuote({ c: 150.5, t: 1760472000 }), { price: 150.5, as_of: new Date(1760472000 * 1000).toISOString() });
  assert.equal(normalizeQuote({ c: 0, d: null }), null);
  assert.equal(normalizeQuote(null), null);
});

test('normalizeGlobalQuote reads the numbered keys', () => {
  assert.deepEqual(
    normalizeGlobalQuote({ 'Global Quote': { '05. price': '231.4500', '07. latest trading day': '2026-10-14' } }),
    { price: 231.45, as_of: '2026-10-14' }
  );
  assert.equal(normalizeGlobalQuote({ 'Global Quote': {} }), null);
});

test('avErrorFromBody detects limit and unknown symbol messages', () => {
  assert.equal(avErrorFromBody({ Information: 'any text' }).status, 429);
  assert.equal(avErrorFromBody({ Note: 'any text' }).status, 429);
  assert.equal(avErrorFromBody({ 'Error Message': 'Invalid API call.' }).status, 400);
  assert.equal(avErrorFromBody({ Symbol: 'IBM' }), null);
});
```
(Los `import` nuevos van **junto a los existentes**, arriba del archivo; los tests, al final.)

**Check:** `npm test` → +3 tests.
**Commit:** `feat(cartera-c2): T4 clientes de quote y Alpha Vantage`

---

## T5 · Servicio de refresco (`server/services/carteraRefresh.js`)
Implementación de referencia (copiar tal cual):
```js
import { db, withTransaction } from '../db.js';
import { hasFinnhubKey, getQuote } from './marketData/finnhub.js';
import {
  hasAlphaVantageKey, getOverview, getIncomeStatement, getBalanceSheet, getCashFlow, getGlobalQuote
} from './marketData/alphavantage.js';
import { ProviderError } from './marketData/providerError.js';
import { overviewToSnapshot, statementsToMetrics, needsStatements } from './carteraFundamentals.js';

export const PRICE_TTL_MINUTES = 15;
export const PRICE_BATCH_LIMIT = 50;
export const FUNDAMENTALS_TTL_DAYS = 7;
export const AV_DAILY_BUDGET = 20; // 20 consultas/24h automáticas, reservando 5 para altas y consultas manuales
const AV_MIN_INTERVAL_MS = 1500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const rotation = { running: false, started_at: null, finished_at: null, updated: 0, warnings: [] };

export function recordApiCall(provider, endpoint, symbol, status) {
  db.prepare('INSERT INTO cartera_api_calls (provider, endpoint, symbol, status) VALUES (?, ?, ?, ?)')
    .run(provider, endpoint, symbol, status);
  db.prepare("DELETE FROM cartera_api_calls WHERE called_at < datetime('now', '-7 days')").run();
}

export function alphaVantageCallsLast24h() {
  return db.prepare(`
    SELECT COUNT(*) AS n FROM cartera_api_calls
    WHERE provider = 'alphavantage' AND called_at >= datetime('now', '-1 day')
  `).get().n;
}

const budgetLeft = () => Math.max(0, AV_DAILY_BUDGET - alphaVantageCallsLast24h());

// Every Alpha Vantage request goes through here, so it is always counted against the budget.
async function avCall(endpoint, symbol, fn) {
  try {
    const result = await fn(symbol);
    recordApiCall('alphavantage', endpoint, symbol, result ? 'ok' : 'empty');
    return result;
  } catch (err) {
    recordApiCall('alphavantage', endpoint, symbol, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
    throw err;
  }
}

function upsertPrice(listing, source, quote) {
  db.prepare(`
    INSERT INTO cartera_prices (listing_id, source, price, currency, as_of, fetched_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(listing_id, source) DO UPDATE SET
      price = excluded.price, currency = excluded.currency, as_of = excluded.as_of, fetched_at = excluded.fetched_at
  `).run(listing.id, source, quote.price, listing.currency, quote.as_of);
}

// Primary US listings of active assets whose Finnhub price is missing or older than the TTL.
function listingsToPrice(force) {
  return db.prepare(`
    SELECT l.id, l.ticker, l.provider_symbol, l.currency, p.fetched_at AS last_fetched
    FROM cartera_listings l
    JOIN cartera_assets a ON a.id = l.asset_id
    LEFT JOIN cartera_prices p ON p.listing_id = l.id AND p.source = 'finnhub'
    WHERE a.is_active = 1 AND l.is_primary = 1 AND l.exchange = 'US'
      AND (? = 1 OR p.fetched_at IS NULL OR p.fetched_at < datetime('now', ?))
    ORDER BY p.fetched_at IS NOT NULL, p.fetched_at ASC
    LIMIT ?
  `).all(force ? 1 : 0, `-${PRICE_TTL_MINUTES} minutes`, PRICE_BATCH_LIMIT);
}

// Prices: Finnhub first; with force, Alpha Vantage for the ones Finnhub could not price (budget permitting).
export async function refreshPrices({ force = false } = {}) {
  const summary = { updated: 0, failed: 0, pending: 0 };
  const warnings = [];
  const listings = listingsToPrice(force);
  const missing = [];

  if (!hasFinnhubKey()) {
    if (listings.length > 0) warnings.push('No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env): no se actualizan precios.');
    missing.push(...listings);
  } else {
    for (let i = 0; i < listings.length; i++) {
      const listing = listings[i];
      try {
        const quote = await getQuote(listing.provider_symbol || listing.ticker);
        recordApiCall('finnhub', 'quote', listing.ticker, quote ? 'ok' : 'empty');
        if (quote) {
          upsertPrice(listing, 'finnhub', quote);
          summary.updated++;
        } else {
          missing.push(listing);
        }
      } catch (err) {
        recordApiCall('finnhub', 'quote', listing.ticker, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
        if (err instanceof ProviderError && err.status === 429) {
          warnings.push(err.message);
          summary.pending += listings.length - i;
          break;
        }
        missing.push(listing);
      }
    }
  }

  if (force && missing.length > 0 && hasAlphaVantageKey()) {
    for (const listing of missing) {
      if (budgetLeft() === 0) {
        warnings.push('Se agotó el presupuesto diario de Alpha Vantage: algunos precios quedaron sin actualizar.');
        break;
      }
      try {
        const quote = await avCall('GLOBAL_QUOTE', listing.provider_symbol || listing.ticker, getGlobalQuote);
        if (quote) {
          upsertPrice(listing, 'alphavantage', quote);
          summary.updated++;
          continue;
        }
      } catch (err) {
        if (err instanceof ProviderError && err.status === 429) {
          warnings.push(err.message);
          break;
        }
      }
      summary.failed++;
      await sleep(AV_MIN_INTERVAL_MS);
    }
  } else {
    summary.failed += missing.length;
  }

  if (summary.failed > 0) warnings.push(`${summary.failed} precio(s) no se pudieron actualizar. Podés cargarlos a mano desde el activo.`);
  return { summary, warnings };
}

function lastSnapshot(assetId, kind) {
  return db.prepare(`
    SELECT * FROM cartera_fundamentals WHERE asset_id = ? AND kind = ?
    ORDER BY fetched_at DESC, id DESC LIMIT 1
  `).get(assetId, kind) || null;
}

// Active stocks/ETFs with a US primary listing whose overview is missing or older than the TTL, oldest first.
function assetsDueForOverview() {
  return db.prepare(`
    SELECT a.id, a.asset_class, a.sector, a.industry, a.description, l.ticker, l.provider_symbol,
           (SELECT MAX(f.fetched_at) FROM cartera_fundamentals f WHERE f.asset_id = a.id AND f.kind = 'overview') AS last_overview
    FROM cartera_assets a
    JOIN cartera_listings l ON l.asset_id = a.id AND l.is_primary = 1 AND l.exchange = 'US'
    WHERE a.is_active = 1 AND a.asset_class IN ('stock', 'etf')
      AND (last_overview IS NULL OR last_overview < datetime('now', ?))
    ORDER BY last_overview IS NOT NULL, last_overview ASC
  `).all(`-${FUNDAMENTALS_TTL_DAYS} days`);
}

const OVERVIEW_COLUMNS = ['pe_forward', 'peg', 'roe', 'gross_margin', 'operating_margin', 'net_margin', 'market_cap',
  'analyst_target', 'target_currency', 'rec_strong_buy', 'rec_buy', 'rec_hold', 'rec_sell', 'rec_strong_sell', 'latest_quarter'];

function saveOverview(asset, snapshot) {
  withTransaction(() => {
    const values = OVERVIEW_COLUMNS.map((c) => (snapshot ? snapshot[c] : null));
    db.prepare(`
      INSERT INTO cartera_fundamentals (asset_id, kind, source, ${OVERVIEW_COLUMNS.join(', ')})
      VALUES (?, 'overview', 'alphavantage', ${OVERVIEW_COLUMNS.map(() => '?').join(', ')})
    `).run(asset.id, ...values);
    if (snapshot) {
      // Fill catalog fields only when they are empty (never overwrite what the user typed).
      db.prepare(`
        UPDATE cartera_assets SET
          sector = COALESCE(sector, ?), industry = COALESCE(industry, ?), description = COALESCE(description, ?),
          updated_at = datetime('now')
        WHERE id = ?
      `).run(snapshot.sector, snapshot.industry, snapshot.description ? snapshot.description.slice(0, 2000) : null, asset.id);
    }
  });
}

function saveStatements(asset, metrics) {
  db.prepare(`
    INSERT INTO cartera_fundamentals (asset_id, kind, source, roic, fcf_ttm, statements_period)
    VALUES (?, 'statements', 'alphavantage', ?, ?, ?)
  `).run(asset.id, metrics.roic, metrics.fcf_ttm, metrics.statements_period);
}

async function runRotation() {
  for (const asset of assetsDueForOverview()) {
    if (budgetLeft() === 0) {
      rotation.warnings.push('Se usó el presupuesto diario de Alpha Vantage; la rotación sigue en las próximas 24 h.');
      return;
    }
    const symbol = asset.provider_symbol || asset.ticker;
    const snapshot = overviewToSnapshot(await avCall('OVERVIEW', symbol, getOverview));
    saveOverview(asset, snapshot);
    rotation.updated++;
    await sleep(AV_MIN_INTERVAL_MS);

    if (asset.asset_class === 'stock' && snapshot && needsStatements(lastSnapshot(asset.id, 'statements'), snapshot.latest_quarter)) {
      if (budgetLeft() < 3) continue;
      const income = await avCall('INCOME_STATEMENT', symbol, getIncomeStatement);
      await sleep(AV_MIN_INTERVAL_MS);
      const balance = await avCall('BALANCE_SHEET', symbol, getBalanceSheet);
      await sleep(AV_MIN_INTERVAL_MS);
      const cashFlow = await avCall('CASH_FLOW', symbol, getCashFlow);
      await sleep(AV_MIN_INTERVAL_MS);
      saveStatements(asset, statementsToMetrics(income, balance, cashFlow));
    }
  }
}

// Starts the fundamentals rotation in the background. Returns false if it is already running or there is no key.
export function startFundamentalsRotation() {
  if (rotation.running || !hasAlphaVantageKey()) return false;
  Object.assign(rotation, { running: true, started_at: new Date().toISOString(), finished_at: null, updated: 0, warnings: [] });
  runRotation()
    .catch((err) => {
      rotation.warnings.push(err instanceof ProviderError ? err.message : 'La actualización de fundamentales se interrumpió por un error inesperado.');
    })
    .finally(() => {
      rotation.running = false;
      rotation.finished_at = new Date().toISOString();
    });
  return true;
}

export function getRefreshStatus() {
  return {
    running: rotation.running,
    started_at: rotation.started_at,
    finished_at: rotation.finished_at,
    updated: rotation.updated,
    warnings: [...rotation.warnings],
    alphavantage_calls_24h: alphaVantageCallsLast24h(),
    alphavantage_budget: AV_DAILY_BUDGET,
    has_finnhub_key: hasFinnhubKey(),
    has_alphavantage_key: hasAlphaVantageKey()
  };
}
```
Notas para el agente:
- En `runRotation`, un error 429 de Alpha Vantage sale por el `.catch` de `startFundamentalsRotation` y corta la rotación con su aviso: es lo esperado.
- El mensaje de error inesperado **no** incluye `err.message` a propósito (podría contener la URL con la key si viniera de `fetch`).
- `ProviderError` de `avCall` con status 400 (símbolo desconocido) también corta la rotación. Si en la prueba manual esto resulta molesto (un solo activo mal escrito frena todo), **avisar**: no cambiarlo por cuenta propia.

**Check:** `npm test` verde. `node -e "import('./server/services/carteraRefresh.js').then(m=>console.log(m.getRefreshStatus().alphavantage_budget))"` imprime `20` (con el server parado).
**Commit:** `feat(cartera-c2): T5 servicio de refresco de precios y fundamentales`

---

## T6 · Precio y fundamentales en las consultas (`server/services/carteraQueries.js`)
1. Agregar el import: `import { pickBestPrice, buildFundamentals } from './carteraFundamentals.js';`
2. Agregar estas dos funciones, **exactas**, antes de `withRelations`:
```js
// Price rows of several listings, grouped by listing id.
function pricesByListing(listingIds) {
  const result = {};
  if (listingIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT listing_id, source, price, currency, as_of, fetched_at
    FROM cartera_prices WHERE listing_id IN (${listingIds.map(() => '?').join(', ')})
  `).all(...listingIds);
  for (const r of rows) (result[r.listing_id] ||= []).push(r);
  return result;
}

// Latest snapshot per kind ('overview' | 'statements') of several assets: { [assetId]: { overview, statements } }.
function latestFundamentalsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT f.* FROM cartera_fundamentals f
    WHERE f.asset_id IN (${assetIds.map(() => '?').join(', ')})
      AND f.id = (
        SELECT f2.id FROM cartera_fundamentals f2
        WHERE f2.asset_id = f.asset_id AND f2.kind = f.kind
        ORDER BY f2.fetched_at DESC, f2.id DESC LIMIT 1
      )
  `).all(...assetIds);
  for (const r of rows) (result[r.asset_id] ||= {})[r.kind] = r;
  return result;
}
```
3. Reemplazar `withRelations` por esta versión, **exacta**:
```js
function withRelations(rows) {
  const ids = rows.map((r) => r.id);
  const listings = listingsByAsset(ids);
  const watchlists = watchlistsByAsset(ids);
  const listingIds = Object.values(listings).flat().map((l) => l.id);
  const prices = pricesByListing(listingIds);
  const fundamentals = latestFundamentalsByAsset(ids);
  return rows.map(({ category_name, category_color, ...a }) => {
    const assetListings = (listings[a.id] || []).map((l) => ({ ...l, price: pickBestPrice(prices[l.id]) }));
    const primary = assetListings.find((l) => l.is_primary === 1) || assetListings[0] || null;
    const price = primary?.price || null;
    const f = fundamentals[a.id] || {};
    return {
      ...a,
      category: a.category_id ? { id: a.category_id, name: category_name, color: category_color } : null,
      listings: assetListings,
      watchlists: watchlists[a.id] || [],
      price,
      manual_price: (prices[primary?.id] || []).find((p) => p.source === 'manual') || null,
      fundamentals: buildFundamentals(f.overview || null, f.statements || null, price)
    };
  });
}
```
Forma resultante de cada activo (además de lo de C1): `price` (`{ source, price, currency, as_of, fetched_at }` o `null`), `manual_price` (igual o `null`), `fundamentals` (forma de `buildFundamentals` o `null`), y cada listing con su `price`.

**Check:** `npm test` verde (los tests de C1 siguen pasando: solo se agregan campos).
**Commit:** `feat(cartera-c2): T6 precio y fundamentales en el catálogo`

---

## T7 · Router de mercado (`server/routes/carteraMarket.js`) y registro
Montado en `/api/cartera/market`. Mismas convenciones que C1.

| Método y ruta | Entrada | Respuesta OK | Errores |
|---|---|---|---|
| `POST /refresh` | `{ force?: bool, fundamentals?: bool }` (default `false` y `true`) | `data: { prices: { updated, failed, pending }, fundamentals_started: bool, status: getRefreshStatus() }`, `warnings` | — |
| `GET /refresh/status` | — | `data: getRefreshStatus()` | — |
| `PUT /listings/:id/price` | `{ price, date? }` | `data: { listing_id, source: 'manual', price, currency, as_of }` | 404 listing. 400 `'El precio tiene que ser mayor a cero.'` (`parseMoney(price)`), 400 `'Fecha inválida.'` (`isValidDate`; default hoy, `todayISO()`), 400 si `date` es futura |
| `DELETE /listings/:id/price` | — | `data: { listing_id }` (borra **solo** la fila `source = 'manual'`) | 404 si no había precio manual |

`POST /refresh`:
1. `force = parseBoolInt(force, 0) === 1`; `fundamentals = parseBoolInt(fundamentals, 1) === 1`.
2. `const { summary, warnings } = await refreshPrices({ force });`
3. `fundamentals_started = fundamentals ? startFundamentalsRotation() : false`. Si `fundamentals` y no hay key de Alpha Vantage → `warnings.push('No hay clave de Alpha Vantage configurada (ALPHAVANTAGE_API_KEY en .env): no se actualizan fundamentales.')`.
4. Responder con `status: getRefreshStatus()`.

El precio manual se guarda con `roundMoney(price, currency)` solo si `currency` es ARS/USD/USDT; si no, se guarda tal cual (`currency` del listing).

En `server/index.js`:
1. Debajo de `import carteraWatchlistsRouter from './routes/carteraWatchlists.js';`: `import carteraMarketRouter from './routes/carteraMarket.js';`
2. **Antes** de `app.use('/api/cartera/watchlists', carteraWatchlistsRouter);`: `app.use('/api/cartera/market', carteraMarketRouter);`

**Check:** `Invoke-RestMethod http://127.0.0.1:3001/api/cartera/market/refresh/status` → `success: True`.
**Commit:** `feat(cartera-c2): T7 endpoints de refresco y precio manual`

---

## T8 · Tests HTTP (`server/routes/carteraMarket.test.js`)
Mismo estilo que `server/routes/cartera.test.js`, montando los 3 routers de Cartera como en `index.js`. **Sin red**: al inicio del archivo, `delete process.env.FINNHUB_API_KEY; delete process.env.ALPHAVANTAGE_API_KEY;`. Cada test limpia lo que crea.

Casos obligatorios:
1. **Precio manual:** alta manual de un activo (`enrich: false`); `PUT /market/listings/:id/price` `{ price: 123.45 }` → 200; `GET /api/cartera/assets/:id` → `price.source === 'manual'`, `price.price === 123.45`, `manual_price` no nulo; `price: 0` → 400; `date: '2999-01-01'` → 400; `DELETE` → 200; segundo `DELETE` → 404; listing inexistente → 404.
2. **Refresh sin keys:** `POST /market/refresh` `{ force: true }` con un activo registrado → 200, `prices.updated === 0`, `fundamentals_started === false`, `warnings` incluye "FINNHUB_API_KEY" y "ALPHAVANTAGE_API_KEY".
3. **Status:** `GET /market/refresh/status` → `running === false`, `alphavantage_budget === 20`, `has_finnhub_key === false`.
4. **Fundamentales desde la base:** insertar directo con `db` una fila `overview` (con `analyst_target: 150`, `target_currency: 'USD'`, `market_cap: 1000`) y una `statements` (`fcf_ttm: 50`, `roic: 0.2`) para el activo, más un precio manual de 100 → `GET /assets/:id` devuelve `fundamentals.upside ≈ 0.5`, `fundamentals.fcf_yield ≈ 0.05`, `fundamentals.roic === 0.2`. Borrar las filas al final.

**Check:** `npm test` verde.
**Commit:** `test(cartera-c2): T8 tests HTTP de precios y fundamentales`

---

## T9 · Frontend
### 9.1 `client/src/utils/format.js`: agregar al final, **exacto**
```js
// Plain number with up to `decimals` decimals (ratios like P/E). '—' when missing.
export function formatDecimal(value, decimals = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: decimals }).format(Number(value));
}
```

### 9.2 `client/src/components/cartera/labels.js`: agregar al final, **exacto**
```js
export const PRICE_SOURCE_LABELS = { finnhub: 'Finnhub', alphavantage: 'Alpha Vantage', manual: 'Manual' };

// "hace 5 min" style age from an ISO or SQLite UTC datetime.
export function ageLabel(value, now = Date.now()) {
  if (!value) return '—';
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '—';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

export const STALE_PRICE_MS = 24 * 60 * 60 * 1000;
```

### 9.3 `client/src/services/api.js`: agregar al final
```js
// ---------------- Cartera: market data (C2) ----------------
export const refreshCarteraMarket = (data = {}) => sendJson('POST', `${API_BASE}/cartera/market/refresh`, data);
export async function fetchCarteraRefreshStatus() {
  const res = await fetch(`${API_BASE}/cartera/market/refresh/status`);
  return res.json();
}
export const setCarteraManualPrice = (listingId, data) => sendJson('PUT', `${API_BASE}/cartera/market/listings/${listingId}/price`, data);
export const deleteCarteraManualPrice = (listingId) => sendJson('DELETE', `${API_BASE}/cartera/market/listings/${listingId}/price`);
```

### 9.4 `CarteraView.jsx`
- Estado `reloadToken` (número). Se pasa como prop a `CatalogView` y `WatchlistsView`, que lo suman a las dependencias de su carga.
- **Al montar:** `refreshCarteraMarket({})`. Al terminar, `reloadToken + 1`. Si `fundamentals_started`, consultar `fetchCarteraRefreshStatus()` cada 5 segundos hasta que `running === false` (máximo 5 minutos; limpiar el intervalo al desmontar) y entonces `reloadToken + 1`.
- **Botón "Actualizar"** (`secondaryButtonClass`, ícono `RotateCcw`, a la derecha del encabezado): `refreshCarteraMarket({ force: true })`, deshabilitado mientras corre. Mientras actualiza precios, el ícono es `Loader2` con `animate-spin`.
- **Línea de estado** debajo del encabezado (`text-xs text-slate-400`):
  - Con la rotación corriendo: `<Loader2 animate-spin />` + "Actualizando fundamentales en segundo plano…"
  - Siempre que haya `status`: "Alpha Vantage: {alphavantage_calls_24h} de {alphavantage_budget} consultas usadas en las últimas 24 h."
- `warnings` de `refresh` y de `status.warnings` (al terminar la rotación) en `WarningBox` (sin duplicados).

### 9.5 `CatalogView.jsx`
- Acepta la prop `reloadToken`.
- Columnas nuevas, **después** de "Clase": "Precio" y "Upside"; **después** de "Call": "PE fwd", "ROIC" y "FCF yield".
  - "Precio": `formatMoney(price.price, price.currency, { maxDecimals: price.price < 1 ? 6 : 2 })` y debajo, en `text-[10px] text-slate-500`, `PRICE_SOURCE_LABELS[price.source]` + ", " + `ageLabel(price.fetched_at)`. Si `Date.now() - fetched_at > STALE_PRICE_MS`, ese texto va en `text-amber-300`. Sin precio: "—".
  - "Upside": `formatPct(fundamentals.upside * 100)` con `text-emerald-400` si > 0 y `text-rose-400` si < 0; "—" si es `null`.
  - "PE fwd": `formatDecimal(fundamentals.pe_forward, 1)`.
  - "ROIC" y "FCF yield": `formatPct(valor * 100, { signed: false, decimals: 1 })`.
- Si `fundamentals` es `null`, esas columnas muestran "—".

### 9.6 `WatchlistsView.jsx`
Solo acepta la prop `reloadToken` y la suma a las dependencias de su carga. **No** agregar columnas (eso es C6).

### 9.7 `AssetModal.jsx`: sección "Datos de mercado"
Entre los campos y la sección "Cotizaciones", una tarjeta `bg-slate-950/40 border border-slate-800 rounded-xl p-4` con:
- **Precio:** valor, fuente y fecha (`formatDate(as_of.slice(0, 10))`), o "Sin precio".
- **Precio manual** (de la cotización principal): input `inputMode="decimal"` (normalizado con `normalizeDecimalInput`), input de fecha (default hoy) y botón "Guardar precio manual". Si existe `manual_price`, se muestra "Manual: {formatMoney} del {formatDate}" y el botón "Quitar precio manual" (`window.confirm('¿Quitar el precio manual?')`).
- **Fundamentales** (grilla de 2 o 3 columnas, etiqueta en `text-slate-400` y valor en `text-slate-200`): "PE forward", "PEG", "ROE", "ROIC", "Margen bruto", "Margen operativo", "Margen neto", "FCF yield", "Precio objetivo" (`formatMoney(analyst_target, target_currency)`), "Upside", "Market cap" (`formatMoney(market_cap, target_currency, { maxDecimals: 0 })`).
- **Consenso:** "Compra fuerte {strong_buy} · Compra {buy} · Mantener {hold} · Venta {sell} · Venta fuerte {strong_sell}", o "Sin datos de analistas".
- Pie en `text-xs text-slate-500`: "Fuente: Alpha Vantage · actualizado {ageLabel(overview_fetched_at)}" y, si hay, "· último balance {formatDate(statements_period)}". Si `fundamentals` es `null`: "Todavía no hay fundamentales. Se completan solos en la próxima actualización (hasta 20 consultas por día)."

**Checks:** `npm run build` y `npm --prefix client run lint` sin errores nuevos.
**Commit:** `feat(cartera-c2): T9 precios y fundamentales en la pestaña Cartera`

---

## T10 · Documentación (`PROJECT_INDEX.md`)
- Árbol: `carteraFundamentals.js` (+ test), `carteraRefresh.js`, `marketData/alphavantage.js`, `routes/carteraMarket.js` (+ test).
- Sección 2: tablas `cartera_prices`, `cartera_fundamentals`, `cartera_api_calls` (esta última fuera del backup).
- Sección 3: endpoints de `carteraMarket.js`; en `GET /api/cartera/assets`, los campos `price`, `manual_price` y `fundamentals`.
- Sección 3.G: backup `version 1.7`.
- Reglas: TTL de precios 15 min, rotación de fundamentales cada 7 días con presupuesto de 20 consultas/24 h a Alpha Vantage, estados contables solo con balance nuevo, ratios guardados como fracción, upside y FCF yield calculados al leer.
- Variables de entorno: `ALPHAVANTAGE_API_KEY`.
- Actualizar "Última actualización".

**Commit:** `docs(cartera-c2): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Con backup previo: `Copy-Item data\finanzas.db data\finanzas.pre-c2.db`.

- [ ] `npm test` → todo verde. `npm run build` OK. Lint sin errores nuevos.
- [ ] Con las dos keys y 2 o 3 activos en el catálogo (una acción y un ETF): abrir Cartera → los precios aparecen con "Finnhub, recién"; volver a abrir antes de 15 minutos no consulta de nuevo (el contador de Finnhub en `cartera_api_calls` no sube).
- [ ] La línea de estado muestra la rotación corriendo y después el contador de Alpha Vantage (≤ 20).
- [ ] Al terminar la rotación, la acción tiene PE fwd, ROIC y FCF yield; el ETF tiene lo que `OVERVIEW` haya devuelto (puede ser nada: se ve "—" y el texto de "Todavía no hay fundamentales" no aparece porque se guardó el intento).
- [ ] El sector, la industria y la descripción vacíos de la acción se completaron; si el usuario había escrito un sector, **no** se pisó.
- [ ] "Actualizar" fuerza precios. Sin key de Finnhub (comentarla en `.env` y reiniciar; lo hace el usuario), "Actualizar" usa Alpha Vantage y el precio dice "Alpha Vantage".
- [ ] Precio manual: cargarlo en un activo, ver "Manual" en la tabla si es el más reciente, quitarlo.
- [ ] Ninguna petición del navegador sale a dominios externos (pestaña Network).
- [ ] `GET /api/settings/backup` → `version: '1.7'`.
- [ ] El resto de la app sigue igual.
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c2.db`.

---

## Diferencias con el modelo del Paso 1 (`01_DECISIONES_Y_MODELO.md` §4.2)
| Cambio | Motivo |
|---|---|
| `cartera_fundamentals` tiene `kind` (`overview` / `statements`), `market_cap`, `latest_quarter` y `fcf_ttm`; **no** tiene `fcf_yield`, `raw_json` ni `rec_*` separados por fuente | `OVERVIEW` y los estados contables se piden con frecuencias distintas (semanal vs. trimestral). El FCF yield depende del market cap del día: se guarda el FCF y se calcula al leer. `raw_json` de los estados contables pesa cientos de KB por consulta y no se usa. |
| Nueva tabla `cartera_api_calls` (fuera del backup) | El presupuesto de 20 consultas/24 h tiene que sobrevivir a reinicios del server y contar también las llamadas fallidas. |
| Sin `CHECK` en `source`, `kind`, `provider`, `status` | Un `CHECK` no se puede ampliar después (AGENTS.md §5); fuentes futuras (Binance) entran sin rehacer tablas. |
| Settings `cartera_price_ttl_minutes`, `cartera_fundamentals_ttl_days`, `cartera_alphavantage_daily_budget` pasan a ser **constantes** en `carteraRefresh.js` | Ninguna pantalla las edita; settings sin UI serían placeholders. Si más adelante alguien paga un plan con más consultas, se agrega el setting en esa fase. |
| Alpha Vantage como fuente de precio solo con "Actualizar" | Al abrir la pestaña se gastaría el presupuesto de fundamentales cada vez que Finnhub falle. |

## Qué queda para fases siguientes (no hacer acá)
- C3: refrescar también el precio de listings con posiciones abiertas que no sean primarios; valuación de posiciones con `price`.
- C6: métricas en la tabla de posiciones y en las watchlists.
- C7: calendario de earnings (Finnhub/Alpha Vantage) y FOMC.

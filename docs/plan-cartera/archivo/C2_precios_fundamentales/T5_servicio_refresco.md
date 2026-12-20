# C2 · Tarea T5: Constante `US_EXCHANGES` y Servicio de refresco (`carteraCatalog.js` y `carteraRefresh.js`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T5 servicio de refresco de precios y fundamentales`

---

## 1. Prerrequisitos
- [ ] Tarea T4 commiteada (`feat(cartera-c2): T4 clientes de quote y Alpha Vantage`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `server/services/carteraCatalog.js` | MODIFICAR | Agregar `US_EXCHANGES` e `isUsExchange` (`L1-L10`, `L100-L105`) |
| `server/services/carteraRefresh.js` | CREAR | — |

---

## 3. Instrucciones detalladas

### 3.1 Modificar `server/services/carteraCatalog.js`
En [`server/services/carteraCatalog.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraCatalog.js):
1. Debajo de `export const CALLS = ['BUY', 'HOLD', 'HOLD_ROTATE', 'SELL'];` (`L5`), agregar:
   ```js
   export const US_EXCHANGES = ['US', 'NASDAQ', 'NYSE', 'AMEX', 'NYSE ARCA', 'BATS'];
   ```
2. Al final del archivo (`L105`), exportar el helper:
   ```js
   export function isUsExchange(exchange) {
     return typeof exchange === 'string' && US_EXCHANGES.includes(exchange.trim().toUpperCase());
   }
   ```

### 3.2 Crear `server/services/carteraRefresh.js`
Crear [`server/services/carteraRefresh.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraRefresh.js) con **exactamente** este contenido:

```js
import { db, withTransaction } from '../db.js';
import { hasFinnhubKey, getQuote } from './marketData/finnhub.js';
import {
  hasAlphaVantageKey, getOverview, getIncomeStatement, getBalanceSheet, getCashFlow, getGlobalQuote
} from './marketData/alphavantage.js';
import { ProviderError } from './marketData/providerError.js';
import { US_EXCHANGES } from './carteraCatalog.js';
import {
  OVERVIEW_COLUMNS, STATEMENTS_COLUMNS, overviewToSnapshot, statementsToMetrics, needsStatements
} from './carteraFundamentals.js';

export const PRICE_TTL_MINUTES = 15;
export const PRICE_BATCH_LIMIT = 50;
export const FUNDAMENTALS_TTL_DAYS = 7;
export const AV_DAILY_BUDGET = 20; // 20 consultas/24h automáticas, reservando 5 para altas y consultas manuales
const AV_MIN_INTERVAL_MS = 1500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const rotation = { running: false, started_at: null, finished_at: null, updated: 0, warnings: [] };

const US_EXCHANGES_SQL = US_EXCHANGES.map((e) => `'${e}'`).join(', ');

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
    SELECT l.id, l.ticker, l.exchange, l.provider_symbol, l.currency, p.fetched_at AS last_fetched
    FROM cartera_listings l
    JOIN cartera_assets a ON a.id = l.asset_id
    LEFT JOIN cartera_prices p ON p.listing_id = l.id AND p.source = 'finnhub'
    WHERE a.is_active = 1 AND l.is_primary = 1 AND l.exchange IN (${US_EXCHANGES_SQL})
      AND (? = 1 OR p.fetched_at IS NULL OR p.fetched_at < datetime('now', ?))
    ORDER BY p.fetched_at IS NOT NULL, p.fetched_at ASC
    LIMIT ?
  `).all(force ? 1 : 0, `-${PRICE_TTL_MINUTES} minutes`, PRICE_BATCH_LIMIT);
}

// Non-US international listings (e.g. LSE, SIX, XETRA) eligible for Alpha Vantage GLOBAL_QUOTE when force=true.
function nonUsListingsToPrice() {
  return db.prepare(`
    SELECT l.id, l.ticker, l.exchange, l.provider_symbol, l.currency
    FROM cartera_listings l
    JOIN cartera_assets a ON a.id = l.asset_id
    WHERE a.is_active = 1 AND l.is_primary = 1
      AND l.exchange NOT IN (${US_EXCHANGES_SQL}, 'BCBA', 'BYMA')
      AND a.asset_class NOT IN ('crypto', 'cedear')
    ORDER BY l.id ASC
    LIMIT ?
  `).all(PRICE_BATCH_LIMIT);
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

  if (force) {
    const seenIds = new Set(missing.map((l) => l.id));
    for (const intl of nonUsListingsToPrice()) {
      if (!seenIds.has(intl.id)) missing.push(intl);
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
          await sleep(AV_MIN_INTERVAL_MS);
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
    JOIN cartera_listings l ON l.asset_id = a.id AND l.is_primary = 1 AND l.exchange IN (${US_EXCHANGES_SQL})
    WHERE a.is_active = 1 AND a.asset_class IN ('stock', 'etf')
      AND (last_overview IS NULL OR last_overview < datetime('now', ?))
    ORDER BY last_overview IS NOT NULL, last_overview ASC
  `).all(`-${FUNDAMENTALS_TTL_DAYS} days`);
}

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
  const values = STATEMENTS_COLUMNS.map((c) => (metrics ? metrics[c] : null));
  db.prepare(`
    INSERT INTO cartera_fundamentals (asset_id, kind, source, ${STATEMENTS_COLUMNS.join(', ')})
    VALUES (?, 'statements', 'alphavantage', ${STATEMENTS_COLUMNS.map(() => '?').join(', ')})
  `).run(asset.id, ...values);
}

async function runRotation() {
  for (const asset of assetsDueForOverview()) {
    if (budgetLeft() === 0) {
      rotation.warnings.push('Se usó el presupuesto diario de Alpha Vantage; la rotación sigue en las próximas 24 h.');
      return;
    }
    const symbol = asset.provider_symbol || asset.ticker;
    let snapshot;
    try {
      snapshot = overviewToSnapshot(await avCall('OVERVIEW', symbol, getOverview));
      saveOverview(asset, snapshot);
      rotation.updated++;
    } catch (err) {
      if (err instanceof ProviderError && err.status === 429) throw err;
      rotation.warnings.push(`No se pudo actualizar OVERVIEW de ${asset.ticker}.`);
      await sleep(AV_MIN_INTERVAL_MS);
      continue;
    }
    await sleep(AV_MIN_INTERVAL_MS);

    if (asset.asset_class === 'stock' && snapshot && needsStatements(lastSnapshot(asset.id, 'statements'), snapshot.latest_quarter)) {
      if (budgetLeft() < 3) continue;
      try {
        const income = await avCall('INCOME_STATEMENT', symbol, getIncomeStatement);
        await sleep(AV_MIN_INTERVAL_MS);
        const balance = await avCall('BALANCE_SHEET', symbol, getBalanceSheet);
        await sleep(AV_MIN_INTERVAL_MS);
        const cashFlow = await avCall('CASH_FLOW', symbol, getCashFlow);
        await sleep(AV_MIN_INTERVAL_MS);
        saveStatements(asset, statementsToMetrics(income, balance, cashFlow));
      } catch (err) {
        if (err instanceof ProviderError && err.status === 429) throw err;
        rotation.warnings.push(`No se pudieron actualizar los balances de ${asset.ticker}.`);
        await sleep(AV_MIN_INTERVAL_MS);
      }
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

---

## 4. Checks de verificación
```powershell
npm test
# Debe dar todo en verde.
```

---

## 5. Commit
```powershell
git add server/services/carteraCatalog.js server/services/carteraRefresh.js
git commit -m "feat(cartera-c2): T5 servicio de refresco de precios y fundamentales"
```

---

## 6. Hand-off Prompt para T6
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T5 ya está finalizada y commiteada con `feat(cartera-c2): T5 servicio de refresco de precios y fundamentales`.

Ahora implementá la tarea T6 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T6_consultas_precios_fundamentales.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T7.
```

# C2 · Tarea T8: Tests HTTP de precios y fundamentales (`server/routes/carteraMarket.test.js`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `test(cartera-c2): T8 tests HTTP de precios y fundamentales`

---

## 1. Prerrequisitos
- [ ] Tarea T7 commiteada (`feat(cartera-c2): T7 endpoints de refresco y precio manual`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/carteraMarket.test.js` | CREAR |

---

## 3. Instrucciones detalladas

### 3.1 Crear `server/routes/carteraMarket.test.js`
Crear [`server/routes/carteraMarket.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/routes/carteraMarket.test.js) con **exactamente** este contenido (sin llamadas de red, montando los 3 routers de Cartera igual que en `server/index.js` y limpiando los datos al finalizar cada test):

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db } from '../db.js';
import carteraCatalogRouter from './carteraCatalog.js';
import carteraWatchlistsRouter from './carteraWatchlists.js';
import carteraMarketRouter from './carteraMarket.js';

delete process.env.FINNHUB_API_KEY;
delete process.env.ALPHAVANTAGE_API_KEY;

function createTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/cartera/market', carteraMarketRouter);
  app.use('/api/cartera/watchlists', carteraWatchlistsRouter);
  app.use('/api/cartera', carteraCatalogRouter);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(r))
      });
    });
  });
}

async function req(baseUrl, method, path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  return { status: res.status, json: await res.json() };
}

function cleanAll() {
  db.prepare('DELETE FROM cartera_api_calls').run();
  db.prepare('DELETE FROM cartera_fundamentals').run();
  db.prepare('DELETE FROM cartera_prices').run();
  db.prepare('DELETE FROM cartera_watchlist_items').run();
  db.prepare('DELETE FROM cartera_watchlists').run();
  db.prepare('DELETE FROM cartera_listings').run();
  db.prepare('DELETE FROM cartera_assets').run();
  db.prepare('DELETE FROM cartera_categories').run();
}

test('manual price lifecycle: set, read in asset, validate and delete', async () => {
  cleanAll();
  const srv = await createTestServer();
  try {
    const created = await req(srv.baseUrl, 'POST', '/api/cartera/assets', {
      ticker: 'AAPL',
      exchange: 'NASDAQ',
      currency: 'USD',
      name: 'Apple Inc.',
      asset_class: 'stock',
      enrich: false
    });
    assert.equal(created.status, 201);
    const assetId = created.json.data.id;
    const listingId = created.json.data.listings[0].id;

    // Set manual price
    const setRes = await req(srv.baseUrl, 'PUT', `/api/cartera/market/listings/${listingId}/price`, {
      price: 123.45
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.json.data.source, 'manual');
    assert.equal(setRes.json.data.price, 123.45);

    // Read asset and check price + manual_price
    const assetRes = await req(srv.baseUrl, 'GET', `/api/cartera/assets/${assetId}`);
    assert.equal(assetRes.status, 200);
    assert.equal(assetRes.json.data.price.source, 'manual');
    assert.equal(assetRes.json.data.price.price, 123.45);
    assert.ok(assetRes.json.data.manual_price);

    // Validation errors
    const zeroRes = await req(srv.baseUrl, 'PUT', `/api/cartera/market/listings/${listingId}/price`, { price: 0 });
    assert.equal(zeroRes.status, 400);

    const futureRes = await req(srv.baseUrl, 'PUT', `/api/cartera/market/listings/${listingId}/price`, {
      price: 100,
      date: '2999-01-01'
    });
    assert.equal(futureRes.status, 400);

    const notFoundListing = await req(srv.baseUrl, 'PUT', '/api/cartera/market/listings/999999/price', { price: 100 });
    assert.equal(notFoundListing.status, 404);

    // Delete manual price
    const delRes = await req(srv.baseUrl, 'DELETE', `/api/cartera/market/listings/${listingId}/price`);
    assert.equal(delRes.status, 200);

    const delAgain = await req(srv.baseUrl, 'DELETE', `/api/cartera/market/listings/${listingId}/price`);
    assert.equal(delAgain.status, 404);
  } finally {
    cleanAll();
    await srv.close();
  }
});

test('refresh without keys and status endpoint', async () => {
  cleanAll();
  const srv = await createTestServer();
  try {
    await req(srv.baseUrl, 'POST', '/api/cartera/assets', {
      ticker: 'MSFT',
      exchange: 'NASDAQ',
      currency: 'USD',
      name: 'Microsoft Corp.',
      asset_class: 'stock',
      enrich: false
    });

    const refRes = await req(srv.baseUrl, 'POST', '/api/cartera/market/refresh', { force: true });
    assert.equal(refRes.status, 200);
    assert.equal(refRes.json.data.prices.updated, 0);
    assert.equal(refRes.json.data.fundamentals_started, false);
    assert.ok(refRes.json.warnings.some((w) => w.includes('FINNHUB_API_KEY')));
    assert.ok(refRes.json.warnings.some((w) => w.includes('ALPHAVANTAGE_API_KEY')));

    const statusRes = await req(srv.baseUrl, 'GET', '/api/cartera/market/refresh/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.data.running, false);
    assert.equal(statusRes.json.data.alphavantage_budget, 20);
    assert.equal(statusRes.json.data.has_finnhub_key, false);
  } finally {
    cleanAll();
    await srv.close();
  }
});

test('fundamentals and DCF valuation read from database snapshots', async () => {
  cleanAll();
  const srv = await createTestServer();
  try {
    const created = await req(srv.baseUrl, 'POST', '/api/cartera/assets', {
      ticker: 'VRSN',
      exchange: 'NASDAQ',
      currency: 'USD',
      name: 'Verisign Inc.',
      asset_class: 'stock',
      enrich: false
    });
    const assetId = created.json.data.id;
    const listingId = created.json.data.listings[0].id;

    await req(srv.baseUrl, 'PUT', `/api/cartera/market/listings/${listingId}/price`, { price: 100 });

    db.prepare(`
      INSERT INTO cartera_fundamentals (
        asset_id, kind, source, pe_trailing, pe_forward, eps_ttm, shares_outstanding,
        beta, market_cap, analyst_target, target_currency, revenue_growth_yoy, earnings_growth_yoy
      ) VALUES (?, 'overview', 'alphavantage', 25, 22, 5, 10, 1.0, 1000, 150, 'USD', 0.10, 0.12)
    `).run(assetId);

    db.prepare(`
      INSERT INTO cartera_fundamentals (
        asset_id, kind, source, fcf_ttm, roic, ebitda_ttm, total_cash, total_debt, buyback_yield, statements_period
      ) VALUES (?, 'statements', 'alphavantage', 50, 0.2, 80, 100, 200, 0.03, '2026-06-30')
    `).run(assetId);

    const assetRes = await req(srv.baseUrl, 'GET', `/api/cartera/assets/${assetId}`);
    assert.equal(assetRes.status, 200);
    const f = assetRes.json.data.fundamentals;
    assert.ok(f);
    assert.ok(Math.abs(f.upside - 0.5) < 1e-9);
    assert.ok(Math.abs(f.fcf_yield - 0.05) < 1e-9);
    assert.equal(f.roic, 0.2);
    assert.equal(f.net_debt, 100);
    assert.ok(f.valuation);
    assert.ok(f.valuation.blended_fair_value > 0);
    assert.ok(typeof f.valuation.signal === 'string');
  } finally {
    cleanAll();
    await srv.close();
  }
});
```

---

## 4. Checks de verificación
```powershell
npm test
# Debe dar todo en verde con +3 tests de integración HTTP nuevos.
```

---

## 5. Commit
```powershell
git add server/routes/carteraMarket.test.js
git commit -m "test(cartera-c2): T8 tests HTTP de precios y fundamentales"
```

---

## 6. Hand-off Prompt para T9
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T8 ya está finalizada y commiteada con `test(cartera-c2): T8 tests HTTP de precios y fundamentales`.

Ahora implementá la tarea T9 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T9_api_y_formato_frontend.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T10.
```

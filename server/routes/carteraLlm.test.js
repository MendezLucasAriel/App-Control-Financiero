import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import carteraLlmRouter from './carteraLlm.js';
import carteraCatalogRouter from './carteraCatalog.js';
import { setLlmAdapterForTests, resetLlmAdapter } from '../services/llmAdapter.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/cartera/llm', carteraLlmRouter);
app.use('/api/cartera', carteraCatalogRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/cartera`;
});

test.after(async () => {
  resetLlmAdapter();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /api/cartera/llm/analyze/:assetId executes 3-pass analysis and persists suggestion', async () => {
  // Create complete test asset
  const assetInfo = db.prepare(`
    INSERT INTO cartera_assets (name, asset_class, sector, industry, country)
    VALUES ('Acme Tech', 'stock', 'Technology', 'Software', 'US')
  `).run();
  const assetId = Number(assetInfo.lastInsertRowid);

  const listingInfo = db.prepare(`
    INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, is_primary)
    VALUES (?, 'ACME', 'NASDAQ', 'USD', 1)
  `).run(assetId);
  const listingId = Number(listingInfo.lastInsertRowid);

  db.prepare(`
    INSERT INTO cartera_prices (listing_id, price, currency, source, as_of)
    VALUES (?, 150.0, 'USD', 'manual', '2026-10-26')
  `).run(listingId);

  db.prepare(`
    INSERT INTO cartera_fundamentals (
      asset_id, kind, source, pe_forward, beta, shares_outstanding,
      revenue_growth_yoy, earnings_growth_yoy, target_currency
    ) VALUES (?, 'overview', 'yahoo', 22.5, 1.10, 50000000, 0.16, 0.20, 'USD')
  `).run(assetId);

  db.prepare(`
    INSERT INTO cartera_fundamentals (
      asset_id, kind, source, revenue_ttm, fcf_ttm, operating_cashflow_ttm,
      depreciation_ttm, sbc_ttm, book_value_total, nopat_ttm,
      total_debt, total_cash, ebitda_ttm, shares_outstanding, statements_period
    ) VALUES (?, 'statements', 'sec_edgar', 2000000000, 500000000, 600000000, 100000000, 50000000, 1500000000, 400000000, 200000000, 500000000, 550000000, 50000000, '2026-06-30')
  `).run(assetId);

  setLlmAdapterForTests(async (systemPrompt, userPayload, options) => {
    return {
      rawText: `<think>Acme Tech tiene altos margenes de FCF y solida caja neta. Moat confirmado.</think>
{
  "verdict": "BUY",
  "bull_case": "Crecimiento organico solido y foso competitivo defensivo",
  "bear_case": "Posible compresion de multiplos si el sector desacelera",
  "riesgos_ruina": ["Riesgo regulatorio", "Dependencia de proveedores clave", "Riesgo macroeconomico"],
  "parameter_adjustments": {
    "delta_g5y_bps": 50,
    "delta_wacc_bps": -20,
    "cap_years": 10,
    "rationale": "Ampliamos horizonte a 10 anos por amplio foso y caja neta"
  }
}`,
      nativeReasoning: null,
      providerUsed: 'test-driver',
      modelUsed: 'test-model'
    };
  });

  try {
    // 1. Probar ruta de LLM dedicada: POST /api/cartera/llm/analyze/:assetId
    const res1 = await fetch(`${baseUrl}/llm/analyze/${assetId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });

    assert.equal(res1.status, 200);
    const json1 = await res1.json();
    assert.equal(json1.success, true);
    assert.equal(json1.data.ticker, 'ACME');
    assert.equal(json1.data.pass_2_llm_audit.verdict, 'BUY');
    assert.equal(json1.data.pass_2_llm_audit.parameter_adjustments.cap_years, 10);
    assert.ok(json1.data.reasoning_audit.includes('Acme Tech tiene altos margenes'));
    assert.ok(['CONVICTION_BUY', 'GROWTH_HOLD'].includes(json1.data.final_recommendation));

    const suggestionId = json1.data.suggestion_id;
    assert.ok(suggestionId > 0);

    // Verificar persistencia en DB
    const saved = db.prepare('SELECT * FROM cartera_llm_suggestions WHERE id = ?').get(suggestionId);
    assert.ok(saved);
    assert.equal(saved.verdict, 'BUY');
    assert.equal(saved.cap_years, 10);
    assert.equal(saved.delta_g5y_bps, 50);
    assert.equal(saved.status, 'pending');

    // 2. Probar ruta directa catalog: POST /api/cartera/assets/:id/analyze-llm
    const resCatalog = await fetch(`${baseUrl}/assets/${assetId}/analyze-llm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(resCatalog.status, 200);
    const jsonCatalog = await resCatalog.json();
    assert.equal(jsonCatalog.success, true);
    assert.equal(jsonCatalog.data.ticker, 'ACME');

    // 3. Probar GET /api/cartera/llm/suggestions/:assetId
    const resHistory = await fetch(`${baseUrl}/llm/suggestions/${assetId}`);
    assert.equal(resHistory.status, 200);
    const jsonHistory = await resHistory.json();
    assert.equal(jsonHistory.success, true);
    assert.ok(Array.isArray(jsonHistory.data));
    assert.ok(jsonHistory.data.length >= 2);

    // 4. Probar POST /api/cartera/llm/decision (adopt_call)
    const resAdopt = await fetch(`${baseUrl}/llm/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ suggestion_id: suggestionId, action: 'adopt_call' })
    });
    assert.equal(resAdopt.status, 200);
    const jsonAdopt = await resAdopt.json();
    assert.equal(jsonAdopt.data.status, 'accepted');

    const updatedAsset = db.prepare('SELECT my_call FROM cartera_assets WHERE id = ?').get(assetId);
    assert.equal(updatedAsset.my_call, 'BUY');

    // 5. Probar POST /api/cartera/llm/decision (dismiss)
    const resDismiss = await fetch(`${baseUrl}/llm/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ suggestion_id: suggestionId, action: 'dismiss' })
    });
    assert.equal(resDismiss.status, 200);
    const jsonDismiss = await resDismiss.json();
    assert.equal(jsonDismiss.data.status, 'dismissed');

  } finally {
    resetLlmAdapter();
  }
});

test('GET/PUT /api/cartera/llm/framework returns and updates framework configuration', async () => {
  // GET
  const resGet = await fetch(`${baseUrl}/llm/framework`);
  assert.equal(resGet.status, 200);
  const jsonGet = await resGet.json();
  assert.equal(jsonGet.success, true);
  assert.ok(jsonGet.data.framework.principles.length > 0);
  assert.ok(jsonGet.data.config.primary_provider);

  // PUT
  const customFramework = {
    principles: ['Principio personalizado A', 'Principio personalizado B'],
    version: '2.0'
  };

  const resPut = await fetch(`${baseUrl}/llm/framework`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ framework: customFramework })
  });
  assert.equal(resPut.status, 200);
  const jsonPut = await resPut.json();
  assert.equal(jsonPut.success, true);
  assert.equal(jsonPut.data.version, '2.0');

  // Verify updated GET
  const resGetUpdated = await fetch(`${baseUrl}/llm/framework`);
  const jsonGetUpdated = await resGetUpdated.json();
  assert.equal(jsonGetUpdated.data.framework.version, '2.0');
});

test('POST /api/cartera/llm/analyze/:assetId error handling for edge cases', async () => {
  // 1. Invalid ID
  const resInvalid = await fetch(`${baseUrl}/llm/analyze/invalid`, { method: 'POST' });
  assert.equal(resInvalid.status, 400);

  // 2. Not found
  const resNotFound = await fetch(`${baseUrl}/llm/analyze/999999`, { method: 'POST' });
  assert.equal(resNotFound.status, 404);

  // 3. Asset without price or fundamentals
  const emptyAssetInfo = db.prepare("INSERT INTO cartera_assets (name, asset_class) VALUES ('Empty Co', 'stock')").run();
  const emptyAssetId = Number(emptyAssetInfo.lastInsertRowid);
  const resNoPrice = await fetch(`${baseUrl}/llm/analyze/${emptyAssetId}`, { method: 'POST' });
  assert.equal(resNoPrice.status, 400);
});

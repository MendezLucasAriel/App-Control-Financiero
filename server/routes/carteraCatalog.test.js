import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import yahooFinance from 'yahoo-finance2';
import { db, initDatabase } from '../db.js';
import carteraCatalogRouter from './carteraCatalog.js';

initDatabase();

const app = express();
app.use(express.json());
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
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /api/cartera/search enriches results with clean ticker, detected exchange, provider symbol, registered_asset_id, and ISIN detection', async () => {
  const origKey = process.env.FINNHUB_API_KEY;
  const origFetch = globalThis.fetch;
  const origYahooSearch = yahooFinance.search;
  process.env.FINNHUB_API_KEY = 'mock_finnhub_key';

  let testAssetId = null;

  try {
    // Force fallback to Finnhub mock so test stays deterministic without live Yahoo calls
    yahooFinance.search = async () => { throw new Error('Yahoo mocked offline'); };
    // Insert an asset in DB to verify registered_asset_id mapping with specific exchange
    const info = db.prepare(`
      INSERT INTO cartera_assets (name, asset_class)
      VALUES ('Vanguard FTSE All-World', 'etf')
    `).run();
    testAssetId = Number(info.lastInsertRowid);
    db.prepare(`
      INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, provider_symbol, is_primary)
      VALUES (?, 'VWRA', 'LSE', 'USD', 'VWRA.L', 1)
    `).run(testAssetId);

    // Mock fetch to simulate Finnhub /search endpoint while allowing localhost requests through
    globalThis.fetch = async (url, opts) => {
      const urlStr = String(url);
      if (urlStr.startsWith('http://127.0.0.1') || urlStr.startsWith('http://localhost')) {
        return origFetch(url, opts);
      }
      const parsedUrl = new URL(urlStr);
      if (parsedUrl.pathname.includes('/search')) {
        const q = parsedUrl.searchParams.get('q');
        if (q === 'IE00BK5BQT80' || q === 'VWRA') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              count: 2,
              result: [
                {
                  description: 'VANGUARD FTSE ALL-WORLD UCITS ETF',
                  displaySymbol: 'VWRA.L',
                  symbol: 'VWRA.L',
                  type: 'ETP'
                },
                {
                  description: 'APPLE INC',
                  displaySymbol: 'AAPL',
                  symbol: 'AAPL',
                  type: 'Common Stock'
                }
              ]
            })
          };
        }
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    // 1. Search with regular ticker
    const res1 = await fetch(`${baseUrl}/search?q=VWRA`);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.success, true);
    assert.equal(body1.data.length, 2);

    const vwraItem = body1.data.find((item) => item.symbol === 'VWRA.L');
    assert.ok(vwraItem);
    assert.equal(vwraItem.clean_ticker, 'VWRA');
    assert.equal(vwraItem.detected_exchange, 'LSE');
    assert.equal(vwraItem.provider_symbol, 'VWRA.L');
    assert.equal(vwraItem.suggested_asset_class, 'etf');
    assert.equal(vwraItem.registered_asset_id, testAssetId);
    assert.equal(vwraItem.detected_isin, null);

    const aaplItem = body1.data.find((item) => item.symbol === 'AAPL');
    assert.ok(aaplItem);
    assert.equal(aaplItem.clean_ticker, 'AAPL');
    assert.equal(aaplItem.detected_exchange, 'US');
    assert.equal(aaplItem.provider_symbol, 'AAPL');
    assert.equal(aaplItem.suggested_asset_class, 'stock');
    assert.equal(aaplItem.registered_asset_id, null);
    assert.equal(aaplItem.detected_isin, null);

    // 2. Search with valid ISIN
    const res2 = await fetch(`${baseUrl}/search?q=IE00BK5BQT80`);
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.success, true);
    assert.equal(body2.data[0].detected_isin, 'IE00BK5BQT80');

    // 3. Search validation: empty or too long
    const resEmpty = await fetch(`${baseUrl}/search?q=`);
    assert.equal(resEmpty.status, 400);

    const resTooLong = await fetch(`${baseUrl}/search?q=${'A'.repeat(51)}`);
    assert.equal(resTooLong.status, 400);
  } finally {
    yahooFinance.search = origYahooSearch;
    globalThis.fetch = origFetch;
    if (origKey !== undefined) process.env.FINNHUB_API_KEY = origKey;
    else delete process.env.FINNHUB_API_KEY;

    if (testAssetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(testAssetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(testAssetId);
    }
  }
});

test('PUT /api/cartera/listings/:id updates default_account_id with validation', async () => {
  let brokerAccId = null;
  let bankAccId = null;
  let testAssetId = null;
  let testListingId = null;

  try {
    const brokerInfo = db.prepare(`
      INSERT INTO accounts (name, type)
      VALUES ('Broker Test T10', 'broker')
    `).run();
    brokerAccId = Number(brokerInfo.lastInsertRowid);

    const bankInfo = db.prepare(`
      INSERT INTO accounts (name, type)
      VALUES ('Bank Test T10', 'bank')
    `).run();
    bankAccId = Number(bankInfo.lastInsertRowid);

    const assetInfo = db.prepare(`
      INSERT INTO cartera_assets (name, asset_class)
      VALUES ('Activo Test T10', 'stock')
    `).run();
    testAssetId = Number(assetInfo.lastInsertRowid);

    const listingInfo = db.prepare(`
      INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, provider_symbol, is_primary)
      VALUES (?, 'T10', 'BCBA', 'ARS', 'T10.BA', 1)
    `).run(testAssetId);
    testListingId = Number(listingInfo.lastInsertRowid);

    // 1. Update listing with valid broker account
    const res1 = await fetch(`${baseUrl}/listings/${testListingId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default_account_id: brokerAccId })
    });
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.success, true);
    assert.equal(body1.data.default_account_id, brokerAccId);

    // 2. Verify listing default_account_id via GET asset
    const resGet = await fetch(`${baseUrl}/assets/${testAssetId}`);
    assert.equal(resGet.status, 200);
    const bodyGet = await resGet.json();
    assert.equal(bodyGet.success, true);
    assert.equal(bodyGet.data.listings[0].default_account_id, brokerAccId);

    // 3. Reset listing to null (Free / unlocked)
    const resReset = await fetch(`${baseUrl}/listings/${testListingId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default_account_id: null })
    });
    assert.equal(resReset.status, 200);
    const bodyReset = await resReset.json();
    assert.equal(bodyReset.success, true);
    assert.equal(bodyReset.data.default_account_id, null);

    // 4. Update with nonexistent account -> 400
    const resNonExistent = await fetch(`${baseUrl}/listings/${testListingId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default_account_id: 999999 })
    });
    assert.equal(resNonExistent.status, 400);

    // 5. Update with non-broker account (bank) -> 400
    const resBank = await fetch(`${baseUrl}/listings/${testListingId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default_account_id: bankAccId })
    });
    assert.equal(resBank.status, 400);

    // 6. Update nonexistent listing -> 404
    const res404 = await fetch(`${baseUrl}/listings/999999`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default_account_id: null })
    });
    assert.equal(res404.status, 404);
  } finally {
    if (testListingId) {
      db.prepare('DELETE FROM cartera_listings WHERE id = ?').run(testListingId);
    }
    if (testAssetId) {
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(testAssetId);
    }
    if (brokerAccId) {
      db.prepare('DELETE FROM accounts WHERE id = ?').run(brokerAccId);
    }
    if (bankAccId) {
      db.prepare('DELETE FROM accounts WHERE id = ?').run(bankAccId);
    }
  }
});

test('POST /api/cartera/assets accepts and validates default_account_id', async () => {
  let brokerAccId = null;
  let bankAccId = null;
  let testAssetId = null;

  try {
    const brokerInfo = db.prepare(`
      INSERT INTO accounts (name, type)
      VALUES ('Broker Test T11', 'broker')
    `).run();
    brokerAccId = Number(brokerInfo.lastInsertRowid);

    const bankInfo = db.prepare(`
      INSERT INTO accounts (name, type)
      VALUES ('Bank Test T11', 'bank')
    `).run();
    bankAccId = Number(bankInfo.lastInsertRowid);

    // 1. Valid broker account -> 201
    const res1 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'T11OK',
        name: 'Activo Test T11 OK',
        asset_class: 'stock',
        exchange: 'BCBA',
        currency: 'ARS',
        default_account_id: brokerAccId
      })
    });
    assert.equal(res1.status, 201);
    const body1 = await res1.json();
    assert.equal(body1.success, true);
    assert.ok(body1.data);
    testAssetId = body1.data.id;
    assert.equal(body1.data.listings[0].default_account_id, brokerAccId);

    // 2. Bank account (invalid type) -> 400
    const resBank = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'T11BANK',
        name: 'Activo Test T11 Bank',
        asset_class: 'stock',
        exchange: 'BCBA',
        currency: 'ARS',
        default_account_id: bankAccId
      })
    });
    assert.equal(resBank.status, 400);
    const bodyBank = await resBank.json();
    assert.equal(bodyBank.success, false);
    assert.equal(bodyBank.error, 'Elegí una cuenta activa de tipo Broker o Exchange.');

    // 3. Nonexistent account -> 400
    const resNonExistent = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'T11NOACC',
        name: 'Activo Test T11 No Acc',
        asset_class: 'stock',
        exchange: 'BCBA',
        currency: 'ARS',
        default_account_id: 999999
      })
    });
    assert.equal(resNonExistent.status, 400);
    const bodyNonExistent = await resNonExistent.json();
    assert.equal(bodyNonExistent.success, false);
    assert.equal(bodyNonExistent.error, 'La cuenta asignada no existe o no está activa.');
  } finally {
    if (testAssetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(testAssetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(testAssetId);
    }
    if (brokerAccId) {
      db.prepare('DELETE FROM accounts WHERE id = ?').run(brokerAccId);
    }
    if (bankAccId) {
      db.prepare('DELETE FROM accounts WHERE id = ?').run(bankAccId);
    }
  }
});

test('POST /api/cartera/assets enriches with Yahoo Finance profile and PUT updates multi-source descriptions', async () => {
  const origSummary = yahooFinance.quoteSummary;
  let assetId = null;

  try {
    yahooFinance.quoteSummary = async (sym) => {
      if (sym === 'YHOOTEST') {
        return {
          assetProfile: {
            longBusinessSummary: 'Empresa de prueba para perfil de Yahoo.',
            sector: 'Technology',
            industry: 'Software'
          }
        };
      }
      return null;
    };

    const res = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'YHOOTEST',
        exchange: 'BCBA',
        currency: 'ARS',
        name: 'Yahoo Test Corp',
        asset_class: 'stock',
        enrich: true
      })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assetId = body.data.id;
    assert.equal(body.data.description_yahoo, 'Empresa de prueba para perfil de Yahoo.');
    assert.equal(body.data.description, 'Empresa de prueba para perfil de Yahoo.');
    assert.equal(body.data.sector, 'Technology');
    assert.equal(body.data.industry, 'Software');

    // Update with PUT /assets/:id including description_alphavantage and custom description
    const putRes = await fetch(`${baseUrl}/assets/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description: 'Mi síntesis manual personalizada.',
        description_alphavantage: 'Descripción proveniente de Alpha Vantage.'
      })
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.success, true);
    assert.equal(putBody.data.description, 'Mi síntesis manual personalizada.');
    assert.equal(putBody.data.description_yahoo, 'Empresa de prueba para perfil de Yahoo.');
    assert.equal(putBody.data.description_alphavantage, 'Descripción proveniente de Alpha Vantage.');
  } finally {
    yahooFinance.quoteSummary = origSummary;
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
  }
});



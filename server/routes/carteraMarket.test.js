import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import yahooFinance from 'yahoo-finance2';
import { db } from '../db.js';
import { getMarketDb } from '../marketDb.js';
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

function getTestMarketDb() {
  const mdb = getMarketDb();
  try { mdb.exec('PRAGMA busy_timeout = 5000;'); } catch {}
  return mdb;
}

function cleanAll() {
  db.prepare("DELETE FROM cartera_api_calls WHERE symbol IN ('AAPL', 'MSFT', 'VRSN')").run();
  db.prepare("DELETE FROM cartera_fundamentals WHERE asset_id IN (SELECT asset_id FROM cartera_listings WHERE ticker IN ('AAPL', 'MSFT', 'VRSN'))").run();
  db.prepare("DELETE FROM cartera_prices WHERE listing_id IN (SELECT id FROM cartera_listings WHERE ticker IN ('AAPL', 'MSFT', 'VRSN'))").run();
  db.prepare("DELETE FROM cartera_assets WHERE id IN (SELECT asset_id FROM cartera_listings WHERE ticker IN ('AAPL', 'MSFT', 'VRSN'))").run();
  db.prepare("DELETE FROM cartera_listings WHERE ticker IN ('AAPL', 'MSFT', 'VRSN')").run();
  try {
    const mdb = getTestMarketDb();
    mdb.prepare("DELETE FROM cartera_api_queue WHERE symbol IN ('AAPL', 'MSFT', 'VRSN')").run();
    mdb.prepare("DELETE FROM raw_api_responses WHERE symbol IN ('AAPL', 'MSFT', 'VRSN')").run();
  } catch {
    // Ignore if table not yet initialized
  }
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
    assert.equal(statusRes.json.data.alphavantage_budget, 25);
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

test('queue status endpoint returns 200 with queue metrics', async () => {
  const srv = await createTestServer();
  try {
    const res = await req(srv.baseUrl, 'GET', '/api/cartera/market/queue/status');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    const data = res.json.data;
    assert.ok(data);
    assert.equal(typeof data.pendingCount, 'number');
    assert.equal(typeof data.processingCount, 'number');
    assert.equal(typeof data.completedToday, 'number');
    assert.equal(typeof data.callsLast24h, 'number');
    assert.equal(typeof data.callsToday, 'number');
    assert.ok(Array.isArray(data.pendingTasks));
    assert.equal(typeof data.dailyBudget, 'number');
    assert.equal(typeof data.isPaused, 'boolean');
  } finally {
    await srv.close();
  }
});

test('queue retry endpoint returns 200 with queueStatus and success message', async () => {
  const srv = await createTestServer();
  try {
    const res = await req(srv.baseUrl, 'POST', '/api/cartera/market/queue/retry');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.data.message, 'Procesamiento de cola iniciado.');
    assert.ok(res.json.data.queueStatus);
    assert.equal(typeof res.json.data.queueStatus.pendingCount, 'number');
    assert.equal(typeof res.json.data.queueStatus.callsToday, 'number');
    assert.ok(Array.isArray(res.json.data.queueStatus.pendingTasks));
  } finally {
    await srv.close();
  }
});

test('deep-dive endpoint validates asset existence and updates profile', async () => {
  cleanAll();
  const srv = await createTestServer();
  const origSummary = yahooFinance.quoteSummary;

  try {
    // 404 for non-existent asset
    const notFoundRes = await req(srv.baseUrl, 'POST', '/api/cartera/market/assets/999999/deep-dive');
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.json.success, false);

    // 400 for asset without ticker
    const noTickerAsset = db.prepare("INSERT INTO cartera_assets (name, asset_class) VALUES ('Sin Ticker', 'stock')").run();
    const noTickerRes = await req(srv.baseUrl, 'POST', `/api/cartera/market/assets/${noTickerAsset.lastInsertRowid}/deep-dive`);
    assert.equal(noTickerRes.status, 400);
    assert.equal(noTickerRes.json.success, false);
    db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(noTickerAsset.lastInsertRowid);

    // Mock Yahoo quoteSummary for qualitative description
    yahooFinance.quoteSummary = async (sym) => {
      if (sym === 'AAPL') {
        return {
          assetProfile: {
            longBusinessSummary: 'Apple Inc. designs, manufactures, and markets smartphones and personal computers.',
            sector: 'Technology'
          }
        };
      }
      return null;
    };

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

    const ddRes = await req(srv.baseUrl, 'POST', `/api/cartera/market/assets/${assetId}/deep-dive`);
    assert.equal(ddRes.status, 200);
    assert.equal(ddRes.json.success, true);
    assert.equal(ddRes.json.data.assetId, assetId);
    assert.equal(ddRes.json.data.descriptionUpdated, true);
    assert.ok(ddRes.json.data.queueStatus);
    getTestMarketDb().prepare("UPDATE cartera_api_queue SET status = 'completed' WHERE symbol = 'AAPL'").run();

    // Verify description and description_yahoo updated in database
    const row = db.prepare('SELECT description, description_yahoo, description_alphavantage FROM cartera_assets WHERE id = ?').get(assetId);
    assert.equal(row.description, 'Apple Inc. designs, manufactures, and markets smartphones and personal computers.');
    assert.equal(row.description_yahoo, 'Apple Inc. designs, manufactures, and markets smartphones and personal computers.');

    // Simulate Alpha Vantage overview arrival and test synchronization
    db.prepare(`
      INSERT INTO cartera_fundamentals (asset_id, kind, source, description, fetched_at)
      VALUES (?, 'overview', 'alphavantage', 'Apple Overview from Alpha Vantage.', datetime('now'))
    `).run(assetId);

    const ddRes2 = await req(srv.baseUrl, 'POST', `/api/cartera/market/assets/${assetId}/deep-dive`);
    assert.equal(ddRes2.status, 200);

    const rowAfter = db.prepare('SELECT description_alphavantage FROM cartera_assets WHERE id = ?').get(assetId);
    assert.equal(rowAfter.description_alphavantage, 'Apple Overview from Alpha Vantage.');

    // Test backfill-profiles endpoint
    const backfillRes = await req(srv.baseUrl, 'POST', '/api/cartera/market/backfill-profiles');
    assert.equal(backfillRes.status, 200);
    assert.equal(backfillRes.json.success, true);
    assert.equal(typeof backfillRes.json.data.updatedCount, 'number');
  } finally {
    yahooFinance.quoteSummary = origSummary;
    cleanAll();
    await srv.close();
  }
});

test('deep-dive endpoint respects 7-day cache and recalculates DCF from raw payloads', async () => {
  cleanAll();
  const srv = await createTestServer();
  const origSummary = yahooFinance.quoteSummary;

  try {
    yahooFinance.quoteSummary = async () => null;

    const created = await req(srv.baseUrl, 'POST', '/api/cartera/assets', {
      ticker: 'MSFT',
      exchange: 'NASDAQ',
      currency: 'USD',
      name: 'Microsoft Corporation',
      asset_class: 'stock',
      enrich: false
    });
    assert.equal(created.status, 201);
    const assetId = created.json.data.id;
    const listingId = created.json.data.listings[0].id;

    // Set a price for valuation
    await req(srv.baseUrl, 'PUT', `/api/cartera/market/listings/${listingId}/price`, { price: 400 });

    const marketDb = getTestMarketDb();

    // Mark all 4 deep dive endpoints as completed 2 days ago in cartera_api_queue
    const endpoints = ['OVERVIEW', 'INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW'];
    for (const ep of endpoints) {
      marketDb.prepare(`
        INSERT INTO cartera_api_queue (provider, endpoint, symbol, priority, status, executed_at)
        VALUES ('alphavantage', ?, 'MSFT', 10, 'completed', datetime('now', '-2 days'))
      `).run(ep);
    }

    // Insert raw responses for statements so DCF can be recalculated
    marketDb.prepare(`
      INSERT INTO raw_api_responses (provider, endpoint, symbol, payload_json, fetched_at)
      VALUES ('alphavantage', 'INCOME_STATEMENT', 'MSFT', ?, datetime('now', '-2 days'))
    `).run(JSON.stringify({
      quarterlyReports: [
        { fiscalDateEnding: '2025-06-30', totalRevenue: '64000000000', ebitda: '30000000000', netIncome: '22000000000', incomeTaxExpense: '4000000000', incomeBeforeTax: '26000000000' },
        { fiscalDateEnding: '2025-03-31', totalRevenue: '61000000000', ebitda: '29000000000', netIncome: '21000000000', incomeTaxExpense: '4000000000', incomeBeforeTax: '25000000000' },
        { fiscalDateEnding: '2024-12-31', totalRevenue: '62000000000', ebitda: '31000000000', netIncome: '23000000000', incomeTaxExpense: '4000000000', incomeBeforeTax: '27000000000' },
        { fiscalDateEnding: '2024-09-30', totalRevenue: '58000000000', ebitda: '28000000000', netIncome: '20000000000', incomeTaxExpense: '4000000000', incomeBeforeTax: '24000000000' }
      ]
    }));

    marketDb.prepare(`
      INSERT INTO raw_api_responses (provider, endpoint, symbol, payload_json, fetched_at)
      VALUES ('alphavantage', 'BALANCE_SHEET', 'MSFT', ?, datetime('now', '-2 days'))
    `).run(JSON.stringify({
      quarterlyReports: [
        { fiscalDateEnding: '2025-06-30', totalAssets: '500000000000', totalLiabilities: '250000000000', totalShareholderEquity: '250000000000', cashAndCashEquivalentsAtCarryingValue: '80000000000', shortTermInvestments: '20000000000', shortTermDebt: '10000000000', longTermDebt: '60000000000', commonStockSharesOutstanding: '7400000000' }
      ]
    }));

    marketDb.prepare(`
      INSERT INTO raw_api_responses (provider, endpoint, symbol, payload_json, fetched_at)
      VALUES ('alphavantage', 'CASH_FLOW', 'MSFT', ?, datetime('now', '-2 days'))
    `).run(JSON.stringify({
      quarterlyReports: [
        { fiscalDateEnding: '2025-06-30', operatingCashflow: '30000000000', capitalExpenditures: '9000000000', paymentsForRepurchaseOfCommonStock: '5000000000' },
        { fiscalDateEnding: '2025-03-31', operatingCashflow: '28000000000', capitalExpenditures: '8000000000', paymentsForRepurchaseOfCommonStock: '5000000000' },
        { fiscalDateEnding: '2024-12-31', operatingCashflow: '27000000000', capitalExpenditures: '9000000000', paymentsForRepurchaseOfCommonStock: '5000000000' },
        { fiscalDateEnding: '2024-09-30', operatingCashflow: '25000000000', capitalExpenditures: '9000000000', paymentsForRepurchaseOfCommonStock: '5000000000' }
      ]
    }));

    // Call deep-dive
    const res = await req(srv.baseUrl, 'POST', `/api/cartera/market/assets/${assetId}/deep-dive`);
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.data.cached, true);
    assert.equal(res.json.data.enqueued, 0);
    assert.ok(res.json.data.message.includes('reciente'));

    // Verify statements were recalculated and stored in cartera_fundamentals
    const stmts = db.prepare("SELECT * FROM cartera_fundamentals WHERE asset_id = ? AND kind = 'statements'").get(assetId);
    assert.ok(stmts);
    assert.equal(stmts.source, 'alphavantage');
    assert.equal(stmts.statements_period, '2025-06-30');
    assert.equal(stmts.fcf_ttm, 75000000000); // 110B - 35B
  } finally {
    yahooFinance.quoteSummary = origSummary;
    cleanAll();
    await srv.close();
  }
});


import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import { getMarketDb, upsertMarketPriceHistory } from '../marketDb.js';
import { todayISO } from '../utils/validation.js';
import accountsRouter from './accounts.js';
import carteraTradesRouter from './carteraTrades.js';
import carteraCatalogRouter from './carteraCatalog.js';
import carteraMarketRouter from './carteraMarket.js';
import carteraPortfolioRouter from './carteraPortfolio.js';
import carteraCustodyRouter from './carteraCustody.js';
import settingsRouter from './settings.js';

delete process.env.FINNHUB_API_KEY;
delete process.env.ALPHAVANTAGE_API_KEY;

initDatabase();

let server;
let baseUrl;

async function req(method, path, body, retries = 10) {
  let finalBody = body;
  if (method === 'POST' && path.includes('/cartera/trades') && body && typeof body === 'object') {
    finalBody = {
      time: null,
      notes: null,
      fee: 0,
      ...body
    };
  }
  const options = {
    method,
    headers: {}
  };
  if (finalBody !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(finalBody);
  }
  const res = await fetch(`${baseUrl}${path}`, options);
  let data = null;
  try {
    data = await res.json();
  } catch {
    // response has no JSON body
  }
  if (data?.error === 'database is locked' && retries > 0) {
    await new Promise((resolve) => setTimeout(resolve, 80));
    return req(method, path, body, retries - 1);
  }
  return { status: res.status, data };
}

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/accounts', accountsRouter);
  app.use('/api/cartera/market', carteraMarketRouter);
  app.use('/api/cartera/portfolio', carteraPortfolioRouter);
  app.use('/api/cartera/custody', carteraCustodyRouter);
  app.use('/api/cartera', carteraTradesRouter);
  app.use('/api/cartera', carteraCatalogRouter);
  app.use('/api/settings', settingsRouter);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('GET /api/cartera/portfolio: resumen, cotizaciones, cash_by_account, DCA y precios faltantes', async () => {
  let accountId;
  let assetId;
  let listingId;
  let tradeId;
  let fxRateId;
  const hoy = todayISO();

  try {
    // 1. Cuenta broker "ZZ Broker" con saldo inicial 1000 USD
    const accRes = await req('POST', '/accounts', {
      name: `ZZ Broker ${Date.now()}`,
      type: 'broker',
      opening_balances: [{ currency: 'USD', amount: 1000 }]
    });
    assert.equal(accRes.status, 200, JSON.stringify(accRes.data));
    accountId = accRes.data.data.id;

    // Activo manual ZZP1
    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'ZZP1',
      name: 'ZZP1 Asset',
      asset_class: 'stock',
      currency: 'USD',
      enrich: false
    });
    assert.equal(assetRes.status, 201, JSON.stringify(assetRes.data));
    assetId = assetRes.data.data.id;
    listingId = assetRes.data.data.listings[0].id;

    // Precio manual 150
    const priceRes = await req('PUT', `/cartera/market/listings/${listingId}/price`, {
      price: 150,
      date: hoy
    });
    assert.equal(priceRes.status, 200, JSON.stringify(priceRes.data));

    // Compra '2' a 100 sin comisión
    const tradeRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'buy',
      quantity: '2',
      price: 100,
      fee: 0,
      date: hoy
    });
    assert.equal(tradeRes.status, 201, JSON.stringify(tradeRes.data));
    tradeId = tradeRes.data.data.id;

    // Caso 1: GET /api/cartera/portfolio?base=USD&rate_type=cripto
    const p1 = await req('GET', '/cartera/portfolio?base=USD&rate_type=cripto');
    assert.equal(p1.status, 200, JSON.stringify(p1.data));
    assert.equal(p1.data.success, true);

    const row1 = p1.data.data.rows.find((r) => r.asset_id === assetId);
    assert.ok(row1, 'Row for ZZP1 should exist');
    assert.equal(row1.quantity, '2');
    assert.equal(row1.value_base, 300);
    assert.equal(row1.cost_base, 200);
    assert.equal(row1.unrealized_pnl_base, 100);
    close(row1.avg_price_base, 100);
    assert.equal(row1.positions[0].buy_count, 1);
    assert.equal(row1.positions[0].min_buy_price, 100);
    assert.equal(row1.positions[0].max_buy_price, 100);

    // cash_by_account includes our broker with 800 cash + 300 positions = 1100
    const accEntry = p1.data.data.cash_by_account.find((a) => a.account_id === accountId);
    assert.ok(accEntry, 'cash_by_account should include ZZ Broker');
    close(accEntry.USD, 800);
    close(accEntry.cash_base, 800);
    close(accEntry.positions_base, 300);
    close(accEntry.account_total_base, 1100);
    close(row1.positions[0].weight_account, 300 / 1100);

    // summary.cash.USD incluye los 800 de la cuenta (1000 - 200)
    assert.ok(p1.data.data.summary.cash.USD >= 800);
    const summary = p1.data.data.summary;
    close(summary.total_value, summary.positions_value + summary.cash_base);
    close(row1.weight, 300 / summary.total_value);

    // Caso 2: ARS sin cotización Cripto cargada
    db.prepare("DELETE FROM fx_rates WHERE rate_type = 'cripto'").run();
    const p2 = await req('GET', '/cartera/portfolio?base=ARS&rate_type=cripto');
    assert.equal(p2.status, 200, JSON.stringify(p2.data));
    const row2 = p2.data.data.rows.find((r) => r.asset_id === assetId);
    assert.ok(row2);
    assert.equal(row2.value_base, null);
    assert.ok(p2.data.warnings.some((w) => /cotización/i.test(w)));

    // Caso 3: ARS con cotización cripto: 1000 ARS/USD
    const fxRes = await req('POST', '/accounts/fx-rates', {
      date: hoy,
      rate_type: 'cripto',
      ars_per_usd: 1000
    });
    assert.equal(fxRes.status, 200, JSON.stringify(fxRes.data));
    fxRateId = fxRes.data.data.id;

    const p3 = await req('GET', '/cartera/portfolio?base=ARS&rate_type=cripto');
    assert.equal(p3.status, 200, JSON.stringify(p3.data));
    const row3 = p3.data.data.rows.find((r) => r.asset_id === assetId);
    assert.ok(row3);
    assert.equal(row3.value_base, 300000); // 300 USD * 1000
    assert.equal(p3.data.data.summary.rate.ars_per_usd, 1000);

    // Borrar la cotización
    if (fxRateId) {
      await req('DELETE', `/accounts/fx-rates/${fxRateId}`);
      fxRateId = null;
    }

    // Caso 4: Sin precio: borrar el precio manual
    const delPriceRes = await req('DELETE', `/cartera/market/listings/${listingId}/price`);
    assert.equal(delPriceRes.status, 200, JSON.stringify(delPriceRes.data));

    const p4 = await req('GET', '/cartera/portfolio?base=USD&rate_type=cripto');
    assert.equal(p4.status, 200, JSON.stringify(p4.data));
    const row4 = p4.data.data.rows.find((r) => r.asset_id === assetId);
    assert.ok(row4);
    assert.equal(row4.price_missing, true);
    assert.equal(row4.value_base, 200); // a costo
    assert.ok(p4.data.warnings.some((w) => /a costo/i.test(w)));
  } finally {
    if (tradeId) {
      try { await req('DELETE', `/cartera/trades/${tradeId}`); } catch {}
    }
    if (listingId) {
      try { await req('DELETE', `/cartera/market/listings/${listingId}/price`); } catch {}
    }
    if (assetId) {
      try { await req('DELETE', `/cartera/assets/${assetId}`); } catch {}
    }
    if (fxRateId) {
      try { await req('DELETE', `/accounts/fx-rates/${fxRateId}`); } catch {}
    }
    if (accountId) {
      try { await req('DELETE', `/accounts/${accountId}`); } catch {}
    }
    try { db.prepare("DELETE FROM fx_rates WHERE rate_type = 'cripto'").run(); } catch {}
  }
});

test('GET /api/cartera/portfolio/performance: serie TWR diaria, benchmark, granularidad, top holdings y cash breakdown', async () => {
  let accountId;
  let assetId;
  let listingId;
  let tradeId;
  const ticker = `ZZPERF${Date.now().toString().slice(-4)}`;
  const hoy = todayISO();

  // Pick a date 10 days ago
  const [y, m, d] = hoy.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 10);
  const tenDaysAgo = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  const midDt = new Date(dt);
  midDt.setUTCDate(midDt.getUTCDate() + 5);
  const fiveDaysAgo = `${midDt.getUTCFullYear()}-${String(midDt.getUTCMonth() + 1).padStart(2, '0')}-${String(midDt.getUTCDate()).padStart(2, '0')}`;

  try {
    const accRes = await req('POST', '/accounts', {
      name: `ZZ Perf Broker ${Date.now()}`,
      type: 'broker',
      opening_balances: [{ currency: 'USD', amount: 1000 }]
    });
    assert.equal(accRes.status, 200, JSON.stringify(accRes.data));
    accountId = accRes.data.data.id;

    // Backdate opening movement so it aligns with tenDaysAgo
    db.prepare(`UPDATE account_movements SET date = ? WHERE account_id = ? AND kind = 'opening'`).run(tenDaysAgo, accountId);

    const assetRes = await req('POST', '/cartera/assets', {
      ticker,
      name: 'Perf Test Asset',
      asset_class: 'stock',
      currency: 'USD',
      enrich: false
    });
    assert.equal(assetRes.status, 201, JSON.stringify(assetRes.data));
    assetId = assetRes.data.data.id;
    listingId = assetRes.data.data.listings[0].id;

    // Seed historical closes in market_fundamentals.db (isolated from finanzas.db)
    upsertMarketPriceHistory(ticker, [
      { date: tenDaysAgo, close: 100, currency: 'USD' },
      { date: fiveDaysAgo, close: 110, currency: 'USD' },
      { date: hoy, close: 120, currency: 'USD' }
    ], 'yahoo');

    upsertMarketPriceHistory('^GSPC', [
      { date: tenDaysAgo, close: 5000, currency: 'USD' },
      { date: fiveDaysAgo, close: 5100, currency: 'USD' },
      { date: hoy, close: 5250, currency: 'USD' }
    ], 'yahoo');

    // Manual latest price = 120
    await req('PUT', `/cartera/market/listings/${listingId}/price`, { price: 120, date: hoy });

    // Buy 5 shares @ 100 on tenDaysAgo
    const trRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'buy',
      quantity: '5',
      price: 100,
      fee: 0,
      date: tenDaysAgo
    });
    assert.equal(trRes.status, 201, JSON.stringify(trRes.data));
    tradeId = trRes.data.data.id;

    const perfRes = await req('GET', '/cartera/portfolio/performance?base=USD&range=1m&granularity=daily&benchmark=SP500');
    assert.equal(perfRes.status, 200, JSON.stringify(perfRes.data));
    assert.equal(perfRes.data.success, true);

    const data = perfRes.data.data;
    assert.equal(data.range, '1m');
    assert.equal(data.effective_granularity, 'daily');
    assert.equal(data.benchmark.id, 'SP500');
    assert.ok(data.series.length >= 10);
    assert.ok(data.metrics.twr_pct > 0, `Expected positive TWR, got ${data.metrics.twr_pct}`);
    assert.ok(Math.abs(data.metrics.benchmark_pct - 5.0) < 0.01, `Expected +5% benchmark, got ${data.metrics.benchmark_pct}`);
    assert.ok(data.top_holdings.some((h) => h.ticker === ticker));
    assert.ok(data.cash_breakdown.total_cash_base >= 500);

    // Weekly downsampling preserves exact final TWR
    const weeklyRes = await req('GET', '/cartera/portfolio/performance?base=USD&range=1m&granularity=weekly&benchmark=SP500');
    assert.equal(weeklyRes.status, 200);
    assert.equal(weeklyRes.data.data.effective_granularity, 'weekly');
    close(weeklyRes.data.data.metrics.twr_pct, data.metrics.twr_pct);

    // Drawdown payload, peak_mode, min_dd_pct and extended range DTD
    assert.ok(data.drawdown, 'Response must include drawdown object');
    assert.equal(data.drawdown.peak_mode, 'window');
    assert.equal(data.drawdown.min_dd_pct, 2);
    assert.equal(typeof data.series[0].dd_pct, 'number');

    const ddRes = await req('GET', '/cartera/portfolio/performance?base=USD&range=DTD&peak_mode=all_time&min_dd_pct=5&benchmark=SP500');
    assert.equal(ddRes.status, 200);
    assert.equal(ddRes.data.data.range, 'DTD');
    assert.equal(ddRes.data.data.drawdown.peak_mode, 'all_time');
    assert.equal(ddRes.data.data.drawdown.min_dd_pct, 5);
    assert.ok(Array.isArray(ddRes.data.data.drawdown.episodes));
    assert.equal(typeof ddRes.data.data.drawdown.kpis.pct_days_underwater, 'number');
  } finally {
    if (tradeId) {
      try { await req('DELETE', `/cartera/trades/${tradeId}`); } catch {}
    }
    if (listingId) {
      try { await req('DELETE', `/cartera/market/listings/${listingId}/price`); } catch {}
    }
    if (assetId) {
      try { await req('DELETE', `/cartera/assets/${assetId}`); } catch {}
    }
    if (accountId) {
      try { await req('DELETE', `/accounts/${accountId}`); } catch {}
    }
    try {
      getMarketDb().prepare('DELETE FROM market_price_history WHERE symbol IN (?, ?)').run(ticker, '^GSPC');
    } catch {}
  }
});

test('E9-B1: GET /correlations, CRUD /correlation-sets y backup v1.13', async () => {
  const t1 = `CORRA${Date.now().toString().slice(-4)}`;
  const t2 = `CORRB${Date.now().toString().slice(-4)}`;
  let a1 = null;
  let a2 = null;
  let setId = null;

  try {
    const r1 = await req('POST', '/cartera/assets', {
      ticker: t1,
      name: 'Corr Asset A',
      asset_class: 'stock',
      currency: 'USD',
      enrich: false
    });
    const r2 = await req('POST', '/cartera/assets', {
      ticker: t2,
      name: 'Corr Asset B',
      asset_class: 'etf',
      currency: 'USD',
      enrich: false
    });
    assert.equal(r1.status, 201);
    assert.equal(r2.status, 201);
    a1 = r1.data.data.id;
    a2 = r2.data.data.id;

    // Seed 20 weekly points over the last ~150 days for t1 and t2
    const pts1 = [];
    const pts2 = [];
    const today = new Date();
    for (let i = 160; i >= 0; i -= 1) {
      const dt = new Date(today.getTime() - i * 86400000);
      const dow = dt.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      const iso = dt.toISOString().slice(0, 10);
      const wave = Math.sin(i * 0.25);
      pts1.push({ date: iso, close: Number((100 + wave * 10 + (160 - i) * 0.05).toFixed(4)), currency: 'USD' });
      pts2.push({ date: iso, close: Number((200 + wave * 20 + (160 - i) * 0.08).toFixed(4)), currency: 'USD' });
    }
    upsertMarketPriceHistory(t1, pts1, 'yahoo');
    upsertMarketPriceHistory(t2, pts2, 'yahoo');

    // Validation: < 2 assets -> 400
    const badRes = await req('POST', '/cartera/portfolio/correlation-sets', {
      name: 'Solo uno',
      asset_ids: [a1]
    });
    assert.equal(badRes.status, 400);

    // Create saved correlation set -> 201
    const setName = `Mi Radar ${Date.now()}`;
    const createRes = await req('POST', '/cartera/portfolio/correlation-sets', {
      name: setName,
      asset_ids: [a1, a2],
      include_benchmark: false,
      default_window: '6m',
      default_frequency: 'weekly'
    });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.data));
    setId = createRes.data.data.id;
    assert.equal(typeof setId, 'number');
    assert.deepEqual(createRes.data.data.asset_ids, [a1, a2]);
    assert.equal(createRes.data.data.include_benchmark, false);

    // Duplicate name -> 409
    const dupRes = await req('POST', '/cartera/portfolio/correlation-sets', {
      name: setName,
      asset_ids: [a1, a2]
    });
    assert.equal(dupRes.status, 409);

    // List sets -> contains created set
    const listRes = await req('GET', '/cartera/portfolio/correlation-sets');
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.data.some((s) => s.id === setId));

    // Update set -> 200
    const updRes = await req('PUT', `/cartera/portfolio/correlation-sets/${setId}`, {
      name: `${setName} Editado`,
      default_window: '1a',
      default_frequency: 'monthly',
      include_benchmark: true
    });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.data.data.default_window, '1a');
    assert.equal(updRes.data.data.default_frequency, 'monthly');
    assert.equal(updRes.data.data.include_benchmark, true);

    // Update nonexistent -> 404
    const notFoundUpd = await req('PUT', '/cartera/portfolio/correlation-sets/999999', {
      name: 'No existe',
      asset_ids: [a1, a2]
    });
    assert.equal(notFoundUpd.status, 404);

    // GET /correlations using set_id (0 external network calls)
    const corrRes = await req('GET', `/cartera/portfolio/correlations?mode=assets&set_id=${setId}&window=6m&frequency=monthly&include_benchmark=0`);
    assert.equal(corrRes.status, 200, JSON.stringify(corrRes.data));
    const cdata = corrRes.data.data;
    assert.equal(cdata.mode, 'assets');
    assert.equal(cdata.window, '6m');
    assert.equal(cdata.monthly_allowed, false);
    assert.equal(cdata.frequency, 'weekly'); // fallback from disallowed monthly in 6m
    assert.equal(cdata.entities.length, 2);
    assert.equal(cdata.matrix.length, 2);
    assert.ok(cdata.matrix[0][1].r > 0.9, `Expected high positive r, got ${cdata.matrix[0][1].r}`);
    assert.equal(cdata.top_correlated.length, 1);

    // Backup v1.13 includes cartera_correlation_sets
    const backupRes = await req('GET', '/settings/backup');
    assert.equal(backupRes.status, 200);
    assert.equal(backupRes.data.version, '1.13');
    assert.ok(Array.isArray(backupRes.data.cartera_correlation_sets));
    assert.ok(backupRes.data.cartera_correlation_sets.some((s) => s.id === setId));

    // Delete set -> 200, second delete -> 404
    const delRes = await req('DELETE', `/cartera/portfolio/correlation-sets/${setId}`);
    assert.equal(delRes.status, 200);
    setId = null;

    const delAgain = await req('DELETE', '/cartera/portfolio/correlation-sets/999999');
    assert.equal(delAgain.status, 404);
  } finally {
    if (setId) {
      try { await req('DELETE', `/cartera/portfolio/correlation-sets/${setId}`); } catch {}
    }
    if (a1) {
      try { await req('DELETE', `/cartera/assets/${a1}`); } catch {}
    }
    if (a2) {
      try { await req('DELETE', `/cartera/assets/${a2}`); } catch {}
    }
    try {
      getMarketDb().prepare('DELETE FROM market_price_history WHERE symbol IN (?, ?)').run(t1, t2);
    } catch {}
  }
});

test('E10: GET /api/cartera/portfolio/performance soporta asset_ids, set_id y watchlist_id con selection_info, sin brokerMovements y top_holdings filtrado', async () => {
  const tag = Date.now().toString().slice(-5);
  const t1 = `E10A${tag}`;
  const t2 = `E10B${tag}`;
  const t3 = `E10C${tag}`;
  let accId = null;
  let a1 = null;
  let a2 = null;
  let a3 = null;
  let trade1 = null;
  let trade2 = null;
  let setId = null;
  let wlId = null;

  try {
    // Broker account with $5,000 cash opening (to verify brokerMovements are omitted when filtering by assets)
    const accRes = await req('POST', '/accounts', {
      name: `Broker E10 ${tag}`,
      type: 'broker',
      opening_balances: [{ currency: 'USD', amount: 5000 }]
    });
    assert.equal(accRes.status, 200, JSON.stringify(accRes.data));
    accId = accRes.data.data.id;

    // Create 3 assets: a1 & a2 held, a3 unheld (watchlist candidate)
    const r1 = await req('POST', '/cartera/assets', { ticker: t1, name: 'E10 Held A', asset_class: 'stock', currency: 'USD', enrich: false });
    const r2 = await req('POST', '/cartera/assets', { ticker: t2, name: 'E10 Held B', asset_class: 'stock', currency: 'USD', enrich: false });
    const r3 = await req('POST', '/cartera/assets', { ticker: t3, name: 'E10 Unheld C', asset_class: 'stock', currency: 'USD', enrich: false });
    assert.equal(r1.status, 201);
    assert.equal(r2.status, 201);
    assert.equal(r3.status, 201);
    a1 = r1.data.data.id;
    a2 = r2.data.data.id;
    a3 = r3.data.data.id;
    const l1 = r1.data.data.listings[0].id;
    const l2 = r2.data.data.listings[0].id;

    // Buy 10 of a1 @ $100 ($1,000) and 5 of a2 @ $200 ($1,000)
    const tr1 = await req('POST', '/cartera/trades', {
      account_id: accId,
      listing_id: l1,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 0,
      date: '2026-01-10',
      currency: 'USD'
    });
    const tr2 = await req('POST', '/cartera/trades', {
      account_id: accId,
      listing_id: l2,
      trade_type: 'buy',
      quantity: '5',
      price: 200,
      fee: 0,
      date: '2026-01-10',
      currency: 'USD'
    });
    assert.equal(tr1.status, 201);
    assert.equal(tr2.status, 201);
    trade1 = tr1.data.data.id;
    trade2 = tr2.data.data.id;

    // 1. Filter by explicit asset_ids = [a1, a3]
    const perfAssetRes = await req('GET', `/cartera/portfolio/performance?base=USD&range=Todo&asset_ids=${a1},${a3}&account_id=${accId}`);
    assert.equal(perfAssetRes.status, 200, JSON.stringify(perfAssetRes.data));
    const pData = perfAssetRes.data.data;
    assert.deepEqual(pData.selection_info, {
      requested_count: 2,
      held_count: 1,
      unheld_tickers: [t3]
    });
    // Value must reflect ONLY a1 (~$1,000), NOT broker cash ($3,000) nor a2 ($1,000)
    assert.equal(pData.metrics.end_value, 1000);
    assert.equal(pData.top_holdings.length, 1);
    assert.equal(pData.top_holdings[0].asset_id, a1);

    // 2. Saved correlation set with [a1, a3] -> filter by set_id
    const setRes = await req('POST', '/cartera/portfolio/correlation-sets', {
      name: `Set E10 ${tag}`,
      asset_ids: [a1, a3],
      include_benchmark: false,
      default_window: '6m',
      default_frequency: 'weekly'
    });
    assert.equal(setRes.status, 201);
    setId = setRes.data.data.id;

    const perfSetRes = await req('GET', `/cartera/portfolio/performance?base=USD&range=Todo&set_id=${setId}&account_id=${accId}`);
    assert.equal(perfSetRes.status, 200);
    assert.deepEqual(perfSetRes.data.data.selection_info, {
      requested_count: 2,
      held_count: 1,
      unheld_tickers: [t3]
    });
    assert.equal(perfSetRes.data.data.metrics.end_value, 1000);
    assert.equal(perfSetRes.data.data.top_holdings.length, 1);
    assert.equal(perfSetRes.data.data.top_holdings[0].asset_id, a1);

    // 3. Watchlist with [a2, a3] -> filter by watchlist_id
    const wlInfo = db.prepare('INSERT INTO cartera_watchlists (name) VALUES (?)').run(`WL E10 ${tag}`);
    wlId = Number(wlInfo.lastInsertRowid);
    db.prepare('INSERT INTO cartera_watchlist_items (watchlist_id, asset_id) VALUES (?, ?)').run(wlId, a2);
    db.prepare('INSERT INTO cartera_watchlist_items (watchlist_id, asset_id) VALUES (?, ?)').run(wlId, a3);

    const perfWlRes = await req('GET', `/cartera/portfolio/performance?base=USD&range=Todo&watchlist_id=${wlId}&account_id=${accId}`);
    assert.equal(perfWlRes.status, 200);
    assert.deepEqual(perfWlRes.data.data.selection_info, {
      requested_count: 2,
      held_count: 1,
      unheld_tickers: [t3]
    });
    assert.equal(perfWlRes.data.data.top_holdings.length, 1);
    assert.equal(perfWlRes.data.data.top_holdings[0].asset_id, a2);

    // 4. Correlations endpoint with watchlist_id (must not fail with "no such column: id")
    const corrWlRes = await req('GET', `/cartera/portfolio/correlations?mode=assets&watchlist_id=${wlId}&window=6m&include_benchmark=0`);
    assert.equal(corrWlRes.status, 200, JSON.stringify(corrWlRes.data));
    assert.equal(corrWlRes.data.data.entities.length, 2);
  } finally {
    if (setId) { try { await req('DELETE', `/cartera/portfolio/correlation-sets/${setId}`); } catch {} }
    if (wlId) {
      try { db.prepare('DELETE FROM cartera_watchlist_items WHERE watchlist_id = ?').run(wlId); } catch {}
      try { db.prepare('DELETE FROM cartera_watchlists WHERE id = ?').run(wlId); } catch {}
    }
    if (trade1) { try { await req('DELETE', `/cartera/trades/${trade1}`); } catch {} }
    if (trade2) { try { await req('DELETE', `/cartera/trades/${trade2}`); } catch {} }
    if (a1) { try { await req('DELETE', `/cartera/assets/${a1}`); } catch {} }
    if (a2) { try { await req('DELETE', `/cartera/assets/${a2}`); } catch {} }
    if (a3) { try { await req('DELETE', `/cartera/assets/${a3}`); } catch {} }
    if (accId) { try { await req('DELETE', `/accounts/${accId}`); } catch {} }
  }
});

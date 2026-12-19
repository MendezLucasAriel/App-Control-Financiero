import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { initDatabase } from '../db.js';
import { todayISO } from '../utils/validation.js';
import { registerAssetValuationProvider, clearAssetValuationProvider } from '../services/assetValuation.js';
import { loadCarteraPositions, loadCustodyExclusionsMap } from '../services/carteraQueries.js';
import accountsRouter from './accounts.js';
import carteraCatalogRouter from './carteraCatalog.js';
import carteraMarketRouter from './carteraMarket.js';
import carteraTradesRouter from './carteraTrades.js';
import carteraPortfolioRouter from './carteraPortfolio.js';
import carteraCustodyRouter from './carteraCustody.js';

initDatabase();

let server;
let baseUrl;

async function req(method, path, body) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${path}`, options);
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test.before(async () => {
  registerAssetValuationProvider(() => {
    const exclusions = loadCustodyExclusionsMap();
    return loadCarteraPositions({ includeClosed: false }).map((p) => {
      const ex = exclusions.get(`${p.listing_id}:${p.account_id}`);
      return {
        account_id: p.account_id,
        currency: p.currency,
        value: p.value,
        custody_group_id: ex ? ex.custody_group_id : null,
        custody_group_name: ex ? ex.group_name : null,
        custody_group_color: ex ? ex.group_color : null
      };
    });
  });

  const app = express();
  app.use(express.json());
  app.use('/api/accounts', accountsRouter);
  app.use('/api/cartera/market', carteraMarketRouter);
  app.use('/api/cartera/portfolio', carteraPortfolioRouter);
  app.use('/api/cartera/custody', carteraCustodyRouter);
  app.use('/api/cartera', carteraTradesRouter);
  app.use('/api/cartera', carteraCatalogRouter);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api`;
});

test.after(async () => {
  clearAssetValuationProvider();
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('CRUD custody groups, exclusions, portfolio separation and /api/accounts/net-worth double line', async () => {
  const hoy = todayISO();
  let accId;
  let assetId;
  let listingId;
  let tradeId;
  let groupId;

  try {
    // 1. Create group Juli
    const g1 = await req('POST', '/cartera/custody/groups', { name: 'Juli Test', color: '#f59e0b', notes: 'Hermana' });
    assert.equal(g1.status, 201, JSON.stringify(g1.data));
    groupId = g1.data.data.id;

    // Duplicate group name -> 409
    const dup = await req('POST', '/cartera/custody/groups', { name: 'juli test', color: '#ec4899' });
    assert.equal(dup.status, 409);

    // Update group
    const upd = await req('PUT', `/cartera/custody/groups/${groupId}`, { name: 'Juli', color: '#ec4899' });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.data.name, 'Juli');

    // 2. Setup broker account + asset + price + buy trade
    const accRes = await req('POST', '/accounts', {
      name: `Custody Broker ${Date.now()}`,
      type: 'broker',
      opening_balances: [{ currency: 'USD', amount: 500 }]
    });
    accId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'ZZCUST',
      name: 'Custody Test Asset',
      asset_class: 'stock',
      currency: 'USD',
      enrich: false
    });
    assetId = assetRes.data.data.id;
    listingId = assetRes.data.data.listings[0].id;

    await req('PUT', `/cartera/market/listings/${listingId}/price`, { price: 200, date: hoy });

    const trRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accId,
      trade_type: 'buy',
      quantity: '2',
      price: 150,
      fee: 0,
      date: hoy,
      time: null,
      notes: null
    });
    assert.equal(trRes.status, 201, JSON.stringify(trRes.data));
    tradeId = trRes.data.data.id;

    // Before exclusion: asset appears in own portfolio
    const beforeP = await req('GET', '/cartera/portfolio?base=USD');
    assert.ok(beforeP.data.data.rows.some((r) => r.asset_id === assetId));
    assert.equal(beforeP.data.data.third_party.groups.length, 0);

    // 3. Assign position to Juli
    const exRes = await req('PUT', '/cartera/custody/exclusions', {
      listing_id: listingId,
      account_id: accId,
      custody_group_id: groupId,
      notes: 'Regalo'
    });
    assert.equal(exRes.status, 200, JSON.stringify(exRes.data));

    const listEx = await req('GET', '/cartera/custody/exclusions');
    assert.equal(listEx.status, 200);
    assert.ok(listEx.data.data.some((e) => e.listing_id === listingId && e.account_id === accId));

    // After exclusion: removed from own rows, moved to third_party.groups
    const afterP = await req('GET', '/cartera/portfolio?base=USD');
    assert.ok(!afterP.data.data.rows.some((r) => r.asset_id === assetId));
    assert.equal(afterP.data.data.third_party.total_value_base, 400);
    assert.equal(afterP.data.data.third_party.groups[0].name, 'Juli');

    // /api/accounts/net-worth separates own vs third_party
    const nw = await req('GET', '/accounts/net-worth?base=USD');
    assert.equal(nw.status, 200, JSON.stringify(nw.data));
    assert.equal(nw.data.data.third_party_total, 400);
    assert.equal(nw.data.data.third_party_by_group.length, 1);
    assert.equal(nw.data.data.third_party_by_group[0].name, 'Juli');
    assert.equal(nw.data.data.third_party_by_group[0].value_base, 400);
    assert.equal(nw.data.data.gross_total_custodied, nw.data.data.consolidated + 400);

    // 4. Delete exclusion -> returns to own portfolio
    const delEx = await req('DELETE', `/cartera/custody/exclusions/${listingId}/${accId}`);
    assert.equal(delEx.status, 200);

    const restoredP = await req('GET', '/cartera/portfolio?base=USD');
    assert.ok(restoredP.data.data.rows.some((r) => r.asset_id === assetId));
    assert.equal(restoredP.data.data.third_party.total_value_base, 0);

    // 5. Delete group
    const delG = await req('DELETE', `/cartera/custody/groups/${groupId}`);
    assert.equal(delG.status, 200);
    groupId = null;
  } finally {
    if (tradeId) try { await req('DELETE', `/cartera/trades/${tradeId}`); } catch {}
    if (listingId) try { await req('DELETE', `/cartera/market/listings/${listingId}/price`); } catch {}
    if (assetId) try { await req('DELETE', `/cartera/assets/${assetId}`); } catch {}
    if (groupId) try { await req('DELETE', `/cartera/custody/groups/${groupId}`); } catch {}
    if (accId) try { await req('DELETE', `/accounts/${accId}`); } catch {}
  }
});

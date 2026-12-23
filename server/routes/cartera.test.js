import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import carteraCatalogRouter, { setCatalogHooksForTests, resetCatalogHooksForTests } from './carteraCatalog.js';
import carteraWatchlistsRouter from './carteraWatchlists.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/cartera/watchlists', carteraWatchlistsRouter);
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

// 1. Categories
test('Categories: creation, case-insensitive collision, color validation, rename, and asset unlinking on delete', async () => {
  let catId;
  let assetId;
  try {
    // Crear 'Tecnología' -> 201
    const createRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Tecnología', color: '#10b981' })
    });
    assert.equal(createRes.status, 201);
    const createData = await createRes.json();
    assert.equal(createData.success, true);
    assert.equal(createData.data.name, 'Tecnología');
    assert.equal(createData.data.color, '#10b981');
    catId = createData.data.id;

    // Crear 'tecnología' (duplicada case-insensitive) -> 409
    const dupRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'tecnología' })
    });
    assert.equal(dupRes.status, 409);
    const dupData = await dupRes.json();
    assert.equal(dupData.success, false);

    // Crear con color inválido 'verde' -> 400
    const invalidColorRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Otra Categoria', color: 'verde' })
    });
    assert.equal(invalidColorRes.status, 400);
    const invalidColorData = await invalidColorRes.json();
    assert.equal(invalidColorData.success, false);

    // Renombrar categoría -> 200
    const renameRes = await fetch(`${baseUrl}/categories/${catId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Tecnología Global' })
    });
    assert.equal(renameRes.status, 200);
    const renameData = await renameRes.json();
    assert.equal(renameData.success, true);
    assert.equal(renameData.data.name, 'Tecnología Global');

    // Borrar categoría asignada a un activo -> 200 y el activo queda con category: null
    const assetRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZCAT1',
        asset_class: 'stock',
        name: 'Tech Asset',
        category_id: catId,
        enrich: false
      })
    });
    assert.equal(assetRes.status, 201);
    const assetData = await assetRes.json();
    assetId = assetData.data.id;
    assert.equal(assetData.data.category?.id, catId);

    const delCatRes = await fetch(`${baseUrl}/categories/${catId}`, {
      method: 'DELETE'
    });
    assert.equal(delCatRes.status, 200);
    catId = null;

    const checkAssetRes = await fetch(`${baseUrl}/assets/${assetId}`);
    assert.equal(checkAssetRes.status, 200);
    const checkAssetData = await checkAssetRes.json();
    assert.equal(checkAssetData.data.category, null);
    assert.equal(checkAssetData.data.category_id, null);
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    if (catId) db.prepare('DELETE FROM cartera_categories WHERE id = ?').run(catId);
  }
});

// 2. Manual Asset Creation
test('Manual Asset Creation: validation, ticker normalization, unique constraints, and check digits', async () => {
  let assetId;
  try {
    // POST /assets { ticker: 'zzt1', asset_class: 'stock', name: 'Test Uno', enrich: false } -> 201, listing con ticker: 'ZZT1', is_primary: 1
    const res1 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'zzt1',
        asset_class: 'stock',
        name: 'Test Uno',
        enrich: false
      })
    });
    assert.equal(res1.status, 201);
    const data1 = await res1.json();
    assert.equal(data1.success, true);
    assetId = data1.data.id;
    assert.equal(data1.data.name, 'Test Uno');
    assert.equal(data1.data.listings.length, 1);
    assert.equal(data1.data.listings[0].ticker, 'ZZT1');
    assert.equal(data1.data.listings[0].is_primary, 1);

    // Repetir ticker -> 409
    const dupRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT1',
        asset_class: 'stock',
        name: 'Test Uno Duplicado',
        enrich: false
      })
    });
    assert.equal(dupRes.status, 409);
    const dupData = await dupRes.json();
    assert.equal(dupData.success, false);

    // Sin asset_class -> 400
    const noClassRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT1B',
        name: 'Test No Class',
        enrich: false
      })
    });
    assert.equal(noClassRes.status, 400);
    const noClassData = await noClassRes.json();
    assert.equal(noClassData.success, false);

    // Moneda no soportada (XYZ) -> 400 (EUR/GBP/CHF ahora son admitidas en catálogo)
    const badCurRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT1C',
        asset_class: 'stock',
        name: 'Test Unsupported Currency',
        currency: 'XYZ',
        enrich: false
      })
    });
    assert.equal(badCurRes.status, 400);
    const badCurData = await badCurRes.json();
    assert.equal(badCurData.success, false);

    // ISIN con dígito verificador inválido -> 400
    const isinRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT1D',
        asset_class: 'stock',
        name: 'Test Invalid ISIN',
        isin: 'US0378331000',
        enrich: false
      })
    });
    assert.equal(isinRes.status, 400);
    const isinData = await isinRes.json();
    assert.equal(isinData.success, false);
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
  }
});

// 3. ISIN Grouping
test('ISIN Grouping: groups listings of the same asset across exchanges with warning', async () => {
  let assetId;
  try {
    // Alta de ZZT2 con ISIN US0378331005
    const res1 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT2',
        asset_class: 'stock',
        name: 'Apple Inc',
        isin: 'US0378331005',
        exchange: 'US',
        enrich: false
      })
    });
    assert.equal(res1.status, 201);
    const data1 = await res1.json();
    assert.equal(data1.success, true);
    assetId = data1.data.id;
    assert.equal(data1.data.listings.length, 1);
    assert.equal(data1.data.listings[0].ticker, 'ZZT2');
    assert.equal(data1.data.listings[0].is_primary, 1);

    // Alta de ZZT2X en exchange: 'MX' con el mismo ISIN -> 201, mismo id de activo, 2 listings y warning indicando que se agrupó
    const res2 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT2X',
        asset_class: 'stock',
        name: 'Apple Inc MX',
        isin: 'US0378331005',
        exchange: 'MX',
        enrich: false
      })
    });
    assert.equal(res2.status, 201);
    const data2 = await res2.json();
    assert.equal(data2.success, true);
    assert.equal(data2.data.id, assetId);
    assert.equal(data2.data.listings.length, 2);
    assert.ok(Array.isArray(data2.warnings) && data2.warnings.length > 0);
    assert.ok(data2.warnings.some((w) => w.includes('Se agregó como otra cotización')));
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
  }
});

// 4. Delete Listing
test('Delete Listing: protects last listing and promotes secondary listing when primary is removed', async () => {
  let assetId;
  try {
    // Alta de cotización primaria
    const res1 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT4',
        asset_class: 'stock',
        name: 'Microsoft Corp',
        isin: 'US5949181045',
        exchange: 'US',
        enrich: false
      })
    });
    assert.equal(res1.status, 201);
    const data1 = await res1.json();
    assetId = data1.data.id;
    const primaryListing = data1.data.listings[0];

    // Borrar la única cotización de un activo -> 409
    const delOnlyRes = await fetch(`${baseUrl}/listings/${primaryListing.id}`, {
      method: 'DELETE'
    });
    assert.equal(delOnlyRes.status, 409);
    const delOnlyData = await delOnlyRes.json();
    assert.equal(delOnlyData.success, false);

    // Agregar segunda cotización
    const res2 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT4X',
        asset_class: 'stock',
        name: 'Microsoft Corp MX',
        isin: 'US5949181045',
        exchange: 'MX',
        enrich: false
      })
    });
    assert.equal(res2.status, 201);
    const data2 = await res2.json();
    assert.equal(data2.data.listings.length, 2);

    const primary = data2.data.listings.find((l) => l.is_primary === 1);
    const secondary = data2.data.listings.find((l) => l.is_primary === 0);
    assert.ok(primary);
    assert.ok(secondary);

    // Borrar la cotización primaria cuando hay dos -> 200 y la otra pasa a is_primary: 1
    const delPrimaryRes = await fetch(`${baseUrl}/listings/${primary.id}`, {
      method: 'DELETE'
    });
    assert.equal(delPrimaryRes.status, 200);
    const delPrimaryData = await delPrimaryRes.json();
    assert.equal(delPrimaryData.success, true);

    const checkAssetRes = await fetch(`${baseUrl}/assets/${assetId}`);
    assert.equal(checkAssetRes.status, 200);
    const checkAssetData = await checkAssetRes.json();
    assert.equal(checkAssetData.data.listings.length, 1);
    assert.equal(checkAssetData.data.listings[0].id, secondary.id);
    assert.equal(checkAssetData.data.listings[0].is_primary, 1);
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
  }
});

// 5. Update Asset
test('Update Asset: updates my_call with timestamp and validates allowed call values', async () => {
  let assetId;
  try {
    const res1 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT5',
        asset_class: 'stock',
        name: 'Test Calls',
        enrich: false
      })
    });
    assert.equal(res1.status, 201);
    const data1 = await res1.json();
    assetId = data1.data.id;
    assert.equal(data1.data.my_call, null);
    assert.equal(data1.data.my_call_updated_at, null);

    // PUT /assets/:id con my_call: 'HOLD_ROTATE' -> my_call_updated_at actualizado con timestamp
    const updateRes = await fetch(`${baseUrl}/assets/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ my_call: 'HOLD_ROTATE' })
    });
    assert.equal(updateRes.status, 200);
    const updateData = await updateRes.json();
    assert.equal(updateData.success, true);
    assert.equal(updateData.data.my_call, 'HOLD_ROTATE');
    assert.ok(updateData.data.my_call_updated_at);

    // my_call: 'INVALIDO' -> 400
    const invalidRes = await fetch(`${baseUrl}/assets/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ my_call: 'INVALIDO' })
    });
    assert.equal(invalidRes.status, 400);
    const invalidData = await invalidRes.json();
    assert.equal(invalidData.success, false);
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
  }
});

// 6. Filtering
test('Filtering: filters by ticker search term, category_id=none, and asset_class', async () => {
  let catId;
  let assetId1;
  let assetId2;
  let assetId3;
  try {
    const catRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Filter Test Cat' })
    });
    assert.equal(catRes.status, 201);
    const catData = await catRes.json();
    catId = catData.data.id;

    // Asset 1: ticker ZZT6A, stock, category catId
    const res1 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT6A',
        asset_class: 'stock',
        name: 'Asset Six Alpha',
        category_id: catId,
        enrich: false
      })
    });
    assert.equal(res1.status, 201);
    assetId1 = (await res1.json()).data.id;

    // Asset 2: ticker ZZT6B, etf, no category
    const res2 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT6B',
        asset_class: 'etf',
        name: 'Asset Six Beta',
        enrich: false
      })
    });
    assert.equal(res2.status, 201);
    assetId2 = (await res2.json()).data.id;

    // Asset 3: ticker OTH6C, stock, no category
    const res3 = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'OTH6C',
        asset_class: 'stock',
        name: 'Other Asset',
        enrich: false
      })
    });
    assert.equal(res3.status, 201);
    assetId3 = (await res3.json()).data.id;

    // GET /assets?q=zzt busca por ticker
    const searchRes = await fetch(`${baseUrl}/assets?q=zzt`);
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    const searchIds = searchData.data.map((a) => a.id);
    assert.ok(searchIds.includes(assetId1));
    assert.ok(searchIds.includes(assetId2));
    assert.ok(!searchIds.includes(assetId3));

    // ?category_id=none filtra sin categoría
    const noCatRes = await fetch(`${baseUrl}/assets?category_id=none`);
    assert.equal(noCatRes.status, 200);
    const noCatData = await noCatRes.json();
    const noCatIds = noCatData.data.map((a) => a.id);
    assert.ok(!noCatIds.includes(assetId1));
    assert.ok(noCatIds.includes(assetId2));
    assert.ok(noCatIds.includes(assetId3));

    // ?asset_class=etf no incluye stock
    const etfRes = await fetch(`${baseUrl}/assets?asset_class=etf`);
    assert.equal(etfRes.status, 200);
    const etfData = await etfRes.json();
    const etfIds = etfData.data.map((a) => a.id);
    assert.ok(!etfIds.includes(assetId1));
    assert.ok(etfIds.includes(assetId2));
    assert.ok(!etfIds.includes(assetId3));
  } finally {
    if (assetId1) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId1);
    if (assetId2) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId2);
    if (assetId3) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId3);
    if (catId) db.prepare('DELETE FROM cartera_categories WHERE id = ?').run(catId);
  }
});

// 7. Watchlists
test('Watchlists: creation, duplication check, item association, querying, removal, and asset retention on deletion', async () => {
  let wlId;
  let assetId;
  try {
    // Crear lista 'Radar test' -> 201; repetida -> 409
    const createWlRes = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Radar test' })
    });
    assert.equal(createWlRes.status, 201);
    const createWlData = await createWlRes.json();
    assert.equal(createWlData.success, true);
    assert.equal(createWlData.data.name, 'Radar test');
    wlId = createWlData.data.id;

    const dupWlRes = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Radar test' })
    });
    assert.equal(dupWlRes.status, 409);
    const dupWlData = await dupWlRes.json();
    assert.equal(dupWlData.success, false);

    // Crear activo a asociar
    const assetRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT7',
        asset_class: 'stock',
        name: 'Watchlist Item Asset',
        enrich: false
      })
    });
    assert.equal(assetRes.status, 201);
    assetId = (await assetRes.json()).data.id;

    // Asociar activo -> 201; repetirlo en la misma lista -> 409
    const addItemRes = await fetch(`${baseUrl}/watchlists/${wlId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset_id: assetId, note: 'Nota inicial' })
    });
    assert.equal(addItemRes.status, 201);
    const addItemData = await addItemRes.json();
    assert.equal(addItemData.success, true);

    const dupItemRes = await fetch(`${baseUrl}/watchlists/${wlId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset_id: assetId })
    });
    assert.equal(dupItemRes.status, 409);
    const dupItemData = await dupItemRes.json();
    assert.equal(dupItemData.success, false);

    // Consultar GET /items?watchlist_id=<id> -> activo presente
    const itemsRes = await fetch(`${baseUrl}/watchlists/items?watchlist_id=${wlId}`);
    assert.equal(itemsRes.status, 200);
    const itemsData = await itemsRes.json();
    assert.equal(itemsData.success, true);
    assert.ok(itemsData.data.some((a) => a.id === assetId));

    // Quitar activo -> 200
    const delItemRes = await fetch(`${baseUrl}/watchlists/${wlId}/items/${assetId}`, {
      method: 'DELETE'
    });
    assert.equal(delItemRes.status, 200);
    const delItemData = await delItemRes.json();
    assert.equal(delItemData.success, true);

    const checkItemsRes = await fetch(`${baseUrl}/watchlists/items?watchlist_id=${wlId}`);
    const checkItemsData = await checkItemsRes.json();
    assert.ok(!checkItemsData.data.some((a) => a.id === assetId));

    // Borrar watchlist -> activo sigue existiendo en el catálogo
    const delWlRes = await fetch(`${baseUrl}/watchlists/${wlId}`, {
      method: 'DELETE'
    });
    assert.equal(delWlRes.status, 200);
    wlId = null;

    const checkAssetRes = await fetch(`${baseUrl}/assets/${assetId}`);
    assert.equal(checkAssetRes.status, 200);
    const checkAssetData = await checkAssetRes.json();
    assert.equal(checkAssetData.success, true);
    assert.equal(checkAssetData.data.id, assetId);
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    if (wlId) db.prepare('DELETE FROM cartera_watchlists WHERE id = ?').run(wlId);
  }
});

// 8. Search without Key (fallback when Yahoo fails & FINNHUB_API_KEY is missing)
test('Search without Key: returns empty array with warning when FINNHUB_API_KEY is missing, rejects empty query', async () => {
  const savedKey = process.env.FINNHUB_API_KEY;
  try {
    delete process.env.FINNHUB_API_KEY;
    setCatalogHooksForTests({
      searchYahooInstruments: async () => { throw new Error('Yahoo offline'); }
    });

    // GET /search?q=apple -> 200 con data: [] y warning sobre la falta de clave
    const res = await fetch(`${baseUrl}/search?q=apple`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.deepEqual(body.data, []);
    assert.ok(Array.isArray(body.warnings) && body.warnings.length > 0);
    assert.ok(body.warnings[0].toLowerCase().includes('no hay clave de finnhub configurada'));

    // GET /search?q= -> 400
    const emptyRes = await fetch(`${baseUrl}/search?q=`);
    assert.equal(emptyRes.status, 400);
    const emptyBody = await emptyRes.json();
    assert.equal(emptyBody.success, false);
  } finally {
    resetCatalogHooksForTests();
    if (savedKey !== undefined) {
      process.env.FINNHUB_API_KEY = savedKey;
    }
  }
});

// 9. Asset Cascade Delete
test('Asset Cascade Delete: deleting an asset unlinks it from watchlists and decrements item_count', async () => {
  let wlId;
  let assetId;
  try {
    const wlRes = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Cascade Test Watchlist' })
    });
    assert.equal(wlRes.status, 201);
    wlId = (await wlRes.json()).data.id;

    const assetRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZT9',
        asset_class: 'stock',
        name: 'Cascade Asset',
        enrich: false
      })
    });
    assert.equal(assetRes.status, 201);
    assetId = (await assetRes.json()).data.id;

    const addRes = await fetch(`${baseUrl}/watchlists/${wlId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset_id: assetId })
    });
    assert.equal(addRes.status, 201);

    const listRes1 = await fetch(`${baseUrl}/watchlists`);
    const listData1 = await listRes1.json();
    const wlBefore = listData1.data.find((w) => w.id === wlId);
    assert.equal(wlBefore.item_count, 1);

    // Borrar el activo -> se desvincula de las watchlists (decrementa item_count)
    const delAssetRes = await fetch(`${baseUrl}/assets/${assetId}`, {
      method: 'DELETE'
    });
    assert.equal(delAssetRes.status, 200);
    assetId = null;

    const listRes2 = await fetch(`${baseUrl}/watchlists`);
    const listData2 = await listRes2.json();
    const wlAfter = listData2.data.find((w) => w.id === wlId);
    assert.equal(wlAfter.item_count, 0);

    const countRow = db.prepare('SELECT COUNT(*) AS c FROM cartera_watchlist_items WHERE watchlist_id = ?').get(wlId);
    assert.equal(countRow.c, 0);
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    if (wlId) db.prepare('DELETE FROM cartera_watchlists WHERE id = ?').run(wlId);
  }
});

// 10. E4: Bulk update & bulk delete protecting assets with trades
test('E4: bulk-update updates category/conviction/is_active and bulk-delete skips assets with trade history', async () => {
  let catId;
  let accId;
  let assetFreeId;
  let assetTradedId;
  let tradeId;
  try {
    const catRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bulk Test Cat E4', color: '#10b981' })
    });
    assert.equal(catRes.status, 201);
    catId = (await catRes.json()).data.id;

    const a1Res = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: 'ZZBLK1', asset_class: 'stock', name: 'Bulk Free Asset', enrich: false })
    });
    assert.equal(a1Res.status, 201);
    assetFreeId = (await a1Res.json()).data.id;

    const a2Res = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: 'ZZBLK2', asset_class: 'stock', name: 'Bulk Traded Asset', enrich: false })
    });
    assert.equal(a2Res.status, 201);
    const a2Data = (await a2Res.json()).data;
    assetTradedId = a2Data.id;
    const a2ListingId = a2Data.listings[0].id;

    // Insert a broker account and a trade for assetTradedId
    const accInfo = db.prepare("INSERT INTO accounts (name, type, is_active) VALUES (?, 'broker', 1)").run(`Bulk Broker ${Date.now()}`);
    accId = Number(accInfo.lastInsertRowid);
    const tradeInfo = db.prepare(`
      INSERT INTO cartera_trades (listing_id, account_id, trade_type, quantity, price, fee, date)
      VALUES (?, ?, 'buy', '1', 100, 0, '2026-01-10')
    `).run(a2ListingId, accId);
    tradeId = Number(tradeInfo.lastInsertRowid);

    // Bulk update both assets
    const updRes = await fetch(`${baseUrl}/assets/bulk-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        asset_ids: [assetFreeId, assetTradedId],
        category_id: catId,
        conviction_tier: 'tier_1'
      })
    });
    assert.equal(updRes.status, 200);
    const updData = await updRes.json();
    assert.equal(updData.data.updated_count, 2);

    const checkA2 = await (await fetch(`${baseUrl}/assets/${assetTradedId}`)).json();
    assert.equal(checkA2.data.category_id, catId);
    assert.equal(checkA2.data.conviction_tier, 'tier_1');
    assert.equal(checkA2.data.trade_count, 1);

    // Bulk delete both -> assetFreeId deleted, assetTradedId skipped with trade_count=1
    const delRes = await fetch(`${baseUrl}/assets/bulk-delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset_ids: [assetFreeId, assetTradedId] })
    });
    assert.equal(delRes.status, 200);
    const delData = await delRes.json();
    assert.deepEqual(delData.data.deleted_ids, [assetFreeId]);
    assert.equal(delData.data.skipped_with_trades.length, 1);
    assert.equal(delData.data.skipped_with_trades[0].id, assetTradedId);
    assert.equal(delData.data.skipped_with_trades[0].trade_count, 1);
    assetFreeId = null;

    // Deactivate protected asset via bulk-update
    const deactRes = await fetch(`${baseUrl}/assets/bulk-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset_ids: [assetTradedId], is_active: 0 })
    });
    assert.equal(deactRes.status, 200);
    const afterDeact = db.prepare('SELECT is_active FROM cartera_assets WHERE id = ?').get(assetTradedId);
    assert.equal(afterDeact.is_active, 0);
  } finally {
    if (tradeId) db.prepare('DELETE FROM cartera_trades WHERE id = ?').run(tradeId);
    if (assetFreeId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetFreeId);
    if (assetTradedId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetTradedId);
    if (accId) db.prepare('DELETE FROM accounts WHERE id = ?').run(accId);
    if (catId) db.prepare('DELETE FROM cartera_categories WHERE id = ?').run(catId);
  }
});

// 11. Watchlists Radar target_buy_price (C6-E5)
test('Watchlists Radar: target_buy_price CRUD, partial update preserving note, and validation', async () => {
  let wlId;
  let assetId;
  try {
    const wlRes = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Radar E5 Target' })
    });
    assert.equal(wlRes.status, 201);
    wlId = (await wlRes.json()).data.id;

    const assetRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: 'RDR5', asset_class: 'stock', name: 'Radar E5 Stock', enrich: false })
    });
    assert.equal(assetRes.status, 201);
    assetId = (await assetRes.json()).data.id;

    // Add with note and target_buy_price
    const addRes = await fetch(`${baseUrl}/watchlists/${wlId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset_id: assetId, note: 'Esperar correccion', target_buy_price: 150.5 })
    });
    assert.equal(addRes.status, 201);
    const addData = await addRes.json();
    assert.equal(addData.data.target_buy_price, 150.5);

    // Partial PUT updating only target_buy_price preserves note
    const putRes = await fetch(`${baseUrl}/watchlists/${wlId}/items/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_buy_price: 142.25 })
    });
    assert.equal(putRes.status, 200);
    const putData = await putRes.json();
    assert.equal(putData.data.note, 'Esperar correccion');
    assert.equal(putData.data.target_buy_price, 142.25);

    // Invalid target_buy_price <= 0 -> 400
    const badRes = await fetch(`${baseUrl}/watchlists/${wlId}/items/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_buy_price: -10 })
    });
    assert.equal(badRes.status, 400);

    // GET /watchlists/items returns target_buy_price inside asset.watchlists
    const itemsRes = await fetch(`${baseUrl}/watchlists/items?watchlist_id=${wlId}`);
    assert.equal(itemsRes.status, 200);
    const itemsData = await itemsRes.json();
    const found = itemsData.data.find((a) => a.id === assetId);
    assert.ok(found);
    const wlEntry = found.watchlists.find((w) => w.id === wlId);
    assert.equal(wlEntry.target_buy_price, 142.25);

    // Clearing target_buy_price to null
    const clearRes = await fetch(`${baseUrl}/watchlists/${wlId}/items/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_buy_price: null })
    });
    assert.equal(clearRes.status, 200);
    assert.equal((await clearRes.json()).data.target_buy_price, null);
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    if (wlId) db.prepare('DELETE FROM cartera_watchlists WHERE id = ?').run(wlId);
  }
});

// 12. Plan 01 B2: Hybrid Search (Yahoo + AI verified + anti-hallucination + fallback), Multi-Listing, ETF look-through, Repair Metadata & CEDEAR ratios
test('Plan 01 B2: GET /search annotates matching_existing_asset and POST /search/ai-assist verifies via Yahoo and discards hallucinations', async () => {
  let existingAssetId;
  try {
    const createRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZML1',
        exchange: 'NASDAQ',
        currency: 'USD',
        asset_class: 'stock',
        name: 'MultiListing Corp',
        enrich: false
      })
    });
    assert.equal(createRes.status, 201);
    existingAssetId = (await createRes.json()).data.id;

    let llmPayloadSeen = null;
    setCatalogHooksForTests({
      searchYahooInstruments: async () => ([
        { symbol: 'ZZML1', provider_symbol: 'ZZML1', ticker: 'ZZML1', name: 'MultiListing Corp', exchange: 'NASDAQ', currency: 'USD', price: 150, asset_class: 'stock', is_tradeable_currency: true, source: 'yahoo' },
        { symbol: 'ZZML1.BA', provider_symbol: 'ZZML1.BA', ticker: 'ZZML1', name: 'MultiListing CEDEAR', exchange: 'BCBA', currency: 'ARS', price: 18000, asset_class: 'cedear', is_tradeable_currency: true, source: 'yahoo' }
      ]),
      callAiSearchLlm: async (query) => {
        llmPayloadSeen = query;
        return {
          candidates: [
            { yahoo_symbol: 'VWRA.L', clean_ticker: 'VWRA', asset_class_hint: 'etf', rationale: 'ETF UCITS global acumulativo en LSE en USD' },
            { yahoo_symbol: 'FAKE_HALLUCINATED_999', clean_ticker: 'FAKE', asset_class_hint: 'stock', rationale: 'No existe' }
          ]
        };
      },
      getYahooQuote: async (sym) => {
        if (sym === 'VWRA.L') return { price: 135.5, currency: 'USD', exchange: 'LSE', long_name: 'Vanguard FTSE All-World UCITS ETF' };
        throw new Error('404 Not Found');
      }
    });

    // Speed 1: GET /search annotates registered_asset_id and matching_existing_asset
    const searchRes = await fetch(`${baseUrl}/search?q=ZZML1`);
    assert.equal(searchRes.status, 200);
    const searchBody = await searchRes.json();
    assert.equal(searchBody.data.length, 2);
    assert.equal(searchBody.data[0].registered_asset_id, existingAssetId);
    assert.equal(searchBody.data[1].registered_asset_id, null);
    assert.equal(searchBody.data[1].matching_existing_asset.id, existingAssetId);
    assert.equal(searchBody.data[1].matching_existing_asset.match_reason, 'ticker_other_exchange');

    // Explicit multi-listing attach_to_asset_id
    const attachRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZML1',
        exchange: 'BCBA',
        currency: 'ARS',
        asset_class: 'cedear',
        name: 'MultiListing Corp',
        attach_to_asset_id: existingAssetId,
        enrich: false
      })
    });
    assert.equal(attachRes.status, 201);
    const attachBody = await attachRes.json();
    assert.equal(attachBody.data.id, existingAssetId);
    assert.equal(attachBody.data.listings.length, 2);

    // Speed 2: POST /search/ai-assist verifies real symbols and discards hallucinations
    const aiRes = await fetch(`${baseUrl}/search/ai-assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'ETF global acumulativo Irlanda USD' })
    });
    assert.equal(aiRes.status, 200);
    const aiBody = await aiRes.json();
    assert.equal(llmPayloadSeen, 'ETF global acumulativo Irlanda USD');
    assert.equal(aiBody.ai_available, true);
    assert.equal(aiBody.data.length, 1);
    assert.equal(aiBody.data[0].symbol, 'VWRA.L');
    assert.equal(aiBody.data[0].verified, true);
    assert.equal(aiBody.data[0].price, 135.5);

    // Speed 2 fallback when LLM fails -> returns 200 with ai_available: false + Yahoo results
    setCatalogHooksForTests({
      searchYahooInstruments: async () => ([
        { symbol: 'VWRA.L', provider_symbol: 'VWRA.L', ticker: 'VWRA', name: 'Vanguard All-World', exchange: 'LSE', currency: 'USD', price: 135.5, asset_class: 'etf', is_tradeable_currency: true, source: 'yahoo' }
      ]),
      callAiSearchLlm: async () => { throw new Error('Timeout 4500ms'); }
    });
    const fallbackRes = await fetch(`${baseUrl}/search/ai-assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'VWRA' })
    });
    assert.equal(fallbackRes.status, 200);
    const fallbackBody = await fallbackRes.json();
    assert.equal(fallbackBody.ai_available, false);
    assert.equal(fallbackBody.data.length, 1);
    assert.ok(fallbackBody.warnings.length > 0);
  } finally {
    resetCatalogHooksForTests();
    if (existingAssetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(existingAssetId);
  }
});

test('Plan 01 B2: ETF auto sector look-through, repair-metadata (currency protection with trades), bulk-repair & CEDEAR ratios CRUD', async () => {
  let etfId;
  let stockId;
  let accId;
  try {
    setCatalogHooksForTests({
      getYahooAssetProfile: async () => ({
        description: 'Tech ETF Description',
        sector: 'Technology',
        industry: 'Exchange Traded Fund',
        country: 'United States',
        sector_weights: { Technology: 82.5, 'Communication Services': 17.5 }
      }),
      resolveYahooQuoteForListing: async () => ({
        symbol: 'ZZREP1',
        quote: { price: 210.5, currency: 'EUR', exchange: 'NMS', as_of: '2026-10-15T10:00:00Z' }
      }),
      skipPriceRefresh: true
    });

    // 1. ETF creation auto-populates sector_weights from Yahoo topHoldings
    const etfRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZETF1',
        exchange: 'NYSE ARCA',
        currency: 'USD',
        asset_class: 'etf',
        name: 'Tech Select ETF',
        enrich: false
      })
    });
    assert.equal(etfRes.status, 201);
    const etfBody = await etfRes.json();
    etfId = etfBody.data.id;
    assert.deepEqual(etfBody.data.sector_weights, { Technology: 82.5, 'Communication Services': 17.5 });

    // 2. Create stock with generic 'US' exchange + trade -> repair-metadata fixes exchange to NASDAQ but preserves USD currency
    const stockRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: 'ZZREP1',
        exchange: 'US',
        currency: 'USD',
        asset_class: 'stock',
        name: 'Repair Stock',
        enrich: false
      })
    });
    assert.equal(stockRes.status, 201);
    const stockBody = await stockRes.json();
    stockId = stockBody.data.id;
    const stockListingId = stockBody.data.listings[0].id;

    const accInfo = db.prepare("INSERT INTO accounts (name, type) VALUES ('Repair Broker', 'broker')").run();
    accId = Number(accInfo.lastInsertRowid);
    db.prepare(`
      INSERT INTO cartera_trades (listing_id, account_id, trade_type, quantity, price, fee, date)
      VALUES (?, ?, 'buy', '1', 200, 0, '2026-10-10')
    `).run(stockListingId, accId);

    const repairRes = await fetch(`${baseUrl}/assets/${stockId}/repair-metadata`, { method: 'POST' });
    assert.equal(repairRes.status, 200);
    const repairBody = await repairRes.json();
    assert.equal(repairBody.data.listings[0].exchange, 'NASDAQ');
    assert.equal(repairBody.data.listings[0].currency, 'USD');
    assert.equal(repairBody.data.sector, 'Technology');
    assert.ok(repairBody.warnings.some((w) => w.includes('operación(es) registrada(s)')));

    // 3. Bulk repair endpoint
    const bulkRes = await fetch(`${baseUrl}/assets/bulk-repair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset_ids: [stockId, etfId] })
    });
    assert.equal(bulkRes.status, 200);
    const bulkBody = await bulkRes.json();
    assert.equal(bulkBody.data.repaired_count, 2);

    // 4. CEDEAR ratios GET & PUT
    const putRatio = await fetch(`${baseUrl}/cedear-ratios/ZZCED1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ underlying_ticker: 'TSM', ratio_cedear: 9, ratio_underlying: 1 })
    });
    assert.equal(putRatio.status, 200);
    const putRatioBody = await putRatio.json();
    assert.equal(putRatioBody.data.ticker, 'ZZCED1');
    assert.equal(putRatioBody.data.underlying_ticker, 'TSM');
    assert.equal(putRatioBody.data.ratio_cedear, 9);

    const listRatios = await fetch(`${baseUrl}/cedear-ratios`);
    assert.equal(listRatios.status, 200);
    const listRatiosBody = await listRatios.json();
    assert.ok(listRatiosBody.data.some((r) => r.ticker === 'ZZCED1' && r.ratio_cedear === 9));
  } finally {
    resetCatalogHooksForTests();
    if (accId) {
      db.prepare('DELETE FROM cartera_trades WHERE account_id = ?').run(accId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accId);
    }
    if (etfId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(etfId);
    if (stockId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(stockId);
    db.prepare("DELETE FROM cartera_cedear_ratios WHERE ticker = 'ZZCED1'").run();
  }
});

// 13. Plan 02b: Risk model CRUD (categories default_risk_level, asset risk_level override, inheritance & bulk-update)
test('Plan 02b: risk_level CRUD, category inheritance, validation and bulk-update reset', async () => {
  let parentCatId;
  let childCatId;
  let assetId;
  try {
    // Reject invalid default_risk_level on category
    const badCat = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bad Risk Cat', default_risk_level: 'extreme' })
    });
    assert.equal(badCat.status, 400);

    // Create parent category with default_risk_level = 'moderate'
    const pCatRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Parent Risk Cat 02b', default_risk_level: 'moderate' })
    });
    assert.equal(pCatRes.status, 201);
    parentCatId = (await pCatRes.json()).data.id;

    // Create child category without default_risk_level (inherits from parent)
    const cCatRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Child Risk Cat 02b', parent_id: parentCatId })
    });
    assert.equal(cCatRes.status, 201);
    childCatId = (await cCatRes.json()).data.id;

    // Reject invalid risk_level on asset creation
    const badAsset = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: 'ZZRSK0', asset_class: 'stock', name: 'Bad Risk Asset', risk_level: 'ultra', enrich: false })
    });
    assert.equal(badAsset.status, 400);

    // Create asset in child category without override -> inherits 'moderate' from parent_category
    const aRes = await fetch(`${baseUrl}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: 'ZZRSK1', asset_class: 'stock', name: 'Risk Inherited Asset', category_id: childCatId, enrich: false })
    });
    assert.equal(aRes.status, 201);
    const aBody = (await aRes.json()).data;
    assetId = aBody.id;
    assert.equal(aBody.risk_level, null);
    assert.equal(aBody.effective_risk_level, 'moderate');
    assert.equal(aBody.risk_source, 'parent_category');

    // Override asset risk_level to 'very_high' via PUT
    const putAsset = await fetch(`${baseUrl}/assets/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ risk_level: 'very_high' })
    });
    assert.equal(putAsset.status, 200);
    const putBody = (await putAsset.json()).data;
    assert.equal(putBody.risk_level, 'very_high');
    assert.equal(putBody.effective_risk_level, 'very_high');
    assert.equal(putBody.risk_source, 'asset');

    // Bulk-update resets risk_level to null (inherit again)
    const bulkRes = await fetch(`${baseUrl}/assets/bulk-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset_ids: [assetId], risk_level: null })
    });
    assert.equal(bulkRes.status, 200);
    const afterBulk = (await (await fetch(`${baseUrl}/assets/${assetId}`)).json()).data;
    assert.equal(afterBulk.risk_level, null);
    assert.equal(afterBulk.effective_risk_level, 'moderate');
    assert.equal(afterBulk.risk_source, 'parent_category');
  } finally {
    if (assetId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    if (childCatId) db.prepare('DELETE FROM cartera_categories WHERE id = ?').run(childCatId);
    if (parentCatId) db.prepare('DELETE FROM cartera_categories WHERE id = ?').run(parentCatId);
  }
});

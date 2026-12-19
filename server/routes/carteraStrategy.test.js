import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import { todayISO } from '../utils/validation.js';
import accountsRouter from './accounts.js';
import carteraCatalogRouter from './carteraCatalog.js';
import carteraMarketRouter from './carteraMarket.js';
import carteraTradesRouter from './carteraTrades.js';
import carteraStrategyRouter from './carteraStrategy.js';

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
  const app = express();
  app.use(express.json());
  app.use('/api/accounts', accountsRouter);
  app.use('/api/cartera/market', carteraMarketRouter);
  app.use('/api/cartera/strategy', carteraStrategyRouter);
  app.use('/api/cartera', carteraTradesRouter);
  app.use('/api/cartera', carteraCatalogRouter);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('2-level categories validation, init-template, profiles, targets, reservations and overview', async () => {
  const hoy = todayISO();

  // 1. Validate 2-level category hierarchy
  const pRes = await req('POST', '/cartera/categories', {
    name: 'Bloque Padre Test',
    color: '#3b82f6',
    role_group: 'defense'
  });
  assert.equal(pRes.status, 201, JSON.stringify(pRes.data));
  const parentId = pRes.data.data.id;

  const chRes = await req('POST', '/cartera/categories', {
    name: 'Sub Bloque Hijo Test',
    color: '#60a5fa',
    parent_id: parentId,
    role_group: 'risk' // Must inherit 'defense' from parent
  });
  assert.equal(chRes.status, 201, JSON.stringify(chRes.data));
  const childId = chRes.data.data.id;
  assert.equal(chRes.data.data.role_group, 'defense');

  // Grandchild -> 400
  const grandRes = await req('POST', '/cartera/categories', {
    name: 'Nieto Invalido',
    parent_id: childId
  });
  assert.equal(grandRes.status, 400);

  // Self-parent -> 400
  const selfRes = await req('PUT', `/cartera/categories/${parentId}`, { parent_id: parentId });
  assert.equal(selfRes.status, 400);

  // Propagate role_group change from parent to child
  const propRes = await req('PUT', `/cartera/categories/${parentId}`, { role_group: 'risk' });
  assert.equal(propRes.status, 200);
  const catsAfterProp = await req('GET', '/cartera/categories');
  const childAfterProp = catsAfterProp.data.data.find((c) => c.id === childId);
  assert.equal(childAfterProp.role_group, 'risk');

  // Clean up test categories
  await req('DELETE', `/cartera/categories/${childId}`);
  await req('DELETE', `/cartera/categories/${parentId}`);

  // 2. Explicit init-template (idempotent)
  const tpl1 = await req('POST', '/cartera/strategy/init-template');
  assert.equal(tpl1.status, 201, JSON.stringify(tpl1.data));
  assert.ok(tpl1.data.data.profiles.some((p) => p.name === 'Mi Plan' && p.is_active));
  assert.ok(tpl1.data.data.profiles.some((p) => p.name === 'Balanceado'));
  assert.ok(tpl1.data.data.profiles.some((p) => p.name === 'Agresivo'));
  assert.ok(tpl1.data.data.profiles.some((p) => p.name === 'All-Weather'));

  const tpl2 = await req('POST', '/cartera/strategy/init-template');
  assert.equal(tpl2.status, 201);
  assert.equal(tpl2.data.data.profiles.length, tpl1.data.data.profiles.length);

  const miPlan = tpl1.data.data.profiles.find((p) => p.name === 'Mi Plan');
  const agresivo = tpl1.data.data.profiles.find((p) => p.name === 'Agresivo');
  const coreCat = tpl1.data.data.categories.find((c) => c.name === 'Core');
  const compoundersCat = tpl1.data.data.categories.find((c) => c.name === 'Calidad / Compounders');
  const oroCat = tpl1.data.data.categories.find((c) => c.name === 'Cobertura Real (Oro)');

  // 3. Create broker account, ETF with sector_weights, stock in Compounders, trades and reservation
  const accRes = await req('POST', '/accounts', {
    name: `Strategy Broker ${Date.now()}`,
    type: 'broker',
    opening_balances: [{ currency: 'USD', amount: 1000 }]
  });
  assert.ok(accRes.status === 200 || accRes.status === 201, JSON.stringify(accRes.data));
  const accId = accRes.data.data.id;

  const etfRes = await req('POST', '/cartera/assets', {
    ticker: 'ZZVWRA',
    name: 'Test All-World ETF',
    asset_class: 'etf',
    category_id: coreCat.id,
    currency: 'USD',
    enrich: false
  });
  assert.equal(etfRes.status, 201);
  const etfId = etfRes.data.data.id;
  const etfListingId = etfRes.data.data.listings[0].id;

  // Set sector look-through on ETF
  const swRes = await req('PUT', `/cartera/assets/${etfId}`, {
    sector_weights: { Technology: 25, Financials: 15 }
  });
  assert.equal(swRes.status, 200);
  assert.deepEqual(swRes.data.data.sector_weights, { Technology: 25, Financials: 15 });

  // Invalid sector_weights (> 100%) -> 400
  const swBad = await req('PUT', `/cartera/assets/${etfId}`, {
    sector_weights: { Technology: 80, Financials: 30 }
  });
  assert.equal(swBad.status, 400);

  const stockRes = await req('POST', '/cartera/assets', {
    ticker: 'ZZMSFT',
    name: 'Test Compounder',
    asset_class: 'stock',
    category_id: compoundersCat.id,
    sector: 'Technology',
    currency: 'USD',
    enrich: false
  });
  assert.equal(stockRes.status, 201);
  const stockListingId = stockRes.data.data.listings[0].id;

  // Seed FX rate only if none exists for today, and clean it up afterwards to avoid polluting other tests
  const existingFx = await req('GET', '/accounts/fx-rates');
  const hadTodayCcl = (existingFx.data?.data || []).some((r) => r.date === hoy && r.rate_type === 'ccl');
  if (!hadTodayCcl) {
    await req('POST', '/accounts/fx-rates', { date: hoy, rate_type: 'ccl', ars_per_usd: 1200 });
  }

  await req('PUT', `/cartera/market/listings/${etfListingId}/price`, { price: 100, date: hoy });
  await req('PUT', `/cartera/market/listings/${stockListingId}/price`, { price: 100, date: hoy });

  const tr1 = await req('POST', '/cartera/trades', {
    listing_id: etfListingId,
    account_id: accId,
    trade_type: 'buy',
    quantity: '4',
    price: 100,
    fee: 0,
    date: hoy,
    time: null,
    notes: null
  });
  assert.equal(tr1.status, 201, JSON.stringify(tr1.data));

  const tr2 = await req('POST', '/cartera/trades', {
    listing_id: stockListingId,
    account_id: accId,
    trade_type: 'buy',
    quantity: '2',
    price: 100,
    fee: 0,
    date: hoy,
    time: null,
    notes: null
  });
  assert.equal(tr2.status, 201, JSON.stringify(tr2.data));

  // Remaining cash in accId = 400 USD. Create reservation of 250 USD for Oro
  const resCreate = await req('POST', '/cartera/strategy/reservations', {
    account_id: accId,
    currency: 'USD',
    amount: 250,
    target_category_id: oroCat.id,
    note: 'Compra escalonada oro'
  });
  assert.equal(resCreate.status, 201, JSON.stringify(resCreate.data));
  const reservationId = resCreate.data.data.id;

  // 4. GET /overview with active profile (Mi Plan) and compare with Agresivo
  const ovRes = await req('GET', '/cartera/strategy/overview?base=USD');
  assert.equal(ovRes.status, 200, JSON.stringify(ovRes.data));
  assert.equal(ovRes.data.data.profile.id, miPlan.id);

  const ov = ovRes.data.data.overview;
  const coreBlock = ov.blocks.find((b) => b.id === coreCat.id);
  const satBlock = ov.blocks.find((b) => b.name === 'Satélite');
  const oroBlock = ov.blocks.find((b) => b.id === oroCat.id);
  assert.ok(coreBlock.actual_pct > 0);
  assert.ok(satBlock.actual_pct > 0);
  assert.equal(satBlock.sub_blocks.length, 5);
  assert.equal(oroBlock.status, 'SIN_IMPLEMENTAR');
  assert.equal(oroBlock.reserved_cash_base, 250);
  assert.equal(ov.cash_row.reserved_cash_base, 250);

  // Compare with Agresivo profile via profile_id
  const ovAgr = await req('GET', `/cartera/strategy/overview?base=USD&profile_id=${agresivo.id}`);
  assert.equal(ovAgr.status, 200);
  assert.equal(ovAgr.data.data.profile.id, agresivo.id);

  // 5. Update targets and custom profile CRUD
  const customProf = await req('POST', '/cartera/strategy/profiles', {
    name: 'Perfil Custom Test',
    band_margin_pct: 1.0,
    max_single_asset_block_pct: 35,
    max_single_asset_portfolio_pct: 12,
    cash_min_pct: 5,
    cash_max_pct: 15
  });
  assert.equal(customProf.status, 201);
  const customId = customProf.data.data.id;

  const tgtRes = await req('PUT', `/cartera/strategy/profiles/${customId}/targets`, {
    targets: [
      { category_id: coreCat.id, min_pct: 40, target_pct: 50, max_pct: 60 }
    ]
  });
  assert.equal(tgtRes.status, 200);
  assert.equal(tgtRes.data.data.targets.length, 1);

  const actRes = await req('POST', `/cartera/strategy/profiles/${customId}/activate`);
  assert.equal(actRes.status, 200);
  assert.equal(actRes.data.data.is_active, true);

  // Delete custom profile -> should re-activate another profile automatically
  const delProf = await req('DELETE', `/cartera/strategy/profiles/${customId}`);
  assert.equal(delProf.status, 200);

  // Delete reservation
  const delRes = await req('DELETE', `/cartera/strategy/reservations/${reservationId}`);
  assert.equal(delRes.status, 200);

  if (!hadTodayCcl) {
    db.prepare("DELETE FROM fx_rates WHERE date = ? AND rate_type = 'ccl'").run(hoy);
  }
});

test('E4: virtual template preview (zero DB writes), 5 exact Satélite sub-factors, templates endpoint & custom roles CRUD', async () => {
  // Verify GET /templates returns all 5 templates including core_satellite with exact 5 Satélite sub-factors
  const tplsRes = await req('GET', '/cartera/strategy/templates');
  assert.equal(tplsRes.status, 200);
  const tpls = tplsRes.data.data;
  assert.ok(tpls.length >= 5);
  const cs = tpls.find((t) => t.id === 'core_satellite');
  assert.ok(cs);
  const satDef = cs.categories.find((c) => c.name === 'Satélite');
  assert.deepEqual(
    satDef.children.map((ch) => ch.name),
    [
      'Calidad / Compounders',
      'Tecnología y Plataformas',
      'Defensivas / Anticíclicas',
      'Cíclicas / Reales',
      'Crecimiento Asimétrico / Emergentes'
    ]
  );

  // Temporarily clear profiles to verify virtual template preview writes ZERO rows to DB
  const savedProfiles = db.prepare('SELECT * FROM cartera_strategy_profiles').all();
  const savedTargets = db.prepare('SELECT * FROM cartera_strategy_targets').all();
  db.prepare('DELETE FROM cartera_strategy_profiles').run();

  try {
    const virtRes = await req('GET', '/cartera/strategy/overview?base=USD&template_id=balanced_60_40');
    assert.equal(virtRes.status, 200, JSON.stringify(virtRes.data));
    assert.equal(virtRes.data.data.is_virtual_template, true);
    assert.equal(virtRes.data.data.template_id, 'balanced_60_40');
    assert.equal(virtRes.data.data.profile.name, 'Balanceado 60/40');
    // Confirm ZERO profiles were written to DB
    const countProfiles = db.prepare('SELECT COUNT(*) AS c FROM cartera_strategy_profiles').get().c;
    assert.equal(countProfiles, 0);
  } finally {
    // Restore profiles & targets
    const insP = db.prepare(`
      INSERT INTO cartera_strategy_profiles (id, name, is_active, band_margin_pct, max_single_asset_block_pct, max_single_asset_portfolio_pct, cash_min_pct, cash_max_pct, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of savedProfiles) {
      insP.run(p.id, p.name, p.is_active, p.band_margin_pct, p.max_single_asset_block_pct, p.max_single_asset_portfolio_pct, p.cash_min_pct, p.cash_max_pct, p.notes);
    }
    const insT = db.prepare('INSERT OR IGNORE INTO cartera_strategy_targets (profile_id, category_id, min_pct, target_pct, max_pct) VALUES (?, ?, ?, ?, ?)');
    for (const t of savedTargets) {
      insT.run(t.profile_id, t.category_id, t.min_pct, t.target_pct, t.max_pct);
    }
  }

  // Custom Roles CRUD
  const createRole = await req('POST', '/cartera/strategy/roles', {
    name: 'Flujo / Renta',
    color: '#06b6d4',
    behavior: 'structural',
    sort_order: 5
  });
  assert.equal(createRole.status, 201, JSON.stringify(createRole.data));
  const roleId = createRole.data.data.id;
  const roleSlug = createRole.data.data.slug;
  assert.equal(roleSlug, 'flujo_renta');

  // Create category using the custom role
  const catWithCustomRole = await req('POST', '/cartera/categories', {
    name: 'Dividendos Test E4',
    color: '#06b6d4',
    role_group: roleSlug
  });
  assert.equal(catWithCustomRole.status, 201, JSON.stringify(catWithCustomRole.data));
  const customCatId = catWithCustomRole.data.data.id;

  // Deleting role in use without reassign_to -> 409
  const delBlocked = await req('DELETE', `/cartera/strategy/roles/${roleId}`);
  assert.equal(delBlocked.status, 409);

  // Deleting role with reassign_to=risk -> 200 and category reassigned
  const delReassign = await req('DELETE', `/cartera/strategy/roles/${roleId}?reassign_to=risk`);
  assert.equal(delReassign.status, 200, JSON.stringify(delReassign.data));
  const updatedCat = db.prepare('SELECT role_group FROM cartera_categories WHERE id = ?').get(customCatId);
  assert.equal(updatedCat.role_group, 'risk');

  // Clean up test category
  await req('DELETE', `/cartera/categories/${customCatId}`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { db, initDatabase, migrateStrategyToPerProfile } from '../db.js';
import { todayISO } from '../utils/validation.js';
import accountsRouter from './accounts.js';
import carteraCatalogRouter from './carteraCatalog.js';
import carteraMarketRouter from './carteraMarket.js';
import carteraTradesRouter from './carteraTrades.js';
import carteraStrategyRouter from './carteraStrategy.js';
import carteraPortfolioRouter from './carteraPortfolio.js';
import settingsRouter from './settings.js';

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
  app.use('/api/settings', settingsRouter);
  app.use('/api/cartera/market', carteraMarketRouter);
  app.use('/api/cartera/strategy', carteraStrategyRouter);
  app.use('/api/cartera/portfolio', carteraPortfolioRouter);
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

  // Seed FX rate only if none exists for today, and clean it up afterwards in finally to avoid polluting other tests
  const existingFx = await req('GET', '/accounts/fx-rates');
  const hadTodayCcl = (existingFx.data?.data || []).some((r) => r.date === hoy && r.rate_type === 'ccl');
  if (!hadTodayCcl) {
    await req('POST', '/accounts/fx-rates', { date: hoy, rate_type: 'ccl', ars_per_usd: 1200 });
  }

  try {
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

    // 5. Update targets and custom profile CRUD (each profile owns its own categories)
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

    const customCatRes = await req('POST', '/cartera/categories', {
      profile_id: customId,
      name: 'Core',
      color: '#3b82f6',
      role_group: 'risk'
    });
    assert.equal(customCatRes.status, 201, JSON.stringify(customCatRes.data));
    const customCatId = customCatRes.data.data.id;

    const tgtRes = await req('PUT', `/cartera/strategy/profiles/${customId}/targets`, {
      targets: [
        { category_id: customCatId, min_pct: 40, target_pct: 50, max_pct: 60 }
      ]
    });
    assert.equal(tgtRes.status, 200, JSON.stringify(tgtRes.data));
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
  } finally {
    if (!hadTodayCcl) {
      db.prepare("DELETE FROM fx_rates WHERE date = ? AND rate_type = 'ccl'").run(hoy);
    }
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
  const savedRoles = db.prepare('SELECT * FROM cartera_role_groups').all();
  const savedCategories = db.prepare('SELECT * FROM cartera_categories ORDER BY parent_id IS NOT NULL, id ASC').all();
  const savedProfileAssets = db.prepare('SELECT * FROM cartera_profile_assets').all();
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
    // Restore profiles, roles, categories, profile_assets & targets
    const insP = db.prepare(`
      INSERT INTO cartera_strategy_profiles (id, name, is_active, band_margin_pct, max_single_asset_block_pct, max_single_asset_portfolio_pct, cash_min_pct, cash_max_pct, notes, playbook_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of savedProfiles) {
      insP.run(p.id, p.name, p.is_active, p.band_margin_pct, p.max_single_asset_block_pct, p.max_single_asset_portfolio_pct, p.cash_min_pct, p.cash_max_pct, p.notes, p.playbook_json ?? null);
    }
    const insR = db.prepare('INSERT OR IGNORE INTO cartera_role_groups (id, profile_id, slug, name, color, behavior, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const r of savedRoles) {
      insR.run(r.id, r.profile_id, r.slug, r.name, r.color, r.behavior, r.sort_order);
    }
    const insC = db.prepare('INSERT OR IGNORE INTO cartera_categories (id, profile_id, name, color, parent_id, role_group, sort_order, exit_rule) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const c of savedCategories) {
      insC.run(c.id, c.profile_id, c.name, c.color, c.parent_id, c.role_group, c.sort_order, c.exit_rule);
    }
    const insPA = db.prepare('INSERT OR IGNORE INTO cartera_profile_assets (profile_id, asset_id, category_id, model_weight_pct, conviction_tier, exit_rule, notes) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const pa of savedProfileAssets) {
      insPA.run(pa.profile_id, pa.asset_id, pa.category_id, pa.model_weight_pct, pa.conviction_tier, pa.exit_rule, pa.notes);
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

test('B1: migrateStrategyToPerProfile preserves active IDs, clones secondary profiles, migrates playbook and stays empty on clean DB', () => {
  const buildLegacyDb = () => {
    const mdb = new DatabaseSync(':memory:');
    mdb.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE cartera_role_groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL COLLATE NOCASE UNIQUE,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        behavior TEXT NOT NULL DEFAULT 'structural',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE cartera_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        color TEXT NOT NULL DEFAULT '#6366f1',
        parent_id INTEGER REFERENCES cartera_categories(id) ON DELETE SET NULL,
        role_group TEXT NOT NULL DEFAULT 'risk',
        sort_order INTEGER NOT NULL DEFAULT 0,
        exit_rule TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE cartera_assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        asset_class TEXT NOT NULL,
        category_id INTEGER REFERENCES cartera_categories(id) ON DELETE SET NULL,
        conviction_tier TEXT,
        exit_rule TEXT
      );
      CREATE TABLE cartera_strategy_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 0,
        band_margin_pct REAL NOT NULL DEFAULT 0.5,
        max_single_asset_block_pct REAL,
        max_single_asset_portfolio_pct REAL,
        cash_min_pct REAL NOT NULL DEFAULT 0,
        cash_max_pct REAL NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE cartera_strategy_targets (
        profile_id INTEGER NOT NULL,
        category_id INTEGER NOT NULL,
        min_pct REAL NOT NULL DEFAULT 0,
        target_pct REAL NOT NULL DEFAULT 0,
        max_pct REAL NOT NULL DEFAULT 0,
        PRIMARY KEY (profile_id, category_id),
        FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (category_id) REFERENCES cartera_categories(id) ON DELETE CASCADE
      );
    `);
    return mdb;
  };

  // Case A: Completely empty legacy DB -> zero seeds inserted
  const emptyDb = buildLegacyDb();
  const emptyRes = migrateStrategyToPerProfile(emptyDb);
  assert.equal(emptyRes.migrated, true);
  assert.equal(emptyDb.prepare('SELECT COUNT(*) AS c FROM cartera_strategy_profiles').get().c, 0);
  // Idempotent on second call
  assert.equal(migrateStrategyToPerProfile(emptyDb).migrated, false);
  emptyDb.close();

  // Case B: 0 profiles with legacy categories & classified asset -> auto-creates "Principal"
  const zeroProfDb = buildLegacyDb();
  zeroProfDb.prepare("INSERT INTO cartera_categories (id, name, role_group) VALUES (10, 'Core', 'risk')").run();
  zeroProfDb.prepare("INSERT INTO cartera_assets (id, name, asset_class, category_id, conviction_tier, exit_rule) VALUES (100, 'VWRA', 'etf', 10, 'tier_1', 'Hold forever')").run();
  zeroProfDb.prepare("INSERT INTO settings (key, value) VALUES ('cartera_strategy_playbook', '{\"principles\":\"Largo plazo\",\"rules\":[],\"roadmap\":[]}')").run();

  const zpRes = migrateStrategyToPerProfile(zeroProfDb);
  assert.equal(zpRes.migrated, true);
  const princ = zeroProfDb.prepare("SELECT * FROM cartera_strategy_profiles WHERE name = 'Principal'").get();
  assert.ok(princ && princ.is_active === 1);
  assert.ok(princ.playbook_json.includes('Largo plazo'));
  const cat10 = zeroProfDb.prepare('SELECT * FROM cartera_categories WHERE id = 10').get();
  assert.equal(cat10.profile_id, princ.id);
  const pa100 = zeroProfDb.prepare('SELECT * FROM cartera_profile_assets WHERE profile_id = ? AND asset_id = 100').get(princ.id);
  assert.equal(pa100.category_id, 10);
  assert.equal(pa100.conviction_tier, 'tier_1');
  zeroProfDb.close();

  // Case C: >= 2 profiles -> active keeps exact IDs, secondary gets cloned roles/categories/targets/profile_assets
  const multiDb = buildLegacyDb();
  multiDb.prepare("INSERT INTO cartera_strategy_profiles (id, name, is_active) VALUES (1, 'Mi Plan', 1), (2, 'Agresivo', 0)").run();
  multiDb.prepare("INSERT INTO cartera_role_groups (id, slug, name, behavior) VALUES (5, 'risk', 'Riesgo', 'structural')").run();
  multiDb.prepare("INSERT INTO cartera_categories (id, name, parent_id, role_group) VALUES (20, 'Satelite', NULL, 'risk'), (21, 'Compounders', 20, 'risk')").run();
  multiDb.prepare("INSERT INTO cartera_strategy_targets (profile_id, category_id, min_pct, target_pct, max_pct) VALUES (1, 20, 20, 25, 30), (2, 20, 35, 40, 45)").run();
  multiDb.prepare("INSERT INTO cartera_assets (id, name, asset_class, category_id, conviction_tier) VALUES (200, 'MSFT', 'stock', 21, 'tier_1')").run();

  const multiRes = migrateStrategyToPerProfile(multiDb);
  assert.equal(multiRes.migrated, true);
  // Active profile preserves exact category IDs 20 and 21
  assert.equal(multiDb.prepare('SELECT profile_id FROM cartera_categories WHERE id = 20').get().profile_id, 1);
  assert.equal(multiDb.prepare('SELECT profile_id, parent_id FROM cartera_categories WHERE id = 21').get().parent_id, 20);
  // Secondary profile has its own cloned categories with same names (UNIQUE(profile_id, name) works!)
  const secCats = multiDb.prepare('SELECT * FROM cartera_categories WHERE profile_id = 2 ORDER BY parent_id IS NOT NULL').all();
  assert.equal(secCats.length, 2);
  assert.equal(secCats[0].name, 'Satelite');
  assert.notEqual(secCats[0].id, 20);
  assert.equal(secCats[1].name, 'Compounders');
  assert.equal(secCats[1].parent_id, secCats[0].id);
  // Secondary profile target was remapped to its own Satelite category id
  const secTarget = multiDb.prepare('SELECT * FROM cartera_strategy_targets WHERE profile_id = 2').get();
  assert.equal(secTarget.category_id, secCats[0].id);
  assert.equal(secTarget.target_pct, 40);
  // Secondary profile asset assignment was cloned to its own Compounders category id
  const secPa = multiDb.prepare('SELECT * FROM cartera_profile_assets WHERE profile_id = 2 AND asset_id = 200').get();
  assert.equal(secPa.category_id, secCats[1].id);
  assert.equal(secPa.conviction_tier, 'tier_1');
  multiDb.close();
});

test('B1: backup v1.14 export/restore round-trip and legacy v1.13 restore retrocompatibility', async () => {
  // 1. Export current DB as v1.14
  const expRes = await req('GET', '/settings/backup');
  assert.equal(expRes.status, 200);
  assert.equal(expRes.data.version, '1.14');
  assert.ok(Array.isArray(expRes.data.cartera_profile_assets));
  const fullBackup = expRes.data;

  // 2. Round-trip restore v1.14
  const rest14 = await req('POST', '/settings/restore', fullBackup);
  assert.equal(rest14.status, 200, JSON.stringify(rest14.data));

  // 3. Simulate a legacy v1.13 backup (no profile_id on categories/roles, no cartera_profile_assets)
  const legacyBackup = {
    ...fullBackup,
    version: '1.13',
    cartera_strategy_profiles: [
      { id: 1, name: 'Legacy Active', is_active: 1, band_margin_pct: 0.5, cash_min_pct: 0, cash_max_pct: 5 },
      { id: 2, name: 'Legacy Alt', is_active: 0, band_margin_pct: 1.0, cash_min_pct: 0, cash_max_pct: 10 }
    ],
    cartera_role_groups: [
      { id: 1, slug: 'risk', name: 'Riesgo', color: '#3b82f6', behavior: 'structural', sort_order: 1 }
    ],
    cartera_categories: [
      { id: 50, name: 'Core Legacy', color: '#3b82f6', parent_id: null, role_group: 'risk', sort_order: 1, exit_rule: null }
    ],
    cartera_assets: [
      { id: 500, name: 'Legacy ETF', asset_class: 'etf', category_id: 50, conviction_tier: 'tier_1', exit_rule: 'Hold', is_active: 1 }
    ],
    cartera_listings: [],
    cartera_watchlist_items: [],
    cartera_prices: [],
    cartera_fundamentals: [],
    cartera_trades: [],
    cartera_llm_suggestions: [],
    cartera_position_exclusions: [],
    cartera_strategy_targets: [
      { profile_id: 1, category_id: 50, min_pct: 40, target_pct: 50, max_pct: 60 },
      { profile_id: 2, category_id: 50, min_pct: 60, target_pct: 70, max_pct: 80 }
    ],
    cartera_cash_reservations: []
  };
  delete legacyBackup.cartera_profile_assets;

  try {
    const rest13 = await req('POST', '/settings/restore', legacyBackup);
    assert.equal(rest13.status, 200, JSON.stringify(rest13.data));

    const p1Cats = db.prepare('SELECT * FROM cartera_categories WHERE profile_id = 1').all();
    const p2Cats = db.prepare('SELECT * FROM cartera_categories WHERE profile_id = 2').all();
    assert.equal(p1Cats.length, 1);
    assert.equal(p1Cats[0].id, 50);
    assert.equal(p2Cats.length, 1);
    assert.notEqual(p2Cats[0].id, 50);
    assert.equal(p2Cats[0].name, 'Core Legacy');

    const p1Pa = db.prepare('SELECT * FROM cartera_profile_assets WHERE profile_id = 1 AND asset_id = 500').get();
    assert.equal(p1Pa.category_id, 50);
    assert.equal(p1Pa.conviction_tier, 'tier_1');
    const p2Pa = db.prepare('SELECT * FROM cartera_profile_assets WHERE profile_id = 2 AND asset_id = 500').get();
    assert.equal(p2Pa.category_id, p2Cats[0].id);
  } finally {
    // Restore original test DB state
    await req('POST', '/settings/restore', fullBackup);
  }
});

test('B2: self-contained profiles lifecycle (from-template, clone, assets/model weights, transition, per-profile playbook, activate reconciliation, model snapshot)', async () => {
  const activeBefore = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE is_active = 1 LIMIT 1').get();
  assert.ok(activeBefore, 'Expected an active profile from prior tests');

  // 1. Create profile from-template while profiles already exist (no 409 on repeated block names like Oro)
  const tplRes = await req('POST', '/cartera/strategy/profiles/from-template', {
    template_id: 'all_weather',
    name: 'All-Weather B2 Test',
    activate: false
  });
  assert.equal(tplRes.status, 201, JSON.stringify(tplRes.data));
  const awId = tplRes.data.data.profile.id;
  assert.equal(tplRes.data.data.profile.is_active, false);
  assert.ok(tplRes.data.data.categories.some((c) => c.name === 'Oro'));

  // Blank template also works
  const blankRes = await req('POST', '/cartera/strategy/profiles/from-template', {
    template_id: 'blank',
    name: 'En Blanco B2 Test'
  });
  assert.equal(blankRes.status, 201, JSON.stringify(blankRes.data));
  const blankId = blankRes.data.data.profile.id;
  assert.equal(blankRes.data.data.categories.length, 0);

  // 2. Clone active profile -> is_active=0, isolated categories, targets, assets and playbook
  await req('PUT', `/cartera/strategy/playbook?profile_id=${activeBefore.id}`, {
    principles: 'Playbook del perfil activo',
    rules: [{ title: 'Regla Activa', detail: 'Solo del activo' }],
    roadmap: []
  });

  const cloneRes = await req('POST', `/cartera/strategy/profiles/${activeBefore.id}/clone`, {
    name: 'Experimento 2027 B2'
  });
  assert.equal(cloneRes.status, 201, JSON.stringify(cloneRes.data));
  const expId = cloneRes.data.data.id;
  assert.equal(cloneRes.data.data.is_active, false);

  // Verify playbook cloned & editing clone's playbook does NOT alter active profile's playbook
  const expPbBefore = await req('GET', `/cartera/strategy/playbook?profile_id=${expId}`);
  assert.equal(expPbBefore.data.data.principles, 'Playbook del perfil activo');

  await req('PUT', `/cartera/strategy/playbook?profile_id=${expId}`, {
    principles: 'Playbook aislado del experimento',
    rules: [],
    roadmap: []
  });
  const activePbAfter = await req('GET', `/cartera/strategy/playbook?profile_id=${activeBefore.id}`);
  assert.equal(activePbAfter.data.data.principles, 'Playbook del perfil activo');

  // 3. Assign assets & model weights in All-Weather draft profile without touching active profile
  const awAssetsBefore = await req('GET', `/cartera/strategy/profiles/${awId}/assets`);
  assert.equal(awAssetsBefore.status, 200);
  const awCats = awAssetsBefore.data.data.categories;
  const awAccCat = awCats.find((c) => c.name === 'Acciones Globales');
  const awOroCat = awCats.find((c) => c.name === 'Oro');
  const firstAsset = awAssetsBefore.data.data.items[0];
  assert.ok(firstAsset, 'Expected at least 1 asset in catalog');

  // Exceeding 100% model weights -> 400
  const badWeightRes = await req('PUT', `/cartera/strategy/profiles/${awId}/assets`, {
    items: [{ asset_id: firstAsset.asset_id, category_id: awAccCat.id, model_weight_pct: 105 }]
  });
  assert.equal(badWeightRes.status, 400);

  // Valid assignment
  const saveAssetsRes = await req('PUT', `/cartera/strategy/profiles/${awId}/assets`, {
    items: [{
      asset_id: firstAsset.asset_id,
      category_id: awOroCat.id,
      model_weight_pct: 60,
      conviction_tier: 'tier_2',
      exit_rule: 'Salir si oro > 20%'
    }]
  });
  assert.equal(saveAssetsRes.status, 200, JSON.stringify(saveAssetsRes.data));
  assert.equal(saveAssetsRes.data.data.sum_model_weight_pct, 60);

  // Active profile asset classification must be untouched
  const activeAsset = await req('GET', `/cartera/assets/${firstAsset.asset_id}`);
  assert.notEqual(activeAsset.data.data.category_id, awOroCat.id);

  // 4. Transition simulator on All-Weather draft
  const trRes = await req('GET', `/cartera/strategy/profiles/${awId}/transition?base=USD`);
  assert.equal(trRes.status, 200, JSON.stringify(trRes.data));
  assert.equal(trRes.data.data.summary.has_model_weights, true);
  assert.equal(trRes.data.data.summary.sum_model_weight_pct, 60);
  assert.ok(Array.isArray(trRes.data.data.blocks) && trRes.data.data.blocks.length >= 5);

  // 5. Model snapshot for All-Weather draft
  const snapModelRes = await req('GET', `/cartera/portfolio/snapshot?profile_id=${awId}&source_mode=model`);
  assert.equal(snapModelRes.status, 200, JSON.stringify(snapModelRes.data));
  assert.equal(snapModelRes.data.data.snapshot.meta.source_mode, 'model');
  assert.equal(snapModelRes.data.data.snapshot.current_holdings.length, 1);
  assert.equal(snapModelRes.data.data.snapshot.current_holdings[0].model_weight_pct, 60);

  // 6. Activate profile with cash reservation reconciliation
  const brokerAcc = db.prepare("SELECT id FROM accounts WHERE type IN ('broker', 'exchange') AND is_active = 1 LIMIT 1").get();
  const activeOnlyCat = db.prepare('SELECT id FROM cartera_categories WHERE profile_id = ? LIMIT 1').get(activeBefore.id);
  const resCreated = await req('POST', '/cartera/strategy/reservations', {
    account_id: brokerAcc.id,
    currency: 'USD',
    amount: 50,
    target_category_id: activeOnlyCat.id,
    note: 'Reserva para reconciliar'
  });
  assert.equal(resCreated.status, 201);
  const resId = resCreated.data.data.id;

  // Activate blank profile (has no matching category) -> unlinks target_category_id with warning
  const actBlank = await req('POST', `/cartera/strategy/profiles/${blankId}/activate`);
  assert.equal(actBlank.status, 200, JSON.stringify(actBlank.data));
  assert.ok(Array.isArray(actBlank.data.warnings) && actBlank.data.warnings.length > 0);
  const resRowAfter = db.prepare('SELECT target_category_id FROM cartera_cash_reservations WHERE id = ?').get(resId);
  assert.equal(resRowAfter.target_category_id, null);

  // Restore original active profile, reset its playbook and clean up test artifacts
  await req('POST', `/cartera/strategy/profiles/${activeBefore.id}/activate`);
  db.prepare('UPDATE cartera_strategy_profiles SET playbook_json = NULL WHERE id = ?').run(activeBefore.id);
  await req('DELETE', `/cartera/strategy/reservations/${resId}`);
  await req('DELETE', `/cartera/strategy/profiles/${awId}`);
  await req('DELETE', `/cartera/strategy/profiles/${blankId}`);
  await req('DELETE', `/cartera/strategy/profiles/${expId}`);
});

test('Plan 02b: profile risk_caps validation, clone preserves risk_caps_json & default_risk_level, and overview returns concentrations.risk', async () => {
  // Invalid risk_caps -> 400
  const badProf = await req('POST', '/cartera/strategy/profiles', {
    name: 'Bad Risk Caps Profile',
    risk_caps: { high_max_pct: 150 }
  });
  assert.equal(badProf.status, 400);

  // Create valid profile with risk_caps
  const createRes = await req('POST', '/cartera/strategy/profiles', {
    name: 'Risk Model Test Profile',
    risk_caps: {
      high_max_pct: 15,
      very_high_max_pct: 5,
      high_and_very_high_max_pct: 15
    }
  });
  assert.equal(createRes.status, 201, JSON.stringify(createRes.data));
  const profId = createRes.data.data.id;
  assert.equal(createRes.data.data.risk_caps.high_max_pct, 15);
  assert.equal(createRes.data.data.risk_caps.very_high_max_pct, 5);
  assert.equal(createRes.data.data.risk_caps.high_and_very_high_max_pct, 15);
  assert.equal(createRes.data.data.risk_caps.low_max_pct, null);

  // Add category with default_risk_level in this profile
  const catRes = await req('POST', '/cartera/categories', {
    profile_id: profId,
    name: 'Core Riesgo Moderado',
    color: '#3b82f6',
    role_group: 'risk',
    default_risk_level: 'moderate'
  });
  assert.equal(catRes.status, 201, JSON.stringify(catRes.data));
  assert.equal(catRes.data.data.default_risk_level, 'moderate');

  // Clone profile -> preserves risk_caps and category default_risk_level
  const cloneRes = await req('POST', `/cartera/strategy/profiles/${profId}/clone`, {
    name: 'Risk Model Clone Profile'
  });
  assert.equal(cloneRes.status, 201, JSON.stringify(cloneRes.data));
  const cloneId = cloneRes.data.data.id;
  assert.equal(cloneRes.data.data.risk_caps.high_and_very_high_max_pct, 15);
  assert.equal(cloneRes.data.data.risk_caps.very_high_max_pct, 5);

  const clonedCatsRes = await req('GET', `/cartera/categories?profile_id=${cloneId}`);
  assert.equal(clonedCatsRes.status, 200);
  const clonedCat = clonedCatsRes.data.data.find((c) => c.name === 'Core Riesgo Moderado');
  assert.ok(clonedCat);
  assert.equal(clonedCat.default_risk_level, 'moderate');

  // Overview returns concentrations.risk with caps
  const ovRes = await req('GET', `/cartera/strategy/overview?profile_id=${profId}`);
  assert.equal(ovRes.status, 200);
  assert.ok(ovRes.data.data.overview.concentrations.risk);
  assert.equal(ovRes.data.data.overview.concentrations.risk.caps.high_and_very_high_max_pct, 15);
  assert.equal(ovRes.data.data.overview.concentrations.risk.rows.length, 4);

  // Update risk_caps via PUT
  const putRes = await req('PUT', `/cartera/strategy/profiles/${profId}`, {
    risk_caps: { high_max_pct: 20, very_high_max_pct: null, high_and_very_high_max_pct: 22 }
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.data.data.risk_caps.high_max_pct, 20);
  assert.equal(putRes.data.data.risk_caps.very_high_max_pct, null);
  assert.equal(putRes.data.data.risk_caps.high_and_very_high_max_pct, 22);

  // Clean up
  await req('DELETE', `/cartera/strategy/profiles/${cloneId}`);
  await req('DELETE', `/cartera/strategy/profiles/${profId}`);
});

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { initDatabase, db } from '../db.js';
import { buildPublicPortfolioSnapshot, renderSnapshotMarkdown } from './carteraSnapshot.js';
import carteraCatalogRouter from '../routes/carteraCatalog.js';
import carteraStrategyRouter from '../routes/carteraStrategy.js';
import carteraPortfolioRouter from '../routes/carteraPortfolio.js';

function makeFixture() {
  const portfolio = {
    summary: {
      base: 'USD',
      total_value: 47381.25,
      positions_value: 38839.25,
      cost: 30297.25,
      unrealized_pnl: 8542.0,
      unrealized_return: 0.2819,
      cash: { ARS: 0, USD: 8542.0, USDT: 0 },
      cash_base: 8542.0,
      cash_weight: 0.1803,
      positions_count: 2,
      price_missing_count: 0
    },
    rows: [
      {
        asset_id: 10,
        ticker: 'VWRA.L',
        name: 'Vanguard FTSE All-World',
        asset_class: 'etf',
        sector: null,
        sector_weights: { Technology: 25, Financials: 15 },
        category: { id: 1, name: 'Core', color: '#3b82f6', parent_id: null, role_group: 'risk', parent: null },
        my_call: 'BUY',
        conviction_tier: 'tier_1',
        exit_rule: 'Nunca vender salvo cambio fiscal estructural',
        llm_suggestion: { final_recommendation: 'CONVICTION_BUY', verdict: 'BUY', stressed_intrinsic_value: null },
        price: { price: 135.5, currency: 'USD' },
        fundamentals: { roic: null, pe_forward: 17.5, dcf: null },
        quantity: '142.3456',
        avg_price_base: 112.11,
        value_base: 19287.83,
        cost_base: 15958.37,
        unrealized_pnl_base: 3329.46,
        unrealized_return: 0.2086,
        weight: 0.4071,
        positions: [
          { listing_id: 100, account_id: 1, account_name: 'IBKR Cuenta Secreta', quantity: '142.3456', value_base: 19287.83 }
        ]
      },
      {
        asset_id: 11,
        ticker: 'MSFT',
        name: 'Microsoft Corp',
        asset_class: 'stock',
        sector: 'Technology',
        sector_weights: null,
        category: {
          id: 3,
          name: 'Compounders',
          color: '#a855f7',
          parent_id: 2,
          role_group: 'risk',
          parent: { id: 2, name: 'Satélite', color: '#8b5cf6', role_group: 'risk' }
        },
        my_call: 'HOLD',
        conviction_tier: 'tier_1',
        exit_rule: 'Recortar si supera 15% de cartera o ROIC < 18%',
        llm_suggestion: { final_recommendation: 'GROWTH_HOLD', verdict: 'HOLD', stressed_intrinsic_value: 410 },
        price: { price: 420.0, currency: 'USD' },
        fundamentals: { roic: 0.291, pe_forward: 31.2, dcf: { primary_lens: 'COMPOUNDER_QARP', margin_of_safety: -0.042 } },
        quantity: '46.551',
        avg_price_base: 308.02,
        value_base: 19551.42,
        cost_base: 14338.88,
        unrealized_pnl_base: 5212.54,
        unrealized_return: 0.3635,
        weight: 0.4126,
        positions: [
          { listing_id: 101, account_id: 2, account_name: 'Binance Personal', quantity: '46.551', value_base: 19551.42 }
        ]
      }
    ],
    cash_by_account: [
      { account_id: 1, account_name: 'IBKR Cuenta Secreta', ARS: 0, USD: 8542, USDT: 0, cash_base: 8542 }
    ],
    third_party: {
      total_value_base: 9876.54,
      groups: [
        { id: 1, name: 'Juli', color: '#f59e0b', total_value_base: 5000, positions: [{ ticker: 'AAPL', value_base: 5000 }] },
        { id: 2, name: 'Luna', color: '#10b981', total_value_base: 4876.54, positions: [{ ticker: 'SPY', value_base: 4876.54 }] }
      ]
    }
  };

  const profile = {
    id: 1,
    name: 'Mi Plan',
    band_margin_pct: 0.5,
    max_single_asset_block_pct: 40,
    max_single_asset_portfolio_pct: 15,
    cash_min_pct: 5,
    cash_max_pct: 15
  };

  const strategyOverview = {
    totals: { base: 'USD', exclude_tactical: false },
    blocks: [
      {
        id: 1,
        name: 'Core',
        role_group: 'risk',
        value_base: 19287.83,
        actual_pct: 40.71,
        min_pct: 40,
        target_pct: 42.5,
        max_pct: 45,
        delta_to_target_base: 849.2,
        status: { code: 'EN_RANGO_IDEAL', label: 'En rango ideal' },
        exit_rule: null,
        sub_blocks: []
      },
      {
        id: 2,
        name: 'Satélite',
        role_group: 'risk',
        value_base: 19551.42,
        actual_pct: 41.26,
        min_pct: 20,
        target_pct: 22.5,
        max_pct: 25,
        delta_to_target_base: -8890.64,
        status: { code: 'SOBREPONDERADO', label: 'Sobreponderado' },
        exit_rule: 'Rebalancear si excede 25%',
        sub_blocks: [
          {
            id: 3,
            name: 'Compounders',
            value_base: 19551.42,
            internal_pct: 100,
            portfolio_pct: 41.26,
            min_pct: 25,
            target_pct: 30,
            max_pct: 35,
            status: { code: 'SOBREPONDERADO', label: 'Sobreponderado' }
          }
        ]
      }
    ],
    unclassified: null,
    cash_row: {
      actual_pct: 18.03,
      free_pct: 12.03,
      reserved_pct: 6.0,
      total_base: 8542.0,
      free_base: 5700.0,
      reserved_base: 2842.0
    },
    concentrations: {
      single_asset: {
        alerts: [
          {
            ticker: 'MSFT',
            name: 'Microsoft Corp',
            block_name: 'Satélite',
            value_base: 19551.42,
            weight_block_pct: 100,
            weight_portfolio_pct: 41.26,
            exceeds_block_cap: true,
            exceeds_portfolio_cap: true
          }
        ]
      },
      sectors: {
        rows: [
          { sector: 'Technology', direct_pct: 41.26, etf_lookthrough_pct: 10.18, estimated_total_pct: 51.44 },
          { sector: 'Financials', direct_pct: 0, etf_lookthrough_pct: 6.11, estimated_total_pct: 6.11 }
        ],
        etfs_missing_lookthrough: []
      }
    }
  };

  const watchlists = [
    {
      id: 1,
      name: 'Compounders en Espera',
      items: [
        {
          id: 99,
          ticker: 'COST',
          name: 'Costco Wholesale',
          conviction_tier: 'tier_2',
          my_call: 'BUY',
          fundamentals: { roic: 0.248, dcf: { primary_lens: 'COMPOUNDER_QARP', margin_of_safety: 0.065, reverse_dcf: { expectations_gap: 0.023 } } },
          llm_suggestion: { final_recommendation: 'CONVICTION_BUY' },
          watchlist_note: 'Esperar corrección de múltiplo'
        }
      ]
    }
  ];

  const playbook = {
    principles: 'Invertir en calidad a largo plazo con disciplina Core-Satellite.',
    rules: [
      { id: 'r1', title: 'Regla de Cash', detail: 'No desplegar más de 25% del cash libre en un solo mes.' }
    ],
    roadmap: [
      { id: 'm1', title: 'Completar bloque Cobertura Real (Oro)', status: 'in_progress', target_date: '2027-Q1', notes: 'DCA mensual en IAU' }
    ]
  };

  return { portfolio, profile, strategyOverview, watchlists, playbook };
}

describe('carteraSnapshot (pure + strict privacy)', () => {
  it('Private Mode (default) strips ALL monetary amounts, quantities, account names and third-party custody', () => {
    const fixture = makeFixture();
    const snap = buildPublicPortfolioSnapshot({
      ...fixture,
      includeAmounts: false,
      asOfDate: '2026-12-01'
    });
    const md = renderSnapshotMarkdown(snap);
    const jsonStr = JSON.stringify(snap);

    assert.equal(snap.meta.mode, 'private');

    // Alignment with C6_comite_estrategias_llm.md
    assert.ok(snap.strategy_profile);
    assert.equal(snap.strategy_profile.name, 'Mi Plan');
    assert.equal(snap.portfolio_metrics.positions_count, 2);
    assert.equal(snap.portfolio_metrics.cash_weight_pct, 18.03);
    assert.equal(snap.portfolio_metrics.weighted_avg_roic_pct, 29.1);
    assert.equal(snap.current_holdings.length, 2);
    assert.equal(snap.watchlist_candidates.length, 1);

    // Conviction & exit_rule preserved orthogonally to my_call
    const msft = snap.current_holdings.find((h) => h.ticker === 'MSFT');
    assert.equal(msft.conviction_tier, 'tier_1');
    assert.equal(msft.my_call, 'HOLD');
    assert.equal(msft.exit_rule, 'Recortar si supera 15% de cartera o ROIC < 18%');
    assert.equal(msft.value_base, undefined);
    assert.equal(msft.cost_base, undefined);
    assert.equal(msft.quantity, undefined);
    assert.equal(msft.avg_price_base, undefined);

    // STRICT PRIVACY CHECKS across BOTH JSON and Markdown
    const forbiddenTokens = [
      '47381', '47,381',
      '38839', '38,839',
      '19287', '19,287',
      '19551', '19,551',
      '8542', '8,542',
      '9876', '9,876',
      '142.3456', '46.551',
      'IBKR Cuenta Secreta',
      'Binance Personal',
      'Juli',
      'Luna',
      'USD 47',
      'USD 19'
    ];
    for (const token of forbiddenTokens) {
      assert.ok(!jsonStr.includes(token), `Private JSON leaked forbidden token: ${token}`);
      assert.ok(!md.includes(token), `Private Markdown leaked forbidden token: ${token}`);
    }

    // Verify useful content IS present in Markdown
    assert.ok(md.includes('Modo de exportación:** Privado'));
    assert.ok(md.includes('VWRA.L'));
    assert.ok(md.includes('MSFT'));
    assert.ok(md.includes('Tier 1 (Alta)'));
    assert.ok(md.includes('Recortar si supera 15% de cartera o ROIC < 18%'));
    assert.ok(md.includes('Compounders'));
    assert.ok(md.includes('COST'));
    assert.ok(md.includes('Regla de Cash'));
    assert.ok(md.includes('Completar bloque Cobertura Real (Oro)'));
  });

  it('Full Mode (includeAmounts: true) includes monetary values and quantities while still excluding third-party custody', () => {
    const fixture = makeFixture();
    const snap = buildPublicPortfolioSnapshot({
      ...fixture,
      includeAmounts: true,
      asOfDate: '2026-12-01'
    });
    const md = renderSnapshotMarkdown(snap);

    assert.equal(snap.meta.mode, 'full');
    assert.equal(snap.portfolio_metrics.total_value_base, 47381.25);
    assert.equal(snap.current_holdings[0].quantity, '142.3456');
    assert.equal(snap.current_holdings[0].value_base, 19287.83);
    assert.ok(md.includes('USD 47,381.25'));
    assert.ok(md.includes('142.3456'));
    assert.ok(!md.includes('Juli'));
    assert.ok(!md.includes('Luna'));
  });
});

describe('C6-E3 HTTP integration (conviction, playbook, snapshot)', () => {
  let server;
  let baseUrl;
  let assetId;

  before(async () => {
    initDatabase();
    const app = express();
    app.use(express.json());
    app.use('/api/cartera', carteraCatalogRouter);
    app.use('/api/cartera/strategy', carteraStrategyRouter);
    app.use('/api/cartera/portfolio', carteraPortfolioRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    // Seed 1 asset via DB directly for test isolation
    const info = db.prepare(`
      INSERT INTO cartera_assets (name, asset_class, my_call)
      VALUES ('Test Governance Corp', 'stock', 'BUY')
    `).run();
    assetId = Number(info.lastInsertRowid);
    db.prepare(`
      INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, is_primary)
      VALUES (?, 'TGOV', 'US', 'USD', 1)
    `).run(assetId);
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it('PUT /api/cartera/assets/:id updates conviction_tier & exit_rule without altering my_call', async () => {
    const badRes = await fetch(`${baseUrl}/api/cartera/assets/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conviction_tier: 'tier_99' })
    });
    assert.equal(badRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/cartera/assets/${assetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conviction_tier: 'tier_2',
        exit_rule: 'Vender si pierde ventaja competitiva'
      })
    });
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.data.conviction_tier, 'tier_2');
    assert.equal(body.data.exit_rule, 'Vender si pierde ventaja competitiva');
    assert.equal(body.data.my_call, 'BUY');
  });

  it('GET/PUT /api/cartera/strategy/playbook persists principles, rules and roadmap', async () => {
    const emptyRes = await fetch(`${baseUrl}/api/cartera/strategy/playbook`);
    assert.equal(emptyRes.status, 200);
    const emptyData = (await emptyRes.json()).data;
    assert.deepEqual(emptyData.rules, []);
    assert.deepEqual(emptyData.roadmap, []);

    const invalidRes = await fetch(`${baseUrl}/api/cartera/strategy/playbook`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rules: [{ title: '', detail: 'Sin título' }] })
    });
    assert.equal(invalidRes.status, 400);

    const saveRes = await fetch(`${baseUrl}/api/cartera/strategy/playbook`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        principles: 'Disciplina de bandas Core-Satellite.',
        rules: [{ title: 'Rebalanceo trimestral', detail: 'Revisar solo cuando salga de banda ±m.' }],
        roadmap: [{ title: 'Sumar ETF Oro', status: 'pending', target_date: '2027-03', notes: 'Meta 7.5%' }]
      })
    });
    assert.equal(saveRes.status, 200);
    const saved = (await saveRes.json()).data;
    assert.equal(saved.principles, 'Disciplina de bandas Core-Satellite.');
    assert.equal(saved.rules.length, 1);
    assert.equal(saved.roadmap.length, 1);
    assert.ok(saved.updated_at);
  });

  it('GET /api/cartera/portfolio/snapshot defaults to private mode and supports format=md', async () => {
    const jsonRes = await fetch(`${baseUrl}/api/cartera/portfolio/snapshot`);
    assert.equal(jsonRes.status, 200);
    const body = await jsonRes.json();
    assert.equal(body.success, true);
    assert.equal(body.data.mode, 'private');
    assert.ok(body.data.filename.includes('privado'));
    assert.ok(body.data.markdown.includes('# Snapshot de Cartera'));
    assert.ok(body.data.markdown.includes('Disciplina de bandas Core-Satellite.'));

    const mdRes = await fetch(`${baseUrl}/api/cartera/portfolio/snapshot?format=md`);
    assert.equal(mdRes.status, 200);
    assert.ok(mdRes.headers.get('content-type').includes('text/markdown'));
    const mdText = await mdRes.text();
    assert.ok(mdText.includes('# Snapshot de Cartera'));
  });

  it('B2: sourceMode=model builds theoretical strategy snapshot with model weights, weighted multiples and strict privacy', () => {
    const fixture = makeFixture();
    const modelAssets = [
      {
        id: 10,
        ticker: 'VWRA.L',
        name: 'Vanguard FTSE All-World',
        asset_class: 'etf',
        sector: null,
        sector_weights: { Technology: 25, Financials: 15 },
        category: { id: 1, name: 'Core', parent_id: null, parent: null },
        conviction_tier: 'tier_1',
        my_call: 'BUY',
        exit_rule: 'Hold',
        model_weight_pct: 60,
        fundamentals: { roic: null, pe_forward: 18 }
      },
      {
        id: 11,
        ticker: 'MSFT',
        name: 'Microsoft Corp',
        asset_class: 'stock',
        sector: 'Technology',
        sector_weights: null,
        category: { id: 3, name: 'Compounders', parent_id: 2, parent: { id: 2, name: 'Satélite' } },
        conviction_tier: 'tier_1',
        my_call: 'HOLD',
        exit_rule: 'Recortar >15%',
        model_weight_pct: 40,
        fundamentals: { roic: 0.30, pe_forward: 30 }
      }
    ];

    const snap = buildPublicPortfolioSnapshot({
      ...fixture,
      includeAmounts: true, // Must be forced to private in model mode!
      sourceMode: 'model',
      modelAssets,
      asOfDate: '2026-12-21'
    });
    assert.equal(snap.meta.source_mode, 'model');
    assert.equal(snap.meta.mode, 'private');
    assert.equal(snap.portfolio_metrics.positions_count, 2);
    assert.equal(snap.portfolio_metrics.weighted_avg_roic_pct, 30);
    assert.equal(snap.portfolio_metrics.weighted_avg_pe_forward, 22.8); // 0.6*18 + 0.4*30 = 22.8
    assert.equal(snap.portfolio_metrics.sector_weights_pct.Technology, 55); // 40 direct + 60*0.25 = 55
    assert.equal(snap.portfolio_metrics.total_value_base, undefined);

    const md = renderSnapshotMarkdown(snap);
    assert.ok(md.includes('# Snapshot de Estrategia Modelo'));
    assert.ok(md.includes('## 4. Activos de la Estrategia Modelo'));
    assert.ok(!md.includes('47381'));
    assert.ok(!md.includes('IBKR Cuenta Secreta'));
  });

  it('Plan 02b: Snapshot includes risk_exposure in both Real (Private) and Model modes without leaking monetary amounts', () => {
    const fixture = makeFixture();
    fixture.strategyOverview.concentrations.risk = {
      caps: { low_max_pct: null, moderate_max_pct: null, high_max_pct: 15, very_high_max_pct: 5, high_and_very_high_max_pct: 15 },
      rows: [
        { level: 'low', label: 'Bajo', value_base: 10000, actual_pct: 20, max_pct: null, exceeds_cap: false, assets_count: 1, assets: [] },
        { level: 'moderate', label: 'Moderado', value_base: 22000, actual_pct: 44, max_pct: null, exceeds_cap: false, assets_count: 2, assets: [] },
        { level: 'high', label: 'Alto', value_base: 6000, actual_pct: 12, max_pct: 15, exceeds_cap: false, assets_count: 1, assets: [] },
        { level: 'very_high', label: 'Muy Alto', value_base: 2500, actual_pct: 5, max_pct: 5, exceeds_cap: false, assets_count: 1, assets: [] }
      ],
      unclassified: null,
      cash_row: { value_base: 9500, actual_pct: 19 },
      combined_high: { actual_pct: 17, value_base: 8500, max_pct: 15, exceeds_cap: true },
      alerts: [{ type: 'combined_high', level: 'high_and_very_high', label: 'Alto + Muy Alto', actual_pct: 17, max_pct: 15, excess_pct: 2 }]
    };

    const realPrivate = buildPublicPortfolioSnapshot({ ...fixture, includeAmounts: false, asOfDate: '2026-12-22' });
    assert.ok(realPrivate.concentrations.risk_exposure);
    assert.equal(realPrivate.concentrations.risk_exposure.combined_high.actual_pct, 17);
    assert.equal(realPrivate.concentrations.risk_exposure.combined_high.value_base, undefined);
    assert.equal(realPrivate.concentrations.risk_exposure.rows[0].value_base, undefined);
    assert.equal(realPrivate.concentrations.risk_exposure.cash_row.value_base, undefined);

    const realMd = renderSnapshotMarkdown(realPrivate);
    assert.ok(realMd.includes('### Exposición por Nivel de Riesgo'));
    assert.ok(realMd.includes('Efectivo / Liquidez'));
    assert.ok(realMd.includes('Acumulado Alto + Muy Alto'));
    assert.ok(!realMd.includes('22,000'));
    assert.ok(!realMd.includes('10,000'));

    // Model mode risk exposure weighted by model_weight_pct
    const modelProfile = {
      ...fixture.profile,
      risk_caps: { low_max_pct: null, moderate_max_pct: null, high_max_pct: 20, very_high_max_pct: 5, high_and_very_high_max_pct: 15 }
    };
    const modelAssets = [
      { id: 1, ticker: 'VWRA', name: 'All-World', asset_class: 'etf', effective_risk_level: 'moderate', model_weight_pct: 70, category: { id: 1, name: 'Core' } },
      { id: 2, ticker: 'BTC', name: 'Bitcoin', asset_class: 'crypto', effective_risk_level: 'high', model_weight_pct: 12, category: { id: 2, name: 'Asimétrico' } },
      { id: 3, ticker: 'SPEC', name: 'Spec Stock', asset_class: 'stock', effective_risk_level: 'very_high', model_weight_pct: 8, category: { id: 2, name: 'Asimétrico' } }
    ];
    const modelSnap = buildPublicPortfolioSnapshot({
      ...fixture,
      profile: modelProfile,
      includeAmounts: true,
      sourceMode: 'model',
      modelAssets,
      asOfDate: '2026-12-22'
    });
    const mRisk = modelSnap.concentrations.risk_exposure;
    assert.ok(mRisk);
    assert.equal(mRisk.rows.find((r) => r.level === 'moderate').actual_pct, 70);
    assert.equal(mRisk.rows.find((r) => r.level === 'very_high').exceeds_cap, true);
    assert.equal(mRisk.combined_high.actual_pct, 20);
    assert.equal(mRisk.combined_high.exceeds_cap, true);
    assert.equal(mRisk.alerts.length, 2);
    const modelMd = renderSnapshotMarkdown(modelSnap);
    assert.ok(modelMd.includes('### Exposición por Nivel de Riesgo'));
    assert.ok(modelMd.includes('Alerta de Riesgo'));
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStatus,
  computeStrategyOverview,
  computeProfileTransition,
  buildVirtualTemplateState,
  listStrategyTemplates,
  resolveEffectiveRiskLevel
} from './carteraStrategy.js';

test('evaluateStatus handles all states and symmetric band margin ±m', () => {
  // Band 40..45 with m = 0.5 -> [40-0.5, 40+0.5] = [39.5, 40.5] EN_PISO; [44.5, 45.5] EN_TECHO
  assert.equal(evaluateStatus(0, 40, 45, 'risk', 0.5), 'SIN_IMPLEMENTAR');
  assert.equal(evaluateStatus(39.4, 40, 45, 'risk', 0.5), 'EN_CONSTRUCCION');
  assert.equal(evaluateStatus(39.5, 40, 45, 'risk', 0.5), 'EN_PISO');
  assert.equal(evaluateStatus(40.5, 40, 45, 'risk', 0.5), 'EN_PISO');
  assert.equal(evaluateStatus(42.5, 40, 45, 'risk', 0.5), 'EN_RANGO_IDEAL');
  assert.equal(evaluateStatus(44.5, 40, 45, 'risk', 0.5), 'EN_TECHO');
  assert.equal(evaluateStatus(45.5, 40, 45, 'risk', 0.5), 'EN_TECHO');
  assert.equal(evaluateStatus(45.6, 40, 45, 'risk', 0.5), 'SOBREPONDERADO');

  // Tactical and discarded
  assert.equal(evaluateStatus(5, 0, 0, 'tactical', 0.5), 'TEMPORAL');
  assert.equal(evaluateStatus(0, 0, 0, 'tactical', 0.5), 'CERRADO');
  assert.equal(evaluateStatus(0, 0, 0, 'discarded', 0.5), 'DESCARTADO');
  assert.equal(evaluateStatus(10, 0, 0, 'defense', 0.5), 'INFORMATIVO');

  // Narrow band guard: min=10, max=11, requested m=2 -> effective m clamped to 0.49
  assert.equal(evaluateStatus(10.5, 10, 11, 'risk', 2), 'EN_RANGO_IDEAL');
  assert.equal(evaluateStatus(10.4, 10, 11, 'risk', 2), 'EN_PISO');
  assert.equal(evaluateStatus(10.6, 10, 11, 'risk', 2), 'EN_TECHO');
});

test('computeStrategyOverview rolls up 2-level blocks, base-100% sub-blocks, tactical exclusion, cash reservations and concentrations', () => {
  const categories = [
    { id: 1, name: 'Core', color: '#3b82f6', parent_id: null, role_group: 'risk', sort_order: 1 },
    { id: 2, name: 'Satélite', color: '#8b5cf6', parent_id: null, role_group: 'risk', sort_order: 2 },
    { id: 21, name: 'Compounders', color: '#a855f7', parent_id: 2, role_group: 'risk', sort_order: 1 },
    { id: 22, name: 'Value', color: '#ec4899', parent_id: 2, role_group: 'risk', sort_order: 2 },
    { id: 3, name: 'Oro', color: '#eab308', parent_id: null, role_group: 'defense', sort_order: 3 },
    { id: 4, name: 'Táctico', color: '#64748b', parent_id: null, role_group: 'tactical', sort_order: 4 },
    { id: 5, name: 'Descartado', color: '#94a3b8', parent_id: null, role_group: 'discarded', sort_order: 5 }
  ];

  const profile = {
    id: 1,
    name: 'Mi Plan',
    band_margin_pct: 0.5,
    max_single_asset_block_pct: 40,
    max_single_asset_portfolio_pct: 15,
    cash_min_pct: 0,
    cash_max_pct: 0
  };

  const targets = [
    { category_id: 1, min_pct: 40, target_pct: 45, max_pct: 50 },
    { category_id: 2, min_pct: 20, target_pct: 25, max_pct: 30 },
    { category_id: 21, min_pct: 50, target_pct: 60, max_pct: 70 },
    { category_id: 22, min_pct: 30, target_pct: 40, max_pct: 50 },
    { category_id: 3, min_pct: 5, target_pct: 10, max_pct: 15 }
  ];

  // Total portfolio = 1000 USD:
  // VWRA (ETF, Core) = 450 (45%) with look-through Technology 25% -> 11.25%
  // MSFT (stock, Compounders -> Satélite) = 200 (20% total, 80% of Satélite -> breaches BOTH 15% total and 40% block!)
  // KO (stock, Value -> Satélite) = 50 (5% total, 20% of Satélite)
  // TRADE_TACT (stock, Táctico) = 100 (10%)
  // UNCLASS (etf, no category, no sector_weights) = 100 (10%)
  // Cash IBKR = 100 USD (10%), with reservation of 120 USD for Oro (exceeds balance!)
  const portfolio = {
    summary: { total_value: 1000, cash_base: 100 },
    cash_by_account: [
      { account_id: 10, account_name: 'IBKR', ARS: 0, USD: 100, USDT: 0, cash_base: 100 }
    ],
    rows: [
      {
        asset_id: 101,
        ticker: 'VWRA',
        name: 'Vanguard FTSE All-World',
        asset_class: 'etf',
        sector: null,
        sector_weights: { Technology: 25, Financials: 15 },
        category: { id: 1, name: 'Core', parent_id: null, role_group: 'risk' },
        value_base: 450
      },
      {
        asset_id: 102,
        ticker: 'MSFT',
        name: 'Microsoft',
        asset_class: 'stock',
        sector: 'Technology',
        sector_weights: null,
        category: { id: 21, name: 'Compounders', parent_id: 2, role_group: 'risk' },
        value_base: 200
      },
      {
        asset_id: 103,
        ticker: 'KO',
        name: 'Coca-Cola',
        asset_class: 'stock',
        sector: 'Consumer Defensive',
        sector_weights: null,
        category: { id: 22, name: 'Value', parent_id: 2, role_group: 'risk' },
        value_base: 50
      },
      {
        asset_id: 104,
        ticker: 'NVDA',
        name: 'Nvidia Tactical',
        asset_class: 'stock',
        sector: 'Technology',
        sector_weights: null,
        category: { id: 4, name: 'Táctico', parent_id: null, role_group: 'tactical' },
        value_base: 100
      },
      {
        asset_id: 105,
        ticker: 'QQQM',
        name: 'Invesco QQQM',
        asset_class: 'etf',
        sector: null,
        sector_weights: null,
        category: null,
        value_base: 100
      }
    ],
    warnings: []
  };

  const reservations = [
    {
      id: 1,
      account_id: 10,
      account_name: 'IBKR',
      currency: 'USD',
      amount: 120,
      target_asset_id: null,
      target_category_id: 3,
      target_category_name: 'Oro',
      note: 'Esperando pullback'
    }
  ];

  const ov = computeStrategyOverview({
    portfolio,
    categories,
    profile,
    targets,
    reservations,
    arsPerUsd: 1200,
    usdtRate: 1,
    base: 'USD',
    excludeTactical: false,
    includeDiscarded: false
  });

  // Discarded hidden by default
  assert.equal(ov.totals.discarded_hidden_count, 1);
  assert.ok(!ov.blocks.some((b) => b.id === 5));

  // Core = 45% -> EN_RANGO_IDEAL
  const core = ov.blocks.find((b) => b.id === 1);
  assert.equal(core.actual_pct, 45);
  assert.equal(core.status, 'EN_RANGO_IDEAL');

  // Satélite = 250 / 1000 = 25%, sub-blocks base 100%: Compounders 80% (SOBREPONDERADO), Value 20% (EN_CONSTRUCCION)
  const sat = ov.blocks.find((b) => b.id === 2);
  assert.equal(sat.actual_pct, 25);
  assert.equal(sat.sub_blocks.length, 2);
  const comp = sat.sub_blocks.find((s) => s.id === 21);
  assert.equal(comp.internal_pct, 80);
  assert.equal(comp.status, 'SOBREPONDERADO');
  const val = sat.sub_blocks.find((s) => s.id === 22);
  assert.equal(val.internal_pct, 20);
  assert.equal(val.status, 'EN_CONSTRUCCION');

  // Oro = 0% -> SIN_IMPLEMENTAR + carries reserved_cash_base = 120
  const oro = ov.blocks.find((b) => b.id === 3);
  assert.equal(oro.actual_pct, 0);
  assert.equal(oro.status, 'SIN_IMPLEMENTAR');
  assert.equal(oro.reserved_cash_base, 120);

  // Unclassified = QQQM 100 (10%)
  assert.equal(ov.unclassified.actual_pct, 10);

  // Cash row: total 100, reserved 120, exceeds_balance = true
  assert.equal(ov.cash_row.status, 'INFORMATIVO');
  assert.equal(ov.cash_row.reservations[0].exceeds_balance, true);
  assert.ok(ov.warnings.some((w) => w.includes('superan el saldo real')));

  // Double cap: VWRA (ETF) exempt despite 45% total; MSFT breaches BOTH 40% block (80%) and 15% portfolio (20%)
  assert.ok(!ov.concentrations.single_asset.top_assets.some((a) => a.ticker === 'VWRA'));
  const msftAlert = ov.concentrations.single_asset.alerts.find((a) => a.ticker === 'MSFT');
  assert.ok(msftAlert);
  assert.equal(msftAlert.exceeds_block_cap, true);
  assert.equal(msftAlert.exceeds_portfolio_cap, true);

  // Double sector exposure: Tech direct = MSFT 20% + NVDA 10% = 30%; ETF look-through = VWRA 45%*25% = 11.25%; total = 41.25%
  const tech = ov.concentrations.sectors.rows.find((s) => s.sector === 'Technology');
  assert.equal(tech.direct_pct, 30);
  assert.equal(tech.etf_lookthrough_pct, 11.25);
  assert.equal(tech.estimated_total_pct, 41.25);
  assert.equal(ov.concentrations.sectors.etfs_missing_lookthrough.length, 1);
  assert.equal(ov.concentrations.sectors.etfs_missing_lookthrough[0].ticker, 'QQQM');

  // Switch excludeTactical = true -> denominator = 900, Core = 450/900 = 50% (EN_TECHO)
  const ovNoTact = computeStrategyOverview({
    portfolio,
    categories,
    profile,
    targets,
    reservations,
    arsPerUsd: 1200,
    usdtRate: 1,
    base: 'USD',
    excludeTactical: true,
    includeDiscarded: true
  });
  assert.equal(ovNoTact.totals.denominator_base, 900);
  assert.equal(ovNoTact.totals.tactical_excluded_base, 100);
  assert.ok(!ovNoTact.blocks.some((b) => b.id === 4));
  assert.ok(ovNoTact.blocks.some((b) => b.id === 5));
  const coreNoTact = ovNoTact.blocks.find((b) => b.id === 1);
  assert.equal(coreNoTact.actual_pct, 50);
  assert.equal(coreNoTact.status, 'EN_TECHO');
});

test('buildVirtualTemplateState builds pure in-memory templates and custom roles drive role_summary and tactical exclusion', () => {
  const templates = listStrategyTemplates();
  assert.equal(templates.length, 5);

  const virtual = buildVirtualTemplateState('core_satellite');
  assert.equal(virtual.profile.name, 'Mi Plan');
  assert.ok(virtual.profile.id < 0);
  const sat = virtual.categories.find((c) => c.name === 'Satélite');
  const satChildren = virtual.categories.filter((c) => c.parent_id === sat.id);
  assert.equal(satChildren.length, 5);
  assert.equal(satChildren[0].name, 'Calidad / Compounders');
  assert.equal(satChildren[4].name, 'Crecimiento Asimétrico / Emergentes');

  const customRoles = [
    { id: 1, slug: 'flujo', name: 'Flujo / Renta', color: '#06b6d4', behavior: 'structural', sort_order: 1 },
    { id: 2, slug: 'oportunidad', name: 'Oportunidad', color: '#f59e0b', behavior: 'tactical', sort_order: 2 }
  ];
  const cats = [
    { id: 10, name: 'Bonos', color: '#06b6d4', parent_id: null, role_group: 'flujo', sort_order: 1 },
    { id: 20, name: 'Trading', color: '#f59e0b', parent_id: null, role_group: 'oportunidad', sort_order: 2 }
  ];
  const portfolio = {
    summary: { total_value: 1000, cash_base: 0 },
    cash_by_account: [],
    rows: [
      { asset_id: 1, ticker: 'BND', name: 'Bond ETF', asset_class: 'etf', category: { id: 10 }, value_base: 800 },
      { asset_id: 2, ticker: 'TRD', name: 'Trade', asset_class: 'stock', category: { id: 20 }, value_base: 200 }
    ],
    warnings: []
  };

  const full = computeStrategyOverview({
    portfolio,
    categories: cats,
    roles: customRoles,
    targets: [{ category_id: 10, min_pct: 70, target_pct: 80, max_pct: 90 }],
    base: 'USD'
  });
  assert.equal(full.blocks.find((b) => b.id === 10).role_name, 'Flujo / Renta');
  assert.equal(full.blocks.find((b) => b.id === 20).status, 'TEMPORAL');
  assert.equal(full.role_summary.find((r) => r.slug === 'flujo').actual_pct, 80);

  const noTac = computeStrategyOverview({
    portfolio,
    categories: cats,
    roles: customRoles,
    targets: [{ category_id: 10, min_pct: 70, target_pct: 80, max_pct: 90 }],
    base: 'USD',
    excludeTactical: true
  });
  assert.equal(noTac.totals.tactical_excluded_base, 200);
  assert.equal(noTac.blocks.length, 1);
  assert.equal(noTac.blocks[0].actual_pct, 100);
});

test('B2: computeProfileTransition computes block deltas, unclassified holdings, model asset deltas and turnover', () => {
  const portfolio = {
    summary: { base: 'USD', total_value: 1000, cash_base: 0 },
    rows: [
      { asset_id: 1, ticker: 'VWRA', name: 'All-World', value_base: 700 },
      { asset_id: 2, ticker: 'GLD', name: 'Gold ETF', value_base: 100 },
      { asset_id: 3, ticker: 'OLD', name: 'Unclassified Stock', value_base: 200 }
    ]
  };
  const targetOverview = {
    totals: { base: 'USD', denominator_base: 1000 },
    blocks: [
      { id: 10, name: 'Acciones', color: '#3b82f6', role_group: 'risk', role_behavior: 'structural', value_base: 700, actual_pct: 70, min_pct: 45, target_pct: 50, max_pct: 55 },
      { id: 11, name: 'Oro', color: '#eab308', role_group: 'defense', role_behavior: 'structural', value_base: 100, actual_pct: 10, min_pct: 25, target_pct: 30, max_pct: 35 },
      { id: 12, name: 'Bonos', color: '#10b981', role_group: 'defense', role_behavior: 'structural', value_base: 0, actual_pct: 0, min_pct: 15, target_pct: 20, max_pct: 25 }
    ],
    unclassified: {
      value_base: 200,
      actual_pct: 20,
      assets: [{ asset_id: 3, ticker: 'OLD', name: 'Unclassified Stock', value_base: 200 }]
    }
  };
  const targetProfile = { id: 9, name: 'All-Weather', is_active: false, band_margin_pct: 0.5 };
  const profileAssets = [
    { asset_id: 1, ticker: 'VWRA', name: 'All-World', category_id: 10, category_name: 'Acciones', model_weight_pct: 50 },
    { asset_id: 2, ticker: 'GLD', name: 'Gold ETF', category_id: 11, category_name: 'Oro', model_weight_pct: 30 },
    { asset_id: 4, ticker: 'TLT', name: 'Long Bonds', category_id: 12, category_name: 'Bonos', model_weight_pct: 20 }
  ];

  const tr = computeProfileTransition({ portfolio, targetOverview, targetProfile, profileAssets });
  assert.equal(tr.summary.total_value_base, 1000);
  assert.equal(tr.summary.total_buy_base, 400); // +200 Oro + 200 Bonos
  assert.equal(tr.summary.total_sell_base, 400); // -200 Acciones - 200 Unclassified
  assert.equal(tr.summary.turnover_base, 400);
  assert.equal(tr.summary.turnover_pct, 40);
  assert.equal(tr.summary.has_model_weights, true);
  assert.equal(tr.summary.sum_model_weight_pct, 100);

  const accRow = tr.blocks.find((b) => b.id === 10);
  assert.equal(accRow.status, 'overweight');
  assert.equal(accRow.action, 'sell');
  assert.equal(accRow.delta_amount_base, -200);

  const oroRow = tr.blocks.find((b) => b.id === 11);
  assert.equal(oroRow.status, 'underweight');
  assert.equal(oroRow.action, 'buy');
  assert.equal(oroRow.delta_amount_base, 200);

  const uncRow = tr.blocks.find((b) => b.is_unclassified);
  assert.ok(uncRow);
  assert.equal(uncRow.delta_amount_base, -200);

  const tltAsset = tr.assets.find((a) => a.ticker === 'TLT');
  assert.equal(tltAsset.actual_pct, 0);
  assert.equal(tltAsset.model_weight_pct, 20);
  assert.equal(tltAsset.delta_amount_base, 200);
  assert.equal(tltAsset.action, 'buy');

  // Empty portfolio edge case
  const emptyTr = computeProfileTransition({
    portfolio: { summary: { base: 'USD', total_value: 0 }, rows: [] },
    targetOverview: { totals: { base: 'USD', denominator_base: 0 }, blocks: targetOverview.blocks, unclassified: null },
    targetProfile,
    profileAssets: []
  });
  assert.equal(emptyTr.summary.turnover_base, 0);
  assert.equal(emptyTr.summary.has_model_weights, false);
});

test('Plan 02b: resolveEffectiveRiskLevel cascade and concentrations.risk (override, cash separated, unclassified, combined cap, empty portfolio)', () => {
  // 1. Cascade priority: asset > category > parent_category > unclassified
  assert.deepEqual(
    resolveEffectiveRiskLevel({ risk_level: 'very_high' }, { default_risk_level: 'moderate' }, { default_risk_level: 'low' }),
    { level: 'very_high', source: 'asset' }
  );
  assert.deepEqual(
    resolveEffectiveRiskLevel({ risk_level: null }, { default_risk_level: 'high' }, { default_risk_level: 'moderate' }),
    { level: 'high', source: 'category' }
  );
  assert.deepEqual(
    resolveEffectiveRiskLevel({ risk_level: null }, { default_risk_level: null }, { default_risk_level: 'low' }),
    { level: 'low', source: 'parent_category' }
  );
  assert.deepEqual(
    resolveEffectiveRiskLevel({ risk_level: null }, { default_risk_level: null }, null),
    { level: null, source: 'unclassified' }
  );

  // 2. Real scenario: 2.5% speculative override inside a moderate block + cash separated + unclassified + combined cap alert without individual alert
  const categories = [
    { id: 1, name: 'Core', role_group: 'risk', parent_id: null, sort_order: 1, default_risk_level: 'moderate' },
    { id: 2, name: 'Sub-Core', role_group: 'risk', parent_id: 1, sort_order: 2, default_risk_level: null },
    { id: 3, name: 'Estabilizador', role_group: 'defense', parent_id: null, sort_order: 3, default_risk_level: 'low' },
    { id: 4, name: 'Asimétrico', role_group: 'risk', parent_id: null, sort_order: 4, default_risk_level: 'high' },
    { id: 5, name: 'Sin Default', role_group: 'risk', parent_id: null, sort_order: 5, default_risk_level: null }
  ];
  const portfolio = {
    summary: { total_value: 1000, cash_base: 100 }, // 10% cash -> MUST NOT inflate 'low'
    cash_by_account: [],
    rows: [
      { asset_id: 1, ticker: 'VWRA', name: 'All-World', asset_class: 'etf', category: { id: 1 }, risk_level: null, value_base: 420 }, // 42% moderate (category)
      { asset_id: 2, ticker: 'SPEC', name: 'Speculative', asset_class: 'stock', category: { id: 2 }, risk_level: 'very_high', value_base: 45 }, // 4.5% very_high (asset override)
      { asset_id: 3, ticker: 'BND', name: 'Bonds', asset_class: 'etf', category: { id: 3 }, risk_level: null, value_base: 260 }, // 26% low (category)
      { asset_id: 4, ticker: 'BTC', name: 'Bitcoin', asset_class: 'crypto', category: { id: 4 }, risk_level: null, value_base: 125 }, // 12.5% high (category)
      { asset_id: 5, ticker: 'MYST', name: 'Unclassified Risk', asset_class: 'stock', category: { id: 5 }, risk_level: null, value_base: 50 } // 5% unclassified
    ],
    warnings: []
  };
  const profile = {
    band_margin_pct: 0.5,
    risk_caps: {
      low_max_pct: null,
      moderate_max_pct: null,
      high_max_pct: 15, // 12.5% <= 15% (OK)
      very_high_max_pct: 5, // 4.5% <= 5% (OK)
      high_and_very_high_max_pct: 15 // 12.5% + 4.5% = 17% > 15% (ALERT!)
    }
  };

  const ov = computeStrategyOverview({ portfolio, categories, profile, base: 'USD' });
  const risk = ov.concentrations.risk;
  assert.ok(risk);
  const byLevel = Object.fromEntries(risk.rows.map((r) => [r.level, r]));

  assert.equal(byLevel.low.actual_pct, 26); // Cash 10% NOT included here
  assert.equal(byLevel.moderate.actual_pct, 42);
  assert.equal(byLevel.high.actual_pct, 12.5);
  assert.equal(byLevel.high.exceeds_cap, false);
  assert.equal(byLevel.very_high.actual_pct, 4.5);
  assert.equal(byLevel.very_high.exceeds_cap, false);
  assert.equal(byLevel.very_high.assets[0].risk_source, 'asset');

  assert.equal(risk.unclassified.actual_pct, 5);
  assert.equal(risk.unclassified.assets_count, 1);
  assert.equal(risk.cash_row.actual_pct, 10);
  assert.equal(risk.cash_row.value_base, 100);

  // Combined high alert fires even though neither individual cap was exceeded
  assert.equal(risk.combined_high.actual_pct, 17);
  assert.equal(risk.combined_high.max_pct, 15);
  assert.equal(risk.combined_high.exceeds_cap, true);
  assert.equal(risk.alerts.length, 1);
  assert.equal(risk.alerts[0].type, 'combined_high');

  // 3. Empty portfolio edge case (total_value = 0)
  const emptyOv = computeStrategyOverview({
    portfolio: { summary: { total_value: 0, cash_base: 0 }, cash_by_account: [], rows: [], warnings: [] },
    categories,
    profile,
    base: 'USD'
  });
  assert.equal(emptyOv.concentrations.risk.rows.length, 4);
  assert.equal(emptyOv.concentrations.risk.combined_high.actual_pct, 0);
  assert.equal(emptyOv.concentrations.risk.alerts.length, 0);
  assert.equal(emptyOv.concentrations.risk.unclassified, null);
});

import { Router } from 'express';
import { db } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { parseBoolInt } from '../utils/validation.js';
import { getAllBalances } from '../utils/ledger.js';
import { resolveRateType, getLatestRate, getUsdtUsdRate } from '../services/accountQueries.js';
import { loadCarteraPositions, listCarteraAssets, loadCustodyExclusionsMap, getActiveStrategyProfileId } from '../services/carteraQueries.js';
import { aggregatePortfolio } from '../services/carteraPortfolio.js';
import { computeStrategyOverview, normalizeRiskCaps } from '../services/carteraStrategy.js';
import { buildPublicPortfolioSnapshot, renderSnapshotMarkdown } from '../services/carteraSnapshot.js';
import { loadBrokerExternalMovements, computeExternalCapitalFlows, computeCapitalOrigin } from '../services/carteraCapital.js';
import {
  loadPortfolioPerformance,
  syncPerformanceHistory,
  resolveSelectionAssetIds
} from '../services/carteraPerformance.js';
import {
  CORRELATION_WINDOWS,
  CORRELATION_FREQUENCIES,
  loadPortfolioCorrelations,
  syncCorrelationHistory
} from '../services/carteraCorrelations.js';
import { toBase } from '../services/fx.js';
import { loadStrategyPlaybook } from './carteraStrategy.js';

const router = Router();

export function buildPortfolioContext(base, rateType, { profileId } = {}) {
  const rate = getLatestRate(rateType);

  // Cash = balances of the active broker/exchange accounts (D4).
  const balances = getAllBalances();
  const cash = { ARS: 0, USD: 0, USDT: 0 };
  const brokerAccounts = db.prepare(`
    SELECT id, name FROM accounts
    WHERE is_active = 1 AND type IN ('broker', 'exchange')
    ORDER BY display_order ASC, name ASC
  `).all();

  const cashByAccount = brokerAccounts.map((acc) => {
    const b = balances[acc.id] || { ARS: 0, USD: 0, USDT: 0 };
    const accCash = {
      account_id: acc.id,
      account_name: acc.name,
      ARS: roundMoney(b.ARS || 0, 'ARS'),
      USD: roundMoney(b.USD || 0, 'USD'),
      USDT: roundMoney(b.USDT || 0, 'USDT')
    };
    cash.ARS += accCash.ARS;
    cash.USD += accCash.USD;
    cash.USDT += accCash.USDT;
    return accCash;
  });
  for (const c of Object.keys(cash)) cash[c] = roundMoney(cash[c], c);

  const exclusionsMap = loadCustodyExclusionsMap();
  const arsPerUsd = rate ? rate.ars_per_usd : null;
  const usdtRate = getUsdtUsdRate();
  const assets = listCarteraAssets({ includeInactive: true, profileId });

  const result = aggregatePortfolio({
    positions: loadCarteraPositions({ includeClosed: true }),
    assets,
    cash,
    cashByAccount,
    exclusionsMap,
    base,
    arsPerUsd,
    usdtRate
  });

  const assetsById = new Map(assets.map((a) => [a.id, a]));
  for (const row of result.rows || []) {
    const a = assetsById.get(row.asset_id);
    if (a) {
      row.risk_level = a.risk_level ?? null;
      row.effective_risk_level = a.effective_risk_level ?? null;
      row.risk_source = a.risk_source || 'unclassified';
    }
  }

  const { brokerAccountIds, movements } = loadBrokerExternalMovements();
  const flows = computeExternalCapitalFlows({
    movements,
    brokerAccountIds,
    thirdPartyCostBase: result.third_party?.total_cost_base || 0,
    base,
    arsPerUsd,
    usdtRate
  });
  result.summary.capital_origin = computeCapitalOrigin({
    totalValue: result.summary.total_value,
    netContributionsBase: flows.net_contributions_base,
    costBasisTotal: result.summary.cost,
    realizedPnlTotal: result.summary.realized_pnl_total,
    hasExternalFlows: flows.has_external_flows
  });

  return { result, rate, arsPerUsd, usdtRate, assets };
}

// GET /api/cartera/portfolio/snapshot?base=USD|ARS&include_amounts=0|1&profile_id=&source_mode=real|model&exclude_tactical=0|1&format=json|md
router.get('/snapshot', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const includeAmounts = parseBoolInt(req.query.include_amounts, 0) === 1;
    const excludeTactical = parseBoolInt(req.query.exclude_tactical, 0) === 1;
    const includeDiscarded = parseBoolInt(req.query.include_discarded, 0) === 1;
    const sourceMode = req.query.source_mode === 'model' ? 'model' : 'real';
    const format = req.query.format === 'md' ? 'md' : 'json';

    // Strategy profile resolution first so portfolio & categories match selectedProfile
    const profiles = db.prepare('SELECT * FROM cartera_strategy_profiles ORDER BY is_active DESC, id ASC').all();
    let selectedProfile = null;
    if (req.query.profile_id !== undefined && req.query.profile_id !== '') {
      const pid = Number(req.query.profile_id);
      selectedProfile = profiles.find((p) => p.id === pid) || null;
      if (!selectedProfile) {
        return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
      }
    } else {
      selectedProfile = profiles.find((p) => p.is_active) || profiles[0] || null;
    }

    const { result, arsPerUsd, usdtRate, assets } = buildPortfolioContext(base, rateType, {
      profileId: selectedProfile ? selectedProfile.id : undefined
    });

    const targets = selectedProfile
      ? db.prepare('SELECT * FROM cartera_strategy_targets WHERE profile_id = ?').all(selectedProfile.id)
      : [];
    const categories = selectedProfile
      ? db.prepare(`
          SELECT id, name, color, parent_id, role_group, sort_order, exit_rule, default_risk_level
          FROM cartera_categories
          WHERE profile_id = ?
          ORDER BY sort_order ASC, name COLLATE NOCASE ASC
        `).all(selectedProfile.id)
      : [];
    const normalizedProfile = selectedProfile
      ? { ...selectedProfile, risk_caps: normalizeRiskCaps(selectedProfile.risk_caps_json) }
      : null;
    const roles = selectedProfile
      ? db.prepare(`
          SELECT id, slug, name, color, behavior, sort_order
          FROM cartera_role_groups
          WHERE profile_id = ?
          ORDER BY sort_order ASC, name COLLATE NOCASE ASC
        `).all(selectedProfile.id)
      : [];
    const reservations = db.prepare(`
      SELECT r.*, ac.name AS account_name, a.category_id AS target_asset_category_id
      FROM cartera_cash_reservations r
      JOIN accounts ac ON ac.id = r.account_id
      LEFT JOIN cartera_assets a ON a.id = r.target_asset_id
    `).all();

    const strategyOverview = computeStrategyOverview({
      portfolio: result,
      categories,
      roles,
      profile: normalizedProfile,
      targets,
      reservations,
      arsPerUsd,
      usdtRate,
      base,
      excludeTactical,
      includeDiscarded
    });

    // Model assets (for source_mode === 'model')
    let modelAssets = [];
    if (sourceMode === 'model' && selectedProfile) {
      const assignedIds = new Set(
        db.prepare(`
          SELECT asset_id FROM cartera_profile_assets
          WHERE profile_id = ? AND (category_id IS NOT NULL OR model_weight_pct IS NOT NULL)
        `).all(selectedProfile.id).map((r) => r.asset_id)
      );
      modelAssets = assets.filter((a) => a.is_active && assignedIds.has(a.id));
    }

    // Watchlists enriched with catalog assets
    const assetsById = new Map(assets.map((a) => [a.id, a]));
    const wlRows = db.prepare('SELECT id, name FROM cartera_watchlists ORDER BY name COLLATE NOCASE ASC').all();
    const wlItems = db.prepare('SELECT watchlist_id, asset_id, note FROM cartera_watchlist_items').all();
    const itemsByWl = new Map();
    for (const wi of wlItems) {
      const asset = assetsById.get(wi.asset_id);
      if (!asset) continue;
      if (!itemsByWl.has(wi.watchlist_id)) itemsByWl.set(wi.watchlist_id, []);
      itemsByWl.get(wi.watchlist_id).push({ ...asset, watchlist_note: wi.note });
    }
    const watchlists = wlRows.map((w) => ({ id: w.id, name: w.name, items: itemsByWl.get(w.id) || [] }));

    const playbook = loadStrategyPlaybook(selectedProfile?.id ?? null);
    const asOfDate = new Date().toISOString().slice(0, 10);

    const snapshot = buildPublicPortfolioSnapshot({
      portfolio: result,
      strategyOverview,
      profile: normalizedProfile,
      watchlists,
      playbook,
      includeAmounts,
      asOfDate,
      sourceMode,
      modelAssets
    });
    const markdown = renderSnapshotMarkdown(snapshot);
    const fileTag = sourceMode === 'model' ? 'modelo' : (includeAmounts ? 'completo' : 'privado');
    const filename = `cartera-snapshot-${fileTag}-${asOfDate}.md`;

    if (format === 'md') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(markdown);
    }

    return res.json({
      success: true,
      data: {
        mode: snapshot.meta.mode,
        filename,
        markdown,
        snapshot
      },
      warnings: [...(result.warnings || []), ...(strategyOverview.warnings || [])]
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/cartera/portfolio/performance?base=USD|ARS&range=1s..1a|2a..10a|DTD|Todo&granularity=auto|daily|weekly|monthly&benchmark=SP500&account_id=&category_id=&asset_ids=&set_id=&watchlist_id=&peak_mode=window|all_time&min_dd_pct=2
router.get('/performance', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const range = req.query.range || '1a';
    const granularity = req.query.granularity || 'auto';
    const benchmarkId = req.query.benchmark || 'SP500';
    const peakMode = req.query.peak_mode || 'window';
    const rawMinDd = req.query.min_dd_pct;
    const minDdPct = rawMinDd !== undefined && rawMinDd !== '' && Number.isFinite(Number(rawMinDd))
      ? Math.max(0, Math.min(50, Number(rawMinDd)))
      : 2;
    const accountId = req.query.account_id !== undefined && req.query.account_id !== ''
      ? Number(req.query.account_id)
      : null;
    const categoryId = req.query.category_id !== undefined && req.query.category_id !== ''
      ? Number(req.query.category_id)
      : null;
    const setId = req.query.set_id !== undefined && req.query.set_id !== ''
      ? Number(req.query.set_id)
      : null;
    const watchlistId = req.query.watchlist_id !== undefined && req.query.watchlist_id !== ''
      ? Number(req.query.watchlist_id)
      : null;

    let rawAssetIds = null;
    if (typeof req.query.asset_ids === 'string' && req.query.asset_ids.trim() !== '') {
      rawAssetIds = req.query.asset_ids
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
    }

    const resolvedAssetIds = resolveSelectionAssetIds({
      assetIds: rawAssetIds,
      setId: Number.isFinite(setId) ? setId : null,
      watchlistId: Number.isFinite(watchlistId) ? watchlistId : null
    });

    const { result, rate, arsPerUsd, usdtRate } = buildPortfolioContext(base, rateType);

    const perf = loadPortfolioPerformance({
      base,
      rateType,
      currentArsPerUsd: arsPerUsd,
      usdtRate,
      range,
      granularity,
      benchmarkId,
      accountId,
      categoryId,
      assetIds: resolvedAssetIds,
      peakMode,
      minDdPct
    });

    // Available filter options (active brokers + strategic blocks/sub-blocks)
    const filterAccounts = db.prepare(`
      SELECT id, name, type
      FROM accounts
      WHERE is_active = 1 AND type IN ('broker', 'exchange')
      ORDER BY display_order ASC, name COLLATE NOCASE ASC
    `).all();
    const activeProfId = getActiveStrategyProfileId();
    const filterCategories = activeProfId !== null
      ? db.prepare(`
          SELECT id, name, color, parent_id, role_group
          FROM cartera_categories
          WHERE profile_id = ?
          ORDER BY COALESCE(parent_id, id) ASC, parent_id IS NOT NULL ASC, sort_order ASC, name COLLATE NOCASE ASC
        `).all(activeProfId)
      : [];

    let categoryIdsSet = null;
    if (categoryId !== null && Number.isFinite(categoryId)) {
      categoryIdsSet = new Set([categoryId]);
      for (const c of filterCategories) {
        if (c.parent_id === categoryId) categoryIdsSet.add(c.id);
      }
    }

    const assetIdsSet = resolvedAssetIds !== null ? new Set(resolvedAssetIds) : null;

    // Cash free vs reserved breakdown for the left IBKR rail
    const reservationRows = db.prepare(`
      SELECT currency, amount FROM cartera_cash_reservations
    `).all();
    let reservedCashBase = 0;
    let missingResRate = false;
    for (const r of reservationRows) {
      const conv = toBase(Number(r.amount || 0), r.currency, base, arsPerUsd, usdtRate);
      if (conv === null) missingResRate = true;
      else reservedCashBase += conv;
    }
    const totalCashBase = result.summary.cash_base;
    const reservedRounded = missingResRate ? null : roundMoney(reservedCashBase, base);
    const freeCashBase = (totalCashBase !== null && reservedRounded !== null)
      ? roundMoney(Math.max(0, totalCashBase - reservedRounded), base)
      : totalCashBase;

    const filteredRows = (result.rows || []).filter((r) => {
      if (assetIdsSet && !assetIdsSet.has(r.asset_id)) return false;
      if (categoryIdsSet && !categoryIdsSet.has(r.category_id)) return false;
      if (accountId !== null && Number.isFinite(accountId)) {
        return (r.positions || []).some((p) => p.account_id === accountId);
      }
      return true;
    });

    const topHoldings = [...filteredRows]
      .sort((a, b) => (b.value_base ?? -1) - (a.value_base ?? -1))
      .slice(0, 5)
      .map((r) => ({
        asset_id: r.asset_id,
        ticker: r.ticker,
        name: r.name,
        asset_class: r.asset_class,
        quantity: r.quantity,
        price: r.price?.price ?? null,
        price_currency: r.price?.currency ?? r.currency ?? 'USD',
        value_base: r.value_base,
        weight: r.weight,
        day_change_base: r.day_change_base ?? null,
        day_change_pct: r.day_change_pct ?? null,
        unrealized_pnl_base: r.unrealized_pnl_base ?? null,
        unrealized_return: r.unrealized_return ?? null
      }));

    return res.json({
      success: true,
      data: {
        ...perf,
        active_filters: {
          account_id: Number.isFinite(accountId) ? accountId : null,
          category_id: Number.isFinite(categoryId) ? categoryId : null,
          asset_ids: resolvedAssetIds,
          set_id: Number.isFinite(setId) ? setId : null,
          watchlist_id: Number.isFinite(watchlistId) ? watchlistId : null
        },
        filter_options: {
          accounts: filterAccounts,
          categories: filterCategories
        },
        portfolio_summary: {
          ...result.summary,
          rate_type: rateType,
          rate: rate ? { date: rate.date, ars_per_usd: rate.ars_per_usd } : null
        },
        cash_breakdown: {
          total_cash_base: totalCashBase,
          reserved_cash_base: reservedRounded,
          free_cash_base: freeCashBase
        },
        top_holdings: topHoldings,
        third_party: result.third_party
      },
      warnings: result.warnings || []
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/cartera/portfolio/performance/sync
router.post('/performance/sync', async (req, res) => {
  try {
    const benchmarkId = req.body?.benchmark || 'SP500';
    const range = typeof req.body?.range === 'string' && req.body.range.trim() !== ''
      ? req.body.range.trim()
      : null;
    const assetIds = Array.isArray(req.body?.asset_ids) ? req.body.asset_ids : null;
    const setId = req.body?.set_id !== undefined && req.body?.set_id !== null && req.body?.set_id !== ''
      ? Number(req.body.set_id)
      : null;
    const watchlistId = req.body?.watchlist_id !== undefined && req.body?.watchlist_id !== null && req.body?.watchlist_id !== ''
      ? Number(req.body.watchlist_id)
      : null;
    const force = Boolean(req.body?.force);

    const data = await syncPerformanceHistory({
      benchmarkId,
      range,
      assetIds,
      setId: Number.isFinite(setId) ? setId : null,
      watchlistId: Number.isFinite(watchlistId) ? watchlistId : null,
      force
    });
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

function formatCorrelationSetRow(row) {
  let assetIds = [];
  try {
    const parsed = JSON.parse(row.asset_ids_json || '[]');
    if (Array.isArray(parsed)) {
      assetIds = parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0);
    }
  } catch {
    assetIds = [];
  }
  return {
    id: row.id,
    name: row.name,
    asset_ids: assetIds,
    include_benchmark: Boolean(row.include_benchmark),
    default_window: row.default_window,
    default_frequency: row.default_frequency,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function validateCorrelationSetPayload(body) {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return { error: 'El nombre de la selección es obligatorio.' };
  }
  if (name.length > 80) {
    return { error: 'El nombre de la selección no puede superar 80 caracteres.' };
  }

  const rawIds = Array.isArray(body?.asset_ids) ? body.asset_ids : [];
  const assetIds = [...new Set(rawIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (assetIds.length < 2) {
    return { error: 'Seleccioná al menos 2 activos válidos para guardar una matriz.' };
  }

  // Verify all asset_ids exist in cartera_assets
  const placeholders = assetIds.map(() => '?').join(', ');
  const foundRows = db.prepare(`SELECT id FROM cartera_assets WHERE id IN (${placeholders})`).all(...assetIds);
  if (foundRows.length !== assetIds.length) {
    return { error: 'Uno o más activos seleccionados no existen en el catálogo.' };
  }

  const defaultWindow = body?.default_window !== undefined && body?.default_window !== ''
    ? String(body.default_window).trim()
    : '6m';
  if (!CORRELATION_WINDOWS.includes(defaultWindow)) {
    return { error: `Ventana inválida. Permitidas: ${CORRELATION_WINDOWS.join(', ')}.` };
  }

  const defaultFrequency = body?.default_frequency !== undefined && body?.default_frequency !== ''
    ? String(body.default_frequency).trim().toLowerCase()
    : 'weekly';
  if (!CORRELATION_FREQUENCIES.includes(defaultFrequency)) {
    return { error: `Frecuencia inválida. Permitidas: ${CORRELATION_FREQUENCIES.join(', ')}.` };
  }

  const includeBenchmark = body?.include_benchmark === undefined
    ? 1
    : (body.include_benchmark === true || body.include_benchmark === 1 || body.include_benchmark === '1' || body.include_benchmark === 'true' ? 1 : 0);

  return {
    data: {
      name,
      assetIds,
      includeBenchmark,
      defaultWindow,
      defaultFrequency
    }
  };
}

// GET /api/cartera/portfolio/correlations (0 external network calls)
router.get('/correlations', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const mode = req.query.mode === 'assets' ? 'assets' : 'blocks';
    const windowKey = req.query.window || '6m';
    const frequency = req.query.frequency || 'auto';
    const benchmarkId = req.query.benchmark || 'SP500';
    const includeBenchmark = req.query.include_benchmark === undefined
      ? true
      : parseBoolInt(req.query.include_benchmark, 1) === 1;

    const accountId = req.query.account_id !== undefined && req.query.account_id !== ''
      ? Number(req.query.account_id)
      : null;
    const categoryId = req.query.category_id !== undefined && req.query.category_id !== ''
      ? Number(req.query.category_id)
      : null;
    const watchlistId = req.query.watchlist_id !== undefined && req.query.watchlist_id !== ''
      ? Number(req.query.watchlist_id)
      : null;
    const setId = req.query.set_id !== undefined && req.query.set_id !== ''
      ? Number(req.query.set_id)
      : null;

    let assetIds = null;
    if (typeof req.query.asset_ids === 'string' && req.query.asset_ids.trim() !== '') {
      assetIds = req.query.asset_ids
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
    }

    const { result } = buildPortfolioContext(base, rateType);

    const data = loadPortfolioCorrelations({
      portfolio: result,
      mode,
      window: windowKey,
      frequency,
      benchmarkId,
      includeBenchmark,
      accountId: Number.isFinite(accountId) ? accountId : null,
      categoryId: Number.isFinite(categoryId) ? categoryId : null,
      assetIds,
      watchlistId: Number.isFinite(watchlistId) ? watchlistId : null,
      setId: Number.isFinite(setId) ? setId : null
    });

    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/cartera/portfolio/correlations/sync
router.post('/correlations/sync', async (req, res) => {
  try {
    const assetIds = Array.isArray(req.body?.asset_ids) ? req.body.asset_ids : null;
    const watchlistId = req.body?.watchlist_id !== undefined && req.body?.watchlist_id !== null && req.body?.watchlist_id !== ''
      ? Number(req.body.watchlist_id)
      : null;
    const setId = req.body?.set_id !== undefined && req.body?.set_id !== null && req.body?.set_id !== ''
      ? Number(req.body.set_id)
      : null;
    const windowKey = req.body?.window || '1a';
    const benchmarkId = req.body?.benchmark || 'SP500';
    const force = Boolean(req.body?.force);

    const data = await syncCorrelationHistory({
      assetIds,
      watchlistId: Number.isFinite(watchlistId) ? watchlistId : null,
      setId: Number.isFinite(setId) ? setId : null,
      window: windowKey,
      benchmarkId,
      force
    });

    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/cartera/portfolio/correlation-sets
router.get('/correlation-sets', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT * FROM cartera_correlation_sets
      ORDER BY updated_at DESC, name COLLATE NOCASE ASC
    `).all();
    return res.json({ success: true, data: rows.map(formatCorrelationSetRow) });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/cartera/portfolio/correlation-sets
router.post('/correlation-sets', (req, res) => {
  try {
    const validated = validateCorrelationSetPayload(req.body);
    if (validated.error) {
      return res.status(400).json({ success: false, error: validated.error });
    }
    const { name, assetIds, includeBenchmark, defaultWindow, defaultFrequency } = validated.data;

    const existing = db.prepare('SELECT id FROM cartera_correlation_sets WHERE name = ?').get(name);
    if (existing) {
      return res.status(409).json({ success: false, error: `Ya existe una selección guardada llamada "${name}".` });
    }

    const info = db.prepare(`
      INSERT INTO cartera_correlation_sets (name, asset_ids_json, include_benchmark, default_window, default_frequency)
      VALUES (?, ?, ?, ?, ?)
    `).run(name, JSON.stringify(assetIds), includeBenchmark, defaultWindow, defaultFrequency);

    const createdId = Number(info.lastInsertRowid);
    const created = db.prepare('SELECT * FROM cartera_correlation_sets WHERE id = ?').get(createdId);
    return res.status(201).json({ success: true, data: formatCorrelationSetRow(created) });
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE')) {
      return res.status(409).json({ success: false, error: 'Ya existe una selección con ese nombre.' });
    }
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/cartera/portfolio/correlation-sets/:id
router.put('/correlation-sets/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'ID de selección inválido.' });
    }
    const existing = db.prepare('SELECT * FROM cartera_correlation_sets WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Selección guardada no encontrada.' });
    }

    const mergedBody = {
      name: req.body?.name !== undefined ? req.body.name : existing.name,
      asset_ids: req.body?.asset_ids !== undefined ? req.body.asset_ids : JSON.parse(existing.asset_ids_json || '[]'),
      include_benchmark: req.body?.include_benchmark !== undefined ? req.body.include_benchmark : Boolean(existing.include_benchmark),
      default_window: req.body?.default_window !== undefined ? req.body.default_window : existing.default_window,
      default_frequency: req.body?.default_frequency !== undefined ? req.body.default_frequency : existing.default_frequency
    };

    const validated = validateCorrelationSetPayload(mergedBody);
    if (validated.error) {
      return res.status(400).json({ success: false, error: validated.error });
    }
    const { name, assetIds, includeBenchmark, defaultWindow, defaultFrequency } = validated.data;

    const conflict = db.prepare('SELECT id FROM cartera_correlation_sets WHERE name = ? AND id != ?').get(name, id);
    if (conflict) {
      return res.status(409).json({ success: false, error: `Ya existe otra selección llamada "${name}".` });
    }

    db.prepare(`
      UPDATE cartera_correlation_sets
      SET name = ?, asset_ids_json = ?, include_benchmark = ?, default_window = ?, default_frequency = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(name, JSON.stringify(assetIds), includeBenchmark, defaultWindow, defaultFrequency, id);

    const updated = db.prepare('SELECT * FROM cartera_correlation_sets WHERE id = ?').get(id);
    return res.json({ success: true, data: formatCorrelationSetRow(updated) });
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE')) {
      return res.status(409).json({ success: false, error: 'Ya existe otra selección con ese nombre.' });
    }
    return res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/cartera/portfolio/correlation-sets/:id
router.delete('/correlation-sets/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'ID de selección inválido.' });
    }
    const existing = db.prepare('SELECT id FROM cartera_correlation_sets WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Selección guardada no encontrada.' });
    }
    db.prepare('DELETE FROM cartera_correlation_sets WHERE id = ?').run(id);
    return res.json({ success: true, data: { id, deleted: true } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/cartera/portfolio?base=USD|ARS&rate_type=ccl|cripto
router.get('/', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const { result, rate } = buildPortfolioContext(base, rateType);

    res.json({
      success: true,
      data: {
        summary: {
          ...result.summary,
          rate_type: rateType,
          rate: rate ? { date: rate.date, ars_per_usd: rate.ars_per_usd } : null
        },
        rows: result.rows,
        cash_by_account: result.cash_by_account,
        third_party: result.third_party
      },
      warnings: result.warnings
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

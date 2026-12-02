import { Router } from 'express';
import { db } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { parseBoolInt } from '../utils/validation.js';
import { getAllBalances } from '../utils/ledger.js';
import { resolveRateType, getLatestRate, getUsdtUsdRate } from '../services/accountQueries.js';
import { loadCarteraPositions, listCarteraAssets, loadCustodyExclusionsMap } from '../services/carteraQueries.js';
import { aggregatePortfolio } from '../services/carteraPortfolio.js';
import { computeStrategyOverview } from '../services/carteraStrategy.js';
import { buildPublicPortfolioSnapshot, renderSnapshotMarkdown } from '../services/carteraSnapshot.js';
import { loadBrokerExternalMovements, computeExternalCapitalFlows, computeCapitalOrigin } from '../services/carteraCapital.js';
import { loadPortfolioPerformance, syncPerformanceHistory } from '../services/carteraPerformance.js';
import { toBase } from '../services/fx.js';
import { loadStrategyPlaybook } from './carteraStrategy.js';

const router = Router();

export function buildPortfolioContext(base, rateType) {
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
  const assets = listCarteraAssets({ includeInactive: true });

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

// GET /api/cartera/portfolio/snapshot?base=USD|ARS&include_amounts=0|1&profile_id=&exclude_tactical=0|1&format=json|md
router.get('/snapshot', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const includeAmounts = parseBoolInt(req.query.include_amounts, 0) === 1;
    const excludeTactical = parseBoolInt(req.query.exclude_tactical, 0) === 1;
    const includeDiscarded = parseBoolInt(req.query.include_discarded, 0) === 1;
    const format = req.query.format === 'md' ? 'md' : 'json';

    const { result, arsPerUsd, usdtRate, assets } = buildPortfolioContext(base, rateType);

    // Strategy profile & overview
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

    const targets = selectedProfile
      ? db.prepare('SELECT * FROM cartera_strategy_targets WHERE profile_id = ?').all(selectedProfile.id)
      : [];
    const categories = db.prepare(`
      SELECT id, name, color, parent_id, role_group, sort_order, exit_rule
      FROM cartera_categories
      ORDER BY sort_order ASC, name COLLATE NOCASE ASC
    `).all();
    const reservations = db.prepare(`
      SELECT r.*, ac.name AS account_name, a.category_id AS target_asset_category_id
      FROM cartera_cash_reservations r
      JOIN accounts ac ON ac.id = r.account_id
      LEFT JOIN cartera_assets a ON a.id = r.target_asset_id
    `).all();

    const strategyOverview = computeStrategyOverview({
      portfolio: result,
      categories,
      profile: selectedProfile,
      targets,
      reservations,
      arsPerUsd,
      usdtRate,
      base,
      excludeTactical,
      includeDiscarded
    });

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

    const playbook = loadStrategyPlaybook();
    const asOfDate = new Date().toISOString().slice(0, 10);

    const snapshot = buildPublicPortfolioSnapshot({
      portfolio: result,
      strategyOverview,
      profile: selectedProfile,
      watchlists,
      playbook,
      includeAmounts,
      asOfDate
    });
    const markdown = renderSnapshotMarkdown(snapshot);
    const filename = `cartera-snapshot-${includeAmounts ? 'completo' : 'privado'}-${asOfDate}.md`;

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

// GET /api/cartera/portfolio/performance?base=USD|ARS&range=1s..1a|2a..10a|DTD|Todo&granularity=auto|daily|weekly|monthly&benchmark=SP500&account_id=&category_id=&peak_mode=window|all_time&min_dd_pct=2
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
    const filterCategories = db.prepare(`
      SELECT id, name, color, parent_id, role_group
      FROM cartera_categories
      ORDER BY COALESCE(parent_id, id) ASC, parent_id IS NOT NULL ASC, sort_order ASC, name COLLATE NOCASE ASC
    `).all();

    let categoryIdsSet = null;
    if (categoryId !== null && Number.isFinite(categoryId)) {
      categoryIdsSet = new Set([categoryId]);
      for (const c of filterCategories) {
        if (c.parent_id === categoryId) categoryIdsSet.add(c.id);
      }
    }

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
          category_id: Number.isFinite(categoryId) ? categoryId : null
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
    const force = Boolean(req.body?.force);
    const data = await syncPerformanceHistory({ benchmarkId, force });
    return res.json({ success: true, data });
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

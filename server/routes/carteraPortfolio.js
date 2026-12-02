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

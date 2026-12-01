import { toBase } from './fx.js';

// Pure Core-Satellite strategy engine (no DB).
// All percentages in inputs/outputs are in percentage points (0..100), e.g. 42.5 means 42.5%.

export const ROLE_GROUPS = ['risk', 'defense', 'tactical', 'discarded'];

const SINGLE_ASSET_CAP_CLASSES = new Set(['stock', 'cedear']);

const round2 = (n) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

export function evaluateStatus(actualPct, minPct, maxPct, roleGroup = 'risk', bandMarginPct = 0.5) {
  const actual = Number.isFinite(actualPct) ? actualPct : 0;
  const min = Number.isFinite(minPct) ? minPct : 0;
  const max = Number.isFinite(maxPct) ? maxPct : 0;

  if (roleGroup === 'tactical') {
    return actual > 0.0001 ? 'TEMPORAL' : 'CERRADO';
  }
  if (roleGroup === 'discarded') {
    return 'DESCARTADO';
  }
  if (max <= 0 && min <= 0) {
    return 'INFORMATIVO';
  }
  if (actual <= 0.0001 && max > 0) {
    return 'SIN_IMPLEMENTAR';
  }

  const rawMargin = Math.max(0, Number.isFinite(bandMarginPct) ? bandMarginPct : 0.5);
  const halfSpan = Math.max(0, (max - min) / 2 - 0.01);
  const m = Math.min(rawMargin, halfSpan);

  if (actual < min - m) return 'EN_CONSTRUCCION';
  if (actual <= min + m) return 'EN_PISO';
  if (actual < max - m) return 'EN_RANGO_IDEAL';
  if (actual <= max + m) return 'EN_TECHO';
  return 'SOBREPONDERADO';
}

export function computeStrategyOverview({
  portfolio,
  categories = [],
  profile = null,
  targets = [],
  reservations = [],
  arsPerUsd = null,
  usdtRate = 1,
  base = 'USD',
  excludeTactical = false,
  includeDiscarded = false
}) {
  const warnings = [...(portfolio?.warnings || [])];
  const conv = (amount, currency) => toBase(amount, currency, base, arsPerUsd, usdtRate);

  const bandMarginPct = profile?.band_margin_pct ?? 0.5;
  const maxBlockCapPct = profile?.max_single_asset_block_pct ?? null;
  const maxPortfolioCapPct = profile?.max_single_asset_portfolio_pct ?? null;
  const cashMinPct = profile?.cash_min_pct ?? 0;
  const cashMaxPct = profile?.cash_max_pct ?? 0;

  // Build 2-level category hierarchy
  const catById = new Map();
  const topCategories = [];
  const childrenByParent = new Map();

  for (const c of categories) {
    const item = {
      id: c.id,
      name: c.name,
      color: c.color || '#6366f1',
      parent_id: c.parent_id ?? null,
      role_group: c.role_group || 'risk',
      sort_order: c.sort_order ?? 0,
      exit_rule: c.exit_rule ?? null
    };
    catById.set(item.id, item);
  }

  for (const item of catById.values()) {
    if (item.parent_id && catById.has(item.parent_id)) {
      if (!childrenByParent.has(item.parent_id)) childrenByParent.set(item.parent_id, []);
      childrenByParent.get(item.parent_id).push(item);
    } else {
      topCategories.push(item);
    }
  }

  const sortCats = (a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name, 'es');
  topCategories.sort(sortCats);
  for (const list of childrenByParent.values()) list.sort(sortCats);

  // Target map by category_id
  const targetByCatId = new Map();
  for (const t of targets || []) {
    targetByCatId.set(t.category_id, {
      min_pct: Number(t.min_pct) || 0,
      target_pct: Number(t.target_pct) || 0,
      max_pct: Number(t.max_pct) || 0
    });
  }

  // Helper to resolve any category_id to its top-level block id
  const resolveTopBlockId = (categoryId) => {
    if (!categoryId) return null;
    const c = catById.get(categoryId);
    if (!c) return null;
    if (c.parent_id && catById.has(c.parent_id)) return c.parent_id;
    return c.id;
  };

  // Map own rows from portfolio
  const ownRows = portfolio?.rows || [];
  const rowsByTopBlock = new Map();
  const unclassifiedRows = [];
  const assetTopBlockMap = new Map();

  for (const r of ownRows) {
    const catId = r.category?.id ?? null;
    const topId = resolveTopBlockId(catId);
    if (topId !== null) {
      assetTopBlockMap.set(r.asset_id, topId);
      if (!rowsByTopBlock.has(topId)) rowsByTopBlock.set(topId, []);
      rowsByTopBlock.get(topId).push(r);
    } else {
      unclassifiedRows.push(r);
    }
  }

  // Process cash reservations (virtual, never touch account_movements)
  const cashByAccount = portfolio?.cash_by_account || [];
  const balanceByAccCur = new Map();
  for (const acc of cashByAccount) {
    balanceByAccCur.set(`${acc.account_id}:ARS`, acc.ARS || 0);
    balanceByAccCur.set(`${acc.account_id}:USD`, acc.USD || 0);
    balanceByAccCur.set(`${acc.account_id}:USDT`, acc.USDT || 0);
  }

  const sumReservedByAccCur = new Map();
  for (const res of reservations || []) {
    const key = `${res.account_id}:${res.currency}`;
    sumReservedByAccCur.set(key, (sumReservedByAccCur.get(key) || 0) + (Number(res.amount) || 0));
  }

  const reservedByAccountBase = new Map();
  const reservedByBlockBase = new Map();
  const reservedByAssetBase = new Map();
  let totalReservedBase = 0;
  let anyReservationMissingRate = false;
  let exceededCount = 0;

  const processedReservations = (reservations || []).map((res) => {
    const amountBase = conv(res.amount, res.currency);
    if (amountBase === null) anyReservationMissingRate = true;
    else totalReservedBase += amountBase;

    const accBal = balanceByAccCur.get(`${res.account_id}:${res.currency}`) ?? 0;
    const totalResInAccCur = sumReservedByAccCur.get(`${res.account_id}:${res.currency}`) || 0;
    const exceedsBalance = totalResInAccCur > accBal + 0.000001;
    if (exceedsBalance) exceededCount += 1;

    if (amountBase !== null) {
      reservedByAccountBase.set(res.account_id, (reservedByAccountBase.get(res.account_id) || 0) + amountBase);

      let destBlockId = null;
      if (res.target_category_id) {
        destBlockId = resolveTopBlockId(res.target_category_id);
      } else if (res.target_asset_id) {
        destBlockId = assetTopBlockMap.get(res.target_asset_id)
          ?? resolveTopBlockId(res.target_asset_category_id ?? null);
      }
      if (destBlockId !== null) {
        reservedByBlockBase.set(destBlockId, (reservedByBlockBase.get(destBlockId) || 0) + amountBase);
      }
      if (res.target_asset_id) {
        reservedByAssetBase.set(res.target_asset_id, (reservedByAssetBase.get(res.target_asset_id) || 0) + amountBase);
      }
    }

    return {
      ...res,
      amount_base: round2(amountBase),
      account_balance: accBal,
      exceeds_balance: exceedsBalance
    };
  });

  if (exceededCount > 0) {
    warnings.push(`${exceededCount} reserva(s) de cash superan el saldo real disponible en la cuenta.`);
  }
  if (anyReservationMissingRate) {
    warnings.push('Falta la cotización de referencia para convertir alguna reserva de cash.');
  }

  // Compute total denominator (optionally excluding tactical blocks)
  const rawTotalValue = portfolio?.summary?.total_value ?? null;
  let tacticalExcludedBase = 0;
  if (excludeTactical && rawTotalValue !== null) {
    for (const top of topCategories) {
      if (top.role_group === 'tactical') {
        const bRows = rowsByTopBlock.get(top.id) || [];
        for (const r of bRows) {
          if (r.value_base !== null) tacticalExcludedBase += r.value_base;
        }
      }
    }
  }
  const denominatorBase = rawTotalValue !== null ? Math.max(0, rawTotalValue - tacticalExcludedBase) : null;
  const pctOfDenom = (val) => {
    if (denominatorBase === null || val === null) return null;
    if (denominatorBase <= 0) return 0;
    return (val / denominatorBase) * 100;
  };

  // Build Master Table blocks
  let discardedHiddenCount = 0;
  const blocks = [];
  let sumTargetPct = 0;
  let sumMinPct = 0;
  let sumMaxPct = 0;

  // For concentrations
  const eligibleSingleAssets = [];

  for (const top of topCategories) {
    const bRows = rowsByTopBlock.get(top.id) || [];
    const blockValue = bRows.some((r) => r.value_base === null)
      ? null
      : bRows.reduce((acc, r) => acc + (r.value_base || 0), 0);

    if (excludeTactical && top.role_group === 'tactical') {
      continue;
    }

    if (!includeDiscarded && top.role_group === 'discarded' && (blockValue === null || blockValue <= 0.0001)) {
      discardedHiddenCount += 1;
      continue;
    }

    const target = targetByCatId.get(top.id) || { min_pct: 0, target_pct: 0, max_pct: 0 };
    if (top.role_group !== 'discarded' && top.role_group !== 'tactical') {
      sumMinPct += target.min_pct;
      sumTargetPct += target.target_pct;
      sumMaxPct += target.max_pct;
    }

    const actualPct = pctOfDenom(blockValue);
    const status = evaluateStatus(actualPct ?? 0, target.min_pct, target.max_pct, top.role_group, bandMarginPct);

    const deltaToTargetBase = denominatorBase !== null && blockValue !== null
      ? round2((target.target_pct / 100) * denominatorBase - blockValue)
      : null;
    const deltaToMinBase = denominatorBase !== null && blockValue !== null
      ? round2((target.min_pct / 100) * denominatorBase - blockValue)
      : null;
    const deltaToMaxBase = denominatorBase !== null && blockValue !== null
      ? round2((target.max_pct / 100) * denominatorBase - blockValue)
      : null;

    const blockAssets = bRows.map((r) => {
      const weightTotalPct = pctOfDenom(r.value_base);
      const weightBlockPct = blockValue && r.value_base !== null ? (r.value_base / blockValue) * 100 : 0;
      const isDirectChild = r.category?.parent_id === top.id;

      if (SINGLE_ASSET_CAP_CLASSES.has(r.asset_class)) {
        eligibleSingleAssets.push({
          asset_id: r.asset_id,
          ticker: r.ticker,
          name: r.name,
          asset_class: r.asset_class,
          block_id: top.id,
          block_name: top.name,
          value_base: round2(r.value_base),
          weight_portfolio_pct: round2(weightTotalPct),
          weight_block_pct: round2(weightBlockPct)
        });
      }

      return {
        asset_id: r.asset_id,
        ticker: r.ticker,
        name: r.name,
        asset_class: r.asset_class,
        category_id: r.category?.id ?? null,
        sub_block_name: isDirectChild ? r.category.name : null,
        value_base: round2(r.value_base),
        weight_total_pct: round2(weightTotalPct),
        weight_block_pct: round2(weightBlockPct),
        reserved_cash_base: round2(reservedByAssetBase.get(r.asset_id) || 0)
      };
    });

    // Sub-distribution base 100% if block has Level-2 children
    const children = childrenByParent.get(top.id) || [];
    const subBlocks = [];
    let unclassifiedInBlock = null;

    if (children.length > 0) {
      const childIds = new Set(children.map((ch) => ch.id));
      for (const ch of children) {
        const chRows = bRows.filter((r) => r.category?.id === ch.id);
        const chVal = chRows.some((r) => r.value_base === null)
          ? null
          : chRows.reduce((acc, r) => acc + (r.value_base || 0), 0);
        const internalPct = blockValue && chVal !== null ? (chVal / blockValue) * 100 : 0;
        const chTarget = targetByCatId.get(ch.id) || { min_pct: 0, target_pct: 0, max_pct: 0 };
        const chStatus = evaluateStatus(internalPct, chTarget.min_pct, chTarget.max_pct, top.role_group, bandMarginPct);
        subBlocks.push({
          id: ch.id,
          name: ch.name,
          color: ch.color,
          parent_id: top.id,
          sort_order: ch.sort_order,
          exit_rule: ch.exit_rule,
          value_base: round2(chVal),
          internal_pct: round2(internalPct),
          portfolio_pct: round2(pctOfDenom(chVal)),
          min_pct: chTarget.min_pct,
          target_pct: chTarget.target_pct,
          max_pct: chTarget.max_pct,
          status: chStatus,
          assets: chRows.map((r) => ({
            asset_id: r.asset_id,
            ticker: r.ticker,
            name: r.name,
            value_base: round2(r.value_base),
            internal_pct: blockValue && r.value_base !== null ? round2((r.value_base / blockValue) * 100) : 0
          }))
        });
      }

      const directParentRows = bRows.filter((r) => !childIds.has(r.category?.id));
      if (directParentRows.length > 0) {
        const dpVal = directParentRows.some((r) => r.value_base === null)
          ? null
          : directParentRows.reduce((acc, r) => acc + (r.value_base || 0), 0);
        unclassifiedInBlock = {
          value_base: round2(dpVal),
          internal_pct: blockValue && dpVal !== null ? round2((dpVal / blockValue) * 100) : 0,
          assets: directParentRows.map((r) => ({
            asset_id: r.asset_id,
            ticker: r.ticker,
            name: r.name,
            value_base: round2(r.value_base)
          }))
        };
      }
    }

    blocks.push({
      id: top.id,
      name: top.name,
      color: top.color,
      role_group: top.role_group,
      sort_order: top.sort_order,
      exit_rule: top.exit_rule,
      value_base: round2(blockValue),
      actual_pct: round2(actualPct),
      min_pct: target.min_pct,
      target_pct: target.target_pct,
      max_pct: target.max_pct,
      status,
      delta_to_target_base: deltaToTargetBase,
      delta_to_min_base: deltaToMinBase,
      delta_to_max_base: deltaToMaxBase,
      reserved_cash_base: round2(reservedByBlockBase.get(top.id) || 0),
      assets: blockAssets,
      sub_blocks: subBlocks,
      unclassified_in_block: unclassifiedInBlock
    });
  }

  // Unclassified own holdings (no category_id)
  let unclassified = null;
  if (unclassifiedRows.length > 0) {
    const uncValue = unclassifiedRows.some((r) => r.value_base === null)
      ? null
      : unclassifiedRows.reduce((acc, r) => acc + (r.value_base || 0), 0);
    const uncPct = pctOfDenom(uncValue);
    for (const r of unclassifiedRows) {
      if (SINGLE_ASSET_CAP_CLASSES.has(r.asset_class)) {
        eligibleSingleAssets.push({
          asset_id: r.asset_id,
          ticker: r.ticker,
          name: r.name,
          asset_class: r.asset_class,
          block_id: null,
          block_name: 'Sin clasificar',
          value_base: round2(r.value_base),
          weight_portfolio_pct: round2(pctOfDenom(r.value_base)),
          weight_block_pct: uncValue && r.value_base !== null ? round2((r.value_base / uncValue) * 100) : 0
        });
      }
    }
    unclassified = {
      value_base: round2(uncValue),
      actual_pct: round2(uncPct),
      assets: unclassifiedRows.map((r) => ({
        asset_id: r.asset_id,
        ticker: r.ticker,
        name: r.name,
        asset_class: r.asset_class,
        value_base: round2(r.value_base),
        weight_total_pct: round2(pctOfDenom(r.value_base))
      }))
    };
  }

  // Cash / Liquidity separate row
  const totalCashBase = portfolio?.summary?.cash_base ?? null;
  const cashActualPct = pctOfDenom(totalCashBase);
  const cashStatus = cashMaxPct > 0
    ? evaluateStatus(cashActualPct ?? 0, cashMinPct, cashMaxPct, 'defense', bandMarginPct)
    : 'INFORMATIVO';
  const freeCashBase = totalCashBase !== null && !anyReservationMissingRate
    ? round2(totalCashBase - totalReservedBase)
    : null;

  const cashByAccountRows = cashByAccount.map((acc) => {
    const resBase = reservedByAccountBase.get(acc.account_id) || 0;
    const accCashBase = acc.cash_base;
    return {
      account_id: acc.account_id,
      account_name: acc.account_name,
      ARS: acc.ARS,
      USD: acc.USD,
      USDT: acc.USDT,
      cash_base: round2(accCashBase),
      reserved_base: round2(resBase),
      free_base: accCashBase !== null ? round2(accCashBase - resBase) : null
    };
  });

  const cashRow = {
    total_cash_base: round2(totalCashBase),
    actual_pct: round2(cashActualPct),
    min_pct: cashMinPct,
    max_pct: cashMaxPct,
    status: cashStatus,
    free_cash_base: freeCashBase,
    reserved_cash_base: anyReservationMissingRate ? null : round2(totalReservedBase),
    by_account: cashByAccountRows,
    reservations: processedReservations
  };

  // Concentrations 1: Single-asset double cap (stocks & cedears only; ETFs exempt)
  const singleAssetAlerts = [];
  const topSingleAssets = eligibleSingleAssets
    .map((item) => {
      const exceedsBlock = maxBlockCapPct !== null && item.weight_block_pct !== null && item.weight_block_pct > maxBlockCapPct;
      const exceedsPortfolio = maxPortfolioCapPct !== null && item.weight_portfolio_pct !== null && item.weight_portfolio_pct > maxPortfolioCapPct;
      const entry = {
        ...item,
        exceeds_block_cap: exceedsBlock,
        exceeds_portfolio_cap: exceedsPortfolio
      };
      if (exceedsBlock || exceedsPortfolio) {
        singleAssetAlerts.push(entry);
      }
      return entry;
    })
    .sort((a, b) => (b.weight_portfolio_pct ?? -Infinity) - (a.weight_portfolio_pct ?? -Infinity));

  // Concentrations 2: Double sector exposure (direct stocks/cedears + ETF look-through)
  const sectorMap = new Map();
  const etfsMissingLookthrough = [];

  const addSector = (name, directAdd, etfAdd) => {
    const key = name || 'Sin sector';
    const cur = sectorMap.get(key) || { sector: key, direct_pct: 0, etf_lookthrough_pct: 0 };
    cur.direct_pct += directAdd;
    cur.etf_lookthrough_pct += etfAdd;
    sectorMap.set(key, cur);
  };

  for (const r of ownRows) {
    const topId = resolveTopBlockId(r.category?.id ?? null);
    const topCat = topId ? catById.get(topId) : null;
    if (excludeTactical && topCat?.role_group === 'tactical') continue;

    const wPct = pctOfDenom(r.value_base);
    if (wPct === null || wPct <= 0) continue;

    if (SINGLE_ASSET_CAP_CLASSES.has(r.asset_class)) {
      addSector(r.sector || 'Sin sector', wPct, 0);
    } else if (r.asset_class === 'etf') {
      const sw = r.sector_weights;
      if (sw && typeof sw === 'object' && Object.keys(sw).length > 0) {
        for (const [secName, secWeightInEtf] of Object.entries(sw)) {
          const num = Number(secWeightInEtf);
          if (Number.isFinite(num) && num > 0) {
            addSector(secName, 0, wPct * (num / 100));
          }
        }
      } else {
        etfsMissingLookthrough.push({
          asset_id: r.asset_id,
          ticker: r.ticker,
          name: r.name,
          weight_portfolio_pct: round2(wPct)
        });
      }
    }
  }

  const sectorRows = [...sectorMap.values()]
    .map((s) => ({
      sector: s.sector,
      direct_pct: round2(s.direct_pct),
      etf_lookthrough_pct: round2(s.etf_lookthrough_pct),
      estimated_total_pct: round2(s.direct_pct + s.etf_lookthrough_pct)
    }))
    .sort((a, b) => (b.estimated_total_pct ?? 0) - (a.estimated_total_pct ?? 0));

  return {
    totals: {
      base,
      total_value_base: round2(rawTotalValue),
      denominator_base: round2(denominatorBase),
      tactical_excluded_base: round2(tacticalExcludedBase),
      exclude_tactical: Boolean(excludeTactical),
      include_discarded: Boolean(includeDiscarded),
      discarded_hidden_count: discardedHiddenCount,
      sum_min_pct: round2(sumMinPct),
      sum_target_pct: round2(sumTargetPct),
      sum_max_pct: round2(sumMaxPct),
      band_margin_pct: bandMarginPct
    },
    blocks,
    unclassified,
    cash_row: cashRow,
    concentrations: {
      single_asset: {
        max_block_pct: maxBlockCapPct,
        max_portfolio_pct: maxPortfolioCapPct,
        alerts: singleAssetAlerts,
        top_assets: topSingleAssets
      },
      sectors: {
        rows: sectorRows,
        etfs_missing_lookthrough: etfsMissingLookthrough
      }
    },
    warnings
  };
}

import { dec, normalizeQty, toNumber } from '../utils/decimal.js';
import { toBase } from './fx.js';

// Pure aggregation of Cartera positions into a portfolio view (no db).
// Values are converted to `base` ('USD' | 'ARS') with the reference rate; null when a needed rate is missing.
// Ratios (weight, unrealized_return) are fractions: 0.25 = 25 %.

const sumOrNull = (values) => (values.some((v) => v === null) ? null : values.reduce((a, b) => a + b, 0));

function primaryTicker(asset) {
  const listings = asset?.listings || [];
  return (listings.find((l) => l.is_primary === 1) || listings[0] || {}).ticker || null;
}

function calcAvgPriceBase(costBase, qtyBig) {
  if (costBase === null || !qtyBig.gt(0)) return null;
  return toNumber(dec(costBase).div(qtyBig));
}

// positions: open positions from loadCarteraPositions.
// assets: rows from listCarteraAssets (any status).
// cash: { ARS, USD, USDT } of the active broker/exchange accounts (legacy fallback when cashByAccount is omitted).
// cashByAccount: optional [{ account_id, account_name, ARS, USD, USDT }].
// exclusionsMap: optional Map<"listingId:accountId", { custody_group_id, group_name, group_color, notes }>.
export function aggregatePortfolio({
  positions,
  assets,
  cash,
  cashByAccount = null,
  exclusionsMap = null,
  base,
  arsPerUsd = null,
  usdtRate = 1
}) {
  const conv = (amount, currency) => toBase(amount, currency, base, arsPerUsd, usdtRate);
  const assetsById = new Map((assets || []).map((a) => [a.id, a]));
  const ownGroups = new Map();
  const thirdPartyGroups = new Map();
  const realizedPnlParts = [];

  for (const p of positions || []) {
    const exclusion = exclusionsMap ? exclusionsMap.get(`${p.listing_id}:${p.account_id}`) : null;
    if (!exclusion && p.realized_pnl != null && Number.isFinite(Number(p.realized_pnl)) && Number(p.realized_pnl) !== 0) {
      realizedPnlParts.push(conv(Number(p.realized_pnl), p.currency));
    }
    if (p.is_closed) continue;
    if (exclusion) {
      if (!thirdPartyGroups.has(exclusion.custody_group_id)) {
        thirdPartyGroups.set(exclusion.custody_group_id, {
          id: exclusion.custody_group_id,
          name: exclusion.group_name,
          color: exclusion.group_color || '#f59e0b',
          positions: []
        });
      }
      thirdPartyGroups.get(exclusion.custody_group_id).positions.push({ position: p, notes: exclusion.notes || null });
      continue;
    }
    if (!ownGroups.has(p.asset_id)) ownGroups.set(p.asset_id, []);
    ownGroups.get(p.asset_id).push(p);
  }

  let missingRate = false;
  const rows = [];
  const positionsBaseByAccount = new Map();
  const accountNames = new Map();

  for (const [assetId, list] of ownGroups) {
    const asset = assetsById.get(assetId) || {};
    const subPositions = list.map((p) => {
      const valueBase = conv(p.value, p.currency);
      const costBase = conv(p.cost_basis, p.currency);
      if (valueBase === null || costBase === null) missingRate = true;
      const pnlBase = valueBase === null || costBase === null ? null : valueBase - costBase;
      const qtyBig = dec(p.quantity);
      const effPrice = p.price || asset.price || null;
      let dayChangeBase = null;
      let dayChangePct = null;
      if (!p.price_missing && effPrice && valueBase !== null) {
        const prevClose = effPrice.prev_close != null ? Number(effPrice.prev_close) : NaN;
        const currPrice = effPrice.price != null ? Number(effPrice.price) : NaN;
        const rawChangePct = effPrice.change_pct != null ? Number(effPrice.change_pct) : NaN;
        if (Number.isFinite(prevClose) && prevClose > 0 && Number.isFinite(currPrice) && currPrice > 0) {
          const dayChangeNative = toNumber(qtyBig.times(dec(currPrice).minus(dec(prevClose))));
          dayChangeBase = conv(dayChangeNative, effPrice.currency || p.currency);
          dayChangePct = Number.isFinite(rawChangePct) ? rawChangePct : ((currPrice - prevClose) / prevClose) * 100;
        } else if (Number.isFinite(rawChangePct)) {
          dayChangePct = rawChangePct;
          const factor = 1 + rawChangePct / 100;
          if (factor > 0) {
            dayChangeBase = valueBase - (valueBase / factor);
          }
        }
      }

      accountNames.set(p.account_id, p.account_name);
      if (!positionsBaseByAccount.has(p.account_id)) positionsBaseByAccount.set(p.account_id, []);
      positionsBaseByAccount.get(p.account_id).push(valueBase);

      return {
        listing_id: p.listing_id,
        account_id: p.account_id,
        account_name: p.account_name,
        ticker: p.ticker,
        currency: p.currency,
        quantity: p.quantity,
        avg_price: p.avg_price,
        avg_price_base: calcAvgPriceBase(costBase, qtyBig),
        cost_basis: p.cost_basis,
        cost_base: costBase,
        value: p.value,
        value_base: valueBase,
        unrealized_pnl: p.unrealized_pnl,
        unrealized_pnl_base: pnlBase,
        day_change_base: dayChangeBase,
        day_change_pct: dayChangePct,
        price_missing: p.price_missing,
        weight_total: null,
        weight_account: null,
        buy_count: p.buy_count ?? 0,
        min_buy_price: p.min_buy_price ?? null,
        max_buy_price: p.max_buy_price ?? null,
        first_buy_date: p.first_buy_date ?? p.opened_at ?? null,
        last_buy_date: p.last_buy_date ?? null
      };
    });

    const valueBase = sumOrNull(subPositions.map((sp) => sp.value_base));
    const costBase = sumOrNull(subPositions.map((sp) => sp.cost_base));
    const pnl = valueBase === null || costBase === null ? null : valueBase - costBase;
    const totalQtyBig = list.reduce((acc, p) => acc.plus(dec(p.quantity)), dec(0));
    const validDayChanges = subPositions.map((sp) => sp.day_change_base).filter((v) => v !== null);
    const rowDayChangeBase = validDayChanges.length > 0 ? validDayChanges.reduce((a, b) => a + b, 0) : null;
    let rowDayChangePct = null;
    if (rowDayChangeBase !== null && valueBase !== null && (valueBase - rowDayChangeBase) > 0) {
      rowDayChangePct = (rowDayChangeBase / (valueBase - rowDayChangeBase)) * 100;
    } else if (asset.price?.change_pct != null && Number.isFinite(Number(asset.price.change_pct))) {
      rowDayChangePct = Number(asset.price.change_pct);
    }

    rows.push({
      asset_id: assetId,
      ticker: primaryTicker(asset) || list[0].ticker,
      name: asset.name || list[0].asset_name,
      asset_class: asset.asset_class || list[0].asset_class,
      sector: asset.sector || null,
      sector_weights: asset.sector_weights || null,
      category: asset.category || null,
      my_call: asset.my_call || null,
      my_thesis: asset.my_thesis || null,
      conviction_tier: asset.conviction_tier || null,
      exit_rule: asset.exit_rule || null,
      llm_suggestion: asset.llm_suggestion || null,
      price: asset.price || null,
      fundamentals: asset.fundamentals || null,
      quantity: normalizeQty(totalQtyBig),
      avg_price_base: calcAvgPriceBase(costBase, totalQtyBig),
      value_base: valueBase,
      cost_base: costBase,
      unrealized_pnl_base: pnl,
      unrealized_return: pnl !== null && costBase > 0 ? pnl / costBase : null,
      day_change_base: rowDayChangeBase,
      day_change_pct: rowDayChangePct,
      price_missing: list.some((p) => p.price_missing),
      weight: null,
      positions: subPositions
    });
  }

  // Derive effective total cash (backwards compatible with legacy `cash` argument)
  let effectiveCash = { ARS: cash?.ARS || 0, USD: cash?.USD || 0, USDT: cash?.USDT || 0 };
  if (Array.isArray(cashByAccount) && !cash) {
    effectiveCash = { ARS: 0, USD: 0, USDT: 0 };
    for (const acc of cashByAccount) {
      effectiveCash.ARS += acc.ARS || 0;
      effectiveCash.USD += acc.USD || 0;
      effectiveCash.USDT += acc.USDT || 0;
    }
  }

  const cashParts = ['ARS', 'USD', 'USDT'].filter((c) => (effectiveCash[c] || 0) !== 0).map((c) => conv(effectiveCash[c], c));
  if (cashParts.includes(null)) missingRate = true;
  const cashBase = sumOrNull(cashParts);
  const positionsValue = sumOrNull(rows.map((r) => r.value_base));
  const cost = sumOrNull(rows.map((r) => r.cost_base));
  const total = positionsValue === null || cashBase === null ? null : positionsValue + cashBase;
  const pnl = positionsValue === null || cost === null ? null : positionsValue - cost;

  // Build per-account summary (cash + own positions) for broker view and weight_account
  const cashByAccountMap = new Map();
  for (const acc of cashByAccount || []) {
    cashByAccountMap.set(acc.account_id, {
      account_id: acc.account_id,
      account_name: acc.account_name,
      ARS: acc.ARS || 0,
      USD: acc.USD || 0,
      USDT: acc.USDT || 0
    });
    accountNames.set(acc.account_id, acc.account_name);
  }
  for (const [accId, accName] of accountNames) {
    if (!cashByAccountMap.has(accId)) {
      cashByAccountMap.set(accId, {
        account_id: accId,
        account_name: accName,
        ARS: 0,
        USD: 0,
        USDT: 0
      });
    }
  }

  const accountTotalBaseMap = new Map();
  const cashByAccountList = [];
  for (const acc of cashByAccountMap.values()) {
    const accCashParts = ['ARS', 'USD', 'USDT'].filter((c) => (acc[c] || 0) !== 0).map((c) => conv(acc[c], c));
    const accCashBase = sumOrNull(accCashParts);
    const accPosValues = positionsBaseByAccount.get(acc.account_id) || [];
    const accPositionsBase = sumOrNull(accPosValues);
    const accTotalBase = accCashBase === null || accPositionsBase === null ? null : accCashBase + accPositionsBase;
    accountTotalBaseMap.set(acc.account_id, accTotalBase);
    cashByAccountList.push({
      account_id: acc.account_id,
      account_name: acc.account_name,
      ARS: acc.ARS,
      USD: acc.USD,
      USDT: acc.USDT,
      cash_base: accCashBase,
      positions_base: accPositionsBase,
      account_total_base: accTotalBase,
      weight_total: total && accTotalBase !== null ? accTotalBase / total : null
    });
  }
  cashByAccountList.sort((a, b) => (b.account_total_base ?? -Infinity) - (a.account_total_base ?? -Infinity) || a.account_name.localeCompare(b.account_name, 'es'));

  for (const r of rows) {
    r.weight = total && r.value_base !== null ? r.value_base / total : null;
    for (const sp of r.positions) {
      sp.weight_total = total && sp.value_base !== null ? sp.value_base / total : null;
      const accTotal = accountTotalBaseMap.get(sp.account_id);
      sp.weight_account = accTotal && sp.value_base !== null ? sp.value_base / accTotal : null;
    }
  }
  rows.sort((a, b) => (b.value_base ?? -Infinity) - (a.value_base ?? -Infinity) || a.name.localeCompare(b.name, 'es'));

  // Build third-party custodied summary grouped by custody group
  const tpGroupsList = [];
  for (const g of thirdPartyGroups.values()) {
    const mappedPositions = g.positions.map(({ position: p, notes }) => {
      const asset = assetsById.get(p.asset_id) || {};
      const valueBase = conv(p.value, p.currency);
      const costBase = conv(p.cost_basis, p.currency);
      const pnlBase = valueBase === null || costBase === null ? null : valueBase - costBase;
      const qtyBig = dec(p.quantity);
      return {
        listing_id: p.listing_id,
        asset_id: p.asset_id,
        asset_name: asset.name || p.asset_name,
        asset_class: asset.asset_class || p.asset_class,
        ticker: p.ticker,
        account_id: p.account_id,
        account_name: p.account_name,
        currency: p.currency,
        quantity: p.quantity,
        avg_price: p.avg_price,
        avg_price_base: calcAvgPriceBase(costBase, qtyBig),
        cost_basis: p.cost_basis,
        cost_base: costBase,
        value: p.value,
        value_base: valueBase,
        unrealized_pnl: p.unrealized_pnl,
        unrealized_pnl_base: pnlBase,
        price_missing: p.price_missing,
        buy_count: p.buy_count ?? 0,
        min_buy_price: p.min_buy_price ?? null,
        max_buy_price: p.max_buy_price ?? null,
        first_buy_date: p.first_buy_date ?? p.opened_at ?? null,
        last_buy_date: p.last_buy_date ?? null,
        custody_notes: notes
      };
    });
    mappedPositions.sort((a, b) => (b.value_base ?? -Infinity) - (a.value_base ?? -Infinity) || a.asset_name.localeCompare(b.asset_name, 'es'));
    const gValueBase = sumOrNull(mappedPositions.map((mp) => mp.value_base));
    const gCostBase = sumOrNull(mappedPositions.map((mp) => mp.cost_base));
    const gPnlBase = gValueBase === null || gCostBase === null ? null : gValueBase - gCostBase;
    tpGroupsList.push({
      id: g.id,
      name: g.name,
      color: g.color,
      total_value_base: gValueBase,
      total_cost_base: gCostBase,
      unrealized_pnl_base: gPnlBase,
      positions: mappedPositions
    });
  }
  tpGroupsList.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const tpTotalValueBase = tpGroupsList.length === 0 ? 0 : sumOrNull(tpGroupsList.map((g) => g.total_value_base));
  const tpTotalCostBase = tpGroupsList.length === 0 ? 0 : sumOrNull(tpGroupsList.map((g) => g.total_cost_base));

  const realizedPnlTotal = realizedPnlParts.length === 0 ? 0 : sumOrNull(realizedPnlParts);
  const validSummaryDayChanges = rows.map((r) => r.day_change_base).filter((v) => v !== null);
  const summaryDayChangeBase = validSummaryDayChanges.length > 0
    ? validSummaryDayChanges.reduce((a, b) => a + b, 0)
    : null;
  const dayDenomBase = total !== null ? total : positionsValue;
  const summaryDayChangePct = summaryDayChangeBase !== null && dayDenomBase !== null && (dayDenomBase - summaryDayChangeBase) > 0
    ? (summaryDayChangeBase / (dayDenomBase - summaryDayChangeBase)) * 100
    : null;

  const priceMissingCount = rows.filter((r) => r.price_missing).length;
  const warnings = [];
  if (missingRate) warnings.push('Falta la cotización de referencia para convertir algunos montos: los totales no se pueden calcular.');
  if (priceMissingCount > 0) warnings.push(`${priceMissingCount} posición(es) sin precio: se valúan a costo.`);

  return {
    summary: {
      base,
      total_value: total,
      positions_value: positionsValue,
      cost,
      unrealized_pnl: pnl,
      unrealized_return: pnl !== null && cost > 0 ? pnl / cost : null,
      realized_pnl_total: realizedPnlTotal,
      day_change_base: summaryDayChangeBase,
      day_change_pct: summaryDayChangePct,
      cash: { ARS: effectiveCash.ARS, USD: effectiveCash.USD, USDT: effectiveCash.USDT },
      cash_base: cashBase,
      cash_weight: total && cashBase !== null ? cashBase / total : null,
      positions_count: rows.length,
      price_missing_count: priceMissingCount
    },
    rows,
    cash_by_account: cashByAccountList,
    third_party: {
      total_value_base: tpTotalValueBase,
      total_cost_base: tpTotalCostBase,
      groups: tpGroupsList
    },
    warnings
  };
}

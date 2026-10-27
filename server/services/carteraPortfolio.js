import { dec, normalizeQty } from '../utils/decimal.js';
import { toBase } from './fx.js';

// Pure aggregation of Cartera positions into a portfolio view (no db).
// Values are converted to `base` ('USD' | 'ARS') with the reference rate; null when a needed rate is missing.
// Ratios (weight, unrealized_return) are fractions: 0.25 = 25 %.

const sumOrNull = (values) => (values.some((v) => v === null) ? null : values.reduce((a, b) => a + b, 0));

function primaryTicker(asset) {
  const listings = asset?.listings || [];
  return (listings.find((l) => l.is_primary === 1) || listings[0] || {}).ticker || null;
}

// positions: open positions from loadCarteraPositions. assets: rows from listCarteraAssets (any status).
// cash: { ARS, USD, USDT } of the active broker/exchange accounts.
export function aggregatePortfolio({ positions, assets, cash, base, arsPerUsd = null, usdtRate = 1 }) {
  const conv = (amount, currency) => toBase(amount, currency, base, arsPerUsd, usdtRate);
  const assetsById = new Map((assets || []).map((a) => [a.id, a]));
  const groups = new Map();

  for (const p of positions || []) {
    if (p.is_closed) continue;
    if (!groups.has(p.asset_id)) groups.set(p.asset_id, []);
    groups.get(p.asset_id).push(p);
  }

  let missingRate = false;
  const rows = [];
  for (const [assetId, list] of groups) {
    const asset = assetsById.get(assetId) || {};
    const values = list.map((p) => conv(p.value, p.currency));
    const costs = list.map((p) => conv(p.cost_basis, p.currency));
    if (values.includes(null) || costs.includes(null)) missingRate = true;
    const valueBase = sumOrNull(values);
    const costBase = sumOrNull(costs);
    const pnl = valueBase === null || costBase === null ? null : valueBase - costBase;
    rows.push({
      asset_id: assetId,
      ticker: primaryTicker(asset) || list[0].ticker,
      name: asset.name || list[0].asset_name,
      asset_class: asset.asset_class || list[0].asset_class,
      category: asset.category || null,
      my_call: asset.my_call || null,
      my_thesis: asset.my_thesis || null,
      llm_suggestion: asset.llm_suggestion || null,
      price: asset.price || null,
      fundamentals: asset.fundamentals || null,
      quantity: normalizeQty(list.reduce((acc, p) => acc.plus(dec(p.quantity)), dec(0))),
      value_base: valueBase,
      cost_base: costBase,
      unrealized_pnl_base: pnl,
      unrealized_return: pnl !== null && costBase > 0 ? pnl / costBase : null,
      price_missing: list.some((p) => p.price_missing),
      weight: null,
      positions: list.map((p) => ({
        listing_id: p.listing_id,
        account_id: p.account_id,
        account_name: p.account_name,
        ticker: p.ticker,
        currency: p.currency,
        quantity: p.quantity,
        avg_price: p.avg_price,
        cost_basis: p.cost_basis,
        value: p.value,
        unrealized_pnl: p.unrealized_pnl,
        price_missing: p.price_missing
      }))
    });
  }

  const cashParts = ['ARS', 'USD', 'USDT'].filter((c) => (cash?.[c] || 0) !== 0).map((c) => conv(cash[c], c));
  if (cashParts.includes(null)) missingRate = true;
  const cashBase = sumOrNull(cashParts);
  const positionsValue = sumOrNull(rows.map((r) => r.value_base));
  const cost = sumOrNull(rows.map((r) => r.cost_base));
  const total = positionsValue === null || cashBase === null ? null : positionsValue + cashBase;
  const pnl = positionsValue === null || cost === null ? null : positionsValue - cost;

  for (const r of rows) r.weight = total && r.value_base !== null ? r.value_base / total : null;
  rows.sort((a, b) => (b.value_base ?? -Infinity) - (a.value_base ?? -Infinity) || a.name.localeCompare(b.name, 'es'));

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
      cash: { ARS: cash?.ARS || 0, USD: cash?.USD || 0, USDT: cash?.USDT || 0 },
      cash_base: cashBase,
      cash_weight: total && cashBase !== null ? cashBase / total : null,
      positions_count: rows.length,
      price_missing_count: priceMissingCount
    },
    rows,
    warnings
  };
}

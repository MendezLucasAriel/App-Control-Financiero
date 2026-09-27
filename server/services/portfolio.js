import { dec, normalizeQty, toNumber } from '../utils/decimal.js';

// ===================== F1A: currency helpers & USD average =====================

// Convert an amount in `currency` to its USD equivalent.
// Returns null when an ARS amount needs a rate and there is none.
export function toUsd(amount, currency, arsPerUsd, usdtUsdRate = 1) {
  if (currency === 'USD') return amount;
  if (currency === 'USDT') return amount * usdtUsdRate;
  if (currency === 'ARS') return arsPerUsd ? amount / arsPerUsd : null;
  throw new Error(`Unknown currency: ${currency}`);
}

// Convert an amount in `currency` to `base` ('ARS' | 'USD').
// Returns null when a rate is required and missing.
export function toBase(amount, currency, base, arsPerUsd, usdtUsdRate = 1) {
  if (base === 'USD') return toUsd(amount, currency, arsPerUsd, usdtUsdRate);
  if (base === 'ARS') {
    if (currency === 'ARS') return amount;
    if (!arsPerUsd) return null;
    return toUsd(amount, currency, arsPerUsd, usdtUsdRate) * arsPerUsd;
  }
  throw new Error(`Unknown base: ${base}`);
}

// Normalized rate (ARS per 1 USD) of a conversion, or null if there is no ARS side.
export function conversionRate(conv, usdtUsdRate = 1) {
  const { from_currency, from_amount, to_currency, to_amount } = conv;
  if (from_currency === 'ARS' && to_currency !== 'ARS') {
    return from_amount / toUsd(to_amount, to_currency, null, usdtUsdRate);
  }
  if (to_currency === 'ARS' && from_currency !== 'ARS') {
    return to_amount / toUsd(from_amount, from_currency, null, usdtUsdRate);
  }
  return null;
}

// Weighted average cost (ARS per USD) of the USD bought through FX conversions.
// Sells reduce the holding at average cost (average stays the same) and realize a result.
// USD<->USDT swaps are ignored. Other USD inflows/outflows are NOT part of this calculation.
export function computeUsdAverage(conversions, usdtUsdRate = 1) {
  const sorted = [...conversions].sort((a, b) =>
    a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1));

  let qty = 0;          // USD held via FX
  let cost = 0;         // ARS cost of that holding
  let realized = 0;     // ARS realized result on USD sells
  let unmatched = 0;    // USD sold that were never bought via FX
  const purchases = [];

  const feeIn = (conv, currency) => (conv.fee > 0 && conv.fee_currency === currency ? conv.fee : 0);

  for (const c of sorted) {
    const fee = c.fee || 0;
    if (c.from_currency === 'ARS' && c.to_currency !== 'ARS') {
      // Buy USD
      const feeUsd = c.fee_currency !== 'ARS' && fee > 0 ? toUsd(fee, c.fee_currency, null, usdtUsdRate) : 0;
      const usd = toUsd(c.to_amount, c.to_currency, null, usdtUsdRate) - feeUsd;
      const ars = c.from_amount + feeIn(c, 'ARS');
      if (usd <= 0) continue;
      qty += usd;
      cost += ars;
      purchases.push({ id: c.id, date: c.date, account_id: c.account_id, usd, ars, rate: ars / usd });
    } else if (c.to_currency === 'ARS' && c.from_currency !== 'ARS') {
      // Sell USD
      const feeUsd = c.fee_currency !== 'ARS' && fee > 0 ? toUsd(fee, c.fee_currency, null, usdtUsdRate) : 0;
      const usdSold = toUsd(c.from_amount, c.from_currency, null, usdtUsdRate) + feeUsd;
      const arsReceived = c.to_amount - feeIn(c, 'ARS');
      if (qty <= 0) {
        unmatched += usdSold;
        continue;
      }
      const sold = Math.min(usdSold, qty);
      const avg = cost / qty;
      const proceeds = arsReceived * (sold / usdSold);
      realized += proceeds - sold * avg;
      cost -= sold * avg;
      qty -= sold;
      if (usdSold > sold) unmatched += usdSold - sold;
      if (qty <= 0.000001) { qty = 0; cost = 0; }
    }
    // USD <-> USDT swaps: ignored on purpose.
  }

  return {
    usd_held: qty,
    ars_cost: cost,
    avg_rate: qty > 0 ? cost / qty : null,
    realized_ars: realized,
    unmatched_usd_sold: unmatched,
    purchases
  };
}

// ===================== F2A: trades, positions, valuation =====================

// Cash impact of one trade in the asset currency (negative = debit). Returns a Big.
export function tradeCashAmount(trade, priceDivisor = 1) {
  const gross = dec(trade.quantity).times(dec(trade.price)).div(dec(priceDivisor));
  const fee = dec(trade.fee || 0);
  return trade.trade_type === 'buy' ? gross.plus(fee).times(-1) : gross.minus(fee);
}

export class InsufficientQuantityError extends Error {
  constructor({ tradeId, date, requested, available }) {
    super(`Insufficient quantity on ${date}: requested ${requested}, available ${available}`);
    this.code = 'INSUFFICIENT_QUANTITY';
    this.tradeId = tradeId;
    this.date = date;
    this.requested = requested;
    this.available = available;
  }
}

// Replays the trades of ONE (asset, account) pair using weighted average cost.
// trades: [{ id, trade_type, quantity (string), price, fee, date }]
export function replayPositions(trades, priceDivisor = 1) {
  const sorted = [...trades].sort((a, b) =>
    a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1));

  let qty = dec(0);
  let cost = dec(0);
  let realized = dec(0);
  let openedAt = null;
  const tradeResults = {};

  for (const t of sorted) {
    const q = dec(t.quantity);
    const cash = tradeCashAmount(t, priceDivisor);

    if (t.trade_type === 'buy') {
      cost = cost.plus(cash.times(-1));
      qty = qty.plus(q);
      if (openedAt === null) openedAt = t.date;
      tradeResults[t.id] = { cash_amount: toNumber(cash), realized_pnl: null };
    } else {
      if (q.gt(qty)) {
        throw new InsufficientQuantityError({
          tradeId: t.id, date: t.date, requested: normalizeQty(q), available: normalizeQty(qty)
        });
      }
      const costOut = q.eq(qty) ? cost : cost.times(q).div(qty);
      const pnl = cash.minus(costOut);
      realized = realized.plus(pnl);
      cost = cost.minus(costOut);
      qty = qty.minus(q);
      if (qty.eq(0)) {
        cost = dec(0);
        openedAt = null;
      }
      tradeResults[t.id] = { cash_amount: toNumber(cash), realized_pnl: toNumber(pnl) };
    }
  }

  return {
    quantity: normalizeQty(qty),
    cost_basis: toNumber(cost),
    avg_price: qty.gt(0) ? toNumber(cost.times(dec(priceDivisor)).div(qty)) : null,
    realized_pnl: toNumber(realized),
    is_closed: qty.eq(0),
    opened_at: openedAt,
    trade_results: tradeResults
  };
}

// Whole days between two 'YYYY-MM-DD' dates (b - a), never negative.
export function daysBetween(a, b) {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86400000));
}

// Market value of a position (in the asset currency).
// asset: { asset_type, current_price, price_divisor, rate_tna, maturity_date }
export function valuate(position, asset, today) {
  if (position.is_closed) {
    return { value: 0, valued_at_cost: false, unrealized_pnl: 0, unrealized_pnl_pct: null };
  }
  let value = null;
  if (asset.asset_type === 'plazo_fijo' && asset.rate_tna != null && position.opened_at) {
    const end = asset.maturity_date && asset.maturity_date < today ? asset.maturity_date : today;
    const days = daysBetween(position.opened_at, end);
    value = position.cost_basis * (1 + (asset.rate_tna / 100) * (days / 365));
  } else if (asset.current_price != null) {
    value = toNumber(dec(position.quantity).times(dec(asset.current_price)).div(dec(asset.price_divisor || 1)));
  }
  const valuedAtCost = value === null;
  if (valuedAtCost) value = position.cost_basis;
  const unrealized = value - position.cost_basis;
  return {
    value,
    valued_at_cost: valuedAtCost,
    unrealized_pnl: unrealized,
    unrealized_pnl_pct: position.cost_basis > 0 ? (unrealized / position.cost_basis) * 100 : null
  };
}

// ===================== F3A: strategies =====================

export const WEIGHT_TOLERANCE = 0.01;

// Returns null if valid, or an error message (Spanish) if not.
export function validateAllocations(allocations) {
  if (!Array.isArray(allocations) || allocations.length === 0) {
    return 'La estrategia debe tener al menos una asignación.';
  }
  const seen = new Set();
  let sum = 0;
  for (const a of allocations) {
    const hasAsset = a.asset_id !== undefined && a.asset_id !== null;
    const hasType = a.asset_type !== undefined && a.asset_type !== null && a.asset_type !== '';
    if (hasAsset === hasType) return 'Cada asignación debe tener un activo o una clase de activo (no ambos).';
    const key = hasAsset ? `asset:${Number(a.asset_id)}` : `type:${a.asset_type}`;
    if (seen.has(key)) return 'Hay asignaciones repetidas.';
    seen.add(key);
    const w = Number(a.target_weight_pct);
    if (!Number.isFinite(w) || w <= 0 || w > 100) return 'Cada peso debe ser mayor a 0 y menor o igual a 100.';
    sum += w;
  }
  if (Math.abs(sum - 100) > WEIGHT_TOLERANCE) {
    return `Los pesos deben sumar 100% (suman ${Math.round(sum * 100) / 100}%).`;
  }
  return null;
}

export function allocationKey(a) {
  return a.asset_id !== null && a.asset_id !== undefined ? `asset:${a.asset_id}` : `type:${a.asset_type}`;
}

// positions: [{ asset_id, asset_type, value_base }]  (open positions of portfolio accounts, already in base)
// cashBase: liquidity of portfolio accounts, in base
// allocations: [{ asset_id, asset_type, label }]
// Returns { buckets: { [key]: value }, total }
export function bucketize(positions, cashBase, allocations) {
  const keys = new Set(allocations.map(allocationKey));
  const buckets = {};
  for (const k of keys) buckets[k] = 0;
  buckets.unassigned = 0;

  for (const p of positions) {
    const assetKey = `asset:${p.asset_id}`;
    const typeKey = `type:${p.asset_type}`;
    const key = keys.has(assetKey) ? assetKey : (keys.has(typeKey) ? typeKey : 'unassigned');
    buckets[key] += p.value_base;
  }
  const cashKey = 'type:cash';
  buckets[keys.has(cashKey) ? cashKey : 'unassigned'] += cashBase;

  const total = Object.values(buckets).reduce((s, v) => s + v, 0);
  return { buckets, total };
}

// Real vs target rows. allocations: [{ asset_id, asset_type, target_weight_pct, label }]
export function compareAllocations(buckets, total, allocations) {
  const rows = allocations.map((a) => {
    const key = allocationKey(a);
    const actual = buckets[key] || 0;
    const actualPct = total > 0 ? (actual / total) * 100 : 0;
    const targetValue = (a.target_weight_pct / 100) * total;
    return {
      key,
      label: a.label,
      target_pct: a.target_weight_pct,
      actual_pct: actualPct,
      actual_value: actual,
      target_value: targetValue,
      diff_pct: actualPct - a.target_weight_pct,
      diff_value: targetValue - actual
    };
  });
  const unassigned = buckets.unassigned || 0;
  if (unassigned > 0) {
    rows.push({
      key: 'unassigned',
      label: 'Sin asignar',
      target_pct: 0,
      actual_pct: total > 0 ? (unassigned / total) * 100 : 0,
      actual_value: unassigned,
      target_value: 0,
      diff_pct: total > 0 ? (unassigned / total) * 100 : 0,
      diff_value: -unassigned
    });
  }
  return rows;
}

// rows: output of compareAllocations. Returns { actions, unallocated }
export function suggestRebalance(rows, total, contribution, allowSells) {
  const newTotal = total + contribution;
  const actions = [];
  let unallocated = 0;

  if (allowSells) {
    for (const r of rows) {
      const adjust = (r.target_pct / 100) * newTotal - r.actual_value;
      if (Math.abs(adjust) >= 0.01) {
        actions.push({ key: r.key, label: r.label, action: adjust > 0 ? 'buy' : 'sell', amount: Math.abs(adjust) });
      }
    }
    return { actions, unallocated: 0 };
  }

  const deficits = rows
    .filter((r) => r.key !== 'unassigned')
    .map((r) => ({ r, d: Math.max(0, (r.target_pct / 100) * newTotal - r.actual_value) }));
  const D = deficits.reduce((s, x) => s + x.d, 0);
  if (D <= 0 || contribution <= 0) {
    return { actions: [], unallocated: contribution };
  }
  const scale = D <= contribution ? 1 : contribution / D;
  for (const { r, d } of deficits) {
    const amount = d * scale;
    if (amount >= 0.01) actions.push({ key: r.key, label: r.label, action: 'buy', amount });
  }
  unallocated = D < contribution ? contribution - D : 0;
  return { actions, unallocated };
}

// Overlap between two strategies (0..100): sum of min weights of identical keys.
export function strategyOverlap(allocsA, allocsB) {
  const mapB = new Map(allocsB.map((a) => [allocationKey(a), a.target_weight_pct]));
  let overlap = 0;
  for (const a of allocsA) {
    const wb = mapB.get(allocationKey(a));
    if (wb !== undefined) overlap += Math.min(a.target_weight_pct, wb);
  }
  return overlap;
}



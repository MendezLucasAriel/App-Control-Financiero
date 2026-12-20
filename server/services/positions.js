import { dec, normalizeQty, toNumber } from '../utils/decimal.js';

// Trade cash, weighted-average replay and valuation. Pure (no db).
// Moved from portfolio.js in C3; portfolio.js re-exports the moved functions for the legacy module.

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
  // Order: date, then time (trades without time first), then id.
  const sorted = [...trades].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const ta = a.time || '';
    const tb = b.time || '';
    if (ta !== tb) return ta < tb ? -1 : 1;
    return a.id - b.id;
  });

  let qty = dec(0);
  let cost = dec(0);
  let realized = dec(0);
  let openedAt = null;
  let buyCount = 0;
  let minBuyPrice = null;
  let maxBuyPrice = null;
  let lastBuyDate = null;
  const tradeResults = {};

  for (const t of sorted) {
    const q = dec(t.quantity);
    const cash = tradeCashAmount(t, priceDivisor);

    if (t.trade_type === 'buy') {
      cost = cost.plus(cash.times(-1));
      qty = qty.plus(q);
      if (openedAt === null) openedAt = t.date;
      buyCount += 1;
      const buyPrice = Number(t.price);
      if (minBuyPrice === null || buyPrice < minBuyPrice) minBuyPrice = buyPrice;
      if (maxBuyPrice === null || buyPrice > maxBuyPrice) maxBuyPrice = buyPrice;
      lastBuyDate = t.date;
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
        buyCount = 0;
        minBuyPrice = null;
        maxBuyPrice = null;
        lastBuyDate = null;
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
    buy_count: buyCount,
    min_buy_price: minBuyPrice,
    max_buy_price: maxBuyPrice,
    first_buy_date: openedAt,
    last_buy_date: lastBuyDate,
    trade_results: tradeResults
  };
}

// Market value of a Cartera position in the listing currency. Without price, it is valued at cost.
// price: { price, ... } from pickBestPrice, or null. unrealized_return is a fraction (0.25 = 25 %).
export function valuatePosition(position, price) {
  if (position.is_closed) {
    return { value: 0, price_missing: false, unrealized_pnl: 0, unrealized_return: null };
  }
  const hasPrice = Boolean(price && price.price > 0);
  const value = hasPrice ? toNumber(dec(position.quantity).times(dec(price.price))) : position.cost_basis;
  const unrealized = value - position.cost_basis;
  return {
    value,
    price_missing: !hasPrice,
    unrealized_pnl: unrealized,
    unrealized_return: position.cost_basis > 0 ? unrealized / position.cost_basis : null
  };
}

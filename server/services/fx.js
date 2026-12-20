// Currency helpers and USD average used by Accounts. Pure functions (no db).
// Moved from portfolio.js in C0; portfolio.js re-exports them for the legacy module.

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

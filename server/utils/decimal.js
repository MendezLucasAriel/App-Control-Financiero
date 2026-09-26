import Big from 'big.js';

// Global big.js config: 20 decimal places for divisions, half-up rounding,
// and never use exponential notation when converting to string.
Big.DP = 20;
Big.RM = Big.roundHalfUp;
Big.NE = -30;
Big.PE = 30;

export const QTY_REGEX = /^\d+(\.\d{1,12})?$/;
export const QTY_DECIMALS = 12;

const MONEY_DECIMALS = { ARS: 2, USD: 2, USDT: 6 };

// Build a Big from string | number | Big. Throws on invalid input.
export function dec(value) {
  if (value instanceof Big) return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Invalid decimal: ${value}`);
    return new Big(String(value));
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return new Big(value.trim());
  }
  throw new Error(`Invalid decimal: ${value}`);
}

// True if str is a positive quantity string with max 12 decimals.
export function isValidQuantity(str) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  if (!QTY_REGEX.test(s)) return false;
  return new Big(s).gt(0);
}

// Canonical string for a quantity: rounded down to 12 decimals, no trailing zeros.
export function normalizeQty(value) {
  return dec(value).round(QTY_DECIMALS, Big.roundDown).toString();
}

// Round a money amount to the currency precision and return a JS number.
export function roundMoney(value, currency) {
  const dp = MONEY_DECIMALS[currency] ?? 2;
  return Number(dec(value).round(dp, Big.roundHalfUp).toString());
}

export function isZero(value) {
  return dec(value).eq(0);
}

// Big -> JS number (for money/prices only, never persist quantities with this).
export function toNumber(value) {
  return Number(dec(value).toString());
}

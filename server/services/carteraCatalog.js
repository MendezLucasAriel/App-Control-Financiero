// Pure helpers for the Cartera catalog (no db, no network).

export const CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT'];
export const ASSET_CLASSES = ['stock', 'etf', 'crypto', 'cedear', 'bond', 'fund', 'other'];
export const CALLS = ['BUY', 'HOLD', 'HOLD_ROTATE', 'SELL'];

const TICKER_REGEX = /^[A-Z0-9][A-Z0-9.\-]{0,19}$/;
const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

// Uppercased, trimmed ticker, or null if it is not a valid ticker.
export function normalizeTicker(value) {
  if (typeof value !== 'string') return null;
  const t = value.trim().toUpperCase();
  return TICKER_REGEX.test(t) ? t : null;
}

// ISIN format plus check digit (letters -> numbers, then Luhn over the whole string).
export function isValidIsin(value) {
  if (typeof value !== 'string' || !ISIN_REGEX.test(value)) return false;
  const digits = value.split('').map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)).join('');
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function isValidHexColor(value) {
  return typeof value === 'string' && HEX_COLOR_REGEX.test(value);
}

// Suggested asset class from a Finnhub symbol type. The user can change it before saving.
export function suggestAssetClass(finnhubType) {
  if (finnhubType === 'Common Stock') return 'stock';
  if (finnhubType === 'ETP') return 'etf';
  return 'other';
}

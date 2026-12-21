// Pure helpers for the Cartera catalog (no db, no network).

export const LEDGER_TRADE_CURRENCIES = ['USD', 'ARS', 'USDT'];
export const CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT', 'EUR', 'GBP', 'CHF', 'CAD', 'BRL', 'JPY', 'HKD'];
export const ASSET_CLASSES = ['stock', 'etf', 'crypto', 'cedear', 'bond', 'fund', 'other'];
export const CALLS = ['BUY', 'HOLD', 'HOLD_ROTATE', 'SELL'];
export const US_EXCHANGES = ['US', 'NASDAQ', 'NYSE', 'AMEX', 'NYSE ARCA', 'BATS'];

export function isTradeableCurrency(currency) {
  return typeof currency === 'string' && LEDGER_TRADE_CURRENCIES.includes(currency.trim().toUpperCase());
}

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

export const FINNHUB_SUFFIX_EXCHANGE_MAP = {
  L: 'LSE',     // London Stock Exchange
  IL: 'LSE',    // London International
  SW: 'SIX',    // SIX Swiss Exchange
  DE: 'XETRA',  // Deutsche Börse Xetra
  F: 'FRA',     // Frankfurt
  PA: 'EPA',    // Euronext Paris
  AS: 'AMS',    // Euronext Amsterdam
  BR: 'BRU',    // Euronext Brussels
  MC: 'BME',    // Bolsa de Madrid
  MI: 'MIL',    // Borsa Italiana
  TO: 'TSX',    // Toronto Stock Exchange
  V: 'TSXV',    // TSX Venture
  AX: 'ASX',    // Australian Securities Exchange
  HK: 'HKEX',   // Hong Kong Stock Exchange
  BA: 'BCBA',   // Bolsa de Comercio de Buenos Aires / BYMA
  SA: 'B3'      // B3 Brasil
};

export function parseSymbolMarket(symbol) {
  if (typeof symbol !== 'string') return null;
  const clean = symbol.trim().toUpperCase();
  const dotIndex = clean.lastIndexOf('.');
  if (dotIndex > 0) {
    const baseTicker = clean.substring(0, dotIndex);
    const suffix = clean.substring(dotIndex + 1);
    if (FINNHUB_SUFFIX_EXCHANGE_MAP[suffix]) {
      return {
        ticker: baseTicker,
        exchange: FINNHUB_SUFFIX_EXCHANGE_MAP[suffix],
        provider_symbol: clean
      };
    }
  }
  return {
    ticker: clean,
    exchange: 'US',
    provider_symbol: clean
  };
}

export function normalizeExchangeName(finnhubExchangeStr) {
  if (typeof finnhubExchangeStr !== 'string') return null;
  const upper = finnhubExchangeStr.trim().toUpperCase();
  if (!upper) return null;
  if (upper.includes('NASDAQ')) return 'NASDAQ';
  if (upper.includes('NEW YORK STOCK EXCHANGE') || upper.includes('NYSE')) return 'NYSE';
  if (upper.includes('BATS')) return 'BATS';
  if (upper.includes('LONDON') || upper.includes('LSE')) return 'LSE';
  if (upper.includes('SWISS') || upper.includes('SIX')) return 'SIX';
  if (upper.includes('XETRA')) return 'XETRA';
  if (upper.includes('BUENOS AIRES') || upper.includes('BCBA') || upper.includes('BYMA')) return 'BCBA';
  const clean = upper.replace(/[^A-Z0-9]/g, '');
  return clean.slice(0, 10) || null;
}

export const normalizeExchangeCode = normalizeExchangeName;

export function isUsExchange(exchange) {
  return typeof exchange === 'string' && US_EXCHANGES.includes(exchange.trim().toUpperCase());
}

const IBKR_EXCHANGE_NORMALIZATION_MAP = {
  NMS: 'NASDAQ',
  NASDAQ: 'NASDAQ',
  ISLAND: 'NASDAQ',
  NYSE: 'NYSE',
  NYQ: 'NYSE',
  ARCA: 'NYSE ARCA',
  'NYSE ARCA': 'NYSE ARCA',
  AMEX: 'AMEX',
  BATS: 'BATS',
  LSEETF: 'LSE',
  LSE: 'LSE',
  LON: 'LSE',
  IBIS: 'XETRA',
  IBIS2: 'XETRA',
  XETRA: 'XETRA',
  AEB: 'AMS',
  AMS: 'AMS',
  SBF: 'EPA',
  EPA: 'EPA',
  EBS: 'SIX',
  SWX: 'SIX',
  SIX: 'SIX',
  BVME: 'MIL',
  MIL: 'MIL',
  BM: 'BME',
  BME: 'BME',
  TSX: 'TSX',
  TSE: 'TSX',
  BCBA: 'BCBA',
  BYMA: 'BCBA'
};

export function normalizeIbkrExchange(rawExchange) {
  if (typeof rawExchange !== 'string') return null;
  const upper = rawExchange.trim().toUpperCase();
  if (!upper) return null;
  return IBKR_EXCHANGE_NORMALIZATION_MAP[upper] || upper;
}

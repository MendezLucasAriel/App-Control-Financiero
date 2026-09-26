export const CURRENCIES = ['ARS', 'USD', 'USDT'];

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function isValidCurrency(value) {
  return CURRENCIES.includes(value);
}

// 'YYYY-MM-DD' and a real calendar date.
export function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// Parses a money value. Returns a finite number or null if invalid.
// options: { allowZero = false, allowNegative = false }
export function parseMoney(value, { allowZero = false, allowNegative = false } = {}) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) return null;
  if (!allowNegative && n < 0) return null;
  if (!allowZero && n === 0) return null;
  return n;
}

// Accepts true/false/1/0/'1'/'0'/'true'/'false'. Returns 1, 0 or the fallback.
export function parseBoolInt(value, fallback = 0) {
  if (value === true || value === 1 || value === '1' || value === 'true') return 1;
  if (value === false || value === 0 || value === '0' || value === 'false') return 0;
  return fallback;
}

// Trimmed string or null if empty.
export function cleanText(value, maxLength = 500) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === '' ? null : s.slice(0, maxLength);
}

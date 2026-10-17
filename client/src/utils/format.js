// Helper to format currency
export function formatCurrency(amount, currency = 'ARS', symbol = '$') {
  if (amount === null || amount === undefined || isNaN(amount)) return `${symbol} 0`;
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(amount);
  return `${symbol} ${formatted}`;
}

// Format month string '2026-09' to 'Septiembre 2026'
export function formatMonthName(monthStr) {
  if (!monthStr) return '';
  const [year, month] = monthStr.split('-').map(Number);
  const date = new Date(year, month - 1, 15);
  const name = date.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// Format ISO date 'YYYY-MM-DD' to 'DD/MM/YYYY'
export function formatDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

// Get list of selectable months (e.g. current year +/- 1 year)
export function getAvailableMonths() {
  const months = [];
  const current = new Date();
  // 6 months in the future, 12 months in the past
  for (let i = 6; i >= -12; i--) {
    const d = new Date(current.getFullYear(), current.getMonth() + i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    months.push(`${yyyy}-${mm}`);
  }
  return months;
}

const MONEY_PREFIX = { ARS: '$', USD: 'US$', USDT: '₮' };

// Money with currency prefix. options: { maxDecimals = 2, minDecimals }
export function formatMoney(amount, currency = 'ARS', { maxDecimals = 2, minDecimals } = {}) {
  const prefix = MONEY_PREFIX[currency] || '$';
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return `${prefix} —`;
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: minDecimals ?? Math.min(2, maxDecimals),
    maximumFractionDigits: maxDecimals
  }).format(Number(amount));
  return `${prefix} ${formatted}`;
}

// Quantity given as decimal string ("1234.5"), shown without losing digits: "1.234,5"
export function formatQuantity(qty) {
  if (qty === null || qty === undefined || qty === '') return '—';
  const [intPart, decPart = ''] = String(qty).split('.');
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const trimmedDec = decPart.replace(/0+$/, '');
  return trimmedDec ? `${groupedInt},${trimmedDec}` : groupedInt;
}

// Percentage with sign: +12,50% / −3,10%
export function formatPct(value, { signed = true, decimals = 2 } = {}) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(Math.abs(n));
  const sign = n > 0 && signed ? '+' : n < 0 ? '−' : '';
  return `${sign}${formatted}%`;
}

// "1.234,56" or "1234.56" -> "1234.56" (string). Returns '' if invalid.
export function normalizeDecimalInput(value) {
  if (value === null || value === undefined) return '';
  let s = String(value).trim().replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? s : '';
}

// Get today's date in local time as 'YYYY-MM-DD' (avoids UTC timezone shift)
export function getTodayLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Get current local time as 'HH:MM' (24-hour format)
export function getCurrentLocalTime() {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

// Plain number with up to `decimals` decimals (ratios like P/E). '—' when missing.
export function formatDecimal(value, decimals = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: decimals }).format(Number(value));
}


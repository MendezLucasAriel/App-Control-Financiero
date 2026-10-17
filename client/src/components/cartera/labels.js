export const CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT'];

export const ASSET_CLASSES = [
  { value: 'stock', label: 'Acción' },
  { value: 'etf', label: 'ETF' },
  { value: 'crypto', label: 'Cripto' },
  { value: 'cedear', label: 'CEDEAR' },
  { value: 'bond', label: 'Bono' },
  { value: 'fund', label: 'Fondo' },
  { value: 'other', label: 'Otro' }
];
export const assetClassLabel = (v) => ASSET_CLASSES.find((x) => x.value === v)?.label || v;

export const CALLS = [
  { value: 'BUY', label: 'BUY', className: 'text-emerald-400' },
  { value: 'HOLD', label: 'HOLD', className: 'text-slate-300' },
  { value: 'HOLD_ROTATE', label: 'HOLD → ROTAR', className: 'text-amber-300' },
  { value: 'SELL', label: 'SELL', className: 'text-rose-400' }
];
export const callLabel = (v) => CALLS.find((x) => x.value === v)?.label || '—';
export const callClass = (v) => CALLS.find((x) => x.value === v)?.className || 'text-slate-500';

export const DEFAULT_CATEGORY_COLOR = '#6366f1';

export const COMMON_EXCHANGES = [
  { id: 'US', label: 'US (EE.UU. genérico)' },
  { id: 'NASDAQ', label: 'NASDAQ (EE.UU.)' },
  { id: 'NYSE', label: 'NYSE (EE.UU.)' },
  { id: 'LSE', label: 'LSE (Londres, UK)' },
  { id: 'SIX', label: 'SIX (Suiza)' },
  { id: 'XETRA', label: 'XETRA (Alemania)' },
  { id: 'BCBA', label: 'BCBA / BYMA (Argentina)' },
  { id: 'OTHER', label: 'Otro mercado...' }
];

export const PRICE_SOURCE_LABELS = { finnhub: 'Finnhub', alphavantage: 'Alpha Vantage', manual: 'Manual' };

// "hace 5 min" style age from an ISO or SQLite UTC datetime.
export function ageLabel(value, now = Date.now()) {
  if (!value) return '—';
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '—';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

export const STALE_PRICE_MS = 24 * 60 * 60 * 1000;

export const VALUATION_SIGNAL_LABELS = {
  'STRONG BUY': 'COMPRA FUERTE',
  BUY: 'COMPRA',
  HOLD: 'MANTENER',
  'REDUCE / TRIM': 'REDUCIR',
  SELL: 'VENTA'
};

export function valuationSignalClass(signal) {
  if (signal === 'STRONG BUY' || signal === 'BUY') return 'text-emerald-400';
  if (signal === 'HOLD') return 'text-sky-400';
  if (signal === 'REDUCE / TRIM') return 'text-amber-400';
  if (signal === 'SELL') return 'text-rose-400';
  return 'text-slate-500';
}

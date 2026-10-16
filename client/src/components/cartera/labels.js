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

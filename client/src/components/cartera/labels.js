export const LEDGER_TRADE_CURRENCIES = ['USD', 'ARS', 'USDT'];
export const CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT', 'EUR', 'GBP', 'CHF', 'CAD', 'BRL', 'JPY', 'HKD'];
export const isTradeableCurrency = (curr) =>
  typeof curr === 'string' && LEDGER_TRADE_CURRENCIES.includes(curr.trim().toUpperCase());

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

export const CONVICTION_TIERS = [
  {
    value: 'tier_1',
    shortLabel: 'T1',
    label: 'Tier 1 · Alta convicción',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
  },
  {
    value: 'tier_2',
    shortLabel: 'T2',
    label: 'Tier 2 · Convicción media',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30'
  },
  {
    value: 'tier_3',
    shortLabel: 'T3',
    label: 'Tier 3 · Especulativa / En prueba',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30'
  }
];
export const convictionMeta = (v) => CONVICTION_TIERS.find((x) => x.value === v) || null;

export const RISK_LEVELS = [
  {
    value: 'low',
    label: 'Bajo',
    shortLabel: 'Bajo',
    barClass: 'bg-emerald-500',
    dotClass: 'bg-emerald-400',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    inheritedBadgeClass: 'bg-emerald-500/5 text-emerald-400/75 border-emerald-500/20'
  },
  {
    value: 'moderate',
    label: 'Moderado',
    shortLabel: 'Mod',
    barClass: 'bg-sky-500',
    dotClass: 'bg-sky-400',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    inheritedBadgeClass: 'bg-sky-500/5 text-sky-400/75 border-sky-500/20'
  },
  {
    value: 'high',
    label: 'Alto',
    shortLabel: 'Alto',
    barClass: 'bg-amber-500',
    dotClass: 'bg-amber-400',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    inheritedBadgeClass: 'bg-amber-500/5 text-amber-400/75 border-amber-500/20'
  },
  {
    value: 'very_high',
    label: 'Muy Alto',
    shortLabel: 'M. Alto',
    barClass: 'bg-rose-500',
    dotClass: 'bg-rose-400',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    inheritedBadgeClass: 'bg-rose-500/5 text-rose-400/75 border-rose-500/20'
  }
];
export const riskLevelMeta = (v) => RISK_LEVELS.find((x) => x.value === v) || null;

export const ROADMAP_STATUSES = [
  { value: 'pending', label: 'Pendiente', badgeClass: 'bg-slate-800 text-slate-300 border-slate-700' },
  { value: 'in_progress', label: 'En curso', badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  { value: 'done', label: 'Completado', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
];
export const roadmapStatusMeta = (v) => ROADMAP_STATUSES.find((x) => x.value === v) || ROADMAP_STATUSES[0];

export const DEFAULT_CATEGORY_COLOR = '#6366f1';

export const COMMON_EXCHANGES = [
  { id: 'NASDAQ', label: 'NASDAQ (EE.UU.)' },
  { id: 'NYSE', label: 'NYSE (EE.UU.)' },
  { id: 'NYSE ARCA', label: 'NYSE ARCA (EE.UU.)' },
  { id: 'US', label: 'US (EE.UU. genérico)' },
  { id: 'LSE', label: 'LSE (Londres, UK)' },
  { id: 'XETRA', label: 'XETRA (Alemania)' },
  { id: 'SIX', label: 'SIX (Suiza)' },
  { id: 'AMS', label: 'AMS (Ámsterdam)' },
  { id: 'EPA', label: 'EPA (París)' },
  { id: 'MIL', label: 'MIL (Milán)' },
  { id: 'BCBA', label: 'BCBA / BYMA (Argentina)' },
  { id: 'OTHER', label: 'Otro mercado...' }
];

export const PRICE_SOURCE_LABELS = {
  finnhub: 'Finnhub',
  yahoo: 'Yahoo Finance',
  binance: 'Binance',
  alphavantage: 'Alpha Vantage',
  manual: 'Manual'
};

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

export const REGIME_LABELS = {
  CAPITAL_LIGHT_COMPOUNDER: 'Compounder Ligero',
  CAPEX_GROWTH_TECH: 'Tech CapEx / Re-inversión',
  CYCLICAL_HARDWARE: 'Hardware Cíclico',
  FINANCIAL_FINTECH: 'Financiero / FinTech',
  DEFENSIVE_DIVIDEND: 'Defensivo / Dividendos',
  REIT_OR_NON_DCF: 'Inmobiliario / No-DCF'
};

export const LENS_LABELS = {
  COMPOUNDER_QARP: {
    label: 'QARP',
    fullName: 'Quality at a Reasonable Price',
    badgeClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-800'
  },
  GARP: {
    label: 'GARP',
    fullName: 'Growth at a Reasonable Price',
    badgeClass: 'bg-indigo-950/80 text-indigo-300 border-indigo-800'
  },
  DIVIDEND_SHIELD: {
    label: 'DIVIDEND',
    fullName: 'Dividend Shield & Yield',
    badgeClass: 'bg-cyan-950/80 text-cyan-300 border-cyan-800'
  },
  DEEP_VALUE: {
    label: 'DEEP VALUE',
    fullName: 'Deep Value & Margin of Safety',
    badgeClass: 'bg-amber-950/80 text-amber-300 border-amber-800'
  }
};

export const COMBINED_RECOMMENDATION_LABELS = {
  CONVICTION_BUY: {
    label: 'CONVICCIÓN',
    badgeClass: 'text-emerald-300 bg-emerald-950/90 border-emerald-700/80',
    description: 'Base y estrés convalidan compra sin deterioro grave'
  },
  GROWTH_HOLD: {
    label: 'HOLD CALIDAD',
    badgeClass: 'text-sky-300 bg-sky-950/90 border-sky-700/80',
    description: 'Cara por números pasados pero moat y catalizadores justifican mantener'
  },
  VALUE_TRAP_WAIT: {
    label: 'TRAMPA ESPERAR',
    badgeClass: 'text-amber-300 bg-amber-950/90 border-amber-700/80',
    description: 'Barata por números pasados pero cara o riesgosa bajo estrés'
  },
  STRONG_SELL: {
    label: 'VENTA CLARA',
    badgeClass: 'text-rose-300 bg-rose-950/90 border-rose-700/80',
    description: 'Cara en ambos escenarios y con deterioro fundamental'
  }
};

export const LLM_VERDICT_LABELS = {
  BUY: { label: 'BUY', className: 'text-emerald-400' },
  HOLD: { label: 'HOLD', className: 'text-sky-400' },
  WAIT: { label: 'WAIT', className: 'text-amber-400' },
  SELL: { label: 'SELL', className: 'text-rose-400' }
};

export const LLM_DISCLAIMER =
  'Las sugerencias de IA son auditorías de apoyo cualitativo y pruebas de estrés paramétricas. No constituyen asesoramiento financiero.';

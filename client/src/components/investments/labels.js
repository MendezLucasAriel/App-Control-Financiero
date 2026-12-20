// Account labels moved to components/accounts/labels.js (C0). Re-exported until the legacy module is removed (C8).
export {
  CURRENCIES, ACCOUNT_TYPES, accountTypeLabel, accountTypeIcon,
  RATE_TYPES, CONSOLIDATION_RATE_TYPES, rateTypeLabel, MOVEMENT_KIND_LABELS, todayISO
} from '../accounts/labels';


export const ASSET_TYPES = [
  { value: 'stock', label: 'Acciones' },
  { value: 'cedear', label: 'CEDEARs' },
  { value: 'etf', label: 'ETFs' },
  { value: 'crypto', label: 'Cripto' },
  { value: 'bond', label: 'Bonos' },
  { value: 'fci', label: 'FCI' },
  { value: 'plazo_fijo', label: 'Plazos Fijos' },
  { value: 'other', label: 'Otros' }
];
export const assetTypeLabel = (t) => ASSET_TYPES.find((x) => x.value === t)?.label || t;

export const YIELD_TYPES = [
  { value: 'dividend', label: 'Dividendo' },
  { value: 'coupon', label: 'Cupón' },
  { value: 'interest', label: 'Interés' },
  { value: 'amortization', label: 'Amortización' },
  { value: 'other', label: 'Otro' }
];
export const yieldTypeLabel = (t) => YIELD_TYPES.find((x) => x.value === t)?.label || t;

// Prices under 1 (small crypto, FCI) are shown with up to 8 decimals.
export const priceDecimals = (price) => (price !== null && price !== undefined && Math.abs(price) < 1 ? 8 : 2);

// Client-side quantity check (same rule as the backend).
export const QTY_REGEX = /^\d+(\.\d{1,12})?$/;

export const ALLOCATION_TYPES = [...ASSET_TYPES, { value: 'cash', label: 'Liquidez' }];
export const allocationTypeLabel = (t) => ALLOCATION_TYPES.find((x) => x.value === t)?.label || t;

export const TYPE_COLORS = {
  stock: '#6366f1', cedear: '#8b5cf6', etf: '#10b981', crypto: '#f59e0b', bond: '#06b6d4',
  fci: '#14b8a6', plazo_fijo: '#ec4899', other: '#64748b', cash: '#94a3b8'
};

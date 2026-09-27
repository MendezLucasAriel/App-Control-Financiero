import { Landmark, Wallet, BarChart3, Layers, DollarSign } from 'lucide-react';

export const CURRENCIES = ['ARS', 'USD', 'USDT'];

export const ACCOUNT_TYPES = [
  { value: 'bank', label: 'Banco', icon: Landmark },
  { value: 'wallet', label: 'Billetera virtual', icon: Wallet },
  { value: 'broker', label: 'Broker', icon: BarChart3 },
  { value: 'exchange', label: 'Exchange', icon: Layers },
  { value: 'cash', label: 'Efectivo', icon: DollarSign }
];
export const accountTypeLabel = (t) => ACCOUNT_TYPES.find((x) => x.value === t)?.label || t;
export const accountTypeIcon = (t) => ACCOUNT_TYPES.find((x) => x.value === t)?.icon || Wallet;

export const RATE_TYPES = [
  { value: 'ccl', label: 'CCL' },
  { value: 'cripto', label: 'Cripto' },
  { value: 'mep', label: 'MEP' },
  { value: 'oficial', label: 'Oficial' },
  { value: 'custom', label: 'Personalizado' }
];
export const CONSOLIDATION_RATE_TYPES = RATE_TYPES.filter((r) => r.value === 'ccl' || r.value === 'cripto');
export const rateTypeLabel = (t) => RATE_TYPES.find((x) => x.value === t)?.label || t;

export const MOVEMENT_KIND_LABELS = {
  opening: 'Saldo inicial',
  adjustment: 'Ajuste',
  transfer_in: 'Transferencia recibida',
  transfer_out: 'Transferencia enviada',
  transfer_fee: 'Comisión transferencia',
  fx_in: 'Conversión (ingreso)',
  fx_out: 'Conversión (egreso)',
  fx_fee: 'Comisión conversión',
  trade_buy: 'Compra de activo',
  trade_sell: 'Venta de activo',
  yield: 'Renta cobrada'
};

export const todayISO = () => new Date().toISOString().slice(0, 10);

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

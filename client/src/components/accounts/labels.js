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
  yield: 'Renta cobrada',
  income: 'Ingreso',
  expense: 'Gasto'
};

export const todayISO = () => new Date().toISOString().slice(0, 10);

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

export const LIQUID_ACCOUNT_TYPES = ['cash', 'wallet', 'bank'];

// Resolves default payment method name:
// 1. Most-used active liquid account (cash, wallet, bank) by usage_count > 0
// 2. First active liquid account by display_order (already sorted by GET /api/accounts)
// 3. 'Efectivo' when no active liquid accounts exist
export function resolveDefaultPaymentMethod(accounts = []) {
  const liquid = (accounts || []).filter(
    (a) =>
      a &&
      (a.is_active === undefined || Number(a.is_active) === 1) &&
      LIQUID_ACCOUNT_TYPES.includes(a.type) &&
      typeof a.name === 'string' &&
      a.name.trim() !== ''
  );
  if (liquid.length === 0) return 'Efectivo';

  let best = liquid[0];
  let bestCount = Number(best.usage_count) || 0;
  for (let i = 1; i < liquid.length; i++) {
    const cnt = Number(liquid[i].usage_count) || 0;
    if (cnt > bestCount) {
      best = liquid[i];
      bestCount = cnt;
    }
  }
  return best.name.trim();
}

// Builds deduplicated datalist suggestions from real user accounts, generic methods, and cards.
export function buildPaymentMethodSuggestions(accounts = [], cards = [], { includeCards = true } = {}) {
  const seen = new Set();
  const list = [];
  const add = (name) => {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(clean);
  };

  for (const a of accounts || []) {
    if (a && (a.is_active === undefined || Number(a.is_active) === 1) && LIQUID_ACCOUNT_TYPES.includes(a.type)) {
      add(a.name);
    }
  }
  add('Efectivo');
  add('Transferencia');
  if (includeCards) {
    for (const c of cards || []) {
      if (c && (c.is_active === undefined || Number(c.is_active) === 1)) {
        add(c.name);
      }
    }
  }
  return list;
}

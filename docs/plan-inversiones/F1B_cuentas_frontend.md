# F1B · Pestaña "Patrimonio & Inversiones": cuentas, transferencias y FX (frontend)

**Branch:** `feat/inv-f1b-cuentas-frontend`
**Objetivo:** nueva pestaña con dos sub-pestañas: **Patrimonio y Cuentas** y **Historial**. Consume la API de F1A. **Sin cambios de backend.**

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md` (secciones 1, 5.4 y 5.5)
- `docs/plan-inversiones/F1A_cuentas_backend.md` (contratos de la API: T5, T6 y T7)
- `client/src/App.jsx`, `client/src/components/Header.jsx`, `client/src/services/api.js`, `client/src/utils/format.js`
- `client/src/components/InstallmentsView.jsx` (patrón de vista con modal propio)

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/utils/format.js` | MODIFICAR: agregar funciones al final |
| `client/src/services/api.js` | MODIFICAR: agregar funciones al final |
| `client/src/components/Header.jsx` | MODIFICAR: 1 botón de pestaña + import de ícono |
| `client/src/App.jsx` | MODIFICAR: 1 import + 1 bloque de render |
| `client/src/components/investments/labels.js` | CREAR |
| `client/src/components/investments/ui.jsx` | CREAR |
| `client/src/components/investments/InvestmentsView.jsx` | CREAR |
| `client/src/components/investments/NetWorthPanel.jsx` | CREAR |
| `client/src/components/investments/AccountCard.jsx` | CREAR |
| `client/src/components/investments/OperationsHistory.jsx` | CREAR |
| `client/src/components/investments/UsdAveragePanel.jsx` | CREAR |
| `client/src/components/investments/modals/AccountModal.jsx` | CREAR |
| `client/src/components/investments/modals/AdjustmentModal.jsx` | CREAR |
| `client/src/components/investments/modals/TransferModal.jsx` | CREAR |
| `client/src/components/investments/modals/ConversionModal.jsx` | CREAR |
| `client/src/components/investments/modals/FxRateModal.jsx` | CREAR |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No crear las sub-pestañas "Portafolio" ni "Estrategias" ni placeholders para ellas (llegan en F2B/F3B).
- No tocar `formatCurrency` ni ninguna función existente de `format.js`/`api.js`.
- No agregar librerías. No usar `localStorage`.
- No modificar el backend.

---

## T1 · Formatos (`client/src/utils/format.js`)
Agregar **al final** del archivo, exactamente:

```js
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
```

**Check:** `npm run build` OK.
**Commit:** `feat(inv-f1b): T1 formatos de dinero, cantidades y porcentajes`

---

## T2 · Cliente HTTP (`client/src/services/api.js`)
Agregar **al final** del archivo, exactamente:

```js
// ---------- Accounts / Patrimonio ----------
function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') sp.append(key, val);
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

async function sendJson(method, url, data) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  return res.json();
}

export async function fetchAccounts(includeInactive = false) {
  const res = await fetch(`${API_BASE}/accounts${buildQuery({ include_inactive: includeInactive ? '1' : '' })}`);
  return res.json();
}
export const createAccount = (data) => sendJson('POST', `${API_BASE}/accounts`, data);
export const updateAccount = (id, data) => sendJson('PUT', `${API_BASE}/accounts/${id}`, data);
export const deleteAccount = (id) => sendJson('DELETE', `${API_BASE}/accounts/${id}`);
export const createAccountAdjustment = (id, data) => sendJson('POST', `${API_BASE}/accounts/${id}/adjustments`, data);

export async function fetchAccountMovements(filters = {}) {
  const res = await fetch(`${API_BASE}/accounts/movements${buildQuery(filters)}`);
  return res.json();
}
export const deleteAccountMovement = (id) => sendJson('DELETE', `${API_BASE}/accounts/movements/${id}`);

export async function fetchTransfers(filters = {}) {
  const res = await fetch(`${API_BASE}/accounts/transfers${buildQuery(filters)}`);
  return res.json();
}
export const createTransfer = (data) => sendJson('POST', `${API_BASE}/accounts/transfers`, data);
export const deleteTransfer = (id) => sendJson('DELETE', `${API_BASE}/accounts/transfers/${id}`);

export async function fetchConversions(filters = {}) {
  const res = await fetch(`${API_BASE}/accounts/conversions${buildQuery(filters)}`);
  return res.json();
}
export const createConversion = (data) => sendJson('POST', `${API_BASE}/accounts/conversions`, data);
export const deleteConversion = (id) => sendJson('DELETE', `${API_BASE}/accounts/conversions/${id}`);

export async function fetchFxRates(filters = {}) {
  const res = await fetch(`${API_BASE}/accounts/fx-rates${buildQuery(filters)}`);
  return res.json();
}
export async function fetchLatestFxRates() {
  const res = await fetch(`${API_BASE}/accounts/fx-rates/latest`);
  return res.json();
}
export const saveFxRate = (data) => sendJson('POST', `${API_BASE}/accounts/fx-rates`, data);
export const deleteFxRate = (id) => sendJson('DELETE', `${API_BASE}/accounts/fx-rates/${id}`);

export async function fetchUsdStats(rateType) {
  const res = await fetch(`${API_BASE}/accounts/usd-stats${buildQuery({ rate_type: rateType })}`);
  return res.json();
}
export async function fetchNetWorth({ base, rate_type } = {}) {
  const res = await fetch(`${API_BASE}/accounts/net-worth${buildQuery({ base, rate_type })}`);
  return res.json();
}
```

**Commit:** `feat(inv-f1b): T2 cliente HTTP de cuentas y patrimonio`

---

## T3 · Etiquetas y componentes base

### `client/src/components/investments/labels.js` (exacto)
```js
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
```

### `client/src/components/investments/ui.jsx` (exacto)
```jsx
import React from 'react';
import { X, AlertTriangle } from 'lucide-react';

export function ModalShell({ title, onClose, children, maxWidth = 'max-w-lg' }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl shadow-xl p-6`}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-white">{title}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800" title="Cerrar">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function WarningBox({ title, items = [] }) {
  if (!title && items.length === 0) return null;
  return (
    <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl p-3 text-xs flex gap-2">
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      <div>
        {title && <p className="font-semibold">{title}</p>}
        {items.map((w, i) => <p key={i}>{w}</p>)}
      </div>
    </div>
  );
}

export function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl p-3 text-xs">{message}</div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-300">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputClass =
  'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/50';

export const primaryButtonClass =
  'inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl px-3.5 py-2 text-xs font-semibold transition';

export const secondaryButtonClass =
  'inline-flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-xl px-3 py-2 text-xs transition';

// options: [{ value, label }]
export function SegmentedControl({ options, value, onChange }) {
  return (
    <div className="inline-flex bg-slate-800/80 p-1 rounded-xl border border-slate-700/60">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
            value === o.value ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const amountColor = (n) => (n > 0 ? 'text-emerald-400' : n < 0 ? 'text-rose-400' : 'text-slate-300');
```

**Commit:** `feat(inv-f1b): T3 etiquetas y componentes base de UI`

---

## T4 · Pestaña en Header y App

### `Header.jsx`
- Agregar `Landmark` al import de `lucide-react`.
- Agregar un botón **inmediatamente después** del botón de `'installments'`, copiando su markup con estos cambios: `onTabChange('investments')`, condición `activeTab === 'investments'`, clase activa `bg-emerald-600 text-white shadow-sm`, ícono `<Landmark className="w-3.5 h-3.5 text-emerald-300" />` y texto `<span>Patrimonio & Inversiones</span>`.

### `App.jsx`
- Import: `import InvestmentsView from './components/investments/InvestmentsView';`
- Render, **inmediatamente después** del bloque `activeTab === 'installments'`:
```jsx
        {activeTab === 'investments' && (
          <InvestmentsView refreshKey={refreshKey} />
        )}
```

**Commit:** `feat(inv-f1b): T4 pestaña Patrimonio & Inversiones`

---

## T5 · `InvestmentsView.jsx` (contenedor)
Implementar **exactamente** así:

```jsx
import React, { useState, useEffect } from 'react';
import { Landmark, History, Info } from 'lucide-react';
import { fetchSettings, saveSettings } from '../../services/api';
import { SegmentedControl } from './ui';
import { CONSOLIDATION_RATE_TYPES } from './labels';
import NetWorthPanel from './NetWorthPanel';
import OperationsHistory from './OperationsHistory';

// Later phases insert new sub-tabs into this array.
const SUBTABS = [
  { id: 'patrimonio', label: 'Patrimonio y Cuentas', icon: Landmark },
  { id: 'historial', label: 'Historial', icon: History }
];

export default function InvestmentsView({ refreshKey }) {
  const [activeSubTab, setActiveSubTab] = useState('patrimonio');
  const [base, setBase] = useState('USD');
  const [rateType, setRateType] = useState('ccl');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    fetchSettings().then((res) => {
      const saved = res?.data?.consolidation_rate_type;
      if (saved === 'ccl' || saved === 'cripto') setRateType(saved);
    }).catch(() => {});
  }, []);

  const handleRateTypeChange = (value) => {
    setRateType(value);
    saveSettings({ consolidation_rate_type: value }).catch(() => {});
  };

  const onChanged = () => setReloadToken((t) => t + 1);
  const shared = { base, rateType, reloadToken: reloadToken + refreshKey, onChanged };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-white">Patrimonio & Inversiones</h1>
            <span
              className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700"
              title="Esta vista no depende del mes seleccionado arriba."
            >
              <Info className="w-3 h-3" /> Foto al día de hoy
            </span>
          </div>
          <p className="text-sm text-slate-400">Bancos, billeteras, brokers y exchanges en un solo lugar.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            options={[{ value: 'ARS', label: 'ARS' }, { value: 'USD', label: 'USD' }]}
            value={base}
            onChange={setBase}
          />
          <SegmentedControl options={CONSOLIDATION_RATE_TYPES} value={rateType} onChange={handleRateTypeChange} />
        </div>
      </div>

      <nav className="flex gap-2 border-b border-slate-800 pb-2 overflow-x-auto">
        {SUBTABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setActiveSubTab(t.id)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                activeSubTab === t.id ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </nav>

      {activeSubTab === 'patrimonio' && <NetWorthPanel {...shared} />}
      {activeSubTab === 'historial' && <OperationsHistory {...shared} />}
    </div>
  );
}
```

**Commit:** `feat(inv-f1b): T5 contenedor InvestmentsView`

---

## T6 · `NetWorthPanel.jsx` + `AccountCard.jsx`

### NetWorthPanel `({ base, rateType, reloadToken, onChanged })`
**Datos** (en un `useEffect` que depende de `[base, rateType, reloadToken]`):
- `fetchNetWorth({ base, rate_type: rateType })` → `netWorth` (`res.data`) y `warnings` (`res.warnings`).
- `fetchAccounts(true)` → `accounts` (lista completa, para modales y edición).
- Estado `loading` con `Loader2` animado (`animate-spin`) mientras carga.

**Layout (de arriba a abajo):**
1. **Tres tarjetas** (`grid grid-cols-1 md:grid-cols-3 gap-4`):
   - "Subtotal en pesos": `formatMoney(netWorth.subtotal_ars, 'ARS')`, y debajo en `text-xs text-slate-400`: `Liquidez {formatMoney(liquidity.ARS)} · Activos {formatMoney(assets.ARS)}`.
   - "Subtotal en dólares": `formatMoney(netWorth.subtotal_usd, 'USD')`, y debajo: `Liquidez {formatMoney(liquidity.USD + liquidity.USDT * usdt_usd_rate, 'USD')} · Activos {formatMoney(assets.USD + assets.USDT * usdt_usd_rate, 'USD')}`. Si `liquidity.USDT !== 0`, una línea extra: `Incluye {formatMoney(liquidity.USDT, 'USDT')} (1 USDT = {usdt_usd_rate} USD)`.
   - "Patrimonio consolidado en {base}": `formatMoney(netWorth.consolidated, base)` con `text-3xl font-bold text-emerald-400`, o `—` si es `null`.
2. **Tira de cotización** (`flex items-center justify-between` dentro de una tarjeta):
   - Si `netWorth.rate`: `Cotización {rateTypeLabel(rateType)}: {formatMoney(rate.ars_per_usd, 'ARS')} por USD · {formatDate(rate.date)}`.
   - Si `null`: `<WarningBox items={warnings} />`.
   - Botón secundario a la derecha: "Cargar cotización", que abre `FxRateModal` con `defaultRateType={rateType}`.
3. **Botonera** (`flex flex-wrap gap-2`):
   - Primario: `Plus` "Nueva cuenta" → `AccountModal` (crear).
   - Secundario: `ArrowRight` "Transferir" → `TransferModal`.
   - Secundario: `RotateCcw` "Convertir moneda" → `ConversionModal`.
   - Secundario: `Edit3` "Ajustar saldo" → `AdjustmentModal` sin cuenta preseleccionada.
   - Deshabilitar Transferir/Convertir/Ajustar si no hay cuentas activas.
4. **Grilla de cuentas** (`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4`): un `AccountCard` por cada `netWorth.by_account`, pasando la cuenta completa de `accounts` (buscada por id) mezclada con `liquidity`, `assets` y `total_base`.
5. **Estado vacío** (si `accounts.length === 0`): tarjeta centrada con el texto "Todavía no cargaste cuentas. Empezá creando tus bancos, billeteras y brokers." y el botón "Nueva cuenta".

Todos los modales reciben `onSaved={onChanged}` y `onClose` para cerrarlos.

### AccountCard `({ account, base, onEdit, onAdjust })`
- Tarjeta `bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3`.
- **Encabezado**: círculo de 36px con fondo `account.color` al 20% (`style={{ backgroundColor: account.color + '33' }}`) y el ícono `accountTypeIcon(account.type)` en color `account.color`. Al lado, `name` (`font-semibold text-white`) y debajo `accountTypeLabel(type)` (`text-xs text-slate-400`). A la derecha, badges: "Cartera" (`bg-emerald-500/15 text-emerald-300 border border-emerald-500/30`) si `include_in_portfolio`, y "Inactiva" (`bg-slate-700 text-slate-300`) si `!is_active`.
- **Cuerpo**: una línea por cada moneda con `liquidity[c] !== 0`: etiqueta `c` a la izquierda y `formatMoney(liquidity[c], c, { maxDecimals: c === 'USDT' ? 6 : 2 })` a la derecha, con color `amountColor`. Si todas son 0: "Sin saldo" en `text-slate-500`. Si alguna `assets[c] !== 0`, una línea "Activos en custodia" con los montos (se va a ver a partir de F2).
- **Pie**: `Total en {base}: {total_base !== null ? formatMoney(total_base, base) : '—'}` y dos botones chicos: `Edit3` (título "Editar cuenta") → `onEdit(account)`, y "Ajustar" → `onAdjust(account)`.

**Commit:** `feat(inv-f1b): T6 panel de patrimonio y tarjetas de cuenta`

---

## T7 · Modales

**Comportamiento común (TODOS los modales de esta carpeta):**
```text
- Usar ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox de ./ui (o ../ui).
- Estado: form, saving, error, savedWarnings (null | string[]).
- Al guardar:
    setSaving(true); const res = await createX(payload); setSaving(false);
    if (!res.success) { setError(res.error || 'No se pudo guardar.'); return; }
    onSaved();
    if (res.warnings && res.warnings.length > 0) setSavedWarnings(res.warnings);
    else onClose();
- Si savedWarnings !== null: ocultar el formulario y mostrar
    <WarningBox title="Operación guardada con advertencias" items={savedWarnings} />
  y un único botón primario "Entendido" que llama a onClose().
- Montos: inputs type="text" inputMode="decimal"; convertir con normalizeDecimalInput() y Number() antes de enviar.
- Fechas: input type="date", default todayISO().
- Botones al pie: secundario "Cancelar" + primario "Guardar" (deshabilitado mientras saving o si el form es inválido).
```

### AccountModal `({ account, onClose, onSaved })`. `account` null = crear
- Campos: **Nombre** · **Tipo** (select `ACCOUNT_TYPES`) · checkbox **"Incluir en cartera de inversión"** con hint "Marcá las cuentas donde invertís (brokers, exchanges). Se usan para aportes, rendimiento y estrategias." · **Color** (`input type="color"`, default `#6366f1`) · **Notas** (textarea 2 filas).
- Al crear: mientras el usuario no toque el checkbox, su valor sigue al tipo (`true` para broker/exchange).
- Solo al crear: sección **"Saldos iniciales (opcional)"** con 3 inputs (ARS, USD, USDT) y **una** fecha común. Enviar solo los montos distintos de 0 en `opening_balances`.
- Solo al editar: checkbox **"Cuenta activa"** y botón rojo a la izquierda del pie, "Eliminar cuenta" (`Trash2`): `window.confirm('¿Eliminar la cuenta? Solo se puede si no tiene movimientos.')` → `deleteAccount`. Si falla, mostrar `res.error` en `ErrorBox` (ej.: el 409 que sugiere desactivar).
- Guardar: `createAccount` o `updateAccount(account.id, {...})`.

### AdjustmentModal `({ accounts, defaultAccountId, onClose, onSaved })`
- Campos: **Cuenta** (solo activas) · **Tipo** (select: "Ajuste" = `adjustment`, "Saldo inicial" = `opening`) · **Moneda** · **Monto** (hint "Usá un número negativo para restar") · **Fecha** · **Notas**.
- Mostrar `Saldo actual: X` y `Saldo resultante: Y` de la cuenta y moneda elegidas (con `account.balances`).
- Guardar: `createAccountAdjustment(accountId, { currency, amount, date, notes, kind })`.

### TransferModal `({ accounts, onClose, onSaved })`
- Campos: **Desde** · **Hacia** (select que excluye la cuenta "Desde") · **Moneda** · **Monto que llega al destino** · **Comisión** (default `0`, hint "Se cobra además en la cuenta de origen") · **Fecha** · **Notas**.
- Vista previa (`bg-slate-800/50 rounded-xl p-3 text-xs`): `Se debitan {formatMoney(monto+comisión)} de {Desde}` y `Se acreditan {formatMoney(monto)} en {Hacia}`.
- **Pre-chequeo de liquidez (decisión 2)**: si `balances[moneda] de Desde < monto + comisión`, mostrar **antes de guardar** `<WarningBox items={['Saldo insuficiente: {Desde} tiene {X}; quedará en {Y}. Podés guardar igual.']} />`. **No** deshabilitar el botón.
- Guardar: `createTransfer({ source_account_id, target_account_id, currency, amount, fee, date, notes })`.

### ConversionModal `({ accounts, onClose, onSaved })`
- Campos: **Cuenta** · fila **"Entregás"**: moneda + monto · fila **"Recibís"**: moneda + monto (monedas distintas; si el usuario elige la misma, mostrar error y deshabilitar Guardar) · **Comisión** (default 0) + **Moneda de la comisión** (select con las dos monedas elegidas; default la de "Entregás") · **Fecha** · **Notas**.
- En vivo, si una de las dos monedas es ARS: `Tipo de cambio implícito: {formatMoney(montoARS / montoOtra, 'ARS')} por {otraMoneda}`.
- Pre-chequeo de liquidez sobre la moneda de "Entregás" (igual que en transferencias).
- Guardar: `createConversion({ account_id, from_currency, from_amount, to_currency, to_amount, fee, fee_currency, date, notes })`.

### FxRateModal `({ defaultRateType, onClose, onSaved })`
- Campos: **Tipo** (select `RATE_TYPES`, default `defaultRateType`) · **Fecha** (default hoy) · **Pesos por dólar**.
- Debajo del formulario: "Últimas cotizaciones {tipo}", con las últimas 5 de `fetchFxRates({ rate_type, limit: 5 })` (fecha + valor + botón `Trash2` que confirma y llama `deleteFxRate`, después recarga la lista y llama `onSaved()`).
- Guardar: `saveFxRate({ date, rate_type, ars_per_usd })`.

**Commit:** `feat(inv-f1b): T7 modales de cuentas, ajustes, transferencias, conversiones y cotizaciones`

---

## T8 · `OperationsHistory.jsx` + `UsdAveragePanel.jsx`

### OperationsHistory `({ rateType, reloadToken, onChanged })`
- Arriba: `SegmentedControl` con `[{ value: 'transfers', label: 'Transferencias' }, { value: 'fx', label: 'Conversiones FX' }, { value: 'movements', label: 'Movimientos' }]` (default `'transfers'`), y a la derecha un select **"Cuenta"** ("Todas" + cuentas de `fetchAccounts(true)`) que filtra por `account_id`.
- Tabla estilo repo: `w-full text-sm`, encabezados `text-xs uppercase text-slate-500`, filas `border-t border-slate-800`. Si no hay filas: "No hay operaciones registradas."
- **Transferencias** (`fetchTransfers`): Fecha (`formatDate`) · `Origen → Destino` · Moneda · Acreditado (`formatMoney`) · Comisión · Notas · botón `Trash2` → `window.confirm('¿Eliminar esta transferencia? Se revierten sus movimientos.')` → `deleteTransfer` → recargar + `onChanged()`.
- **Conversiones FX** (`fetchConversions`), en un layout `grid lg:grid-cols-3 gap-4` (tabla `lg:col-span-2` + `UsdAveragePanel` en la tercera columna): Fecha · Cuenta · Entregó (`formatMoney(from_amount, from_currency)`) · Recibió · TC (`rate_ars_per_usd ? formatMoney(rate, 'ARS') : '—'`) · Comisión (`fee > 0 ? formatMoney(fee, fee_currency) : '—'`) · `Trash2` (mismo patrón, texto "¿Eliminar esta conversión? Se revierten sus movimientos.").
- **Movimientos** (`fetchAccountMovements({ account_id, limit: 300 })`): Fecha · Cuenta · Tipo (`MOVEMENT_KIND_LABELS[kind]`) · Moneda · Monto (`amountColor`) · Notas · `Trash2` **solo si `ref_type === null`** ("¿Eliminar este ajuste?").
- Recargar cuando cambian el segmento, la cuenta o `reloadToken`.

### UsdAveragePanel `({ rateType, reloadToken })`
- Datos: `fetchUsdStats(rateType)`.
- Tarjeta con título "Dólar promedio de tu tenencia".
  - Si `avg_rate === null`: "Todavía no registraste compras de dólares con conversiones."
  - Si no: número grande `formatMoney(avg_rate, 'ARS')` + " por USD". Filas:
    - "Dólares comprados en tenencia": `formatMoney(usd_held, 'USD')`
    - "Costo en pesos": `formatMoney(ars_cost, 'ARS')`
    - "Resultado realizado": `formatMoney(realized_ars, 'ARS')` con `amountColor`
    - `Resultado latente vs ${rateTypeLabel(rateType)}`: `unrealized_ars !== null ? formatMoney(unrealized_ars, 'ARS') : 'Cargá una cotización'`
  - Si `unmatched_usd_sold > 0`: `<WarningBox items={[`Vendiste ${formatMoney(unmatched_usd_sold, 'USD')} que no figuran como comprados con conversiones; no se incluyen en el promedio.`]} />`
  - Gráfico `recharts` (`ResponsiveContainer` height 160 → `LineChart` con data `purchases`, `XAxis dataKey="date"` con `tickFormatter={formatDate}`, `YAxis` oculto, `Line dataKey="rate" stroke="#6366f1"`, `ReferenceLine y={avg_rate} stroke="#10b981" strokeDasharray="4 4"`, `Tooltip` con `formatMoney(v, 'ARS')`). Solo si `purchases.length >= 2`.
  - Nota al pie (`text-[11px] text-slate-500`): "Solo cuentan los dólares comprados o vendidos con conversiones. Sueldos o gastos en USD no afectan este promedio."

**Commit:** `feat(inv-f1b): T8 historial de operaciones y panel de dólar promedio`

---

## T9 · PROJECT_INDEX
- Árbol de `client/src/components/`: agregar la carpeta `investments/` con cada archivo y una descripción de una línea.
- Sección 4.A: `'investments'`: renderiza `investments/InvestmentsView.jsx` (sub-pestañas Patrimonio y Cuentas / Historial).
- Sección `format.js`: `formatMoney`, `formatQuantity`, `formatPct`, `normalizeDecimalInput`.

**Commit:** `docs(inv-f1b): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase (`npm run dev`)
- [ ] Aparece la pestaña "Patrimonio & Inversiones" y las otras pestañas siguen funcionando.
- [ ] Sin cuentas se ve el estado vacío. Crear "ARQ" (Billetera, USD 1000) y "IBKR" (Broker): IBKR sale con el badge "Cartera".
- [ ] Transferir 500 USD + comisión 3 de ARQ a IBKR: las tarjetas muestran 497 y 500. En el historial aparece con comisión 3.
- [ ] Transferir 10.000 USD desde ARQ: se ve el aviso ámbar **antes** de guardar; guarda igual y muestra "Operación guardada con advertencias".
- [ ] Borrar la transferencia desde Historial: los saldos vuelven.
- [ ] Conversiones 1.200.000 ARS → 1.000 USD y 1.300.000 → 1.000: el panel de dólar promedio muestra $ 1.250.
- [ ] Sin cotización CCL: aviso ámbar y consolidado "—". Cargar CCL 1250: el consolidado aparece. Cambiar a "Cripto" sin cotización cripto: aviso. Recargar la página: se mantiene la opción elegida (setting guardado).
- [ ] Toggle ARS/USD cambia el consolidado y los totales de las tarjetas.
- [ ] Editar una cuenta con movimientos e intentar eliminarla: se ve el mensaje del 409.
- [ ] `npm run build` y `npm --prefix client run lint` sin errores.

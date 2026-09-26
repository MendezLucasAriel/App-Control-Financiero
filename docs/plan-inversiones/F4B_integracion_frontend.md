# F4B · Integración Transacciones ↔ Cuentas (frontend)

**Branch:** `feat/inv-f4b-integracion-frontend`
**Objetivo:** pantalla para vincular medios de pago con cuentas (crear, vincular o ignorar), selector opcional de cuenta al cargar gastos e ingresos, badge de cuenta en Transacciones y una franja "Patrimonio neto" en el Dashboard.

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-inversiones/F4A_integracion_backend.md` (T4 y T5)
- `client/src/components/QuickExpenseModal.jsx`, `SmartUploadModal.jsx`, `TransactionsView.jsx`, `DashboardView.jsx`
- `client/src/components/investments/NetWorthPanel.jsx`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/services/api.js` | MODIFICAR: 2 funciones al final |
| `client/src/components/investments/modals/PaymentMethodMappingModal.jsx` | CREAR |
| `client/src/components/investments/NetWorthPanel.jsx` | MODIFICAR: 1 botón + modal |
| `client/src/components/investments/AccountSelect.jsx` | CREAR |
| `client/src/components/investments/NetWorthStrip.jsx` | CREAR |
| `client/src/components/QuickExpenseModal.jsx` | MODIFICAR: solo lo indicado en T3 |
| `client/src/components/SmartUploadModal.jsx` | MODIFICAR: solo lo indicado en T3 |
| `client/src/components/TransactionsView.jsx` | MODIFICAR: solo el badge de T4 |
| `client/src/components/DashboardView.jsx` | MODIFICAR: solo insertar `NetWorthStrip` (T5) |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No cambiar estilos, textos ni lógica existente de los modales de gastos, salvo lo indicado.
- No reemplazar el input de texto "Billetera / Medio": se **agrega** el selector de cuenta debajo.
- No tocar los KPIs existentes del Dashboard.

---

## T1 · API
```js
// ---------- Payment method <-> account mapping ----------
export async function fetchPaymentMethodMappings() {
  const res = await fetch(`${API_BASE}/accounts/payment-methods`);
  return res.json();
}
export const savePaymentMethodMappings = (data) => sendJson('POST', `${API_BASE}/accounts/payment-methods/map`, data);
```
**Commit:** `feat(inv-f4b): T1 cliente HTTP de vinculación`

---

## T2 · PaymentMethodMappingModal `({ onClose, onSaved })`
- `ModalShell` con `maxWidth="max-w-3xl"` y título "Vincular medios de pago con cuentas".
- Texto introductorio (`text-xs text-slate-400`): "Vinculá los medios de pago que usás en Transacciones con tus cuentas para que los gastos e ingresos impacten en sus saldos. Las tarjetas de crédito conviene ignorarlas: no son una cuenta con saldo."
- Datos: `fetchPaymentMethodMappings()` y `fetchAccounts(true)`.
- **Tabla**, una fila por medio de pago:
  - **Medio de pago**: nombre en negrita, y debajo `{tx_count} movimientos · {linked_count} vinculados`.
  - **Estado**: chip "Vinculado a {account_name}" (verde) / "Ignorado" (gris) / "Pendiente" (ámbar).
  - **Acción**: select con `keep` "Sin cambios", `map` "Vincular a cuenta existente", `create` "Crear cuenta nueva" e `ignore` "Ignorar". Default: `suggested_action` si `status === 'pending'`; si no, `keep`.
  - **Detalle**:
    - `map`: select de cuentas (default `suggested_account_id` o `account_id`).
    - `create`: input nombre (default = `payment_method`) + select de tipo (`ACCOUNT_TYPES`, default `suggested_type || 'wallet'`).
    - otros: vacío.
- Checkbox **"Aplicar también a los movimientos existentes sin cuenta"** (default marcado).
- Guardar: enviar **solo** las filas con acción ≠ `keep`:
```js
savePaymentMethodMappings({
  apply_to_existing,
  mappings: rows.filter(r => r.action !== 'keep').map(r => ({
    payment_method: r.payment_method,
    action: r.action,
    ...(r.action === 'map' ? { account_id: Number(r.account_id) } : {}),
    ...(r.action === 'create' ? { create: { name: r.createName, type: r.createType } } : {})
  }))
})
```
- Si no hay filas con acción, Guardar queda deshabilitado.
- Éxito: reemplazar el contenido por el resumen `Se crearon {created_accounts.length} cuentas, se reutilizaron {reused_accounts.length}, se guardaron {mappings_saved} vínculos y se actualizaron {transactions_updated} movimientos.` y un botón "Entendido" → `onSaved(); onClose();`.
- Estado vacío: "No hay medios de pago en tus transacciones."

**En `NetWorthPanel.jsx`:** en la botonera, agregar un botón secundario con ícono `Tags` y texto "Vincular medios de pago", que abre este modal con `onSaved={onChanged}`.

**Commit:** `feat(inv-f4b): T2 pantalla de vinculación de medios de pago`

---

## T3 · Selector de cuenta en los modales de carga

### `client/src/components/investments/AccountSelect.jsx` (exacto)
```jsx
import React, { useEffect, useState } from 'react';
import { fetchAccounts } from '../../services/api';

// Optional account selector. Calls onChange(accountId | '', account | null).
export default function AccountSelect({ value, onChange, className }) {
  const [accounts, setAccounts] = useState([]);

  useEffect(() => {
    fetchAccounts(false).then((res) => {
      if (res.success) setAccounts(res.data || []);
    }).catch(() => {});
  }, []);

  if (accounts.length === 0) return null;

  return (
    <div>
      <label className="block text-xs font-semibold text-slate-300 mb-1">Cuenta (opcional)</label>
      <select
        value={value}
        onChange={(e) => {
          const acc = accounts.find((a) => String(a.id) === e.target.value) || null;
          onChange(e.target.value, acc);
        }}
        className={className}
      >
        <option value="">— Automática según el medio —</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
    </div>
  );
}
```

### `QuickExpenseModal.jsx`
1. Import: `import AccountSelect from './investments/AccountSelect';`
2. Estado: `const [accountId, setAccountId] = useState('');`
3. En el `useEffect` que resetea el formulario al abrir (`if (isOpen) { … }`), agregar `setAccountId('');`.
4. Inmediatamente **después** del `<div>` que contiene el input "Billetera / Medio" (el del placeholder `"Mercado Pago, Efectivo..."`), dentro del mismo grid, agregar:
```jsx
            <AccountSelect
              value={accountId}
              onChange={(id, acc) => {
                setAccountId(id);
                if (acc) setPaymentMethod(acc.name);
              }}
              className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
```
5. En el objeto de `createTransaction({...})`, agregar `account_id: accountId ? Number(accountId) : undefined,`.

### `SmartUploadModal.jsx`
Mismo patrón: estado `formAccountId`, reset donde se resetea `formPaymentMethod`, `AccountSelect` después del input "Medio / Billetera" (placeholder `"Mercado Pago, Ualá, Santander, etc."`) que setea `formPaymentMethod` con el nombre de la cuenta, y `account_id: formAccountId ? Number(formAccountId) : undefined` en `createTransaction`.

> Si el usuario no elige cuenta, el backend la resuelve con el mapeo del medio de pago (F4A).

**Commit:** `feat(inv-f4b): T3 selector de cuenta al cargar movimientos`

---

## T4 · Badge de cuenta en `TransactionsView.jsx`
En la celda "Medio de Pago" (el `<span>` que muestra `item.payment_method || 'Mercado Pago'`), agregar **debajo** del span existente:
```jsx
                        {item.account_name && item.account_name !== item.payment_method && (
                          <span className="ml-1 px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px]">
                            {item.account_name}
                          </span>
                        )}
```
**Commit:** `feat(inv-f4b): T4 badge de cuenta en transacciones`

---

## T5 · Franja "Patrimonio neto" en el Dashboard

### `client/src/components/investments/NetWorthStrip.jsx`
Props `({ refreshKey, onNavigate })`.
- `useEffect([refreshKey])`: `fetchSettings()` para leer `consolidation_rate_type` (default `'ccl'`) y después `fetchNetWorth({ base: 'USD', rate_type })`.
- Si `by_account` viene vacío → `return null`.
- Render (una tarjeta `bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3`):
  - Izquierda: ícono `Landmark` (emerald) + "Patrimonio neto" + valor `formatMoney(consolidated, 'USD')` (`text-xl font-bold text-emerald-400`, o `—`). Al lado, en `text-xs text-slate-400`: `ARS {formatMoney(subtotal_ars, 'ARS')} · USD {formatMoney(subtotal_usd, 'USD')}` y, si hay rate, ` · {rateTypeLabel} {formatMoney(rate.ars_per_usd, 'ARS')}`.
  - Derecha: botón secundario "Ver detalle" con `ArrowRight` → `onNavigate()`.

### `DashboardView.jsx`
1. Import: `import NetWorthStrip from './investments/NetWorthStrip';`
2. Inmediatamente **después** del cierre del primer grid de KPIs (`<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">…</div>`), insertar:
```jsx
      <NetWorthStrip refreshKey={refreshKey} onNavigate={() => onNavigateToTab('investments')} />
```
   (`refreshKey` y `onNavigateToTab` ya son props de `DashboardView`. Si `refreshKey` no está desestructurado en la firma, agregarlo.)

**Commit:** `feat(inv-f4b): T5 franja de patrimonio neto en el Dashboard`

---

## T6 · PROJECT_INDEX
Componentes nuevos y cambios en los modales, `TransactionsView` y `DashboardView`.
**Commit:** `docs(inv-f4b): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
- [ ] "Vincular medios de pago" lista los medios reales con sugerencias coherentes: "Visa …" → Ignorar, "Mercado Pago" → Crear (o Vincular si ya existe).
- [ ] Al crear "Mercado Pago" con "aplicar a existentes", su tarjeta en Patrimonio muestra el saldo ARS de ingresos − gastos.
- [ ] Un gasto rápido con el medio "Mercado Pago" (sin elegir cuenta) aparece en Transacciones con el badge de la cuenta (si el nombre difiere) y baja el saldo.
- [ ] Elegir una cuenta en el selector completa el campo "Billetera / Medio".
- [ ] Escanear un comprobante y guardarlo funciona igual que antes.
- [ ] El Dashboard muestra la franja "Patrimonio neto" solo si hay cuentas, y "Ver detalle" lleva a la pestaña.
- [ ] Los KPIs del Dashboard no cambiaron.
- [ ] `npm run build` y `npm --prefix client run lint` sin errores.

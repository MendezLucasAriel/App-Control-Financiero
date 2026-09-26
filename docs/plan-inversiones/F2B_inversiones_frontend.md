# F2B · Sub-pestaña "Portafolio": activos, operaciones y rentas (frontend)

**Branch:** `feat/inv-f2b-inversiones-frontend`
**Objetivo:** tabla de posiciones con métricas, alta de activos, compra y venta con preview del PPP, actualización de precios, rentas y el historial de trades y rentas. **Sin cambios de backend.**

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-inversiones/F2A_inversiones_backend.md` (contratos T4 y T5)
- `docs/plan-inversiones/F1B_cuentas_frontend.md` (componentes base, "Comportamiento común" de modales)
- Todo `client/src/components/investments/`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/services/api.js` | MODIFICAR: agregar funciones al final |
| `client/src/App.jsx` | MODIFICAR: pasar `onRefreshNeeded` a `InvestmentsView` |
| `client/src/components/investments/labels.js` | MODIFICAR: agregar constantes al final |
| `client/src/components/investments/InvestmentsView.jsx` | MODIFICAR: sub-pestaña nueva + prop |
| `client/src/components/investments/OperationsHistory.jsx` | MODIFICAR: 2 segmentos nuevos |
| `client/src/components/investments/PortfolioView.jsx` | CREAR |
| `client/src/components/investments/PositionRow.jsx` | CREAR |
| `client/src/components/investments/modals/AssetModal.jsx` | CREAR |
| `client/src/components/investments/modals/TradeModal.jsx` | CREAR |
| `client/src/components/investments/modals/PriceUpdateModal.jsx` | CREAR |
| `client/src/components/investments/modals/YieldModal.jsx` | CREAR |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No calcular PPP ni PnL "reales" en el frontend: los valores mostrados en tablas salen del backend. El frontend solo calcula **previews rotulados "(estimado)"** dentro de `TradeModal`.
- No convertir `quantity` a `Number` para **enviar**: se envía siempre el string normalizado.
- No crear la sub-pestaña de estrategias.

---

## T1 · API y etiquetas

### `api.js` (al final)
```js
// ---------- Investments ----------
export async function fetchAssets(filters = {}) {
  const res = await fetch(`${API_BASE}/investments/assets${buildQuery(filters)}`);
  return res.json();
}
export const createAsset = (data) => sendJson('POST', `${API_BASE}/investments/assets`, data);
export const updateAsset = (id, data) => sendJson('PUT', `${API_BASE}/investments/assets/${id}`, data);
export const updateAssetPrice = (id, data) => sendJson('PUT', `${API_BASE}/investments/assets/${id}/price`, data);
export const deleteAsset = (id) => sendJson('DELETE', `${API_BASE}/investments/assets/${id}`);

export async function fetchPositions(filters = {}) {
  const res = await fetch(`${API_BASE}/investments/positions${buildQuery(filters)}`);
  return res.json();
}

export async function fetchTrades(filters = {}) {
  const res = await fetch(`${API_BASE}/investments/trades${buildQuery(filters)}`);
  return res.json();
}
export const createTrade = (data) => sendJson('POST', `${API_BASE}/investments/trades`, data);
export const updateTrade = (id, data) => sendJson('PUT', `${API_BASE}/investments/trades/${id}`, data);
export const deleteTrade = (id) => sendJson('DELETE', `${API_BASE}/investments/trades/${id}`);

export async function fetchYields(filters = {}) {
  const res = await fetch(`${API_BASE}/investments/yields${buildQuery(filters)}`);
  return res.json();
}
export const createYield = (data) => sendJson('POST', `${API_BASE}/investments/yields`, data);
export const deleteYield = (id) => sendJson('DELETE', `${API_BASE}/investments/yields/${id}`);

export async function fetchInvestmentsSummary({ base, rate_type } = {}) {
  const res = await fetch(`${API_BASE}/investments/summary${buildQuery({ base, rate_type })}`);
  return res.json();
}
```

### `labels.js` (al final)
```js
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
```

**Commit:** `feat(inv-f2b): T1 cliente HTTP y etiquetas de inversiones`

---

## T2 · Integración en el contenedor
- `App.jsx`: cambiar el render a `<InvestmentsView refreshKey={refreshKey} onRefreshNeeded={() => handleRefreshNeeded()} />`.
- `InvestmentsView.jsx`:
  - Firma: `export default function InvestmentsView({ refreshKey, onRefreshNeeded })`.
  - Importar `TrendingUp` y `PortfolioView`.
  - `SUBTABS`: insertar `{ id: 'portafolio', label: 'Portafolio', icon: TrendingUp }` **entre** `'patrimonio'` y `'historial'`.
  - Render: `{activeSubTab === 'portafolio' && <PortfolioView {...shared} onRefreshNeeded={onRefreshNeeded} />}`.
  - `OperationsHistory` también recibe `onRefreshNeeded={onRefreshNeeded}`.

**Commit:** `feat(inv-f2b): T2 sub-pestaña Portafolio`

---

## T3 · Modales de activos y precios

### AssetModal `({ asset, onClose, onSaved })`. `asset` null = crear
- Campos:
  - **Ticker** (se muestra en mayúsculas mientras se escribe)
  - **Nombre**
  - **Tipo** (select `ASSET_TYPES`)
  - **Moneda de cotización** (select ARS/USD/USDT; hint "Moneda en la que se compra y cotiza")
  - **Bolsa / mercado** (placeholder "NYSE, NASDAQ, BYMA, Binance…")
  - **ISIN** (opcional, mayúsculas; si tiene contenido y no son 12 caracteres, mostrar error inline y deshabilitar Guardar)
  - **Divisor de precio** (default 1; al elegir tipo `bond` pasa a 100 mientras el usuario no lo haya editado; hint "Los bonos argentinos cotizan cada 100 VN: usá 100")
  - **Precio actual** (opcional)
  - Solo si tipo = `plazo_fijo`: **TNA %** y **Fecha de vencimiento** (obligatorios)
  - **Notas**
- Editar: si `asset.has_trades`, **deshabilitar** Moneda y Divisor con hint "No se puede cambiar: el activo tiene operaciones." Botón "Eliminar activo" (solo si `!asset.has_trades`) con confirmación → `deleteAsset`. Checkbox "Activo" (`is_active`).
- Guardar: `createAsset` / `updateAsset`. En creación, `onSaved(res.data)` devuelve el activo creado (lo usa `TradeModal`).

### PriceUpdateModal `({ asset, onClose, onSaved })`
- Muestra `Precio actual: {formatMoney(current_price, currency, { maxDecimals: priceDecimals(current_price) })} · {formatDate(last_price_date)}` o "Sin cotización".
- Campos: **Nuevo precio** y **Fecha** (default hoy). Si el activo es bono: hint "Precio cada 100 VN".
- Guardar: `updateAssetPrice(asset.id, { price, date })`.

**Commit:** `feat(inv-f2b): T3 modales de activo y precio`

---

## T4 · TradeModal (el más importante)

`TradeModal({ accounts, assets, defaults = {}, onClose, onSaved, onAssetsChanged })`
- `defaults`: `{ asset_id, account_id, trade_type }` para abrirlo pre-cargado desde una fila.

**Campos:**
1. **Operación**: `SegmentedControl` Compra (`buy`) / Venta (`sell`).
2. **Cuenta**: select de cuentas activas. Debajo: `Liquidez disponible: {formatMoney(account.balances[asset.currency], asset.currency)}` (cuando hay activo elegido).
3. **Activo**: select con `{ticker} · {exchange} ({currency})` + botón secundario "Nuevo activo" que abre `AssetModal` por encima. Al guardarlo: `onAssetsChanged()` y seleccionar el nuevo `id`.
4. **Cantidad**: input texto (`inputMode="decimal"`). Convertir con `normalizeDecimalInput` y validar con `QTY_REGEX` y > 0. Error inline: "Cantidad inválida (hasta 12 decimales)".
5. **Precio unitario** (si es bono, hint "cada 100 VN").
6. **Comisión** (default 0).
7. **Fecha** (default hoy) y **Notas**.

**Plazo fijo** (`asset.asset_type === 'plazo_fijo'`):
- Compra: la etiqueta de Cantidad pasa a **"Capital invertido"**, el campo Precio se oculta y se envía `price: 1`.
- Venta: Cantidad se precarga con toda la tenencia. Se muestra **"Monto total cobrado"** en lugar de Precio, y se envía `price = montoCobrado / cantidad`.

**Posición actual:** cuando hay activo y cuenta elegidos, `fetchPositions({ asset_id, account_id, include_closed: '1' })` → `pos` (primera fila o null).

**Preview** (caja `bg-slate-800/50 rounded-xl p-3 text-xs space-y-1`, título "Vista previa (estimado)"), con `Number` y `divisor = asset.price_divisor`:
- `gross = qty * price / divisor`
- **Compra**:
  - `Total a debitar: {formatMoney(gross + fee)}`
  - `Nueva cantidad: {formatQuantity(...)}` (para mostrar alcanza con `String(Number(pos?.quantity || 0) + qty)`)
  - `PPP estimado: {formatMoney(((pos?.cost_basis || 0) + gross + fee) * divisor / (Number(pos?.quantity || 0) + qty), currency, { maxDecimals: 8 })}`
- **Venta**:
  - `Tenencia disponible: {formatQuantity(pos?.quantity || '0')}`
  - `Neto a acreditar: {formatMoney(gross - fee)}`
  - `PnL realizado estimado: {formatMoney((gross - fee) - pos.cost_basis * qty / Number(pos.quantity))}` con `amountColor`

**Validaciones de UI:**
- Venta con `qty > Number(pos?.quantity || 0)` → `ErrorBox`: "No podés vender más de lo que tenés en esta cuenta." y Guardar deshabilitado.
- **Decisión 2**, compra con `gross + fee > account.balances[currency]` → `WarningBox`: `Liquidez insuficiente: {cuenta} tiene {X}; quedará en {Y}. Podés guardar igual.` Guardar **habilitado**.

**Guardar:**
```js
createTrade({
  asset_id, account_id, trade_type,
  quantity: normalizedQtyString,   // STRING, nunca Number
  price: Number(price), fee: Number(fee || 0), date, notes
})
```
- Sigue el "Comportamiento común" de modales (error / warnings / "Entendido").

**Commit:** `feat(inv-f2b): T4 modal de compra y venta con preview`

---

## T5 · YieldModal
`YieldModal({ accounts, positions, defaults = {}, rateType, onClose, onSaved, onRefreshNeeded })`
- **Posición**: select con las posiciones abiertas (`{ticker} · {account_name}`), que define `asset_id`, `account_id` y la moneda por defecto.
- **Tipo** (`YIELD_TYPES`), **Monto bruto**, **Retención** (default 0), **Moneda** (default la del activo), **Fecha**, **Notas**.
- Mostrar `Neto: {formatMoney(bruto - retención, moneda)}`.
- Checkbox **"Registrar también como ingreso en Transacciones"** (default desmarcado).
  - Si está marcado y la moneda ≠ ARS: input **"Monto en pesos del ingreso"**, precargado con `neto × cotización` (usar `fetchLatestFxRates()` y `rates[rateType]`). Hint: `Sugerido con {rateTypeLabel} del {fecha}`. Si no hay cotización, queda vacío y es obligatorio.
- Guardar: `createYield({ asset_id, account_id, yield_type, gross_amount, withholding_tax, currency, date, notes, mirror_as_income, mirror_ars_amount })`. Si `mirror_as_income`, después de guardar llamar `onRefreshNeeded?.()` (actualiza Dashboard y Transacciones).

**Commit:** `feat(inv-f2b): T5 modal de rentas`

---

## T6 · PortfolioView + PositionRow

### PortfolioView `({ base, rateType, reloadToken, onChanged, onRefreshNeeded })`
**Datos** (`useEffect` sobre `[base, rateType, reloadToken, filters]`):
- `fetchInvestmentsSummary({ base, rate_type: rateType })`
- `fetchPositions({ asset_type, account_id, include_closed })`
- `fetchAccounts(true)` y `fetchAssets({ include_inactive: '1' })` (para los modales)

**Layout:**
1. `WarningBox` con `summary.warnings` si hay.
2. **Tarjetas** (`grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3`), todas con valores de `summary.consolidated` en `base` (`—` si es null):
   - "Valor de mercado" → `value`
   - "Costo base" → `cost_basis`
   - "PnL latente" → `unrealized_pnl` + `formatPct(unrealized_pnl / cost_basis * 100)` (solo si cost_basis > 0), con `amountColor`
   - "PnL realizado" → `realized_pnl` (`amountColor`)
   - "Rentas cobradas" → `yields_net`
   - "Resultado total" → `total_result` + `formatPct(total_result_pct)`, con `title="(Liquidez + activos de cuentas de cartera) − aportes netos"` y un ícono `Info`
3. **Barra de filtros**:
   - Chips: "Todos" + `ASSET_TYPES` (activo con `bg-emerald-600 text-white`, inactivo `bg-slate-800 text-slate-300`)
   - Select de cuenta ("Todas las cuentas")
   - Checkbox "Mostrar cerradas"
   - A la derecha: secundario `DollarSign` "Registrar renta", secundario `Plus` "Nuevo activo", primario `TrendingUp` "Operar"
4. **Tabla** (`overflow-x-auto`) con columnas: Activo · Cuenta · Cantidad · PPP · Precio · Costo · Valor · PnL latente · Realizado · Acciones. Una `PositionRow` por posición.
5. **Estado vacío**: "Todavía no registraste operaciones. Tocá “Operar” para cargar tu primera compra."

**Modales que maneja:** `AssetModal`, `TradeModal`, `PriceUpdateModal`, `YieldModal`. Todos con `onSaved={() => { onChanged(); /* recargar */ }}`.

### PositionRow `({ position, onBuy, onSell, onPrice, onYield, onEditAsset, onChanged })`
- **Activo**: botón con `ChevronRight`/`ChevronDown` para expandir, `ticker` en negrita, y debajo `asset_name · exchange` en `text-[11px] text-slate-500`. Badge `assetTypeLabel`.
- **Cantidad**: `formatQuantity(quantity)`, más `' VN'` si `asset_type === 'bond'`.
- **PPP**: `formatMoney(avg_price, currency, { maxDecimals: priceDecimals(avg_price) })`.
- **Precio**: igual formato, con `formatDate(last_price_date)` debajo. Si `price_is_stale`, texto `text-amber-300` y `title="Cotización con más de 7 días"`. Si `current_price === null` y no es plazo fijo: "Sin cotización".
- **Valor**: `formatMoney(value, currency)`, con un badge "al costo" (ámbar, `text-[10px]`) si `valued_at_cost`.
- **PnL latente**: monto + `formatPct(unrealized_pnl_pct)` con `amountColor`.
- **Realizado**: `formatMoney(realized_pnl)` con `amountColor`.
- **Acciones** (botones `text-[11px]`): "Comprar", "Vender" (oculto si `is_closed`), "Precio", "Renta", e ícono `Edit3` (editar activo).
- Filas cerradas con `opacity-60`.
- **Expandida**: sub-tabla con `fetchTrades({ asset_id, account_id })`: Fecha · Tipo (chip verde "Compra" / rojo "Venta") · Cantidad · Precio · Comisión · Monto (`cash_amount`, `amountColor`) · PnL realizado · `Trash2`.
  - Borrar: `window.confirm('¿Eliminar esta operación? Se recalculan PPP y resultados.')` → `deleteTrade`. Si `!res.success`, mostrar `res.error` en un `ErrorBox` dentro de la fila expandida. Si sale bien → `onChanged()`.

**Commit:** `feat(inv-f2b): T6 vista de portafolio y filas de posición`

---

## T7 · Historial: trades y rentas (`OperationsHistory.jsx`)
- Nuevas opciones al **principio** del `SegmentedControl`: `{ value: 'trades', label: 'Trades' }` y `{ value: 'yields', label: 'Rentas' }`. El default pasa a `'trades'`.
- **Trades** (`fetchTrades({ account_id })`): Fecha · Activo · Cuenta · Tipo · Cantidad (`formatQuantity`) · Precio · Comisión · Monto · PnL realizado · `Trash2` (mismo flujo de borrado que en `PositionRow`, mostrando `res.error` si falla).
- **Rentas** (`fetchYields({ account_id })`): Fecha · Activo · Cuenta · Tipo (`yieldTypeLabel`) · Bruto · Retención · Neto · "Ingreso" (`Check` verde si `transaction_id`) · `Trash2` (`'¿Eliminar esta renta? También se borra su ingreso asociado.'`). Después de borrar: `onChanged()` y `onRefreshNeeded?.()`.

**Commit:** `feat(inv-f2b): T7 historial de trades y rentas`

---

## T8 · PROJECT_INDEX
Agregar los componentes nuevos, la sub-pestaña `portafolio` y las funciones de `api.js`.
**Commit:** `docs(inv-f2b): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase (`npm run dev`, base con backup)
- [ ] Crear el activo AAPL (USD, NASDAQ) desde "Operar → Nuevo activo" y quedar seleccionado en el modal.
- [ ] Compras 10 @150 + 1,5 y 10 @170 + 1,5: la tabla muestra cantidad 20 y PPP 160,15. Al abrir la segunda compra, el preview decía ≈160,15.
- [ ] Venta 5 @180 − 1: el preview muestra PnL ≈98,25. En la tabla: Realizado 98,25, cantidad 15.
- [ ] Intentar vender 100: error y botón deshabilitado.
- [ ] Compra que excede la liquidez: aviso ámbar antes, "guardada con advertencias" después.
- [ ] Comprar `0.000045123987` BTC: la tabla muestra `0,000045123987` sin notación científica.
- [ ] Bono AL30D: el divisor se autocompleta en 100. Compra 1000 VN @58,20 → Costo 582.
- [ ] Actualizar el precio de AAPL: cambian Valor y PnL latente. Un activo sin precio muestra el badge "al costo".
- [ ] Renta USD con "registrar como ingreso": aparece en Transacciones. Al borrarla desde Historial → Rentas, desaparece.
- [ ] Borrar una compra desde la fila expandida: se recalcula PPP. Si deja una venta sin tenencia, se ve el error.
- [ ] En Patrimonio, las tarjetas de cuenta muestran "Activos en custodia".
- [ ] `npm run build` y `npm --prefix client run lint` sin errores.

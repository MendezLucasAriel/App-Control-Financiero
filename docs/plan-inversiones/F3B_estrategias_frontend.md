# F3B · Sub-pestaña "Estrategias" (frontend)

**Branch:** `feat/inv-f3b-estrategias-frontend`
**Objetivo:** gestor de estrategias con editor de pesos, comparador contra la cartera real o contra otra estrategia, y calculadora de rebalanceo. **Sin cambios de backend.**

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-inversiones/F3A_estrategias_backend.md` (contratos T3 y reglas de negocio)
- `client/src/components/investments/` (todo), `client/src/components/CategoryAnalyticsView.jsx` (ejemplo de uso de recharts en el repo)

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/services/api.js` | MODIFICAR: agregar al final |
| `client/src/components/investments/labels.js` | MODIFICAR: agregar al final |
| `client/src/components/investments/InvestmentsView.jsx` | MODIFICAR: sub-pestaña |
| `client/src/components/investments/StrategyPlanner.jsx` | CREAR |
| `client/src/components/investments/StrategyComparison.jsx` | CREAR |
| `client/src/components/investments/RebalancePanel.jsx` | CREAR |
| `client/src/components/investments/modals/StrategyModal.jsx` | CREAR |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No mostrar métricas de riesgo, rendimientos esperados ni gráficos de radar.
- No calcular desvíos en el frontend: se usan los `rows` del backend.

---

## T1 · API y etiquetas

### `api.js` (al final)
```js
// ---------- Strategies ----------
export async function fetchStrategies() {
  const res = await fetch(`${API_BASE}/strategies`);
  return res.json();
}
export const createStrategy = (data) => sendJson('POST', `${API_BASE}/strategies`, data);
export const updateStrategy = (id, data) => sendJson('PUT', `${API_BASE}/strategies/${id}`, data);
export const deleteStrategy = (id) => sendJson('DELETE', `${API_BASE}/strategies/${id}`);
export async function compareStrategy(id, { against = 'portfolio', base, rate_type } = {}) {
  const res = await fetch(`${API_BASE}/strategies/${id}/compare${buildQuery({ against, base, rate_type })}`);
  return res.json();
}
export const rebalanceStrategy = (id, data) => sendJson('POST', `${API_BASE}/strategies/${id}/rebalance`, data);
```

### `labels.js` (al final)
```js
export const ALLOCATION_TYPES = [...ASSET_TYPES, { value: 'cash', label: 'Liquidez' }];
export const allocationTypeLabel = (t) => ALLOCATION_TYPES.find((x) => x.value === t)?.label || t;

export const TYPE_COLORS = {
  stock: '#6366f1', cedear: '#8b5cf6', etf: '#10b981', crypto: '#f59e0b', bond: '#06b6d4',
  fci: '#14b8a6', plazo_fijo: '#ec4899', other: '#64748b', cash: '#94a3b8'
};
```
**Commit:** `feat(inv-f3b): T1 cliente HTTP y etiquetas de estrategias`

---

## T2 · Sub-pestaña
En `InvestmentsView.jsx`: importar `Target` y `StrategyPlanner`, insertar `{ id: 'estrategias', label: 'Estrategias', icon: Target }` **entre** `'portafolio'` y `'historial'`, y renderizar `{activeSubTab === 'estrategias' && <StrategyPlanner {...shared} />}`.
**Commit:** `feat(inv-f3b): T2 sub-pestaña Estrategias`

---

## T3 · StrategyModal `({ strategy, assets, onClose, onSaved })`
- Campos: **Nombre**, **Descripción** (1 línea), **Notas / tesis de inversión** (textarea 3 filas).
- **Editor de asignaciones** (tabla editable). Cada fila tiene:
  - **Tipo de fila**: `SegmentedControl` Activo / Clase
  - Si es Activo: select de `assets` activos (`{ticker} · {exchange}`). Si es Clase: select `ALLOCATION_TYPES`.
  - **Peso %**: input `inputMode="decimal"`
  - **Notas** (input corto)
  - Botón `Trash2` para quitar la fila
- Botón secundario `Plus` "Agregar asignación".
- **Barra de suma** debajo de la tabla:
  - `suma = Σ pesos`
  - barra `h-2 rounded-full bg-slate-800` con relleno de ancho `min(suma, 100)%`: `bg-emerald-500` si `|suma − 100| ≤ 0.01`, `bg-amber-500` si es menor, `bg-rose-500` si es mayor
  - texto: `Suma: {suma}%`, más ` · faltan {100 − suma}%` o ` · sobran {suma − 100}%`
- **Validaciones de UI** (con **Guardar** deshabilitado mientras falle alguna): nombre no vacío, al menos 1 fila, cada fila con activo o clase elegido y peso > 0, sin claves repetidas (mensaje "Hay asignaciones repetidas"), suma = 100 ± 0,01.
- Al editar, precargar las filas desde `strategy.allocations`.
- Guardar: `createStrategy` / `updateStrategy(strategy.id, body)`, con `body = { name, description, notes, allocations: [{ asset_id } | { asset_type }, target_weight_pct, notes] }`. Mostrar `res.error` si falla (ej.: 409 por nombre duplicado).
- Usa `ModalShell` con `maxWidth="max-w-2xl"`.

**Commit:** `feat(inv-f3b): T3 editor de estrategias`

---

## T4 · StrategyPlanner, StrategyComparison y RebalancePanel

### StrategyPlanner `({ base, rateType, reloadToken, onChanged })`
- Datos: `fetchStrategies()` y `fetchAssets({ include_inactive: '1' })`. Estado `selectedId` (el primero por defecto).
- Layout `grid lg:grid-cols-4 gap-4`:
  - **Columna izquierda** (`lg:col-span-1`): título "Estrategias" + botón primario `Plus` "Nueva". Lista de tarjetas clickeables (seleccionada con `border-emerald-500`), cada una con nombre, `description` en `text-xs text-slate-400` y `{n} asignaciones`.
  - **Columna derecha** (`lg:col-span-3`): para la seleccionada, encabezado con nombre, notas (si hay) y botones `Edit3` "Editar" y `Trash2` "Eliminar" (`window.confirm('¿Eliminar la estrategia?')`). Debajo, `<StrategyComparison … />` y `<RebalancePanel … />`.
- Estado vacío: "Creá tu primera estrategia: definí qué porcentaje querés en cada activo o clase de activo." + botón "Nueva estrategia".

### StrategyComparison `({ strategy, strategies, base, rateType, reloadToken })`
- Select **"Comparar contra"**: "Mi cartera real" (`portfolio`) + las otras estrategias.
- Datos: `compareStrategy(strategy.id, { against, base, rate_type: rateType })`. Si `!res.success`, mostrar `ErrorBox` con `res.error` (ej.: falta cotización).
- **Modo `portfolio`:**
  - Texto: `Total considerado: {formatMoney(total, base)} (posiciones + liquidez de cuentas marcadas como cartera)`.
  - Gráfico recharts: `ResponsiveContainer` de alto `Math.max(160, rows.length * 44)`, con `BarChart layout="vertical"` y data = `rows`, `YAxis type="category" dataKey="label" width={110}`, `XAxis type="number" unit="%"`, `Bar dataKey="target_pct" name="Objetivo" fill="#64748b"`, `Bar dataKey="actual_pct" name="Real" fill="#10b981"`, `Legend` y `Tooltip` con `formatPct(v, { signed: false })`.
  - Tabla: Bucket · Objetivo · Real · Desvío · Valor real · Diferencia. Colores del desvío (`diff_pct`): `|d| ≤ 2` → `text-slate-300`; `2 < |d| ≤ 5` → `text-amber-300`; `> 5` → `text-rose-400`. La columna "Diferencia" muestra `diff_value` con prefijo "Comprar " si es > 0 o "Reducir " si es < 0, con `formatMoney(abs, base)`.
  - La fila `unassigned` va en cursiva con el hint "Posiciones o liquidez que la estrategia no contempla".
- **Modo estrategia:**
  - Badge grande `Overlap {formatPct(overlap_pct, { signed: false })}` con el hint "Porcentaje del portafolio que ambas estrategias asignan igual".
  - Tabla: Bucket · {A.name} · {B.name} · Diferencia (pp).
  - Dos donuts (`PieChart` + `Pie innerRadius={40} outerRadius={70}`), uno por estrategia, a partir de `by_type` (`label = allocationTypeLabel(type)`, `fill = TYPE_COLORS[type]`), con leyenda.

### RebalancePanel `({ strategy, base, rateType, reloadToken })`
- Tarjeta "Rebalanceo" con ícono `Calculator`.
- Inputs: **Aporte nuevo** (en `base`, default vacío) y checkbox **"Permitir ventas"** (default desmarcado). Botón primario "Calcular".
- Llama `rebalanceStrategy(strategy.id, { contribution, allow_sells, base, rate_type: rateType })`.
- Resultado: lista de acciones, una por línea, con chip "Comprar" (verde) o "Vender" (rojo), `label` y `formatMoney(amount, base)`. Para buckets de clase (`key` que empieza con `type:`), agregar el hint en gris "elegí activos de esta clase".
- Si `unallocated > 0`: `Quedan {formatMoney(unallocated, base)} sin asignar (la cartera ya está en objetivo).`
- Si no hay acciones: "No hace falta rebalancear con estos parámetros."
- Errores del backend en `ErrorBox`.

**Commit:** `feat(inv-f3b): T4 planificador, comparador y rebalanceo`

---

## T5 · PROJECT_INDEX
Componentes nuevos y sub-pestaña `estrategias`.
**Commit:** `docs(inv-f3b): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
- [ ] Crear "All-Weather" (VOO 40, Bonos 30, Cripto 15, Liquidez 15): la barra queda verde en 100%. Con 90% queda ámbar y Guardar deshabilitado.
- [ ] Una fila repetida muestra el error y deshabilita Guardar.
- [ ] Comparar contra la cartera real: el gráfico y la tabla coinciden con el backend y la suma de "Real" da 100%.
- [ ] Sin cotización del tipo elegido: se ve el error del backend (no crashea).
- [ ] Rebalanceo con aporte 500 sin ventas: las compras suman 500. Con "Permitir ventas" aparecen ventas.
- [ ] Crear una segunda estrategia y compararlas: overlap y donuts correctos.
- [ ] Editar una estrategia cambia los pesos. Eliminarla la saca de la lista.
- [ ] `npm run build` y `npm --prefix client run lint` sin errores.

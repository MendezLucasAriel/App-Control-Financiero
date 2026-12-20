# C3 · Tarea T8: Frontend de operaciones (`TradeModal`, `OperationsView`, `CarteraView`)

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commits:** `feat(cartera-c3): T8.1 api client` / `feat(cartera-c3): T8.2 TradeModal` / `feat(cartera-c3): T8.3 OperationsView`

---

## 1. Prerrequisitos
- [x] Tarea T7 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/services/api.js` | MODIFICAR (agregar helpers de trades y positions) |
| `client/src/components/cartera/modals/TradeModal.jsx` | CREAR |
| `client/src/components/cartera/OperationsView.jsx` | CREAR |
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR (agregar vista 'operations' en SegmentedControl) |

---

## 3. Instrucciones detalladas

### 3.1 Cliente API (`client/src/services/api.js`)
- `fetchCarteraTrades(filters)`
- `fetchCarteraTrade(id)`
- `createCarteraTrade(data)`
- `updateCarteraTrade(id, data)`
- `deleteCarteraTrade(id)`
- `fetchCarteraPositions(filters)`

### 3.2 Modal de Operación (`TradeModal.jsx`)
- Formulario de alta/edición de compra y venta.
- Selector de activo/cotización y selector de cuenta (filtrado por broker/exchange).
- Inputs numéricos con `inputMode="decimal"`: cantidad (string exacto), precio, comisión y fecha/hora.
- Cálculo en vivo del importe total estimado en la moneda de la cotización.
- Manejo de advertencias (ej. saldo negativo en cuenta) y errores.

### 3.3 Vista de Operaciones (`OperationsView.jsx` y `CarteraView.jsx`)
- Vista de tabla con columnas: Fecha, Tipo (Compra verde / Venta roja), Activo, Cuenta, Cantidad, Precio, Comisión, Total, Resultado y Acciones (Editar/Borrar con confirmación).
- Filtros por activo y por cuenta.
- Incorporación de la pestaña "Operaciones" en el `SegmentedControl` principal de `CarteraView.jsx`.

---

## 4. Verificación
- `npm run build` sin errores.
- `npm --prefix client run lint` con 0 errores.

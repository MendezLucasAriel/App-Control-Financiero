# Reporte de limpieza de lint

Branch: `chore/lint-cleanup` (desde `main`, con F0 ya mergeado).

| | Avisos |
|---|---|
| Inicio | 86 (0 errores) |
| Arreglados en el codigo | 73 |
| Silenciados con comentario justificado | 13 |
| **Actual** | **0** |

Todos los avisos estaban en `client/src`. El backend no tiene avisos.

## Resumen de lo hecho

1. **Fase A (66 avisos `no-unused-vars`):** se borraron imports, variables y parametros sin uso. Un commit por componente.
2. **Fase B, arreglos reales (7 avisos):**
   - `SettingsModal` y `SmartUploadModal`: las funciones se declaran antes del `useEffect` que las usa (2 avisos `immutability`).
   - `InstallmentsView` y `FixedExpensesView`: la funcion de carga pasa a `useCallback([currentMonth])` y es dependencia del efecto (2 avisos `exhaustive-deps`).
   - `CategoryAnalyticsView`: `categories` se memoiza con `useMemo([data])` porque antes era un array nuevo en cada render (3 avisos `exhaustive-deps` de `useMemo`).
3. **Fase B, silenciados (13 avisos):** no se pueden arreglar sin cambiar el comportamiento. Detalle abajo.

## Avisos silenciados y por que

Cada uno lleva un comentario `eslint-disable-next-line <regla> -- <motivo>` en el codigo. Para `react/exhaustive-deps` el comentario va **antes de la linea del array de dependencias** (`}, [...]);`), que es donde oxlint asocia el aviso.

### `react/set-state-in-effect` (8)

Regla de estilo de React 19: pide no llamar a `setState` de forma sincrona dentro de un efecto. En estos casos el efecto es justamente el punto de sincronizacion (cargar datos o resetear el estado al abrir un modal) y el codigo es correcto.

| Archivo | Que hace el efecto |
|---|---|
| App.jsx | Carga analiticas y categorias al cambiar de mes. |
| TransactionsView.jsx | Carga transacciones al cambiar mes, filtros o `refreshKey`. |
| InstallmentsView.jsx | Carga cuotas y resumen al cambiar mes o `refreshKey`. |
| FixedExpensesView.jsx | Carga gastos fijos al cambiar mes o `refreshKey`. |
| CapitalProjectionCard.jsx | Carga la proyeccion al cambiar mes, horizonte o `refreshKey`. |
| SettingsModal.jsx | Limpia mensajes y recarga ajustes cada vez que se abre el modal. |
| SmartUploadModal.jsx | Resetea el estado de carga de comprobante cada vez que se abre el modal. |
| QuickExpenseModal.jsx | Resetea el formulario cada vez que se abre el modal. |

Alternativa descartada: reescribirlos para derivar el estado en el render o con eventos. Es un refactor mayor y arriesgado, y no hay tests de frontend.

### `react/exhaustive-deps` (5)

Agregar la dependencia que pide el linter cambiaria cuando se ejecuta el efecto.

| Archivo | Dependencia que pide | Por que no se agrega |
|---|---|---|
| TransactionsView.jsx (efecto de filtros) | `loadData` | `loadData` lee `searchTerm`. Como dependencia, el efecto correria en cada tecla sin el debounce de 300 ms. |
| TransactionsView.jsx (efecto de busqueda) | `loadData` | Debe correr solo cuando cambia `searchTerm`; con `loadData` correria ademas al cambiar filtros y cargaria dos veces. |
| SmartUploadModal.jsx (listener de pegado) | `handleProcessFile` | El listener se registra solo al abrir el modal. Con la dependencia se re-registraria en cada render. Nota: hoy usa la version de `handleProcessFile` del momento de abrir, asi que `apiKeyInput` puede estar desactualizado al pegar; es un comportamiento previo que no se toco. |
| CategoryAnalyticsView.jsx (carga de distribucion) | `selectedCategory` | Cada clic de drill-down volveria a pedir los datos al servidor. |
| CapitalProjectionCard.jsx (carga de proyeccion) | `projectionMode`, `loadProjection` | `loadProjection` lee los campos de sueldo y gasto variable: recargaria en cada tecla, al cambiar de modo (ya lo hace `handleModeChange`) y al guardar. |

## Como verificar / revertir

- `npm --prefix client run lint` debe dar 0 avisos; un aviso nuevo aparece como tal.
- Para volver a ver un aviso silenciado, sacar el comentario `eslint-disable` y correr el lint.
- Si un comentario deja de hacer falta (por ejemplo tras un refactor), borrarlo y correr el lint.
- Verificacion hecha en cada paso: `npm run build` OK. Prueba manual en `npm run dev` (F12 > Network) confirmada para Configuracion, Subir comprobante, Cuotas y Gastos Fijos. Pendiente de confirmar: Analisis por categoria (periodos y drill-down). Los comentarios `eslint-disable` no cambian el codigo ejecutado.
- En `npm run dev` StrictMode duplica los `GET` al montar; es normal y no ocurre en produccion.

## Pendiente menor (fuera del alcance)

- `App.jsx` sigue pasando `onOpenSmartUpload` y `onOpenQuickExpense` a `DashboardView`, que ya no los usa.
- `InstallmentsView` recibe `categories` desde el padre y no lo usa; `CustomTooltip` recibe `chartMode` y no lo usa.

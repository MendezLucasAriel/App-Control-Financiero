# Reporte de limpieza de lint

Branch: `chore/lint-cleanup` (desde `main`, con F0 ya mergeado).

| | Avisos |
|---|---|
| Inicio | 86 (0 errores) |
| Fase A `no-unused-vars` (hecha) | 66 resueltos |
| Fase B hooks (pendiente) | 20 |
| **Actual** | **20** |

Todos los avisos estaban en `client/src`. El backend no tiene avisos.

## Estrategia

- Fase A (riesgo casi nulo): borrar imports, variables y parametros sin usar. **Hecha.**
- Fase B (riesgo medio, requiere prueba manual): avisos de hooks (`set-state-in-effect`, `exhaustive-deps`, `immutability`). **Pendiente.**
- Un commit por componente, `git add` con ruta explicita, y `npm run build` + lint despues de cada archivo.
- Sin tests de frontend: la Fase B necesita verificacion manual de cada pantalla.

## Fase A: hecha (66 avisos, 12 commits)

| Archivo | Avisos | Que se hizo |
|---|---|---|
| CapitalProjectionCard.jsx | 13 | 11 imports (10 iconos + `formatMonthName`) y variables `currentMonthFixed`, `currentMonthInst` (junto con `curMonthProj`, que quedaba sin uso). |
| InstallmentsView.jsx | 11 | 7 imports; parametro `categories`; `error`, `setCategoryId` y `setSubdivisionId` pasaron a `const [, setError]` / `const [x]`. |
| DashboardView.jsx | 9 | 6 imports; parametros `onOpenSmartUpload` y `onOpenQuickExpense`; variable `isPositiveCurrentBalance`. |
| FixedExpensesView.jsx | 8 | 6 imports; `error` a `const [, setError]`; parametro `idx`. |
| CategoryAnalyticsView.jsx | 6 | 5 imports (4 iconos + `Legend`); parametro `chartMode` de `CustomTooltip`. |
| SmartUploadModal.jsx | 4 | 3 iconos y el import `uploadReceiptBase64`. |
| QuickExpenseModal.jsx | 4 | 4 iconos. |
| CategoriesManager.jsx | 3 | 3 iconos. |
| AntExpenseRadar.jsx | 3 | 3 iconos. |
| TransactionsView.jsx | 2 | 2 iconos. |
| SettingsModal.jsx | 2 | 1 icono; `loading` a `const [, setLoading]`. |
| App.jsx | 1 | `loading` a `const [, setLoading]`. |
| **Total** | **66** | |

Notas:
- `App.jsx` sigue pasando `onOpenSmartUpload` y `onOpenQuickExpense` a `DashboardView`, que ya no los usa. No rompe nada; se pueden quitar del padre en otra pasada.
- Los props `categories` (Installments) y `chartMode` (CustomTooltip) que se dejaron de leer siguen llegando desde el padre por la misma razon.
- Verificacion hecha: `npm run build` OK y `no-unused-vars` en 0. No se abrieron las pantallas en `npm run dev`.

## Fase B: pendiente (20 avisos)

Lineas segun el ultimo lint (posteriores a la Fase A).

| Archivo | Cant. | Linea | Aviso | Arreglo propuesto |
|---|---|---|---|---|
| App.jsx | 1 | 51 | set-state-in-effect | Es una carga de datos al cambiar de mes; probablemente dejarlo como esta. |
| TransactionsView.jsx | 3 | 54, 54, 60 | set-state-in-effect, exhaustive-deps (`loadData`) x2 | `useCallback` para `loadData` y agregarlo a las dependencias. |
| SettingsModal.jsx | 2 | 36, 38 | set-state-in-effect, immutability (`loadSettings`) | Declarar `loadSettings` antes del efecto que lo usa. |
| QuickExpenseModal.jsx | 1 | 41 | set-state-in-effect | Resetear el formulario al abrir el modal, o derivar durante el render. |
| SmartUploadModal.jsx | 3 | 52, 52, 65 | immutability + exhaustive-deps (`handleProcessFile`), set-state-in-effect | Declarar `handleProcessFile` antes del efecto; `useCallback`. |
| InstallmentsView.jsx | 2 | 71, 71 | set-state-in-effect, exhaustive-deps (`loadData`) | `useCallback` para `loadData`. |
| FixedExpensesView.jsx | 2 | 70, 70 | set-state-in-effect, exhaustive-deps (`loadFixedExpenses`) | `useCallback` para `loadFixedExpenses`. |
| CategoryAnalyticsView.jsx | 4 | 71, 98, 115, 129 | exhaustive-deps (`selectedCategory`); 3 x useMemo depende de `categories` (cambia en cada render) | Agregar dependencia con cuidado (riesgo de bucle); memoizar `categories` en el origen. |
| CapitalProjectionCard.jsx | 2 | 87, 87 | set-state-in-effect, exhaustive-deps (`projectionMode`, `loadProjection`) | `useCallback` para `loadProjection`; cuidar no disparar cargas extra. |
| **Total** | **20** | | | |

Por tipo: 8 `set-state-in-effect`, 10 `exhaustive-deps` (7 de efectos, 3 de `useMemo`), 2 `immutability`. Como dos avisos comparten la misma linea en varios casos, las lineas repetidas arriba son avisos distintos.

Riesgos:
- Agregar dependencias a un `useEffect` puede provocar recargas o bucles infinitos de fetch.
- `set-state-in-effect` es una regla de estilo de React 19; muchas cargas de datos son legitimas y se pueden dejar como estan o silenciar con un comentario justificado.
- Recomendacion: decidir componente por componente y probar cada pantalla en `npm run dev` (carga de datos, filtros, modales, cambio de mes).

## Verificacion por commit

1. `npm --prefix client run lint` sin avisos nuevos en el archivo tocado.
2. `npm run build` OK.
3. Fase B: abrir la pantalla en `npm run dev` y comprobar carga de datos, filtros y modales.

## Commits (formato)

- Fase A (hechos): `chore(lint): quitar imports y variables sin uso en <Componente>`.
- Fase B: `chore(lint): corregir dependencias de hooks en <Componente>`.

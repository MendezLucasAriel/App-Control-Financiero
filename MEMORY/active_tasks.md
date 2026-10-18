# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: Implementación de Fase C3 (`docs/plan-cartera/C3_posiciones_trades.md` — `T1..T9` particionadas atómicamente)
- **Rama Activa**: `feat/cartera-c3-trades`
- **Estado Global**: `INACTIVO`

> **Instrucciones de Uso (`/atomic` y `/atomic continue`)**:
> - Invoque `/atomic <objetivo>` para iniciar un nuevo ciclo: el Orquestador delegará en `explorer` la recolección de coordenadas, luego en `planner` la partición en tareas atómicas `T1..Tn`, y ejecutará secuencialmente cada `Ti` (`implementer` → `auditor` → commit atómico).
> - Invoque `/atomic continue` para retomar la primera tarea pendiente (`[ ]` o `[/]`) en la cola sin re-explorar todo el repositorio.
> - Al finalizar todas las tareas (`[x]`), restablezca este archivo a `Estado Global: INACTIVO`.

---

## 1. Contexto General del Objetivo

Implementación de la **Fase C3 (Posiciones y operaciones)** según la especificación oficial de `docs/plan-cartera/C3_posiciones_trades.md`.
Permite registrar compras y ventas en cuentas broker/exchange vinculadas a Cuentas con impacto en saldo líquido (`ref_type = 'trade'`, Decisión D4 y D18). Replay de posiciones on-the-fly (`positions.js`), valuación con cotización de mercado o costo base, bloqueo de borrado de activos/listings con operaciones, módulo viejo de inversiones puesto en solo lectura para trades y Cartera tomando el rol de reportar valuación de inversiones al patrimonio neto (`registerAssetValuationProvider`).

---

## 2. Mapa de Coordenadas Recolectado (Output de `explorer`)

- `server/db.js:L538-L539` — Cierre del bloque de Cartera (post `idx_cartera_api_calls_lookup`); punto exacto para agregar tabla e índice `cartera_trades`.
- `server/routes/settings.js:L8-L9,L159-L161` — Lista `PATRIMONIO_TABLES` (anexar `'cartera_trades'`) y versión de backup (1.7 → 1.8).
- `server/services/portfolio.js:L4-L75` — Funciones de replay a extraer (`tradeCashAmount`, `InsufficientQuantityError`, `replayPositions`) y punto para re-exportar desde `positions.js`.
- `server/services/carteraQueries.js:L2-L3,L125-L130` — Imports y final del archivo para agregar `legacyTradesExist`, `getCarteraTrade`, `getCarteraPositionTrades`, `listCarteraTrades` y `loadCarteraPositions`.
- `server/services/carteraRefresh.js:L64-L75` — Consulta `listingsToPrice` para ampliar filtro a listings con trades.
- `server/routes/investments.js:L498-L580` — Handlers `POST /trades`, `PUT /trades/:id`, `DELETE /trades/:id` para retorno 409 solo lectura.
- `server/routes/carteraCatalog.js:L407-L434,L579-L595` — Handlers `DELETE /assets/:id` y `DELETE /listings/:id` para agregar bloqueos 409 ante operaciones existentes.
- `server/index.js:L24-L88` — Import y montaje de `carteraTradesRouter`, y reemplazo de proveedor en `registerAssetValuationProvider`.
- `client/src/services/api.js:L464-L465` — Final del archivo para agregar helpers `fetchCarteraPositions`, `fetchCarteraTrades`, `createCarteraTrade`, `updateCarteraTrade`, `deleteCarteraTrade`.
- `client/src/components/cartera/CarteraView.jsx:L5-L142` — Integración de tab "Operaciones" en `SegmentedControl` y renderizado de `OperationsView`.
- Archivos nuevos:
  - `server/services/positions.js`
  - `server/services/positions.test.js`
  - `server/routes/carteraTrades.js`
  - `server/routes/carteraTrades.test.js`
  - `client/src/components/cartera/OperationsView.jsx`
  - `client/src/components/cartera/modals/TradeModal.jsx`
- Documentación:
  - `PROJECT_INDEX.md`

---

## 3. Cola de Tareas Atómicas (`T1..T9` particionadas para Fase C3)

| ID | Estado | Modelo (`implementer` / `auditor`) | Archivo de Sub-plan / Fase | Descripción de la Tarea Atómica | Archivos Permitidos (`LX-LY`) | Criterio de Verificación | Commit Previsto |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `T1` | `[x]` | `flash` / `flash` | `C3_posiciones_trades.md §T1` | Tabla `cartera_trades`, índices asociados en SQLite y registro en backup `PATRIMONIO_TABLES` (`version: '1.8'`) | `server/db.js:L538-L539`, `server/routes/settings.js:L8-L9,L159-L161` | `npm test` en verde; `GET /api/settings/backup` responde `version: '1.8'` con `cartera_trades: []` | `feat(cartera-c3): T1 tabla de operaciones` |
| `T2.1` | `[x]` | `pro` / `flash` | `C3_posiciones_trades.md §T2.1-T2.3` | Mover `tradeCashAmount`, `InsufficientQuantityError` y `replayPositions` (con desempate por hora) a `positions.js`, agregar `valuatePosition` y re-exportar en `portfolio.js` | `server/services/positions.js` (nuevo), `server/services/portfolio.js:L4-L75` | `npm test` en verde (`portfolio.test.js` pasa sin cambios) | `feat(cartera-c3): T2.1 replay con desempate por hora y valuación de Cartera` |
| `T2.2` | `[x]` | `flash` / `flash` | `C3_posiciones_trades.md §T2.4` | Suite unitaria en `positions.test.js` para replay con desempate por hora, valuación a mercado/costo y re-exports de `portfolio.js` | `server/services/positions.test.js` (nuevo) | `npm test` en verde (+4 tests unitarios) | `feat(cartera-c3): T2.2 tests de replay y valuación` |
| `T3` | `[x]` | `pro` / `flash` | `C3_posiciones_trades.md §T3` | Consultas de operaciones y posiciones (`legacyTradesExist`, `getCarteraTrade`, `getCarteraPositionTrades`, `listCarteraTrades`, `loadCarteraPositions`) | `server/services/carteraQueries.js:L2-L3,L125-L130` | `node -e "import('./server/services/carteraQueries.js').then(m=>console.log(Array.isArray(m.loadCarteraPositions()), m.legacyTradesExist()))"` imprime `true false`; `npm test` verde | `feat(cartera-c3): T3 consultas de operaciones y posiciones` |
| `T4` | `[x]` | `pro` / `flash` | `C3_posiciones_trades.md §T4` | Router HTTP de operaciones `carteraTrades.js` (`GET /positions`, `GET /trades`, `POST /trades`, `PUT /trades/:id`, `DELETE /trades/:id`) con validación estricta, libro mayor y control de tenencia | `server/routes/carteraTrades.js` (nuevo) | `npm test` en verde | `feat(cartera-c3): T4 endpoints de operaciones y posiciones` |
| `T5.1` | `[x]` | `flash` / `flash` | `C3_posiciones_trades.md §T5.1-T5.2` | Módulo viejo de inversiones en solo lectura (D18: 409 en `POST/PUT/DELETE /trades`) y bloqueos de borrado en catálogo (409 en `DELETE /assets/:id` y `DELETE /listings/:id` con operaciones) | `server/routes/investments.js:L498-L580`, `server/routes/carteraCatalog.js:L407-L434,L579-L595` | `npm test` en verde; `POST /api/investments/trades` responde 409 | `feat(cartera-c3): T5.1 módulo viejo en solo lectura y bloqueos de borrado` |
| `T5.2` | `[x]` | `flash` / `flash` | `C3_posiciones_trades.md §T5.3` | Actualizar consulta `listingsToPrice` en `carteraRefresh.js` para refrescar cotizaciones no principales que tengan operaciones registradas | `server/services/carteraRefresh.js:L64-L75` | `npm test` en verde | `feat(cartera-c3): T5.2 soporte de cotizaciones con operaciones en refresco de mercado` |
| `T6` | `[x]` | `flash` / `flash` | `C3_posiciones_trades.md §T6` | Registrar `carteraTradesRouter` en Express y transferir el proveedor de valuación de activos a Cartera (`loadCarteraPositions`) en `server/index.js` | `server/index.js:L24-L88` | `npm test` en verde; `GET /api/cartera/positions` responde `data: []`; `GET /api/accounts/net-worth` mantiene consistencia | `feat(cartera-c3): T6 Cartera informa el valor de inversiones al patrimonio` |
| `T7` | `[x]` | `pro` / `flash` | `C3_posiciones_trades.md §T7` | Suite de tests HTTP de integración (`carteraTrades.test.js`) cubriendo los 10 escenarios obligatorios (compra/venta, cantidades exactas, sobreventa, desempate horario, edición, borrado, validaciones, bloqueos y red D18) | `server/routes/carteraTrades.test.js` (nuevo) | `npm test` en verde con todos los tests pasando | `test(cartera-c3): T7 tests HTTP de operaciones y posiciones` |
| `T8.1` | `[x]` | `flash` / `flash` | `C3_posiciones_trades.md §T8.1` | Métodos de cliente API para operaciones y posiciones (`fetchCarteraPositions`, `fetchCarteraTrades`, `createCarteraTrade`, `updateCarteraTrade`, `deleteCarteraTrade`) | `client/src/services/api.js:L464-L465` | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c3): T8.1 cliente API de operaciones y posiciones` |
| `T8.2` | `[x]` | `pro` / `flash` | `C3_posiciones_trades.md §T8.4` | Componente modal `TradeModal.jsx` para alta y edición de operaciones con validaciones, tenencia en tiempo real y vista previa estimada | `client/src/components/cartera/modals/TradeModal.jsx` (nuevo) | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c3): T8.2 modal de alta y edición de operaciones` |
| `T8.3` | `[x]` | `pro` / `flash` | `C3_posiciones_trades.md §T8.2-T8.3` | Componente `OperationsView.jsx` (tabla de operaciones, filtros por activo/cuenta, acciones de editar/borrar) e integración en `SegmentedControl` de `CarteraView.jsx` | `client/src/components/cartera/OperationsView.jsx` (nuevo), `client/src/components/cartera/CarteraView.jsx:L5-L142` | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c3): T8.3 vista de operaciones y navegación en Cartera` |
| `T9` | `[x]` | `flash` / `flash` | `C3_posiciones_trades.md §T9` | Actualizar integral de `PROJECT_INDEX.md` con nuevos servicios, rutas, componentes, esquema DDL de `cartera_trades` e invariantes de fase C3 | `PROJECT_INDEX.md` | `npm test`, `npm run build` y `npm --prefix client run lint` en verde | `docs(cartera-c3): actualizar PROJECT_INDEX` |

---

## 4. Bitácora de Ejecución y Auditoría

- `2026-10-17`: Planificación atómica `T1..T9` (particionada en 13 tareas indivisibles `T1..T9` respetando máximo 1–2 archivos por tarea) sincronizada con `docs/plan-cartera/C3_posiciones_trades.md` en `MEMORY/active_tasks.md` (`PENDIENTE_APROBACION`).
- `2026-10-17`: `T1` (`server/db.js`, `server/routes/settings.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 226 tests verdes, backup 1.8) y commiteada (`e1d50f0`).
- `2026-10-17`: `T2.1` (`server/services/positions.js`, `server/services/portfolio.js`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, 226 tests verdes, `portfolio.test.js` intacto) y commiteada (`b211f7e`).
- `2026-10-17`: `T2.2` (`server/services/positions.test.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 230 tests verdes, +4 tests unitarios) y commiteada (`e559fb5`).
- `2026-10-17`: `T3` (`server/services/carteraQueries.js`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, 230 tests verdes, queries verificadas) y commiteada (`4f0772a`).
- `2026-10-17`: `T4` (`server/routes/carteraTrades.js`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, 230 tests verdes, router completo) y commiteada (`e60e18c`).
- `2026-10-17`: `T5.1` (`server/routes/investments.js`, `server/routes/carteraCatalog.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 230 tests verdes, 409 verificado) y commiteada (`832e16f`).
- `2026-10-17`: `T5.2` (`server/services/carteraRefresh.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 230 tests verdes, filtro ampliado) y commiteada (`a8e1ce9`).
- `2026-10-18`: `T6` (`server/index.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 230 tests verdes, router y valuación activos) y commiteada (`36aa653`).
- `2026-10-18`: `T7` (`server/routes/carteraTrades.test.js`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, 240 tests verdes, 10 escenarios completos) y commiteada (`7373b48`).
- `2026-10-18`: `T8.1` (`client/src/services/api.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, build y lint OK) y commiteada (`c868a15`).
- `2026-10-18`: `T8.2` (`client/src/components/cartera/modals/TradeModal.jsx`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, build y lint OK) y commiteada (`51fbcb8`).
- `2026-10-18`: `T8.3` (`client/src/components/cartera/OperationsView.jsx`, `client/src/components/cartera/CarteraView.jsx`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, build y lint OK) y commiteada (`a70571e`).
- `2026-10-18`: `T9` (`PROJECT_INDEX.md`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 240 tests verdes, build y lint OK). Fase C3 completada con éxito.


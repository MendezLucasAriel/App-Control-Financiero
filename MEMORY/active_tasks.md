# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: Implementación de Plataforma Preferida por Cotización (C3.1)
- **Rama Activa**: `feat/cartera-c3-trades`
- **Estado Global**: `INACTIVO`

> **Instrucciones de Uso (`/atomic` y `/atomic continue`)**:
> - Invoque `/atomic <objetivo>` para iniciar un nuevo ciclo: el Orquestador delegará en `explorer` la recolección de coordenadas, luego en `planner` la partición en tareas atómicas `T1..Tn`, y ejecutará secuencialmente cada `Ti` (`implementer` → `auditor` → commit atómico).
> - Invoque `/atomic continue` para retomar la primera tarea pendiente (`[ ]` o `[/]`) en la cola sin re-explorar todo el repositorio.
> - Al finalizar todas las tareas (`[x]`), restablezca este archivo a `Estado Global: INACTIVO`.

---

## 1. Contexto General del Objetivo

Implementación de la **Fase C3.1 (Plataforma preferida por cotización)** como extensión no bloqueante del módulo de Cartera:
- **Nivel**: Cotización/listing (`cartera_listings.default_account_id`, nullable, FK referenciando a `accounts.id` con `ON DELETE SET NULL`).
- **Comportamiento no bloqueante con auto-desbloqueo (Opción A)**:
  - En `TradeModal.jsx`, al abrir el modal o cambiar de cotización, se auto-selecciona `default_account_id` si está definido.
  - El usuario puede cambiar la cuenta libremente antes de guardar.
  - En backend (`server/routes/carteraTrades.js`), si se registra un trade en una cuenta distinta a la asignada (`account_id !== default_account_id`), la operación se guarda exitosamente y **automáticamente se resetea `default_account_id = NULL` (desbloqueo a "Libre")**, asumiendo que el activo ahora opera en múltiples cuentas.
- **Configuración en Catálogo**: El usuario puede configurar o limpiar la plataforma preferida desde `AssetModal.jsx` (sección Cotizaciones) para cada listing del activo.

---

## 2. Mapa de Coordenadas Recolectado (Output de `explorer`)

- `server/db.js:L443-L460` — Definición de `cartera_listings` y llamada a `addColumnIfMissing('cartera_listings', 'default_account_id', 'INTEGER REFERENCES accounts(id) ON DELETE SET NULL')` junto al índice `idx_cartera_listings_default_account`.
- `server/services/carteraQueries.js:L6-L20` — Función `listingsByAsset` para incluir `default_account_id` en el `SELECT` de cotizaciones.
- `server/routes/carteraCatalog.js:L405-L445` — Nuevo endpoint `PUT /listings/:id` para actualizar atributos de cotización (`default_account_id` con validación de existencia de cuenta en `accounts`).
- `server/routes/carteraCatalog.test.js:L125-L175` — Tests HTTP de integración para asignación, validación y reseteo de `default_account_id`.
- `server/routes/carteraTrades.js:L50-L100` y `server/routes/carteraTrades.test.js:L1-L200` — Lógica de auto-desbloqueo a `NULL` al operar en cuenta distinta y test correspondiente.
- `client/src/services/api.js:L435-L450` — Nuevo helper cliente `updateCarteraListing(id, data)`.
- `client/src/components/cartera/modals/AssetModal.jsx:L25-L70,L730-L780` — Selector de plataforma preferida por cada cotización en la sección Cotizaciones, con carga de cuentas broker/exchange y actualización reactiva.
- `client/src/components/cartera/modals/TradeModal.jsx:L120-L195,L245-L270` — Preselección automática no bloqueante de `accountId` basada en `listing.default_account_id` al abrir en modo alta o al cambiar el listing seleccionado.
- `PROJECT_INDEX.md:L230-L245,L415-L445` — Actualización de DDL de `cartera_listings`, documentación del endpoint `PUT /api/cartera/listings/:id` y regla de auto-desbloqueo no bloqueante.

---

## 3. Cola de Tareas Atómicas (`T10.1..T10.7` para Fase C3.1)

| ID | Estado | Modelo (`implementer` / `auditor`) | Archivo de Sub-plan / Fase | Descripción de la Tarea Atómica | Archivos Permitidos (`LX-LY`) | Criterio de Verificación | Commit Previsto |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `T10.1` | `[x]` | `flash` / `flash` | `C3.1 §T10.1` | Agregar columna `default_account_id` nullable con FK a `accounts(id)` e índice en `cartera_listings` mediante `addColumnIfMissing` | `server/db.js:L443-L460` | `npm test` en verde; `PRAGMA table_info(cartera_listings)` contiene `default_account_id` | `feat(cartera-c3): T10.1 columna default_account_id en cartera_listings` |
| `T10.2` | `[x]` | `flash` / `flash` | `C3.1 §T10.2` | Incluir `default_account_id` en query de listings (`carteraQueries.js`) e implementar endpoint `PUT /api/cartera/listings/:id` en `carteraCatalog.js` con validación de existencia de cuenta | `server/services/carteraQueries.js:L6-L20`, `server/routes/carteraCatalog.js:L405-L445` | `npm test` en verde; `PUT /api/cartera/listings/:id` responde 200 con `default_account_id` actualizado | `feat(cartera-c3): T10.2 endpoint y consultas para plataforma preferida` |
| `T10.3` | `[x]` | `flash` / `flash` | `C3.1 §T10.3` | Suite de tests automáticos en `carteraCatalog.test.js` para `PUT /api/cartera/listings/:id` (asignación, reseteo a null, validación 400 y retorno en activos) | `server/routes/carteraCatalog.test.js:L125-L175` | `npm test` en verde con nuevos tests pasando | `test(cartera-c3): T10.3 tests de plataforma preferida por cotización` |
| `T10.4` | `[x]` | `flash` / `flash` | `C3.1 §T10.4` | En `carteraTrades.js` auto-desbloquear a `default_account_id = NULL` si el trade se ejecuta en una cuenta distinta a la asignada, con test en `carteraTrades.test.js` | `server/routes/carteraTrades.js:L50-L100`, `server/routes/carteraTrades.test.js:L150-L200` | `npm test` en verde; test de auto-desbloqueo a NULL pasando | `feat(cartera-c3): T10.4 auto-desbloqueo a libre al operar en otra plataforma` |
| `T10.5` | `[x]` | `pro` / `flash` | `C3.1 §T10.5` | Método `updateCarteraListing` en `api.js` y selector de plataforma preferida por cotización en la sección Cotizaciones de `AssetModal.jsx` con persistencia inmediata y opciones de cuentas broker/exchange | `client/src/services/api.js:L435-L450`, `client/src/components/cartera/modals/AssetModal.jsx:L25-L70,L730-L780` | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c3): T10.5 selector de plataforma preferida en AssetModal` |
| `T10.6` | `[x]` | `flash` / `flash` | `C3.1 §T10.6` | Preselección no bloqueante de plataforma preferida (`listing.default_account_id`) en `TradeModal.jsx` al abrir modal de compra/venta o cambiar cotización | `client/src/components/cartera/modals/TradeModal.jsx:L120-L195,L245-L270` | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c3): T10.6 preselección no bloqueante de plataforma en TradeModal` |
| `T10.7` | `[x]` | `flash` / `flash` | `C3.1 §T10.7` | Actualizar `PROJECT_INDEX.md` con la columna `default_account_id` de `cartera_listings`, nuevo endpoint `PUT /api/cartera/listings/:id` y comportamiento de auto-desbloqueo | `PROJECT_INDEX.md:L230-L245,L415-L445` | `npm test`, `npm run build` y `npm --prefix client run lint` en verde | `docs(cartera-c3): T10.7 actualizar PROJECT_INDEX con plataforma preferida` |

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
- `2026-10-18`: `T9` (`PROJECT_INDEX.md`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 240 tests verdes, build y lint OK) y commiteada (`ac16cc4`). Fase C3 completada con éxito.
- `2026-10-18`: Planificación atómica `T10.1..T10.7` para C3.1 (Plataforma preferida por cotización con auto-desbloqueo Opción A) registrada en `MEMORY/active_tasks.md` (`EN_PROGRESO`).
- `2026-10-18`: `T10.1` (`server/db.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 240 tests verdes, columna e índice presentes) y commiteada (`39a1d43`).
- `2026-10-18`: `T10.2` (`server/services/carteraQueries.js`, `server/routes/carteraCatalog.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 240 tests verdes, query y endpoint PUT verificados) y commiteada (`004df16`).
- `2026-10-18`: `T10.3` (`server/routes/carteraCatalog.test.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 241 tests verdes, cobertura completa de PUT /listings/:id) y commiteada (`c9c8f35`).
- `2026-10-18`: `T10.4` (`server/routes/carteraTrades.js`, `server/routes/carteraTrades.test.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 242 tests verdes, auto-desbloqueo a NULL verificado) y commiteada (`0e1ad37`).
- `2026-10-18`: `T10.5` (`client/src/services/api.js`, `client/src/components/cartera/modals/AssetModal.jsx`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, build y lint OK) y commiteada (`1acb171`).
- `2026-10-18`: `T10.6` (`client/src/components/cartera/modals/TradeModal.jsx`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, build y lint OK) y commiteada (`8249d55`).
- `2026-10-18`: `T10.7` (`PROJECT_INDEX.md`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 242 tests verdes, build y lint OK) y commiteada. Fase C3.1 completada con éxito.

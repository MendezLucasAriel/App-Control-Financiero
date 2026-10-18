# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: Plataforma preferida en alta de activos y limpieza de etiquetas de cuentas (C3.2)
- **Rama Activa**: `feat/cartera-c3-trades`
- **Estado Global**: `INACTIVO`

> **Instrucciones de Uso (`/atomic` y `/atomic continue`)**:
> - Invoque `/atomic <objetivo>` para iniciar un nuevo ciclo: el Orquestador delegará en `explorer` la recolección de coordenadas, luego en `planner` la partición en tareas atómicas `T1..Tn`, y ejecutará secuencialmente cada `Ti` (`implementer` → `auditor` → commit atómico).
> - Invoque `/atomic continue` para retomar la primera tarea pendiente (`[ ]` o `[/]`) en la cola sin re-explorar todo el repositorio.
> - Al finalizar todas las tareas (`[x]`), restablezca este archivo a `Estado Global: INACTIVO`.

---

## 1. Contexto General del Objetivo

Extensión C3.2 solicitada por el usuario para completar la experiencia de plataforma preferida y resolver bugs de etiquetas:
1. **Asignación en alta de activo (`AssetSearchModal.jsx`)**: En el Paso 2 (formulario de confirmación), permitir asociar opcionalmente una plataforma preferida (`default_account_id`) al crear el activo/listing, sin tener que esperar a crearlo y luego editarlo en `AssetModal.jsx`.
2. **Corrección de etiquetas `(undefined)` / `()` en selectores de cuentas**:
   - `accounts` en esta aplicación es multimoneda (no posee columna `currency`).
   - `TradeModal.jsx` y `AssetModal.jsx` mostraban `${name} (${currency})`, produciendo `${name} (undefined)` o `${name} ()`.
   - Se unifica a mostrar limpiamente `${name}`.
3. **Backend (`POST /api/cartera/assets`)**: Aceptar y validar `default_account_id` para asignarlo a la cotización inicial creada en `cartera_listings`.

---

## 2. Mapa de Coordenadas Recolectado

- `server/routes/carteraCatalog.js:L90-L190` — Handler de `POST /api/cartera/assets` donde se recibe el payload y se inserta en `cartera_listings`.
- `server/routes/carteraCatalog.test.js:L80-L160` — Suite de tests para alta de activos en el catálogo.
- `client/src/components/cartera/modals/AssetSearchModal.jsx:L1-L260` — Modal de búsqueda y confirmación de alta de activos (Paso 2).
- `client/src/components/cartera/modals/TradeModal.jsx:L100-L120` — Mapeo de `accountOptions` con `${a.currency}`.
- `client/src/components/cartera/modals/AssetModal.jsx:L790-L805` — Renderizado de opciones de cuentas con `{acc.currency}`.
- `PROJECT_INDEX.md` — Documentación del endpoint y frontend.

---

## 3. Cola de Tareas Atómicas (`T11.1..T11.3` para Fase C3.2)

| ID | Estado | Modelo (`implementer` / `auditor`) | Archivo de Sub-plan / Fase | Descripción de la Tarea Atómica | Archivos Permitidos (`LX-LY`) | Criterio de Verificación | Commit Previsto |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `T11.1` | `[x]` | `flash` / `flash` | `C3.2 §T11.1` | Soporte de `default_account_id` en `POST /api/cartera/assets` con validación de broker/exchange activo e inserción en `cartera_listings`, más tests en `carteraCatalog.test.js` | `server/routes/carteraCatalog.js:L90-L190`, `server/routes/carteraCatalog.test.js:L120-L180` | `npm test` en verde; `POST /api/cartera/assets` persiste `default_account_id` | `feat(cartera-c3): T11.1 soporte de default_account_id en alta de activo` |
| `T11.2` | `[x]` | `pro` / `flash` | `C3.2 §T11.2` | Selector de plataforma preferida en Paso 2 de `AssetSearchModal.jsx` y corrección de etiquetas de cuentas en `TradeModal.jsx` y `AssetModal.jsx` eliminando `currency` | `client/src/components/cartera/modals/AssetSearchModal.jsx`, `client/src/components/cartera/modals/TradeModal.jsx:L100-L120`, `client/src/components/cartera/modals/AssetModal.jsx:L790-L805` | `npm run build` y `npm --prefix client run lint` en verde; selectores muestran nombre limpio | `feat(cartera-c3): T11.2 selector de plataforma en alta y correccion de etiquetas de cuentas` |
| `T11.3` | `[x]` | `flash` / `flash` | `C3.2 §T11.3` | Actualizar `PROJECT_INDEX.md` documentando el soporte de `default_account_id` en `POST /api/cartera/assets` y en `AssetSearchModal.jsx` | `PROJECT_INDEX.md` | `npm test`, `npm run build` y `npm --prefix client run lint` en verde | `docs(cartera-c3): T11.3 actualizar PROJECT_INDEX con alta de plataforma preferida` |

---

## 4. Bitácora de Ejecución y Auditoría

- `2026-10-18`: Fases C3 y C3.1 completadas (`T1..T9`, `T10.1..T10.7`).
- `2026-10-18`: Planificación de extensión C3.2 (`T11.1..T11.3`) aprobada por el usuario y registrada en `MEMORY/active_tasks.md` (`EN_PROGRESO`).
- `2026-10-18`: `T11.1` (`server/routes/carteraCatalog.js`, `server/routes/carteraCatalog.test.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 243 tests verdes, validación de broker/exchange activa) y commiteada (`b7102d6`).
- `2026-10-18`: `T11.2` (`client/src/components/cartera/modals/AssetSearchModal.jsx`, `TradeModal.jsx`, `AssetModal.jsx`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, build y lint OK, selector en alta y etiquetas limpias) y commiteada (`d31c1fb`).
- `2026-10-18`: `T11.3` (`PROJECT_INDEX.md`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 243 tests verdes, build y lint OK) y commiteada (`d9b9a89`). Fase C3.2 completada con éxito.

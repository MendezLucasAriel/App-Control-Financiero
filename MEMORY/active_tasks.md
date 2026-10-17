# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: Implementación de Fase C2 (`docs/plan-cartera/C2_precios_fundamentales/` — `T1..T13`)
- **Rama Activa**: `feat/cartera-c2-precios`
- **Estado Global**: `INACTIVO`

> **Instrucciones de Uso (`/atomic` y `/atomic continue`)**:
> - Invoque `/atomic <objetivo>` para iniciar un nuevo ciclo: el Orquestador delegará en `explorer` la recolección de coordenadas, luego en `planner` la partición en tareas atómicas `T1..Tn`, y ejecutará secuencialmente cada `Ti` (`implementer` → `auditor` → commit atómico).
> - Invoque `/atomic continue` para retomar la primera tarea pendiente (`[ ]` o `[/]`) en la cola sin re-explorar todo el repositorio.
> - Al finalizar todas las tareas (`[x]`), restablezca este archivo a `Estado Global: INACTIVO`.

---

## 1. Contexto General del Objetivo

Auditoría de encaje entre el código real de la Fase C1 (tras ajustes post-C1 `T2.1` y `T2.2`) y la especificación de la **Fase C2 (Precios, fundamentales y valuación DCF)** (`docs/plan-cartera/C2_precios_fundamentales.md` + `docs/plan-cartera/ESPECIFICACION_VALUACION_DCF.md`), con su fragmentación completa en `docs/plan-cartera/C2_precios_fundamentales/` (`00_FASE_OVERVIEW.md` + `T1_*.md` a `T13_*.md`), garantizando como máximo 1–2 archivos de código por tarea atómica.

---

## 2. Mapa de Coordenadas Recolectado (Output de `explorer`)

- `server/db.js:L372-L433` — Bloque `cartera_*` de C1 (`idx_cartera_watchlist_items_asset` cierra en `L432`; punto de inserción de `cartera_prices`, `cartera_fundamentals` y `cartera_api_calls`).
- `server/routes/settings.js:L8,L160` — `PATRIMONIO_TABLES` (termina con `'cartera_watchlist_items'`) y `version: '1.6'` en `/export`.
- `server/services/marketData/finnhub.js:L1-L54`, `openfigi.js:L1-L46`, `providerError.js:L1-L9`, `marketData.test.js:L1-L27` — Clientes HTTP de proveedores y suite de tests con mocks de `fetch`.
- `server/services/carteraCatalog.js:L1-L105` — `FINNHUB_SUFFIX_EXCHANGE_MAP`, `parseSymbolMarket`, `normalizeExchangeName`, `US_EXCHANGES` e `isUsExchange`.
- `server/services/carteraQueries.js:L1-L88` — `listCarteraAssets`, `getCarteraAsset`, `withRelations` (`L31-L41`) y `getWatchlist`.
- `server/routes/carteraCatalog.js:L135-L403` — `GET /search` (`L135-L197`) y `POST /assets` (`L251-L403`, enriquecimiento en `L311-L336`).
- `server/index.js:L22-L86` — Imports y montaje de routers `/api/cartera`.
- `client/src/services/api.js:L414-L451` — Helpers `fetchCartera*` / `createCartera*`.
- `client/src/utils/format.js:L1-L102` — Helpers de formato (`formatMoney`, `formatQuantity`, `formatPct`, `formatDate`; punto de adición de `formatDecimal`).
- `client/src/components/cartera/labels.js:L1-L35` (`COMMON_EXCHANGES` en `L25-L34`), `CarteraView.jsx:L1-L43`, `CatalogView.jsx:L1-L320`, `WatchlistsView.jsx:L24-L81`, `modals/AssetModal.jsx:L1-L367`.

---

## 3. Cola de Tareas Atómicas (`T1..T13` para Fase C2)

| ID | Estado | Modelo (`implementer` / `auditor`) | Archivo de Sub-plan (`C2_precios_fundamentales/`) | Descripción de la Tarea Atómica | Archivos Permitidos (`LX-LY`) | Criterio de Verificación | Commit Previsto |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `T1` | `[x]` | `flash` / `flash` | `T1_spike_proveedores.md` | Spike real de Alpha Vantage (`OVERVIEW`, `INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`, `GLOBAL_QUOTE`) y `/quote` de Finnhub | `docs/plan-cartera/C2_spike.md` (nuevo) | Documento con veredicto explícito y campos verificados | `docs(cartera-c2): T1 resultado del spike de Alpha Vantage y quote` |
| `T2` | `[x]` | `flash` / `flash` | `T2_tablas_db_y_backup.md` | Tablas `cartera_prices`, `cartera_fundamentals`, `cartera_api_calls` e inclusión en backup `v1.7` | `server/db.js:L425-L433`, `server/routes/settings.js:L8,L160` | `npm test` en verde; tablas creadas sin seeds | `feat(cartera-c2): T2 tablas de precios, fundamentales y consumo de APIs` |
| `T3` | `[x]` | `pro` / `flash` | `T3_logica_fundamentales.md` | Lógica pura (`parseAvNumber`, `overviewToSnapshot`, `finnhubMetricsToSnapshot`, `statementsToMetrics`, `needsStatements`, `pickBestPrice`, `buildFundamentals` + motor DCF/Múltiplos completo) | `server/services/carteraFundamentals.js` (nuevo), `server/services/carteraFundamentals.test.js` (nuevo) | `npm test` en verde (+9 tests incluyendo caso `VRSN` y fallback Finnhub) | `feat(cartera-c2): T3 cálculo de fundamentales y elección de precio` |
| `T4` | `[x]` | `flash` / `flash` | `T4_clientes_quote_y_alphavantage.md` | `normalizeQuote`, `getQuote`, `getBasicFinancials`, `getRecommendationTrends` en `finnhub.js`; `alphavantage.js` (`hasAlphaVantageKey`, `avErrorFromBody`, `normalizeGlobalQuote`, `getOverview`, `getIncomeStatement`, `getBalanceSheet`, `getCashFlow`, `getGlobalQuote`) + tests en `marketData.test.js` | `server/services/marketData/finnhub.js:L1-L54`, `server/services/marketData/alphavantage.js` (nuevo), `server/services/marketData/marketData.test.js:L1-L27` | `npm test` en verde sin llamadas de red reales | `feat(cartera-c2): T4 clientes de quote y Alpha Vantage` |
| `T5` | `[x]` | `pro` / `flash` | `T5_servicio_refresco.md` | Constante `US_EXCHANGES`/`isUsExchange` en `carteraCatalog.js` y servicio `carteraRefresh.js` (`recordApiCall`, `alphaVantageCallsLast24h`, `refreshPrices`, `startFundamentalsRotation` con fallback a Finnhub cuando `OVERVIEW` es premium, `getRefreshStatus`) | `server/services/carteraCatalog.js:L1-L105`, `server/services/carteraRefresh.js` (nuevo) | `npm test` en verde | `feat(cartera-c2): T5 servicio de refresco de precios y fundamentales` |
| `T6` | `[x]` | `flash` / `flash` | `T6_consultas_precios_fundamentales.md` | Enriquecimiento en `carteraQueries.js` (`pricesByListing`, `latestFundamentalsByAsset`, y `withRelations` agregando `price`, `manual_price` y `fundamentals`) + soporte `isUsExchange` en `routes/carteraCatalog.js` | `server/services/carteraQueries.js:L1-L88`, `server/routes/carteraCatalog.js:L310-L340` | `npm test` en verde (C1 + unitarios) | `feat(cartera-c2): T6 precio y fundamentales en el catálogo` |
| `T7` | `[x]` | `flash` / `flash` | `T7_router_mercado.md` | Router HTTP `carteraMarket.js` (`POST /refresh`, `GET /refresh/status`, `PUT /listings/:id/price`, `DELETE /listings/:id/price`) y registro en `server/index.js` | `server/routes/carteraMarket.js` (nuevo), `server/index.js:L22-L86` | `npm test` en verde | `feat(cartera-c2): T7 endpoints de refresco y precio manual` |
| `T8` | `[x]` | `pro` / `flash` | `T8_tests_http.md` | Suite de tests de integración HTTP para precios, fundamentales, rotación en segundo plano y precios manuales | `server/routes/carteraMarket.test.js` (nuevo) | `npm test` en verde | `test(cartera-c2): T8 tests HTTP de precios y fundamentales` |
| `T9` | `[x]` | `flash` / `flash` | `T9_api_y_formato_frontend.md` | Funciones `refreshCarteraMarket`, `fetchCarteraRefreshStatus`, `setCarteraManualPrice`, `deleteCarteraManualPrice` en `api.js` y `formatDecimal` en `format.js` | `client/src/services/api.js:L414-L451`, `client/src/utils/format.js:L85-L102` | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c2): T9 cliente API de mercado y formatDecimal` |
| `T10` | `[x]` | `flash` / `flash` | `T10_refresco_y_etiquetas_cartera.md` | `PRICE_SOURCE_LABELS` / `formatAge` en `labels.js` y refresco automático al abrir + barra de estado + botón `Actualizar` en `CarteraView.jsx` | `client/src/components/cartera/labels.js:L1-L35`, `client/src/components/cartera/CarteraView.jsx:L1-L43` | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c2): T10 refresco al abrir, estado y botón Actualizar` |
| `T11` | `[x]` | `pro` / `flash` | `T11_columnas_mercado_catalogo.md` | Columnas de mercado (`Precio`, `Upside`, `PE fwd`, `ROIC`, `FCF yield`) en `CatalogView.jsx` y `reloadToken` en `WatchlistsView.jsx` | `client/src/components/cartera/CatalogView.jsx:L1-L320`, `client/src/components/cartera/WatchlistsView.jsx:L24-L81` | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c2): T11 columnas de mercado en Catálogo` |
| `T12` | `[x]` | `pro` / `flash` | `T12_modal_activo_datos_mercado.md` | Sección "Datos de mercado" (métricas + Valuación DCF & Múltiplos) y carga/borrado de precio manual (`setCarteraManualPrice` / `deleteCarteraManualPrice`) en `AssetModal.jsx` | `client/src/components/cartera/modals/AssetModal.jsx:L1-L367` | `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c2): T12 datos de mercado y precio manual en AssetModal` |
| `T13` | `[x]` | `flash` / `flash` | `T13_documentacion.md` | Actualización de `PROJECT_INDEX.md`, creación de `docs/plan-cartera/C2_REEMPLAZO_OVERVIEW_ALPHAVANTAGE.md` y verificación integral de cierre de Fase C2 | `PROJECT_INDEX.md`, `docs/plan-cartera/C2_REEMPLAZO_OVERVIEW_ALPHAVANTAGE.md` (nuevo) | `npm test`, `npm run build` y `npm --prefix client run lint` en verde | `docs(cartera-c2): actualizar PROJECT_INDEX` |

---

## 4. Bitácora de Ejecución y Auditoría

- `2026-10-17`: Planificación atómica `T1..T13` de Fase C2 sincronizada con `docs/plan-cartera/C2_precios_fundamentales.md` en `MEMORY/active_tasks.md` (`PENDIENTE_APROBACION`).
- `2026-10-17`: `T1` (`docs/plan-cartera/C2_spike.md`) ejecutada por `implementer` (`flash`) y aprobada por `auditor` (`flash`). Se activó la **Regla de Corte (§3.4 de T1)**: `OVERVIEW` en Alpha Vantage responde `"This is a premium endpoint"` con la key gratuita, mientras que `GLOBAL_QUOTE`, `INCOME_STATEMENT`, `BALANCE_SHEET` y `CASH_FLOW` de Alpha Vantage y `/quote` de Finnhub están 100% operativos.
- `2026-10-17`: Decisión del usuario tras `T1`: Implementar Opción 1 (mantener `getOverview`/`overviewToSnapshot` del plan y agregar fallback automático con Finnhub `/stock/metric?metric=all` + `/stock/profile2` + `/stock/recommendation` cuando `OVERVIEW` responda restricción premium) y dejar documentado en `docs/plan-cartera/C2_REEMPLAZO_OVERVIEW_ALPHAVANTAGE.md` el inconveniente, la solución adoptada y los puntos de extensión para facilitar un futuro reemplazo.
- `2026-10-17`: `T2` (`server/db.js`, `server/routes/settings.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 207 tests verdes) y commiteada (`d5a86e4`).
- `2026-10-17`: `T3` (`server/services/carteraFundamentals.js`, `server/services/carteraFundamentals.test.js`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, 217 tests verdes) y commiteada (`71786df`).
- `2026-10-17`: `T4` (`server/services/marketData/finnhub.js`, `server/services/marketData/alphavantage.js`, `server/services/marketData/marketData.test.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 220 tests verdes) y commiteada (`7db9ac4`).
- `2026-10-17`: `T5` (`server/services/carteraCatalog.js`, `server/services/carteraRefresh.js`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, 220 tests verdes) y commiteada (`64b111b`).
- `2026-10-17`: `T6` (`server/services/carteraQueries.js`, `server/routes/carteraCatalog.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 220 tests verdes) y commiteada (`4ad023b`).
- `2026-10-17`: `T7` (`server/routes/carteraMarket.js`, `server/index.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 220 tests verdes) y commiteada (`b83f2ba`).
- `2026-10-17`: `T8` (`server/routes/carteraMarket.test.js`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, 223 tests verdes tras acotar `cleanAll`) y commiteada (`603cf3b`).
- `2026-10-17`: `T9` (`client/src/utils/format.js`, `client/src/services/api.js`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, build y lint verdes) y commiteada (`fe96623`).
- `2026-10-17`: `T10` (`client/src/components/cartera/labels.js`, `client/src/components/cartera/CarteraView.jsx`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, build y lint verdes) y commiteada (`942607a`).
- `2026-10-17`: `T11` (`client/src/components/cartera/CatalogView.jsx`, `client/src/components/cartera/WatchlistsView.jsx`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, build y lint verdes) y commiteada (`3b342eb`).
- `2026-10-17`: `T12` (`client/src/components/cartera/modals/AssetModal.jsx`, `client/src/services/api.js`) ejecutada por `implementer` (`pro`), aprobada por `auditor` (`flash`, build y lint verdes) y commiteada (`e9f4b70`).
- `2026-10-17`: `T13` (`PROJECT_INDEX.md`, `docs/plan-cartera/C2_REEMPLAZO_OVERVIEW_ALPHAVANTAGE.md`) ejecutada por `implementer` (`flash`), aprobada por `auditor` (`flash`, 223 tests verdes, build y lint 100% OK). Fase C2 completada con éxito.

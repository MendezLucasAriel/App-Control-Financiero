# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: Mercados adicionales (Crypto, ETFs UCITS, CEDEARs), Data Lake y Cola de Consultas (C3B)
- **Rama Activa**: `feat/cartera-c3b-mercados`
- **Estado Global**: `INACTIVO`

> **Instrucciones de Uso (`/atomic` v2 y `/atomic continue`)**:
> - Invoque `/atomic <objetivo>` para iniciar un nuevo ciclo: el Orquestador delega en `explorer` la indexación de contratos (`00_CONTEXTO_FASE.md`), luego en `designer_lead` (y opcionalmente `designer_reviewer`) el co-diseño atómico `T1..Tn`, detiene la ejecución para freno humano (Template U1) y ejecuta secuencialmente cada `Ti` (`implementer` → Fast-Check o `auditor_intermediate` → commit atómico).
> - Invoque `/atomic continue` para retomar la primera tarea pendiente (`[ ]` o `[/]`) en la cola sin re-explorar ni re-planificar.
> - Al finalizar todas las tareas (`[x]`), `auditor_final` valida la suite y gobernanza, emite el Template U3 y se restablece este archivo a `Estado Global: INACTIVO`.

---

## 1. Contexto General del Objetivo

Fase C3B de Cartera (`docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear.md`):
1. **Mercados adicionales**:
   - **Crypto (BTC, ETH, etc.)**: Conector a la API pública de Binance (`/api/v3/ticker/price` y `/api/v3/ticker/24hr`) sin consumo de cupo Finnhub ni Alpha Vantage.
   - **ETFs Irlandeses/UCITS (.L)**: Conector Yahoo Finance (`yahoo-finance2`) para cotizaciones en Londres/Europa, TER (`annualReportExpenseRatio`) y AUM.
   - **CEDEARs (BYMA, .BA)**: Cotizaciones locales en ARS vía Yahoo Finance y paridad teórica/dólar implícito mediante tabla de ratios `cartera_cedear_ratios`.
2. **Data Lake de mercado (`data/market_fundamentals.db`)**:
   - Desacople total de datos de mercado de `data/finanzas.db`.
   - Persistencia completa del 100% de payloads JSON devueltos por APIs en `raw_api_responses`.
   - Aislamiento en tests temporales vía `MARKET_DB_PATH` en `server/scripts/run-tests.js`.
3. **Cola persistente de Alpha Vantage (`cartera_api_queue`)**:
   - Control estricto de cupo diario (25/25) con delay de 2500ms entre estados contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`).
   - Pausa automática al alcanzar el límite y reanudación diferida.
4. **Investigación Exhaustiva (Deep Dive)**:
   - Endpoint bajo demanda `POST /api/cartera/assets/:id/deep-dive` para obtener descripción de negocio de Yahoo Finance y encolar balances para cálculo de DCF.
5. **UI & Monitoreo**:
   - Botón de Deep Dive y paridad de CEDEARs en `AssetModal.jsx`.
   - Banner sutil de estado de cola pausada en `CarteraView.jsx`.

---

## 2. Mapa de Coordenadas Recolectado

- `package.json` — Dependencia `yahoo-finance2` en `dependencies`.
- `server/scripts/run-tests.js:L7-L35` — Configuración de `MARKET_DB_PATH` temporal para pruebas aisladas.
- `server/marketDb.js` — Nuevo módulo SQLite con esquema de Data Lake (`raw_api_responses`) y cola (`cartera_api_queue`).
- `server/services/marketData/binance.js` — Nuevo conector HTTP a Binance público.
- `server/services/marketData/yahooFinance.js` — Nuevo conector Yahoo Finance para quotes, ETF profile y asset profile.
- `server/db.js:L530-L580` — Tabla `cartera_cedear_ratios` y precarga idempotente de ratios estándar.
- `server/services/cedearValuation.js` — Lógica pura de cálculo de paridad, dólar implícito y spread.
- `server/services/carteraFundamentals.js:L1-L25` — Extensión de `PRICE_SOURCES` con `'binance'` y `'yahoo'`.
- `server/services/carteraQueue.js` — Nuevo servicio gestor de cola persistente de Alpha Vantage y procesamiento con cupo.
- `server/services/carteraRefresh.js:L60-L160` — Dispatcher multi-mercado por clase/símbolo.
- `server/routes/carteraMarket.js:L10-L70` — Endpoints `POST /assets/:id/deep-dive` y `GET /queue/status`.
- `client/src/services/api.js:L455-L478` — Funciones de API para Deep Dive y estado de la cola.
- `client/src/components/cartera/modals/AssetModal.jsx:L100-L350` — Botón Deep Dive, descripción cualitativa y paridad CEDEAR.
- `client/src/components/cartera/CarteraView.jsx:L50-L120` — Banner informativo de cola de Alpha Vantage pausada.
- `server/services/marketData/marketData.test.js:L30-L100` — Tests unitarios de conectores y paridad.
- `server/routes/carteraMarket.test.js:L100-L200` — Tests de integración HTTP de Deep Dive y cola.
- `PROJECT_INDEX.md` y `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` — Documentación arquitectónica y registro del flujo.

---

## 3. Cola de Tareas Atómicas (`T1..T8` para Fase C3B)

| ID | Estado | Dificultad | Modelo | Auditoría | Archivo de Sub-plan / Fase | Descripción de la Tarea Atómica | Archivos Permitidos (`LX-LY`) | Criterio de Verificación | Commit Previsto |
| :--- | :---: | :---: | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `T1` | `[x]` | Media | `flash` | Intermedia | [`T1_base_de_datos_data_lake.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T1_base_de_datos_data_lake.md) | Conexión SQLite `server/marketDb.js` para Data Lake (`raw_api_responses`) y cola (`cartera_api_queue`), exportando `saveRawApiResponse` y `getMarketDb()`, con aislamiento vía `MARKET_DB_PATH` en `server/scripts/run-tests.js` | `server/marketDb.js`, `server/scripts/run-tests.js:L7-L35` | `npm test` en verde; `marketDb.js` crea tablas en DB temporal y persiste respuestas crudas | `feat(cartera-c3b): T1 base de datos data lake y cola de mercado` |
| `T2` | `[x]` | Media | `flash` | Intermedia | [`T2_conector_binance_cripto.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T2_conector_binance_cripto.md) | Conector HTTP para API pública de Binance en `server/services/marketData/binance.js` (`/ticker/price`, `/ticker/24hr`), mapeo de pares (BTC -> BTCUSDT), `normalizeBinanceQuote` y persistencia en Data Lake | `server/services/marketData/binance.js` | `npm test` en verde; exporta `getBinanceQuote` y `normalizeBinanceQuote` con manejo de errores | `feat(cartera-c3b): T2 conector binance para criptomonedas` |
| `T3` | `[x]` | Media | `pro` | Intermedia | [`T3_conector_yahoo_finance.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T3_conector_yahoo_finance.md) | Incorporar `yahoo-finance2` en `package.json` y crear `server/services/marketData/yahooFinance.js` con `getYahooQuote` (ETFs `.L` y CEDEARs `.BA`), `getYahooEtfProfile` (TER, AUM) y `getYahooAssetProfile` (perfil cualitativo) con guardado en Data Lake | `package.json:L20-L40`, `server/services/marketData/yahooFinance.js` | `npm test` en verde; exporta métodos de cotización y perfil con manejo seguro de campos | `feat(cartera-c3b): T3 conector yahoo finance para etfs y cedears` |
| `T4` | `[x]` | Media | `pro` | Intermedia | [`T4_modelo_ratios_cedears_paridad.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T4_modelo_ratios_cedears_paridad.md) | Crear tabla `cartera_cedear_ratios` con precarga idempotente de ratios estándar en `server/db.js`, e implementar función pura `calculateCedearParity` (valor teórico ARS, dólar implícito, spread vs CCL) en `server/services/cedearValuation.js` | `server/db.js:L530-L580`, `server/services/cedearValuation.js` | `npm test` en verde; ratios estándar precargados y cálculo puro de paridad validado | `feat(cartera-c3b): T4 modelo de ratios de cedears y calculo de paridad` |
| `T5.1` | `[x]` | Alta | `pro` | Intermedia | [`T5_1_cola_persistente_alpha_vantage.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T5_1_cola_persistente_alpha_vantage.md) | Cola persistente de balances Alpha Vantage `server/services/carteraQueue.js` (`enqueueStatements`, `processQueue` con control de cupo 25/25, delays y trigger de `buildAutoValuation`), y extensión de `PRICE_SOURCES` en `server/services/carteraFundamentals.js` | `server/services/carteraQueue.js`, `server/services/carteraFundamentals.js:L1-L25` | `npm test` en verde; cola almacena tareas y procesa respetando cupo diario de 25 | `feat(cartera-c3b): T5.1 cola persistente de alpha vantage y fuentes de precio` |
| `T5.2` | `[x]` | Media | `pro` | Intermedia | [`T5_2_dispatcher_multi_mercado.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T5_2_dispatcher_multi_mercado.md) | Dispatcher multi-mercado en `server/services/carteraRefresh.js` (enrutamiento de crypto a Binance, CEDEAR/.BA/.L a Yahoo, stocks a Finnhub/AV) y endpoints `POST /assets/:id/deep-dive` y `GET /queue/status` en `server/routes/carteraMarket.js` | `server/services/carteraRefresh.js:L60-L160`, `server/routes/carteraMarket.js:L10-L70` | `npm test` en verde; refreshPrices enruta según mercado y deep-dive dispara enriquecimiento y cola | `feat(cartera-c3b): T5.2 dispatcher multi mercado y endpoints de mercado` |
| `T6.1` | `[x]` | Media | `pro` | Intermedia | [`T6_1_ui_deep_dive_y_cedears.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T6_1_ui_deep_dive_y_cedears.md) | Métodos `requestAssetDeepDive` y `fetchCarteraQueueStatus` en `client/src/services/api.js`, e integración en `AssetModal.jsx` de botón "Investigación Exhaustiva", paridad/ratios de CEDEARs, descripción de negocio y badge de cola | `client/src/services/api.js:L455-L478`, `client/src/components/cartera/modals/AssetModal.jsx:L100-L350` | `npm run build` y `npm --prefix client run lint` en verde; modal muestra ratios y lanza deep dive | `feat(cartera-c3b): T6.1 investigacion exhaustiva y ratios de cedear en asset modal` |
| `T6.2` | `[x]` | Baja | `flash` | Fast-Check | [`T6_2_ui_banner_cola.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T6_2_ui_banner_cola.md) | Banner informativo de advertencia sutil en `client/src/components/cartera/CarteraView.jsx` cuando la cola de Alpha Vantage tenga consultas pendientes y esté pausada por cupo diario | `client/src/components/cartera/CarteraView.jsx:L50-L120` | `npm run build` y `npm --prefix client run lint` en verde; banner visible condicionalmente | `feat(cartera-c3b): T6.2 banner informativo de cola de mercado en cartera view` |
| `T7` | `[x]` | Media | `pro` | Intermedia | [`T7_tests_mercado_y_cola.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T7_tests_mercado_y_cola.md) | Tests unitarios y con mocks en `server/services/marketData/marketData.test.js` (Binance, Yahoo Finance, paridad CEDEARs, corte a 25 en cola) y tests HTTP en `server/routes/carteraMarket.test.js` (deep-dive y queue status) | `server/services/marketData/marketData.test.js:L30-L100`, `server/routes/carteraMarket.test.js:L100-L200` | `npm test` en verde; todas las nuevas suites pasando | `test(cartera-c3b): T7 tests unitarios y de integracion` |
| `T8` | `[x]` | Baja | `flash` | Fast-Check | [`T8_documentacion.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T8_documentacion.md) | Actualizar `PROJECT_INDEX.md` documentando Data Lake, conectores Binance/Yahoo, cola de Alpha Vantage, ratios CEDEAR y endpoints de mercado; y registrar fase C3B en `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` | `PROJECT_INDEX.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md:L50-L65` | `npm test`, `npm run build` y `npm --prefix client run lint` en verde | `docs(cartera-c3b): T8 actualizar PROJECT_INDEX y flujo de trabajo` |
| `T9` | `[x]` | Media | `pro` | Intermedia | [`T9_gestion_cola_alpha_vantage_y_reintentos.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T9_gestion_cola_alpha_vantage_y_reintentos.md) | Ajuste de delay preventivo a 15s, presupuesto a 00:00 UTC, procesamiento multi-símbolo, endpoint `POST /queue/retry`, `QueueModal.jsx` y banner con reintento | `server/services/carteraQueue.js`, `server/routes/carteraMarket.js`, `server/routes/carteraMarket.test.js`, `server/services/marketData/marketData.test.js`, `client/src/services/api.js`, `client/src/components/cartera/modals/QueueModal.jsx`, `client/src/components/cartera/CarteraView.jsx`, `PROJECT_INDEX.md`, `docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T9_gestion_cola_alpha_vantage_y_reintentos.md` | `npm test` (262 tests), `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c3b): T9 gestion de cola alpha vantage, delay 15s y ui de reintentos` |
| `T10` | `[x]` | Media | `pro` | Intermedia | [`T10_perfiles_multi_fuente_yahoo_alphavantage.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T10_perfiles_multi_fuente_yahoo_alphavantage.md) | Soporte multi-fuente de perfiles cualitativos (Yahoo, Alpha Vantage y manual), enriquecimiento en alta y deep-dive, sincronización en saveOverview, backfill inicial y UI interactiva en AssetModal | `server/db.js`, `server/routes/carteraCatalog.js`, `server/routes/carteraMarket.js`, `server/services/carteraRefresh.js`, `server/services/carteraFundamentals.js`, `server/index.js`, `client/src/components/cartera/modals/AssetModal.jsx`, `server/routes/carteraCatalog.test.js`, `server/routes/carteraMarket.test.js` | `npm test`, `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c3b): T10 perfiles cualitativos multi-fuente yahoo alphavantage y manual` |
| `T11` | `[x]` | Media | `pro` | Intermedia | [`T11_overview_y_cache_en_cola_deep_dive.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T11_overview_y_cache_en_cola_deep_dive.md) | Soporte de endpoint OVERVIEW en cola de Alpha Vantage, guardado de description_alphavantage y prevención de reconsultas en Deep Dive con caché TTL de 7 días | `server/services/carteraRefresh.js`, `server/services/carteraQueue.js`, `server/routes/carteraMarket.js`, `client/src/components/cartera/modals/AssetModal.jsx`, `server/routes/carteraMarket.test.js`, `server/services/marketData/marketData.test.js` | `npm test` en verde; deep dive obtiene overview, persiste description_alphavantage y no re-encola si ya está fresco | `feat(cartera-c3b): T11 overview y cache en cola deep dive` |
| `T12` | `[x]` | Baja | `flash` | Fast-Check | [`T12_reseteo_presupuesto_eastern_time.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T12_reseteo_presupuesto_eastern_time.md) | Configuración del reseteo del presupuesto diario de Alpha Vantage a las 00:00 Eastern Time (ET) de EE.UU. (Boston/NY) y ajuste en UI informativa | `server/services/carteraQueue.js`, `server/services/carteraRefresh.js`, `client/src/components/cartera/CarteraView.jsx`, `client/src/components/cartera/modals/QueueModal.jsx`, `server/services/marketData/marketData.test.js` | `npm test` en verde; conteo usa inicio del día ET; UI muestra reseteo 00:00 ET / 01:00 hs ART | `feat(cartera-c3b): T12 reseteo presupuesto alpha vantage a medianoche eastern time` |

---

## 4. Registro de Incidentes y Circuit Breaker (Fail-Fast)

- *Sin incidentes activos.*

---

## 5. Bitácora de Ejecución y Auditoría

- `2026-10-18`: Fases C3, C3.1 y C3.2 completadas con éxito (`feat/cartera-c3-trades`).
- `2026-10-18`: Planificación de fase C3B (`T1..T8`) diseñada por `planner` y registrada en `MEMORY/active_tasks.md` con `Estado Global: PENDIENTE_APROBACION`.
- `2026-10-19`: Fase C3B ejecutada y auditada íntegramente a través del flujo `/atomic`:
  - `T1` (`d81a771`): Data Lake SQLite (`marketDb.js`) y aislamiento de tests (`run-tests.js`).
  - `T2` (`f8d9622`): Conector Binance público para criptomonedas (`binance.js`).
  - `T3` (`80f4659`): Dependencia `yahoo-finance2` y conector Yahoo Finance (`yahooFinance.js`).
  - `T4` (`50569be`): Tabla `cartera_cedear_ratios` y servicio puro de paridad (`cedearValuation.js`).
  - `T5.1` (`22445f0`): Cola persistente de balances Alpha Vantage (`carteraQueue.js`) y `PRICE_SOURCES`.
  - `T5.2` (`261dab5`): Dispatcher multi-mercado (`carteraRefresh.js`) y endpoints deep-dive/status.
  - `T6.1` (`e7ede8b`): UI con solapas en `AssetModal.jsx`, paridad CEDEARs y botón Deep Dive.
  - `T6.2` (`08f024b`): Banner de cola pausada en `CarteraView.jsx`.
  - `T7` (`8463fe7`): Cobertura completa de tests unitarios y de integración (260 tests pasando).
  - `T8` (`5060f30`): Documentación en `PROJECT_INDEX.md`, `00_FLUJO_DE_TRABAJO.md` y memoria.
  - `fix` (`48f6dd4`): Unificación de presupuesto a 25 y reversión a pending en 429.
  - `T9`: Delay 15s, corte a 00:00 UTC, procesamiento multi-símbolo, endpoint `/queue/retry`, `QueueModal.jsx` y documentación.
  - `T10`: Perfiles cualitativos multi-fuente (Yahoo, Alpha Vantage y manual), enriquecimiento en alta y deep-dive, y UI interactiva.
  - `T11`: Soporte de OVERVIEW en cola de Alpha Vantage, sincronización y persistencia de `description_alphavantage`, prevención de llamadas redundantes con caché TTL de 7 días y recálculo de valuación DCF desde payloads existentes.
  - `T12`: Reseteo de presupuesto diario de Alpha Vantage a las 00:00 Eastern Time (`America/New_York`) alineado con los servidores oficiales de Boston/NY (01:00 hs Argentina).

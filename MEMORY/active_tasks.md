# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: Mercados adicionales (Crypto, ETFs UCITS, CEDEARs), Data Lake y Cola de Consultas (C3B)
- **Rama Activa**: `feat/cartera-c3b-mercados`
- **Estado Global**: `INACTIVO`

> **Instrucciones de Uso (`/atomic` y `/atomic continue`)**:
> - Invoque `/atomic <objetivo>` para iniciar un nuevo ciclo: el Orquestador delegará en `explorer` la recolección de coordenadas, luego en `planner` la partición en tareas atómicas `T1..Tn`, y ejecutará secuencialmente cada `Ti` (`implementer` → `auditor` → commit atómico).
> - Invoque `/atomic continue` para retomar la primera tarea pendiente (`[ ]` o `[/]`) en la cola sin re-explorar todo el repositorio.
> - Al finalizar todas las tareas (`[x]`), restablezca este archivo a `Estado Global: INACTIVO`.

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

| ID | Estado | Modelo (`implementer` / `auditor`) | Archivo de Sub-plan / Fase | Descripción de la Tarea Atómica | Archivos Permitidos (`LX-LY`) | Criterio de Verificación | Commit Previsto |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `T1` | `[x]` | `flash` / `flash` | [`T1_base_de_datos_data_lake.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T1_base_de_datos_data_lake.md) | Conexión SQLite `server/marketDb.js` para Data Lake (`raw_api_responses`) y cola (`cartera_api_queue`), exportando `saveRawApiResponse` y `getMarketDb()`, con aislamiento vía `MARKET_DB_PATH` en `server/scripts/run-tests.js` | `server/marketDb.js`, `server/scripts/run-tests.js:L7-L35` | `npm test` en verde; `marketDb.js` crea tablas en DB temporal y persiste respuestas crudas | `feat(cartera-c3b): T1 base de datos data lake y cola de mercado` |
| `T2` | `[x]` | `flash` / `flash` | [`T2_conector_binance_cripto.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T2_conector_binance_cripto.md) | Conector HTTP para API pública de Binance en `server/services/marketData/binance.js` (`/ticker/price`, `/ticker/24hr`), mapeo de pares (BTC -> BTCUSDT), `normalizeBinanceQuote` y persistencia en Data Lake | `server/services/marketData/binance.js` | `npm test` en verde; exporta `getBinanceQuote` y `normalizeBinanceQuote` con manejo de errores | `feat(cartera-c3b): T2 conector binance para criptomonedas` |
| `T3` | `[x]` | `pro` / `flash` | [`T3_conector_yahoo_finance.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T3_conector_yahoo_finance.md) | Incorporar `yahoo-finance2` en `package.json` y crear `server/services/marketData/yahooFinance.js` con `getYahooQuote` (ETFs `.L` y CEDEARs `.BA`), `getYahooEtfProfile` (TER, AUM) y `getYahooAssetProfile` (perfil cualitativo) con guardado en Data Lake | `package.json:L20-L40`, `server/services/marketData/yahooFinance.js` | `npm test` en verde; exporta métodos de cotización y perfil con manejo seguro de campos | `feat(cartera-c3b): T3 conector yahoo finance para etfs y cedears` |
| `T4` | `[x]` | `pro` / `flash` | [`T4_modelo_ratios_cedears_paridad.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T4_modelo_ratios_cedears_paridad.md) | Crear tabla `cartera_cedear_ratios` con precarga idempotente de ratios estándar en `server/db.js`, e implementar función pura `calculateCedearParity` (valor teórico ARS, dólar implícito, spread vs CCL) en `server/services/cedearValuation.js` | `server/db.js:L530-L580`, `server/services/cedearValuation.js` | `npm test` en verde; ratios estándar precargados y cálculo puro de paridad validado | `feat(cartera-c3b): T4 modelo de ratios de cedears y calculo de paridad` |
| `T5.1` | `[x]` | `pro` / `flash` | [`T5_1_cola_persistente_alpha_vantage.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T5_1_cola_persistente_alpha_vantage.md) | Cola persistente de balances Alpha Vantage `server/services/carteraQueue.js` (`enqueueStatements`, `processQueue` con control de cupo 25/25, delays y trigger de `buildAutoValuation`), y extensión de `PRICE_SOURCES` en `server/services/carteraFundamentals.js` | `server/services/carteraQueue.js`, `server/services/carteraFundamentals.js:L1-L25` | `npm test` en verde; cola almacena tareas y procesa respetando cupo diario de 25 | `feat(cartera-c3b): T5.1 cola persistente de alpha vantage y fuentes de precio` |
| `T5.2` | `[x]` | `pro` / `flash` | [`T5_2_dispatcher_multi_mercado.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T5_2_dispatcher_multi_mercado.md) | Dispatcher multi-mercado en `server/services/carteraRefresh.js` (enrutamiento de crypto a Binance, CEDEAR/.BA/.L a Yahoo, stocks a Finnhub/AV) y endpoints `POST /assets/:id/deep-dive` y `GET /queue/status` en `server/routes/carteraMarket.js` | `server/services/carteraRefresh.js:L60-L160`, `server/routes/carteraMarket.js:L10-L70` | `npm test` en verde; refreshPrices enruta según mercado y deep-dive dispara enriquecimiento y cola | `feat(cartera-c3b): T5.2 dispatcher multi mercado y endpoints de mercado` |
| `T6.1` | `[x]` | `pro` / `flash` | [`T6_1_ui_deep_dive_y_cedears.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T6_1_ui_deep_dive_y_cedears.md) | Métodos `requestAssetDeepDive` y `fetchCarteraQueueStatus` en `client/src/services/api.js`, e integración en `AssetModal.jsx` de botón "Investigación Exhaustiva", paridad/ratios de CEDEARs, descripción de negocio y badge de cola | `client/src/services/api.js:L455-L478`, `client/src/components/cartera/modals/AssetModal.jsx:L100-L350` | `npm run build` y `npm --prefix client run lint` en verde; modal muestra ratios y lanza deep dive | `feat(cartera-c3b): T6.1 investigacion exhaustiva y ratios de cedear en asset modal` |
| `T6.2` | `[x]` | `flash` / `flash` | [`T6_2_ui_banner_cola.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T6_2_ui_banner_cola.md) | Banner informativo de advertencia sutil en `client/src/components/cartera/CarteraView.jsx` cuando la cola de Alpha Vantage tenga consultas pendientes y esté pausada por cupo diario | `client/src/components/cartera/CarteraView.jsx:L50-L120` | `npm run build` y `npm --prefix client run lint` en verde; banner visible condicionalmente | `feat(cartera-c3b): T6.2 banner informativo de cola de mercado en cartera view` |
| `T7` | `[x]` | `pro` / `flash` | [`T7_tests_mercado_y_cola.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T7_tests_mercado_y_cola.md) | Tests unitarios y con mocks en `server/services/marketData/marketData.test.js` (Binance, Yahoo Finance, paridad CEDEARs, corte a 25 en cola) y tests HTTP en `server/routes/carteraMarket.test.js` (deep-dive y queue status) | `server/services/marketData/marketData.test.js:L30-L100`, `server/routes/carteraMarket.test.js:L100-L200` | `npm test` en verde; todas las nuevas suites pasando | `test(cartera-c3b): T7 tests unitarios y de integracion` |
| `T8` | `[x]` | `flash` / `flash` | [`T8_documentacion.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T8_documentacion.md) | Actualizar `PROJECT_INDEX.md` documentando Data Lake, conectores Binance/Yahoo, cola de Alpha Vantage, ratios CEDEAR y endpoints de mercado; y registrar fase C3B en `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` | `PROJECT_INDEX.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md:L50-L65` | `npm test`, `npm run build` y `npm --prefix client run lint` en verde | `docs(cartera-c3b): T8 actualizar PROJECT_INDEX y flujo de trabajo` |
| `T9` | `[x]` | `pro` / `flash` | [`T9_gestion_cola_alpha_vantage_y_reintentos.md`](../docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T9_gestion_cola_alpha_vantage_y_reintentos.md) | Ajuste de delay preventivo a 15s, presupuesto a 00:00 UTC, procesamiento multi-símbolo, endpoint `POST /queue/retry`, `QueueModal.jsx` y banner con reintento | `server/services/carteraQueue.js`, `server/routes/carteraMarket.js`, `server/routes/carteraMarket.test.js`, `server/services/marketData/marketData.test.js`, `client/src/services/api.js`, `client/src/components/cartera/modals/QueueModal.jsx`, `client/src/components/cartera/CarteraView.jsx`, `PROJECT_INDEX.md`, `docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T9_gestion_cola_alpha_vantage_y_reintentos.md` | `npm test` (262 tests), `npm run build` y `npm --prefix client run lint` en verde | `feat(cartera-c3b): T9 gestion de cola alpha vantage, delay 15s y ui de reintentos` |

---

## 4. Bitácora de Ejecución y Auditoría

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
  - `T9` (`1055dc2`): Delay 15s, corte a 00:00 UTC, procesamiento multi-símbolo, endpoint `/queue/retry`, `QueueModal.jsx` y documentación.
  - `fix` (`953fead`): Fix de User-Agent en `yahooFinance.js` para evitar 429 en descarga de perfil cualitativo.

---

## 5. Pendientes y Mejoras para la Próxima Sesión (Perfil Cualitativo y Fuentes)

> Documentado según requerimiento del usuario (`2026-10-19`) para retomar mañana:

1. **Carga automática de perfil de Yahoo Finance al crear el activo**:
   - Como Yahoo Finance no tiene la restricción estricta de cupo diario (25/día) que tiene Alpha Vantage, al dar de alta un activo (`POST /api/cartera/assets` o desde el buscador/catálogo), disparar automáticamente `getYahooAssetProfile(ticker)`.
   - Si Yahoo encuentra el activo, pre-completar automáticamente `description`, `sector` e `industry` desde el momento del alta.

2. **Diferenciación de fuentes en el Perfil (`Yahoo Finance` vs `Alpha Vantage Overview` vs `Manual`)**:
   - Dentro del Perfil del activo (`AssetModal.jsx` y base de datos), permitir almacenar y visualizar las distintas fuentes de información:
     - **Yahoo Finance**: Descripción general del negocio (cargada al crear el activo o actualizada bajo demanda).
     - **Alpha Vantage (`OVERVIEW`)**: Resumen financiero e industria oficial de Alpha Vantage, descargado exclusivamente al ejecutar la **"Investigación exhaustiva"** (Deep Dive) en conjunto con los estados contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`).
     - **Descripción / Tesis Manual**: Descripción o notas propias del usuario, siempre preservadas sin que ninguna API las sobreescriba.
   - En la pestaña "Perfil" de la UI, mostrar selector o bloques diferenciados según la fuente disponible.


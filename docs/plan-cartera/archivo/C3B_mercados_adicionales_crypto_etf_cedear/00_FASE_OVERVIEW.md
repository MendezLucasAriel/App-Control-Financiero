# C3B · Mercados adicionales (Crypto, ETFs UCITS, CEDEARs), Data Lake y Cola — Overview de Fase

> **Módulo:** Cartera (Fase C3B)  
> **Rama base:** `feat/cartera_de_inversiones_v2`  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Plan base de referencia:** [`docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear.md`](../C3B_mercados_adicionales_crypto_etf_cedear.md)  
> **Reglas generales:** [`docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`](../00_FLUJO_DE_TRABAJO.md)

---

## 1. Objetivo de la fase

Extender la cobertura de Cartera a mercados no cubiertos por Finnhub ni Alpha Vantage, desacoplando los payloads de datos de mercado en una base de datos exclusiva (`market_fundamentals.db`) e implementando una cola persistente con control estricto de cupo diario (25/25) para Alpha Vantage:

1. **Crypto (Binance público)**: Cotizaciones y estadísticas de 24h para pares cripto (`BTC`, `ETH`, etc.) mediante la API pública de Binance, sin consumir cupo de Finnhub ni Alpha Vantage.
2. **ETFs Irlandeses / UCITS (Yahoo Finance)**: Cotizaciones en tiempo real/diferido para activos en bolsas europeas (`CSPX.L`, `VWRA.L`), extrayendo métricas clave como TER (`annualReportExpenseRatio`) y AUM (`totalAssets`).
3. **CEDEARs de BYMA (Yahoo Finance + Ratios en DB)**: Cotizaciones locales en ARS (`AAPL.BA`, `SPY.BA`) y cálculo analítico de paridad teórica, dólar implícito y spread frente al Dólar CCL oficial usando la tabla `cartera_cedear_ratios`.
4. **Data Lake de mercado (`data/market_fundamentals.db`)**: Desacople total de datos de mercado respecto a `data/finanzas.db`. Persistencia íntegra del 100% de payloads JSON devueltos por APIs en `raw_api_responses`.
5. **Cola diferida de Alpha Vantage (`cartera_api_queue`)**: Control de cupo diario de 25 llamadas con delay preventivo de 2.5s entre estados contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) y pausa/reanudación automática.
6. **Investigación Exhaustiva (Deep Dive)**: Botón bajo demanda en `AssetModal.jsx` para recuperar la descripción cualitativa del negocio (`longBusinessSummary`) vía Yahoo Finance y encolar balances contables para valuación DCF.

---

## 2. Prerrequisitos de la fase

- [x] Fase C3 mergeada: existen `cartera_trades`, `cartera_prices`, `cartera_fundamentals` y los servicios de posiciones.
- [x] Variable `FINANZAS_DB_PATH` activa para tests temporales (`server/scripts/run-tests.js`).
- [ ] Incorporación de `MARKET_DB_PATH` en `server/scripts/run-tests.js` para aislamiento de tests del Data Lake.
- [ ] Dependencia `yahoo-finance2` instalada en `package.json`.
- [x] Rama de trabajo activa: `feat/cartera-c3b-mercados`.

---

## 3. Secuencia de Tareas Atómicas

| Tarea | Archivo de Especificación | Descripción | Commit Previsto |
|:---:|---|---|---|
| **T1** | [`T1_base_de_datos_data_lake.md`](./T1_base_de_datos_data_lake.md) | Conexión SQLite `server/marketDb.js` para Data Lake (`raw_api_responses`) y cola (`cartera_api_queue`), con aislamiento en tests vía `MARKET_DB_PATH` | `feat(cartera-c3b): T1 base de datos data lake y cola de mercado` |
| **T2** | [`T2_conector_binance_cripto.md`](./T2_conector_binance_cripto.md) | Conector HTTP para API pública de Binance en `server/services/marketData/binance.js` con mapeo de pares y persistencia en Data Lake | `feat(cartera-c3b): T2 conector binance para criptomonedas` |
| **T3** | [`T3_conector_yahoo_finance.md`](./T3_conector_yahoo_finance.md) | Dependencia `yahoo-finance2` y conector `server/services/marketData/yahooFinance.js` para quotes (.L, .BA), ETF profile y asset profile | `feat(cartera-c3b): T3 conector yahoo finance para etfs y cedears` |
| **T4** | [`T4_modelo_ratios_cedears_paridad.md`](./T4_modelo_ratios_cedears_paridad.md) | Tabla `cartera_cedear_ratios` con precarga idempotente y función pura `calculateCedearParity` en `server/services/cedearValuation.js` | `feat(cartera-c3b): T4 modelo de ratios de cedears y calculo de paridad` |
| **T5.1** | [`T5_1_cola_persistente_alpha_vantage.md`](./T5_1_cola_persistente_alpha_vantage.md) | Cola persistente `server/services/carteraQueue.js` con límite 25/25, delay 2.5s y extensión de `PRICE_SOURCES` en `carteraFundamentals.js` | `feat(cartera-c3b): T5.1 cola persistente de alpha vantage y fuentes de precio` |
| **T5.2** | [`T5_2_dispatcher_multi_mercado.md`](./T5_2_dispatcher_multi_mercado.md) | Dispatcher multi-mercado en `carteraRefresh.js` y endpoints `POST /assets/:id/deep-dive` y `GET /queue/status` en `carteraMarket.js` | `feat(cartera-c3b): T5.2 dispatcher multi mercado y endpoints de mercado` |
| **T6.1** | [`T6_1_ui_deep_dive_y_cedears.md`](./T6_1_ui_deep_dive_y_cedears.md) | Métodos API en `api.js` y ficha de activo en `AssetModal.jsx` (botón Deep Dive, ratios/paridad CEDEAR, descripción y badge de cola) | `feat(cartera-c3b): T6.1 investigacion exhaustiva y ratios de cedear en asset modal` |
| **T6.2** | [`T6_2_ui_banner_cola.md`](./T6_2_ui_banner_cola.md) | Banner informativo en `CarteraView.jsx` cuando la cola de Alpha Vantage esté pausada por cupo diario alcanzado | `feat(cartera-c3b): T6.2 banner informativo de cola de mercado en cartera view` |
| **T7** | [`T7_tests_mercado_y_cola.md`](./T7_tests_mercado_y_cola.md) | Tests unitarios y con mocks en `marketData.test.js` y tests HTTP en `carteraMarket.test.js` | `test(cartera-c3b): T7 tests unitarios y de integracion` |
| **T8** | [`T8_documentacion.md`](./T8_documentacion.md) | Actualización de `PROJECT_INDEX.md` y registro en `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` | `docs(cartera-c3b): T8 actualizar PROJECT_INDEX y flujo de trabajo` |

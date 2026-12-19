# C2 · Precios, fundamentales y valuación DCF — Overview de Fase

> **Módulo:** Cartera (Fase C2)  
> **Rama base:** `feat/cartera_de_inversiones_v2`  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Plan base de referencia:** [`docs/plan-cartera/C2_precios_fundamentales.md`](../C2_precios_fundamentales.md) y [`docs/plan-cartera/ESPECIFICACION_VALUACION_DCF.md`](../ESPECIFICACION_VALUACION_DCF.md)  
> **Reglas generales:** [`docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`](../00_FLUJO_DE_TRABAJO.md)

---

## 1. Objetivo de la fase

Lograr que cada activo del catálogo tenga:
1. **Precio de mercado** (con fuente `'finnhub' | 'alphavantage' | 'manual'` y antigüedad):
   - Al abrir la pestaña **Cartera**, se consultan a Finnhub los listings principales de bolsas de EE.UU. (`US_EXCHANGES`) cuyo precio tenga más de 15 minutos.
   - El botón **"Actualizar"** fuerza el refresco de todos y, para los que Finnhub no pueda cotizar (incluyendo mercados internacionales como `LSE` / `XETRA` / `SIX`), intenta con Alpha Vantage (`GLOBAL_QUOTE`) respetando el presupuesto diario.
   - Siempre existe **precio manual** de respaldo por listing.
2. **Fundamentales completos y Motor de Valuación DCF / Múltiplos** (guardados en caché para cuidar la cuota de Alpha Vantage):
   - Al abrir la pestaña arranca en segundo plano una **rotación** que actualiza los activos cuyo `OVERVIEW` tenga más de 7 días, respetando un **presupuesto automático de 20 llamadas a Alpha Vantage cada 24 horas** (reservando 5 del límite gratuito de 25).
   - Los 3 estados contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) se consultan **solo para acciones (`stock`) y únicamente cuando hay un trimestre fiscal nuevo** (`LatestQuarter > statements_period`) o más de 100 días de antigüedad.
   - Se almacenan todas las métricas de calidad, crecimiento, solvencia y valuación (`PE trailing`, `PE forward`, `PEG`, `EV/EBITDA`, `ROE`, `ROIC`, márgenes, `FCF yield`, `Deuda Neta`, `Deuda Neta / EBITDA`, `Dividend Yield`, rango de 52 semanas, `Buyback Yield`, `EPS TTM`, `Shares Outstanding`, `Beta`) y se ejecuta al leer el **Motor Cuantitativo de Valuación** ([`ESPECIFICACION_VALUACION_DCF.md`](../ESPECIFICACION_VALUACION_DCF.md)): **Precio Justo por Múltiplos**, **Valor Intrínseco DCF (2 etapas a 5 años)**, **Valor Justo Ponderado (50/50)**, **Margen de Seguridad (`MoS %`)**, **Zona de Compra (`Buy Zone`)** y **Señal Cuantitativa (`STRONG BUY`, `BUY`, `HOLD`, `REDUCE / TRIM`, `SELL`)**.
   - Completa además `sector`, `industry` y `description` vacíos del catálogo con los datos de `OVERVIEW` sin pisar lo que el usuario haya cargado.

### Fuera de alcance en esta fase (NO hacer acá)
Posiciones, trades, valor de mercado y P&L de tenencias (C3/C6), importador IBKR (C4), Call IA con debate *Bull vs. Bear* estilo *TradingAgents* (C5, ver [`ESPECIFICACION_TRADING_AGENTS_C5.md`](../ESPECIFICACION_TRADING_AGENTS_C5.md)), métricas en watchlists y tabla resumen (C6), calendario de earnings y Fed (C7).

---

## 2. Prerrequisitos de la fase (verificar antes de T1)

- [ ] Fase C1 (incluyendo `T2.1` y `T2.2`) mergeada en `feat/cartera_de_inversiones_v2`: existen `cartera_assets`, `cartera_listings`, `server/services/carteraCatalog.js`, `server/services/carteraQueries.js`, `server/services/marketData/finnhub.js` y `client/src/components/cartera/CarteraView.jsx`.
- [ ] `docs/plan-cartera/C1_spike.md` existe y su resultado fue satisfactorio.
- [ ] No existen las tablas `cartera_prices`, `cartera_fundamentals` ni `cartera_api_calls` en `server/db.js`.
- [ ] API Keys gratuitas configuradas por el usuario en `.env`: `FINNHUB_API_KEY=...` y `ALPHAVANTAGE_API_KEY=...` (el agente nunca lee ni edita `.env`).
- [ ] Rama actual: `feat/cartera-c2-precios` creada desde `feat/cartera_de_inversiones_v2`.

---

## 3. Secuencia de tareas atómicas (`T1` a `T13`)

> Cada tarea modifica **como máximo 1–2 archivos de código**, asegurando aislamiento de contexto y verificación limpia paso a paso.

| Tarea | Archivo | Descripción | Archivos de Código | Commit |
|:---:|---|---|---|---|
| **T1** | [`T1_spike_proveedores.md`](./T1_spike_proveedores.md) | Spike real de Alpha Vantage (5 funciones) y `/quote` de Finnhub | `docs/plan-cartera/C2_spike.md` | `docs(cartera-c2): T1 resultado del spike de Alpha Vantage y quote` |
| **T2** | [`T2_tablas_db_y_backup.md`](./T2_tablas_db_y_backup.md) | Tablas `cartera_prices`, `cartera_fundamentals`, `cartera_api_calls` y backup `v1.7` | `server/db.js`, `server/routes/settings.js` | `feat(cartera-c2): T2 tablas de precios, fundamentales y consumo de APIs` |
| **T3** | [`T3_logica_fundamentales.md`](./T3_logica_fundamentales.md) | Lógica pura de fundamentales, elección de precio y motor DCF/Múltiplos | `server/services/carteraFundamentals.js`, `server/services/carteraFundamentals.test.js` | `feat(cartera-c2): T3 cálculo de fundamentales y elección de precio` |
| **T4** | [`T4_clientes_quote_y_alphavantage.md`](./T4_clientes_quote_y_alphavantage.md) | Clientes HTTP de `/quote` (Finnhub) y Alpha Vantage + tests unitarios | `server/services/marketData/finnhub.js`, `server/services/marketData/alphavantage.js`, `server/services/marketData/marketData.test.js` | `feat(cartera-c2): T4 clientes de quote y Alpha Vantage` |
| **T5** | [`T5_servicio_refresco.md`](./T5_servicio_refresco.md) | Constante `US_EXCHANGES` y servicio `carteraRefresh.js` (precios + rotación con presupuesto) | `server/services/carteraCatalog.js`, `server/services/carteraRefresh.js` | `feat(cartera-c2): T5 servicio de refresco de precios y fundamentales` |
| **T6** | [`T6_consultas_precios_fundamentales.md`](./T6_consultas_precios_fundamentales.md) | Precio, fundamentales y valuación DCF en `carteraQueries.js` + soporte `US_EXCHANGES` en alta | `server/services/carteraQueries.js`, `server/routes/carteraCatalog.js` | `feat(cartera-c2): T6 precio y fundamentales en el catálogo` |
| **T7** | [`T7_router_mercado.md`](./T7_router_mercado.md) | Router HTTP `/api/cartera/market` y registro en `server/index.js` | `server/routes/carteraMarket.js`, `server/index.js` | `feat(cartera-c2): T7 endpoints de refresco y precio manual` |
| **T8** | [`T8_tests_http.md`](./T8_tests_http.md) | Tests HTTP de precios manuales, refresco sin keys, estado y fundamentales/DCF | `server/routes/carteraMarket.test.js` | `test(cartera-c2): T8 tests HTTP de precios y fundamentales` |
| **T9** | [`T9_api_y_formato_frontend.md`](./T9_api_y_formato_frontend.md) | Funciones de mercado en `api.js` y helper `formatDecimal` en `format.js` | `client/src/services/api.js`, `client/src/utils/format.js` | `feat(cartera-c2): T9 cliente API de mercado y formatDecimal` |
| **T10** | [`T10_refresco_y_etiquetas_cartera.md`](./T10_refresco_y_etiquetas_cartera.md) | Etiquetas de fuentes/antigüedad en `labels.js` y barra de refresco/estado en `CarteraView.jsx` | `client/src/components/cartera/labels.js`, `client/src/components/cartera/CarteraView.jsx` | `feat(cartera-c2): T10 refresco al abrir, estado y botón Actualizar` |
| **T11** | [`T11_columnas_mercado_catalogo.md`](./T11_columnas_mercado_catalogo.md) | Columnas de mercado y señal DCF en `CatalogView.jsx` y `reloadToken` en `WatchlistsView.jsx` | `client/src/components/cartera/CatalogView.jsx`, `client/src/components/cartera/WatchlistsView.jsx` | `feat(cartera-c2): T11 columnas de mercado en Catálogo` |
| **T12** | [`T12_modal_activo_datos_mercado.md`](./T12_modal_activo_datos_mercado.md) | Sección "Datos de mercado" (métricas + DCF + precio manual) en `AssetModal.jsx` | `client/src/components/cartera/modals/AssetModal.jsx` | `feat(cartera-c2): T12 datos de mercado y precio manual en AssetModal` |
| **T13** | [`T13_documentacion.md`](./T13_documentacion.md) | Actualizar `PROJECT_INDEX.md` y verificación final | `PROJECT_INDEX.md` | `docs(cartera-c2): actualizar PROJECT_INDEX` |

---

## 4. Regla obligatoria para cada implementador (Hand-off Prompt)

Al finalizar cada tarea `Ti` y presentar el reporte, el implementador/orquestador **debe dejar listo el Hand-off Prompt para la tarea `T(i+1)`**, indicando:
1. El archivo de la tarea siguiente (`docs/plan-cartera/C2_precios_fundamentales/T<n+1>_*.md`).
2. En qué commit quedó la rama.
3. Detalles relevantes o advertencias encontradas durante la ejecución.

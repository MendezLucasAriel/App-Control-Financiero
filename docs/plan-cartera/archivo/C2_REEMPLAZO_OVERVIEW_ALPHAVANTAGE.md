# Arquitectura de Reemplazo y Fallback de Alpha Vantage OVERVIEW

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Documento de Referencia Técnica:** `docs/plan-cartera/C2_REEMPLAZO_OVERVIEW_ALPHAVANTAGE.md`  
> **Fecha:** 2026-10-17  
> **Estado:** Implementado y Validado

---

## 1. Contexto y Hallazgo del Spike (Fase C2 · T1)

Durante la ejecución del spike de validación de proveedores de mercado ([`C2_spike.md`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/docs/plan-cartera/C2_spike.md)), se descubrió un cambio en la política comercial de la API de **Alpha Vantage**:

1. **Restricción de `OVERVIEW`**:
   El endpoint `OVERVIEW` (`https://www.alphavantage.co/query?function=OVERVIEW&symbol=...`) responde con un payload informativo notificando que el endpoint es ahora exclusivo de planes de pago:
   ```json
   {
     "Information": "Thank you for using Alpha Vantage! This is a premium endpoint. You may subscribe to any of the premium plans at https://www.alphavantage.co/premium/ to instantly unlock all premium endpoints"
   }
   ```
   Este comportamiento se confirmó tanto para acciones individuales de alta liquidez (`AAPL`) como para ETFs (`SPY`), impidiendo la obtención de ratios y métricas resumidas directamente desde dicho endpoint en cuentas gratuitas recientes.

2. **Endpoints de Alpha Vantage 100% operativos y gratuitos**:
   Los estados contables históricos completos:
   - `INCOME_STATEMENT` (Estado de Resultados)
   - `BALANCE_SHEET` (Balance General)
   - `CASH_FLOW` (Flujo de Caja)
   - `GLOBAL_QUOTE` (Cotización diferida/fallback)
   
   Permanecen **100% gratuitos y funcionales**, entregando hasta 81 trimestres de datos históricos con todos los campos necesarios para el análisis fundamental profundo y el cómputo de flujos libres de caja (FCF), NOPAT, ROIC, deuda neta y estructura de capital.

3. **Activación de Regla de Corte**:
   Conforme a la sección §3.4 de la especificación de T1, se resolvió no bloquear la arquitectura ni forzar al usuario a adquirir un plan pago de Alpha Vantage, implementando un mecanismo de fallback transparente en el backend utilizando la integración ya existente con Finnhub.

---

## 2. Solución Adoptada en Fase C2: Fallback Transparente a Finnhub

La solución implementada preserva la interfaz del plan original pero desacopla la fuente de datos a través de un adaptador normalizador en memoria:

```
                  ┌────────────────────────────────────────┐
                  │ carteraRefresh.js: runRotation()       │
                  └───────────────────┬────────────────────┘
                                      │
                         ¿getOverview(symbol) OK?
                                     / \
                               SÍ   /   \  NO / Error / Premium
                                   /     \
                                  ▼       ▼
               ┌───────────────────────┐ ┌────────────────────────────────────┐
               │ Alpha Vantage OVERVIEW│ │ Finnhub: /stock/metric?metric=all  │
               └──────────┬────────────┘ │          /stock/profile2           │
                          │              │          /stock/recommendation     │
                          ▼              └─────────────────┬──────────────────┘
               ┌───────────────────────┐                   ▼
               │ overviewToSnapshot()  │ ┌────────────────────────────────────┐
               └──────────┬────────────┘ │ finnhubMetricsToSnapshot()         │
                          │              └─────────────────┬──────────────────┘
                          │                                │
                          └───────────────┬────────────────┘
                                          ▼
                       ┌──────────────────────────────────────┐
                       │ Snapshot Canónico de Overview        │
                       │ (kind='overview', source='finnhub'   │
                       │  o 'alphavantage')                   │
                       └──────────────────┬───────────────────┘
                                          ▼
                       ┌──────────────────────────────────────┐
                       │ DB: cartera_fundamentals             │
                       └──────────────────────────────────────┘
```

### 2.1 Clientes y Endpoints Utilizados en Finnhub
Cuando `avCall('OVERVIEW', ...)` arroja un `ProviderError` (o no hay `ALPHAVANTAGE_API_KEY` configurada), `server/services/carteraRefresh.js` realiza llamadas paralelas a los siguientes endpoints gratuitos de Finnhub:
- **`GET /stock/metric?symbol=:ticker&metric=all`**: Provee más de 130 métricas calculadas, de las cuales se extraen `peTTM`, `peNormalizedAnnual` (`pe_forward`), `pegTTM`, `epsTTM`, `beta`, `evEbitdaTTM`, `roeTTM`, `grossMarginTTM`, `operatingMarginTTM`, `netProfitMarginTTM`, `revenueGrowthTTMYoy`, `epsGrowthTTMYoy`, `dividendYieldIndicatedAnnual`, `52WeekHigh` y `52WeekLow`.
- **`GET /stock/profile2?symbol=:ticker`**: Provee datos corporativos básicos, `shareOutstanding` (en millones) y `marketCapitalization` (en millones).
- **`GET /stock/recommendation?symbol=:ticker`**: Provee el último consenso de analistas (`strongBuy`, `buy`, `hold`, `sell`, `strongSell`).

### 2.2 Normalizador Puro: `finnhubMetricsToSnapshot`
Ubicado en [`server/services/carteraFundamentals.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraFundamentals.js):
- **Unificación de Unidades**: Finnhub reporta acciones y capitalización en millones (`raw * 1e6`); los márgenes y variaciones porcentuales son convertidos a fracción decimal estandarizada (`0.25 = 25%`) para mantener paridad estricta con las fórmulas de valuación DCF y los formateadores del frontend.
- **Esquema Idéntico**: Produce exactamente la misma estructura de datos de 28 claves que `overviewToSnapshot`, garantizando que la inserción en la tabla `cartera_fundamentals` sea transparente para el resto del sistema.
- **Rellenado Automático Inteligente**: Al persistir el snapshot con `saveOverview()`, si las columnas `sector`, `industry` o `description` del activo en `cartera_assets` están vacías, se completan automáticamente sin sobreescribir jamás lo que el usuario haya editado manualmente.

### 2.3 Respaldo de Estados Contables para Valuación DCF
Para activos de clase `stock`, la rotación continúa consultando los estados contables trimestrales de Alpha Vantage (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) cuando `needsStatements()` detecta un nuevo trimestre fiscal o ausencia de datos previos.
De este modo:
- Las métricas resumidas y ratios de mercado provienen de Finnhub (sin consumo de cupo en Alpha Vantage).
- Las métricas contables profundas (NOPAT, ROIC, FCF TTM, Deuda Neta) provienen de Alpha Vantage consumiendo únicamente ~3 llamadas por trimestre y por activo, manteniéndose cómodamente por debajo del presupuesto diario de 20 consultas cada 24 horas.

---

## 3. Puntos de Extensión para Futuros Reemplazos

El diseño arquitectónico de la Fase C2 fue concebido bajo el principio de desacoplamiento total entre proveedores externos, persistencia relacional y consumidores frontend.

### 3.1 Capas Aisladas y sus Contratos
1. **Persistencia Agnóstica (`cartera_fundamentals`)**:
   La tabla SQLite almacena valores numéricos planos en columnas canónicas (`pe_trailing`, `pe_forward`, `peg`, `eps_ttm`, `shares_outstanding`, `beta`, `roic`, `fcf_ttm`, etc.) y registra el origen en la columna `source` (`'alphavantage'`, `'finnhub'`, `'manual'` o cualquier futuro proveedor).
2. **Consumo Agnóstico en Frontend**:
   Los componentes de React ([`CatalogView.jsx`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/cartera/CatalogView.jsx), [`AssetModal.jsx`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/cartera/modals/AssetModal.jsx)) y los servicios de lectura ([`carteraQueries.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraQueries.js)) solo leen el objeto ensamblado `asset.fundamentals` y `asset.fundamentals.valuation`. No contienen lógica de ramas por proveedor ni conocen de dónde provinieron los datos.
3. **Motor Financiero Matemático Puro**:
   Toda la lógica de DCF, WACC (CAPM), múltiplos EV/EBITDA, P/E y P/FCF reside en funciones 100% puras en [`server/services/carteraFundamentals.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraFundamentals.js), sin dependencias de red ni de base de datos.

### 3.2 Pasos para Incorporar un Nuevo Proveedor (ej. FMP, SEC EDGAR, Polygon, Yahoo)
Si en el futuro se desea sustituir Alpha Vantage o Finnhub por otra fuente:

1. **Crear el Cliente HTTP en `server/services/marketData/`**:
   - Crear por ejemplo `server/services/marketData/fmp.js`.
   - Utilizar el `fetch` nativo de Node.js encapsulando errores de red y de límite de tasa en instancias de `ProviderError` (`server/services/marketData/providerError.js`).

2. **Definir la Función de Mapeo Canónico en `server/services/carteraFundamentals.js`**:
   - Implementar `fmpOverviewToSnapshot(body)` asegurando que retorne las mismas propiedades de `OVERVIEW_COLUMNS` con ratios como fracción decimal.
   - Si el proveedor también entrega estados financieros, implementar `fmpStatementsToMetrics(financials)` con los campos de `STATEMENTS_COLUMNS`.

3. **Conectar el Proveedor en `server/services/carteraRefresh.js`**:
   - En la función `runRotation()`, llamar al nuevo cliente y pasar la respuesta por el normalizador correspondiente.
   - Invocar `saveOverview(asset, snapshot, 'fmp')` y `saveStatements(asset, metrics)`.
   - Si el proveedor tiene límites de rate limit, registrar el consumo con `recordApiCall('fmp', endpoint, symbol, status)`.

4. **Cero Impacto en el Resto del Sistema**:
   - **Base de datos**: No requiere migraciones ni nuevas tablas.
   - **Rutas HTTP (`carteraMarket.js`, `carteraCatalog.js`)**: No requieren modificación.
   - **Cliente Frontend (`api.js`, UI)**: Sigue funcionando de manera idéntica.

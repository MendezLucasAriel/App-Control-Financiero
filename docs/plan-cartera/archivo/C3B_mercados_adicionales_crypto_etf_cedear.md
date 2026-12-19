# C3B · Mercados adicionales (Crypto, ETFs UCITS, CEDEARs), Data Lake y Cola de Consultas

**Branch:** `feat/cartera-c3b-mercados`  
**Tamaño:** M  
**Objetivo:** Extender la cobertura de Cartera a mercados no cubiertos por Finnhub/Alpha Vantage (Criptomonedas vía Binance público, ETFs irlandeses/UCITS vía Yahoo Finance, y CEDEARs de BYMA con ratios en DB), desacoplando las respuestas crudas de las APIs en una base de datos exclusiva (`market_fundamentals.db`) e implementando una cola de peticiones con control de cupo diario (25/25) para Alpha Vantage.

---

## 1. Contexto y Justificación de Arquitectura

1. **Huecos de Mercado Actuales**:
   - **Stocks US:** Cubiertos con Finnhub (`/quote` para precios, `/stock/metric` para snapshot) y Alpha Vantage (balances históricos para DCF).
   - **Crypto (BTC, ETH, etc.):** No deben gastar llamadas de Finnhub ni Alpha Vantage. La API pública de **Binance** ofrece precios en tiempo real y estadísticas de 24 horas con 1.200 req/minuto sin requerir API key.
   - **ETFs Irlandeses (UCITS en LSE/Euronext: CSPX, VWRA, VUAA):** Finnhub no cubre sus métricas ni holdings europeos. **Yahoo Finance (`yahoo-finance2`)** entrega cotizaciones en USD/EUR/GBP, Total Expense Ratio (TER / `annualReportExpenseRatio`) y AUM sin costo.
   - **CEDEARs (BYMA):** Finnhub no tiene cotizaciones locales de Argentina. **Yahoo Finance** con sufijo `.BA` (`AAPL.BA`, `SPY.BA`) entrega precios en pesos en tiempo real/diferido 15 min. Se almacena la tabla de ratios de conversión en DB para calcular la paridad y el valor subyacente en USD contra el Dólar CCL.

2. **Aislamiento de Datos de Mercado: `data/market_fundamentals.db`**:
   - `finanzas.db` almacena exclusivamente los datos personales (cuentas, movimientos, operaciones, configuraciones y posiciones).
   - Para no inflar la base personal con megabytes de JSONs crudos, se crea `data/market_fundamentals.db` como almacén histórico crudo (Data Lake). El 100% de lo que devuelve cada API se persiste en `raw_api_responses`. Nada se descarta.

3. **Cola de Consultas Persistente para Alpha Vantage**:
   - Alpha Vantage limita las cuentas gratuitas a 25 llamadas por día calendario.
   - Para evitar errores de saturación (429) ante altas de múltiples activos o importaciones en lote (Fase C4 con IBKR), las llamadas a balances contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) se encolan en una tabla `cartera_api_queue`.
   - Se procesan con delay de seguridad (2.5s) mientras el cupo diario no supere 25. Al alcanzar el límite, la cola se pausa y se reanuda automáticamente al día siguiente cuando el usuario abre la app.

4. **Las Tres Vías del Botón "Actualizar" y la "Investigación Exhaustiva"**:
   - **Fast Path (Precios en tiempo real y FX):** Finnhub (US), Binance (Crypto), Yahoo Finance (ETFs y CEDEARs), DolarAPI (CCL, MEP, Cripto). Se dispara al presionar "Actualizar" o por TTL (15 min).
   - **Medium Path (Ratios & Snapshots):** Múltiplos P/E, Beta, 52W (Finnhub) y TER/AUM de ETFs (Yahoo Finance). Se refrescan si expiró el TTL de 7 días.
   - **Slow Path / On Demand ("Investigación Exhaustiva"):** Botón bajo demanda en la ficha del activo para descargar descripción cualitativa (`assetProfile.longBusinessSummary` de Yahoo Finance) y encolar los 3 balances contables de Alpha Vantage para el cálculo del DCF.

---

## 2. Prerrequisitos
- [ ] Fase C3 mergeada en `feat/cartera_de_inversiones_v2`: existen las tablas `cartera_trades`, `cartera_prices`, `cartera_fundamentals` y los servicios de posiciones.
- [ ] La variable de entorno `FINANZAS_DB_PATH` sigue operativa para los tests temporales (`server/scripts/run-tests.js`).
- [ ] Dependencia `yahoo-finance2` instalada en el backend (`npm install yahoo-finance2`).

---

## 3. Archivos Permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear.md` | CREAR | Este documento de especificación |
| `package.json` | MODIFICAR | Agregar dependencia `yahoo-finance2` en `dependencies` |
| `server/marketDb.js` | CREAR | Conexión SQLite separada para `data/market_fundamentals.db` |
| `server/db.js` | MODIFICAR | Agregar tabla `cartera_cedear_ratios` al esquema de Cartera |
| `server/services/marketData/binance.js` | CREAR | Cliente HTTP para API pública de Binance (precios y 24hr stats) |
| `server/services/marketData/yahooFinance.js` | CREAR | Cliente para Yahoo Finance (ETFs UCITS, CEDEARs y `assetProfile`) |
| `server/services/marketData/marketData.test.js` | MODIFICAR | Agregar tests unitarios para Binance y Yahoo Finance (con mocks) |
| `server/services/carteraRefresh.js` | MODIFICAR | Dispatcher inteligente multi-mercado y worker de cola de Alpha Vantage |
| `server/services/carteraQueue.js` | CREAR | Lógica pura y queries de la cola persistente de consultas |
| `server/services/carteraFundamentals.js` | MODIFICAR | Soporte de descripción cualitativa y detección de empresas fintech/bancos |
| `server/routes/carteraMarket.js` | MODIFICAR | Endpoints para disparar Deep Dive y consultar estado de la cola de APIs |
| `server/routes/carteraMarket.test.js` | MODIFICAR | Tests de endpoints de mercado y cola |
| `client/src/services/api.js` | MODIFICAR | Funciones para solicitar Deep Dive y consultar estado de cola |
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR | Botón "Investigación Exhaustiva", estado de cola y ratios de CEDEAR |
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR | Banner informativo cuando la cola de Alpha Vantage está pausada |
| `PROJECT_INDEX.md` | MODIFICAR | Registrar nuevos servicios, base de datos de mercado y endpoints |

---

## 4. Tareas Atómicas de Implementación

### T1 · Base de Datos Data-Lake (`server/marketDb.js`)
- Crear `server/marketDb.js` utilizando `DatabaseSync` de `node:sqlite`.
- La ruta por defecto será `data/market_fundamentals.db`, configurable por variable de entorno `MARKET_DB_PATH` para que `npm test` use una base temporal aislada.
- Esquema DDL en `marketDb.js`:
  ```sql
  CREATE TABLE IF NOT EXISTS raw_api_responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL,         -- 'finnhub', 'alphavantage', 'binance', 'yahoo'
    endpoint TEXT NOT NULL,         -- '/quote', 'INCOME_STATEMENT', 'ticker/24hr', etc.
    symbol TEXT NOT NULL,
    status_code INTEGER DEFAULT 200,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
    payload_json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_raw_api_lookup ON raw_api_responses(provider, symbol, fetched_at);

  CREATE TABLE IF NOT EXISTS cartera_api_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL,         -- 'alphavantage'
    endpoint TEXT NOT NULL,         -- 'INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW'
    symbol TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK(status IN ('pending', 'processing', 'completed', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    executed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_api_queue_status ON cartera_api_queue(status, priority DESC, id ASC);
  ```
- Exportar helpers `saveRawApiResponse(provider, endpoint, symbol, data, statusCode)` y `getMarketDb()`.
- **Commit:** `feat(cartera-c3b): T1 base de datos data lake y cola de mercado`

---

### T2 · Conector Binance para Criptomonedas (`server/services/marketData/binance.js`)
- Servicio puro con `fetch` nativo de Node.js a `https://api.binance.com`.
- Endpoints implementados:
  - `GET /api/v3/ticker/price?symbol=:pair`
  - `GET /api/v3/ticker/24hr?symbol=:pair`
- Mapeo canónico a pares comunes (`BTC` → `BTCUSDT`, `ETH` → `ETHUSDT`, `SOL` → `SOLUSDT`).
- Helper `normalizeBinanceQuote(data)` que entrega: `{ price, change, change_percent, high, low, volume, as_of }`.
- Persistencia del 100% de la respuesta cruda en `raw_api_responses` mediante `saveRawApiResponse`.
- Manejo de símbolos inválidos o errores de conexión con `ProviderError`.
- **Commit:** `feat(cartera-c3b): T2 conector binance para criptomonedas`

---

### T3 · Conector Yahoo Finance (`server/services/marketData/yahooFinance.js`)
- Instalar `yahoo-finance2` en `package.json`.
- Implementar cliente encapsulado con funciones:
  - `getYahooQuote(symbol)`: Cotización para ETFs de Londres/Europa (`CSPX.L`, `VWRA.L`) y CEDEARs de BYMA (`AAPL.BA`, `SPY.BA`). Devuelve `{ price, currency, change, change_percent, as_of }`.
  - `getYahooEtfProfile(symbol)`: Extrae de `fundProfile` y `defaultKeyStatistics`: `annualReportExpenseRatio` (TER), `totalAssets` (AUM), política de distribución y familia gestora.
  - `getYahooAssetProfile(symbol)`: Extrae de `assetProfile`: `longBusinessSummary` (descripción cualitativa de negocio), `sector`, `industry`, `website`.
- Persistencia del payload crudo completo en `market_fundamentals.db`.
- Manejo de excepciones y tipado seguro ante campos ausentes.
- **Commit:** `feat(cartera-c3b): T3 conector yahoo finance para etfs y cedears`

---

### T4 · Modelo de Ratios de CEDEARs y Valuación Local
- En `server/db.js`, crear la tabla de referencia en `finanzas.db`:
  ```sql
  CREATE TABLE IF NOT EXISTS cartera_cedear_ratios (
    ticker TEXT PRIMARY KEY,          -- 'AAPL', 'MELI', 'SPY'
    underlying_ticker TEXT NOT NULL,  -- 'AAPL', 'MELI', 'SPY'
    ratio_cedear INTEGER NOT NULL,    -- ej. 10 (10 CEDEARs = 1 acción)
    ratio_underlying INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT DEFAULT (datetime('now'))
  );
  ```
- Función pura en `server/services/cedearValuation.js`:
  - `calculateCedearParity({ cedearPriceArs, underlyingPriceUsd, cclRate, ratioCedear, ratioUnderlying })`:
    - Valor teórico en ARS = `(underlyingPriceUsd * cclRate * ratioUnderlying) / ratioCedear`.
    - Dólar implícito del CEDEAR = `(cedearPriceArs * ratioCedear) / (underlyingPriceUsd * ratioUnderlying)`.
    - Desvío / Spread frente al CCL oficial = `((dolarImplicito - cclRate) / cclRate) * 100`.
- Se precargan ratios de referencia estándar en una migración idempotente (AAPL 10:1, SPY 20:1, QQQ 20:1, MELI 60:1, NVDA 8:1, MSFT 30:1, KO 5:1, AMZN 144:1, GOOGL 58:1, TSLA 15:1).
- **Commit:** `feat(cartera-c3b): T4 modelo de ratios de cedears y calculo de paridad`

---

### T5 · Dispatcher Multi-Mercado y Cola de Alpha Vantage
- Modificar `server/services/carteraRefresh.js`:
  - **Enrutamiento por clase de activo:**
    - `crypto` → `binance.getQuote(symbol)`.
    - `cedear` o sufijo `.BA` → `yahooFinance.getYahooQuote(symbol)`.
    - `etf` internacional (con punto, ej. `.L`) → `yahooFinance.getYahooQuote(symbol)`.
    - `stock` US (sin punto) → `finnhub.getQuote(symbol)` (fallback `alphavantage.getGlobalQuote`).
- Implementar `server/services/carteraQueue.js`:
  - `enqueueStatements(symbol, priority = 0)`: Inserta 3 filas consecutivas en `cartera_api_queue` (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`).
  - `processQueue(dailyBudget = 25)`:
    - Cuenta llamadas de Alpha Vantage en las últimas 24h en `cartera_api_calls`.
    - Si quedan cupos, toma las tareas pendientes de la empresa con mayor prioridad.
    - Ejecuta con delay de 2500ms entre llamadas.
    - Si se completan los 3 estados de una empresa, dispara `buildAutoValuation` y persiste en `cartera_fundamentals`.
    - Si se agota el cupo (25/25), retorna `{ paused: true, pendingCount, resumeAt }`.
- Endpoint `POST /api/cartera/assets/:id/deep-dive` en `carteraMarket.js`:
  - Trae inmediatamente la descripción larga de Yahoo Finance y completa `cartera_assets.description`.
  - Encola los 3 estados contables en la cola con `priority = 10` (alta prioridad).
  - Intenta procesar la cola de inmediato. Si hay cupo, responde con el DCF actualizado; si no, responde `{ queued: true, message: 'Encolado para mañana' }`.
- **Commit:** `feat(cartera-c3b): T5 dispatcher multi mercado y cola de alpha vantage`

---

### T6 · UI: Botón "Investigación Exhaustiva", Estado de Cola y Ratios
- En `AssetModal.jsx`:
  - Agregar botón con ícono de búsqueda/brújula: *"Investigación Exhaustiva"* (o *"Deep Dive"*).
  - Si el activo es un CEDEAR, mostrar el ratio oficial (`10:1`), la cotización en ARS y el valor implícito en USD.
  - Mostrar la descripción completa del negocio obtenida de Yahoo Finance en la pestaña de perfil.
  - Si los balances están encolados por falta de cupo de Alpha Vantage, mostrar un badge en ámbar: *"Balances encolados (cupo diario alcanzado). Se calculará automáticamente mañana"*.
- En `CarteraView.jsx`:
  - Si la cola tiene tareas pendientes de Alpha Vantage y el cupo diario se agotó, mostrar un banner informativo sutil con la cantidad de consultas en espera.
- **Commit:** `feat(cartera-c3b): T6 integracion en interfaz de usuario y modales`

---

### T7 · Tests Automatizados de Mercado, Cola y Valuación
- Tests unitarios y con mocks en `server/services/marketData/marketData.test.js`:
  - Test de Binance con respuestas simuladas de ticker y 24hr.
  - Test de Yahoo Finance para `.L` (ETF) y `.BA` (CEDEAR) con mocks de `yahoo-finance2`.
  - Test del cálculo de paridad de CEDEARs y ratios.
  - Test de la cola de Alpha Vantage: encolado, procesamiento secuencial y corte exacto a las 25 llamadas.
- Tests HTTP en `server/routes/carteraMarket.test.js` para `POST /api/cartera/assets/:id/deep-dive` y estado de cola.
- **Commit:** `test(cartera-c3b): T7 tests unitarios y de integracion`

---

### T8 · Actualización de `PROJECT_INDEX.md` y Documentación
- Registrar `data/market_fundamentals.db` y `server/marketDb.js`.
- Registrar conectores de Binance y Yahoo Finance en la capa de servicios.
- Registrar tabla `cartera_cedear_ratios` y cola de Alpha Vantage.
- Actualizar `00_FLUJO_DE_TRABAJO.md` agregando la fila de `C3B` entre C3 y C4.
- **Commit:** `docs(cartera-c3b): T8 actualizar PROJECT_INDEX y flujo de trabajo`

---

## 5. Verificación Manual Obligatoria

1. **Crypto (Binance):** Dar de alta `BTC` o `ETH` (clase `crypto`). Verificar que el precio proviene de Binance, tiene actualización en segundos y no consume cupo de Finnhub ni Alpha Vantage.
2. **ETF UCITS (Yahoo Finance):** Dar de alta `CSPX.L` o `VWRA.L` (clase `etf`). Verificar que muestra cotización en USD, TER (ej. 0.07% o 0.22%) y AUM.
3. **CEDEAR (BYMA):** Dar de alta `AAPL` o `MELI` en pesos (`AAPL.BA`). Verificar que toma el precio en ARS y muestra el cálculo de paridad con el ratio oficial.
4. **Data Lake Crudo:** Abrir `data/market_fundamentals.db` con una consulta SQLite y verificar que `raw_api_responses` tiene guardado el 100% de los payloads JSON devueltos.
5. **Investigación Exhaustiva & Cola:** Abrir el modal de una acción US y presionar *"Investigación Exhaustiva"*. Verificar que rellena la descripción de la empresa y encola/procesa los balances contables sin violar el límite de 25 consultas.
6. `npm test`, `npm run build` y `npm --prefix client run lint` en verde.

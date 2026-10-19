# Arquitectura y Reglas Inquebrantables — App-Control-Financiero (`feat/cartera_de_inversiones_v2`)

> Memoria compartida de alta densidad para Orquestador y Subagentes (`explorer`, `planner`, `implementer`, `auditor`).
> **Regla de ahorro de tokens:** Antes de abrir cualquier archivo fuente, leé este resumen. Si necesitás firmas exactas, líneas o esquemas detallados, usá `grep_search` sobre `PROJECT_INDEX.md` antes de inspeccionar código.

---

## 1. Stack y Entorno de Ejecución

- **OS y Shell**: Windows + PowerShell 5.1.
  - **NO existe el operador `&&`** en PowerShell 5.1. Encadená comandos con `;` o `if ($?) { ... }`, o ejecutalos en llamadas separadas.
  - En PowerShell, `curl` es alias de `Invoke-WebRequest`. Para llamadas HTTP por CLI usá `curl.exe` o `Invoke-RestMethod`.
- **Backend (`server/`)**: Node.js `>=22.5` con ES Modules (`"type": "module"`, siempre incluir extensión `.js` en imports locales), Express 4 (`127.0.0.1:3001`), SQLite nativo síncrono (`node:sqlite` -> `DatabaseSync`), `big.js` para aritmética decimal exacta, `@google/genai` (Gemini 2.5 Flash) y `node-telegram-bot-api`.
- **Frontend (`client/`)**: React 19 + Vite 8 (`localhost:5173`, proxy `/api` -> `:3001`) + Tailwind CSS 4 (`@tailwindcss/vite`) + `lucide-react` + `recharts` + linter `oxlint`.
- **Tests (`server/` y `tests/`)**: `npm test` ejecuta `node server/scripts/run-tests.js` sobre una base SQLite temporal aislada (`process.env.FINANZAS_DB_PATH`). **PROHIBIDO** correr `node --test` directo sin `run-tests.js` (para nunca tocar `data/finanzas.db`).
- **Comandos Oficiales de Verificación**:
  1. `npm test`
  2. `npm run build`
  3. `npm --prefix client run lint`

---

## 2. Puntos de Entrada y Módulos Clave

- **`server/index.js`**: Punto de entrada Express (`createApp()`). Registra routers HTTP:
  - `/api/transactions` (`server/routes/transactions.js`)
  - `/api/categories` (`server/routes/categories.js`)
  - `/api/fixed-expenses` (`server/routes/fixedExpenses.js`)
  - `/api/installments` (`server/routes/installments.js`)
  - `/api/analytics` (`server/routes/analytics.js` — **INTOCABLE**)
  - `/api/ai` (`server/routes/ai.js`)
  - `/api/settings` (`server/routes/settings.js`)
  - `/api/accounts` (`server/routes/accounts.js`)
  - `/api/investments` (`server/routes/investments.js`)
  - `/api/strategies` (`server/routes/strategies.js`)
  - `/api/credit-cards` (`server/routes/creditCards.js`)
  - `/api/import` (`server/routes/import.js`)
  - `/api/events` (`server/routes/events.js`)
  - `/api/cartera/market` (`server/routes/carteraMarket.js`)
  - `/api/cartera` (`server/routes/carteraCatalog.js` y `server/routes/carteraWatchlists.js`)
- **`server/db.js`**: Inicializa `DatabaseSync`, activa `PRAGMA foreign_keys = ON`, define el esquema DDL e incluye:
  - `withTransaction(fn)`: Wrapper **100% síncrono** (`BEGIN` / `COMMIT` / `ROLLBACK`). **Prohibido** pasar funciones `async` o usar `await` adentro.
  - `addColumnIfMissing(tableName, columnName, definitionSql)`: Único mecanismo válido para evolucionar tablas ya existentes en `main`.
  - Tablas Cartera (`C1`–`C3B`): `cartera_categories`, `cartera_assets`, `cartera_listings`, `cartera_watchlists`, `cartera_watchlist_items`, `cartera_prices` (claves `listing_id`, `source`), `cartera_fundamentals` (`asset_id`, `kind`, ratios, estados y valuación), `cartera_trades`, `cartera_cedear_ratios`, Data Lake SQLite `data/market_fundamentals.db` (`raw_api_responses`, `cartera_api_queue`), `cartera_api_calls` (auditoría/presupuesto de APIs, fuera del backup).
- **`server/services/`**:
  - **Cuentas (desacoplado en C0)**: `fx.js` (conversiones y dólar promedio puros), `accountQueries.js` (consultas de cuentas, cotizaciones y settings), `assetValuation.js` (registro de proveedor de valuación para `net-worth`). Cuentas **no importa** nada de Cartera ni de Inversiones.
  - **Cartera (módulo nuevo C1..C8)**: `carteraCatalog.js` (normalización de tickers, validación de ISIN, colores HEX y sugerencia de clases), `carteraQueries.js` (consultas de activos, listings, categorías y watchlists), `carteraFundamentals.js` (`C2` T3: parsers puros `overviewToSnapshot`, `finnhubMetricsToSnapshot`, `statementsToMetrics`, `needsStatements`, `pickBestPrice`, WACC CAPM, `calculateMultiplesValuation`, `calculateDcfValuation`, `runFullValuationAnalysis`, `buildAutoValuation`, `buildFundamentals`), `cedearValuation.js` (`C3B`: paridad, teórico ARS, spread CCL), `carteraQueue.js` (`C3B`: cola persistente de Alpha Vantage 25/25), `marketData/` (`providerError.js`, `finnhub.js`, `openfigi.js`, `binance.js`, `yahooFinance.js`).
  - **Backup & Settings**: `server/routes/settings.js` en `version: '1.8'` con `PATRIMONIO_TABLES` incluyendo `cartera_prices`, `cartera_fundamentals`, `cartera_trades`.
  - **Inversiones (módulo viejo, se elimina en C8)**: `portfolio.js` y `portfolioQueries.js` (re-exportan funciones migradas a `fx.js` y `accountQueries.js`; mantienen `replayPositions()`, `summarizePortfolio()`, `loadPositions()`, etc.).
  - **Otros servicios**: `eventBus.js` (SSE), `geminiParser.js`, `telegramBot.js`, `reminderScheduler.js`, `whisperService.js`.
- **`server/utils/`**:
  - `decimal.js`: Wrapper sobre `big.js` (`dec`, `normalizeQty`, `addQty`, `subQty`, `mulQty`, `divQty`, `cmpQty`, `isZero`, `isPositive`, `isValidQuantity`, `roundMoney`, `toNumber`).
  - `ledger.js`: Libro mayor en `account_movements` (`createAccountMovement`, `replaceMovementsFor`, `deleteMovementsFor`, `getLiquidBalance`, `checkDecreaseWarning`, e incluye `mirrorIncomeExclusionSql()` tolerante a que `asset_yields` no exista).
  - `validation.js`: Validadores puros (`isValidDate`, `isValidCurrency`, `isPositiveNumber`, `parseMoney`, `cleanText`, `normalizeTicker`).
  - `dates.js`, `csvParser.js`, `paymentMethods.js`, `obligationsCategory.js`.
- **`client/src/`**:
  - `App.jsx`: Estado global de la SPA, barra de pestañas (`Panel`, `Movimientos`, `Compromisos`, `Tarjetas`, `Cuentas`, `Cartera`, `Inversiones`, `Ajustes`) y modales globales.
  - `services/api.js`: Único módulo autorizado para ejecutar `fetch('/api/...')` y desempaquetar `{ success, data, warnings }`.
  - `utils/format.js`: Formateadores numéricos y de fecha (`formatMoney`, `formatSignedMoney`, `formatQuantity`, `formatPct`, `formatDate`). **Prohibido modificar la firma o comportamiento de `formatCurrency(amount, currency = 'ARS')`**.
  - `utils/viewModes.js`: Persistencia en memoria de sesión (sin `localStorage`).
  - `components/`:
    - `common/ui.jsx`: Primitivas UI compartidas (`ModalShell`, `Field`, `WarningBox`, `ErrorBox`, `SegmentedControl`, clases de botones e inputs).
    - `accounts/`: Componentes y modales desacoplados de cuentas (`AccountCard.jsx`, `AccountSelect.jsx`, `NetWorthStrip.jsx`, `UsdAveragePanel.jsx`, `labels.js` y `modals/`).
    - `cartera/`: Nuevo módulo de Cartera (`CarteraView.jsx`, `CatalogView.jsx`, `WatchlistsView.jsx`, `labels.js` y `modals/`).
    - `investments/`: Módulo viejo de inversiones (`ui.jsx` re-exporta de `common/ui.jsx`, `labels.js`, vistas y modales; se elimina en C8).

---

## 3. Reglas Inquebrantables de Datos y Negocio (`AGENTS.md`)

1. **Archivos Prohibidos / Intocables**:
   - **PROHIBIDO** leer, modificar, copiar o borrar `data/finanzas.db` (base personal real), `.env` y `uploads/*`.
   - **PROHIBIDO** modificar `server/routes/analytics.js` (ni siquiera para agregar campos al dashboard general).
2. **Plan Maestro y Decisiones de Cartera (`C0`–`C8`)**:
   - Referencia obligatoria: `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` (decisiones cerradas D1–D21 para las fases `C0`–`C8`).
   - Tablas del módulo de Cartera (`C1`): `cartera_categories`, `cartera_assets`, `cartera_listings` (**Decisión D5**: `currency` validada en código con `CARTERA_CURRENCIES = ['ARS', 'USD', 'USDT']` sin constraint `CHECK` estático en SQLite), `cartera_watchlists`, `cartera_watchlist_items`.
   - **Llamadas salientes permitidas desde backend**: `dolarapi.com`, `finnhub.io` y `api.openfigi.com` (enviando únicamente ticker o texto de búsqueda, sin datos financieros personales).
3. **DDL y Migraciones SQLite**:
   - `CREATE TABLE IF NOT EXISTS` **NO actualiza** tablas ya creadas en una DB existente. Si una tabla ya existe en `main`, **nunca** edites su `CREATE TABLE`; agregá columnas con `addColumnIfMissing()` en `server/db.js`.
   - **PROHIBIDO** insertar datos de ejemplo (seeds) en `server/db.js`.
   - `stmt.run()` devuelve `info.lastInsertRowid` como `number | bigint`; convertir siempre con `Number(info.lastInsertRowid)`.
4. **Monedas, Montos y Cantidades**:
   - Monedas válidas: `'ARS' | 'USD' | 'USDT'`. Nunca mezclar monedas sin conversión explícita (`exchange_rate`).
   - Montos fiduciarios (`amount`, `price_per_unit`, `fees`): `REAL`/`number` redondeados con `roundMoney(val, currency)` (2 decimales en `ARS`/`USD`, 6 en `USDT`).
   - Cantidades de activos (`quantity`): `TEXT`/`string` con hasta 12 decimales. **PROHIBIDO** usar `Number(qty)`, `parseFloat(qty)` o `+qty` en backend; usar siempre `server/utils/decimal.js`.
5. **Saldos, Posiciones y Libro Mayor**:
   - **Nunca guardar saldos ni tenencias calculadas** en tablas (`accounts` o `assets`).
   - Saldo líquido = `SUM(account_movements.amount)` (`date <= hoy`) + ingresos/gastos vinculados en `transactions` (excluyendo transacciones espejo mediante `mirrorIncomeExclusionSql()`, tolerante a la ausencia de `asset_yields`).
   - Posiciones, PPP (`avgCost`), costo base y PnL realizado/no realizado se calculan on-the-fly con `replayPositions()`.
   - Saldo líquido insuficiente **NO bloquea** la operación (devuelve `201/200` con `warnings: [...]`). Venta mayor a tenencia (`INSUFFICIENT_QUANTITY`) **SÍ bloquea** con `400 Bad Request` y hace rollback.
6. **Convenciones HTTP y Frontend**:
   - Respuestas exitosas: `{ success: true, data, warnings? }`. Errores: `{ success: false, error: 'Mensaje en castellano rioplatense' }` (excepción legacy que usa clave `message`: `transactions.js`, `fixedExpenses.js`, `installments.js`).
   - En Express, registrar rutas literales (`/summary`, `/export`, `/yields`) **antes** de rutas parametrizadas (`/:id`).
   - En React, usar solo íconos `lucide-react` permitidos en `AGENTS.md` §8, sin instalar librerías nuevas ni usar `localStorage`/`sessionStorage`. Comentarios de código en inglés; textos visibles al usuario en castellano rioplatense.

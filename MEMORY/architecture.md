# Arquitectura y Reglas Inquebrantables — App-Control-Financiero (`main`)

> Memoria compartida de alta densidad para Orquestador y Subagentes (`explorer`, `planner`, `implementer`, `auditor`).
> **Regla de ahorro de tokens:** Antes de abrir cualquier archivo fuente, leé este resumen. Si necesitás firmas exactas, líneas o esquemas detallados, usá `grep_search` sobre `PROJECT_INDEX.md` antes de inspeccionar código.

---

## 1. Stack y Entorno de Ejecución

- **OS y Shell**: Windows + PowerShell 5.1.
  - **NO existe el operador `&&`** en PowerShell 5.1. Encadená comandos con `;` o `if ($?) { ... }`, o ejecutalos en llamadas separadas.
  - En PowerShell, `curl` es alias de `Invoke-WebRequest`. Para llamadas HTTP por CLI usá `curl.exe` o `Invoke-RestMethod`.
- **Backend (`server/`)**: Node.js `>=22.5` con ES Modules (`"type": "module"`, siempre incluir extensión `.js` en imports locales), Express 4 (`127.0.0.1:3001`), SQLite nativo síncrono (`node:sqlite` -> `DatabaseSync`), `big.js` para aritmética decimal exacta, `@google/genai` (Gemini 2.5 Flash) y `node-telegram-bot-api`.
- **Frontend (`client/`)**: React 19 + Vite 8 (`localhost:5173`, proxy `/api` -> `:3001`) + Tailwind CSS 4 (`@tailwindcss/vite`) + `lucide-react` + `recharts` + linter `oxlint`.
- **Tests (`tests/`)**: Runner nativo `node --test` con bases SQLite temporales aisladas por suite (`process.env.FINANZAS_DB_PATH`).
- **Comandos Oficiales de Verificación**:
  1. `npm test`
  2. `npm run build`
  3. `npm --prefix client run lint`

---

## 2. Puntos de Entrada y Módulos Clave (en `main`)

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
- **`server/db.js`**: Inicializa `DatabaseSync`, activa `PRAGMA foreign_keys = ON`, define el esquema DDL e incluye:
  - `withTransaction(fn)`: Wrapper **100% síncrono** (`BEGIN` / `COMMIT` / `ROLLBACK`). **Prohibido** pasar funciones `async` o usar `await` adentro.
  - `addColumnIfMissing(tableName, columnName, definitionSql)`: Único mecanismo válido para evolucionar tablas ya existentes en `main`.
- **`server/services/`**:
  - `portfolio.js`: Lógica financiera pura (sin importar `db.js`): `replayPositions()`, `summarizeAccountCash()`, `summarizePortfolio()`, `buildSummaryByCurrency()`.
  - `portfolioQueries.js`: Consultas agregadas de cuentas, posiciones abiertas/cerradas, rendimientos y patrimonio (`getAccountsWithBalances()`, `getAssetsWithPositions()`, `getNetWorthSummary()`, etc.).
  - `eventBus.js` (SSE), `geminiParser.js`, `telegramBot.js`, `reminderScheduler.js`, `whisperService.js`.
- **`server/utils/`**:
  - `decimal.js`: Wrapper sobre `big.js` (`dec`, `normalizeQty`, `addQty`, `subQty`, `mulQty`, `divQty`, `cmpQty`, `isZero`, `isPositive`, `isValidQuantity`, `roundMoney`, `toNumber`).
  - `ledger.js`: Libro mayor en `account_movements` (`createAccountMovement`, `replaceMovementsFor`, `deleteMovementsFor`, `getLiquidBalance`, `checkDecreaseWarning`).
  - `validation.js`: Validadores puros (`isValidDate`, `isValidCurrency`, `isPositiveNumber`, `parseMoney`, `cleanText`, `normalizeTicker`).
  - `dates.js`, `csvParser.js`, `paymentMethods.js`, `obligationsCategory.js`.
- **`client/src/`**:
  - `App.jsx`: Estado global de la SPA, barra de pestañas (`Panel`, `Movimientos`, `Compromisos`, `Tarjetas`, `Inversiones`, `Patrimonio`, `Estrategia`, `Ajustes`) y modales globales.
  - `services/api.js`: Único módulo autorizado para ejecutar `fetch('/api/...')` y desempaquetar `{ success, data, warnings }`.
  - `utils/format.js`: Formateadores numéricos y de fecha (`formatMoney`, `formatSignedMoney`, `formatQuantity`, `formatPct`, `formatDate`). **Prohibido modificar la firma o comportamiento de `formatCurrency(amount, currency = 'ARS')`**.
  - `utils/viewModes.js`: Persistencia en memoria de sesión (sin `localStorage`).
  - `components/investments/`: Primitivas UI (`ui.jsx`), diccionarios (`labels.js`), vistas y modales del dominio de inversiones y patrimonio.

---

## 3. Reglas Inquebrantables de Datos y Negocio (`AGENTS.md`)

1. **Archivos Prohibidos / Intocables**:
   - **PROHIBIDO** leer, modificar, copiar o borrar `data/finanzas.db` (base personal real), `.env` y `uploads/*`.
   - **PROHIBIDO** modificar `server/routes/analytics.js` (ni siquiera para agregar campos al dashboard general).
2. **DDL y Migraciones SQLite**:
   - `CREATE TABLE IF NOT EXISTS` **NO actualiza** tablas ya creadas en una DB existente. Si una tabla ya existe en `main`, **nunca** edites su `CREATE TABLE`; agregá columnas con `addColumnIfMissing()` en `server/db.js`.
   - **PROHIBIDO** insertar datos de ejemplo (seeds) en `server/db.js`.
   - `stmt.run()` devuelve `info.lastInsertRowid` como `number | bigint`; convertir siempre con `Number(info.lastInsertRowid)`.
3. **Monedas, Montos y Cantidades**:
   - Monedas válidas: `'ARS' | 'USD' | 'USDT'`. Nunca mezclar monedas sin conversión explícita (`exchange_rate`).
   - Montos fiduciarios (`amount`, `price_per_unit`, `fees`): `REAL`/`number` redondeados con `roundMoney(val, currency)` (2 decimales en `ARS`/`USD`, 6 en `USDT`).
   - Cantidades de activos (`quantity`): `TEXT`/`string` con hasta 12 decimales. **PROHIBIDO** usar `Number(qty)`, `parseFloat(qty)` o `+qty` en backend; usar siempre `server/utils/decimal.js`.
4. **Saldos, Posiciones y Libro Mayor**:
   - **Nunca guardar saldos ni tenencias calculadas** en tablas (`accounts` o `assets`).
   - Saldo líquido = `SUM(account_movements.amount)` (`date <= hoy`) + ingresos/gastos vinculados en `transactions` (excluyendo transacciones espejo referenciadas por `asset_yields.transaction_id`).
   - Posiciones, PPP (`avgCost`), costo base y PnL realizado/no realizado se calculan on-the-fly con `replayPositions()`.
   - Saldo líquido insuficiente **NO bloquea** la operación (devuelve `201/200` con `warnings: [...]`). Venta mayor a tenencia (`INSUFFICIENT_QUANTITY`) **SÍ bloquea** con `400 Bad Request` y hace rollback.
5. **Convenciones HTTP y Frontend**:
   - Respuestas exitosas: `{ success: true, data, warnings? }`. Errores: `{ success: false, error: 'Mensaje en castellano rioplatense' }` (excepción legacy que usa clave `message`: `transactions.js`, `fixedExpenses.js`, `installments.js`).
   - En Express, registrar rutas literales (`/summary`, `/export`, `/yields`) **antes** de rutas parametrizadas (`/:id`).
   - En React, usar solo íconos `lucide-react` permitidos en `AGENTS.md` §8, sin instalar librerías nuevas ni usar `localStorage`/`sessionStorage`. Comentarios de código en inglés; textos visibles al usuario en castellano rioplatense.

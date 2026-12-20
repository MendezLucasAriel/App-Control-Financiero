# Cartera: decisiones y modelo de datos (Paso 1)

> Estado: **validado y cerrado** (2026-10-15). D1 a D21 respondidas; planes C0 a C8 escritos. Base: `00_BORRADOR_IDEAS.md`.
> Entregable del Paso 1. El Paso 2 (planes por fase) se escribe solo después del OK del usuario.

## Progreso
- [x] 1. Revisión de código (sección 3 del borrador)
- [x] 2. Proveedores de API
- [x] 3. Importador IBKR
- [x] 4. Modelo de datos
- [x] 5. Decisiones abiertas
- [x] 6. Revisión de cierre: segunda pasada contra el código y las fuentes (correcciones marcadas con **[cierre]**)
- [x] Validación del usuario, ronda 1 (2026-10-15): ver §6
- [x] D7 revisada y D16 confirmadas (2026-10-15)

---

## 1. Revisión de código: Cuentas ↔ Inversiones

Revisado sobre el código real de la branch actual (2026-10-14). Leyenda: ✅ confirmado, ⚠️ corregido/ampliado, 🆕 no estaba en el borrador.

### 1.1 Frontend

| Consumidor | Importa de `components/investments/` | Estado |
|---|---|---|
| `AccountsView.jsx` | `ui` (`SegmentedControl`, `primaryButtonClass`, `secondaryButtonClass`), `AccountCard`, `modals/AccountModal`, `modals/AdjustmentModal`, `modals/TransferModal`, `modals/ConversionModal`, `modals/PaymentMethodMappingModal` | ✅ |
| `AccountsHistory.jsx` | `labels` (`MOVEMENT_KIND_LABELS`), `ui` (`SegmentedControl`, `amountColor`, `inputClass`, `ErrorBox`), `UsdAveragePanel` | ✅ |
| `DashboardView.jsx` | `NetWorthStrip` | ✅ |
| `FixedExpensesView.jsx` | `AccountSelect` **y** `ui` (`SegmentedControl`) | ⚠️ el borrador solo mencionaba `AccountSelect` |
| `SmartUploadModal.jsx`, `QuickExpenseModal.jsx` | `AccountSelect` | ✅ |
| `App.jsx` | `InvestmentsView` (pestaña `'investments'`) | ✅ (es el módulo en sí) |

Dependencias transitivas de las piezas a mover (todas dentro de `investments/`):
- Los 5 modales de cuentas usan `../ui` y `../labels` (`CURRENCIES`, `todayISO`, `ACCOUNT_TYPES`).
- `UsdAveragePanel` y `NetWorthStrip` usan `labels.rateTypeLabel` y `ui`.
- `labels.js` mezcla constantes de cuentas (`ACCOUNT_TYPES`, `CURRENCIES`, `MOVEMENT_KIND_LABELS`, `RATE_TYPES`) con las de inversiones (tipos de activo, rentas, clases de asignación). **Hay que partirlo**, no moverlo entero.

🆕 Acoples adicionales detectados:
1. **`FxRateModal` (carga de cotizaciones CCL/Cripto) solo se usa dentro de `InvestmentsView`/`NetWorthPanel`.** `AccountsView` no lo importa. Si se borra `investments/`, **no queda UI para cargar `fx_rates`**, y `GET /api/accounts/net-worth` y `usd-stats` dependen de ellas. Debe moverse a Cuentas en la fase de desacople.
2. `DashboardView` navega desde `NetWorthStrip` a la pestaña `'investments'` (`onNavigateToTab('investments')`, línea 313). Debe apuntar a `'accounts'`.
3. `AccountCard` muestra `account.assets` (valor de posiciones) y el badge `include_in_portfolio`. Con Cuentas independiente esto se vuelve opcional.
4. `viewModes.js` lista `'investments'` con la etiqueta "Patrimonio & Inversiones" (modo Pro).

### 1.2 Backend

`server/routes/accounts.js` importa:
- `services/portfolio.js`: `toBase`, `conversionRate`, `computeUsdAverage` → son **FX/dólar promedio**, lógica de Cuentas. ✅
- `services/portfolioQueries.js`: `RATE_TYPES`, `getUsdtUsdRate`, `resolveRateType`, `getLatestRate`, `getLatestRates`, `getAccount`, `getActiveAccount` → **todo esto es de Cuentas/FX**, solo vive ahí por historia. Y `loadPositions` → el único acople real con inversiones. ✅

Uso concreto de `loadPositions` en Cuentas: **solo** `GET /api/accounts/net-worth` (línea 558) suma el valor de posiciones abiertas por cuenta en `assets` y en `total_base`. ⚠️ El borrador dice "los totales de cada cuenta"; precisión: `GET /api/accounts` (lista) **no** usa posiciones, solo `net-worth` (que es lo que consume `AccountsView` y `NetWorthStrip`).

`asset_yields` (exclusión de ingresos espejo). ⚠️ **El borrador lo ubica en `accounts.js`, pero es más amplio**:

| Archivo | Uso | Impacto si se borra la tabla |
|---|---|---|
| `server/utils/ledger.js` (`TX_IMPACT_SQL`, línea 14) | Excluye ingresos espejo en `getBalances` y `getAllBalances` | **Rompe saldos de todas las cuentas, `getLiquidBalance` → `analytics.js` (Dashboard) y `/cuentas` del bot de Telegram** |
| `server/routes/accounts.js` (línea 74) | `GET /movements?include_transactions=1` | Rompe el historial de Cuentas |
| `server/services/portfolioQueries.js` (`getNetContributions`, línea 163) | Aportes netos de inversiones | Solo módulo viejo |

> [!WARNING]
> **`analytics.js` no se puede tocar (AGENTS.md §3)**, pero depende *indirectamente* de `asset_yields` vía `ledger.js → getLiquidBalance`. Por lo tanto, la tabla `asset_yields` **no se puede borrar** hasta que `ledger.js` deje de referenciarla. La fase de desacople debe cambiar `ledger.js` (permitido: no es `analytics.js`) para que la exclusión sea condicional o pase por un hook neutral.

Otros puntos:
- `DELETE /api/accounts/:id` solo chequea `account_movements` y `transactions`. ⚠️ **[cierre]** La versión anterior decía que con trades "la FK lo frena con 500 en vez de 409": **no es así en la práctica**. Todo trade viejo escribe siempre su fila en `account_movements` (`writeTradeMovement`, `investments.js` línea 53), así que la cuenta ya tiene movimientos y responde 409. Vale lo mismo para Cartera si cumple D4: si `cartera_trades` escribe ledger, el 409 actual alcanza. Solo haría falta un chequeo extra si se elige D4 (b).
- `settings.js`: `PATRIMONIO_TABLES` (línea 8, backup `version: '1.5'`) mezcla tablas de Cuentas e Inversiones en una sola lista. El restore borra y reinserta **toda** la lista si el backup trae `accounts` (línea 379).
- `server/scripts/seed_dev_db.js` borra y siembra tablas de inversiones (no se usa en producción, pero hay que actualizarlo o borrarlo en la limpieza).
- 🆕 **[cierre]** `server/services/telegramBot.js` importa `getAllBalances` de `ledger.js` (`/cuentas`): confirma que cambiar `TX_IMPACT_SQL` afecta también al bot.
- 🆕 **[cierre]** `portfolio.js` exporta también `toUsd` (lo usa `portfolio.test.js`); la propuesta de §1.4 no lo listaba. Se agrega.

### 1.2b Restricciones del esquema existente que condicionan el modelo 🆕 [cierre]

`account_movements` (`server/db.js` líneas 170-187) ya está en `main` y tiene dos `CHECK` que **no se pueden cambiar** (AGENTS §5):

| Columna | CHECK actual | Consecuencia para Cartera |
|---|---|---|
| `ref_type` | `NULL` o `'transfer'`, `'conversion'`, `'trade'`, `'yield'` | **`ref_type = 'cartera_trade'` (que proponía §4.3) falla con `CHECK constraint failed`.** Las opciones están en D18. |
| `kind` | incluye `'trade_buy'`, `'trade_sell'` | Se pueden reusar sin problema. |
| `currency` | `'ARS'`, `'USD'`, `'USDT'` | Un trade en un listing en EUR/GBP **no puede escribir ledger**. Condiciona D5. |

### 1.2c Tests que dependen del módulo viejo 🆕 [cierre]

AGENTS §10 prohíbe modificar o borrar tests para que pasen. Estos tests se ven afectados por el desacople (C0) y la limpieza (C8):

| Test | Depende de | Fase afectada |
|---|---|---|
| `server/routes/transactions.test.js` (líneas 6 y 77-80) | `getNetContributions` de `portfolioQueries.js` | C8, si se borra `getNetContributions` (§4.4 lo descartaba) |
| `server/services/portfolio.test.js` | `toUsd`, `toBase`, `conversionRate`, `computeUsdAverage` (se mueven a `fx.js` en C0); `replayPositions`, `valuate` (se mueven en C3); `validateAllocations`, `bucketize`, `compareAllocations`, `suggestRebalance`, `strategyOverlap` (se borran en C8 según D12) | C0, C3, C8 |

Mover o borrar código cubierto por tests implica tocar esos tests. El plan tiene que decirlo **explícitamente** por fase, con la regla escrita en AGENTS.md (ver D20); si no, el agente que ejecute la fase debería frenar.

### 1.2d Los tests escriben en la base real 🆕 [cierre]

`server/db.js` línea 22 fija `dbPath = data/finanzas.db` sin override por variable de entorno, y los tests (`transactions.test.js`, entre otros) llaman a `initDatabase()` e insertan y borran filas (cuentas y transacciones de prueba) sobre **esa** base. `npm test` corre hoy contra los datos personales de cada integrante. Los tests limpian lo que crean, pero si uno falla a mitad de camino puede dejar filas basura o, con un bug, borrar de más. Ver D19.

### 1.3 Contradicciones con documentación vigente (se reportan, no se corrigen)

1. **AGENTS.md §6** dice "Las transacciones son **siempre ARS**", pero el código y `PROJECT_INDEX.md` ya tienen `transactions.currency` (`'ARS'|'USD'`) y `ledger.js` agrupa por moneda. La regla está desactualizada.
2. **AGENTS.md §6** dice "saldos = movimientos + transacciones vinculadas **en ARS**"; el código suma ARS y USD.
3. `PROJECT_INDEX.md` §4.A no lista la pestaña `'accounts'` (sí existe en `App.jsx` línea 179, `Header.jsx` y `viewModes.js`).
4. **[cierre]** `PROJECT_INDEX.md` §4.A llama `'fixed_expenses'` a la pestaña; en `viewModes.js` el id es `'fixed-expenses'`.
5. **[cierre]** `PROJECT_INDEX.md` §3.H dice que `GET /api/accounts/movements?include_transactions=1` unifica transacciones "en ARS"; el código (`accounts.js` línea 27) incluye ARS **y** USD.
6. **[cierre]** `PROJECT_INDEX.md` §2 describe `account_movements` sin mencionar los `CHECK` de `ref_type` y `kind` (ver §1.2b); conviene documentarlos en C0 porque condicionan todo módulo futuro que escriba ledger.
7. **[2026-10-15]** En `origin/main` (merge `e0c28ed`, reordenamiento de cuentas) se agregó `display_order` **editando el `CREATE TABLE accounts`** (`INTEGER NOT NULL DEFAULT 0`) y además con `addColumnIfMissing('accounts', 'display_order', 'INTEGER DEFAULT 0')`. AGENTS §5 prohíbe editar un `CREATE TABLE` que ya está en `main`, y las dos definiciones difieren: en una base nueva la columna es `NOT NULL`, en una base existente admite `NULL`. Hoy no rompe nada (siempre se inserta con valor), pero se reporta. No lo corrige ninguna fase de Cartera.

### 1.4 Propuesta de reparto (para la fase de desacople)

| Destino | Contenido |
|---|---|
| `server/services/fx.js` (nuevo, puro) | `toUsd`, `toBase`, `conversionRate`, `computeUsdAverage` (movidos desde `portfolio.js`, que los re-exporta para no tocar `portfolio.test.js`; `fx.test.js` suma tests nuevos) |
| `server/services/accountQueries.js` (nuevo) | `RATE_TYPES`, `CONSOLIDATION_RATE_TYPES`, `getSetting`, `getUsdtUsdRate`, `resolveRateType`, `getLatestRate(s)`, `getAccount`, `getActiveAccount` |
| `server/utils/ledger.js` | Se queda en Cuentas. La exclusión de `asset_yields` se vuelve tolerante (si la tabla no existe, no se excluye nada) o se reemplaza por una columna neutral. Ver decisión D3. |
| `net-worth` | Valor de inversiones vía un **proveedor registrable** (`registerAssetValuationProvider`) que Cartera registra al cargar. Sin proveedor → `assets = 0`. Ver decisión D2. |
| `client/src/components/common/ui.jsx` | Primitivas de UI (movidas desde `investments/ui.jsx`; el viejo re-exporta o importa desde acá) |
| `client/src/components/accounts/` | `AccountCard`, `AccountSelect`, `NetWorthStrip`, `UsdAveragePanel`, `labels.js` (parte de cuentas) y `modals/` (Account, Adjustment, Transfer, Conversion, FxRate, PaymentMethodMapping) |

Criterio: **mover, no duplicar** en Cuentas; `investments/` (viejo) pasa a importar desde las nuevas rutas hasta que se borre.

---

## 2. Proveedores de API (acciones y ETFs de EE.UU.)

> [!IMPORTANT]
> Investigación hecha el 2026-10-14 con documentación oficial y búsquedas. Los proveedores cambian planes seguido. Lo marcado **"a verificar"** no se pudo confirmar en la doc oficial (páginas renderizadas con JS) y se valida en la **tarea de spike** de la fase de precios (script que llama cada endpoint con una key gratuita y anota qué responde). No se asume nada sin esa prueba.

### 2.1 Tabla comparativa (plan gratuito)

| Proveedor | Límite gratis | Búsqueda | ISIN | Precio | Fundamentales | Consenso / target | Earnings | Términos |
|---|---|---|---|---|---|---|---|---|
| **Finnhub** | 60 llamadas/min, sin tope diario publicado [F1] (no reconfirmado en la página oficial, ver §2.1b) | `/search` (acepta texto, ticker, ISIN, CUSIP) [F2] | `/stock/profile2` acepta `isin=` para consultar; el campo `isin` de la respuesta suele venir vacío en EE.UU. (a verificar) [F2] | `/quote` gratis (tiempo real US) [F1] | `/stock/metric?metric=all` gratis (P/E, márgenes, ROE/ROI, 52w…) [F1]; campos exactos a verificar | `/stock/recommendation` gratis (buy/hold/sell por mes). `/stock/price-target` **premium** [F1] | `/calendar/earnings` gratis, con historia limitada a ~1 mes [F1] | Gratis para uso **personal/no profesional** [F3] |
| **Financial Modeling Prep** | **250 llamadas/día**, solo EE.UU., EOD [P1] | `search-symbol`, `search-name` (gratis) [P2] | `profile` trae `isin`/`cusip` (a verificar en free); `search-isin` posiblemente pago [P2] | `quote` (a verificar en free) | Estados contables gratis; `ratios-ttm`, `key-metrics-ttm` posiblemente pagos (a verificar). La página de precios lista "Annual Fundamentals and Ratios" recién desde Starter (USD 19-29/mes) y "Corporate Calendars" desde Premium [P1] | `price-target-consensus`, `grades-consensus` posiblemente pagos (a verificar) | `earnings-calendar` desde Premium según pricing [P1] | Planes separados "Personal" y "Commercial" [P1] |
| **OpenFIGI** | Sin key: 25 req/min, 10 jobs/req. Con key gratis: 25 req/6 s, 100 jobs/req [O1] | `/v3/search` y `/v3/filter` por texto | Mapea **ISIN → FIGI/ticker/bolsa** (`idType: ID_ISIN`). La respuesta **no** trae ISIN, así que no sirve para ticker → ISIN [O1] | No | No | No | No | Gratis, sin datos de mercado |
| **Alpha Vantage** | **25 llamadas/día** [A1] | `SYMBOL_SEARCH` | No | `GLOBAL_QUOTE` | `OVERVIEW`: `ForwardPE`, `PEGRatio`, `ProfitMargin`, `OperatingMarginTTM`, `ReturnOnEquityTTM`, `AnalystTargetPrice`, ratings… (1 llamada = todo) [A2] | `AnalystTargetPrice` y `AnalystRating*` en `OVERVIEW` [A2] | `EARNINGS_CALENDAR` (CSV, 1 llamada para todo el mercado a 3 meses) [A2] | Gratis con key |
| **Twelve Data** | 800 créditos/día, 8/min [T1] | `symbol_search` | Parcial | `quote` (1 crédito) | `statistics`, estados: plan pago (Grow+) [T2] | Pago | Pago / limitado | Free "Basic" para prueba |
| **Yahoo Finance** | — | — | — | Endpoints internos no oficiales (`query1/2.finance.yahoo.com`) con cookie + *crumb*; se rompen seguido (401 "Invalid Crumb") [Y1] | Idem | Idem | Idem | **No hay API pública**; los términos de Yahoo prohíben acceso automatizado [Y2] |

### 2.1b Verificación de cierre [cierre]

Segunda pasada el 2026-10-14 sobre las fuentes citadas. Resultado:

| Afirmación | Resultado | Cómo se verificó |
|---|---|---|
| Alpha Vantage free = 25 llamadas/día | ✅ Confirmado: la página de soporte dice "25 API requests per day". No publica límite por minuto. | [A1] leída directo |
| Alpha Vantage `OVERVIEW` trae `ForwardPE`, `PEGRatio`, `AnalystTargetPrice`, `AnalystRating*` | ✅ Confirmado. Campos reales de la respuesta: `ForwardPE`, `TrailingPE`, `PEGRatio`, `ProfitMargin`, `OperatingMarginTTM`, `ReturnOnEquityTTM`, `ReturnOnAssetsTTM`, `GrossProfitTTM`, `RevenueTTM`, `AnalystTargetPrice`, `AnalystRatingStrongBuy`/`Buy`/`Hold`/`Sell`/`StrongSell`, `Sector`, `Industry`, `Exchange`, `Currency`, `Country`, `Description`, entre otros. **No trae** `ROIC`, `FCF yield`, `ISIN` ni margen bruto directo (sale de `GrossProfitTTM / RevenueTTM`). | [A3] respuesta pública con la key `demo` (símbolo IBM); no se envió ningún dato del usuario. Que la key `demo` responda no prueba que una key free responda igual: se confirma en el spike de C2. |
| Alpha Vantage `EARNINGS_CALENDAR` gratis | ⚠️ No verificado: la documentación es muy larga y no se pudo leer la sección. Queda para el spike. | — |
| OpenFIGI: sin key 25 req/min; con key 25 req/6 s y 100 jobs/req; la respuesta no trae ISIN | ✅ Confirmado. ⚠️ La propia doc es inconsistente en jobs/request sin key (dice 10 en un lugar y 5 en la tabla de límites): se asume **5**. Campos de respuesta: `figi`, `securityType`, `securityType2`, `marketSector`, `exchCode`, `ticker`, `name`, `shareClassFIGI`, `compositeFIGI`, `securityDescription`. | [O1] leída directo |
| Finnhub free = 60 llamadas/min, sin tope diario | ⚠️ **No confirmado en la página oficial** (renderiza con JS y no se pudo leer). Solo hay fuentes secundarias: un issue del cliente oficial que cita la doc [F4] y un comparador de precios [F5]. Se mantiene como **supuesto a validar en el spike**. | [F4], [F5] |
| Finnhub `/stock/price-target` premium; `/calendar/earnings` free | ⚠️ No reconfirmado en esta pasada (misma causa). Spike. | — |
| **[2026-10-15]** Términos de Finnhub, sección "API Limit and Access" (señalada por el usuario) | ✅ Leída en [F3]. Hay un tope de **30 llamadas por segundo** por encima del límite de cada plan, y la página habla de "all plan's limit", así que se asume que vale también para el gratuito (no lo nombra). Lo de "1 límite para datos fundamentales y 1 para datos de mercado" se refiere a combinar suscripciones pagas: no aplica. Los planes del sitio son de **uso personal** salvo que se diga otra cosa (sin uso comercial, ni siquiera interno de una empresa). **Impacto en el plan: ninguno.** Las fases llaman a Finnhub de a una consulta por vez (en serie), muy por debajo de 30/s; el límite que manda sigue siendo el del plan gratuito (60/min, a confirmar en el spike de C1). | [F3] |
| **[2026-10-15]** Finnhub `/search` y `/stock/profile2`: parámetros y campos | ✅ Confirmado en la especificación oficial [F6]: key como query param `token`; `/search` (`q`, `exchange`) → `count`, `result[{description, displaySymbol, symbol, type}]`; `/stock/profile2` (`symbol`/`isin`/`cusip`) → `country`, `currency` (de los balances), `exchange`, `name`, `ticker`, `ipo`, `marketCapitalization`, `shareOutstanding`, `logo`, `phone`, `weburl`, `finnhubIndustry`. **No trae ISIN, sector ni descripción.** La especificación no marca si son gratis o pagos (se confirma en el spike de C1). | [F6] |
| FMP free 250 llamadas/día; ratios y calendarios desde planes pagos | Sin cambios respecto de la primera pasada ([P1] leída directo entonces). | — |

Consecuencia para el modelo: `cartera_fundamentals.gross_margin` se calcula (no se lee) cuando la fuente es Alpha Vantage; `roic` y `fcf_yield` quedan sujetos a D7.

### 2.2 Lectura

- **Ninguno gratis cubre todo.** El cuello de botella es el **consenso / precio objetivo** y los **ratios forward (PE fwd, PEG)**: en Finnhub el target es premium; en FMP probablemente también; **Alpha Vantage `OVERVIEW` los trae juntos**, pero con 25 llamadas/día.
- Los fundamentales cambian poco: con snapshots cacheados y refresco **semanal en rotación**, 25 llamadas/día de Alpha Vantage alcanzan para ~25 activos/día → una cartera + watchlists de hasta ~100 activos se refresca entera en 4-5 días sin tocar el límite.
- **Precios** sí se piden al abrir la pestaña: Finnhub `/quote` a 60/min resuelve 50 activos en <1 min sin límite diario.
- **ISIN de acciones de EE.UU.** es el dato más difícil de conseguir gratis. Fuentes realistas: (1) el **reporte de IBKR** (trae ISIN por operación, ver §3), (2) FMP `profile` (a verificar en free), (3) carga manual. OpenFIGI sirve en la dirección contraria (ISIN → listings).

### 2.3 Recomendación

| Rol | Proveedor | Para qué | Justificación |
|---|---|---|---|
| **Principal** | **Finnhub** | Búsqueda al registrar, perfil (nombre, bolsa, moneda, industria, logo), **precio** al abrir, métricas básicas, recomendaciones de analistas, **calendario de earnings** | Único con límite por minuto y **sin tope diario** [F1]; cubre 5 de las 7 necesidades en free |
| Secundario 1 | **Alpha Vantage** | **PE forward, PEG, precio objetivo** y márgenes vía `OVERVIEW`, en rotación semanal | Único que trae forward PE + PEG + target en una llamada gratis [A2]; el límite de 25/día se compensa con cache |
| Secundario 2 | **OpenFIGI** | FIGI estable y agrupación de listings por ISIN (cuando el ISIN viene de IBKR o carga manual) | Gratis, sin datos privados, límites holgados [O1] |
| Secundario 3 (opcional) | **FMP** | ISIN vía `profile` si la prueba confirma que es free | 1 llamada por alta de activo entra holgada en 250/día [P1] |
| Último recurso | **Yahoo** | Nada por defecto | Sin API oficial y términos en contra [Y2]. El borrador lo pone 3º en la cadena de precios: **propongo sacarlo** (ver D6) |
| Descartado | **Twelve Data** | — | Fundamentales y calendario pagos [T2]; precio ya cubierto por Finnhub |

Todos se llaman **desde el backend**, solo con **tickers/ISIN** como parámetro. Keys en `.env`: `FINNHUB_API_KEY`, `ALPHAVANTAGE_API_KEY`, `OPENFIGI_API_KEY` (opcional), `FMP_API_KEY` (opcional). Si falta una key, esa fuente se saltea con un aviso en la UI.

### 2.4 Fuentes

- [F1] Finnhub, pricing y docs: https://finnhub.io/pricing — https://finnhub.io/docs/api (rate limit 60/min; `/stock/price-target` premium; `/calendar/earnings` free con 1 mes de historia).
- [F2] Finnhub, `/stock/profile2` y `/search`: https://finnhub.io/docs/api/company-profile2 — https://finnhub.io/docs/api/symbol-search
- [F3] Finnhub, términos: https://finnhub.io/terms-of-service
- [P1] FMP, pricing (leído directo, Basic USD 0 "250 Calls / Day", "End of Day Historical Data", "Profile and Reference Data"; Starter: "Annual Fundamentals and Ratios", "US Coverage"; Premium: "Corporate Calendars"): https://site.financialmodelingprep.com/developer/docs/pricing
- [P2] FMP, docs stable (search-symbol, search-name, search-isin, profile): https://site.financialmodelingprep.com/developer/docs
- [O1] OpenFIGI, documentación de la API v3 (límites, `ID_ISIN`, campos de respuesta): https://www.openfigi.com/api/documentation
- [A1] Alpha Vantage, soporte/key gratuita ("25 requests per day"): https://www.alphavantage.co/support/#api-key — https://www.alphavantage.co/premium/
- [A2] Alpha Vantage, documentación (`OVERVIEW`, `EARNINGS_CALENDAR`, `SYMBOL_SEARCH`): https://www.alphavantage.co/documentation/
- [T1] Twelve Data, pricing (Basic: 800/día, 8/min): https://twelvedata.com/pricing
- [T2] Twelve Data, docs (`statistics` y fundamentales por plan): https://twelvedata.com/docs
- [A3] Alpha Vantage, respuesta de ejemplo de `OVERVIEW` con la key pública `demo`: https://www.alphavantage.co/query?function=OVERVIEW&symbol=IBM&apikey=demo (consultada el 2026-10-14).
- [F4] Issue del cliente oficial `finnhub-js` que cita el límite free de 60 llamadas/min de la doc: https://github.com/Finnhub-Stock-API/finnhub-js/issues/2 (fuente secundaria).
- [F5] Comparador de costos de APIs (secundario, no oficial): https://apicostcalc.com/finnhub.html
- [F6] Finnhub, especificación OpenAPI oficial: https://finnhub.io/static/swagger.json (consultada el 2026-10-15).
- [Y1] Issue de `yfinance` sobre 401 "Invalid Crumb": https://github.com/ranaroussi/yfinance/issues
- [Y2] Yahoo, términos de API: https://legal.yahoo.com/us/en/yahoo/terms/product-atos/apiforydn/index.html

---

## 3. Importador IBKR

### 3.1 Opciones

| | **Activity Flex Query** (archivo) | **Activity Statement CSV** (estándar) | **Flex Web Service** (automático) |
|---|---|---|---|
| Cómo se obtiene | Client Portal → Performance & Reports → Flex Queries → plantilla propia → Run → descargar CSV/XML [I1] | Client Portal → Statements → Activity → CSV | HTTP `SendRequest` (token + query id) → `referenceCode` → `GetStatement` [I2] |
| Columnas | **Elegidas por el usuario**; estables entre corridas [I1] | Fijas, multi-sección en un solo archivo (`Trades,Header,…` / `Trades,Data,…`) | Las de la plantilla Flex |
| ISIN en cada trade | **Sí** (campo `isin` seleccionable en la sección Trades) [I1] | **No**: hay que cruzar con la sección "Financial Instrument Information" por símbolo/conid [I3] | Sí |
| ID único de ejecución | `ibExecID`, `tradeID`, `transactionID` [I1] | No hay ID estable por fila | Sí |
| Comisión, moneda, fecha y hora | `ibCommission`, `ibCommissionCurrency`, `currency`, `dateTime`, `tradeDate` [I1] | Sí, pero en columnas de formato variable | Sí |
| Esfuerzo | Bajo: 1 plantilla, 1 parser | Alto: parser multi-sección y joins | Medio + **llamada saliente con token** del usuario |

### 3.2 Recomendación

**Activity Flex Query en formato CSV, subido a mano como archivo.** Motivos:
1. Trae **ISIN por trade** y un **ID de ejecución único**, que resuelven el mapeo y la idempotencia sin heurísticas.
2. Columnas fijas elegidas por nosotros → el plan puede documentar la plantilla exacta y el parser valida el encabezado.
3. CSV se parsea con `server/utils/csvParser.js` (ya existe). XML necesitaría una dependencia nueva.
4. No agrega llamadas salientes. Flex Web Service queda como **extensión opcional** (D9).

Plantilla propuesta (sección **Trades**, nivel de detalle **Execution**), columnas: `ClientAccountID`, `AssetClass`, `SubCategory`, `Symbol`, `Description`, `Conid`, `ISIN`, `FIGI` (si el selector lo ofrece; a verificar), `ListingExchange`, `Currency`, `TradeID`, `IBExecID`, `TransactionType`, `DateTime`, `TradeDate`, `Buy/Sell`, `Quantity`, `TradePrice`, `IBCommission`, `IBCommissionCurrency`, `NetCash`, `Multiplier`. Los nombres exactos de encabezado se validan con un export real antes de escribir la fase (tarea de spike con un archivo de ejemplo **anonimizado**, sin commitear datos reales).

### 3.3 Deduplicación (idempotencia)

- Clave natural: **`(source = 'ibkr', external_id = IBExecID)`** con `UNIQUE` en la tabla de trades. Reimportar el mismo archivo o uno con rango solapado no duplica.
- Fallback si una fila no trae `IBExecID`: hash SHA-256 de `ClientAccountID|Conid|DateTime|Buy/Sell|Quantity|TradePrice` (con `node:crypto`, sin dependencias).
- El import corre en **dos pasos** (como `import.js`): `preview` (parsea, marca `new` / `duplicate` / `unmapped` / `invalid`) y `confirm` (inserta solo `new` dentro de `withTransaction`, valida posiciones con replay; si alguna venta deja cantidad negativa → 400 y rollback).
- Se guarda un registro del lote (`ibkr_import_batches`: fecha, nombre de archivo, filas nuevas/duplicadas) para auditar y poder **deshacer un lote** (borra sus trades por `batch_id`).

### 3.4 Mapeo símbolo → activo del catálogo

Orden de resolución por fila:
1. `ISIN` + `ListingExchange` → listing exacto.
2. `ISIN` solo → activo del catálogo (si tiene un único listing en esa moneda, se usa ese).
3. `Conid` guardado en el listing (`ibkr_conid`) → listing.
4. Sin match → fila `unmapped`. En el preview aparece "Registrar activo", que abre el buscador **prellenado con el ISIN** (Finnhub `/search` acepta ISIN [F2]; OpenFIGI `ID_ISIN` da ticker y bolsa [O1]).
- **No hay alta automática silenciosa** (ver D8): el usuario confirma cada activo nuevo una vez y después el mapeo queda guardado (`ibkr_conid`).

Detalles de datos:
- `Quantity` viene con signo (ventas negativas). Se guarda en valor absoluto como **string** normalizado con `normalizeQty`, y `trade_type` sale de `Buy/Sell`.
- `IBCommission` viene negativa → `fee = abs(...)` en `IBCommissionCurrency`. Si difiere de la moneda del trade, se registra el aviso (no se convierte en silencio).
- `DateTime` se guarda en `date` (YYYY-MM-DD) + `time` (HH:MM:SS) en hora de **Nueva York** como viene, y la UI la muestra en hora de Buenos Aires.
- Filas `TransactionType` distintas de ejecuciones normales (correcciones, cancelaciones) se marcan `invalid` con motivo hasta tener casos reales.
- Dividendos y retenciones (sección **Cash Transactions**) quedan **fuera del alcance inicial** (D10).

### 3.5 Fuentes

- [I1] IBKR Guides, Activity Flex Query (secciones y campos de Trades: ISIN, Conid, TradeID, IBExecID, IBCommission, DateTime…): https://www.ibkrguides.com/orgportal/performanceandstatements/activityflex.htm
- [I2] IBKR Campus, Flex Web Service (SendRequest / GetStatement con token y query id): https://www.interactivebrokers.com/campus/ibkr-api-page/flex-web-service/
- [I3] IBKR Guides, Activity Statement (sección "Financial Instrument Information" con Security ID): https://www.ibkrguides.com/orgportal/performanceandstatements/activity.htm

---

## 4. Modelo de datos de Cartera (propuesta)

Principios:
- Tablas nuevas con prefijo **`cartera_`**, para convivir con las viejas (`investment_assets`, `asset_trades`…) mientras el módulo viejo siga vivo.
- Se respetan las reglas de AGENTS.md: cantidades `TEXT` + big.js; montos `REAL` + `roundMoney`; posiciones, PPP y P&L **nunca se guardan** (replay); escrituras multi-tabla con `withTransaction`; **sin seeds** en `db.js`.
- Separar **tipo técnico** (`asset_class`, fijo, lo usa la lógica) de **categoría** (editable por el usuario). Así se cumple "categoría editable" sin sembrar categorías por defecto.

### 4.1 Diagrama

```mermaid
erDiagram
  cartera_categories ||--o{ cartera_assets : "category_id (SET NULL)"
  cartera_assets ||--|{ cartera_listings : "asset_id (CASCADE)"
  cartera_assets ||--o{ cartera_watchlist_items : ""
  cartera_watchlists ||--o{ cartera_watchlist_items : ""
  cartera_listings ||--o{ cartera_trades : "listing_id (RESTRICT)"
  accounts ||--o{ cartera_trades : "account_id (RESTRICT)"
  cartera_import_batches ||--o{ cartera_trades : "batch_id (SET NULL)"
  cartera_listings ||--o{ cartera_prices : ""
  cartera_assets ||--o{ cartera_fundamentals : ""
  cartera_assets ||--o{ cartera_llm_suggestions : ""
  cartera_assets ||--o{ cartera_events : "asset_id (nullable)"
```

### 4.2 Tablas

| Tabla | Columnas | Notas |
|---|---|---|
| `cartera_categories` | `id`, `name` (UNIQUE NOCASE), `color`, `sort_order`, `created_at` | Las crea el usuario. Sin seeds. |
| `cartera_assets` | `id`, `name`, `asset_class` CHECK(`'stock'`,`'etf'`,`'crypto'`,`'cedear'`,`'bond'`,`'fund'`,`'other'`), `category_id` FK, `isin` (UNIQUE, nullable), `share_class_figi` (nullable), `country`, `sector`, `industry`, `description`, `logo_url`, `my_call` CHECK(`'BUY'`,`'HOLD'`,`'HOLD_ROTATE'`,`'SELL'`) nullable, `my_thesis` TEXT, `my_call_updated_at`, `is_active`, `notes`, `created_at`, `updated_at` | **El instrumento**, una sola vez. `HOLD_ROTATE` se muestra como "HOLD → ROTAR". El call propio vive acá; el de la LLM, aparte. |
| `cartera_listings` | `id`, `asset_id` FK CASCADE, `ticker`, `exchange` (código MIC o del proveedor), `currency` (ver D5: si no es ARS/USD/USDT, sus trades no pueden escribir ledger), `figi` (nullable), `provider_symbol` (símbolo para Finnhub/AV si difiere), `ibkr_conid` (nullable, UNIQUE), `is_primary` (0/1), `price_ratio` TEXT default `'1'`, `created_at`, UNIQUE(`ticker`, `exchange`) | **Dónde cotiza.** Los listings del mismo ISIN cuelgan del mismo activo. `price_ratio` (string) deja preparado el ratio de CEDEARs sin rehacer el modelo. |
| `cartera_watchlists` | `id`, `name` (UNIQUE NOCASE), `sort_order`, `created_at` | "Considerables", "En el radar"… las crea el usuario. |
| `cartera_watchlist_items` | `watchlist_id` FK CASCADE, `asset_id` FK CASCADE, `note`, `added_at`, PK(`watchlist_id`, `asset_id`) | N a N. Solo activos ya registrados. |
| `cartera_trades` | `id`, `listing_id` FK RESTRICT, `account_id` FK `accounts` RESTRICT, `trade_type` CHECK(`'buy'`,`'sell'`), `quantity` TEXT, `price` REAL, `fee` REAL, `fee_currency`, `date`, `time` (nullable), `source` CHECK(`'manual'`,`'ibkr'`,`'legacy'`), `external_id` (nullable), `batch_id` FK SET NULL, `notes`, `created_at`, UNIQUE(`source`, `external_id`) | El broker es una **cuenta de Cuentas** (`type IN ('broker','exchange')`). `legacy` = migrado de `asset_trades`. |
| `cartera_import_batches` | `id`, `source` CHECK(`'ibkr'`), `file_name`, `rows_total`, `rows_new`, `rows_duplicate`, `rows_skipped`, `created_at` | Auditoría y "deshacer lote". |
| `cartera_prices` | `listing_id` FK CASCADE, `source` (`'finnhub'`, `'alphavantage'`, `'manual'`, …), `price` REAL, `currency`, `as_of` (ISO datetime del dato), `fetched_at`, PK(`listing_id`, `source`) | **Último precio por fuente** (upsert). La UI muestra fuente y antigüedad ("Finnhub, hace 2 min"). Sin historial por ahora. |
| `cartera_fundamentals` | `id`, `asset_id` FK CASCADE, `source`, `fetched_at`, `pe_forward`, `peg`, `roe`, `roic`, `gross_margin`, `operating_margin`, `net_margin`, `fcf_yield`, `analyst_target`, `target_currency`, `rec_strong_buy`, `rec_buy`, `rec_hold`, `rec_sell`, `rec_strong_sell`, `raw_json` | **Snapshots con fecha** (una fila por consulta). Todas las métricas nullable: cada fuente llena lo que tiene. Se lee el último por campo. |
| `cartera_events` | `id`, `event_type` CHECK(`'earnings'`,`'fed'`,`'custom'`), `asset_id` FK CASCADE nullable, `title`, `event_date`, `event_time_utc` (nullable), `time_hint` CHECK(`'bmo'`,`'amc'`,`'dmh'`) nullable, `source` (`'finnhub'`, `'alphavantage'`, `'manual'`), `external_key` UNIQUE nullable, `created_at` | Calendario. Horas en UTC; la UI convierte a Buenos Aires. |
| `cartera_llm_suggestions` | `id`, `asset_id` FK CASCADE, `suggested_call` (mismo CHECK que `my_call`), `summary`, `rationale`, `input_json`, `provider`, `model`, `prompt_version`, `status` CHECK(`'pending'`,`'accepted'`,`'edited'`,`'dismissed'`), `decided_at`, `created_at` | Separado del call propio. `input_json` guarda exactamente lo que se envió (auditoría de privacidad). |

Settings nuevas (tabla `settings`, sin seed; se leen con default): `cartera_price_ttl_minutes` (15), `cartera_fundamentals_ttl_days` (7), `cartera_alphavantage_daily_budget` (25).

### 4.3 Reglas derivadas

- **Valor de mercado** de una posición = `quantity × último precio del listing` (fuente más fresca según la cadena de D6). Si no hay precio → se valúa a costo y se marca `price_missing`.
- **Posiciones** = replay por (`listing_id`, `account_id`), orden `date`, `time`, `id`. Vender más de lo que se tiene **bloquea** (400).
- **Ledger:** cada trade escribe en `account_movements` (compra: −(qty×precio+fee); venta: +(qty×precio−fee)), con `kind = 'trade_buy' | 'trade_sell'`, como hace el módulo viejo. Así el cash del broker en Cuentas queda bien (ver D4). ⚠️ **[cierre]** La versión anterior proponía `ref_type = 'cartera_trade'`, pero **el `CHECK` de `ref_type` lo rechaza** (§1.2b). El `ref_type` a usar y cómo evitar el choque de `ref_id` con `asset_trades` mientras conviven se decide en **D18**.
- **Valuación para Cuentas:** Cartera registra su proveedor en `net-worth` (ver §1.4) devolviendo `{ [account_id]: { USD: valor } }`.
- **Privacidad de salida:** los servicios de API reciben solo `ticker`/`isin`/`provider_symbol`. Nunca `quantity`, `price` de compra, cuentas ni montos.

### 4.4 Qué se conserva del módulo viejo y qué se rediseña

| Pieza vieja | Destino | Cómo |
|---|---|---|
| Historial `asset_trades` | ~~Se conserva~~ **[2026-10-15] No se migra: está vacío en las dos bases (ver §6.1, D18).** Antes: se conserva → `cartera_trades` (`source = 'legacy'`, `external_id = 'asset_trades:<id>'`) | Migración explícita con preview y confirmación (no automática al arrancar). Idempotente por el UNIQUE. ⚠️ **[cierre]** Ya no se re-etiquetan sus `account_movements` (el `CHECK` lo impide, §1.2b): qué pasa con ellos depende de D18. |
| `investment_assets` (stock/cedear/etf/crypto) | ~~→ `cartera_assets` + `cartera_listings`~~ **No se migra (vacío).** | Agrupa por `isin` cuando existe; si no, un activo por ticker. |
| `investment_assets` tipo `bond`/`fci`/`plazo_fijo`/`other` | **No migra** (vacío; D11 queda sin efecto) | No encajan en precios por API. Ver D11. |
| `replayPositions`, `tradeCashAmount`, `valuate` (`portfolio.js`) | **Se reutiliza la lógica** | Se **mueven** a `server/services/positions.js` (puro); `price_divisor` → `price_ratio` (string). `plazo_fijo` sale del `valuate` nuevo. |
| `utils/decimal.js`, `ledger.js`, `validation.js` | Se reutilizan tal cual | Compartidos. |
| `asset_yields` (rentas) | **No se rediseña ahora** | Queda la tabla (vacía o con datos) hasta la limpieza; ver D3 y D10. |
| Estrategias, rebalanceo, overlap | **Se descartan** en la limpieza | Ver D12. |
| `getNetContributions`, `/summary` | Se descartan | Cartera calcula aportes cuando haga falta, desde el ledger. ⚠️ **[cierre]** `transactions.test.js` usa `getNetContributions` (§1.2c): borrarla exige tocar ese test (D20) o conservar la función. |
| UI de `investments/` | Se rehace de cero | Solo se reutilizan primitivas de `common/ui.jsx`. |

---

## 5. Decisiones abiertas (con recomendación)

| # | Decisión | Opciones | Recomendación | Pros / contras |
|---|---|---|---|---|
| **D1** | ¿El broker de Cartera es una cuenta de Cuentas? | (a) `cartera_trades.account_id` → `accounts` (b) tabla `cartera_brokers` propia | **(a)** | + Cash, transferencias y FX ya existen en Cuentas; + IBKR aparece en patrimonio. − Cartera depende de Cuentas (aceptable: Cuentas es la base, no al revés). |
| **D2** | ¿Cómo suma `net-worth` el valor de inversiones sin que Cuentas importe Cartera? | (a) registro de proveedor (`registerAssetValuationProvider`) (b) Cuentas lee tablas `cartera_*` directo (c) quitar activos de `net-worth` | **(a)** | + Cuentas anda sin Cartera (proveedor ausente → 0); + un solo punto de vínculo. − Un poco más de código que (b). |
| **D3** | Exclusión de `asset_yields` en `ledger.js` | (a) dejar la tabla vacía para siempre (b) consultar si la tabla existe y omitir la exclusión (c) columna neutral `transactions.excluded_from_balance` | **(b)** en desacople; evaluar (c) si vuelven las rentas | (a) cero riesgo pero deja basura. (b) simple, permite borrar la tabla después. (c) más limpio pero cambia esquema de `transactions`. |
| **D4** | ¿Los trades mueven el ledger de la cuenta broker? | (a) sí, `ref_type = 'cartera_trade'` (b) no, Cartera solo lleva posiciones | **(a)** | + "Cash" del resumen = saldo real de la cuenta IBKR; + consistente con lo viejo. − Hay que registrar depósitos/retiros en Cuentas o el cash da negativo (solo avisa, no bloquea). |
| **D5** | Monedas en Cartera | (a) solo `ARS/USD/USDT` con CHECK (b) sin CHECK en `cartera_listings.currency`, validar en código contra `CARTERA_CURRENCIES` | **(b)**, arrancando con `['USD','ARS','USDT']` | Desvío justificado de "Monedas: solo ARS/USD/USDT": un CHECK no se puede cambiar después (AGENTS §5) y ETFs UCITS cotizan en EUR/GBP. El ledger sigue limitado a ARS/USD/USDT. Consolidación a ARS con `fx_rates` (CCL) ya existente. ⚠️ **[cierre]** Como `account_movements.currency` tiene `CHECK('ARS','USD','USDT')` (§1.2b), mientras `CARTERA_CURRENCIES` no incluya otra moneda **no se aceptan trades** en listings de otra moneda (400). Sumar EUR/GBP más adelante exige decidir cómo impacta el cash (no hay ledger en EUR) y no tiene CHECK que lo frene en `cartera_listings`. |
| **D6** | Cadena de fuentes de precio | (a) broker → proveedor → Yahoo (borrador) (b) Finnhub → Alpha Vantage `GLOBAL_QUOTE` → manual | **(b)** | IBKR requiere Client Portal Gateway/TWS (el borrador ya lo descarta si complica). Yahoo: sin API oficial y términos en contra [Y2]; se deja afuera por defecto. Binance (crypto) se suma cuando entre crypto. |
| **D7** | ROIC y FCF yield | (a) calcular desde estados contables (más llamadas) (b) mostrar ROE en lugar de ROIC y omitir FCF yield (c) carga manual | ~~(b)~~ → **(a)**, revisado el 2026-10-15 (ver §6.2) | Ningún endpoint gratis verificado trae ROIC/FCF yield listos (confirmado para `OVERVIEW` en §2.1b), pero **se pueden calcular** con los estados contables de Alpha Vantage, que cambian una vez por trimestre. |
| **D8** | Activos no registrados en el import IBKR | (a) alta automática (b) bloquear la fila hasta que el usuario lo registre (con buscador prellenado) | **(b)** | + El catálogo queda limpio y con categoría; − un clic extra por activo nuevo, una sola vez. |
| **D9** | Flex Web Service (descarga automática) | (a) sí, en la fase IBKR (b) más adelante, opcional | **(b)** | Requiere guardar un token de IBKR y una llamada saliente que **baja datos personales**: cambia el perfil de privacidad. Primero archivo manual. |
| **D10** | Dividendos y retenciones (IBKR Cash Transactions) | (a) en la fase IBKR (b) fase futura | **(b)** | Mantiene el alcance acotado; `asset_yields` vieja no se migra hasta decidir. |
| **D11** | Activos viejos `bond`/`fci`/`plazo_fijo` | (a) migrarlos como `other` con precio manual (b) no migrarlos y dejar export en el backup | **(a)** si hay datos reales; si no hay, (b) | Revisar en la base de cada uno antes de la limpieza (sin leer montos en logs). |
| **D12** | Estrategias y rebalanceo | (a) descartar (b) reubicar en Cartera más adelante | **(a)** | El borrador no las pide en Cartera; se pueden rehacer sobre watchlists después. Sus tablas se exportan en el backup antes de borrar. |
| **D13** | Proveedor de LLM para calls | (a) Gemini (ya configurado en `settings`/`.env`) (b) otro | **(a)** como default, con interfaz `llmProvider` para cambiarlo | + Cero dependencias nuevas (`@google/genai` ya está). Se valida con salida JSON estructurada; se decide el detalle en esa fase. |
| **D14** | "HOLD → ROTAR" de la LLM | (a) solo si se le pasa la watchlist como candidatas (b) la LLM no puede sugerirlo | **(a)** con candidatas = métricas públicas de la watchlist; **sin** pesos de cartera salvo opt-in | Respeta la privacidad del borrador (§4.5b). |
| **D15** | Refresco al abrir la pestaña | (a) todo (b) precios al abrir (TTL 15 min); fundamentales en rotación con presupuesto diario; botón "Actualizar" manual | **(b)** | Entra en los límites gratis verificados (Finnhub 60/min, AV 25/día). |
| **D16** | Reuniones de la Fed | (a) carga manual anual (b) API | ~~(a)~~ → **(b) con (a) de respaldo**, ver §6.3 | No se identificó API gratuita oficial para el calendario FOMC; la Fed publica las fechas en una página HTML de federalreserve.gov. |
| **D17** | Contradicciones de AGENTS.md y PROJECT_INDEX (§1.3) | (a) corregir AGENTS.md y PROJECT_INDEX en C0 (b) dejar | **(a)** | Lo decide el usuario; no se toca sin OK. |
| **D18** 🆕 | `ref_type` de los movimientos de `cartera_trades`, dado el `CHECK` de §1.2b | (a) reusar `ref_type = 'trade'`: la migración legacy de C3 **conserva los ids** (`cartera_trades.id = asset_trades.id`), los movimientos viejos quedan válidos sin tocarlos, y desde C3 el alta/edición/borrado de trades del módulo viejo queda **deshabilitado** (solo lectura) para que no nazcan ids nuevos en `asset_trades` que choquen (b) Cartera no escribe ledger hasta C8 (D4 (b) transitorio) (c) recrear `account_movements` con un `CHECK` ampliado (copia de tabla, plan propio) (d) `ref_type` NULL + columna nueva `cartera_trade_id` | **(a)** | (a) cero cambios de esquema en Cuentas y migración más simple (no hay re-etiquetado); − cambia el comportamiento del módulo viejo, cosa que C3 tiene que autorizar explícitamente (AGENTS §3), y la migración pasa a ser obligatoria antes de cargar trades nuevos. (b) evita el choque pero deja el cash de IBKR mal durante varias fases. (c) toca la tabla central del ledger con datos reales: alto riesgo. (d) **descartada**: con `ref_type` NULL, `DELETE /api/accounts/movements/:id` (línea 127) deja borrar a mano el movimiento de un trade y descuadra. |
| **D19** 🆕 | Tests sobre la base real (§1.2d) | (a) en C0, `db.js` acepta una ruta por variable de entorno (p. ej. `FINANZAS_DB_PATH`) y `npm test` usa una base temporal (b) dejarlo y exigir backup antes de cada `npm test` | **(a)** | + Los agentes corren `npm test` muchas veces por fase: hoy cada corrida escribe en datos reales. − Toca `db.js` y `package.json`; `package.json` hoy tiene cambios sin commitear ajenos a este plan, así que C0 tiene que arrancar con eso resuelto. Si se elige (b), el `00_FLUJO_DE_TRABAJO.md` de cartera lo pone como paso obligatorio. |
| **D20** 🆕 | Mover o borrar código con tests (§1.2c) | (a) excepción escrita en AGENTS.md: un test se puede **mover** de archivo sin cambiar sus aserciones cuando la función que prueba se mueve, y **borrar** solo si su función se borra en una fase que lo autoriza por nombre (b) no tocar tests nunca: conservar las funciones viejas (o un re-export) aunque nadie más las use | **(a)** | (a) permite limpiar de verdad y deja el criterio auditable (el plan lista cada test movido/borrado). (b) deja código muerto (`getNetContributions`, estrategias) para siempre. Con (a), `getNetContributions` igual puede quedarse si se prefiere no tocar `transactions.test.js`. |

### 5.1 Orden de fases propuesto (para el Paso 2)

| Fase | Nombre | Depende de |
|---|---|---|
| C0 | Desacople de Cuentas (+ cambios a AGENTS.md; + base temporal para tests si D19 (a)) | — |
| C1 | Catálogo + buscador (categorías, activos, listings, watchlists) | C0 |
| C2 | Precios y fundamentales (spike de proveedores + servicio + cache) | C1 |
| C3 | Posiciones y trades (migración legacy primero, después alta manual; ver D18) | C1 (C2 para valuar) |
| C4 | Importador IBKR | C3 |
| C5 | APIs, DCF y Auditoría LLM | C2 |
| C6 | Vistas (resumen, tabla, watchlists) | C2, C3 |
| C7 | Calendario | C2 |
| C8 | Limpieza del módulo viejo (backup + confirmación) | C3 migrado y validado |

> [!NOTE]
> Cambio respecto del borrador: "Elegir proveedor de API" deja de ser una fase y pasa a ser la **tarea de spike inicial de C2**, porque la investigación ya acotó la elección y lo que falta es la prueba real con keys.


---

## 6. Respuestas del usuario (2026-10-15)

### 6.1 Estado de cada decisión

| Estado | Decisiones |
|---|---|
| ✅ **Aprobada la recomendación** | D1, D2, D3, D4, D5, D6, D8, D9, D10, D11, D12, D13, D14, D15 |
| ✅ **Aprobada con la recomendación revisada** | D7 → (a) calcular ROIC y FCF yield (§6.2). D16 → (b) leer la página oficial de la Fed, con carga manual de respaldo (§6.3). |
| ✅ **Respondidas al escribir C0** (2026-10-15) | D17 → (a) corregir AGENTS.md y PROJECT_INDEX en C0. D19 → (a) base temporal para `npm test`. |
| ✅ **Respondidas al escribir C3** (2026-10-15) | D18 → (a) reusar `ref_type = 'trade'` con el módulo viejo en **solo lectura** de operaciones desde C3. **Sin migración**: ninguno de los dos integrantes tiene datos en el módulo viejo (en la base del usuario se contaron 0 operaciones, 0 activos, 0 rentas y 0 estrategias, sin leer montos; el compañero confirmó que tampoco tiene). Como no hay operaciones viejas, los `ref_id` de `cartera_trades` no pueden chocar. Esto vuelve **innecesarias** la migración de §4.4 y D11. |
| ✅ **Respondidas al escribir C8** (2026-10-15) | D20 → (a) los tests de funciones que se quedan se **mueven** tal cual al archivo nuevo de su función; se **borran** solo los tests del código que se borra, listados por nombre en C8, con la excepción escrita en AGENTS.md. **D21 (nueva) · Tablas del módulo viejo:** no se borran; se **renombran con el sufijo `_old`** (`investment_assets_old`, `asset_trades_old`, `asset_yields_old`, `investment_strategies_old`, `strategy_allocations_old`) y dejan de entrar en el backup. |

> [!IMPORTANT]
> Las diferidas **bloquean la escritura** de su fase: el archivo de C0 no se cierra sin D17, D19 y D20 respondidas, y el de C3 no se cierra sin D18. Se presentan en ese momento con ejemplos concretos.

### 6.2 D7 revisada: ROIC y FCF yield

Qué son:
- **ROIC** (*return on invested capital*): cuánto gana la empresa por cada dólar invertido en el negocio (deuda + patrimonio, menos caja). Fórmula usual: `EBIT × (1 − tasa impositiva) / (deuda + patrimonio − caja)`. Es la métrica central del marco "capital-light, ROIC alto" del dashboard de referencia.
- **FCF yield** (*free cash flow yield*): el flujo de caja libre anual dividido por la capitalización de mercado. Fórmula: `(flujo operativo − capex), últimos 4 trimestres / market cap`. Indica cuánta caja "real" genera la empresa respecto de lo que se paga por ella.

Por qué se había recomendado no mostrarlos: ninguna API gratuita verificada los entrega **ya calculados**. Revisión: sí se pueden **calcular** con datos gratuitos de Alpha Vantage, verificados con la key pública `demo` el 2026-10-15 [A4]:

| Métrica | Datos | Endpoint | Verificado |
|---|---|---|---|
| FCF yield | `operatingCashflow`, `capitalExpenditures` (4 trimestres) + `MarketCapitalization` | `CASH_FLOW` + `OVERVIEW` | ✅ los tres campos existen |
| ROIC | `ebit`, `incomeBeforeTax`, `incomeTaxExpense` + deuda, patrimonio y caja | `INCOME_STATEMENT` + `BALANCE_SHEET` | ✅ `INCOME_STATEMENT`. ⚠️ `BALANCE_SHEET` **no se pudo verificar**: la key `demo` devolvió solo un mensaje `Information` (probable límite de la demo). Spike de C2. |

Costo en llamadas: los estados contables cambian **una vez por trimestre**, así que se piden después de cada balance (3 llamadas por activo por trimestre). Para 100 activos: ~300 llamadas por trimestre ≈ 3,3 por día, más ~14 por día de la rotación semanal de `OVERVIEW` (D15) ≈ **17-18 de las 25 diarias**. Entra, pero con poco margen; con más de ~130 activos ya no. Si no entra, se prioriza por posiciones abiertas y después watchlists.

Impacto en el modelo: `cartera_fundamentals.roic` y `fcf_yield` **se mantienen**, se calculan en el backend (servicio puro, testeable) y se guarda la fecha del último trimestre usado. Si falta algún dato, la métrica queda `null` y la UI muestra "—" (no se inventa).

Fuente: [A4] Alpha Vantage, respuestas de ejemplo con key `demo`: https://www.alphavantage.co/query?function=CASH_FLOW&symbol=IBM&apikey=demo — https://www.alphavantage.co/query?function=INCOME_STATEMENT&symbol=IBM&apikey=demo — https://www.alphavantage.co/query?function=BALANCE_SHEET&symbol=IBM&apikey=demo (consultadas el 2026-10-15).

### 6.3 D16 revisada: reuniones de la Fed

Lo verificado el 2026-10-15:
- La Fed **no publica una API ni un archivo de calendario** (JSON, ICS) para las reuniones del FOMC. La página oficial [D16-1] es HTML; solo ofrece RSS y email genéricos, sin indicar que incluyan el calendario.
- Son **8 reuniones por año** y la página ya muestra 2026 y 2027 (2027 como tentativo).
- Hay alternativas de terceros: un feed ICS gratuito no oficial [D16-2] y un scraper pago [D16-3].
- Finnhub tiene un calendario económico, pero no se verificó si es gratis ni si incluye el FOMC.

Opciones:

| Opción | Cómo | Pros | Contras |
|---|---|---|---|
| (a) Carga manual | El usuario carga 8 fechas por año en un formulario | Cero dependencias y cero llamadas | Hay que acordarse una vez al año (~5 min) |
| (b) Leer la página oficial | Botón "Traer fechas de la Fed": el backend descarga `fomccalendars.htm` y extrae las fechas; el usuario confirma antes de guardar | Fuente oficial; no envía ningún dato del usuario | Si la Fed cambia el HTML, se rompe (queda la carga manual como respaldo); suma `federalreserve.gov` a las salidas permitidas en AGENTS.md |
| (c) Feed ICS de terceros | Importar el `.ics` no oficial | Formato estándar | Fuente no oficial, puede desaparecer |

**Recomendación: (b) con (a) como respaldo.** Es una sola llamada por año, a un sitio oficial, sin datos personales, y si falla se cargan a mano.

Fuentes:
- [D16-1] Federal Reserve, "Meeting calendars, statements, and minutes": https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
- [D16-2] SmartCalendars, feed ICS no oficial: https://smartcalendars.ai/en/feeds/fed-fomc-meeting-calendar
- [D16-3] Apify, "Fed Calendar" (pago): https://apify.com/yadroo/fed-fomc-calendar

# C5 · Pipeline Multi-Feeder de Datos (SEC EDGAR / Yahoo / Finnhub), Motor DCF por Industria y Auditoría LLM (3 Pasadas)

**Branch:** `feat/cartera-c5-llm`  
**Tamaño:** XL (5 Bloques Cohesivos `B1..B5`)  
**Metodología:** `/atomic` v6 Lean (Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2)  
**Objetivo:** Implementar el ecosistema completo **Quantamental de 3 Pasadas (Nivel 1: Activo Micro)** sobre una infraestructura de datos de mercado y estados contables auditados de alta resiliencia y cero cuellos de botella:

1. **Bloque 1 (`B1`) — Pipeline Multi-Feeder de Precios y Fundamentales (`SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md`):**
   - **Precios en vivo con Doble Feeder (`Primary -> Secondary`) y Sufijos Internacionales:** Ruteo automático de `refreshPrices` para activos globales (LSE, XETRA, SIX, Euronext, TSX, B3, BCBA/BYMA) resolviendo sus sufijos canónicos (`.L`, `.DE`, `.SW`, `.PA`, `.AS`, `.TO`, `.SA`, `.BA`, etc.) en Yahoo Finance, con *fallback* inmediato e intra-corrida de Finnhub a Yahoo Finance para activos US y de Binance a Yahoo Finance para criptomonedas, sin requerir `force=true` ni agotar el cupo de Alpha Vantage.
   - **Estados Contables Oficiales Auditados vía SEC EDGAR XBRL API (`data.sec.gov`):** Conexión directa a la API pública de la SEC (gratuita, hasta 10 req/s, sin bloqueos de tickers) para extraer el historial de hasta 20 trimestres (5 años) de balances, estados de resultados y flujos de fondos bajo normas US-GAAP e IFRS (para ADRs extranjeros como `MELI`, `NU`, `TSM`, `ASML`, `BABA`), alimentando las **16 columnas de `STATEMENTS_COLUMNS`** requeridas por el motor DCF.
   - **Fundamentales con Cascada Campo a Campo (*Field-Level Waterfall & Backfill*):** Detector determinista de snapshots incompletos (`isOverviewIncomplete` e `isStatementsIncomplete`) con semántica de fusión estricta `COALESCE(nuevo, secundario, previo)`. Un valor nulo jamás sobrescribe un dato numérico válido ya persistido, y los activos incompletos se reintentan con un *cooldown* de 24 horas para prevenir saturación de red.
2. **Bloque 2 (`B2`) — Pasada 1 y 3: Motor Determinístico de Valuación por Industria (`SPEC_VALUACION_DCF.md` §1 a §7):**
   - Implementar el motor determinista de **6 Regímenes Contables por Industria** (Damodaran Enero 2026, Mauboussin y GICS): `FINANCIAL_FINTECH`, `CAPEX_GROWTH_TECH`, `CAPITAL_LIGHT_COMPOUNDER`, `CYCLICAL_HARDWARE`, `DEFENSIVE_DIVIDEND` y `REIT_OR_NON_DCF`.
   - **Resolución del "Problema Costco / Apple" (§7):**
     a) Extensión dinámica del horizonte de ventaja competitiva (`cap_horizon_years`: $N = 5 \rightarrow 10$ años) para Wide Moat Compounders (`is_wide_moat === true`), con suavización de beta y ampliación del techo de múltiplo a $38.0\text{x}$.
     b) Inclusión del motor **Reverse DCF por bisección numérica** (`runReverseDCF`), calculando la tasa de crecimiento implícita (`implied_growth_rate_pct`), la brecha de expectativas (`expectations_gap_pct`), los años de ventaja competitiva implícitos (`implied_cap_years`), y la descomposición Steady-State vs. PVGO (%).
     c) Clasificador de los **4 Lentes de Inversión** (`evaluateInvestmentLenses`: `COMPOUNDER_QARP`, `GARP`, `DIVIDEND_SHIELD`, `DEEP_VALUE`) con umbrales de señal calibrados según la calidad del activo.
   - Exponer el contrato canónico enriquecido en `deterministic_dcf_base` (con supuestos, `reverse_dcf` y `lenses`) para la auditoría LLM.
3. **Bloque 3 (`B3`) — Pasada 2: Auditoría Contextual con IA Multi-Proveedor (`llmAdapter.js`):** Adaptador desacoplado (`gemini`, `ollama` local, `openai_compatible`) con **pausa obligatoria de aprobación previa por parte del usuario**, que audita los supuestos del DCF Base, **contrasta la tasa implícita en la cotización (`reverse_dcf.implied_growth_rate_pct`) y los años de ventaja competitiva (`implied_cap_years`) contra las noticias reales del negocio**, redacta la síntesis *Bull vs. Bear* y devuelve ajustes paramétricos sugeridos (`suggested_parameter_adjustments`) para la Pasada 3.
4. **Bloque 4 (`B4`) — Frontend UI Dual:** Columna **`Call IA`** (entre `Call` y `Señal DCF` en `CatalogView.jsx`), badge de Lente Primario (`COMPOUNDER_QARP`, `GARP`, etc.), y pestaña propia **`IA`** en `AssetModal.jsx` con comparativa lado a lado (*DCF Base* vs. *DCF Estresado*), Scorecard de Decisión, desglose de Expectativas de Mercado (Reverse DCF / PVGO) y Marco de Análisis.
5. **Bloque 5 (`B5`) — Suite Completa, Documentación y Cierre:** Validación determinista de todos los bloques en consola, actualización de `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md`, y emisión del reporte oficial de cierre (`Template U2`).

> **Nota sobre Nivel 2 (Comité de Portafolio y Estrategias Macro):**  
> El análisis a nivel cartera completa (`MANTENER` | `REBALANCEAR` | `ROTAR` | `ACUMULAR`), que cruza los pesos reales de las posiciones (`% Total Cartera`, `% Plataforma`, `Cash`) con las *Watchlists* y la asignación estratégica objetivo, se implementa en **C6** junto con `carteraPortfolio.js` y `SummaryView.jsx`. En **C5.2 (Nivel 1 Micro)** cada activo se evalúa individualmente con las señales `'BUY' | 'HOLD' | 'WAIT' | 'SELL'`.

---

## Prerrequisitos (verificar antes de B1; si algo falla, detenerse y avisar)
- [ ] Fases C1 a C4B integradas en la rama base (`feat/cartera_de_inversiones_v2`).
- [ ] Especificación de proveedores y cascada multi-feeder disponible en `docs/plan-cartera/SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md`.
- [ ] Especificación matemática cerrada disponible en `docs/plan-cartera/SPEC_VALUACION_DCF.md` (Secciones 1 a 7) y arquitectura LLM en `docs/plan-cartera/SPEC_ARQUITECTURA_LLM_3_PASADAS.md`.
- [ ] `@google/genai` y `yahoo-finance2` están instalados en `package.json` (cero dependencias externas nuevas).

## Contexto a leer
- `.MEMORY/architecture.md`, `AGENTS.md`, `PROJECT_INDEX.md`
- `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-cartera/SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md` (fuente de verdad del Bloque 1: SEC EDGAR XBRL, cascada campo a campo de fundamentales y ruteo de precios en vivo multi-mercado)
- `docs/plan-cartera/SPEC_VALUACION_DCF.md` (fuente de verdad del Bloque 2: los 6 regímenes DCF, benchmarks de Damodaran, código de referencia de `dcfEngine.js` y Sección 7: Problema Costco/Apple, Reverse DCF y 4 Lentes)
- `docs/plan-cartera/SPEC_ARQUITECTURA_LLM_3_PASADAS.md` (arquitectura de 3 pasadas, contratos JSON y payload con `reverse_dcf` y `lenses`)
- `server/db.js`, `server/marketDb.js`, `server/services/carteraRefresh.js`, `server/services/carteraFundamentals.js`, `server/services/carteraQueries.js`
- `client/src/components/cartera/CatalogView.jsx`, `client/src/components/cartera/modals/AssetModal.jsx`, `client/src/components/cartera/labels.js`

## Archivos permitidos
| Archivo | Acción | Descripción del Cambio |
|---|---|---|
| `docs/plan-cartera/SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md` | LEER | Fuente de verdad de proveedores, cascada multi-feeder y ruteo de precios |
| `docs/plan-cartera/SPEC_VALUACION_DCF.md` | LEER | Fuente de verdad matemática de los 6 regímenes DCF, Reverse DCF y Lentes |
| `server/db.js` | MODIFICAR | Definición limpia de fábrica de `cartera_fundamentals`, `cartera_assets` con `cik`, y `cartera_llm_suggestions`. Migración segura en runtime para recrear `cartera_fundamentals` si falta `revenue_ttm` sin tocar las tablas de finanzas personales |
| `server/marketDb.js` | MODIFICAR | Definición limpia de fábrica de `sec_cik_map` y `raw_api_responses` para soporte de CIK y Data Lake SEC |
| `server/routes/settings.js` | MODIFICAR | Agregar `'cartera_llm_suggestions'` a `PATRIMONIO_TABLES` y elevar versión a `'1.10'` |
| `server/services/marketData/secEdgar.js` | CREAR | Cliente oficial SEC EDGAR (`company_tickers.json` + `companyfacts/CIK{cik10}.json`) y parser US-GAAP / IFRS de 20 trimestres |
| `server/services/marketData/yahooFinance.js` | MODIFICAR | `resolveYahooSymbol` con mapeo de sufijos internacionales y función `getYahooFundamentals` con 8 módulos de `quoteSummary` |
| `server/services/marketData/finnhub.js` | MODIFICAR | Mapeo extendido en `finnhubMetricsToSnapshot` para per-share y ratios de cascada |
| `server/services/carteraRefresh.js` | MODIFICAR | Ruteo Primario $\rightarrow$ Secundario de precios en vivo (Crypto, No-US, US) y cascada de fundamentales con cooldown de 24h |
| `server/services/valuation/damodaranBenchmarks.js` | CREAR | Constantes `DAMODARAN_META` y `DAMODARAN_SECTOR_BENCHMARKS` de `SPEC_VALUACION_DCF.md` §4 |
| `server/services/valuation/dcfEngine.js` | CREAR | Motor determinista: `classifyValuationRegime`, `runIndustryDCF`, `runReverseDCF` y `evaluateInvestmentLenses` (`SPEC_VALUACION_DCF.md` §6 y §7) |
| `server/services/carteraFundamentals.js` | MODIFICAR | Definición de las 16 `STATEMENTS_COLUMNS`, detectores `isOverviewIncomplete` / `isStatementsIncomplete`, funciones de fusión `mergeOverviewSnapshots` / `mergeStatementsSnapshots`, y conexión de `runIndustryDCF` |
| `server/services/carteraFundamentals.test.js` | MODIFICAR | Tests unitarios de resolución de símbolos, completitud, fusión COALESCE, parsing XBRL, los 6 regímenes DCF, `runReverseDCF` y `evaluateInvestmentLenses` |
| `server/services/llm/llmAdapter.js` | CREAR | **⚠️ CON PAUSA OBLIGATORIA DE APROBACIÓN HUMANA PREVIA** (Gemini / Ollama / OpenAI-Compatible) |
| `server/services/carteraLlm.js` | CREAR | Sanitizador de snapshot público (`publicAssetSnapshot`), schemas JSON con `reverse_dcf` y `lenses`, y parser de sugerencias |
| `server/services/carteraLlm.test.js` | CREAR | Tests de validación de prompts, schemas JSON y sanitización estricta |
| `server/services/carteraLlmService.js` | CREAR | Orquestador de las 3 pasadas (`analyzeAssetWithDoubleCheck`), persistencia de decisiones y marco |
| `server/services/carteraQueries.js` | MODIFICAR | Adjuntar metadatos de clasificación (`sector`, `industry`, `country`) a `buildFundamentals` y recuperar `llm_suggestion` |
| `server/routes/carteraLlm.js` | CREAR | Endpoints `/api/cartera/llm/analyze/:assetId`, `/suggestions`, `/decision`, `/framework` |
| `server/routes/carteraLlm.test.js` | CREAR | Tests HTTP con mocks del orquestador LLM |
| `server/index.js` | MODIFICAR | Registro de `carteraLlmRouter` en `/api/cartera/llm` |
| `client/src/services/api.js` | MODIFICAR | Clientes API para endpoints de análisis IA |
| `client/src/components/cartera/labels.js` | MODIFICAR | Etiquetas UI para regímenes contables, los 4 lentes de inversión, veredictos combinados y badges |
| `client/src/components/cartera/CatalogView.jsx` | MODIFICAR | Columna `Call IA` entre `Call` y `Señal DCF`, badge de Lente Primario, más botones de lote IA y Marco de Análisis |
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR | Pestaña `IA` dual (DCF Base vs. Estresado, Scorecard, Expectativas Reverse DCF, Bull/Bear) y badge de régimen en `Mercado` |
| `client/src/components/cartera/modals/LlmFrameworkModal.jsx` | CREAR | Modal de configuración del marco cualitativo y selector de proveedor LLM |
| `PROJECT_INDEX.md` | MODIFICAR | Actualización de endpoints, tablas y componentes nuevos |
| `.MEMORY/active_tasks.md` | MODIFICAR | Tracking del estado de las tareas |

---

## Especificación por Bloques de Implementación (`/atomic` v6)

### Bloque 1 (`B1`) · Precios Multi-Mercado + Fundamentales SEC EDGAR y Cascada Campo a Campo
> **Fuente de Verdad:** `docs/plan-cartera/SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md`

#### 1.1. Esquema de Base de Datos "Limpio de Fábrica" (`server/db.js` y `server/marketDb.js`)
- **Regla Crítica sobre `data/finanzas.db`:** La base de datos `data/finanzas.db` almacena todas las transacciones personales, cuentas bancarias, tarjetas y movimientos del ledger (`transactions`, `accounts`, `account_movements`, etc.). **Queda terminantemente prohibido borrar o recrear la base de datos completa o alterar tablas de cuentas/gastos.**
- **Definición de Fábrica de `cartera_fundamentals` en `server/db.js`:**
  La sentencia `CREATE TABLE IF NOT EXISTS cartera_fundamentals` debe quedar reestructurada de fábrica conteniendo las 16 columnas numéricas del DCF en su cuerpo principal:
  ```sql
  CREATE TABLE IF NOT EXISTS cartera_fundamentals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    source TEXT NOT NULL,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
    pe_trailing REAL,
    pe_forward REAL,
    peg REAL,
    eps_ttm REAL,
    shares_outstanding REAL,
    beta REAL,
    ev_to_ebitda REAL,
    roe REAL,
    gross_margin REAL,
    operating_margin REAL,
    net_margin REAL,
    revenue_growth_yoy REAL,
    earnings_growth_yoy REAL,
    dividend_yield REAL,
    week_52_high REAL,
    week_52_low REAL,
    market_cap REAL,
    analyst_target REAL,
    target_currency TEXT,
    rec_strong_buy INTEGER,
    rec_buy INTEGER,
    rec_hold INTEGER,
    rec_sell INTEGER,
    rec_strong_sell INTEGER,
    latest_quarter TEXT,
    description TEXT,
    -- 16 Columnas Cuantitativas de STATEMENTS (SPEC_VALUACION_DCF.md §1 & SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md):
    roic REAL,
    fcf_ttm REAL,
    ebitda_ttm REAL,
    total_cash REAL,
    total_debt REAL,
    interest_expense_ttm REAL,
    effective_tax_rate REAL,
    buyback_yield REAL,
    statements_period TEXT,
    revenue_ttm REAL,
    nopat_ttm REAL,
    depreciation_ttm REAL,
    sbc_ttm REAL,
    book_value_total REAL,
    operating_cashflow_ttm REAL,
    avg_operating_margin_5y REAL,
    FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_cartera_fundamentals_lookup ON cartera_fundamentals(asset_id, kind, fetched_at);
  ```
- **Migración Segura y Limpia en Runtime para `cartera_fundamentals`:**
  Dado que los datos de `cartera_fundamentals` provienen 100% de las APIs externas y se reconstruyen solos, en `initDb()` de `server/db.js`:
  ```javascript
  // Si la tabla cartera_fundamentals ya existe en disco pero carece de la columna revenue_ttm:
  const fundCols = db.prepare("PRAGMA table_info(cartera_fundamentals)").all();
  const hasRevenueTtm = fundCols.some((c) => c.name === 'revenue_ttm');
  if (fundCols.length > 0 && !hasRevenueTtm) {
    db.exec("DROP TABLE IF EXISTS cartera_fundamentals;");
  }
  // Se ejecuta la sentencia CREATE TABLE IF NOT EXISTS limpia de fábrica
  ```
- **Columna `cik` en `cartera_assets`:**
  En `server/db.js`, incorporar `cik TEXT` dentro de `CREATE TABLE IF NOT EXISTS cartera_assets` de fábrica, y mantener `addColumnIfMissing('cartera_assets', 'cik', 'TEXT');` para preservar intactos los activos existentes y sus relaciones de foreign key con `cartera_listings` y `cartera_trades`.
- **Definición de Fábrica en `server/marketDb.js` (`market_fundamentals.db`):**
  En `initMarketSchema(db)`, definir de fábrica:
  ```sql
  CREATE TABLE IF NOT EXISTS sec_cik_map (
    ticker TEXT PRIMARY KEY COLLATE NOCASE,
    cik_str INTEGER NOT NULL,
    cik10 TEXT NOT NULL,
    title TEXT,
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_sec_cik_lookup ON sec_cik_map(ticker);

  CREATE TABLE IF NOT EXISTS raw_api_responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    symbol TEXT NOT NULL,
    status_code INTEGER DEFAULT 200,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
    payload_json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_raw_api_lookup ON raw_api_responses(provider, symbol, fetched_at);
  ```

#### 1.2. Ruteo de Precios en Vivo Multi-Mercado y Resolución Canónica de Sufijos
- **En `server/services/marketData/yahooFinance.js`:**
  Exportar la función `resolveYahooSymbol(listing)` y el mapa de sufijos `YAHOO_EXCHANGE_SUFFIX_MAP`:
  - Mapeo por bolsa: `LSE/LON/LSEETF` $\rightarrow$ `.L`; `XETRA/IBIS/IBIS2` $\rightarrow$ `.DE`; `FRA/FWB` $\rightarrow$ `.F`; `SIX/SWX/EBS/VIRTX` $\rightarrow$ `.SW`; `AEB/AMS/ENXTAM` $\rightarrow$ `.AS`; `SBF/EPA/PAR/ENXTP` $\rightarrow$ `.PA`; `BRU/ENXTB` $\rightarrow$ `.BR`; `LIS/ENXTL` $\rightarrow$ `.LS`; `BVME/MIL/MTA` $\rightarrow$ `.MI`; `BME/MCE/BM` $\rightarrow$ `.MC`; `TSX/TSE` $\rightarrow$ `.TO`; `TSXV/VENTURE` $\rightarrow$ `.V`; `ASX` $\rightarrow$ `.AX`; `HKEX/SEHK/HKG` $\rightarrow$ `.HK`; `TYO/TSEJ` $\rightarrow$ `.T`; `BCBA/BYMA/BA` $\rightarrow$ `.BA`; `B3/BVMF/SAO` $\rightarrow$ `.SA`.
  - Mapeo por activo: `cedear` $\rightarrow$ `.BA`; `crypto` $\rightarrow$ `${base}-USD` (removiendo `USDT`/`BUSD`/`USDC`).
  - Mercados US (`US`, `NASDAQ`, `NYSE`, `AMEX`, `BATS`, `ARCA`) $\rightarrow$ ticker limpio sin sufijo.
  - Prioridad de resolución: si `provider_symbol` o `ticker` ya traen un punto explícito (`.`), se respeta de forma prioritaria.
- **En `server/services/carteraRefresh.js` (`refreshPrices`):**
  Implementar la cascada determinista de dos niveles:
  1. **Cripto:** Feeder 1 Binance (`getBinanceQuote`) $\rightarrow$ si timeout o error, Feeder 2 inmediato Yahoo Finance (`getYahooQuote(resolveYahooSymbol(listing))`).
  2. **No-US / Internacional / CEDEARs:** Feeder 1 Yahoo Finance (`getYahooQuote(resolveYahooSymbol(listing))`) $\rightarrow$ si falla y `force === true`, Feeder 2 Alpha Vantage `GLOBAL_QUOTE`.
  3. **US Equities / ETFs:** Feeder 1 Finnhub (`getQuote`) $\rightarrow$ si `price === 0`, HTTP 429 o error, Feeder 2 inmediato Yahoo Finance (`getYahooQuote(resolveYahooSymbol(listing))`) persistiendo con `source = 'yahoo'` $\rightarrow$ si ambos fallan y `force === true`, Feeder 3 Alpha Vantage `GLOBAL_QUOTE`.

#### 1.3. Ingestión de Estados Contables Oficiales Auditados vía SEC EDGAR XBRL (`secEdgar.js`)
- **En `server/services/marketData/secEdgar.js`:**
  - Encabezado HTTP reglamentario: `User-Agent: AppControlFinanciero/1.0 (admin@appcontrolfinanciero.local)` y encolador de rate-limit con espera mínima de 200 ms entre consultas ($\le 5\text{ req/s}$).
  - `resolveCik(ticker)`: verifica `cartera_assets.cik`; si no está, consulta `sec_cik_map` en `marketDb`; si la tabla está vacía o el registro tiene más de 30 días, descarga `https://www.sec.gov/files/company_tickers.json` e inserta en lote dentro de una transacción síncrona en `market_fundamentals.db`. Devuelve `cik10` formateado a 10 dígitos o `null`.
  - `getSecCompanyFacts(ticker)`: consulta `https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10}.json`, almacena la respuesta en `saveRawApiResponse('sec_edgar', 'companyfacts', ticker, payload, status)` y procesa mediante `parseSecFactsToMetrics(payload)`.
  - `parseSecFactsToMetrics(factsPayload)`:
    - Extrae hechos bajo taxonomía `us-gaap` e `ifrs-full` usando el diccionario taxonómico `SEC_XBRL_TAGS`.
    - Desacumula períodos YTD (`6M`, `9M`, `12M FY`) para obtener series trimestrales cronológicas limpias de hasta 20 trimestres correlativos.
    - Calcula con precisión las **16 columnas de `STATEMENTS_COLUMNS`**:
      `revenue_ttm`, `operating_cashflow_ttm`, `capex_ttm`, `fcf_ttm` ($= \text{OCF} - |\text{CapEx}|$), `ebit_ttm`, `depreciation_ttm`, `ebitda_ttm` ($= \text{EBIT} + \text{D\&A}$), `sbc_ttm`, `interest_expense_ttm`, `effective_tax_rate` ($\text{tax} / \text{pretax}$ acotado a $[0, 0.40]$), `nopat_ttm` ($= \text{EBIT} \times (1 - t_{\text{eff}})$), `book_value_total`, `total_cash` ($\text{caja} + \text{inversiones CP}$), `total_debt` ($\text{deuda corriente} + \text{deuda no corriente}$), `buyback_yield` ($\text{clamp}((\text{shares}_{q4} - \text{shares}_{q0})/\text{shares}_{q4}, -0.50, 0.25)$), `statements_period`, `avg_operating_margin_5y` (promedio de márgenes trimestrales de hasta 5 años) y `roic` (Mauboussin 2022 con deducción de exceso de caja e $IC_{\text{floor}}$).

#### 1.4. Ampliación de Yahoo Finance (`quoteSummary`) y Finnhub
- **En `server/services/marketData/yahooFinance.js`:**
  - Exportar `getYahooFundamentals(symbol)` consumiendo `yahooFinance.quoteSummary(cleanSymbol, { modules: FUNDAMENTALS_MODULES })` con los 8 módulos: `defaultKeyStatistics`, `financialData`, `summaryDetail`, `recommendationTrend`, `assetProfile`, `incomeStatementHistoryQuarterly`, `balanceSheetHistoryQuarterly`, `cashflowStatementHistoryQuarterly`.
  - Mapear a `{ overview, statements }`:
    - `overview`: `pe_trailing`, `pe_forward`, `peg`, `eps_ttm`, `shares_outstanding`, `beta`, `ev_to_ebitda`, `roe`, `gross_margin`, `operating_margin`, `net_margin`, `revenue_growth_yoy`, `earnings_growth_yoy`, `dividend_yield`, `week_52_high`, `week_52_low`, `market_cap`, `analyst_target`, `target_currency`, tendencias de recomendación (`rec_strong_buy..rec_strong_sell`) y metadatos (`sector`, `industry`, `description`).
    - `statements`: suma TTM de 4 trimestres de `totalRevenue`, `operatingCashflow`, `capitalExpenditures`, `fcf_ttm`, `ebitda_ttm`, balances de caja/deuda y ratios calculados, sirviendo como feeder secundario para empresas no alcanzadas por la SEC.
- **En `server/services/carteraFundamentals.js`:**
  - Ampliar `finnhubMetricsToSnapshot` para derivar métricas cuantitativas TTM adicionales (`revenue_ttm`, `operating_cashflow_ttm`, `book_value_total`, `avg_operating_margin_5y`, `ev_to_ebitda`, `pe_forward`) a partir de `/stock/metric?metric=all`.

#### 1.5. Motor de Cascada Campo a Campo y Detector de Carga Incompleta
- **En `server/services/carteraFundamentals.js`:**
  - Exportar listas canónicas de columnas: `OVERVIEW_COLUMNS`, `STATEMENTS_COLUMNS`, `CRITICAL_OVERVIEW_FIELDS` y `CRITICAL_STATEMENTS_FIELDS`.
  - Exportar `isOverviewIncomplete(snapshot, assetClass)`: retorna `true` si faltan $\ge 3$ campos críticos o si `pe_forward` y `ev_to_ebitda` están vacíos simultáneamente (para ETFs valida tamaño y rango 52 semanas).
  - Exportar `isStatementsIncomplete(snapshot)`: retorna `true` si cualquiera de las 8 variables críticas del DCF (`revenue_ttm`, `nopat_ttm`, `fcf_ttm`, `ebitda_ttm`, `total_debt`, `total_cash`, `book_value_total`, `roic`) es nula.
  - Exportar `mergeOverviewSnapshots(feeder1, feeder2, feeder3, previous)`: aplica precedencia Feeder 1 (Yahoo) $\rightarrow$ Feeder 2 (Finnhub) $\rightarrow$ Feeder 3 (Alpha Vantage) $\rightarrow$ Previo.
  - Exportar `mergeStatementsSnapshots(feeder1, feeder2, feeder3, feeder4, previous)`: aplica precedencia Feeder 1 (SEC EDGAR) $\rightarrow$ Feeder 2 (Yahoo) $\rightarrow$ Feeder 3 (Finnhub) $\rightarrow$ Feeder 4 (Alpha Vantage) $\rightarrow$ Previo.
  - **Invariante:** Ningún campo persistido con valor numérico válido se sobreescribe jamás con `null` o `undefined`.

#### 1.6. Mecanismo de Cooldown de 24 Horas y Rotación (`carteraRefresh.js`)
- En la selección de activos a refrescar fundamentales (`assetsDueForFundamentals`):
  - Incluir activos sin fundamentales (`fetched_at IS NULL`).
  - Incluir activos con fundamentales de más de 7 días (`fetched_at < datetime('now', '-7 days')`).
  - Incluir activos con snapshots **incompletos**, **salvo** que ya hayan sido intentados contra al menos 2 proveedores en las últimas 24 horas según los registros de `cartera_api_calls`. De este modo, activos sin cobertura genuina entran en reposo hasta su próximo ciclo semanal.

#### 1.7. Casos de Prueba Unitarios Obligatorios de `B1` (`carteraFundamentals.test.js`)
- `resolveYahooSymbol`: validación con LSE (`VWRA.L`), XETRA (`CSPX.DE`), SIX (`NESN.SW`), Euronext (`IWDA.AS`, `MC.PA`), TSX (`SHOP.TO`), BCBA (`GGAL.BA`), CEDEARs (`AAPL.BA`), Crypto (`BTC-USD`, `ETH-USD`) y US (`AAPL`).
- `isOverviewIncomplete`: detección determinista de snapshots incompletos vs. completos.
- `isStatementsIncomplete`: validación de las 8 variables críticas de DCF.
- `mergeOverviewSnapshots`: verificación de fusión `COALESCE` campo a campo sin pisar números existentes con `null`.
- `mergeStatementsSnapshots`: verificación de prioridad SEC EDGAR sobre Yahoo Finance y llenado de campos faltantes.
- `parseSecFactsToMetrics`: desacumulación de JSON XBRL mock y extracción exacta de las 16 columnas.

---

### Bloque 2 (`B2`) · Motor Cuantitativo DCF por Industria (6 Regímenes, Reverse DCF y 4 Lentes) + Esquema `cartera_llm_suggestions`
> **Fuente de Verdad:** `docs/plan-cartera/SPEC_VALUACION_DCF.md` (Secciones 1 a 7)

#### 2.1. Esquema Limpio de Fábrica para `cartera_llm_suggestions` y Registro en `settings.js`
- **En `server/db.js`:**
  Incorporar de fábrica la definición completa de la tabla de sugerencias LLM:
  ```sql
  CREATE TABLE IF NOT EXISTS cartera_llm_suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id INTEGER NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    verdict TEXT NOT NULL CHECK(verdict IN ('BUY', 'HOLD', 'WAIT', 'SELL')),
    target_horizon TEXT CHECK(target_horizon IS NULL OR target_horizon IN ('short', 'medium', 'long')),
    confidence REAL,
    suggested_target_price REAL,
    suggested_action TEXT,
    thesis_summary TEXT,
    bull_points_json TEXT,
    bear_points_json TEXT,
    raw_response_json TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_cartera_llm_suggestions_asset ON cartera_llm_suggestions(asset_id, created_at DESC);
  ```
- **En `server/routes/settings.js`:**
  Agregar `'cartera_llm_suggestions'` al array `PATRIMONIO_TABLES` (para backup y restore) y elevar `CURRENT_SCHEMA_VERSION` a `'1.10'`.

#### 2.2. Coherencia Estricta de Variables: Consumo de las 16 Columnas en `runIndustryDCF`
Las 16 columnas numéricas producidas por el pipeline de `B1` en `cartera_fundamentals` alimentan directamente los cálculos de `runIndustryDCF` sin discrepancias de nombres ni transformaciones espurias:
1. `revenue_ttm`: escala de ingresos y base de exceso de caja / capital floor.
2. `nopat_ttm`: base de flujo operativo neto para regímenes corporativos y ROIC.
3. `depreciation_ttm`: cálculo de Maintenance CapEx ($\le 1.15 \times \text{D\&A}$) y EBITDA.
4. `sbc_ttm`: deducción de compensación en acciones como costo en efectivo real en Compounders y CapEx Tech.
5. `fcf_ttm`: flujo de caja libre base reportado.
6. `ebitda_ttm`: denominador de ratio de apalancamiento y filtro de override fintech.
7. `total_debt`: deducción en el puente de Enterprise Value a Equity Value.
8. `total_cash`: suma al puente EV $\rightarrow$ Equity y cálculo de exceso de caja operativo ($> 2\% \times \text{Rev}$).
9. `interest_expense_ttm`: cálculo de costo de deuda antes de impuestos ($K_d$).
10. `effective_tax_rate`: ajuste impositivo de costo de deuda y NOPAT.
11. `book_value_total`: base para Excess Return Model en financieras y capital invertido.
12. `operating_cashflow_ttm`: detección de distorsión por float de depósitos en fintechs ($\text{OCF}/\text{EBITDA} > 1.45$) y FFO en REITs.
13. `avg_operating_margin_5y`: técnica de mitad de ciclo de Damodaran en hardware cíclico.
14. `buyback_yield`: ajuste al denominador de acciones efectivas a 5 años ($S_0 \times (1 - 0.5 \times y_{\text{bb}})^5$).
15. `roic`: ancla del múltiplo Mauboussin de salida ($M_{\text{exit}}$) y tasa de reinversión económica.
16. `statements_period`: metadato de fecha de corte contable.

#### 2.3. Módulos del Motor Cuantitativo y 6 Regímenes Contables (`damodaranBenchmarks.js` y `dcfEngine.js`)
- **En `server/services/valuation/damodaranBenchmarks.js`:**
  Exportar las constantes inmutables `DAMODARAN_META` (con $R_f = 3.95\%$, $ERP = 4.46\%$) y `DAMODARAN_SECTOR_BENCHMARKS` conteniendo Betas desapalancados, WACC, márgenes pre y post impuestos, y múltiplos sectoriales extraídos de los 3 datasets de Aswath Damodaran (Enero 2026).
- **En `server/services/valuation/dcfEngine.js`:**
  Exportar las 4 funciones puras canónicas:
  1. `classifyValuationRegime(rawAssetData)`: evalúa en orden estricto:
     - Regla 0: Activos no corporativos (`etf`, `crypto`, `bond`, `fund`) $\rightarrow$ `REIT_OR_NON_DCF` (`dcf_applicable: false`).
     - Regla 1: REITs inmobiliarios $\rightarrow$ `REIT_OR_NON_DCF` (`sub_mode: 'REIT_FFO'`).
     - Regla 2: Financieras y Bancos $\rightarrow$ `FINANCIAL_FINTECH` (excluyendo procesadores puros capital-light como `V`, `MA`, `SPGI`).
     - Regla 3: Override cuantitativo de fintech con float de depósitos (`MELI`, `PYPL`, `SQ`) cuando $\text{OCF}/\text{EBITDA} > 1.45 \land \text{FCF Yield} > 7.5\%$ o divergencia FCF/NOPAT con deuda de fondeo $\rightarrow$ redirige a `FINANCIAL_FINTECH`.
     - Regla 4: Separación entre `CAPEX_GROWTH_TECH` (superciclo de CapEx con $\text{CapEx}/\text{D\&A} \ge 1.45 \land \text{CapEx}/\text{Rev} \ge 9\%$) y `CAPITAL_LIGHT_COMPOUNDER` (Software, SaaS, redes de datos).
     - Regla 5: Mapeo de cíclicos a `CYCLICAL_HARDWARE` y maduros a `DEFENSIVE_DIVIDEND`.
  2. `runIndustryDCF(rawAssetData, customAssumptions = null)`:
     - **Pasada 1 (Base Matemática):** Calcula $K_e$, $WACC$, proyecciones a 5/10 años con curvas de decaimiento ($\lambda$), Valor Terminal Gordon y Múltiplo de Salida Mauboussin ($M_{\text{exit}} = \text{clamp}((1 - g_n/\text{ROIC})/(WACC - g_n))$), consolidando `blended_fair_value`, margen de seguridad y señal matemática adaptada al lente primario.
     - **Pasada 3 (Sensibilidad Contextual):** Si recibe `customAssumptions` desde la auditoría LLM (`suggested_wacc_penalty_bps`, `suggested_growth_rate_5y_pct`), estresa el $WACC$ y la tasa $g_{5y}$, recalculando el valor intrínseco estresado sin duplicar código.
     - Resuelve los 3 casos borde críticos de Damodaran:
       - **Edge Case A:** Pico de CapEx con FCF $\le 0$ pero NOPAT $> 0$.
       - **Edge Case B:** Pérdidas operativas temporales (convergencia de márgenes al benchmark de Damodaran en 5 años).
       - **Edge Case C:** Patrimonio neto negativo por recompras continuas (evita división por cero y pisos absurdos de ROIC).

#### 2.4. Resolución del "Problema Costco / Apple" (Sección 7 de `SPEC_VALUACION_DCF.md`)
1. **Extensión Dinámica del Horizonte CAP ($N = 5 \rightarrow 10$ años) por Moat Score:**
   - Condición de calidad: $\text{cleanRoic} \ge 0.18 \land \text{NetDebt/EBITDA} \le 2.0 \land |\text{margin} - \text{margin\_5y}| \le 0.05$ (o retail club de alta rotación como `COST` con $\text{ROIC} \ge 15\% \land \text{Rev}/IC \ge 2.5 \land \beta \le 0.90$).
   - Si `is_wide_moat === true`: el horizonte de Etapa 1 se expande a **$N = 10\text{ años}$** (con decaimiento suave en años 6..10), se aplica un bono de certidumbre en beta de $-0.10$ si tiene caja neta, y se amplía el techo de múltiplo Mauboussin a **$38.0\text{x}$** si $\text{ROIC} \ge 22\%$.
2. **Reverse DCF por Bisección Numérica (`runReverseDCF`):**
   - 16 iteraciones numéricas sobre intervalo $[-0.15, +0.45]$ en $< 0.05\text{ ms}$.
   - Retorna:
     - `implied_growth_rate_pct`: crecimiento anual a 5/10 años que justifica el precio de cotización $P_0$.
     - `expectations_gap_pct`: brecha entre el crecimiento fundamental proyectado y el implícito en el precio ($(g_{5y} - g_{\text{implied}}) \times 100$).
     - `implied_cap_years`: cuántos años de ventaja competitiva ($T \in [1, 25]$) descuenta el precio actual.
     - `steady_state_value_per_share`: valor de la empresa si no creciera más ($\text{NOPAT}/WACC$).
     - `pvgo_pct_of_price`: porcentaje del precio explicado por las Oportunidades de Crecimiento Futuro ($PVGO$).
3. **Clasificador de los 4 Lentes de Inversión (`evaluateInvestmentLenses`):**
   - **`COMPOUNDER_QARP`:** Calidad a precio razonable. Umbral `STRONG BUY` $\ge +12\%$, `BUY` $\ge +2\%$.
   - **`GARP`:** Crecimiento $\ge 12\%$ con $\text{PEG} \le 1.75$. Umbral `STRONG BUY` $\ge +18\%$, `BUY` $\ge +10\%$.
   - **`DIVIDEND_SHIELD`:** Retorno al accionista ($TSY$) $\ge 4.5\%$ y $\beta \le 0.95$. Umbral `STRONG BUY` $\ge +15\%$, `BUY` $\ge +8\%$.
   - **`DEEP_VALUE`:** Cíclicas y financieras tradicionales. Margen exigente: `STRONG BUY` $\ge +28\%$, `BUY` $\ge +18\%$.

#### 2.5. Integración en `carteraFundamentals.js` y Objeto Canónico `deterministic_dcf_base`
En `carteraFundamentals.js`, `buildAutoValuation` y `buildFundamentals` llaman a `runIndustryDCF` y exponen la estructura completa para la Pasada 2 del LLM:
```json
{
  "industry_model_used": "CAPITAL_LIGHT_COMPOUNDER:SBC_ADJUSTED_DCF",
  "intrinsic_value_base": 228.50,
  "margin_of_safety_base_pct": 3.45,
  "math_verdict": "BUY",
  "assumptions_used": {
    "wacc_pct": 8.4,
    "ke_pct": 8.6,
    "growth_rate_5y_pct": 11.5,
    "terminal_growth_pct": 2.5,
    "cap_horizon_years": 10,
    "is_wide_moat": true,
    "clean_roic_pct": 28.4,
    "weight_intrinsic": 0.55,
    "weight_multiples": 0.45
  },
  "reverse_dcf": {
    "implied_growth_rate_pct": 9.8,
    "expectations_gap_pct": 1.7,
    "implied_cap_years": 12,
    "steady_state_value_per_share": 94.20,
    "pvgo_pct_of_price": 57.3
  },
  "lenses": {
    "primary_lens": "COMPOUNDER_QARP",
    "matched_lenses": ["COMPOUNDER_QARP", "GARP"],
    "peg_effective": 1.68,
    "total_shareholder_yield_pct": 3.8
  }
}
```

#### 2.6. Casos de Prueba Unitarios de `B2` (`carteraFundamentals.test.js`)
- Clasificación de los 6 regímenes (`JPM`, `GOOGL`, `MSFT`, `NVDA`, `KO`, `O`/`SPY`).
- Overrides cuantitativos: `MELI` $\rightarrow$ `FINANCIAL_FINTECH` por float; `V`/`MA` $\rightarrow$ Compounder.
- Edge cases de ciclo: Pico de CapEx (FCF $\le 0$ con NOPAT $> 0$) y patrimonio neto negativo por recompras continuas.
- **Reverse DCF (`runReverseDCF`):** Cálculo de tasa implícita, brecha de expectativas, implied CAP years y PVGO sobre precios conocidos.
- **Lentes de Inversión (`evaluateInvestmentLenses`):** Activación de `COMPOUNDER_QARP` con umbral de compra amplio para franquicias de alto ROIC vs. `DEEP_VALUE` con margen de seguridad estricto.
- Recálculo estresado en Pasada 3 con `customAssumptions`.

---

### Bloque 3 (`B3`) · Adaptador Multi-Proveedor LLM + Orquestador de 3 Pasadas + Endpoints REST

> ⚠️ **PAUSA OBLIGATORIA DE APROBACIÓN HUMANA ANTES DE CODIFICAR `llmAdapter.js`:**  
> Al iniciar el Bloque 3, el agente ejecutor **NO debe escribir `server/services/llm/llmAdapter.js` de forma autónoma**. Debe detenerse y presentar en chat al usuario:
> 1. La interfaz y firma de las funciones del adaptador.
> 2. La estructura de configuración de los 3 proveedores (`gemini`, `ollama`, `openai_compatible`).
> 3. El manejo de concurrencia y timeouts para llamadas en lote.
> Una vez aprobada la estructura por el usuario, se procede con la codificación de `B3`.

#### 3.1. Adaptador Multi-Proveedor (`server/services/llm/llmAdapter.js`)
- Soporte para 3 estrategias de backend:
  1. `gemini`: `@google/genai` con modelo configurable (default `gemini-2.5-flash`), `responseSchema` estructurado y lectura de key desde `process.env.GEMINI_API_KEY`.
  2. `ollama`: llamadas HTTP locales a `http://127.0.0.1:11434/api/chat` con `format: schema`, modelo configurable (default `qwen2.5:7b` / `mistral`) y cola con concurrencia máxima 1.
  3. `openai_compatible`: endpoint base configurable (Groq, DeepSeek, OpenRouter, LM Studio) vía `/v1/chat/completions`.
- Inyección de mock para pruebas unitarias: `setLlmAdapterForTests(mockFn)` y `resetLlmAdapter()`.

#### 3.2. Payload Privado, Sanitizado y Contrato de Auditoría Contextual (`carteraLlm.js`)
- `publicAssetSnapshot(asset)`: extrae estrictamente cotización de mercado, múltiplos de overview, las 16 variables de statements y el objeto `deterministic_dcf_base` (con `reverse_dcf` y `lenses`). **Regla de privacidad estricta:** Queda prohibido enviar al modelo cantidades de tenencia, precios de compra, cuentas bancarias, notas personales o la tesis privada del usuario.
- **Instrucción de Prompt para el Auditor LLM:** El prompt instruye explícitamente al LLM a **contrastar la tasa de crecimiento implícita (`reverse_dcf.implied_growth_rate_pct`) y el horizonte de ventaja competitiva implícito (`reverse_dcf.implied_cap_years`)** contra los catalizadores y noticias recientes de la empresa. Si el mercado descuenta expectativas moderadas y el negocio posee ventajas competitivas verificadas, el auditor no debe penalizar agresivamente los supuestos base.
- `SUGGESTION_SCHEMA` y `parseLlmSuggestion`: valida mediante JSON Schema estructurado la salida del modelo:
  - `verdict`: `'BUY' | 'HOLD' | 'WAIT' | 'SELL'`.
  - `confidence`: número entre 0 y 1.
  - `thesis_summary`: síntesis concisa de la postura.
  - `dcf_audit`: evaluación de supuestos y `suggested_parameter_adjustments` (`suggested_wacc_penalty_bps`, `suggested_growth_rate_5y_pct`).
  - `qualitative_synthesis`: listas de `bull_points`, `bear_points` y `short_medium_term_impact`.

#### 3.3. Orquestador de las 3 Pasadas (`carteraLlmService.js`)
- `analyzeAssetWithDoubleCheck(assetId, options)`:
  1. **Pasada 1:** Ejecuta `runIndustryDCF` con supuestos base matemáticos para generar el snapshot micro enriquecido con `reverse_dcf` y `lenses`.
  2. **Pasada 2:** Envía el snapshot sanitizado al LLM mediante `llmAdapter.generateStructuredJson` para auditar los supuestos frente a las expectativas implícitas y emitir la síntesis cualitativa.
  3. **Pasada 3:** Re-ejecuta `runIndustryDCF` inyectando los ajustes sugeridos por la IA (`customAssumptions`).
  4. **Matriz de Decisión Combinada:** Cruza la señal matemática base con la auditoría IA para emitir el veredicto final (`CONVICTION_BUY`, `VALUE_TRAP_WAIT`, `GROWTH_HOLD`, `STRONG_SELL`).
  5. Guarda la sugerencia en la base de datos `cartera_llm_suggestions`.

#### 3.4. Rutas REST (`server/routes/carteraLlm.js`)
- `POST /api/cartera/llm/analyze/:assetId`: dispara el análisis de 3 pasadas para un activo individual.
- `POST /api/cartera/llm/batch-analyze`: encola y procesa un lote de activos secuencialmente reportando el progreso.
- `GET /api/cartera/llm/suggestions/:assetId`: obtiene el historial de sugerencias del activo.
- `POST /api/cartera/llm/decision`: registra la confirmación o descarte humano (`adopt_call`, `dismiss`).
- `GET/PUT /api/cartera/llm/framework`: consulta y actualiza el marco cualitativo y la configuración del proveedor en `settings`.

---

### Bloque 4 (`B4`) · Frontend UI Dual: Columna `Call IA`, Pestaña `IA` y Lentes de Inversión

#### 4.1. Catálogo de Activos (`CatalogView.jsx`)
- Insertar la nueva columna **`Call IA`** exactamente **entre la columna `Call` y la columna `Señal DCF`**.
- Mostrar badge de veredicto combinado con tooltip interactivo detallando el veredicto de la IA vs. el DCF matemático.
- Mostrar badge de **Lente Primario** (`QARP`, `GARP`, `DIVIDEND`, `DEEP VALUE`).
- En la columna `Señal DCF`, mostrar el Valor Justo del motor por industria con subtítulo indicando el régimen y brecha de expectativas (`expectations_gap_pct`).
- Botones de acción en cabecera: **"Sugerencias IA"** (lote secuencial) y **"Marco de análisis"** (abre `LlmFrameworkModal.jsx`).

#### 4.2. Pestaña `IA` Dual en `AssetModal.jsx`
- Agregar la pestaña propia **`IA`** en el `SegmentedControl` superior (`General` | `Perfil` | `Mercado` | `IA` | `Cotizaciones`).
- Tarjetas Comparativas Lado a Lado:
  - **Tarjeta DCF Base (Pasada 1):** Valor Intrínseco, WACC base, crecimiento proyectado, horizonte CAP ($5$ ó $10$ años) y margen de seguridad.
  - **Tarjeta DCF Estresado (Pasada 3):** Valor Intrínseco estresado con ajustes de la IA, delta porcentual y justificación del ajuste.
- **Bloque de Expectativas de Mercado (Reverse DCF):** Tasa de crecimiento implícita en la cotización, años de ventaja competitiva implícitos ($T$) y descomposición Steady-State vs. PVGO (%).
- Scorecard de Decisión: matriz visual que cruza la señal matemática adaptada al lente con la recomendación cualitativa de la IA.
- Síntesis Cualitativa: bloques visuales diferenciados para tesis *Bull*, riesgos *Bear* y catalizadores de corto/mediano plazo.
- Acciones Humanas: botón **"Adoptar como Mi Call"** (actualiza `my_call` del activo) y botón **"Descartar Sugerencia"**.
- En la pestaña **`Mercado`**: mostrar badge del Régimen Contable de Industria, Lente Primario y desglose con `pe_mauboussin_justified`.

#### 4.3. Modal de Marco de Análisis (`LlmFrameworkModal.jsx`)
- Editor de texto del Marco de Análisis Personal (principios rectores que guían la auditoría del LLM).
- Selector interactivo de proveedor: `Gemini Cloud`, `Ollama Local` y `OpenAI-Compatible`.

---

### Bloque 5 (`B5`) · Suite Completa, Documentación (`PROJECT_INDEX.md`) y Cierre
- Ejecutar la suite de validación determinista obligatoria:
  ```powershell
  npm test ; npm run build ; npm --prefix client run lint
  ```
- Actualizar `PROJECT_INDEX.md` con los nuevos endpoints, componentes, servicios y tablas.
- Actualizar el estado de la tarea en `.MEMORY/active_tasks.md` a `COMPLETADO`.
- Emitir el reporte oficial de cierre con la plantilla canónica **Template U2**.

---

## 📋 Plan de Ejecución por Bloques: `cartera_c5` (`C5_apis_dcf_llm.md`)

- **Objetivo:** Implementar la infraestructura de datos Multi-Feeder con SEC EDGAR + Yahoo + Finnhub (`B1`), el motor DCF determinista de 6 regímenes por industria con Reverse DCF y 4 Lentes de Inversión (`B2`), y el sistema de auditoría contextual LLM de 3 pasadas con interfaz dual (`B3..B5`).
- **Documento del Plan:** `docs/plan-cartera/C5_apis_dcf_llm.md`
- **Archivos Involucrados:** `server/db.js`, `server/marketDb.js`, `server/routes/settings.js`, `server/services/marketData/secEdgar.js`, `server/services/marketData/yahooFinance.js`, `server/services/marketData/finnhub.js`, `server/services/carteraRefresh.js`, `server/services/valuation/damodaranBenchmarks.js`, `server/services/valuation/dcfEngine.js`, `server/services/carteraFundamentals.js`, `server/services/carteraFundamentals.test.js`, `server/services/llm/llmAdapter.js`, `server/services/carteraLlm.js`, `server/services/carteraLlm.test.js`, `server/services/carteraLlmService.js`, `server/routes/carteraLlm.js`, `server/routes/carteraLlm.test.js`, `server/index.js`, `client/src/services/api.js`, `client/src/components/cartera/labels.js`, `client/src/components/cartera/CatalogView.jsx`, `client/src/components/cartera/modals/AssetModal.jsx`, `client/src/components/cartera/modals/LlmFrameworkModal.jsx`, `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md`.

### Bloques Cohesivos de Implementación (1 solo Ejecutor con Prompt Cache)
| Bloque | Capa / Alcance | Archivos a Modificar | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | Precios Multi-Mercado + Fundamentales SEC EDGAR y Cascada Campo a Campo | `server/db.js`, `server/marketDb.js`, `server/services/marketData/secEdgar.js`, `server/services/marketData/yahooFinance.js`, `server/services/marketData/finnhub.js`, `server/services/carteraRefresh.js`, `server/services/carteraFundamentals.js`, `server/services/carteraFundamentals.test.js` | `npm test` | `feat(cartera-c5): B1 pipeline multi-feeder SEC EDGAR y bridge de precios internacional` |
| **B2** | Motor DCF 6 Regímenes, Reverse DCF y 4 Lentes + Esquema `cartera_llm_suggestions` | `server/db.js`, `server/routes/settings.js`, `server/services/valuation/damodaranBenchmarks.js`, `server/services/valuation/dcfEngine.js`, `server/services/carteraFundamentals.js`, `server/services/carteraQueries.js`, `server/services/carteraFundamentals.test.js` | `npm test` | `feat(cartera-c5): B2 motor DCF de 6 regimenes, reverse DCF y 4 lentes de inversion` |
| **B3** | Adaptador LLM (**con pausa de aprobación previa**) + Servicio 3 Pasadas + Rutas | `server/services/llm/llmAdapter.js`, `server/services/carteraLlm.js`, `server/services/carteraLlm.test.js`, `server/services/carteraLlmService.js`, `server/routes/carteraLlm.js`, `server/routes/carteraLlm.test.js`, `server/index.js` | `npm test` | `feat(cartera-c5): B3 adaptador multi-proveedor y auditoria LLM de 3 pasadas` |
| **B4** | Frontend: Columna `Call IA`, Pestaña `IA` Dual, Reverse DCF y Modal de Marco | `client/src/services/api.js`, `client/src/components/cartera/labels.js`, `client/src/components/cartera/CatalogView.jsx`, `client/src/components/cartera/modals/AssetModal.jsx`, `client/src/components/cartera/modals/LlmFrameworkModal.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c5): B4 interfaz dual de analisis IA en catalogo y modal` |
| **B5** | Cierre y Documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c5): actualizar PROJECT_INDEX` |

### Decisiones y Casos Borde Acordados
- **Integridad de `data/finanzas.db`:** Las tablas de finanzas personales (`transactions`, `accounts`, etc.) son intocables. La tabla `cartera_fundamentals` puede ser descartada y recreada limpia de fábrica en runtime si falta la columna `revenue_ttm`, ya que sus datos son 100% de mercado y re-ingestables desde las APIs. `cartera_assets` se preserva intacta incorporando `cik` con `addColumnIfMissing`.
- **Doble Feeder de Precios sin Bloqueos:** Criptomonedas caen de Binance a Yahoo Finance (`${ticker}-USD`) ante fallos. Activos US caen de Finnhub a Yahoo Finance en la misma corrida. Alpha Vantage se reserva exclusivamente para cuando `force === true`.
- **Coherencia de las 16 Columnas y Motor DCF (§1 a §7):** Las 16 variables producidas por `B1` alimentan directamente `runIndustryDCF` en `B2`. Se incorpora la resolución del "Problema Costco / Apple" con extensión de CAP a 10 años para Wide Moats, `runReverseDCF` (bisección en 16 iteraciones para tasa implícita y años de ventaja competitiva) y `evaluateInvestmentLenses` (4 lentes: QARP, GARP, Dividend Shield, Deep Value) con umbrales diferenciados.
- **Auditoría LLM sobre Expectativas Implícitas (Pasada 2):** El prompt del LLM exige contrastar `reverse_dcf.implied_growth_rate_pct` e `implied_cap_years` contra el contexto reciente antes de sugerir ajustes paramétricos.
- **Checkpoint obligatorio en B3:** Antes de implementar `server/services/llm/llmAdapter.js` en el Bloque 3, el agente ejecutor se detiene y presenta al usuario el diseño exacto del adaptador para su aprobación.
- **Privacidad estricta:** `publicAssetSnapshot` jamás incluye cantidades, costos, cuentas, notas personales ni la tesis privada del usuario.

---

### 🚀 Listo para Ejecutar en Chat 2 (Contexto Limpio + Caché Continua)

Abrí un **nuevo chat** (con **Claude Sonnet** o **Gemini Pro** en exigencia **Media**) y pegá:

```text
/atomic continue docs/plan-cartera/C5_apis_dcf_llm.md
Implementá de forma continua los bloques B1..Bn definidos en docs/plan-cartera/C5_apis_dcf_llm.md, validando cada bloque por consola y haciendo un commit por bloque hasta el cierre de la fase.
```

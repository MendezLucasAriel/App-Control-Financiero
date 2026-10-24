# ESPECIFICACIÓN TÉCNICA C5.2 · MOTOR CUANTITATIVO DE VALUACIÓN POR REGÍMENES (`SPEC_VALUACION_DCF.md`)

> **Proyecto:** `App-Control-Financiero` (Node.js 22 + Express + SQLite)  
> **Módulo:** `server/services/valuation/dcfEngine.js` & `server/services/carteraFundamentals.js`  
> **Fuentes Primarias:** Damodaran (NYU Stern, Datasets Enero 2026), Mauboussin (Counterpoint Global / Morgan Stanley), GICS (S&P / MSCI) y Simply Wall St 2-Stage Clamping.

---

## 1. Extracción de Nuevas Variables Contables en `statementsToMetrics`

En `server/services/carteraFundamentals.js`, `STATEMENTS_COLUMNS` se amplía a:

```javascript
export const STATEMENTS_COLUMNS = [
  'roic', 'fcf_ttm', 'ebitda_ttm', 'total_cash', 'total_debt',
  'interest_expense_ttm', 'effective_tax_rate', 'buyback_yield', 'statements_period',
  'revenue_ttm', 'nopat_ttm', 'depreciation_ttm', 'sbc_ttm',
  'book_value_total', 'operating_cashflow_ttm', 'avg_operating_margin_5y'
];
```

### 1.1. Mapeo Exacto de Campos JSON (Alpha Vantage + Fallbacks Finnhub)

`statementsToMetrics(income, balance, cashFlow)` toma hasta 20 trimestres (`lastQuarters(income, 20)`) para métricas de ciclo completo y los últimos 4 trimestres (`inc4 = inc20.slice(0, 4)`, `cf4 = lastQuarters(cashFlow, 4)`, `bal0 = lastQuarters(balance, 5)[0]`):

| Variable en DB (`cartera_fundamentals`) | Origen Primario (Alpha Vantage JSON) | Fórmula Exacta y Fallbacks ante `'None'` / `null` | Fallback en `finnhubMetricsToSnapshot` (`metric`) |
| :--- | :--- | :--- | :--- |
| `revenue_ttm` | `INCOME_STATEMENT.quarterlyReports[0..3]` | `sumField(inc4, 'totalRevenue')`. Si algún trimestre es `'None'`, sumar los trimestres válidos si hay $\ge 3$ anualizando $\times (4/k)$, o `null`. | `m.revenuePerShareTTM * sharesOutstanding` |
| `operating_cashflow_ttm` | `CASH_FLOW.quarterlyReports[0..3]` | `sumField(cf4, 'operatingCashflow')`. | `m.operatingCashFlowPerShareTTM * sharesOutstanding` |
| `depreciation_ttm` | `INCOME_STATEMENT` / `CASH_FLOW` `[0..3]` | `sumField(cf4, 'depreciationDepletionAndAmortization') ?? sumField(inc4, 'depreciationAndAmortization') ?? sumField(inc4, 'depreciation') ?? (ebitda_ttm !== null && ebit_ttm !== null ? Math.max(0, ebitda_ttm - ebit_ttm) : 0)`. | `null` |
| `sbc_ttm` | `CASH_FLOW.quarterlyReports[0..3]` | `sumZeroField(cf4, 'stockBasedCompensation')` (si un trimestre trae `'None'`, se asume `0` para ese trimestre; si los 4 son `'None'`, devuelve `0`). Nunca bloquea el DCF. | `0` |
| `nopat_ttm` | `INCOME_STATEMENT.quarterlyReports[0..3]` | Sea `ebit_ttm = sumField(inc4, 'ebit') ?? sumField(inc4, 'operatingIncome')`. Sea `taxRate = clamp(tax_ttm / pretax_ttm, 0, 0.40)` (si `pretax_ttm <= 0` o nulo, `taxRate = 0.21` si `ebit_ttm > 0`, o `0` si `ebit_ttm <= 0`). Entonces: `nopat_ttm = ebit_ttm * (1 - taxRate)`. | `operating_margin * revenue_ttm * (1 - 0.21)` |
| `book_value_total` | `BALANCE_SHEET.quarterlyReports[0]` | `parseAvNumber(bal0.totalShareholderEquity) ?? (parseAvNumber(bal0.totalAssets) !== null && parseAvNumber(bal0.totalLiabilities) !== null ? parseAvNumber(bal0.totalAssets) - parseAvNumber(bal0.totalLiabilities) : null)`. | `m.bookValuePerShareQuarterly * sharesOutstanding` |
| `avg_operating_margin_5y` | `INCOME_STATEMENT.quarterlyReports[0..19]` | Para cada trimestre $q \in [0..19]$ con `rev_q = parseAvNumber(q.totalRevenue) > 0` y `op_q = parseAvNumber(q.operatingIncome) ?? parseAvNumber(q.ebit)`, calcular $m_q = \text{clamp}(op_q / rev_q, -0.50, 0.75)$. Si hay $\ge 8$ trimestres válidos, devuelve el promedio aritmético $\frac{1}{K}\sum m_q$ (o razón agregada $\frac{\sum op_q}{\sum rev_q}$). Si hay $< 8$ trimestres pero existe `annualReports[0..4]`, promediar hasta 5 años anuales. Fallback: `operating_margin` de `overview`. | `pct(m.operatingMargin5Y ?? m.operatingMarginAnnual)` |

> **Mejora de `roic` en `statementsToMetrics` (Mauboussin 2022):**
> Al calcular el Capital Invertido ($IC$), descontar solo el **exceso de caja** por encima del efectivo operativo necesario ($2\%$ de `revenue_ttm`):
> $$\text{Excess Cash} = \max(0, \text{total\_cash} - 0.02 \times \text{revenue\_ttm})$$
> $$IC = \text{total\_debt} + \max(\text{book\_value\_total}, 0) - \text{Excess Cash}$$
> Si $IC \le 0$ (por recompras masivas de acciones o caja neta gigante), aplicar piso de capital tangible/operativo: $IC_{\text{floor}} = \max(0.10 \times \text{revenue\_ttm}, 0.05 \times \text{market\_cap})$ para que `roic = clamp(nopat_ttm / IC, -0.50, 0.60)` nunca divida por cero ni invierta su signo.

---

## 2. Clasificador Determinista de los 6 Regímenes (`classifyValuationRegime`)

### 2.1. Orden de Precedencia del Enrutador

`classifyValuationRegime(rawAssetData)` evalúa en orden estricto:
1. **Regla 0 (Exclusión por Clase de Activo):** Si `asset_class` $\in \{\text{'etf'}, \text{'crypto'}, \text{'bond'}, \text{'fund'}, \text{'other'}\}$ $\rightarrow$ retorna inmediatamente `REIT_OR_NON_DCF` (con `dcf_applicable: false` para no-REITs).
2. **Regla 1 (Mapeo de REITs):** Si `sector` o `industry` contiene `'reit'`, `'real estate'`, `'inmobiliari'`, `'equity real estate investment trusts'` o `'mortgage reits'`:
   - Si es `'mortgage reit'` $\rightarrow$ `FINANCIAL_FINTECH`.
   - Resto de REITs / Real Estate $\rightarrow$ `REIT_OR_NON_DCF` (`sub_mode: 'REIT_FFO'`).
3. **Regla 2 (Mapeo Directo a `FINANCIAL_FINTECH` + Exclusión Explícita de Redes de Pagos Puras):**
   - **Redes de pagos / Procesadores Capital-Light (`V`, `MA`, `AXP` si predomina red, `FI`, `GPN`, `JKHY`, `MSCI`, `SPGI`, `MCO`, `ICE`, `CME`, `NDAQ`):** Si `industry` coincide con `'financial exchanges & data'`, `'data processing & outsourced services'`, `'information services'`, o si el negocio es procesador de transacciones sin fondeo de depósitos y cumple $\text{operating\_margin} \ge 0.40 \land \text{roic} \ge 0.20 \land (\text{operating\_cashflow\_ttm} / \text{nopat\_ttm}) \le 1.35$, se fuerza **`CAPITAL_LIGHT_COMPOUNDER`**.
   - **Bancos, Aseguradoras, Brokers y Crédito (`JPM`, `BAC`, `C`, `WFC`, `GS`, `MS`, `NU`, `SOFI`, `ALL`, `CB`, `BRK.B`):** Si `sector` $\in \{\text{'financials'}, \text{'financial services'}, \text{'finance'}\}$ o `industry` contiene `'bank'`, `'insurance'`, `'thrift'`, `'consumer finance'`, `'capital markets'`, `'investment banking'`, `'brokerage'`, `'asset management'`, `'credit services'` $\rightarrow$ **`FINANCIAL_FINTECH`**.
4. **Regla 3 (Override Cuantitativo de Brazo Financiero / Fintech con Float — Caso `MELI`, `PYPL`, `SQ`, `AFRM`, `UPST`):**
   Una empresa clasificada por GICS/Yahoo/Finnhub en `'Consumer Discretionary'`, `'Internet & Direct Marketing Retail'`, `'Technology'`, `'Software'` o `'Transaction & Payment Processing Services'` es redirigida automáticamente a **`FINANCIAL_FINTECH`** si cumple **cualquiera** de estas 3 condiciones numéricas de contaminación financiera del flujo de caja:
   - **Condición 3.A (Inflación de OCF por Depósitos / Float de Terceros):**
     $$\text{ebitda\_ttm} > 0 \quad \land \quad \frac{\text{operating\_cashflow\_ttm}}{\text{ebitda\_ttm}} > 1.45 \quad \land \quad \text{fcf\_yield} = \frac{\text{fcf\_ttm}}{\text{market\_cap}} > 0.075$$
     *(Fundamento: En un comercio o software normal, $\text{OCF} \approx \text{EBITDA} - \text{Impuestos} \pm \Delta WC$, por lo que $\text{OCF}/\text{EBITDA} \in [0.65, 1.15]$. Cuando Mercado Pago o una billetera capta depósitos a la vista y saldos de usuarios, la variación de pasivos con clientes entra como capital de trabajo positivo en el OCF, disparando $\text{OCF}/\text{EBITDA} > 1.45$ y el $\text{FCF Yield} > 7.5\%$ en pleno crecimiento).*
   - **Condición 3.B (Divergencia Extrema FCF vs. NOPAT con Deuda de Fondeo):**
     $$\text{nopat\_ttm} > 0 \quad \land \quad \frac{\text{fcf\_ttm}}{\text{nopat\_ttm}} > 1.75 \quad \land \quad \frac{\text{total\_debt}}{\max(\text{ebitda\_ttm}, 1)} > 2.20$$
   - **Condición 3.C (Pista Textual de Crédito / Fintech en Industria o Descripción con Divergencia Moderada):**
     Si `industry` o `description` contiene `('fintech' | 'mercado pago' | 'loan portfolio' | 'credit card' | 'bnpl' | 'digital bank' | 'payment processing')` **Y** se cumple $\left(\frac{\text{operating\_cashflow\_ttm}}{\max(\text{nopat\_ttm}, 1)} > 1.50 \;\lor\; \frac{\text{fcf\_ttm}}{\max(\text{nopat\_ttm}, 1)} < 0.40\right)$.
     *(Nota: En `MELI`, $\text{FCF}/\text{NOPAT} > 2.0$ por entrada de depósitos; en `PYPL` o originadores de crédito en expansión de cartera, las originaciones netas restan en OCF o inflan pasivos, distorsionando el FCF en ambas direcciones).*
5. **Regla 4 (Separación Cuantitativa entre `CAPEX_GROWTH_TECH` y `CAPITAL_LIGHT_COMPOUNDER`):**
   Para empresas de `'Technology'`, `'Information Technology'`, `'Communication Services'`, `'Interactive Media & Services'` (`GOOGL`, `META`), `'Internet & Direct Marketing Retail'` / `'Broadline Retail'` (`AMZN`), `'Cloud'` o `'Software'`:
   - Se clasifica en **`CAPEX_GROWTH_TECH`** (Superciclo de CapEx / Infraestructura IA / Logística) si cumple:
     $$\text{CapEx}_{\text{ttm}} = \text{operating\_cashflow\_ttm} - \text{fcf\_ttm} > 0$$
     y se verifica **al menos una** de las dos condiciones de intensidad de inversión física (Damodaran):
     1. **Ratio CapEx a Depreciación (Expansión acelerada de planta/servidores):**
        $$\text{depreciation\_ttm} > 0 \quad \land \quad \frac{\text{CapEx}_{\text{ttm}}}{\text{depreciation\_ttm}} \ge 1.45 \quad \land \quad \frac{\text{CapEx}_{\text{ttm}}}{\text{revenue\_ttm}} \ge 0.09$$
     2. **Compresión de Conversión FCF/NOPAT por CapEx de Crecimiento:**
        $$\text{nopat\_ttm} > 0 \quad \land \quad \frac{\text{fcf\_ttm}}{\text{nopat\_ttm}} \le 0.78 \quad \land \quad \frac{\text{CapEx}_{\text{ttm}}}{\text{revenue\_ttm}} \ge 0.10 \quad \land \quad \text{roic} \ge 0.12$$
   - Si no dispara `CAPEX_GROWTH_TECH`, toda empresa de Software, SaaS, IT Services, Redes de Pago (`V`, `MA`), Servicios de Información o Salud/MedTech de alto ROIC ($\text{roic} \ge 0.14$ y $\text{CapEx}/\text{Revenue} < 0.09$) va a **`CAPITAL_LIGHT_COMPOUNDER`**.

### 2.2. Tabla Maestra de Mapeo Taxonómico (`sector` / `industry` $\rightarrow$ Régimen Base)

| Régimen Contable | Sectores GICS / Yahoo | Industrias Finnhub / Alpha Vantage / GICS (Case-Insensitive Substring) | Ejemplos Típicos |
| :--- | :--- | :--- | :--- |
| **`1. FINANCIAL_FINTECH`** | `Financials`, `Financial Services`, `Finance` | `Banks`, `Diversified Banks`, `Regional Banks`, `Thrifts & Mortgage Finance`, `Consumer Finance`, `Credit Services`, `Capital Markets`, `Investment Banking & Brokerage`, `Asset Management`, `Insurance`, `Life & Health Insurance`, `Property & Casualty Insurance`, `Reinsurance`, `Mortgage REITs`, `Financial Conglomerates` (+ Override Regla 3) | `JPM`, `BAC`, `GS`, `BRK.B`, `NU`, `SOFI`, `MELI`, `PYPL`, `AXP` |
| **`2. CAPEX_GROWTH_TECH`** | `Communication Services`, `Information Technology`, `Consumer Discretionary` *(con Regla 4 activa)* | `Interactive Media & Services`, `Internet Content & Information`, `Internet & Direct Marketing Retail`, `Broadline Retail`, `Cloud Infrastructure`, `Computer Hardware` *(cuando $\text{CapEx}/\text{D\&A} \ge 1.45$ o $\text{CapEx}/\text{Sales} \ge 10\%$ y $\text{ROIC} \ge 12\%$)* | `GOOGL`, `META`, `AMZN`, `ORCL` *(en ciclo de datacenters)* |
| **`3. CAPITAL_LIGHT_COMPOUNDER`** | `Information Technology`, `Technology`, `Health Care` *(MedTech/Pharma de alto ROIC)*, `Communication Services` | `Software`, `Application Software`, `Systems Software`, `IT Services`, `Data Processing & Outsourced Services`, `Financial Exchanges & Data`, `Information Services`, `Interactive Home Entertainment`, `Health Care Technology`, `Life Sciences Tools & Services`, `Pharmaceuticals`, `Biotechnology`, `Medical Devices`, `Advertising`, `Specialty Business Services` | `MSFT`, `ADBE`, `CRM`, `NOW`, `V`, `MA`, `SPGI`, `MCO`, `INTU`, `LLY`, `ISRG` |
| **`4. CYCLICAL_HARDWARE`** | `Energy`, `Materials`, `Basic Materials`, `Industrials`, `Consumer Discretionary` *(Autos/Durables/Viajes)*, `Information Technology` *(Semis/Hardware)* | `Semiconductors`, `Semiconductor Equipment`, `Technology Hardware, Storage & Peripherals`, `Communications Equipment`, `Electronic Equipment`, `Oil, Gas & Consumable Fuels`, `Oil & Gas Integrated`, `Oil & Gas E&P`, `Oilfield Services`, `Metals & Mining`, `Gold`, `Copper`, `Steel`, `Chemicals`, `Building Products`, `Construction & Engineering`, `Aerospace & Defense`, `Machinery`, `Airlines`, `Marine`, `Road & Rail`, `Trucking`, `Automobiles`, `Auto Parts`, `Homebuilding`, `Hotels, Resorts & Cruise Lines`, `Specialty Retail`, `Home Improvement Retail`, `Restaurants` | `NVDA`, `TSM`, `ASML`, `AMD`, `AAPL`, `XOM`, `CVX`, `RIO`, `VALE`, `CAT`, `DE`, `TSLA`, `HD`, `MCD` |
| **`5. DEFENSIVE_DIVIDEND`** | `Consumer Staples`, `Consumer Defensive`, `Utilities`, `Communication Services` *(Telecom tradicional)*, `Health Care` *(Managed Care / Distribución)* | `Beverages`, `Soft Drinks`, `Brewers`, `Food Products`, `Packaged Foods`, `Tobacco`, `Household Products`, `Personal Products`, `Food & Staples Retailing`, `Drug Retail`, `Hypermarkets & Super Centers`, `Discount Stores`, `Electric Utilities`, `Gas Utilities`, `Multi-Utilities`, `Water Utilities`, `Independent Power`, `Diversified Telecommunication Services`, `Wireless Telecommunication Services`, `Managed Health Care` | `KO`, `PEP`, `PG`, `PM`, `WMT`, `COST`, `JNJ`, `UNH`, `NEE`, `DUK`, `VZ`, `T` |
| **`6. REIT_OR_NON_DCF`** | `Real Estate` *(o `asset_class != 'stock' && != 'cedear'`)* | `Equity Real Estate Investment Trusts (REITs)`, `Retail REITs`, `Industrial REITs`, `Office REITs`, `Residential REITs`, `Health Care REITs`, `Hotel & Resort REITs`, `Specialized REITs`, `Real Estate Management & Development`, `Real Estate Services` + todo `etf`, `crypto`, `bond`, `fund` | `O`, `AMT`, `PLD`, `EQIX`, `SPG`, `SPY`, `QQQ`, `VWRA`, `BTC` |

---

## 3. Especificación Matemática Cerrada por Régimen (Pasada 1 y Pasada 3)

### 3.0. Variables Comunes y Conector de Pasada 3 (`customAssumptions`)

Sea:
- $P_0 = \text{current\_price} > 0$, $S_0 = \text{shares\_outstanding} > 0$.
- $R_f = 0.041$ ($4.1\%$, US 10Y Treasury; respaldo Damodaran Enero 2026: $3.95\%$), $ERP = 0.045$ ($4.5\%$; Damodaran Enero 2026: $4.46\%$).
- Si el país del activo (`country`) es emergente (ej. `'AR'`, `'BR'`, `'MX'`, `'CL'`, `'CO'`, `'CN'`), se adiciona una Prima de Riesgo País ($\text{CRP} = 0.025$ para LatAm/China, $0.055$ para Argentina local; $0$ para EE. UU./Europa/Global).
- **Cálculo de $K_e$ y $WACC$ Base (Pasada 1):**
  $$\beta_{\text{eff}} = \text{clamp}(\beta_{\text{api}} \text{ si } \beta_{\text{api}} > 0.15 \text{ sino } \beta_{\text{DamodaranSector}}, \; 0.40, \; 2.00)$$
  $$K_{e,\text{base}} = \text{clamp}(R_f + \beta_{\text{eff}} \times ERP + \text{CRP}, \; 0.065, \; 0.150)$$
  $$WACC_{\text{base}} = \text{clamp}\left(\frac{E}{E+D} K_{e,\text{base}} + \frac{D}{E+D} K_d (1 - t_{\text{eff}}), \; 0.060, \; 0.140\right)$$
- **Inyección de Parámetros en Pasada 3 (`customAssumptions`):**
  Cuando `customAssumptions` no es nulo y `customAssumptions.apply_stress_test !== false`:
  $$\Delta WACC = \text{clamp}\left(\frac{\text{customAssumptions.suggested\_wacc\_penalty\_bps} ?? 0}{10000}, \; -0.020, \; +0.040\right)$$
  $$WACC = \text{clamp}(WACC_{\text{base}} + \Delta WACC, \; 0.060, \; 0.160)$$
  $$K_e = \text{clamp}(K_{e,\text{base}} + \Delta WACC, \; 0.065, \; 0.170)$$
  $$g_{5y} = \text{customAssumptions.suggested\_growth\_rate\_5y\_pct} \neq \text{null} \implies \text{clamp}\left(\frac{\text{suggested\_growth\_rate\_5y\_pct}}{100}, \; g_{\min}, \; g_{\max}\right)$$
- **Curva de Decaimiento Anual (*Linear Fade* de Etapa 1, años $t = 1 \dots 5$):**
  Para evitar extrapolar crecimientos altos en línea recta durante 5 años (Mauboussin / Simply Wall St), la tasa de crecimiento del año $t$ decae gradualmente hacia la tasa perpetua $g_n = \text{clamp}(\text{perpetual\_growth} ?? 0.025, 0.020, 0.035)$ con factor de decaimiento $\lambda \in [0, 0.50]$ específico de cada régimen:
  $$g_t = g_{5y} \times \left(1 - \lambda \frac{t - 1}{4}\right) + g_n \times \left(\lambda \frac{t - 1}{4}\right), \quad t \in \{1, 2, 3, 4, 5\}$$

---

### 3.1. Régimen 1: `FINANCIAL_FINTECH` (Excess Return Model + P/E & P/B Justo)

**Fundamento (Damodaran, *Valuing Financial Service Firms*, pp. 22–33):** Prohibido usar FCFF, EBITDA, EV o WACC. Se valúa directamente el patrimonio neto (*Equity*) descontando los Retornos en Exceso (*Excess Equity Returns*) a la tasa $K_e$.

1. **Valor Libro Base por Acción ($BV_0$):**
   $$BV_0 = \frac{\text{book\_value\_total}}{S_0}$$
   *(Fallback si $BV_0 \le 0$ o el activo es una fintech asset-light donde el capital regulatorio/libro es mínimo frente a las ganancias: usar Capital Imputado $BV_0 = \frac{\max(\text{eps\_ttm}, \, \text{nopat\_ttm}/S_0)}{\text{clamp}(\text{roe}, 0.12, 0.25)}$).*
2. **Rentabilidad sobre el Patrimonio ($ROE_0$ y $ROE_{\text{terminal}}$):**
   $$ROE_{\text{raw}} = \text{roe} ?? \frac{\text{eps\_ttm}}{BV_0}$$
   - En **Pasada 1**, el crecimiento fundamental/consenso a 5 años es:
     $$g_{5y,\text{base}} = \text{clamp}\left(0.50 \times (\text{earnings\_growth\_yoy} ?? \text{revenue\_growth\_yoy} ?? 0.08) + 0.50 \times \text{clamp}(ROE_{\text{raw}} \times (1 - \text{payout}), 0.03, 0.18), \; 0.02, \; 0.20\right)$$
   - En **Pasada 3**, si viene `suggested_growth_rate_5y_pct`, $g_{5y}$ se reemplaza por el valor estresado y modifica proporcionalmente el $ROE$ proyectado de los años $1..5$:
     $$ROE_{\text{start}} = \text{clamp}\left(ROE_{\text{raw}} \times \frac{1 + g_{5y}}{1 + g_{5y,\text{base}}}, \; 0.04, \; 0.32\right)$$
   - El $ROE$ terminal converge por competencia y regulación (Damodaran p. 25) hacia un techo sostenible acotado:
     $$ROE_{\text{terminal}} = \text{clamp}\left(0.60 \times ROE_{\text{start}} + 0.40 \times K_e, \; K_e, \; 0.18\right)$$
   - Tasa de retención media: $b = \text{clamp}\left(1 - \frac{\text{dividend\_yield} \times P_0}{\max(\text{eps\_ttm}, 0.01)}, \; 0.30, \; 0.85\right)$.
3. **Iteración de 5 Años de Excess Return ($t = 1 \dots 5$):**
   Para cada año $t = 1 \dots 5$:
   $$ROE_t = ROE_{\text{start}} + \frac{t - 1}{5} \left(ROE_{\text{terminal}} - ROE_{\text{start}}\right)$$
   $$\text{ExcessReturn}_t = (ROE_t - K_e) \times BV_{t-1}$$
   $$PV(\text{ExcessReturn}_t) = \frac{\text{ExcessReturn}_t}{(1 + K_e)^t}$$
   $$BV_t = BV_{t-1} \times (1 + ROE_t \times b)$$
4. **Valor Terminal de Retornos en Exceso y Valor Intrínseco por Acción:**
   $$TV_{\text{Excess}} = \frac{(ROE_{\text{terminal}} - K_e) \times BV_5 \times (1 + g_n)}{K_e - g_n}, \quad PV(TV_{\text{Excess}}) = \frac{TV_{\text{Excess}}}{(1 + K_e)^5}$$
   $$V_{\text{intrinsic}} = BV_0 + \sum_{t=1}^{5} PV(\text{ExcessReturn}_t) + PV(TV_{\text{Excess}})$$
5. **Modelo de Múltiplos para Financieras ($V_{\text{multiples}}$):**
   Combina P/E normalizado (con ancla de Gordon para financieras $P/E_{\text{justo}} = \frac{1 - g_n / ROE_{\text{terminal}}}{K_e - g_n}$) y Price-to-Book justo ($P/B_{\text{justo}} = 1 + \frac{ROE_{\text{terminal}} - K_e}{K_e - g_n}$):
   $$V_{\text{multiples}} = 0.60 \times \left(\text{EPS}_1 \times P/E_{\text{target}}\right) + 0.40 \times \left(BV_0 \times \text{clamp}(P/B_{\text{justo}}, 0.70, 3.50)\right)$$
6. **Ponderación Final:**
   - Para Bancos/Aseguradoras tradicionales: `weight_intrinsic = 0.50`, `weight_multiples = 0.50`.
   - Para E-Commerce/Fintech híbrida (`MELI`, `PYPL`) donde el libro contable mezcla retail con fintech: si $BV_0 < 0.15 \times P_0$, se usa el Excess Return / FCFE Normalizado ($\text{FCFE}_0 = \text{nopat\_ttm} - \text{sbc\_ttm}$) con `weight_intrinsic = 0.35`, `weight_multiples = 0.65`.

---

### 3.2. Régimen 2: `CAPEX_GROWTH_TECH` (DCF con Normalización de Maintenance vs. Growth CapEx)

**Fundamento (Damodaran, *R&D and Intangibles* & *Young Growth Companies*; Mauboussin 2020):** Cuando una Big Tech (`GOOGL`, `META`, `AMZN`) atraviesa un superciclo de CapEx (servidores IA, redes logísticas), restar el 100% del CapEx de expansión del flujo base y *además* aplicar una tasa de crecimiento $g_{5y}$ moderada castiga dos veces al activo (le resta el costo de la inversión hoy pero no le acredita el salto de capacidad en perpetuidad).

1. **Separación de Maintenance CapEx y Growth CapEx:**
   $$\text{CapEx}_{\text{ttm}} = \max(0, \; \text{operating\_cashflow\_ttm} - \text{fcf\_ttm})$$
   Siguiendo a Mauboussin (*Intangibles*, p. 7: *"maintenance capital expenditures are roughly equivalent to depreciation"* ajustado por inflación tecnológica de reposición $1.15\times$):
   $$\text{CapEx}_{\text{maint}} = \min\left(\text{CapEx}_{\text{ttm}}, \; 1.15 \times \text{depreciation\_ttm}\right)$$
   $$\text{CapEx}_{\text{growth}} = \max\left(0, \; \text{CapEx}_{\text{ttm}} - \text{CapEx}_{\text{maint}}\right)$$
2. **Flujo de Caja Libre Normalizado ($\text{FCF}_{\text{norm},0}$):**
   En lugar de ignorar el Growth CapEx (lo que inflaría artificialmente el valor) o restarlo entero a perpetuidad, se amortiza el exceso de CapEx de ciclo asignando el $50\%$ del $\text{CapEx}_{\text{growth}}$ como reinversión normalizada de estado estacionario y restando el $100\%$ del gasto real por acciones ($\text{sbc\_ttm}$, Mauboussin p. 11):
   $$\text{FCF}_{\text{raw\_adj}} = \text{fcf\_ttm} - \text{sbc\_ttm} + 0.50 \times \text{CapEx}_{\text{growth}}$$
   $$\text{FCF}_{\text{norm},0} = \max\left(\text{fcf\_ttm} - \text{sbc\_ttm}, \; \min\left(\text{FCF}_{\text{raw\_adj}}, \; 0.85 \times (\text{nopat\_ttm} - \text{sbc\_ttm})\right)\right)$$
3. **Tasa de Crecimiento $g_{5y}$ (Pasada 1) y Fade ($\lambda = 0.20$):**
   $$g_{\text{fund}} = \text{clamp}(\text{roic}, 0.10, 0.30) \times \text{clamp}\left(1 - \frac{\text{FCF}_{\text{norm},0}}{\max(\text{nopat\_ttm}, 1)}, \; 0.20, \; 0.65\right)$$
   $$g_{5y,\text{base}} = \text{clamp}\left(0.60 \times (\text{revenue\_growth\_yoy} ?? 0.12) + 0.40 \times g_{\text{fund}}, \; 0.05, \; 0.22\right)$$
4. **Descuento de 2 Etapas y Puente EV $\rightarrow$ Equity (ajustado por Recompras):**
   Con $g_t$ ($t=1\dots 5$, $\lambda = 0.20$):
   $$\text{FCF}_t = \text{FCF}_{t-1} \times (1 + g_t), \quad PV(\text{FCF}_t) = \frac{\text{FCF}_t}{(1 + WACC)^t}$$
   - Valor Terminal Gordon: $TV_{\text{Gordon}} = \frac{\text{FCF}_5 (1 + g_n)}{WACC - g_n}$.
   - Valor Terminal Múltiplo de Salida: $M_{\text{exit}} = \text{clamp}\left(\frac{1 - g_n / \text{clamp}(\text{roic}, 0.12, 0.30)}{WACC - g_n}, \; 12, \; 24\right)$, $TV_{\text{Mult}} = \text{FCF}_5 \times M_{\text{exit}}$.
   - El Valor Intrínseco DCF de este régimen pondera $50\%$ Gordon y $50\%$ Exit Multiple:
     $$EV_{\text{DCF}} = \sum_{t=1}^{5} PV(\text{FCF}_t) + \frac{0.50 \times TV_{\text{Gordon}} + 0.50 \times TV_{\text{Mult}}}{(1 + WACC)^5}$$
     $$V_{\text{intrinsic}} = \frac{EV_{\text{DCF}} - (\text{total\_debt} - \text{total\_cash})}{S_0 \times (1 - 0.5 \times \text{clamp}(\text{buyback\_yield}, -0.05, 0.06))^5}$$
5. **Ponderación Final:** `weight_intrinsic = 0.55`, `weight_multiples = 0.45`.

---

### 3.3. Régimen 3: `CAPITAL_LIGHT_COMPOUNDER` (DCF Ajustado por SBC + Mauboussin ROIC Fade)

**Fundamento (Mauboussin, *ROIC and Common Issues* & *Intangibles*, p. 11):** En empresas de software, SaaS y redes (`MSFT`, `ADBE`, `CRM`, `V`, `MA`), el CapEx físico es bajo pero el pago en acciones (`sbc_ttm`) representa entre el $15\%$ y el $35\%$ del flujo operativo. No restar `sbc_ttm` infla el FCF porque ignora la dilución futura; pero si ya restamos `sbc_ttm` como gasto en efectivo, no debemos penalizar doblemente las acciones salvo que `buyback_yield < 0` neto.

1. **Flujo de Caja Libre Económico Real ($\text{FCF}_{\text{econ},0}$):**
   $$\text{FCF}_{\text{econ},0} = \text{fcf\_ttm} - \text{sbc\_ttm}$$
   *(Si por algún desfase trimestral de capital de trabajo $\text{FCF}_{\text{econ},0} < 0.50 \times (\text{nopat\_ttm} - \text{sbc\_ttm})$ y $\text{nopat\_ttm} > \text{sbc\_ttm}$, se suaviza al promedio $0.50 \times \text{FCF}_{\text{econ},0} + 0.50 \times 0.85 \times (\text{nopat\_ttm} - \text{sbc\_ttm})$).*
2. **Tasa de Crecimiento $g_{5y}$ y Fade ($\lambda = 0.15$):**
   $$g_{\text{hist}} = 0.60 \times (\text{revenue\_growth\_yoy} ?? 0.10) + 0.40 \times (\text{earnings\_growth\_yoy} ?? \text{revenue\_growth\_yoy} ?? 0.10)$$
   $$g_{5y,\text{base}} = \text{clamp}(g_{\text{hist}}, \; 0.04, \; 0.22)$$
3. **Proyección a 5 Años y Valor Terminal:**
   Idéntica estructura de descuento a 5 años con $\lambda = 0.15$. Como el SBC ya fue deducido como salida de caja en $\text{FCF}_{\text{econ},0}$, el número de acciones se ajusta solo por la recompra neta excedente:
   $$y_{\text{bb,net}} = \text{clamp}(\text{buyback\_yield} ?? 0, \; -0.05, \; 0.05)$$
   $$\text{Acciones Efectivas}_5 = S_0 \times (1 - 0.5 \times y_{\text{bb,net}})^5$$
   $$M_{\text{exit}} = \text{clamp}\left(\frac{1 - g_n / \text{clamp}(\text{roic}, 0.15, 0.35)}{WACC - g_n}, \; 14, \; 26\right)$$
4. **Ponderación Final:** `weight_intrinsic = 0.55`, `weight_multiples = 0.45`.

---

### 3.4. Régimen 4: `CYCLICAL_HARDWARE` (Normalización de Márgenes de Mitad de Ciclo de Damodaran)

**Fundamento (Damodaran, *Ups and Downs: Valuing Cyclical and Commodity Companies*, pp. 14–17):** Extrapolar el margen y FCF del último año en semiconductores (`NVDA`, `TSM`, `AMD`), energía (`XOM`, `CVX`), minería (`RIO`, `VALE`) o industriales (`CAT`, `DE`) sobrevalora en el pico del ciclo y subvalora en el valle. Se aplica la **Técnica 2 de Damodaran (*Relative Average Over Time*)**: aplicar el margen operativo promedio de 5 años a los ingresos actuales de la empresa para reflejar su escala actual sin el ruido del ciclo.

1. **Margen Operativo Normalizado de Mitad de Ciclo ($m_{\text{norm}}$):**
   Sea $m_{\text{curr}} = \text{operating\_margin} ?? \frac{\text{nopat\_ttm} / (1 - t_{\text{eff}})}{\text{revenue\_ttm}}$, $m_{5y} = \text{avg\_operating\_margin\_5y} ?? m_{\text{curr}}$, y $m_{\text{sector}}$ el margen operativo pre-impuestos del sector en `02_Dataset_Margins_By_Sector.xls`:
   $$m_{\text{norm}} = 0.50 \times m_{5y} + 0.30 \times m_{\text{curr}} + 0.20 \times m_{\text{sector}}$$
2. **NOPAT y FCF de Mitad de Ciclo ($\text{FCF}_{\text{cycle},0}$):**
   $$\text{NOPAT}_{\text{norm}} = \text{revenue\_ttm} \times m_{\text{norm}} \times (1 - t_{\text{eff}})$$
   La tasa de reinversión normalizada del ciclo ($RR_{\text{cycle}}$) se acota usando el ROIC de ciclo:
   $$RR_{\text{cycle}} = \text{clamp}\left(\frac{g_{5y}}{\text{clamp}(\text{roic} ?? 0.12, \; 0.08, \; 0.25)}, \; 0.15, \; 0.60\right)$$
   $$\text{FCF}_{\text{cycle},0} = \text{NOPAT}_{\text{norm}} \times (1 - RR_{\text{cycle}}) - \text{sbc\_ttm}$$
   *(Para evitar ignorar por completo la caja actual del año 1 —Damodaran "Adaptive Growth", p. 23—, el flujo del Año 1 parte de $0.50 \times (\text{fcf\_ttm} - \text{sbc\_ttm}) + 0.50 \times \text{FCF}_{\text{cycle},0}$ y converge en el Año 3 al $100\%$ de la senda de $\text{FCF}_{\text{cycle},0}$).*
3. **Tasa de Crecimiento Acotada y Fade Rápido ($\lambda = 0.40$):**
   Como el flujo ya está normalizado a mitad de ciclo, prohibido duplicar el crecimiento cíclico de recuperación (Damodaran p. 11, *"Inconsistent growth"*):
   $$g_{5y,\text{base}} = \text{clamp}\left(0.40 \times (\text{revenue\_growth\_yoy} ?? 0.06) + 0.60 \times 0.06, \; 0.02, \; 0.14\right)$$
   En **Pasada 3**, si el LLM ajusta `suggested_growth_rate_5y_pct`, se aplica con $\lambda = 0.40$ y $M_{\text{exit}} = \text{clamp}(M_{\text{sector}}, 8, 18)$.
4. **Ponderación Final:** `weight_intrinsic = 0.45`, `weight_multiples = 0.55` (en múltiplos se incluye $50\%$ P/E sobre $\text{EPS}_{\text{norm}}$ y $50\%$ $\text{EV/EBITDA}_{\text{sector}}$).

---

### 3.5. Régimen 5: `DEFENSIVE_DIVIDEND` (Gordon DCF + Total Shareholder Yield)

**Fundamento:** Empresas maduras y reguladas (`KO`, `PEP`, `PG`, `JNJ`, `WMT`, `NEE`, `VZ`) con flujos predecibles, bajo Beta y alto retorno de efectivo vía dividendos + recompras.

1. **Flujo Base Distribuible:**
   $$\text{FCF}_{\text{def},0} = \max\left(\text{fcf\_ttm} - \text{sbc\_ttm}, \; 0.80 \times \text{nopat\_ttm}\right)$$
2. **Crecimiento Conservador ($g_{5y}$) y Fade ($\lambda = 0.25$):**
   $$g_{5y,\text{base}} = \text{clamp}\left(0.50 \times (\text{revenue\_growth\_yoy} ?? 0.045) + 0.50 \times (\text{earnings\_growth\_yoy} ?? 0.05), \; 0.02, \; 0.10\right)$$
3. **Valor Intrínseco Híbrido (70% FCFF Gordon + 30% Total Shareholder Yield DDM):**
   - Componente FCFF con Valor Terminal de Gordon ($g_n = 0.025$) y $WACC$ con piso defensivo ($6.0\%$).
   - Componente DDM Ampliado (Damodaran p. 18, *Composite Payout*):
     $$\text{TSY}_0 = \text{clamp}(\text{dividend\_yield} ?? 0, 0, 0.08) + \text{clamp}(\text{buyback\_yield} ?? 0, 0, 0.05)$$
     $$D_{\text{comp},0} = P_0 \times \text{TSY}_0, \quad V_{\text{DDM}} = \sum_{t=1}^{5} \frac{D_{\text{comp},0}(1+g_{5y})^t}{(1+K_e)^t} + \frac{D_{\text{comp},0}(1+g_{5y})^5(1+g_n)}{(K_e - g_n)(1+K_e)^5}$$
   - Si $\text{TSY}_0 \ge 0.02$, $V_{\text{intrinsic}} = 0.70 \times V_{\text{FCFF\_Gordon}} + 0.30 \times V_{\text{DDM}}$; de lo contrario $V_{\text{intrinsic}} = V_{\text{FCFF\_Gordon}}$.
4. **Ponderación Final:** `weight_intrinsic = 0.50`, `weight_multiples = 0.50`.

---

### 3.6. Régimen 6: `REIT_OR_NON_DCF` (Modelo NAREIT FFO/AFFO para REITs y Exclusión Limpia para ETFs/Cripto)

1. **Sub-modo A: Activos No Corporativos (`asset_class` $\in \{\text{'etf'}, \text{'crypto'}, \text{'bond'}, \text{'fund'}, \text{'other'}\}$):**
   - `dcf_applicable: false`.
   - No ejecuta proyección de flujos corporativos. Devuelve `intrinsic_value: null`, `blended_fair_value: null`, `signal: 'N/A'` y expone las métricas estructurales para el LLM en Fase C5 (`pe_trailing`, `dividend_yield`, `week_52_high`, `week_52_low`).
2. **Sub-modo B: REITs (`sub_mode: 'REIT_FFO'`, ej. `O`, `AMT`, `PLD`, `SPG`):**
   - **Fundamento (Estándar NAREIT):** La depreciación inmobiliaria GAAP hunde artificialmente el Net Income y dispara el P/E a $>40\text{x}$ aunque el fideicomiso genere enorme caja operativa.
   - **Cálculo de FFO y AFFO Proxy TTM:**
     $$\text{NetIncome}_{\text{ttm}} = \text{eps\_ttm} \times S_0$$
     $$\text{FFO}_{\text{ttm}} = \max\left(\text{operating\_cashflow\_ttm}, \; \text{NetIncome}_{\text{ttm}} + \text{depreciation\_ttm}\right)$$
     Deduciendo el CapEx de mantenimiento inmobiliario recurrente ($\approx 15\%$ del FFO o $\min(\text{CapEx}_{\text{ttm}}, 0.25 \times \text{FFO}_{\text{ttm}})$):
     $$\text{AFFO}_{\text{ttm}} = 0.85 \times \text{FFO}_{\text{ttm}}, \quad \text{FFO per Share}_0 = \frac{\text{FFO}_{\text{ttm}}}{S_0}, \quad \text{AFFO per Share}_0 = \frac{\text{AFFO}_{\text{ttm}}}{S_0}$$
   - **Valuación Intrínseca (Descuento de AFFO a $K_e$ sobre Equity):**
     En REITs el apalancamiento hipotecario es estructural ($D/(D+E) \approx 45.8\%$ en Damodaran REITs). Se descuenta el $\text{AFFO per Share}$ directamente al costo de capital propio $K_e$ (con $g_{5y} = \text{clamp}(\text{revenue\_growth\_yoy} ?? 0.04, 0.02, 0.08)$ y $g_n = 0.025$):
     $$V_{\text{intrinsic}} = \sum_{t=1}^{5} \frac{\text{AFFO per Share}_0 \times (1 + g_t)^t}{(1 + K_e)^t} + \frac{\text{AFFO per Share}_5 \times (1 + g_n)}{(K_e - g_n)(1 + K_e)^5}$$
   - **Valuación por Múltiplo $P/\text{FFO}$ Justo ($V_{\text{multiples}}$):**
     $$P/\text{FFO}_{\text{justo}} = \text{clamp}\left(\frac{0.85}{K_e - g_n}, \; 10.0, \; 20.0\right), \quad V_{\text{multiples}} = \text{FFO per Share}_0 \times (1 + g_{5y}) \times P/\text{FFO}_{\text{justo}}$$
   - **En Pasada 3:** `suggested_wacc_penalty_bps` impacta directamente sobre $K_e$ tanto en el descuento del AFFO como en el múltiplo $P/\text{FFO}_{\text{justo}}$, y `suggested_growth_rate_5y_pct` ajusta $g_{5y}$.
   - **Ponderación Final:** `weight_intrinsic = 0.50`, `weight_multiples = 0.50`.

---

## 4. Tabla de Parámetros Sectoriales de Respaldo (Extraída de los 3 `.xls` de Damodaran)

Los siguientes parámetros fueron extraídos de `02_Dataset_WACC_By_Sector.xls`, `02_Dataset_Betas_By_Sector.xls` y `02_Dataset_Margins_By_Sector.xls` (actualización de Aswath Damodaran del `2026-01-05` / serie `46027`, sobre $5.994$ empresas de EE. UU. con $R_f = 3.95\%$ y $ERP = 4.46\%$). Se exportan como constante inmutable en `server/services/valuation/damodaranBenchmarks.js` para servir como fallback de Beta/WACC y como ancla de regresión de márgenes a la media:

```javascript
export const DAMODARAN_META = {
  updated_at: '2026-01-05',
  risk_free_rate_usd: 0.0395,
  equity_risk_premium: 0.0446,
  total_market: {
    firms: 5994, beta: 0.9121, unlevered_beta_cash_adj: 0.7557,
    cost_of_equity: 0.0802, wacc: 0.0696, debt_to_capital: 0.2602,
    gross_margin: 0.3776, operating_margin_pretax: 0.1282, operating_margin_aftertax: 0.1175,
    ebitda_margin: 0.1656, sbc_to_sales: 0.0157, rd_to_sales: 0.0374
  },
  total_market_ex_financials: {
    firms: 4822, beta: 0.9913, unlevered_beta_cash_adj: 0.9010,
    cost_of_equity: 0.0837, wacc: 0.0772, debt_to_capital: 0.1474,
    gross_margin: 0.3439, operating_margin_pretax: 0.1314, operating_margin_aftertax: 0.1220,
    ebitda_margin: 0.1742, sbc_to_sales: 0.0151, rd_to_sales: 0.0414
  }
};

export const DAMODARAN_SECTOR_BENCHMARKS = {
  // 1. FINANCIAL_FINTECH
  bank_money_center: {
    regime: 'FINANCIAL_FINTECH', firms: 15,
    levered_beta: 0.7610, unlevered_beta_cash_adj: 0.4439, avg_unlevered_beta_5y: 0.6771,
    cost_of_equity: 0.0734, wacc: 0.0498, debt_to_capital: 0.6215, effective_tax_rate: 0.1843,
    gross_margin: 1.0000, net_margin: 0.2889, sbc_to_sales: 0.0230
  },
  banks_regional: {
    regime: 'FINANCIAL_FINTECH', firms: 568,
    levered_beta: 0.3985, unlevered_beta_cash_adj: 0.3744, avg_unlevered_beta_5y: 0.4877,
    cost_of_equity: 0.0573, wacc: 0.0498, debt_to_capital: 0.3425, effective_tax_rate: 0.1761,
    gross_margin: 0.9962, net_margin: 0.2749, sbc_to_sales: 0.0160
  },
  brokerage_investment_banking: {
    regime: 'FINANCIAL_FINTECH', firms: 32,
    levered_beta: 1.1715, unlevered_beta_cash_adj: 0.6794, avg_unlevered_beta_5y: 0.6126,
    cost_of_equity: 0.0917, wacc: 0.0608, debt_to_capital: 0.5755, effective_tax_rate: 0.1527,
    gross_margin: 0.5327, net_margin: 0.1445, sbc_to_sales: 0.0251
  },
  financial_svcs_non_bank: {
    regime: 'FINANCIAL_FINTECH', firms: 176,
    levered_beta: 0.9697, unlevered_beta_cash_adj: 0.3277, avg_unlevered_beta_5y: 0.2511,
    cost_of_equity: 0.0827, wacc: 0.0500, debt_to_capital: 0.7313, effective_tax_rate: 0.1206,
    gross_margin: 0.6920, operating_margin_pretax: 0.1848, net_margin: 0.2219, sbc_to_sales: 0.0237
  },
  insurance_general: {
    regime: 'FINANCIAL_FINTECH', firms: 21,
    levered_beta: 0.6720, unlevered_beta_cash_adj: 0.5781, avg_unlevered_beta_5y: 0.7992,
    cost_of_equity: 0.0695, wacc: 0.0634, debt_to_capital: 0.2040, effective_tax_rate: 0.1277,
    gross_margin: 0.4470, operating_margin_pretax: 0.2131, net_margin: 0.1237, sbc_to_sales: 0.0175
  },
  insurance_prop_cas: {
    regime: 'FINANCIAL_FINTECH', firms: 57,
    levered_beta: 0.4841, unlevered_beta_cash_adj: 0.4570, avg_unlevered_beta_5y: 0.6443,
    cost_of_equity: 0.0611, wacc: 0.0578, debt_to_capital: 0.1291, effective_tax_rate: 0.1837,
    gross_margin: 0.3019, operating_margin_pretax: 0.1525, net_margin: 0.1113, sbc_to_sales: 0.0041
  },
  investments_asset_management: {
    regime: 'FINANCIAL_FINTECH', firms: 283,
    levered_beta: 0.6596, unlevered_beta_cash_adj: 0.5881, avg_unlevered_beta_5y: 0.5962,
    cost_of_equity: 0.0689, wacc: 0.0613, debt_to_capital: 0.2464, effective_tax_rate: 0.0353,
    gross_margin: 0.6977, operating_margin_pretax: 0.2550, net_margin: 0.1836, sbc_to_sales: 0.0508
  },

  // 2. CAPEX_GROWTH_TECH & 3. CAPITAL_LIGHT_COMPOUNDER
  software_system_application: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 309,
    levered_beta: 1.2766, unlevered_beta_cash_adj: 1.2482, avg_unlevered_beta_5y: 1.2547,
    cost_of_equity: 0.0964, wacc: 0.0934, debt_to_capital: 0.0528, effective_tax_rate: 0.0551,
    gross_margin: 0.7172, operating_margin_pretax: 0.3298, operating_margin_aftertax: 0.3117,
    ebitda_margin: 0.3593, net_margin: 0.2549, rd_to_sales: 0.1598, sbc_to_sales: 0.0783
  },
  software_internet: {
    regime: 'CAPEX_GROWTH_TECH', firms: 29,
    levered_beta: 1.6887, unlevered_beta_cash_adj: 1.5905, avg_unlevered_beta_5y: 1.4184,
    cost_of_equity: 0.1148, wacc: 0.1066, debt_to_capital: 0.1095, effective_tax_rate: 0.0305,
    gross_margin: 0.6258, operating_margin_pretax: 0.0369, operating_margin_pre_sbc: 0.1855,
    ebitda_margin: 0.0952, net_margin: -0.0093, rd_to_sales: 0.1976, sbc_to_sales: 0.1487
  },
  software_entertainment: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 77,
    levered_beta: 1.0283, unlevered_beta_cash_adj: 1.0207, avg_unlevered_beta_5y: 1.1752,
    cost_of_equity: 0.0854, wacc: 0.0844, debt_to_capital: 0.0200, effective_tax_rate: 0.0529,
    gross_margin: 0.6645, operating_margin_pretax: 0.3385, operating_margin_aftertax: 0.3206,
    ebitda_margin: 0.3490, net_margin: 0.2993, rd_to_sales: 0.1861, sbc_to_sales: 0.0750
  },
  computer_services: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 64,
    levered_beta: 1.0879, unlevered_beta_cash_adj: 0.9617, avg_unlevered_beta_5y: 0.9925,
    cost_of_equity: 0.0880, wacc: 0.0783, debt_to_capital: 0.2006, effective_tax_rate: 0.1053,
    gross_margin: 0.2426, operating_margin_pretax: 0.0741, ebitda_margin: 0.0898, sbc_to_sales: 0.0086
  },
  information_services: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 15,
    levered_beta: 0.9206, unlevered_beta_cash_adj: 0.7564, avg_unlevered_beta_5y: 0.9727,
    cost_of_equity: 0.0806, wacc: 0.0700, debt_to_capital: 0.2491, effective_tax_rate: 0.1816,
    gross_margin: 0.3408, operating_margin_pretax: 0.1189, ebitda_margin: 0.1728, sbc_to_sales: 0.0162
  },
  drugs_pharmaceutical: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 228,
    levered_beta: 0.9828, unlevered_beta_cash_adj: 0.9151, avg_unlevered_beta_5y: 1.0052,
    cost_of_equity: 0.0833, wacc: 0.0785, debt_to_capital: 0.1269, effective_tax_rate: 0.0299,
    gross_margin: 0.7173, operating_margin_pretax: 0.2954, ebitda_margin: 0.3359, rd_to_sales: 0.2094, sbc_to_sales: 0.0171
  },
  drugs_biotechnology: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 496,
    levered_beta: 1.1353, unlevered_beta_cash_adj: 1.0795, avg_unlevered_beta_5y: 1.1022,
    cost_of_equity: 0.0901, wacc: 0.0849, debt_to_capital: 0.1154, effective_tax_rate: 0.0108,
    gross_margin: 0.6078, operating_margin_pretax: 0.0897, ebitda_margin: 0.1538, rd_to_sales: 0.4289, sbc_to_sales: 0.0720
  },
  healthcare_products: {
    regime: 'CAPITAL_LIGHT_COMPOUNDER', firms: 204,
    levered_beta: 0.9086, unlevered_beta_cash_adj: 0.8569, avg_unlevered_beta_5y: 0.9673,
    cost_of_equity: 0.0800, wacc: 0.0754, debt_to_capital: 0.1134, effective_tax_rate: 0.0485,
    gross_margin: 0.5400, operating_margin_pretax: 0.1534, ebitda_margin: 0.2034, rd_to_sales: 0.0720, sbc_to_sales: 0.0207
  },

  // 4. CYCLICAL_HARDWARE
  semiconductor: {
    regime: 'CYCLICAL_HARDWARE', firms: 66,
    levered_beta: 1.5182, unlevered_beta_cash_adj: 1.5046, avg_unlevered_beta_5y: 1.4189,
    cost_of_equity: 0.1072, wacc: 0.1055, debt_to_capital: 0.0253, effective_tax_rate: 0.0511,
    gross_margin: 0.5897, operating_margin_pretax: 0.3533, ebitda_margin: 0.3677, rd_to_sales: 0.1536, sbc_to_sales: 0.0504
  },
  semiconductor_equip: {
    regime: 'CYCLICAL_HARDWARE', firms: 31,
    levered_beta: 1.3972, unlevered_beta_cash_adj: 1.3917, avg_unlevered_beta_5y: 1.4805,
    cost_of_equity: 0.1018, wacc: 0.0989, debt_to_capital: 0.0464, effective_tax_rate: 0.0996,
    gross_margin: 0.4632, operating_margin_pretax: 0.2617, ebitda_margin: 0.2906, rd_to_sales: 0.1072, sbc_to_sales: 0.0217
  },
  computers_peripherals: {
    regime: 'CYCLICAL_HARDWARE', firms: 36,
    levered_beta: 1.3503, unlevered_beta_cash_adj: 1.3246, avg_unlevered_beta_5y: 1.2041,
    cost_of_equity: 0.0997, wacc: 0.0971, debt_to_capital: 0.0442, effective_tax_rate: 0.0591,
    gross_margin: 0.3836, operating_margin_pretax: 0.2248, ebitda_margin: 0.2532, rd_to_sales: 0.0708, sbc_to_sales: 0.0247
  },
  oil_gas_integrated: {
    regime: 'CYCLICAL_HARDWARE', firms: 4,
    levered_beta: 0.2994, unlevered_beta_cash_adj: 0.2780, avg_unlevered_beta_5y: 0.7150,
    cost_of_equity: 0.0529, wacc: 0.0507, debt_to_capital: 0.1216, effective_tax_rate: 0.2824,
    gross_margin: 0.3608, operating_margin_pretax: 0.1125, ebitda_margin: 0.2167, sbc_to_sales: 0.0031
  },
  oil_gas_ep: {
    regime: 'CYCLICAL_HARDWARE', firms: 142,
    levered_beta: 0.7214, unlevered_beta_cash_adj: 0.5785, avg_unlevered_beta_5y: 0.8825,
    cost_of_equity: 0.0717, wacc: 0.0625, debt_to_capital: 0.2732, effective_tax_rate: 0.0666,
    gross_margin: 0.5719, operating_margin_pretax: 0.2542, ebitda_margin: 0.4321, sbc_to_sales: 0.0090
  },
  metals_mining: {
    regime: 'CYCLICAL_HARDWARE', firms: 73,
    levered_beta: 1.0430, unlevered_beta_cash_adj: 1.0104, avg_unlevered_beta_5y: 1.0455,
    cost_of_equity: 0.0860, wacc: 0.0820, debt_to_capital: 0.0990, effective_tax_rate: 0.0252,
    gross_margin: 0.3468, operating_margin_pretax: 0.2385, ebitda_margin: 0.2936, sbc_to_sales: 0.0051
  },
  steel: {
    regime: 'CYCLICAL_HARDWARE', firms: 19,
    levered_beta: 1.0628, unlevered_beta_cash_adj: 0.9449, avg_unlevered_beta_5y: 1.0360,
    cost_of_equity: 0.0869, wacc: 0.0776, debt_to_capital: 0.1904, effective_tax_rate: 0.0928,
    gross_margin: 0.1225, operating_margin_pretax: 0.0410, ebitda_margin: 0.1058, sbc_to_sales: 0.0040
  },
  chemical_specialty: {
    regime: 'CYCLICAL_HARDWARE', firms: 59,
    levered_beta: 0.9698, unlevered_beta_cash_adj: 0.8245, avg_unlevered_beta_5y: 0.9335,
    cost_of_equity: 0.0828, wacc: 0.0725, debt_to_capital: 0.2301, effective_tax_rate: 0.1368,
    gross_margin: 0.3512, operating_margin_pretax: 0.1217, ebitda_margin: 0.1801, sbc_to_sales: 0.0068
  },
  machinery: {
    regime: 'CYCLICAL_HARDWARE', firms: 105,
    levered_beta: 0.9636, unlevered_beta_cash_adj: 0.8940, avg_unlevered_beta_5y: 1.0172,
    cost_of_equity: 0.0825, wacc: 0.0770, debt_to_capital: 0.1281, effective_tax_rate: 0.1337,
    gross_margin: 0.3747, operating_margin_pretax: 0.1586, ebitda_margin: 0.1962, sbc_to_sales: 0.0092
  },
  aerospace_defense: {
    regime: 'CYCLICAL_HARDWARE', firms: 79,
    levered_beta: 0.9455, unlevered_beta_cash_adj: 0.8694, avg_unlevered_beta_5y: 0.9878,
    cost_of_equity: 0.0817, wacc: 0.0760, debt_to_capital: 0.1347, effective_tax_rate: 0.1158,
    gross_margin: 0.1748, operating_margin_pretax: 0.0865, ebitda_margin: 0.1069, sbc_to_sales: 0.0115
  },
  auto_truck: {
    regime: 'CYCLICAL_HARDWARE', firms: 33,
    levered_beta: 1.4565, unlevered_beta_cash_adj: 1.3082, avg_unlevered_beta_5y: 1.2569,
    cost_of_equity: 0.1045, wacc: 0.0938, debt_to_capital: 0.1645, effective_tax_rate: 0.0374,
    gross_margin: 0.1041, operating_margin_pretax: 0.0232, ebitda_margin: 0.0749, sbc_to_sales: 0.0084
  },
  retail_general: {
    regime: 'CYCLICAL_HARDWARE', firms: 23,
    levered_beta: 0.8052, unlevered_beta_cash_adj: 0.7809, avg_unlevered_beta_5y: 1.0479,
    cost_of_equity: 0.0754, wacc: 0.0727, debt_to_capital: 0.0736, effective_tax_rate: 0.1910,
    gross_margin: 0.3318, operating_margin_pretax: 0.0680, ebitda_margin: 0.1011, sbc_to_sales: 0.0134
  },
  restaurant_dining: {
    regime: 'CYCLICAL_HARDWARE', firms: 64,
    levered_beta: 0.9241, unlevered_beta_cash_adj: 0.7830, avg_unlevered_beta_5y: 1.0342,
    cost_of_equity: 0.0807, wacc: 0.0716, debt_to_capital: 0.2140, effective_tax_rate: 0.0992,
    gross_margin: 0.3224, operating_margin_pretax: 0.1579, ebitda_margin: 0.1947, sbc_to_sales: 0.0137
  },

  // 5. DEFENSIVE_DIVIDEND
  beverage_soft: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 27,
    levered_beta: 0.6415, unlevered_beta_cash_adj: 0.5755, avg_unlevered_beta_5y: 0.8205,
    cost_of_equity: 0.0681, wacc: 0.0633, debt_to_capital: 0.1707, effective_tax_rate: 0.0685,
    gross_margin: 0.5474, operating_margin_pretax: 0.2053, ebitda_margin: 0.2278, sbc_to_sales: 0.0048
  },
  food_processing: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 78,
    levered_beta: 0.6075, unlevered_beta_cash_adj: 0.4694, avg_unlevered_beta_5y: 0.5501,
    cost_of_equity: 0.0666, wacc: 0.0579, debt_to_capital: 0.3043, effective_tax_rate: 0.1037,
    gross_margin: 0.2323, operating_margin_pretax: 0.1063, ebitda_margin: 0.1525, sbc_to_sales: 0.0037
  },
  household_products: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 110,
    levered_beta: 0.8155, unlevered_beta_cash_adj: 0.7411, avg_unlevered_beta_5y: 0.8638,
    cost_of_equity: 0.0759, wacc: 0.0703, debt_to_capital: 0.1536, effective_tax_rate: 0.0650,
    gross_margin: 0.5104, operating_margin_pretax: 0.1862, ebitda_margin: 0.2234, sbc_to_sales: 0.0092
  },
  tobacco: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 10,
    levered_beta: 0.7943, unlevered_beta_cash_adj: 0.6903, avg_unlevered_beta_5y: 1.0234,
    cost_of_equity: 0.0749, wacc: 0.0694, debt_to_capital: 0.1868, effective_tax_rate: 0.1477,
    gross_margin: 0.6431, operating_margin_pretax: 0.4354, ebitda_margin: 0.4222, sbc_to_sales: 0.0050
  },
  retail_grocery_food: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 15,
    levered_beta: 1.1183, unlevered_beta_cash_adj: 0.8484, avg_unlevered_beta_5y: 0.4727,
    cost_of_equity: 0.0894, wacc: 0.0724, debt_to_capital: 0.3419, effective_tax_rate: 0.1222,
    gross_margin: 0.2631, operating_margin_pretax: 0.0229, ebitda_margin: 0.0540, sbc_to_sales: 0.0026
  },
  utility_general: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 14,
    levered_beta: 0.2394, unlevered_beta_cash_adj: 0.1491, avg_unlevered_beta_5y: 0.3530,
    cost_of_equity: 0.0502, wacc: 0.0436, debt_to_capital: 0.4490, effective_tax_rate: 0.1277,
    gross_margin: 0.4418, operating_margin_pretax: 0.2349, ebitda_margin: 0.3492, sbc_to_sales: 0.0035
  },
  power: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 46,
    levered_beta: 0.4824, unlevered_beta_cash_adj: 0.3146, avg_unlevered_beta_5y: 0.4132,
    cost_of_equity: 0.0610, wacc: 0.0501, debt_to_capital: 0.4258, effective_tax_rate: 0.1275,
    gross_margin: 0.4357, operating_margin_pretax: 0.2147, ebitda_margin: 0.3533, sbc_to_sales: 0.0043
  },
  telecom_services: {
    regime: 'DEFENSIVE_DIVIDEND', firms: 39,
    levered_beta: 0.6287, unlevered_beta_cash_adj: 0.3815, avg_unlevered_beta_5y: 0.4589,
    cost_of_equity: 0.0675, wacc: 0.0539, debt_to_capital: 0.4900, effective_tax_rate: 0.0340,
    gross_margin: 0.5882, operating_margin_pretax: 0.2047, ebitda_margin: 0.3470, sbc_to_sales: 0.0058
  },

  // 6. REIT_OR_NON_DCF
  reit_general: {
    regime: 'REIT_OR_NON_DCF', firms: 190,
    levered_beta: 0.6418, unlevered_beta_cash_adj: 0.4005, avg_unlevered_beta_5y: 0.6649,
    cost_of_equity: 0.0681, wacc: 0.0532, debt_to_capital: 0.4579, effective_tax_rate: 0.0158,
    gross_margin: 0.5808, operating_margin_pretax: 0.2464, ebitda_margin: 0.4379, sbc_to_sales: 0.0172
  },
  reit_retail: {
    regime: 'REIT_OR_NON_DCF', firms: 26,
    levered_beta: 0.6207, unlevered_beta_cash_adj: 0.4427, avg_unlevered_beta_5y: 0.8687,
    cost_of_equity: 0.0672, wacc: 0.0557, debt_to_capital: 0.3607, effective_tax_rate: 0.0160,
    gross_margin: 0.7861, operating_margin_pretax: 0.4025, ebitda_margin: 0.6717, sbc_to_sales: 0.0138
  }
};
```

---

## 5. Guardrails, Clamping y Corrección del Bug de Múltiplos

### 5.1. Tabla Estricta de Límites (`min`, `max`, `fallback`)

| Parámetro | `min` | `max` | `fallback` | Regla de Clamping / Justificación |
| :--- | :---: | :---: | :---: | :--- |
| **`beta`** ($\beta$) | `0.45` | `1.90` | Benchmark Damodaran (`0.91`–`1.42`) | Si `beta` es nulo, $\le 0.15$ o $> 2.5$, se usa el promedio sectorial de Damodaran ($\beta_L$ o $\beta_U$ apalancado con $D/E$ de la empresa acotado a `1.5`). |
| **`wacc`** ($WACC$, Pasada 1) | `0.060` ($6.0\%$) | `0.140` ($14.0\%$) | Benchmark sectorial Clamped | Incluso en Utilities (`wacc` Damodaran $4.36\%$), el piso de Simply Wall St ($6.0\%$) evita explosiones hiperbólicas en $1 / (WACC - g_n)$. En emergentes se permite techo de `0.160` ($16.0\%$). |
| **`ke`** ($K_e$, Costo Equity) | `0.065` ($6.5\%$) | `0.150` ($15.0\%$) | `0.085` ($8.5\%$) | Garantiza $K_e - g_n \ge 3.0\%$ en Financieras (Excess Return) y REITs (AFFO). |
| **`growth_rate_5y`** ($g_{5y}$) | `-0.050` ($-5.0\%$) | `0.220` ($22.0\%$) | $g$ por régimen (`0.05`–`0.10`) | Techos por régimen: `DEFENSIVE_DIVIDEND`: `10%`; `REIT`: `8%`; `CYCLICAL_HARDWARE`: `14%`; `FINANCIAL_FINTECH`: `20%`; `CAPEX_GROWTH` / `COMPOUNDER`: `22%`. |
| **`terminal_growth`** ($g_n$) | `0.020` ($2.0\%$) | `0.035` ($3.5\%$) | `0.025` ($2.5\%$) | Nunca puede superar el crecimiento nominal de largo plazo del PBI ni acercarse a menos de $2.5\%$ del $WACC$: $g_n \le \min(0.035, WACC - 0.025)$. |
| **`exit_fcf_multiple`** ($M_{\text{exit}}$) | `8.0x` | `26.0x` | $\frac{1 - g_n/\text{ROIC}}{WACC - g_n}$ | Acotado por régimen: Cíclicas `[8, 18]`, Defensivas `[10, 18]`, CapEx Tech `[12, 24]`, Compounders `[14, 26]`. Prohibido tomar `market_cap / fcf_ttm` crudo si el FCF actual está deprimido. |
| **`roe_terminal`** | $K_e$ | `0.180` ($18.0\%$) | $\max(K_e, 0.12)$ | En el Excess Return Model, ninguna entidad financiera sostiene $ROE > 18\%$ a perpetuidad sin atraer competencia o capital regulatorio adicional. |

---

### 5.2. Corrección Definitiva del Bug de Múltiplos (Caso `GOOGL` y Ancla de Mauboussin)

**Diagnóstico del Bug Actual en `carteraFundamentals.js` (líneas 288–292 y 406–407):**
1. En el código viejo, `basePe = clamp(overview.pe_forward ?? overview.pe_trailing ?? 20, 8, 45)`. Cuando Finnhub reporta un `pe_forward` distorsionado o un múltiplo de valle de ganancias (ej. $31.5\text{x}$ en `GOOGL` vs `pe_trailing` de $17.1\text{x}$), el motor proyecta además `forwardEps1y = eps_ttm * (1 + effectiveEpsGrowth)` y multiplica `forwardEps1y * pe_forward`, **duplicando el crecimiento** y convalidando cualquier burbuja de múltiplo.
2. En la línea 407, `bullPe = Math.max(pe_trailing, basePe * 1.15)` disparaba precios objetivos de $\$746$ en `GOOGL`.

**Ecuación Corregida de Valuación por Múltiplos (Teorema de Mauboussin & Miller-Modigliani):**
1. **Cálculo del Múltiplo P/E Justo Fundamental ($P/E_{\text{Mauboussin}}$):**
   Partiendo de $\text{FCF} = \text{NOPAT} \times (1 - g/\text{ROIC})$, el múltiplo teórico justificado por la creación de valor económico con *fade* hacia la madurez es:
   $$ROIC_{\text{eff}} = \text{clamp}(\text{roic} ?? \text{roe} ?? 0.14, \; 0.08, \; 0.35)$$
   $$g_{\text{sost}} = \text{clamp}(0.50 \times g_{5y} + 0.50 \times g_n, \; 0.02, \; \min(0.14, \; WACC - 0.015))$$
   $$P/E_{\text{Mauboussin}} = \text{clamp}\left(\frac{1 - \frac{g_{\text{sost}}}{ROIC_{\text{eff}}}}{WACC - g_{\text{sost}}}, \; 10.0, \; 30.0\right)$$
2. **Múltiplo de Mercado Limpio sin Duplicación ($P/E_{\text{mkt\_clean}}$):**
   - Si existen `pe_trailing > 0` y `pe_forward > 0`, jamás se usa el mayor sin control: se toma la media conservadora $\text{PE}_{\text{obs}} = \min(\text{pe\_trailing}, \; 0.50 \times \text{pe\_trailing} + 0.50 \times \text{pe\_forward})$.
   - Si solo existe uno de los dos, se usa ese valor acotado en $[8, 35]$.
3. **Múltiplo Objetivo Base Combinado ($P/E_{\text{target}}$):**
   Pondera $60\%$ el Múltiplo Justo Fundamental de Mauboussin (ancla teórica inmune a burbujas de precio) y $40\%$ el múltiplo observado limpio:
   $$P/E_{\text{target}} = \text{clamp}\left(0.60 \times P/E_{\text{Mauboussin}} + 0.40 \times \text{PE}_{\text{obs}}, \; 8.0, \; 32.0\right)$$
4. **Regla de Consistencia Temporal de EPS ($\text{EPS}_{\text{norm},0} \rightarrow \text{EPS}_1$):**
   - $\text{EPS}_{\text{base}} = \text{eps\_ttm}$ (o $\text{NOPAT}_{\text{norm}} / S_0$ en cíclicas / pérdidas temporales).
   - $\text{effective\_eps\_growth} = \text{clamp}\left(\frac{1 + \text{clamp}(g_{5y}, -0.05, 0.18)}{1 - \text{clamp}(\text{buyback\_yield} ?? 0, -0.05, 0.06)} - 1, \; -0.05, \; 0.22\right)$.
   - $\text{forward\_eps\_1y} = \text{EPS}_{\text{base}} \times (1 + \text{effective\_eps\_growth})$.
   - Como $\text{forward\_eps\_1y}$ ya está adelantado 1 año ($t=1$), al multiplicarlo por el múltiplo de equilibrio $P/E_{\text{target}}$ obtenemos el valor a fin del año 1, que se **descuenta 1 año a $K_e$** (o equivale a aplicar un múltiplo forward implícito $P/E_{\text{target}} / (1 + K_e)$):
     $$\text{fair\_value\_multiples} = \frac{\text{forward\_eps\_1y} \times P/E_{\text{target}}}{1 + K_e}$$
     $$\text{target\_price\_bear} = 0.85 \times \text{fair\_value\_multiples}, \quad \text{target\_price\_bull} = 1.15 \times \text{fair\_value\_multiples}$$

---

### 5.3. Resolución Matemática de los 3 Edge Cases Críticos

#### Caso A: `fcf_ttm <= 0` pero `nopat_ttm > 0` (Pico de CapEx o Capital de Trabajo Temporal)
- **Diagnóstico:** La empresa es operativamente rentable ($\text{EBIT}(1-t) > 0$), pero su flujo de caja libre contable fue negativo por una fuerte expansión de planta/servidores o acumulación puntual de inventarios. En el motor viejo (`if (!(fcf > 0)) return null`), el activo quedaba sin valuación.
- **Resolución Matemática (Damodaran, *R&D/Young Growth*):**
  Se reconstruye el flujo base sintético a partir del $\text{NOPAT}$ aplicando la tasa de reinversión sostenible del régimen ($RR_{\text{norm}} = \text{clamp}(g_{5y} / \text{clamp}(\text{roic} ?? 0.15, 0.10, 0.30), \; 0.25, \; 0.60)$):
  $$\text{FCF}_{\text{base},0} = \max\left(0.25 \times \text{nopat\_ttm}, \; \text{nopat\_ttm} \times (1 - RR_{\text{norm}}) - \text{sbc\_ttm}\right)$$
  Y durante los años $t = 1, 2$ se aplica una rampa de transición desde $\max(0, 0.30 \times \text{FCF}_{\text{base},0})$ hasta el $100\%$ de la senda proyectada en $t = 3 \dots 5$, sumando `+50 bps` de penalización automática al $WACC$ por riesgo de ejecución de CapEx.

#### Caso B: `fcf_ttm <= 0` y `nopat_ttm <= 0` (Empresa en Pérdidas Operativas — Regresión de Márgenes de Damodaran)
- **Diagnóstico:** Empresa en crecimiento temprano o en valle severo con EBIT negativo, pero con ingresos reales ($\text{revenue\_ttm} > 0$).
- **Resolución Matemática (Damodaran, *Valuing Young, Start-up and Growth Companies*, pp. 21–28, "Pathway to Profitability"):**
  Si $\text{revenue\_ttm} > 0$:
  1. Se obtiene el margen operativo pre-impuestos objetivo del sector en `DAMODARAN_SECTOR_BENCHMARKS` ($m_{\text{target}} = \text{benchmark.operating\_margin\_pretax}$, ej. $12.17\%$ en Químicas, $18.55\%$ pre-SBC en Internet Software, $15.34\%$ en MedTech).
  2. El margen operativo actual es $m_0 = \text{clamp}\left(\frac{\text{nopat\_ttm}}{\text{revenue\_ttm}}, \; -0.25, \; 0.0\right)$.
  3. Durante los años $t = 1 \dots 5$, los ingresos crecen con decaimiento $\text{Rev}_t = \text{Rev}_{t-1}(1 + g_t)$ y el margen operativo converge linealmente hacia $m_{\text{target}}$:
     $$m_t = m_0 + \frac{t}{5} \left(m_{\text{target}} - m_0\right)$$
     $$\text{NOPAT}_t = \text{Rev}_t \times m_t \times (1 - t_{\text{eff}} \times \mathbb{I}(m_t > 0))$$
     *(Respetando el escudo por quebrantos acumulados NOL de Damodaran p. 26: mientras $m_t \le 0$, impuestos $= 0$).*
  4. La reinversión anual se estima mediante el ratio $\text{Sales-to-Capital}$ sectorial ($\approx 1.8\text{x}$):
     $$\text{Reinvestment}_t = \max\left(0, \; \frac{\text{Rev}_t - \text{Rev}_{t-1}}{1.80}\right), \quad \text{FCF}_t = \text{NOPAT}_t - \text{Reinvestment}_t - \text{sbc\_ttm}$$
  5. En el Año 5, ya alcanzado el margen positivo $m_{\text{target}}$, el Valor Terminal se calcula sobre $\text{FCF}_{\text{steady},5} = \text{NOPAT}_5 \times \left(1 - \frac{g_n}{\text{clamp}(ROIC_{\text{sector}}, 0.12, 0.20)}\right)$, aplicando una penalización de $+150\text{ bps}$ al $WACC$ por riesgo de supervivencia/ejecución (Damodaran p. 42).

#### Caso C: `book_value_total <= 0` por Recompras Masivas de Acciones (Caso `MCD`, `SBUX`, `HD`, `ORCL`, `LOW`)
- **Diagnóstico (Mauboussin, *ROIC and Common Issues*, p. 14):** Cuando una empresa madura altamente rentable recompra acciones a múltiplos muy superiores a su valor libro durante años, la cuenta de *Treasury Stock* vuelve negativo el Patrimonio Neto contable (`totalShareholderEquity <= 0`). Esto rompe `roe` (da negativo o nulo aunque gane miles de millones) y hunde el denominador tradicional `debt + equity - cash` del ROIC.
- **Resolución Matemática:**
  Cuando `book_value_total <= 0` y `nopat_ttm > 0`:
  1. Se activa el flag `negative_equity_by_buybacks: true`.
  2. Se reconstruye el **Capital Invertido Operativo Imputado** ($IC_{\text{imputed}}$) descartando el patrimonio contable negativo y usando la base de deuda + piso de activos operativos sobre ventas:
     $$IC_{\text{imputed}} = \max\left(\text{total\_debt} - \max(0, \text{total\_cash} - 0.02 \times \text{revenue\_ttm}), \; 0.25 \times \text{revenue\_ttm}, \; 5 \times \text{nopat\_ttm}\right)$$
  3. El ROIC limpio se calcula como $\text{roic}_{\text{clean}} = \text{clamp}\left(\frac{\text{nopat\_ttm}}{IC_{\text{imputed}}}, \; 0.10, \; 0.45\right)$.
  4. Si por error alguna regla quisiera usar $BV_0$, se sustituye por el Patrimonio Económico Imputado $BV_{\text{econ},0} = \frac{\text{nopat\_ttm} / S_0}{\text{roic}_{\text{clean}}}$.

---

## 6. Contrato de Entrada/Salida y Pseudocódigo de `server/services/valuation/dcfEngine.js`

### 6.1. Firma Exacta y Compatibilidad Total (UI Actual + Flujo de 3 Pasadas C5.1)

El objeto retornado por `runIndustryDCF(rawAssetData, customAssumptions = null)` conserva **todas** las claves que hoy leen `CatalogView.jsx` y `AssetModal.jsx` (`blended_fair_value`, `upside_pct`, `margin_of_safety_pct`, `entry_buy_zone_below`, `signal`, `multiples_model`, `dcf_model`, `inputs`) y agrega el bloque `deterministic_dcf_base` / `assumptions_used` exigido por `C5.1_especificaci_n_de_arquitectura_dcf_llm.md`:

```javascript
// server/services/valuation/dcfEngine.js
import { DAMODARAN_META, DAMODARAN_SECTOR_BENCHMARKS } from './damodaranBenchmarks.js';

const clamp = (n, min, max) => Math.min(Math.max(n, min), max);
const round2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);

/**
 * Clasifica determinísticamente cualquier activo en uno de los 6 regímenes de valuación.
 * @param {Object} rawAssetData - Unión de cartera_assets + overview + statements + price
 * @returns {{ regime: string, benchmarkKey: string, overrideReason: string|null, dcfApplicable: boolean }}
 */
export function classifyValuationRegime(rawAssetData) {
  const assetClass = String(rawAssetData?.asset_class || 'stock').toLowerCase();
  const sector = String(rawAssetData?.sector || '').toLowerCase();
  const industry = String(rawAssetData?.industry || '').toLowerCase();
  const desc = String(rawAssetData?.description || '').toLowerCase();

  // Regla 0: Activos sin DCF corporativo (ETFs, Cripto, Bonos, Fondos)
  if (['etf', 'crypto', 'bond', 'fund', 'other'].includes(assetClass)) {
    return {
      regime: 'REIT_OR_NON_DCF',
      sub_mode: 'NON_CORPORATE_ASSET',
      benchmarkKey: 'total_market',
      overrideReason: `Exclusión por clase de activo (${assetClass})`,
      dcfApplicable: false
    };
  }

  // Regla 1: REITs y Real Estate
  if (sector.includes('real estate') || industry.includes('reit') || industry.includes('real estate')) {
    if (industry.includes('mortgage reit')) {
      return {
        regime: 'FINANCIAL_FINTECH',
        sub_mode: 'EXCESS_RETURN',
        benchmarkKey: 'financial_svcs_non_bank',
        overrideReason: 'Mortgage REIT valuado por Excess Return financiero',
        dcfApplicable: true
      };
    }
    return {
      regime: 'REIT_OR_NON_DCF',
      sub_mode: 'REIT_FFO',
      benchmarkKey: industry.includes('retail') ? 'reit_retail' : 'reit_general',
      overrideReason: null,
      dcfApplicable: true
    };
  }

  const ocf = Number(rawAssetData?.operating_cashflow_ttm);
  const ebitda = Number(rawAssetData?.ebitda_ttm);
  const nopat = Number(rawAssetData?.nopat_ttm);
  const fcf = Number(rawAssetData?.fcf_ttm);
  const mcap = Number(rawAssetData?.market_cap);
  const debt = Number(rawAssetData?.total_debt) || 0;
  const rev = Number(rawAssetData?.revenue_ttm);
  const dep = Number(rawAssetData?.depreciation_ttm);
  const roic = Number(rawAssetData?.roic);
  const opMargin = Number(rawAssetData?.operating_margin);

  // Regla 2: Redes de pagos puras y bolsas/datos financieros -> CAPITAL_LIGHT_COMPOUNDER
  const isPaymentNetworkOrExchange =
    industry.includes('financial exchanges') ||
    industry.includes('data processing') ||
    (opMargin >= 0.40 && roic >= 0.20 && nopat > 0 && ocf / nopat <= 1.35);

  if (isPaymentNetworkOrExchange) {
    return {
      regime: 'CAPITAL_LIGHT_COMPOUNDER',
      sub_mode: 'SBC_ADJUSTED_DCF',
      benchmarkKey: 'software_system_application',
      overrideReason: 'Red de pagos / intercambio capital-light sin riesgo crediticio en balance',
      dcfApplicable: true
    };
  }

  // Regla 2B: Financieras tradicionales y Fintechs puras
  const isFinancialSector =
    sector.includes('financial') ||
    sector.includes('finance') ||
    /(bank|insurance|thrift|consumer finance|capital markets|brokerage|asset management|credit services|reinsurance)/.test(industry);

  if (isFinancialSector) {
    const bKey = industry.includes('regional')
      ? 'banks_regional'
      : industry.includes('bank')
      ? 'bank_money_center'
      : industry.includes('insurance')
      ? 'insurance_general'
      : industry.includes('broker') || industry.includes('capital market')
      ? 'brokerage_investment_banking'
      : 'financial_svcs_non_bank';
    return {
      regime: 'FINANCIAL_FINTECH',
      sub_mode: 'EXCESS_RETURN',
      benchmarkKey: bKey,
      overrideReason: null,
      dcfApplicable: true
    };
  }

  // Regla 3: Override Cuantitativo para E-commerce / Tech con brazo financiero (MELI, PYPL, SQ)
  const fcfYield = mcap > 0 && Number.isFinite(fcf) ? fcf / mcap : 0;
  const cond3A = ebitda > 0 && ocf / ebitda > 1.45 && fcfYield > 0.075;
  const cond3B = nopat > 0 && fcf / nopat > 1.75 && debt / Math.max(ebitda, 1) > 2.20;
  const hasFintechText = /(fintech|mercado pago|loan portfolio|credit card|bnpl|digital bank|payment|wallet)/.test(`${industry} ${desc}`);
  const cond3C = hasFintechText && nopat > 0 && (ocf / nopat > 1.50 || fcf / nopat < 0.40);

  if (cond3A || cond3B || cond3C) {
    return {
      regime: 'FINANCIAL_FINTECH',
      sub_mode: 'HYBRID_FINTECH_EXCESS_RETURN',
      benchmarkKey: 'financial_svcs_non_bank',
      overrideReason: 'Override cuantitativo: OCF/FCF distorsionado por depósitos de terceros o cartera de crédito fintech',
      dcfApplicable: true
    };
  }

  // Regla 4: Separación CAPEX_GROWTH_TECH vs CAPITAL_LIGHT_COMPOUNDER
  const isTechOrCommOrInternetRetail =
    sector.includes('technology') ||
    sector.includes('communication') ||
    /(software|internet|interactive media|cloud|it services|e-commerce|direct marketing retail)/.test(industry);

  const capex = Number.isFinite(ocf) && Number.isFinite(fcf) ? Math.max(0, ocf - fcf) : 0;
  const capexToDep = dep > 0 ? capex / dep : 0;
  const capexToRev = rev > 0 ? capex / rev : 0;
  const fcfToNopat = nopat > 0 && Number.isFinite(fcf) ? fcf / nopat : 1;

  if (
    isTechOrCommOrInternetRetail &&
    !industry.includes('semiconductor') &&
    !industry.includes('telecom') &&
    ((capexToDep >= 1.45 && capexToRev >= 0.09) || (fcfToNopat <= 0.78 && capexToRev >= 0.10 && roic >= 0.12))
  ) {
    return {
      regime: 'CAPEX_GROWTH_TECH',
      sub_mode: 'NORMALIZED_GROWTH_CAPEX_DCF',
      benchmarkKey: 'software_internet',
      overrideReason: `Superciclo de CapEx detectado (CapEx/D&A=${capexToDep.toFixed(2)}x, CapEx/Ventas=${(capexToRev * 100).toFixed(1)}%)`,
      dcfApplicable: true
    };
  }

  // Regla 5: Defensivas / Dividendos / Utilities / Telecom
  if (
    sector.includes('staples') ||
    sector.includes('defensive') ||
    sector.includes('utilities') ||
    /(beverage|food|tobacco|household product|personal product|drug retail|hypermarket|super center|utility|utilities|power|telecom|managed health)/.test(industry)
  ) {
    const bKey = industry.includes('utility') || industry.includes('utilities')
      ? 'utility_general'
      : industry.includes('power')
      ? 'power'
      : industry.includes('telecom')
      ? 'telecom_services'
      : industry.includes('tobacco')
      ? 'tobacco'
      : industry.includes('beverage')
      ? 'beverage_soft'
      : 'household_products';
    return {
      regime: 'DEFENSIVE_DIVIDEND',
      sub_mode: 'GORDON_AND_TSY_DCF',
      benchmarkKey: bKey,
      overrideReason: null,
      dcfApplicable: true
    };
  }

  // Regla 6: Cíclicas, Semiconductores, Hardware, Energía, Materiales, Industriales, Consumo Cíclico
  if (
    sector.includes('energy') ||
    sector.includes('materials') ||
    sector.includes('industrial') ||
    sector.includes('consumer discretionary') ||
    sector.includes('cyclical') ||
    /(semiconductor|hardware|computer|communications equipment|electronic|oil|gas|mining|metal|steel|chemical|machinery|aerospace|auto|homebuilding|airline|marine|rail|trucking|hotel|restaurant|specialty retail)/.test(industry)
  ) {
    const bKey = industry.includes('semiconductor equip')
      ? 'semiconductor_equip'
      : industry.includes('semiconductor')
      ? 'semiconductor'
      : industry.includes('computer') || industry.includes('hardware')
      ? 'computers_peripherals'
      : industry.includes('oil') || industry.includes('gas')
      ? 'oil_gas_ep'
      : industry.includes('mining') || industry.includes('metal')
      ? 'metals_mining'
      : industry.includes('steel')
      ? 'steel'
      : industry.includes('chemical')
      ? 'chemical_specialty'
      : industry.includes('auto')
      ? 'auto_truck'
      : industry.includes('aerospace')
      ? 'aerospace_defense'
      : industry.includes('restaurant')
      ? 'restaurant_dining'
      : 'machinery';
    return {
      regime: 'CYCLICAL_HARDWARE',
      sub_mode: 'FULL_CYCLE_MARGIN_DCF',
      benchmarkKey: bKey,
      overrideReason: null,
      dcfApplicable: true
    };
  }

  // Default: Capital-Light Compounder (Software, SaaS, Pharma, Biotech, Servicios B2B)
  const bKey = industry.includes('biotech')
    ? 'drugs_biotechnology'
    : industry.includes('pharma')
    ? 'drugs_pharmaceutical'
    : industry.includes('health') || industry.includes('medical')
    ? 'healthcare_products'
    : 'software_system_application';

  return {
    regime: 'CAPITAL_LIGHT_COMPOUNDER',
    sub_mode: 'SBC_ADJUSTED_DCF',
    benchmarkKey: bKey,
    overrideReason: null,
    dcfApplicable: true
  };
}

/**
 * Ejecuta el motor DCF + Múltiplos parametrizado por régimen contable (Pasada 1 y Pasada 3).
 * @param {Object} rawAssetData - Datos fusionados del activo (overview + statements + price + metadata)
 * @param {Object|null} customAssumptions - Ajustes de la Pasada 2 LLM ({ apply_stress_test, suggested_growth_rate_5y_pct, suggested_wacc_penalty_bps })
 */
export function runIndustryDCF(rawAssetData, customAssumptions = null) {
  if (!rawAssetData || !(rawAssetData.current_price > 0)) return null;

  const classification = classifyValuationRegime(rawAssetData);
  const { regime, sub_mode, benchmarkKey, overrideReason, dcfApplicable } = classification;
  const benchmark = DAMODARAN_SECTOR_BENCHMARKS[benchmarkKey] || DAMODARAN_META.total_market_ex_financials;

  const price = Number(rawAssetData.current_price);
  const shares = Number(rawAssetData.shares_outstanding);

  if (!dcfApplicable || !(shares > 0)) {
    return {
      ticker: rawAssetData.ticker || null,
      current_price: price,
      dcf_applicable: false,
      regime,
      industry_model_used: sub_mode,
      override_reason: overrideReason,
      multiples_model: null,
      dcf_model: null,
      blended_fair_value: null,
      upside_pct: null,
      margin_of_safety_pct: null,
      entry_buy_zone_below: null,
      signal: 'N/A',
      deterministic_dcf_base: {
        industry_model_used: sub_mode,
        intrinsic_value_base: null,
        margin_of_safety_base_pct: null,
        math_verdict: 'N/A',
        assumptions_used: null
      }
    };
  }

  // 1. Cálculo de Ke y WACC con guardrails y respaldo Damodaran
  const rf = 0.041;
  const erp = 0.045;
  const country = String(rawAssetData.country || 'US').toUpperCase();
  const crp = ['AR', 'ARGENTINA'].includes(country)
    ? 0.055
    : ['BR', 'BRAZIL', 'MX', 'MEXICO', 'CL', 'CO', 'CN', 'CHINA'].includes(country)
    ? 0.025
    : 0.0;

  const rawBeta = Number(rawAssetData.beta);
  const betaEff = clamp(
    Number.isFinite(rawBeta) && rawBeta > 0.15 && rawBeta <= 2.5
      ? rawBeta
      : benchmark.levered_beta ?? 1.0,
    0.45,
    1.90
  );

  const keBase = clamp(rf + betaEff * erp + crp, 0.065, 0.150);
  const mcap = Number(rawAssetData.market_cap) || price * shares;
  const debt = Math.max(0, Number(rawAssetData.total_debt) || 0);
  const cash = Math.max(0, Number(rawAssetData.total_cash) || 0);
  const netDebt = debt - cash;
  const interest = Math.max(0, Number(rawAssetData.interest_expense_ttm) || 0);
  const taxRate = clamp(
    Number(rawAssetData.effective_tax_rate) ?? benchmark.effective_tax_rate ?? 0.21,
    0,
    0.35
  );
  const preTaxKd = debt > 0 && interest > 0 ? clamp(interest / debt, 0.03, 0.12) : 0.053;
  const afterTaxKd = preTaxKd * (1 - taxRate);
  const totalCap = mcap + debt;
  const waccBase = clamp(
    totalCap > 0 ? (mcap / totalCap) * keBase + (debt / totalCap) * afterTaxKd : keBase,
    0.060,
    0.140
  );

  // 2. Aplicación de ajustes de Pasada 3 (customAssumptions)
  const isStressed = Boolean(customAssumptions && customAssumptions.apply_stress_test !== false);
  const penaltyDelta = isStressed
    ? clamp((Number(customAssumptions.suggested_wacc_penalty_bps) || 0) / 10000, -0.020, 0.040)
    : 0;

  let wacc = clamp(waccBase + penaltyDelta, 0.060, 0.160);
  let ke = clamp(keBase + penaltyDelta, 0.065, 0.170);

  // 3. Normalización de ROIC y Book Value (Edge Case C: negative book value by buybacks)
  const rev = Math.max(0, Number(rawAssetData.revenue_ttm) || 0);
  const nopat = Number(rawAssetData.nopat_ttm) ?? (Number(rawAssetData.ebitda_ttm) || 0) * 0.72;
  const fcfRaw = Number(rawAssetData.fcf_ttm) ?? 0;
  const sbc = Math.max(0, Number(rawAssetData.sbc_ttm) || 0);
  const dep = Math.max(0, Number(rawAssetData.depreciation_ttm) || 0);
  const ocf = Number(rawAssetData.operating_cashflow_ttm) ?? (fcfRaw + dep);
  const rawBv = Number(rawAssetData.book_value_total);

  const excessCash = Math.max(0, cash - 0.02 * rev);
  const icFloor = Math.max(0.20 * rev, 0.05 * mcap, 1);
  const rawIc = debt + Math.max(0, rawBv || 0) - excessCash;
  const cleanRoic = clamp(
    Number(rawAssetData.roic) > 0 && rawBv > 0
      ? Number(rawAssetData.roic)
      : nopat > 0
      ? nopat / Math.max(rawIc, icFloor)
      : 0.12,
    0.06,
    0.45
  );

  // 4. Selección de tasa de crecimiento g_5y (Pasada 1 vs Pasada 3) y g_n
  const gCapByRegime = {
    FINANCIAL_FINTECH: 0.20,
    CAPEX_GROWTH_TECH: 0.22,
    CAPITAL_LIGHT_COMPOUNDER: 0.22,
    CYCLICAL_HARDWARE: 0.14,
    DEFENSIVE_DIVIDEND: 0.10,
    REIT_OR_NON_DCF: 0.08
  }[regime] || 0.18;

  const revGrowth = Number(rawAssetData.revenue_growth_yoy);
  const epsGrowth = Number(rawAssetData.earnings_growth_yoy);
  const rawGrowth = Number.isFinite(revGrowth)
    ? 0.6 * revGrowth + 0.4 * (Number.isFinite(epsGrowth) ? epsGrowth : revGrowth)
    : Number.isFinite(epsGrowth)
    ? epsGrowth
    : 0.07;

  const g5yBase = clamp(rawGrowth, 0.02, gCapByRegime);
  const g5y = isStressed && customAssumptions.suggested_growth_rate_5y_pct != null
    ? clamp(Number(customAssumptions.suggested_growth_rate_5y_pct) / 100, -0.05, gCapByRegime)
    : g5yBase;

  const gn = clamp(Number(rawAssetData.perpetual_growth) || 0.025, 0.020, Math.min(0.035, wacc - 0.025));
  const buybackYield = clamp(Number(rawAssetData.buyback_yield) || 0, -0.05, 0.06);
  const effectiveShares5y = shares * ((1 - 0.5 * buybackYield) ** 5);

  // 5. Cálculo Intrínseco según Régimen (incluyendo Edge Cases A y B)
  let intrinsicGordon = null;
  let intrinsicExitMultiple = null;
  let intrinsicBlended = null;
  let sumPv5y = 0;
  let weightIntrinsic = 0.50;
  let weightMultiples = 0.50;

  if (regime === 'FINANCIAL_FINTECH') {
    const bvPerShare0 = rawBv > 0 && rawBv / shares >= 0.15 * price
      ? rawBv / shares
      : Math.max(price * 0.25, (Math.max(Number(rawAssetData.eps_ttm) || 0, nopat / shares)) / 0.16);
    const roeRaw = clamp(Number(rawAssetData.roe) || (Number(rawAssetData.eps_ttm) || 0) / bvPerShare0 || 0.14, 0.04, 0.32);
    const roeStart = clamp(roeRaw * ((1 + g5y) / (1 + g5yBase)), 0.04, 0.32);
    const roeTerminal = clamp(0.60 * roeStart + 0.40 * ke, ke, 0.18);
    const divYield = clamp(Number(rawAssetData.dividend_yield) || 0, 0, 0.08);
    const retention = clamp(1 - (divYield * price) / Math.max(bvPerShare0 * roeStart, 0.01), 0.30, 0.85);

    let bvT = bvPerShare0;
    let pvExcessSum = 0;
    for (let t = 1; t <= 5; t++) {
      const roeT = roeStart + ((t - 1) / 5) * (roeTerminal - roeStart);
      const excessT = (roeT - ke) * bvT;
      pvExcessSum += excessT / ((1 + ke) ** t);
      bvT = bvT * (1 + roeT * retention);
    }
    const tvExcess = ((roeTerminal - ke) * bvT * (1 + gn)) / ((ke - gn) * ((1 + ke) ** 5));
    const excessReturnVal = Math.max(0, bvPerShare0 + pvExcessSum + tvExcess);

    intrinsicGordon = excessReturnVal;
    intrinsicExitMultiple = excessReturnVal;
    intrinsicBlended = excessReturnVal;
    sumPv5y = pvExcessSum * shares;
    weightIntrinsic = sub_mode === 'HYBRID_FINTECH_EXCESS_RETURN' ? 0.35 : 0.50;
    weightMultiples = 1 - weightIntrinsic;
  } else if (regime === 'REIT_OR_NON_DCF' && sub_mode === 'REIT_FFO') {
    const netInc = (Number(rawAssetData.eps_ttm) || 0) * shares;
    const ffoTtm = Math.max(ocf, netInc + dep, 0.01 * mcap);
    const affoPerShare0 = (0.85 * ffoTtm) / shares;
    let affoT = affoPerShare0;
    let pvAffoSum = 0;
    for (let t = 1; t <= 5; t++) {
      const gT = g5y * (1 - 0.25 * ((t - 1) / 4)) + gn * (0.25 * ((t - 1) / 4));
      affoT *= (1 + gT);
      pvAffoSum += affoT / ((1 + ke) ** t);
    }
    const pvTvAffo = (affoT * (1 + gn)) / ((ke - gn) * ((1 + ke) ** 5));
    const reitIntrinsic = Math.max(0, pvAffoSum + pvTvAffo);
    intrinsicGordon = reitIntrinsic;
    intrinsicExitMultiple = reitIntrinsic;
    intrinsicBlended = reitIntrinsic;
    sumPv5y = pvAffoSum * shares;
  } else {
    // Regímenes Basados en FCFF (2, 3, 4, 5) + Edge Cases A y B
    let fcfBase0 = fcfRaw - sbc;
    let lambda = 0.20;
    let exitMultBounds = [12, 24];

    if (nopat <= 0 && fcfRaw <= 0 && rev > 0) {
      // Edge Case B: Pérdidas operativas -> Convergencia de márgenes al sector Damodaran
      wacc = clamp(wacc + 0.015, 0.075, 0.160);
      const targetMargin = benchmark.operating_margin_pretax || 0.12;
      const m0 = clamp(nopat / rev, -0.25, 0);
      let revT = rev;
      const pvFcfs = [];
      for (let t = 1; t <= 5; t++) {
        const gT = g5y * (1 - 0.30 * ((t - 1) / 4)) + gn * (0.30 * ((t - 1) / 4));
        const nextRev = revT * (1 + gT);
        const mT = m0 + (t / 5) * (targetMargin - m0);
        const nopatT = nextRev * mT * (mT > 0 ? 1 - taxRate : 1);
        const reinvT = Math.max(0, (nextRev - revT) / 1.80);
        const fcfT = nopatT - reinvT - sbc;
        pvFcfs.push(fcfT / ((1 + wacc) ** t));
        revT = nextRev;
      }
      sumPv5y = pvFcfs.reduce((a, b) => a + b, 0);
      const nopat5 = revT * targetMargin * (1 - taxRate);
      const fcfSteady5 = Math.max(0, nopat5 * (1 - gn / 0.15) - sbc);
      const exitM = clamp((1 - gn / 0.15) / (wacc - gn), 10, 20);
      const pvTvG = (fcfSteady5 * (1 + gn)) / ((wacc - gn) * ((1 + wacc) ** 5));
      const pvTvM = (fcfSteady5 * exitM) / ((1 + wacc) ** 5);

      intrinsicGordon = Math.max(0, (sumPv5y + pvTvG - netDebt) / effectiveShares5y);
      intrinsicExitMultiple = Math.max(0, (sumPv5y + pvTvM - netDebt) / effectiveShares5y);
      intrinsicBlended = 0.5 * intrinsicGordon + 0.5 * intrinsicExitMultiple;
    } else {
      if (regime === 'CAPEX_GROWTH_TECH') {
        const capex = Math.max(0, ocf - fcfRaw);
        const maintCapex = Math.min(capex, 1.15 * dep);
        const growthCapex = Math.max(0, capex - maintCapex);
        fcfBase0 = Math.max(fcfRaw - sbc, Math.min(fcfRaw - sbc + 0.50 * growthCapex, 0.85 * (nopat - sbc)));
        lambda = 0.20;
        exitMultBounds = [12, 24];
        weightIntrinsic = 0.55;
        weightMultiples = 0.45;
      } else if (regime === 'CAPITAL_LIGHT_COMPOUNDER') {
        fcfBase0 = fcfRaw - sbc;
        if (nopat > sbc && fcfBase0 < 0.50 * (nopat - sbc)) {
          fcfBase0 = 0.50 * fcfBase0 + 0.50 * 0.85 * (nopat - sbc);
        }
        lambda = 0.15;
        exitMultBounds = [14, 26];
        weightIntrinsic = 0.55;
        weightMultiples = 0.45;
      } else if (regime === 'CYCLICAL_HARDWARE') {
        const mCurr = Number(rawAssetData.operating_margin) ?? (rev > 0 ? nopat / (rev * (1 - taxRate)) : 0.12);
        const m5y = Number(rawAssetData.avg_operating_margin_5y) ?? mCurr;
        const mSec = benchmark.operating_margin_pretax ?? 0.12;
        const mNorm = 0.50 * m5y + 0.30 * mCurr + 0.20 * mSec;
        const nopatNorm = rev > 0 ? rev * mNorm * (1 - taxRate) : nopat;
        const rrCycle = clamp(g5y / clamp(cleanRoic, 0.08, 0.25), 0.15, 0.60);
        fcfBase0 = nopatNorm * (1 - rrCycle) - sbc;
        lambda = 0.40;
        exitMultBounds = [8, 18];
        weightIntrinsic = 0.45;
        weightMultiples = 0.55;
      } else if (regime === 'DEFENSIVE_DIVIDEND') {
        fcfBase0 = Math.max(fcfRaw - sbc, 0.80 * nopat);
        lambda = 0.25;
        exitMultBounds = [10, 18];
        weightIntrinsic = 0.50;
        weightMultiples = 0.50;
      }

      // Edge Case A: fcfBase0 <= 0 pero nopat > 0 (Pico de CapEx)
      if (fcfBase0 <= 0 && nopat > 0) {
        wacc = clamp(wacc + 0.005, 0.060, 0.160);
        const rrNorm = clamp(g5y / clamp(cleanRoic, 0.10, 0.30), 0.25, 0.60);
        fcfBase0 = Math.max(0.25 * nopat, nopat * (1 - rrNorm) - sbc);
      }

      let fcfT = Math.max(0, fcfBase0);
      const pvFcfs = [];
      for (let t = 1; t <= 5; t++) {
        const gT = g5y * (1 - lambda * ((t - 1) / 4)) + gn * (lambda * ((t - 1) / 4));
        fcfT *= (1 + gT);
        pvFcfs.push(fcfT / ((1 + wacc) ** t));
      }
      sumPv5y = pvFcfs.reduce((a, b) => a + b, 0);

      const theoreticalExitMult = (1 - gn / clamp(cleanRoic, 0.10, 0.35)) / (wacc - gn);
      const exitMultiple = clamp(theoreticalExitMult, exitMultBounds[0], exitMultBounds[1]);

      const pvTvMultiple = (fcfT * exitMultiple) / ((1 + wacc) ** 5);
      const pvTvGordon = (fcfT * (1 + gn)) / ((wacc - gn) * ((1 + wacc) ** 5));

      intrinsicExitMultiple = Math.max(0, (sumPv5y + pvTvMultiple - netDebt) / effectiveShares5y);
      intrinsicGordon = Math.max(0, (sumPv5y + pvTvGordon - netDebt) / effectiveShares5y);
      intrinsicBlended = 0.50 * intrinsicExitMultiple + 0.50 * intrinsicGordon;
    }
  }

  // 6. Valuación por Múltiplos Corregida (Ancla de Mauboussin sin duplicar crecimiento)
  const gSust = clamp(0.50 * g5y + 0.50 * gn, 0.02, Math.min(0.14, wacc - 0.015));
  const peMauboussin = clamp((1 - gSust / clamp(cleanRoic, 0.08, 0.35)) / (wacc - gSust), 10.0, 30.0);

  const peTrailing = Number(rawAssetData.pe_trailing);
  const peForward = Number(rawAssetData.pe_forward);
  const peObs = peTrailing > 0 && peForward > 0
    ? clamp(Math.min(peTrailing, 0.5 * peTrailing + 0.5 * peForward), 8, 35)
    : peTrailing > 0
    ? clamp(peTrailing, 8, 35)
    : peForward > 0
    ? clamp(peForward, 8, 35)
    : peMauboussin;

  const targetPe = clamp(0.60 * peMauboussin + 0.40 * peObs, 8.0, 32.0);
  const epsBase = Number(rawAssetData.eps_ttm) > 0
    ? Number(rawAssetData.eps_ttm)
    : Math.max(0.01, (nopat > 0 ? nopat : rev * (benchmark.operating_margin_aftertax || 0.10)) / shares);

  const effectiveEpsGrowth = clamp((1 + clamp(g5y, -0.05, 0.18)) / (1 - buybackYield) - 1, -0.05, 0.22);
  const forwardEps1y = round2(epsBase * (1 + effectiveEpsGrowth));
  const fairValueMultiples = round2((forwardEps1y * targetPe) / (1 + ke));

  const multiplesModel = {
    effective_eps_growth_pct: round2(effectiveEpsGrowth * 100),
    forward_eps_1y: forwardEps1y,
    pe_mauboussin_justified: round2(peMauboussin),
    target_pe_used: round2(targetPe),
    target_price_bear: round2(fairValueMultiples * 0.85),
    fair_value_multiples: fairValueMultiples,
    target_price_bull: round2(fairValueMultiples * 1.15)
  };

  const dcfModel = {
    sum_pv_fcf_5y: round2(sumPv5y),
    net_debt: round2(netDebt),
    dcf_intrinsic_exit_multiple: round2(intrinsicExitMultiple),
    dcf_intrinsic_gordon: round2(intrinsicGordon),
    dcf_intrinsic_blended: round2(intrinsicBlended)
  };

  // 7. Consolidación Ponderada por Régimen y Señal
  const blendedFairValue = round2(
    weightMultiples * fairValueMultiples + weightIntrinsic * intrinsicBlended
  );
  const upsidePct = round2(((blendedFairValue - price) / price) * 100);
  const marginOfSafetyPct = blendedFairValue > 0
    ? round2(((blendedFairValue - price) / blendedFairValue) * 100)
    : null;

  let signal;
  if (upsidePct >= 20.0) signal = 'STRONG BUY';
  else if (upsidePct >= 12.0) signal = 'BUY';
  else if (upsidePct >= -8.0) signal = 'HOLD';
  else if (upsidePct >= -18.0) signal = 'REDUCE / TRIM';
  else signal = 'SELL';

  const assumptionsUsed = {
    wacc_pct: round2(wacc * 100),
    ke_pct: round2(ke * 100),
    growth_rate_5y_pct: round2(g5y * 100),
    terminal_growth_pct: round2(gn * 100),
    weight_intrinsic: weightIntrinsic,
    weight_multiples: weightMultiples,
    clean_roic_pct: round2(cleanRoic * 100),
    negative_equity_by_buybacks: Boolean(rawBv <= 0 && nopat > 0)
  };

  return {
    ticker: rawAssetData.ticker || null,
    current_price: price,
    dcf_applicable: true,
    regime,
    industry_model_used: sub_mode,
    override_reason: overrideReason,
    multiples_model: multiplesModel,
    dcf_model: dcfModel,
    blended_fair_value: blendedFairValue,
    upside_pct: upsidePct,
    margin_of_safety_pct: marginOfSafetyPct,
    entry_buy_zone_below: round2(blendedFairValue * 0.90),
    signal,
    inputs: {
      wacc: round2(wacc * 100) / 100,
      fcf_growth_5y: round2(g5y * 100) / 100,
      organic_eps_growth: round2(g5y * 100) / 100,
      buyback_yield: round2(buybackYield * 100) / 100,
      historical_pe: round2(targetPe),
      target_pe_bull: round2(targetPe * 1.15),
      exit_fcf_multiple: round2(peMauboussin),
      perpetual_growth: gn
    },
    deterministic_dcf_base: {
      industry_model_used: `${regime}:${sub_mode}`,
      intrinsic_value_base: blendedFairValue,
      margin_of_safety_base_pct: marginOfSafetyPct,
      math_verdict: signal,
      assumptions_used: assumptionsUsed
    }
  };
}
```

---

## 7. Resolución del "Problema Costco / Apple": Reverse DCF, Horizonte CAP Dinámico y los 4 Lentes de Inversión

### 7.1. Diagnóstico del "Problema Costco / Apple" (Ventaja Competitiva de Largo Plazo vs. DCF Corto)
En la literatura de Michael Mauboussin (*Expectations Investing* y *ROIC and Common Issues*, 2022), el valor de mercado de una empresa se descompone en Valor de Estado Estacionario ($\text{NOPAT}_0 / WACC$) más el Valor Presente de las Oportunidades de Crecimiento ($PVGO$), el cual depende de tres variables:
1. El spread de creación de valor ($\text{ROIC} - WACC$).
2. La magnitud de reinversión ($g = \text{ROIC} \times RR$).
3. El **Período de Ventaja Competitiva (*CAP — Competitive Advantage Period*)**, es decir, durante cuántos años $N$ puede la empresa sostener $\text{ROIC} > WACC$ antes de decaer al crecimiento de la economía ($g_n$).

En un DCF rígido de $N = 5$ años con tope de múltiplo en $32\text{x}$, franquicias de calidad excepcional y certidumbre casi de bono como **Costco (`COST`)**, **Apple (`AAPL`)**, **Visa (`V`)**, **Microsoft (`MSFT`)** o **Linde (`LIN`)** siempre lucen "sobrevaluadas" (`REDUCE` / `SELL`), porque el mercado les asigna racionalmente un **CAP de 10 a 15 años** gracias a sus costos de cambio, economías de escala o retorno por canibalización de acciones (`buyback_yield`).

Para resolverlo de forma determinista y sin inflar artificialmente empresas mediocres, el motor incorpora **3 mecanismos matemáticos complementarios**:

---

### 7.2. Mecanismo 1: Extensión Dinámica del Horizonte Explícito ($N = 5 \rightarrow 10$ años) por *Moat Score*

Antes de descontar los flujos de caja en los regímenes `CAPITAL_LIGHT_COMPOUNDER`, `CAPEX_GROWTH_TECH`, `DEFENSIVE_DIVIDEND` o empresas de consumo con ecosistema cerrado (`AAPL`, `COST`), el motor evalúa la condición de **Calidad Institucional (*Wide Moat Compounder*)**:

$$\text{is\_wide\_moat} = (\text{cleanRoic} \ge 0.18) \;\land\; \left(\frac{\text{net\_debt}}{\max(\text{ebitda\_ttm}, 1)} \le 2.0\right) \;\land\; \left(|\text{operating\_margin} - \text{avg\_operating\_margin\_5y}| \le 0.05\right)$$

*(Caso especial Retail Club / Ecosistema de alta rotación de capital como `COST` o `WMT`: si $\text{cleanRoic} \ge 0.15 \land \text{revenue\_ttm} / IC \ge 2.5 \land \text{beta} \le 0.90$, también activa `is_wide_moat = true`).*

Cuando `is_wide_moat === true`:
1. **Horizonte de Etapa 1 ($N_{\text{cap}}$):** Se extiende automáticamente de $N = 5$ a **$N = 10$ años** (con decaimiento suave desde $g_{5y}$ en $t=1\dots 5$ hacia $0.5 \times (g_{5y} + g_n)$ en $t=6\dots 10$).
2. **Prima de Certidumbre en Tasa de Descuento:** El tope de $\beta_{\text{eff}}$ para un *Wide Moat* con $\text{net\_debt} \le 0$ se suaviza en $-0.10$ puntos de Beta ($\approx -45\text{ bps}$ en $WACC$, respetando siempre el piso absoluto de $WACC \ge 6.0\%$).
3. **Techo de Múltiplo Justo de Mauboussin:** Se amplía el techo de $P/E_{\text{target}}$ de $32.0\text{x}$ a **$38.0\text{x}$** cuando $\text{cleanRoic} \ge 0.22$.

---

### 7.3. Mecanismo 2: Reverse DCF (*Expectations Investing* — Tasa Implícita y Años de CAP Implícitos)

En lugar de limitarse a estimar un Precio Justo desde supuestos históricos, `runIndustryDCF` ejecuta en cada corrida un **Reverse DCF por bisección numérica** ($16$ iteraciones en intervalo $[-0.10, +0.45]$, precisión $< 0.001\%$ en $< 0.05\text{ ms}$ de CPU) para responder dos preguntas inversas:

#### A. Tasa de Crecimiento Implícita a 5/10 años (`implied_growth_rate_pct`)
Dado el precio de mercado actual $P_0$, el flujo base normalizado $\text{FCF}_{\text{base},0}$ (o $BV_0$ y $ROE$ en financieras), el $WACC$ y la tasa perpetua $g_n$, despeja la tasa anual compuesta $g_{\text{implied}}$ tal que:
$$V_{\text{DCF}}(g_{\text{implied}}, WACC, N) = P_0$$

- **Brecha de Expectativas ($\text{expectations\_gap\_pct}$):**
  $$\text{expectations\_gap\_pct} = (g_{5y,\text{usado}} - g_{\text{implied}}) \times 100$$
  - Si $\text{expectations\_gap\_pct} > +2.0\%$: El mercado exige un crecimiento **menor** al que la empresa puede entregar fundamentalmente $\rightarrow$ **Expectativas Bajas / Oportunidad**.
  - Si $\text{expectations\_gap\_pct} < -3.0\%$: El precio actual exige un crecimiento heroico muy superior a la tasa base $\rightarrow$ **Expectativas Exigentes / Riesgo de Compresión de Múltiplo**.

#### B. Período de Ventaja Competitiva Implícito en el Precio (`implied_cap_years`)
Fijando la tasa de crecimiento fundamental de la empresa $g_{5y}$ y su $\text{cleanRoic}$, calcula **cuántos años $T \in [1, 25]$ de crecimiento extraordinario** está descontando hoy la cotización actual $P_0$ antes de que la empresa pase a crecimiento perpetuo $g_n$:
$$\text{implied\_cap\_years} = \arg\min_{T \in [1..25]} \left| V_{\text{DCF\_Gordon}}(g_{5y}, WACC, \text{horizon}=T) - P_0 \right|$$
*(Ejemplo práctico: en `COST` o `AAPL`, el Reverse DCF mostrará `implied_growth_rate_pct: 10.8%` o `implied_cap_years: 14`, permitiéndole al usuario y al LLM en la Pasada 2 ver al instante que la acción no está "rota", sino que el mercado le está reconociendo 14 años de ventaja competitiva).*

---

### 7.4. Mecanismo 3: Clasificador Determinista de los 4 Lentes de Inversión (`investment_lens`)

Para que el motor de señales y el filtro del catálogo no midan con la misma vara de Margen de Seguridad a una minera cíclica que a un *Compounder* de calidad, cada activo valuado recibe un **Lente Primario (`primary_lens`)**, un listado de lentes compatibles (`matched_lenses`) y **umbrales de señal adaptados al lente**:

| Lente (`primary_lens`) | Condición Matemática Exacta de Activación | Umbral `STRONG BUY` | Umbral `BUY` | Umbral `HOLD` | Lógica Financiera |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`1. COMPOUNDER_QARP`** *(Quality at a Reasonable Price)* | `is_wide_moat === true` $\lor$ ($\text{cleanRoic} \ge 0.18 \land g_{5y} \ge 0.07 \land \text{net\_debt\_to\_ebitda} \le 1.8 \land \text{operating\_margin} \ge 0.15$) | $\text{Upside} \ge +12\%$ *(o $g_{\text{implied}} \le 0.85 \times g_{5y}$)* | $\text{Upside} \ge +2\%$ *(precio justo o leve descuento)* | $-12\% \le \text{Upside} < +2\%$ | Como el negocio compone valor al $\sim 18\text{–}30\%$ de ROIC anual, comprarlo a Precio Justo ($\text{Upside} \ge +2\%$) ya rinde el costo de oportunidad más la creación de valor compuesta. |
| **`2. GARP`** *(Growth at a Reasonable Price)* | $g_{5y} \ge 0.12 \land \text{cleanRoic} \ge 0.12 \land \text{PEG}_{\text{eff}} = \frac{P/E_{\text{obs}}}{g_{5y} \times 100} \le 1.75$ | $\text{Upside} \ge +18\%$ | $\text{Upside} \ge +10\%$ | $-10\% \le \text{Upside} < +10\%$ | Empresas de alto crecimiento cuyo múltiplo actual no está desbocado respecto a su tasa de crecimiento ($\text{PEG} \le 1.75$). |
| **`3. DIVIDEND_SHIELD`** *(Escudo de Dividendos + Recompras)* | $\text{TSY}_0 = (\text{dividend\_yield} + \max(0, \text{buyback\_yield})) \ge 0.045 \land \text{beta}_{\text{eff}} \le 0.95 \land \text{fcf\_ttm} > 0$ | $\text{Upside} \ge +15\%$ | $\text{Upside} \ge +8\%$ | $-8\% \le \text{Upside} < +8\%$ | Retorno en efectivo directo al accionista $\ge 4.5\%$ anual respaldado por flujo de caja libre real y baja volatilidad. |
| **`4. DEEP_VALUE`** *(Valor Profundo / Cíclicas / Reversión)* | Activos en `CYCLICAL_HARDWARE`, `FINANCIAL_FINTECH` tradicional o cualquier empresa con $P/E_{\text{obs}} \le 12\text{x}$ que no califique en QARP/GARP | $\text{Upside} \ge +28\%$ ($\text{MoS} \ge 22\%$) | $\text{Upside} \ge +18\%$ ($\text{MoS} \ge 15\%$) | $-5\% \le \text{Upside} < +18\%$ | Exige un Margen de Seguridad alto ($\text{MoS} \ge 15\%\text{–}22\%$) para protegerse contra la ciclicidad macroeconómica y posibles *Value Traps*. |

---

### 7.5. Funciones Puras Adicionales para `server/services/valuation/dcfEngine.js`

```javascript
/**
 * Reverse DCF por bisección numérica: despeja g_implied dado el precio actual P_0,
 * y calcula los años de Ventaja Competitiva (implied_cap_years) descontados en P_0.
 */
export function runReverseDCF({
  currentPrice,
  fcfBase0,
  effectiveShares,
  netDebt,
  wacc,
  gn,
  lambda = 0.20,
  horizonYears = 5,
  expectedGrowth5y = 0.08,
  cleanRoic = 0.15
}) {
  if (!(currentPrice > 0) || !(fcfBase0 > 0) || !(effectiveShares > 0) || !(wacc > gn)) {
    return {
      implied_growth_rate_pct: null,
      expectations_gap_pct: null,
      implied_cap_years: null,
      steady_state_value_per_share: null,
      pvgo_pct_of_price: null
    };
  }

  // 1. Bisección para hallar g_implied en [-15%, +45%]
  const evalPriceAtGrowth = (gCandidate) => {
    let fcfT = fcfBase0;
    let sumPv = 0;
    for (let t = 1; t <= horizonYears; t++) {
      const gT = gCandidate * (1 - lambda * ((t - 1) / Math.max(1, horizonYears - 1)))
        + gn * (lambda * ((t - 1) / Math.max(1, horizonYears - 1)));
      fcfT *= (1 + gT);
      sumPv += fcfT / ((1 + wacc) ** t);
    }
    const tvGordon = (fcfT * (1 + gn)) / (wacc - gn);
    const pvTv = tvGordon / ((1 + wacc) ** horizonYears);
    return (sumPv + pvTv - netDebt) / effectiveShares;
  };

  let low = -0.15;
  let high = 0.45;
  for (let iter = 0; iter < 18; iter++) {
    const mid = 0.5 * (low + high);
    const modelPrice = evalPriceAtGrowth(mid);
    if (modelPrice < currentPrice) low = mid;
    else high = mid;
  }
  const impliedGrowth = clamp(0.5 * (low + high), -0.15, 0.45);
  const expectationsGap = expectedGrowth5y - impliedGrowth;

  // 2. Cálculo de implied_cap_years (T en 1..25 años usando expectedGrowth5y fijo)
  let bestCapYears = 1;
  let minDiff = Infinity;
  for (let capT = 1; capT <= 25; capT++) {
    let fcfT = fcfBase0;
    let sumPv = 0;
    for (let t = 1; t <= capT; t++) {
      fcfT *= (1 + expectedGrowth5y);
      sumPv += fcfT / ((1 + wacc) ** t);
    }
    const tv = (fcfT * (1 + gn)) / (wacc - gn);
    const valPerShare = (sumPv + tv / ((1 + wacc) ** capT) - netDebt) / effectiveShares;
    const diff = Math.abs(valPerShare - currentPrice);
    if (diff < minDiff) {
      minDiff = diff;
      bestCapYears = capT;
    }
  }

  // 3. Descomposición Miller-Modigliani: Steady-State Value vs PVGO (%)
  const nopatProxy = fcfBase0 / Math.max(0.25, 1 - gn / clamp(cleanRoic, 0.08, 0.35));
  const steadyStateEv = nopatProxy / wacc;
  const steadyStatePerShare = Math.max(0, (steadyStateEv - netDebt) / effectiveShares);
  const pvgoPct = clamp(((currentPrice - steadyStatePerShare) / currentPrice) * 100, -100, 95);

  return {
    implied_growth_rate_pct: round2(impliedGrowth * 100),
    expectations_gap_pct: round2(expectationsGap * 100),
    implied_cap_years: bestCapYears,
    steady_state_value_per_share: round2(steadyStatePerShare),
    pvgo_pct_of_price: round2(pvgoPct)
  };
}

/**
 * Clasifica el activo en los 4 Lentes de Inversión y determina la señal ajustada por calidad.
 */
export function evaluateInvestmentLenses({
  regime,
  isWideMoat,
  cleanRoic,
  g5y,
  peObs,
  dividendYield,
  buybackYield,
  betaEff,
  netDebtToEbitda,
  operatingMargin,
  upsidePct,
  expectationsGapPct
}) {
  const matchedLenses = [];
  const totalShareholderYield = Math.max(0, dividendYield || 0) + Math.max(0, buybackYield || 0);
  const pegEff = peObs > 0 && g5y > 0.01 ? peObs / (g5y * 100) : null;

  const isCompounderQarp =
    isWideMoat ||
    (cleanRoic >= 0.18 && g5y >= 0.07 && (netDebtToEbitda ?? 0) <= 1.8 && (operatingMargin ?? 0.15) >= 0.15);

  const isGarp = g5y >= 0.12 && cleanRoic >= 0.12 && pegEff !== null && pegEff <= 1.75;
  const isDividendShield = totalShareholderYield >= 0.045 && betaEff <= 0.95;
  const isDeepValue = upsidePct >= 18.0 || (peObs > 0 && peObs <= 12.5);

  if (isCompounderQarp) matchedLenses.push('COMPOUNDER_QARP');
  if (isGarp) matchedLenses.push('GARP');
  if (isDividendShield) matchedLenses.push('DIVIDEND_SHIELD');
  if (isDeepValue) matchedLenses.push('DEEP_VALUE');

  const primaryLens = isCompounderQarp
    ? 'COMPOUNDER_QARP'
    : isGarp
    ? 'GARP'
    : isDividendShield
    ? 'DIVIDEND_SHIELD'
    : 'DEEP_VALUE';

  // Umbrales de señal adaptados al Lente Primario
  const thresholds = {
    COMPOUNDER_QARP: { strongBuy: 12.0, buy: 2.0, hold: -12.0, trim: -20.0 },
    GARP:            { strongBuy: 18.0, buy: 10.0, hold: -10.0, trim: -18.0 },
    DIVIDEND_SHIELD: { strongBuy: 15.0, buy: 8.0,  hold: -8.0,  trim: -16.0 },
    DEEP_VALUE:      { strongBuy: 28.0, buy: 18.0, hold: -5.0,  trim: -15.0 }
  }[primaryLens];

  let signal;
  if (upsidePct >= thresholds.strongBuy || (isCompounderQarp && (expectationsGapPct ?? 0) >= 3.0 && upsidePct >= 0)) {
    signal = 'STRONG BUY';
  } else if (upsidePct >= thresholds.buy) {
    signal = 'BUY';
  } else if (upsidePct >= thresholds.hold) {
    signal = 'HOLD';
  } else if (upsidePct >= thresholds.trim) {
    signal = 'REDUCE / TRIM';
  } else {
    signal = 'SELL';
  }

  return {
    primary_lens: primaryLens,
    matched_lenses: matchedLenses,
    peg_effective: round2(pegEff),
    total_shareholder_yield_pct: round2(totalShareholderYield * 100),
    signal
  };
}
```

### 7.6. Campos Adicionales Expuestos en el Payload de Salida (Pasada 1 $\rightarrow$ Pasada 2 LLM)

Al integrarse la Sección 7 en `runIndustryDCF`, el objeto `deterministic_dcf_base` que recibe el LLM en la Pasada 2 incorpora los bloques `reverse_dcf` y `lenses`:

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

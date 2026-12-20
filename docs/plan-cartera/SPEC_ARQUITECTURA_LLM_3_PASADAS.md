# Especificación de Arquitectura: Sistema Híbrido de Valuación Financiera (DCF Determinístico por Industria + Auditoría Cualitativa LLM)

**Objetivo del Documento:** Definir la arquitectura técnica, el flujo de datos y el diseño de contratos y prompts para integrar un motor de análisis financiero asistido por IA (Multi-Proveedor) sobre datos fundamentales crudos almacenados en SQLite local y cálculos matemáticos deterministas basados en Aswath Damodaran (Enero 2026), Michael Mauboussin y GICS.

---

## 1. Visión General del Sistema (El Enfoque "Quantamental / Doble Check")

El sistema evita el error clásico de delegar cálculos matemáticos a los Modelos de Lenguaje (LLMs) y también supera la mayor limitación del análisis cuantitativo puro: **que todo DCF matemático mira por el espejo retrovisor**.

Un modelo DCF toma los flujos de caja históricos de la base de datos y asume que el futuro seguirá una curva similar. Si una empresa tiene números impecables en el balance cerrado pero enfrentó una regulación adversa, perdió un cliente clave o frenó una planta, comprar solo por el DCF implica caer en una **trampa de valor (*Value Trap*)**. A la inversa, franquicias con fosos económicos profundos (*Moats*) como Costco (`COST`), Apple (`AAPL`) o Visa (`V`) suelen aparecer falsamente caras en modelos estáticos de 5 años si no se evalúa el período durante el cual pueden componer capital por encima de su costo de oportunidad.

Para resolverlo, el sistema implementa una **arquitectura de validación cruzada en dos capas y tres pasadas**:

1. **Capa Cuantitativa (Motor Determinístico en Backend):** Calcula el Valor Intrínseco mediante modelos de Flujo de Caja Descontado (**DCF parametrizado por 6 regímenes contables de industria**), ejecuta un **Reverse DCF por bisección numérica** y clasifica el activo en **4 Lentes de Inversión** utilizando los datos crudos más recientes de la Base de Datos. Emite una señal matemática pura (`STRONG BUY`, `BUY`, `HOLD`, `REDUCE / TRIM`, `SELL`) adaptada a la calidad del negocio.
2. **Capa Cualitativa y Contextual (Auditoría LLM):** El LLM recibe el resultado del DCF Base junto con las expectativas implícitas en el precio actual (`reverse_dcf`), los lentes de inversión (`lenses`), los múltiplos crudos y las noticias recientes. Su rol es **auditar la validez de los supuestos del DCF frente a la realidad actual del negocio y contrastar las expectativas del mercado contra los hechos**, detectando riesgos u oportunidades no reflejados en el balance histórico.

---

## 2. Arquitectura del Motor de Análisis: El Flujo de 3 Pasadas (Sensibilización de Parámetros)

En lugar de pedirle al LLM que haga la cuenta matemática de un nuevo DCF en el aire (donde puede fallar con decimales o potencias de descuento de flujos), el sistema implementa un **flujo de "Sensibilización de Parámetros" en 3 pasadas**:

### Pasada 1: Cálculo Matemático Base + Reverse DCF + Lentes (Backend)
El motor lee la DB, identifica el régimen contable con `classifyValuationRegime`, ejecuta `runIndustryDCF` con supuestos fundamentales y complementa con `runReverseDCF` y `evaluateInvestmentLenses`:
* *Ejemplo:* Con crecimiento base proyectado del $11.5\%$ (`growth_rate_5y_pct`) y WACC del $8.4\%$, el Valor Intrínseco Base es **$228.50** frente a un precio actual de **$220.00** $\rightarrow$ Margen de Seguridad $+3.45\%$.
* *Reverse DCF:* El precio actual de mercado de $220.00 descuenta una tasa implícita de crecimiento a 5 años del **$9.8\%$** (`implied_growth_rate_pct`) y un horizonte de ventaja competitiva de **$12\text{ años}$** (`implied_cap_years`), con un brecha de expectativas favorable de $+1.7\%$ (`expectations_gap_pct`).
* *Lente Primario:* Clasificada como `COMPOUNDER_QARP` con señal matemática `BUY` (comprar un negocio con ROIC del $28\%$ a precio justo rinde el costo de oportunidad más la reinversión compuesta).

### Pasada 2: El Auditor Contextual (LLM)
Al LLM se le envía el resultado de la Pasada 1 (`deterministic_dcf_base` conteniendo supuestos, `reverse_dcf` y `lenses`), los ratios crudos de la DB y las noticias recientes. El LLM:
1. **Contrasta la tasa implícita en el precio:** Compara el $9.8\%$ de crecimiento implícito y los 12 años de ventaja competitiva que exige la cotización contra los catalizadores, riesgos competitivos y novedades operativas reales.
2. **Emite su dictamen cualitativo (`verdict`):** Por ejemplo, `BUY`, `HOLD` o `WAIT`.
3. **Sugiere ajustes paramétricos (`suggested_parameter_adjustments`):** En lugar de inventar un precio a ojo, propone variables a estresar: *"Dada la presión arancelaria reciente, el crecimiento a 5 años debería estresarse de $11.5\%$ a **$9.0\%$** y aplicar una penalización de WACC de **$+40\text{ bps}$** ($+0.40\%$)"*.

### Pasada 3: Doble Check y Recálculo Instantáneo (Backend)
El backend toma `suggested_growth_rate_5y_pct` y `suggested_wacc_penalty_bps`, los reinyecta en `runIndustryDCF(rawAssetData, customAssumptions)` (ejecución determinista en $< 0.1\text{ ms}$) y obtiene el **Valor Intrínseco Estresado**. La UI expone ambos escenarios lado a lado:
* **Valor Intrínseco Base (Matemático Puro):** $\$228.50$ (`BUY` bajo lente QARP)
* **Valor Intrínseco Estresado por Contexto (IA + DCF):** $\$198.20$ (`HOLD / WAIT - Margen agotado bajo estrés`)

---

### 2.1. Matriz de Decisión Cruzada (Scorecard in-App)

| Señal DCF Base (Matemática) | Auditoría LLM + DCF Estresado | Veredicto Final del Sistema | Interpretación Financiera |
| :--- | :--- | :--- | :--- |
| **Positiva** (`BUY` / `STRONG BUY`) | **Positiva / Neutra** (Tesis intacta) | **CONVICTION BUY** | Fundamentales sólidos, expectativas razonables y contexto despejado. Ambos DCF convalidan la entrada. |
| **Positiva** (`BUY` / `STRONG BUY`) | **Negativa** (Riesgos corto/med plazo) | **VALUE TRAP / WAIT** | Barata mirando el pasado, pero cara o justa al estresar el DCF con noticias actuales o expectativas exigentes. |
| **Neutra / Negativa** | **Muy Positiva** (Catalizador o foso amplio) | **GROWTH / HOLD** | Cara según historia reciente, pero con opcionalidad futura o foso competitivo que justifica mantener. |
| **Negativa** (`SELL` / `REDUCE`) | **Negativa** (Deterioro de tesis) | **STRONG SELL** | Activo caro en ambos escenarios y perdiendo calidad fundamental. Candidato directo a salida o rotación. |

---

## 3. Separación de Niveles de Análisis: Activo vs. Estrategia

### Nivel 1: Análisis Individual de Activo (Micro) — Alcance C5.2
* **Dónde vive:** Vista de detalle del Activo (`AssetModal.jsx`) y columna `Call IA` en Catálogo (`CatalogView.jsx`).
* **Input:** Snapshot crudo del activo desde DB + `deterministic_dcf_base` (con `reverse_dcf` y `lenses`) + Contexto/Noticias del ticker.
* **Acciones permitidas:** `BUY` | `HOLD` | `WAIT` | `SELL`. *(No existe "Rotar" en este nivel).*
* **Output esperado:** Validación de la tesis, auditoría del DCF, parámetros sugeridos para el DCF Estresado, riesgos y veredicto dual.

### Nivel 2: Comité de Portafolio y Estrategia (Macro) — Alcance C6
* **Dónde vive:** Vista de Portafolio y Radar de Oportunidades (`C6`).
* **Input:** Estructura objetivo de cartera, pesos de tenencia reales, liquidez y resumen consolidado de los veredictos de Nivel 1.
* **Acciones permitidas:** `MANTENER` | `REBALANCEAR` | `ROTAR` | `ACUMULAR`.
* **Lógica de "ROTAR":** Exclusiva de Nivel 2 cruzando activos reales de cartera con la Watchlist.

---

## 4. Especificación del Motor Cuantitativo por Industria (Pre-LLM)

El motor cuantitativo reside en `server/services/valuation/dcfEngine.js` y `server/services/valuation/damodaranBenchmarks.js`, sustituyendo fórmulas simplificadas por **6 Regímenes Contables de Industria** basados en la literatura de Damodaran (Enero 2026), Mauboussin y GICS (`SPEC_VALUACION_DCF.md` §1 a §7):

### 4.1. Los 6 Regímenes Contables y Overrides Cuantitativos
1. **`1. FINANCIAL_FINTECH` (Excess Return Model + Múltiplos P/E & P/B Justos):**
   - Prohibido usar FCFF, EBITDA o WACC (los depósitos distorsionan el flujo operativo).
   - Valúa el patrimonio neto mediante el Descuento de Retornos en Exceso ($BV_0 + \text{PV}(\text{Excess ROE})$) al costo de capital propio $K_e$.
   - **Override Regla 3 (Fintech con Float de Depósitos — `MELI`, `PYPL`, `SQ`):** Toda empresa clasificada como comercio o tecnología que cumpla $\text{OCF}/\text{EBITDA} > 1.45 \land \text{FCF Yield} > 7.5\%$ o divergencia FCF/NOPAT con deuda de fondeo es redirigida automáticamente a `FINANCIAL_FINTECH`.
   - **Exclusión Explícita:** Redes de pago puras sin riesgo crediticio ni depósitos (`V`, `MA`, `SPGI`, `MCO`) se excluyen de financieras y se enrutan a `CAPITAL_LIGHT_COMPOUNDER`.
2. **`2. CAPEX_GROWTH_TECH` (Superciclo de Inversión Tecnológica / IA / Cloud — `GOOGL`, `META`, `AMZN`):**
   - Se activa cuando $\text{CapEx}/\text{D\&A} \ge 1.45 \land \text{CapEx}/\text{Rev} \ge 9\%$, o $\text{FCF}/\text{NOPAT} \le 0.78 \land \text{ROIC} \ge 12\%$.
   - Separa *Maintenance CapEx* ($\le 1.15 \times \text{D\&A}$) de *Growth CapEx*, amortiza el exceso de ciclo al $50\%$ como reinversión normalizada y deduce el $100\%$ de `sbc_ttm` como gasto en efectivo real.
3. **`3. CAPITAL_LIGHT_COMPOUNDER` (Software, SaaS, Redes de Datos, MedTech de Alto ROIC — `MSFT`, `V`, `MA`, `NOW`):**
   - Negocios asset-light donde el CapEx físico es bajo pero la compensación en acciones (`sbc_ttm`) representa $15\%\text{–}35\%$ del flujo operativo. Descuenta `sbc_ttm` de $\text{FCF}_0$ y ajusta el múltiplo terminal de Mauboussin con `buyback_yield`.
4. **`4. CYCLICAL_HARDWARE` (Semiconductores, Energía, Minería, Industriales, Autos — `NVDA`, `TSM`, `CAT`, `XOM`):**
   - Aplica la Técnica 2 de Damodaran (*Relative Average Over Time*): normaliza flujos aplicando el margen operativo promedio de 5 años ($avg\_operating\_margin\_5y$) a los ingresos actuales para no sobrevaluar en el pico ni subvaluar en el valle. Aplica *Fade Rate* rápido ($\lambda = 0.40$).
5. **`5. DEFENSIVE_DIVIDEND` (Consumo Masivo, Salud Madura, Utilities, Telecom — `KO`, `PG`, `JNJ`, `WMT`, `NEE`):**
   - Flujos predecibles y bajo Beta. Combina $70\%$ FCFF Gordon con $30\%$ *Total Shareholder Yield DDM* ($TSY_0 = \text{dividend\_yield} + \text{buyback\_yield}$).
6. **`6. REIT_OR_NON_DCF` (Fideicomisos Inmobiliarios y Activos No Corporativos):**
   - **REITs (`sub_mode: 'REIT_FFO'`, ej. `O`, `AMT`, `PLD`):** La depreciación inmobiliaria distorsiona el Net Income. Valúa mediante **AFFO Descontado a $K_e$** y múltiplo $P/\text{FFO}$ justo.
   - **Vehículos No Corporativos (`etf`, `crypto`, `bond`, `fund`):** `dcf_applicable: false`. Emite `signal: 'N/A'` y expone métricas descriptivas sin forzar proyecciones de flujo corporativo.

---

### 4.2. Resolución del "Problema Costco / Apple" (Sección 7 de `SPEC_VALUACION_DCF.md`)

Para evitar calificar sistemáticamente como "caras" a franquicias extraordinarias que sostienen ventajas competitivas durante décadas, el motor incorpora 3 herramientas deterministas:

1. **Extensión Dinámica del Horizonte CAP ($N = 5 \rightarrow 10$ años) para Wide Moats:**
   - Se evalúa la condición de calidad: $\text{cleanRoic} \ge 0.18 \land \text{NetDebt/EBITDA} \le 2.0 \land |\text{margin} - \text{margin\_5y}| \le 0.05$ (o caso retail club de alta rotación como `COST`).
   - Si `is_wide_moat === true`, el horizonte explícito de ventaja competitiva se extiende a **$10\text{ años}$**, con suavización de beta ($-0.10$ si caja neta) y ampliación del techo de múltiplo Mauboussin a **$38.0\text{x}$**.
2. **Reverse DCF por Bisección Numérica (`runReverseDCF`):**
   - Resuelve en $< 0.05\text{ ms}$ la **tasa de crecimiento implícita en el precio actual** (`implied_growth_rate_pct`), la **brecha de expectativas** (`expectations_gap_pct`), los **años de ventaja competitiva implícitos** (`implied_cap_years`), y descompone el precio en **Valor de Estado Estacionario vs. PVGO (%)**.
3. **Clasificador de los 4 Lentes de Inversión (`evaluateInvestmentLenses`):**
   - **`COMPOUNDER_QARP`:** Compounding continuo a alto ROIC. Umbral de compra amplio: `STRONG BUY` $\ge +12\%$, `BUY` $\ge +2\%$.
   - **`GARP`:** Crecimiento $\ge 12\%$ con $\text{PEG} \le 1.75$. Umbral: `STRONG BUY` $\ge +18\%$, `BUY` $\ge +10\%$.
   - **`DIVIDEND_SHIELD`:** Retorno en efectivo al accionista $\ge 4.5\%$ y $\beta \le 0.95$. Umbral: `STRONG BUY` $\ge +15\%$, `BUY` $\ge +8\%$.
   - **`DEEP_VALUE`:** Cíclicas y financieras tradicionales. Exige margen de seguridad estricto para evitar trampas: `STRONG BUY` $\ge +28\%$, `BUY` $\ge +18\%$.

---

## 5. Arquitectura Técnica: Adaptador Multi-Proveedor (`server/services/llm/`)

El sistema utiliza el **Patrón Strategy / Adapter** sobre `fetch` nativo de Node 22+ (cero dependencias adicionales más allá de `@google/genai`):

1. **`gemini` (Cloud Default):** Usa `@google/genai` (`gemini-2.5-flash` / `pro`) con `responseSchema` estricto y lectura desde `process.env.GEMINI_API_KEY`.
2. **`openai_compatible` (Cloud Alternativo - Groq / DeepSeek / OpenRouter / LM Studio):** POST a `/v1/chat/completions` con `fetch` nativo. Permite alternar proveedores modificando solo URL base y API Key.
3. **`ollama` (100% Local en GPU AMD Radeon RX 6600 8GB VRAM):** Conecta a `http://127.0.0.1:11434/api/chat` con modelos instruct (`qwen2.5:7b` o `llama3.1:8b`) en cuantización de 4 bits (`Q4_K_M`). Se prohíben modelos destilados de razonamiento con esquema forzado para no bloquear los tokens de razonamiento.
4. **Control de Flujo:** Cola de lotes con `maxConcurrency: 2` (delay 3s) en Cloud y `maxConcurrency: 1` estricto en Ollama local.

---

## 6. Contratos de Datos (JSON Schemas)

### 6.1. Payload de Entrada al LLM (Pasada 1 $\rightarrow$ Pasada 2)
El objeto `deterministic_dcf_base` incorpora los resultados del motor de 6 regímenes, el Reverse DCF y los Lentes de Inversión (`SPEC_VALUACION_DCF.md` §7.6):

```json
{
  "ticker": "AAPL",
  "sector": "Technology",
  "industry": "Consumer Electronics",
  "country": "US",
  "raw_fundamentals": {
    "price": 220.00,
    "market_cap": 3350000000000,
    "shares_outstanding": 15200000000,
    "pe_trailing": 32.4,
    "pe_forward": 27.8,
    "roic": 0.284,
    "beta": 1.05,
    "total_debt": 105000000000,
    "total_cash": 65000000000,
    "revenue_ttm": 391000000000,
    "nopat_ttm": 102000000000,
    "fcf_ttm": 108000000000,
    "operating_cashflow_ttm": 118000000000,
    "depreciation_ttm": 11500000000,
    "sbc_ttm": 11000000000,
    "book_value_total": 62000000000,
    "dividend_yield": 0.005,
    "buyback_yield": 0.033,
    "operating_margin": 0.312,
    "avg_operating_margin_5y": 0.301,
    "revenue_growth_yoy": 0.062
  },
  "deterministic_dcf_base": {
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
  },
  "recent_context_and_news": [
    "2026-10-18: Lanzamiento de nuevas funciones de IA integradas en dispositivos impulsando el ciclo de renovación de hardware.",
    "2026-10-05: Presión regulatoria moderada en la tienda de aplicaciones de la Unión Europea."
  ]
}
```

### 6.2. Esquema de Salida Estricto del LLM (`SUGGESTION_SCHEMA` - Pasada 2)
> **Instrucción Clave para el Auditor LLM:** El auditor **debe contrastar la tasa implícita en la cotización (`reverse_dcf.implied_growth_rate_pct`) y el período de ventaja competitiva implícito (`reverse_dcf.implied_cap_years`)** contra los catalizadores y noticias recientes de la empresa. Si el mercado exige un crecimiento modesto ($9.8\%$) para un negocio con foso amplio, el auditor no debe forzar recortes agresivos a menos que detecte deterioro operativo estructural.

```json
{
  "provider": "gemini",
  "model": "gemini-2.5-flash",
  "analysis_level": "ASSET_INDIVIDUAL",
  "verdict": {
    "math_dcf_signal": "BUY",
    "llm_contextual_signal": "BUY",
    "final_combined_action": "CONVICTION_BUY",
    "confidence_score": 0.88,
    "has_divergence": false
  },
  "dcf_audit": {
    "assumptions_validity": "REALISTIC",
    "critique": "El Reverse DCF indica que el mercado descuenta un crecimiento del 9.8% anual y 12 años de ventaja competitiva. El foso económico en servicios y hardware, sumado al programa masivo de recompra de acciones (buyback yield 3.3%), valida plenamente el horizonte de 10 años y hace conservador el supuesto base del 11.5%.",
    "suggested_parameter_adjustments": {
      "apply_stress_test": true,
      "suggested_growth_rate_5y_pct": 10.5,
      "suggested_wacc_penalty_bps": 20,
      "rationale": "Leve ajuste preventivo por incertidumbre regulatoria en Europa, llevando el crecimiento a 10.5% y +20 bps de WACC."
    }
  },
  "qualitative_synthesis": {
    "bull_case": "Ecosistema cautivo con ROIC superior al 28%, retorno masivo al accionista vía recompras y ciclo de renovación impulsado por IA.",
    "bear_case": "Litigios antimonopolio en tiendas de aplicaciones y desaceleración en mercados emergentes.",
    "short_medium_term_impact": "El brecha de expectativas (+1.7%) protege contra caídas bruscas de múltiplos en los próximos trimestres."
  }
}
```

### 6.3. Objeto Final Persistido en Base de Datos (Tras Pasada 3 en Backend)
```json
{
  "ticker": "AAPL",
  "price_at_analysis": 220.00,
  "valuation_comparison": {
    "base_math_dcf": {
      "intrinsic_value": 228.50,
      "margin_of_safety_pct": 3.45,
      "signal": "BUY",
      "primary_lens": "COMPOUNDER_QARP",
      "implied_growth_rate_pct": 9.8
    },
    "stressed_context_dcf": {
      "intrinsic_value": 212.40,
      "margin_of_safety_pct": -3.45,
      "signal": "HOLD",
      "adjusted_growth_pct": 10.5,
      "adjusted_wacc_pct": 8.6
    }
  },
  "llm_audit": { "...datos de SUGGESTION_SCHEMA..." }
}
```

---

## 7. Hoja de Ruta de Implementación

1. **Paso 1 (Motor Cuantitativo DCF por Industria):** Implementar `server/services/valuation/damodaranBenchmarks.js` (parámetros de Enero 2026) y `server/services/valuation/dcfEngine.js` con sus cuatro funciones puras: `classifyValuationRegime`, `runIndustryDCF`, `runReverseDCF` y `evaluateInvestmentLenses`.
2. **Paso 2 (Adaptador Multi-Proveedor + Cola):** Crear `server/services/llm/llmAdapter.js` con soporte para `gemini`, `ollama` y `openai_compatible` con control de concurrencia y pausa de aprobación humana previa.
3. **Paso 3 (Orquestador de las 3 Pasadas):** Crear `server/services/carteraLlmService.js` ejecutando la Pasada 1 (Base + Reverse DCF + Lenses) $\rightarrow$ Pasada 2 (Auditoría contextual) $\rightarrow$ Pasada 3 (DCF Estresado) y persistiendo en `cartera_llm_suggestions`.
4. **Paso 4 (UI Dual en Catálogo y Modal):**
   * Columna `Call IA` en `CatalogView.jsx` con badge de lente primario y veredicto combinado.
   * Pestaña `IA` en `AssetModal.jsx` con comparativa lado a lado (Base vs. Estresado), Scorecard y bloque de Expectativas de Mercado (Reverse DCF y PVGO).

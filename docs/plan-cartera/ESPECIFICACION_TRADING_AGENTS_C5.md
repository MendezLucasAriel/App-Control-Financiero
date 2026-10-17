# ESPECIFICACIÓN TÉCNICA (FASE C5): ARQUITECTURA DE DEBATE MULTI-PERSPECTIVA ("TRADING AGENTS") Y TRIPLE SEÑAL DE INVERSIÓN

> **Fase de aplicación principal:** `C5` (`docs/plan-cartera/C5_calls_llm.md`) y visualización comparativa en `C6` (`docs/plan-cartera/C6_vistas.md`).  
> **Inspiración:** Framework open-source `TauricResearch/TradingAgents` (`trading-agents.ai` / Alpha Vantage), adaptado para ejecutarse localmente sobre nuestro motor cuantitativo DCF/Múltiplos (`C2`) y Gemini (`C5`), para **cualquier activo del catálogo** (sin restricción al NASDAQ-100 y sin consumir cuota extra de Alpha Vantage).

---

## 1. Visión General: Las 3 Columnas de Decisión ("Triple Call")

En la vista de **Catálogo**, **Resumen de Posiciones** y **Watchlists**, cada activo presenta tres señales complementarias lado a lado:

| Columna UI | Campo en Backend | Naturaleza | Valores Posibles |
| :--- | :--- | :--- | :--- |
| **1. Tu Call** | `asset.my_call` | Decisión humana soberana del inversor (editable manualmente o aceptando una sugerencia). | `BUY`, `HOLD`, `HOLD_ROTATE` (`HOLD → ROTAR`), `SELL` |
| **2. Señal DCF / Cuant.** | `asset.fundamentals.valuation.signal` | Regla algorítmica determinista 100% matemática (50% Múltiplos con recompra + 50% DCF a 5 años, introducida en **C2** según [`ESPECIFICACION_VALUACION_DCF.md`](./ESPECIFICACION_VALUACION_DCF.md)). | `STRONG BUY`, `BUY`, `HOLD`, `REDUCE / TRIM`, `SELL` |
| **3. Call IA (Debate)** | `asset.llm_suggestion.suggested_call` | Veredicto del *Portfolio Manager* tras el debate estructurado *Bull vs. Bear* sobre fundamentales, valuación DCF y marco del inversor (**C5**). | `BUY`, `HOLD`, `HOLD_ROTATE` (`HOLD → ROTAR`), `SELL` |

---

## 2. Arquitectura del Prompt y Respuesta Estructurada en C5 (Estilo *TradingAgents*)

En lugar de pedirle al LLM un resumen plano en un único párrafo, el servicio `carteraLlm.js` (Fase C5) estructura el análisis simulando la mesa de inversión de **TradingAgents** en una única llamada JSON estructurada (`responseSchema`):

### 2.1 Roles internos simulados en el análisis
1. **Fundamentals & Quality Analyst (Analista de Calidad):** Evalúa ROIC, ROE, márgenes (`gross_margin`, `operating_margin`, `net_margin`), generación de caja (`fcf_yield`), solvencia (`net_debt_to_ebitda`) y efecto canibalización (`buyback_yield`).
2. **Valuation & DCF Analyst (Analista de Valuación):** Contrasta el precio actual ($P_0$) contra el **Precio Justo por Múltiplos**, el **Valor Intrínseco DCF**, el **Valor Justo Ponderado**, el **Margen de Seguridad (`MoS %`)**, la **Buy Zone** y el consenso de analistas (`analyst_target`, `ev_to_ebitda`, `pe_forward`, `pe_trailing`, `peg`).
3. **Bull Researcher (Abogado Alcista):** Construye los 2–3 argumentos más fuertes a favor de comprar/mantener el activo hoy.
4. **Bear & Risk Researcher (Abogado Bajista y Gestión de Riesgo):** Identifica los 2–3 riesgos principales (compresión de múltiplos, deuda neta, desaceleración de ingresos/EPS, valuación exigente).
5. **Portfolio Manager (Veredicto Final):** Pondera el debate *Bull vs. Bear* contra el **Marco de Análisis del Usuario** (ej. *"capital-light, ROIC alto, ventaja competitiva, UCITS cuando hay dividendos"*) y las candidatas de las Watchlists (para evaluar `HOLD_ROTATE`), emitiendo el `suggested_call` final y el nivel de convicción (`confidence`: `'high' | 'medium' | 'low'`).

### 2.2 Estructura JSON devuelta por el proveedor LLM (`rationale` enriquecido)
Además de los campos base de `cartera_llm_suggestions` (`suggested_call`, `confidence`, `summary`, `rationale`, `rotate_to_ticker`), el campo `rationale` (o JSON estructurado renderizado en el modal) desglosa:
- **`quality_view`**: Lectura de calidad del negocio y balance (ROIC, márgenes, Deuda Neta/EBITDA, recompras).
- **`valuation_view`**: Lectura del modelo DCF/Múltiplos vs. precio actual y consenso.
- **`bull_case`**: Puntos clave de la tesis alcista.
- **`bear_case`**: Puntos clave de la tesis bajista y riesgos.
- **`pm_verdict`** (`summary`): Síntesis ejecutiva del Portfolio Manager explicando por qué gana el caso Bull, Bear o la rotación hacia `rotate_to_ticker`.

---

## 3. Datos Públicos Enviados al LLM en C5 (`publicAssetSnapshot`)

Gracias a que **C2** guarda tanto las métricas operativas como el motor completo de [`ESPECIFICACION_VALUACION_DCF.md`](./ESPECIFICACION_VALUACION_DCF.md), el snapshot público que C5 le envía al LLM incluye (sin gastar llamadas adicionales a Alpha Vantage ni exponer jamás datos privados de tenencia):

- **Identificación:** `ticker`, `exchange`, `name`, `asset_class`, `sector`, `industry`.
- **Precio y Rango 52 semanas:** `price`, `currency`, `week_52_high`, `week_52_low`.
- **Calidad y Crecimiento:** `roic`, `roe`, `gross_margin`, `operating_margin`, `net_margin`, `revenue_growth_yoy`, `earnings_growth_yoy`, `dividend_yield`, `buyback_yield`.
- **Solvencia:** `market_cap`, `total_cash`, `total_debt`, `net_debt`, `ebitda_ttm`, `net_debt_to_ebitda`.
- **Múltiplos y Consenso:** `pe_trailing`, `pe_forward`, `peg`, `ev_to_ebitda`, `fcf_yield`, `analyst_target`, `upside`, `recommendations`.
- **Salidas del Motor DCF / Múltiplos (C2):**
  - `fair_value_multiples`, `target_price_bear`, `target_price_bull`
  - `dcf_intrinsic_exit_multiple`, `dcf_intrinsic_gordon`, `dcf_intrinsic_blended`
  - `blended_fair_value`, `valuation_upside_pct`, `margin_of_safety_pct`, `entry_buy_zone_below`, `valuation_signal`, `wacc`.

---

## 4. Referencia Externa Opcional a `trading-agents.ai`

En el modal de detalle del activo (`AssetModal.jsx` en C5), para acciones de EE.UU. (`US`, `NASDAQ`, `NYSE`), se puede incluir un enlace externo informativo (`target="_blank" rel="noopener noreferrer"`) hacia `https://trading-agents.ai/` para cuando el usuario quiera contrastar manualmente el reporte de la plataforma web oficial de Tauric Research / Alpha Vantage en el navegador.

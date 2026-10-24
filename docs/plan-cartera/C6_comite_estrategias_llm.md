# C6 · Comité de Portafolio y Evaluación de Estrategias con IA (Nivel 2: Macro)

**Estado:** `ESPECIFICACIÓN DE ARQUITECTURA PARA C6`
**Dependencias:** Requiere `C5_llm_analisis.md` (Nivel 1 Micro por activo: `dcfEngine.js` + `llmAdapter.js`) y `C6_vistas.md` (`carteraPortfolio.js` -> `aggregatePortfolio` con `% Total Cartera`, `% Plataforma` y `Cash`).

---

## 1. Separación Arquitectónica: Nivel 1 (Micro / C5) vs. Nivel 2 (Macro / C6)

| Dimensión | Nivel 1: Auditoría Micro de Activo (`C5_llm_analisis.md`) | Nivel 2: Comité Macro de Portafolio (`C6_comite_estrategias_llm.md`) |
| :--- | :--- | :--- |
| **Unidad de Análisis** | 1 Activo individual aislado (`AAPL`, `MELI`, `VWRA.L`). | La Cartera consolidada completa (`Posiciones + Cash`) vs. *Watchlists* y *Estrategia Objetivo*. |
| **Privacidad / Datos Enviados** | Solo datos públicos del activo y su `deterministic_dcf_base`. **Cero pesos o tenencias.** | **Solo porcentajes relativos (`weight_pct`, `platform_weight_pct`, `cash_weight_pct`)**, métricas de valuación/calidad y veredictos de Nivel 1. **Jamás montos en dólares, cantidades ni nombres de cuentas.** |
| **Señales de Salida** | `'BUY' \| 'HOLD' \| 'WAIT' \| 'SELL'` | `'MANTENER' \| 'REBALANCEAR' \| 'ROTAR' \| 'ACUMULAR'` |
| **Dónde vive en la UI** | `CatalogView.jsx` (columna `Call IA`) y `AssetModal.jsx` (pestaña `IA`). | `SummaryView.jsx` (panel/modal **"Comité de Cartera IA"** y comparador de Estrategias). |

---

## 2. Las 4 Señales Estratégicas del Comité Macro (Nivel 2)

A diferencia del Nivel 1 (que evalúa si una empresa es buena y está barata en sí misma), el Comité de Nivel 2 evalúa el **Costo de Oportunidad y el Riesgo de Concentración** dentro del portafolio:

1. **`MANTENER`:** La posición actual está alineada con el peso objetivo de la estrategia, su tesis de Nivel 1 sigue intacta (`BUY` o `HOLD`) y no presenta sobre-concentración de sector o divisa.
2. **`ACUMULAR`:** El activo tiene alta convicción en Nivel 1 (`CONVICTION_BUY` / lente `COMPOUNDER_QARP` o `DEEP_VALUE`), su peso actual en la cartera está **por debajo** del objetivo estratégico y hay `cash_weight_pct` disponible.
3. **`REBALANCEAR` (*Trim / Take Profit Parcial*):** El activo sigue siendo de alta calidad fundamental, pero su crecimiento de precio lo llevó a superar el límite máximo de concentración prudente en la cartera (ej. $> 20\%$ del total) o su Margen de Seguridad DCF cayó a zona de sobrevaluación (`< -15%`). Sugiere recortar el excedente sin cerrar la posición.
4. **`ROTAR` (*Costo de Oportunidad Posición vs. Watchlist / Radar*):**
   - Cruza un activo en cartera cuyo potencial ya se agotó (ej. `WAIT` / `SELL` en Nivel 1, ROIC deteriorándose o `Margin of Safety < -20%`) contra un candidato de las **Watchlists** (o del **Radar de Oportunidades `C6_radar_oportunidades.md`**) que pertenezca a una categoría/lente equivalente o complementaria y tenga veredicto `CONVICTION_BUY` con mayor retorno esperado ajustado por riesgo.

---

## 3. Payload Sanitizado de Portafolio (`publicPortfolioSnapshot`)

Para respetar la regla de privacidad estricta (`AGENTS.md` §7 y §11), el backend construye el payload a partir de `aggregatePortfolio()` reemplazando todos los montos absolutos por **pesos porcentuales (`0` a `100 %`)**:

```json
{
  "strategy_profile": {
    "name": "Crecimiento Compuesto + Núcleo Indexado",
    "max_single_stock_weight_pct": 15.0,
    "target_cash_range_pct": [5.0, 15.0],
    "target_allocations_by_category": {
      "ETF Core": 45.0,
      "Compounders US": 35.0,
      "Fintech / Emergentes": 10.0,
      "Cash": 10.0
    }
  },
  "portfolio_metrics": {
    "positions_count": 8,
    "cash_weight_pct": 12.5,
    "weighted_avg_roic_pct": 21.4,
    "weighted_avg_pe_forward": 22.8,
    "sector_weights_pct": {
      "Technology": 42.0,
      "Financial Services": 18.5,
      "Broad Market ETF": 27.0
    }
  },
  "current_holdings": [
    {
      "ticker": "MSFT",
      "category": "Compounders US",
      "weight_total_pct": 18.4,
      "unrealized_return_pct": 34.2,
      "level1_verdict": "GROWTH_HOLD",
      "primary_lens": "COMPOUNDER_QARP",
      "margin_of_safety_base_pct": -4.2,
      "margin_of_safety_stressed_pct": -8.5,
      "roic_pct": 29.1
    }
  ],
  "watchlist_candidates": [
    {
      "ticker": "COST",
      "watchlist_name": "Compounders en Espera",
      "level1_verdict": "CONVICTION_BUY",
      "primary_lens": "COMPOUNDER_QARP",
      "margin_of_safety_base_pct": 6.5,
      "roic_pct": 24.8,
      "expectations_gap_pct": 2.3
    }
  ]
}
```

---

## 4. Contrato de Salida del Comité Macro (`PORTFOLIO_COMMITTEE_SCHEMA`)

```json
{
  "portfolio_health_score": 82,
  "executive_diagnosis": "Cartera con excelente calidad fundamental (ROIC ponderado 21.4%), pero con sobre-exposición al sector Tecnología (42%) y MSFT superando el tope individual del 15%.",
  "concentration_alerts": [
    "MSFT representa el 18.4% de la cartera (tope sugerido: 15.0%)."
  ],
  "strategic_actions": [
    {
      "action": "REBALANCEAR",
      "ticker": "MSFT",
      "current_weight_pct": 18.4,
      "suggested_weight_pct": 14.0,
      "rationale": "Recortar 4.4 puntos porcentuales por exceso de concentración tras suba del +34.2%, manteniendo el núcleo como Compounder."
    },
    {
      "action": "ROTAR",
      "from_ticker": "PYPL",
      "to_ticker": "COST",
      "rationale": "Sustituir posición con deterioro de foso competitivo (VALUE_TRAP_WAIT) por candidato de Watchlist con veredicto CONVICTION_BUY y ROIC de 24.8%."
    },
    {
      "action": "ACUMULAR",
      "ticker": "VWRA.L",
      "current_weight_pct": 27.0,
      "suggested_weight_pct": 35.0,
      "rationale": "Utilizar parte de la liquidez disponible (12.5%) para acercar el núcleo indexado a su objetivo estratégico."
    }
  ]
}
```

---

## 5. Integración Prevista en la Fase C6 (`SummaryView.jsx`)

1. **Definición de Estrategia Objetivo:** El usuario puede configurar sus rangos objetivo por categoría/clase de activo y su tope máximo por posición individual.
2. **Desvío Determinístico Instantáneo (Sin LLM):** `SummaryView.jsx` muestra en tiempo real la barra de desvío entre el `% Actual` y el `% Objetivo` de cada categoría.
3. **Botón "Consultar Comité IA de Cartera":** Ejecuta el análisis de Nivel 2 usando `llmAdapter.js` (creado en `C5_llm_analisis.md`) sobre `publicPortfolioSnapshot`, devolviendo las acciones `MANTENER`, `REBALANCEAR`, `ROTAR` y `ACUMULAR`.

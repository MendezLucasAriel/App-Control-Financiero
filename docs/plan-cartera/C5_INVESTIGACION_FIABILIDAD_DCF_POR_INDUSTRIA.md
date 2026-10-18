# C5 · Investigación de Fiabilidad del DCF y Modelos de Valuación por Industria

> **Documento de Referencia Técnica y Calibración para Fase C5**  
> **Archivo:** `docs/plan-cartera/C5_INVESTIGACION_FIABILIDAD_DCF_POR_INDUSTRIA.md`  
> **Fecha:** 2026-10-18  
> **Objetivo:** Documentar los hallazgos empíricos de la Fase C2/C3 sobre distorsiones en el modelo de Flujo de Caja Descontado (DCF), definir qué método de valuación corresponde a cada industria y especificar cómo la LLM (Fase C5) debe interpretar y ajustar los modelos cuantitativos para emitir recomendaciones confiables.

---

## 1. Diagnóstico del Problema: Hallazgos Empíricos en Producción

Durante las pruebas de la Fase C2 con datos reales de mercado, se observaron discrepancias severas en la valuación de tres activos de alta capitalización:

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│ Comparativa de Resultados Observados (18/10/2026)                                │
├──────────┬──────────────┬──────────────┬──────────────┬─────────────┬───────────┤
│ Activo   │ Cotización   │ DCF Salida   │ DCF Gordon   │ Múltiplos   │ Diagnóstico│
├──────────┼──────────────┼──────────────┼──────────────┼─────────────┼───────────┤
│ **MSFT** │ US$ 529,05   │ US$ 444,72   │ US$ 259,38   │ US$ 633,26  │ ✅ Óptimo │
│ **GOOGL**│ US$ 340,59   │ US$ 212,09   │ US$ 114,35   │ US$ 746,29  │ ⚠️ Desvío │
│ **MELI** │ US$ 1.834,00 │ US$ 4.884,10 │ US$ 6.438,56 │ US$ 1.687,05│ ❌ Crítico│
└──────────┴──────────────┴──────────────┴──────────────┴─────────────┴───────────┘
```

### Caso 1 · MELI (MercadoLibre): La trampa del FCF en Fintechs y Billetas
* **Síntoma:** El DCF arrojó **US$ 4.884 y US$ 6.438**, inflando el "Valor Justo" a más del triple de su precio real, con un supuesto `FCF yield` del **13,3%**.
* **Causa Financiera:** MercadoLibre no es solo un e-commerce; más del 40% de sus ingresos provienen de **Mercado Pago**. En las instituciones financieras y procesadores de pago, el *Operating Cash Flow* (flujo de caja operativo) incluye los **depósitos a la vista de los usuarios, fondos en garantía y colocaciones de crédito**. Al restar el CapEx, la fórmula estándar de FCF (`OCF - CapEx`) interpreta los saldos de clientes como "ganancias líquidas disponibles para el accionista", inflando el flujo base en miles de millones de dólares.
* **Conclusión:** **El DCF estándar NUNCA debe aplicarse a empresas financieras ni fintechs.**

### Caso 2 · GOOGL (Alphabet): El conflicto entre ciclo de CapEx y P/E Forward
* **Síntoma:** El DCF dio **US$ 212** (por debajo del precio de $340, indicando sobrevaloración), pero el modelo de múltiplos dio **US$ 746**, arrastrando el ponderado a $479 (Compra Fuerte).
* **Causa Financiera:**
  1. *DCF estricto:* Alphabet está en un superciclo de inversión en infraestructura de Inteligencia Artificial (CapEx récord en servidores y TPU/GPU). Al descontar ese CapEx del flujo operativo, el FCF contable reciente fue bajo.
  2. *Múltiplos inflados:* Finnhub reporta un `PE forward` de **31,5** frente a un `PE trailing` de **17,1**. El motor tomó 31,5x como múltiplo de reversión a la media sobre un EPS en crecimiento, proyectando un precio desproporcionado.

### Caso 3 · MSFT (Microsoft): El entorno ideal del modelo DCF
* **Síntoma:** El precio justo ponderado (\$538,99) quedó prácticamente alineado con la cotización de mercado (\$529,05), arrojando un Margen de Seguridad de +1,84% y señal **MANTENER**.
* **Causa Financiera:** Empresa madura de software y suscripciones B2B, sin depósitos bancarios, con estructura de capital balanceada y márgenes altamente predecibles.

---

## 2. Taxonomía de Valuación por Industria

Para evitar que el algoritmo genere señales erróneas, en la Fase C5 se debe clasificar el activo según su sector e industria (`finnhubIndustry`) y aplicar la regla financiera correcta:

| Sector / Industria | ¿Aplica DCF Tradicional? | Método Primario Recomendado | Métrica Clave a Evaluar |
| :--- | :---: | :--- | :--- |
| **Software, Cloud & SaaS** *(MSFT, ADBE, CRM, ORCL)* | **SÍ (100% fiable)** | DCF de 2 etapas (FCF) + Múltiplos EV/FCF | FCF Margin, NOPAT, ROIC orgánico. |
| **Fintech & Bancos** *(MELI, JPM, BAC, V, MA, NU)* | **NO (Prohibido)** | Valuación por Múltiplos P/E y P/TBV (Price to Tangible Book) | Return on Equity (ROE), Net Interest Margin, Calidad de cartera. |
| **Big Tech / CapEx Intensivo** *(GOOGL, META, AMZN)* | **SÍ, normalizado** | DCF con CapEx de Mantenimiento + EV/EBITDA | Separar CapEx de crecimiento (IA) del de mantenimiento. |
| **Consumo Masivo & Dividend Aristocrats** *(KO, PEP, PG, JNJ)* | **SÍ** | Dividend Discount Model (DDM / Gordon) + P/E histórico | Dividend Yield sostenible, Payout Ratio, FCF estable. |
| **Real Estate / REITs** *(O, AMT, PLD)* | **NO** | Múltiplos P/FFO (Price / Funds From Operations) | FFO y AFFO (la depreciación contable falsea el Net Income). |
| **Semiconductores & Hardware** *(NVDA, TSM, ASML, AMD)* | **SÍ, con ciclo** | DCF de 3 etapas o Múltiplos Shiller P/E (CAPE) | Ajustar por ciclicidad de la demanda de chips. |
| **Biotech & Startups de Alto Crecimiento** | **NO** | Múltiplos EV/Sales + DCF probabilístico | Pista de efectivo (Cash Runway) y tasa de quema (Burn Rate). |

---

## 3. Arquitectura para la Fase C5 (TradingAgents + LLM)

En la Fase C5, el sistema no debe calcular números en el vacío. La LLM actuará como **auditor y calibrador financiero** del modelo cuantitativo:

```mermaid
flowchart TD
    SUB["1. Entrada del Activo (Datos Públicos + Industria)"] --> CHECK{"¿Es Entidad Financiera, Fintech o Banco?"}
    
    CHECK -->|SÍ (ej. MELI, JPM)| APAGAR["Desactivar DCF Tradicional:<br>• Ponderación 100% Múltiplos P/E y P/TBV<br>• Mostrar Badge: 'DCF no aplicable por naturaleza fintech'"]
    CHECK -->|NO (ej. MSFT, GOOGL)| ENCENDER["Calcular DCF Tradicional de 2 Etapas"]

    APAGAR & ENCENDER --> LLM["2. Debate Multi-Perspectiva (Fase C5)"]

    subgraph LLM_Debate ["Debate de Agentes IA"]
        BULL["Agente Bull (Tesis de Crecimiento y Moat)"]
        BEAR["Agente Bear (Auditoría de Riesgos y Flujos Contables)"]
        PM["Portfolio Manager (Ponderación y Decisión Final)"]
        BULL <--> BEAR
        BULL & BEAR --> PM
    end

    LLM --> LLM_Debate
    LLM_Debate --> CALL["3. Triple Columna de Decisión:<br>• Tu Call (Usuario)<br>• Señal Cuantitativa (DCF/Múltiplos calibrados)<br>• Call IA (Bull vs. Bear + PM)"]
```

### Funciones específicas de los Agentes en C5:

1. **El Agente Bear como Auditor de Flujos de Caja:**
   * Detecta si el FCF está artificialmente inflado por variaciones de capital de trabajo o pasivos con clientes.
   * Si el FCF yield supera el 8% en una empresa de alto crecimiento, el Agente Bear emite un aviso: *"Alerta contable: el flujo operativo reportado contiene fondos de terceros; se recomienda normalizar el FCF al 4% sobre ventas"*.
2. **El Portfolio Manager como Calibrador de Supuestos:**
   * Ajusta dinámicamente la tasa de crecimiento ($g$) y el $WACC$ según el ciclo macroeconómico (ej. tasas de la Fed en el 4.5% implican un WACC no menor al 9%).
3. **Ponderación Adaptativa de Señales:**
   * Si la empresa es de software maduro $\rightarrow$ Ponderación 50% DCF + 50% Múltiplos.
   * Si la empresa es una fintech o banco $\rightarrow$ Ponderación 0% DCF + 100% Múltiplos / P/E normalizado.
   * Si la empresa es cíclica $\rightarrow$ Ponderación 30% DCF + 70% EV/EBITDA normalizado.

---

## 4. Tareas Concretas a Implementar en C5

* [ ] **T-C5.A:** Crear helper puro `isFinancialOrFintech(sector, industry)` en `server/services/carteraFundamentals.js`.
* [ ] **T-C5.B:** Adaptar `buildAutoValuation` para que devuelva `dcf_applicable: false` y desvíe el valor justo al 100% en múltiplos cuando el activo sea bancario/fintech.
* [ ] **T-C5.C:** En el prompt del sistema de TradingAgents (`server/services/carteraLlm.js`), incluir las reglas de la sección §2 para que el modelo evalúe la métrica correcta según la industria.
* [ ] **T-C5.D:** En la UI (`AssetModal.jsx`), mostrar un aviso contextual cuando el DCF esté desactivado o cuando la IA haya corregido los supuestos de crecimiento.

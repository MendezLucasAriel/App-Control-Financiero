# Bitácora Histórica y Motor de Telemetría (/atomic v5)

> Registro acumulativo de consumo de tokens (Input, Cache Hit, Output), tiempos de respuesta y costos operativos estimados por agente, fase y plan.
> Compatible con Google Antigravity (Gemini 2.5 / 3.0 / 3.8) y Claude Code (Haiku, Sonnet, Opus).

---

## 1. Tarifario Estándar de Referencia (Costo por 1M de Tokens)

Precios oficiales estándar de referencia por millón de tokens (USD / 1M tokens):

| Proveedor / Familia | Modelo | Input ($ / 1M) | Cache Read ($ / 1M) | Output ($ / 1M) |
| :--- | :--- | :---: | :---: | :---: |
| **Google** | Gemini 2.5 / 3.8 Flash | $0.075 | $0.01875 | $0.30 |
| **Google** | Gemini 3.0 / 3.8 Pro | $1.250 | $0.31250 | $5.00 |
| **Anthropic** | Claude 3.5 / 3.7 Haiku | $0.250 | $0.02500 | $1.25 |
| **Anthropic** | Claude 3.5 / 3.7 Sonnet | $3.000 | $0.30000 | $15.00 |
| **Anthropic** | Claude 3.0 Opus | $15.000 | $1.50000 | $75.00 |

### Fórmulas de Cálculo

1. **Cálculo de Costo Estimado por Turno / Agente:**
   $$\text{Costo USD} = \left(\frac{T_{\text{in}} \times P_{\text{in}}}{1.000.000}\right) + \left(\frac{T_{\text{cache}} \times P_{\text{cache}}}{1.000.000}\right) + \left(\frac{T_{\text{out}} \times P_{\text{out}}}{1.000.000}\right)$$

2. **Eficiencia de Prompt Caching (Cache Hit Rate):**
   $$\text{Cache Hit \%} = \frac{T_{\text{cache}}}{T_{\text{in}} + T_{\text{cache}}} \times 100$$

3. **Ahorro Económico por Caché:**
   $$\text{Ahorro USD} = \frac{T_{\text{cache}} \times (P_{\text{in}} - P_{\text{cache}})}{1.000.000}$$

---

## 2. Registro Acumulativo por Plan

### Plan Activo: `atomic_v5` (`docs/atomic_(skill)`)

- **Estado:** EN_PROGRESO
- **Fecha Inicio:** 2026-10-20
- **Herramienta / Entorno:** Antigravity (Gemini Flash / Pro) & Claude Code

| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo (s) | Costo Est. USD |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `scout_T0` | explorer | `flash` | 7.500 | 0 | 420 | 3.8s | $0.00069 |
| `designer_lead` | designer_lead | `pro` | 5.200 | 4.800 | 2.100 | 11.2s | $0.01850 |
| `implementer_T1` | implementer | `flash` | 4.100 | 3.200 | 1.150 | 7.4s | $0.00071 |
| `auditor_T1` | auditor_intermediate | `flash` | 2.800 | 2.500 | 380 | 3.1s | $0.00037 |
| `implementer_T2` | implementer | `flash` | 4.300 | 3.400 | 1.280 | 7.9s | $0.00077 |
| `auditor_T2` | auditor_intermediate | `flash` | 2.900 | 2.600 | 390 | 3.3s | $0.00038 |
| `implementer_T3` | implementer | `flash` | 4.500 | 3.600 | 1.340 | 8.2s | $0.00081 |
| `auditor_T3` | auditor_intermediate | `flash` | 3.000 | 2.700 | 410 | 3.5s | $0.00040 |
| `implementer_T4` | implementer | `flash` | 4.200 | 3.300 | 1.200 | 7.6s | $0.00074 |

#### Métricas Consolidadas Provisorias `atomic_v5`:
- **Total Tokens Input (Neto):** 38.500
- **Total Tokens Cache In:** 26.100
- **Total Tokens Output:** 8.670
- **Tokens Totales Procesados:** 73.270
- **Cache Hit Rate Global:** 40.40%
- **Tiempo Acumulado:** 56.0s
- **Costo Acumulado Provisorio:** $0.02337 USD

---

## 3. Protocolo Operativo de Telemetría

1. **Emisión de Recibos:**
   - Todo scout emite `METRICAS: [Tokens: In=... | Cache=... | Out=... | Tiempo=...s | Costo Est.=$...]` en `SCOUT_BATCH_RECEIPT`.
   - Todo implementador emite `METRICAS: [Tokens: In=... | Cache=... | Out=... | Tiempo=...s]` en `HANDOVER_RECEIPT`.
   - Todo auditor intermedio emite `TELEMETRIA: [Tokens: In=... | Cache=... | Out=... | Tiempo=...s]` en su veredicto.
2. **Asentamiento en Bitácora:**
   - El Orquestador o auditor vuelca las filas correspondientes en la tabla del plan activo de este archivo.
3. **Consolidación en Cierre (Tn):**
   - El `auditor_final` totaliza las métricas, calcula el Cache Hit % y el costo total en la sección 3 del Template U3.

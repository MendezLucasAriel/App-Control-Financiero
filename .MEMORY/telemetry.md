# Bitácora Histórica y Motor de Telemetría (/atomic v5)

> Registro acumulativo de consumo de tokens (Input, Cache Hit, Output), tiempos de respuesta y costos operativos estimados por agente, fase y plan.
> Compatible con Google Antigravity (Gemini 2.5 / 3.0 / 3.8) y Claude Code (Haiku, Sonnet, Opus).
> **Regla de Medición de Tiempo (Wall-Clock Real):** Los modelos de lenguaje no poseen reloj de sistema y alucinan estimaciones subjetivas (ej. 38s). El **Orquestador** es el responsable exclusivo de capturar el tiempo real de pared ($\Delta t = t_{\text{fin}} - t_{\text{inicio}}$) de cada subagente a través del reloj de sistema o timestamps del entorno (ej. `Worked for 12m` = `720s`), registrando la métrica real observada.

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

### Plan Activo: `cartera_c4` (`docs/plan-cartera/C4_importador_ibkr`)

- **Estado:** EN_PROGRESO (Etapa 2 - Co-Diseño y Spike T1)
- **Fecha Inicio:** 2026-10-20
- **Herramienta / Entorno:** Antigravity (Gemini Flash / Pro)

| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo (s) | Costo Est. USD |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `scout_1` (csvParser + decimal) | scout | `flash` | 1.850 | 0 | 480 | 27s | $0.00028 |
| `scout_2` (validation + ledger) | scout | `flash` | 1.250 | 0 | 380 | 29s | $0.00021 |
| `scout_3` (positions + queries) | scout | `flash` | 2.100 | 0 | 390 | 35s | $0.00027 |
| `scout_4` (catalog + trades) | scout | `flash` | 3.200 | 0 | 380 | 46s | $0.00035 |
| `scout_5` (import + api) | scout | `flash` | 1.950 | 0 | 380 | 29s | $0.00026 |
| `scout_6` (UI views + modal) | scout | `flash` | 1.250 | 0 | 380 | 30s | $0.00021 |
| `scout_7` (db migrations) | scout | `flash` | 2.100 | 0 | 410 | 54s | $0.00028 |
| `designer_lead` (co-diseño U1) | designer_lead | `pro` | 5.500 | 3.800 | 950 | 53s | $0.01281 |
| `implementer_T2` | implementer | `flash` | 12.400 | 0 | 1.150 | 254s (4m 14s) | $0.00128 |
| `implementer_T3` | implementer | `flash` | 4.800 | 18.500 | 1.550 | 625s (10m 25s) | $0.00117 |
| `auditor_T3` | auditor_intermediate | `flash` | 15.200 | 28.500 | 950 | 85s (1m 25s) | $0.00196 |
| `implementer_T4` | implementer | `pro` | 1.850 | 0 | 1.320 | 744s (12m 24s) | $0.00891 |
| `auditor_T4` | auditor_intermediate | `flash` | 1.850 | 0 | 480 | 44s | $0.00028 |
| `implementer_T5` | implementer | `flash` | 1.650 | 0 | 480 | 184s (3m 04s) | $0.00027 |
| `auditor_T5` | auditor_intermediate | `flash` | 16.500 | 0 | 850 | 95s (1m 35s) | $0.00149 |
| `implementer_T6` | implementer | `flash` | 2.540 | 1.820 | 1.850 | 233s (3m 53s) | $0.00078 |
| `auditor_T6` | auditor_intermediate | `flash` | 22.500 | 20.500 | 1.200 | 70s (1m 10s) | $0.00243 |
| `implementer_T7` | implementer | `flash` | 4.850 | 0 | 920 | 269s (4m 29s) | $0.00064 |
| `implementer_T8` | implementer | `pro` | 1.850 | 0 | 1.220 | 382s (6m 22s) | $0.00841 |
| `auditor_T8` | auditor_intermediate | `flash` | 1.250 | 0 | 280 | 52s | $0.00018 |
| `implementer_T9` | implementer | `flash` | 11.500 | 0 | 1.250 | 323s (5m 23s) | $0.00124 |
| `implementer_T10` | implementer | `flash` | 1.240 | 18.500 | 950 | 282s (4m 42s) | $0.00072 |
| `auditor_final` (Auditoría Cierre) | auditor_final | `flash` | 5.000 | 24.000 | 1.200 | 300s (5m 00s) | $0.00119 |
| **TOTAL CONSOLIDADO C4** | — | — | **124.180** | **115.620** | **19.400** | **4.245s (70,8m)** | **$0.04562 USD** |

---

### Plan Activo: `atomic_v5` (`docs/atomic_(skill)`)

- **Estado:** EN_PROGRESO
- **Fecha Inicio:** 2026-10-20
- **Herramienta / Entorno:** Antigravity (Gemini Flash / Pro) & Claude Code

| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo (s) | Costo Est. USD |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `scout_T0` | scout | `flash` | 7.500 | 0 | 420 | 3.8s | $0.00069 |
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

### Plan Activo: `cartera_c4b` (`docs/plan-cartera/C4B_autoregistro_activos_ibkr`)

- **Estado:** EN_PROGRESO (Etapa 3 - Bucle Ti)
- **Fecha Inicio:** 2026-10-21
- **Herramienta / Entorno:** Antigravity (Gemini Flash / Pro)

| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo (s) | Costo Est. USD |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `implementer_T1` | implementer | `flash` | 15.800 | 98.000 | 3.100 | 60s | $0.00395 |
| `implementer_T2` | implementer | `pro` | 4.850 | 12.000 | 1.350 | 58s | $0.01656 |
| `auditor_T2` | auditor_intermediate | `flash` | 4.800 | 18.500 | 450 | 14s | $0.00084 |
| `implementer_T3` | implementer | `pro` | 7.800 | 18.500 | 1.850 | 55s | $0.02478 |
| `auditor_final` | auditor_final | `flash` | 5.200 | 24.000 | 1.200 | 45s | $0.00120 |

#### Métricas Consolidadas Finales `cartera_c4b`:
- **Total Tokens Input (Neto):** 38.450
- **Total Tokens Cache In:** 171.000
- **Total Tokens Output:** 7.950
- **Tokens Totales Procesados:** 217.400
- **Cache Hit Rate Global:** 81,64%
- **Tiempo Acumulado Total:** 232s (3m 52s)
- **Costo Acumulado Total:** $0.04733 USD

---

### Plan Activo: `plan_runway` (`docs/plan-runway`)

- **Estado:** COMPLETADO (T1-T5)
- **Fecha Inicio:** 2026-10-21
- **Herramienta / Entorno:** Antigravity (Gemini Flash / Pro)

| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo (s) | Costo Est. USD |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `implementer_T1` | implementer | `pro` | 12.400 | 18.500 | 1.350 | 238s (3m 58s) | $0.02803 |
| `auditor_T1` | auditor_intermediate | `flash` | 1.850 | 0 | 380 | 48s | $0.00025 |
| `implementer_T2` | implementer | `flash` | 5.820 | 0 | 1.240 | 287s (4m 47s) | $0.00081 |
| `auditor_T2` | auditor_intermediate | `flash` | 1.850 | 0 | 320 | 50s | $0.00023 |
| `implementer_T3` | implementer | `pro` | 4.500 | 0 | 1.250 | 214s (3m 34s) | $0.01188 |
| `auditor_T3` | auditor_intermediate | `flash` | 3.850 | 19.200 | 420 | 25s | $0.00077 |
| `implementer_T4` | implementer | `flash` | 1.250 | 0 | 450 | 151s (2m 31s) | $0.00023 |
| `fast_check_T4` | Fast-Check | `flash` | 1.100 | 0 | 150 | 12s | $0.00013 |
| `implementer_T5` | implementer | `flash` | 4.850 | 1.820 | 590 | 216s (3m 36s) | $0.00057 |
| `fast_check_T5` | Fast-Check | `flash` | 950 | 0 | 120 | 10s | $0.00011 |
| `auditor_final` (Cierre) | auditor_final | `flash` | 5.200 | 25.000 | 1.200 | 80s (1m 20s) | $0.00122 |
| **TOTAL CONSOLIDADO RUNWAY** | — | — | **43.620** | **64.520** | **7.470** | **1.331s (22,2m)** | **$0.04623 USD** |

---

### Plan Activo: `plan_pacing` (`docs/plan-pacing`)

- **Estado:** COMPLETADO (T1-T5)
- **Fecha Inicio:** 2026-10-21
- **Herramienta / Entorno:** Antigravity (Gemini Flash / Pro)

| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo (s) | Costo Est. USD |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `implementer_T1` | implementer | `pro` | 4.500 | 0 | 1.200 | 215s (3m 35s) | $0.01163 |
| `auditor_T1` | auditor_intermediate | `flash` | 1.850 | 11.200 | 420 | 85s (1m 25s) | $0.00047 |
| `implementer_T2` | implementer | `flash` | 28.000 | 22.000 | 1.500 | 475s (7m 55s) | $0.00296 |
| `auditor_T2` | auditor_intermediate | `flash` | 1.850 | 0 | 450 | 32s | $0.00027 |
| `implementer_T3` | implementer | `pro` | 1.850 | 0 | 1.200 | 232s (3m 52s) | $0.00831 |
| `auditor_T3` | auditor_intermediate | `flash` | 1.850 | 0 | 480 | 55s | $0.00028 |
| `implementer_T4` | implementer | `flash` | 2.450 | 1.800 | 520 | 85s (1m 25s) | $0.00037 |
| `fast_check_T4` | Fast-Check | `flash` | 1.100 | 0 | 150 | 11s | $0.00013 |
| `implementer_T5` | implementer | `flash` | 28.000 | 0 | 1.500 | 234s (3m 54s) | $0.00255 |
| `fast_check_T5` | Fast-Check | `flash` | 950 | 0 | 120 | 10s | $0.00011 |
| `auditor_final` (Cierre) | auditor_final | `flash` | 5.000 | 25.000 | 1.200 | 60s (1m 00s) | $0.00120 |
| **TOTAL CONSOLIDADO PACING** | — | — | **77.400** | **60.000** | **8.740** | **1.494s (24m 54s)** | **$0.02828 USD** |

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

# Dashboard e Índice Global de Planes Activos (`active_tasks.md`)

> **Rol**: Índice ligero de planes y fases del flujo `/atomic` v6 Lean (2 Sesiones: Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2).

---

## 1. Dashboard de Planes Registrados

| Plan / Fase | Ruta del Plan | Estado | Bloque Actual | Responsable |
| :--- | :--- | :---: | :---: | :---: |
| `cartera_c6_core_satellite` | `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` | `COMPLETADO (E1..E10)` | Todos (`E1..E10` ✅) | — |
| `notas_credito_nc1` | `docs/plan-notas-credito/NC1_notas_de_credito_y_reintegros.md` | `COMPLETADO` | Todos (B1..B3) | — |
| `objetivos_o4` | `docs/plan-objetivos/O4_blindaje_contable_telegram_y_reordenamiento.md` | `COMPLETADO` | Todos (B1..B3) | — |
| `objetivos_o1` | `docs/plan-objetivos/O1_motor_contable_y_api.md` | `COMPLETADO` | Todos (B1..B3) | — |
| `objetivos_o2` | `docs/plan-objetivos/O2_pestana_objetivos_y_tarjetas.md` | `COMPLETADO` | Todos (B1..B3) | — |
| `objetivos_o3` | `docs/plan-objetivos/O3_integracion_cuentas_alertas_y_telegram.md` | `COMPLETADO` | Todos (B1..B3) | — |
| `runway_pagos_adelantados` | `docs/plan-runway-pagos-adelantados` | `COMPLETADO` | Todos | — |
| `telegram_pacing` | `docs/plan-telegram-pacing` | `COMPLETADO` | Todos | — |
| `cartera_c5` | `docs/plan-cartera/C5_apis_dcf_llm.md` | `COMPLETADO` | Todos (B1..B5) | — |
| `cartera_c4b` | `docs/plan-cartera/C4B_autoregistro_activos_ibkr` | `COMPLETADO` | Todos | — |
| `cartera_c4` | `docs/plan-cartera/C4_importador_ibkr` | `COMPLETADO` | Todos | — |
| `atomic_v6_lean` | `.agents/skills/atomic/SKILL.md` | `COMPLETADO` | Migrado a v6 Lean | — |
| `cartera_c3b` | `docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear` | `COMPLETADO` | Todos | — |

---

## 2. Reglas Operativas del Flujo v6 Lean

1. **Estructura de `.MEMORY/`:**
   - `architecture.md`: Invariantes de Dominio y Stack (< 60 líneas). Lectura obligatoria al iniciar cualquier sesión.
   - `templates.md`: Contiene únicamente **Template U1** (Plan por Bloques + Handoff) y **Template U2** (Reporte de Cierre).
   - `active_tasks.md`: Este índice de estado de fases.
2. **Resolución de `/atomic continue`:**
   - Con ruta (`/atomic continue <ruta_plan>`): Ejecuta los bloques `B1..Bn` definidos en `<ruta_plan>`.
   - Sin argumentos (`/atomic continue`): Busca el único plan con `Estado: EN_PROGRESO` en la tabla superior y retoma desde su `Bloque Actual`.

# Cola de Tareas Atómicas: Sistema Multi-Agente v5 (`plan_tasks.md`)

- **Objetivo Activo**: Infraestructura `/atomic` v5 (Scouts cuantitativos, telemetría, aislamiento multi-plan y handoff de 2 chats)
- **Ruta del Plan**: `docs/atomic_(skill)/`
- **Modalidad**: `GIT`
- **Estado Global**: `EN_PROGRESO` <!-- Valores: PLANIFICADO | EN_PROGRESO | COMPLETADO -->

---

## 1. Cola de Ejecución Secuencial Atómica

| ID | Estado | Dificultad | Modelo | Auditoría | Archivo de Especificación | Descripción de la Tarea Atómica | Archivos Permitidos | Criterio de Verificación | Commit Previsto |
| :---: | :---: | :---: | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| **`T1`** | `[x]` | Baja | `flash` | Fast-Check | [`tasks_v5/T1_migracion_memory_templates_arquitectura.md`](./tasks_v5/T1_migracion_memory_templates_arquitectura.md) | Migración a `.MEMORY/`, catálogo canónico `templates.md` (con U1.5) y `architecture.md` en 2 capas | `.MEMORY/architecture.md`, `.MEMORY/templates.md`, `.MEMORY/active_tasks.md`, `MEMORY/` | Directorio `.MEMORY/` creado, `templates.md` con 9 templates, `architecture.md` < 120 líneas | `docs(atomic-v5): T1 migrar a .MEMORY con catalogo de templates y arquitectura desacoplada` |
| **`T2`** | `[x]` | Baja | `flash` | Fast-Check | [`tasks_v5/T2_aislamiento_multiplan_carpeta_documental.md`](./tasks_v5/T2_aislamiento_multiplan_carpeta_documental.md) | Co-localización de contexto en carpeta documental del plan y dashboard de planes en vuelo | `.MEMORY/active_tasks.md`, `docs/atomic_(skill)/v5_plan_tasks.md` | `active_tasks.md` opera como índice multiruta de planes y cada plan tiene su cola aislada | `feat(atomic-v5): T2 implementar aislamiento multi-plan co-localizando contexto y handoff prompt` |
| **`T3`** | `[x]` | Baja | `flash` | Fast-Check | [`tasks_v5/T3_scouts_cuantitativos_lotes_recibo_m1_1.md`](./tasks_v5/T3_scouts_cuantitativos_lotes_recibo_m1_1.md) | Scouts cuantitativos en lotes de máx 2 archivos (o 1 si > 30 KB) y recibo M1.1 | `.agents/subagents/explorer.md`, `.claude/agents/explorer.md` | Regla $\le 2$ archivos, rangos en archivos > 30 KB y salida `SCOUT_BATCH_RECEIPT` < 40 líneas | `feat(atomic-v5): T3 configurar scouts cuantitativos en lotes y recibo M1.1` |
| **`T4`** | `[ ]` | Media | `flash` | Requerida | [`tasks_v5/T4_motor_telemetria_tokens_tiempos.md`](./tasks_v5/T4_motor_telemetria_tokens_tiempos.md) | Motor de telemetría de tokens (In, Cache, Out) y tiempos con persistencia histórica | `.MEMORY/telemetry.md`, `.MEMORY/templates.md` | Esquema tabular en `telemetry.md` y contratos M1.1, M3, M4, U3 con campos de telemetría | `feat(atomic-v5): T4 disenar motor de telemetria y actualizar templates canonicos` |
| **`T5`** | `[ ]` | Media | `flash` | Requerida | [`tasks_v5/T5_implementer_auditores_telemetria_pregit.md`](./tasks_v5/T5_implementer_auditores_telemetria_pregit.md) | Adaptación de implementador y auditores con emisión de métricas y soporte Pre-Git | `.agents/subagents/implementer.md`, `.claude/agents/implementer.md`, `.agents/subagents/auditor_intermediate.md`, `.claude/agents/auditor_intermediate.md`, `.agents/subagents/auditor_final.md`, `.claude/agents/auditor_final.md` | `HANDOVER_RECEIPT` con telemetría, auditoría dual (Git diff / rangos) y consolidación U3 | `feat(atomic-v5): T5 adaptar implementer y auditores con telemetria y soporte pre-git` |
| **`T6`** | `[ ]` | Alta | `pro` | Requerida | [`tasks_v5/T6_habilidad_orquestadora_atomic_v5.md`](./tasks_v5/T6_habilidad_orquestadora_atomic_v5.md) | Habilidad `/atomic` v5 con soporte multi-plan, scouts paralelos, handoff U1.5 y telemetría | `.agents/skills/atomic/SKILL.md`, `.claude/skills/atomic/SKILL.md` | Orquestador soporta `/atomic <ruta_plan>`, partición $\lceil N/2 \rceil$, prompt U1.5 y telemetría | `feat(atomic-v5): T6 orquestador atomic v5 con soporte multi-plan scouts paralelos y telemetria` |
| **`T7`** | `[ ]` | Baja | `flash` | Freno Humano | [`tasks_v5/T7_gobernanza_project_index_guia_definitiva_v5.md`](./tasks_v5/T7_gobernanza_project_index_guia_definitiva_v5.md) | Gobernanza en AGENTS.md (< 24 KB), mapa PROJECT_INDEX y redacción de v5_GUIA_ATOMIC.md (con tablas comparativas al inicio) | `AGENTS.md`, `PROJECT_INDEX.md`, `docs/atomic_(skill)/v5_GUIA_ATOMIC.md` | Suite completa en verde, AGENTS.md < 24.000 bytes, tablas comparativas 5.1 y 5.0 al inicio de la guía y freno de aprobación humana previo al commit | `docs(atomic-v5): T7 actualizar gobernanza PROJECT_INDEX y redactar guia v5` |

---

## 2. Registro de Incidentes y Circuit Breaker
- *Sin incidentes activos.*

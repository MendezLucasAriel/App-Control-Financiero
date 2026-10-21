# Dashboard e Índice Global de Planes Activos (`active_tasks.md`)

> **Rol**: Índice y orquestador multiruta del flujo `/atomic` v5.
> Registra todos los planes de implementación en curso y completados en el repositorio, permitiendo la coexistencia y ejecución aislada de múltiples planes sin colisión de contexto.

---

## 1. Dashboard de Planes en Vuelo y Registrados

| Plan / Fase | Ruta de Carpeta | Estado | Tarea Actual | Dificultad | Modelo | Auditoría | Responsable |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `plan_pacing` | `docs/plan-pacing` | `PENDIENTE_APROBACION` | — | Alta-Baja | `pro` / `flash` | Requerida / Fast-Check | `designer_lead` |
| `plan_runway` | `docs/plan-runway` | `COMPLETADO` | Todas (T1-T5) | Alta-Baja | `pro` / `flash` | Requerida / Fast-Check | — |
| `cartera_c4b` | `docs/plan-cartera/C4B_autoregistro_activos_ibkr` | `COMPLETADO` | Todas (T1-T3) | Media-Baja | `flash` | Requerida / Fast-Check | — |
| `cartera_c4` | `docs/plan-cartera/C4_importador_ibkr` | `COMPLETADO` | Todas (T1-T10) | Alta-Baja | `pro` / `flash` | Requerida / Fast-Check | — |
| `atomic_v5` | `docs/atomic_(skill)` | `EN_PROGRESO` | `T2` | Media | `flash` | Requerida | `implementer` |
| `cartera_c3b` | `docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear` | `COMPLETADO` | Todas (T1-T12) | Alta-Baja | `pro` / `flash` | Requerida / Fast-Check | — |

---

## 2. Reglas de Aislamiento y Co-localización (Alternativa 2)

Para erradicar el cuello de botella de contexto global y permitir la ejecución paralela o intercalada de múltiples planes:

1. **Co-localización Estricta en Carpeta Documental:**
   - Cada plan mantiene sus artefactos **exclusivamente dentro de su carpeta documental** (ej. `docs/atomic_(skill)/`, `docs/plan-cartera/C4_ibkr/`, `Planes_de_implementacion/Plan_A/`).
   - El archivo de contexto sintético `00_CONTEXTO_FASE.md` reside **únicamente** en la carpeta del plan. **PROHIBIDO** crear contextos de fase en la raíz de `.MEMORY/`.
   - La cola de tareas atómicas (`plan_tasks.md` o `<prefijo>_plan_tasks.md`) y las especificaciones (`tasks/`, `tareas/`, `tasks_v5/`) residen íntegramente en la carpeta del plan.

2. **Rol de `.MEMORY/` Central:**
   - `.MEMORY/` almacena exclusivamente:
     - `architecture.md`: Invariantes transversales, stack técnico y puntos de entrada globales.
     - `templates.md`: Catálogo canónico de contratos inter-agente (M1..M4) y de usuario (U1..U3).
     - `active_tasks.md`: Este dashboard e índice multiruta de planes activos.
     - `telemetry.md`: Historial persistente de consumo de tokens y tiempos de ejecución.

---

## 3. Regla de Resolución de Invocación (`/atomic continue`)

- **Invocación con Ruta Explícita (`/atomic continue <ruta>`):**
   - El orquestador opera de forma directa e independiente sobre la carpeta indicada (ej. `/atomic continue docs/atomic_(skill)`).
   - Lee `<ruta>/plan_tasks.md` (o `<ruta>/<prefijo>_plan_tasks.md`) y procesa la siguiente tarea pendiente (`[ ]` o `[/]`).
- **Invocación sin Argumentos (`/atomic continue`):**
   - El orquestador consulta la tabla de la Sección 1 de este dashboard global (`active_tasks.md`).
   - Busca el plan que tenga `Estado: EN_PROGRESO`.
   - Si hay un único plan en progreso, toma su `Ruta de Carpeta` automáticamente.
   - Si no hay planes en progreso o coexisten múltiples planes en progreso, detiene la ejecución y solicita al usuario desambiguar indicando la ruta.

---

## 4. Protocolo de Traspaso de 2 Chats (Template U1.5 - Handoff)

Para maximizar el ahorro de tokens (~80%) y garantizar cero degradación cognitiva o alucinaciones:

1. **Chat 1 — Fase de Scouting y Co-Diseño:**
   - Intervienen `scout` (scouts cuantitativos $\le 2$ archivos) y `designer_lead`.
   - Se genera `00_CONTEXTO_FASE.md` y se particionan las tareas en `plan_tasks.md` y `<carpeta>/tasks/Ti_*.md`.
   - Concluye obligatoriamente emitiendo el **Template U1.5 (Prompt de Traspaso Canónico)**.
2. **Chat 2 — Fase de Ejecución e Implementación Atómica:**
   - El usuario abre una conversación limpia y pega el comando emitido en el Template U1.5 (`/atomic continue <ruta_carpeta_plan>`).
   - Se inicia la ejecución de `T1..Tn` con contexto virgen.
   - Cada tarea `Ti` es ejecutada por `implementer` en aislamiento estricto, validada por `Fast-Check` o `auditor_intermediate`, y commiteada atómicamente.
3. **Cierre:** Al finalizar todas las tareas (`Tn`), `auditor_final` ejecuta la suite oficial, emite el Template U3 con telemetría consolidada y se actualiza este dashboard a `COMPLETADO`.

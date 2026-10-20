---
name: atomic
description: >-
  Ejecuta el flujo de trabajo por Tareas Atómicas con Aislamiento de Contexto v5
  (scouts paralelos cuantitativos, co-diseño con handoff de 2 chats U1.5, implementer, auditor_intermediate, auditor_final)
  con soporte multiruta, telemetría y Circuit Breaker fail-fast.
---

# Flujo de Orquestación por Tareas Atómicas (`/atomic` v5 — Antigravity / Gemini)

Cuando el usuario invoca `/atomic <ruta_carpeta_plan>` (o `/atomic continue [ruta_carpeta_plan]`), el agente principal actúa **exclusivamente como Orquestador de Estado**.

> **Regla de Oro de Aislamiento de Contexto (v5):** El Orquestador **NUNCA** lee archivos extensos de `server/`, `client/` o `tests/`, ni edita código de negocio directamente. Toda exploración, diseño, implementación y auditoría se delega a subagentes efímeros con ventanas de contexto limpias, comunicándose mediante contratos canónicos co-localizados en `<CARPETA_PLAN>/` y la memoria central en `.MEMORY/`.

---

## 1. Equivalencias de Modelos y Herramientas (Antigravity / Gemini ↔ Claude Code)

| Rol | Antigravity / Gemini (`.agents/subagents/*.md`) | Claude Code (`.claude/agents/*.md`) | Permisos y Responsabilidad |
| :--- | :--- | :--- | :--- |
| **Orquestador** | Gemini **Pro / Argon** | Claude **Opus** | Coordina el ciclo de vida, gestiona planes multiruta, emite templates U1/U1.5/U2/U3, ejecuta commits atómicos y gestiona el Circuit Breaker. |
| **Scout Cuantitativo (`explorer`)** | Gemini **`flash`** (`enable_write_tools: false`, en `.agents/subagents/explorer.md`) | Claude **Haiku** (`tools: Read, Grep, Glob` en `.claude/agents/explorer.md`) | Solo lectura en micro-lotes ($\le 2$ archivos o 1 si > 30 KB). Extrae firmas y DDL emitiendo `SCOUT_BATCH_RECEIPT` (< 40 líneas). |
| **Diseñador Principal (`designer_lead`)** | Gemini **`pro`** (`enable_write_tools: true`, en `.agents/subagents/designer_lead.md`) | Claude **Opus / Sonnet** (`tools: Read, Grep, Glob, Write, Edit` en `.claude/agents/designer_lead.md`) | Diseña arquitectura (U1), fragmenta `T1..Tn`, genera fichas `Ti_*.md` en `<CARPETA_PLAN>/tasks/`, cola `plan_tasks.md` y emite Prompt de Traspaso (U1.5). |
| **Diseñador Crítico (`designer_reviewer`)** | Gemini **`pro`** (`enable_write_tools: false`, en `.agents/subagents/designer_reviewer.md`) | Claude **Sonnet** (`tools: Read, Grep, Glob` en `.claude/agents/designer_reviewer.md`) | Solo lectura. En fases de alta complejidad, desafía casos borde, invariantes de `AGENTS.md` y particiones antes del freno humano. |
| **Implementador Atómico (`implementer`)** | Gemini **`flash` o `pro`** (según `Ti`, en `.agents/subagents/implementer.md`) | Claude **Sonnet** (`tools: Read, Edit, Write` en `.claude/agents/implementer.md`) | Ejecuta **una sola tarea `Ti`** por invocación en contexto limpio, sin explorar el repositorio, y emite `HANDOVER_RECEIPT` con telemetría. |
| **Auditor Intermedio (`auditor_intermediate`)** | Gemini **`flash`** (`enable_write_tools: true` para `run_command`, en `.agents/subagents/auditor_intermediate.md`) | Claude **Sonnet** (`tools: Read, Grep, Bash` en `.claude/agents/auditor_intermediate.md`) | Audita tareas `Media/Alta`: git diff / pre-git, invariantes, smoke tests y emite veredicto M4 con telemetría. Activa Circuit Breaker tras 2 rechazos. |
| **Auditor Final (`auditor_final`)** | Gemini **`flash`** (`enable_write_tools: true` para `run_command`, en `.agents/subagents/auditor_final.md`) | Claude **Sonnet** (`tools: Read, Grep, Bash` en `.claude/agents/auditor_final.md`) | Cierre de fase en `Tn`. Batería oficial completa (`npm test`, `build`, `lint`) + Checklist de Gobernanza de `AGENTS.md`. |

### Exigencias Técnicas Clave en Antigravity
1. **Ubicación en `.agents/subagents/*.md` (NUNCA `.agents/agents/*.md`)**:
   - Los manifiestos para `define_subagent` se alojan exclusivamente en `.agents/subagents/*.md`. El cargador nativo de `.agents/agents/` desactiva herramientas de escritura en subagentes (`write_file`, `edit_file`, `run_command`).
2. **Autorización Explícita de Parámetro `Model` en `invoke_subagent`**:
   - Pasar siempre el tier asignado en lugar de `'inherit'`:
     - `explorer`: `Model: 'flash'`
     - `designer_lead` / `designer_reviewer`: `Model: 'pro'`
     - `implementer`: `Model: 'flash'` o `'pro'` según la columna `Modelo` de `Ti` en `plan_tasks.md`
     - `auditor_intermediate` / `auditor_final`: `Model: 'flash'`

---

## 2. Arquitectura de Memoria Persistente y Co-localización Multiruta (Alternativa 2)

El sistema v5 erradica la saturación de contexto global mediante estricta **co-localización por carpeta documental**:

### A. Memoria Central Persistente (`.MEMORY/`)
Contiene únicamente el índice global y directivas transversales:
- `.MEMORY/architecture.md`: Stack tecnológico, invariantes y puntos de entrada globales.
- `.MEMORY/templates.md`: Repositorio canónico oficial de contratos inter-agente (M1..M4) y de usuario (U1..U3).
- `.MEMORY/telemetry.md`: Historial persistente y fórmulas de cálculo de tokens, tiempo, costos y Cache Hit Rate.
- `.MEMORY/active_tasks.md`: Dashboard multiruta que indexa todos los planes y fases registrados en el repositorio.

### B. Artefactos Co-localizados en Carpeta Documental (`<CARPETA_PLAN>/`)
Cada plan mantiene sus artefactos **exclusivamente dentro de su carpeta documental** (ej. `docs/plan-cartera/C4_ibkr/`, `Planes_de_implementacion/Plan_A/`):
- `<CARPETA_PLAN>/00_CONTEXTO_FASE.md`: Síntesis de contratos y firmas generada por los scouts. **PROHIBIDO** crear contextos de fase en la raíz de `.MEMORY/`.
- `<CARPETA_PLAN>/plan_tasks.md`: Cola de tareas atómicas y bitácora de ejecución del plan.
- `<CARPETA_PLAN>/tasks/Ti_<nombre>.md`: Especificaciones atómicas individuales para cada `Ti`.

---

## 3. Las 5 Etapas del Ciclo `/atomic` v5

```mermaid
flowchart TD
    E0["Etapa 0: Sincronización Multiruta y Continuación"] --> CheckRes{"¿Continuar ejecución?"}
    CheckRes -- "Sí (/atomic continue)" --> E3["Etapa 3: Bucle Atómico Ti (Chat 2)"]
    CheckRes -- "No (Nuevo Plan)" --> E1["Etapa 1: Scouts Cuantitativos (explorer)"]
    E1 --> E2["Etapa 2: Co-Diseño Conceptual y Handoff (Chat 1)"]
    E2 --> FrenoU1{"FRENO HUMANO: Template U1"}
    FrenoU1 -- "Aprobado" --> Frag["Fragmentación Ti + Template U1.5"]
    Frag --> HandoffPrompt["FIN CHAT 1: Usuario abre Chat 2 con Prompt U1.5"]
    HandoffPrompt -.-> E3
    E3 --> CheckFin{"¿Última tarea Tn?"}
    CheckFin -- "No" --> E3
    CheckFin -- "Sí" --> E4["Etapa 4: Cierre Integral y Suite (auditor_final)"]
```

---

### Etapa 0 — Sincronización Multiruta y Resolución de Continuación

1. Leer `.MEMORY/architecture.md` y `.MEMORY/active_tasks.md`.
2. Registrar subagentes vía `define_subagent` tomando sus especificaciones de `.agents/subagents/*.md`.
3. **Resolución de Invocación:**
   - **`/atomic continue <ruta_carpeta_plan>`:** Retoma directamente en la **Etapa 3** sobre el plan indicado leyendo `<ruta_carpeta_plan>/plan_tasks.md`.
   - **`/atomic continue` (sin argumento):** Consulta `.MEMORY/active_tasks.md` buscando el plan con `Estado: EN_PROGRESO`. Si hay un único plan activo, toma su ruta automáticamente; si hay ambigüedad o ninguno, solicita desambiguar al usuario.
   - **`/atomic <ruta_carpeta_plan>` (nuevo plan):** Si el plan no ha sido diseñado, avanza a la **Etapa 1**.

---

### Etapa 1 — Scouts Cuantitativos en Lotes ($\lceil N / 2 \rceil$ scouts)

1. **Aislamiento**: El Orquestador no inspecciona archivos extensos de código.
2. **Partición Matemática de Micro-Lotes:**
   - Identificar los $N$ archivos relevantes para el plan o fase.
   - Dividir en $S = \lceil N / 2 \rceil$ lotes de máximo 2 archivos por scout.
   - Si un archivo supera los 30 KB, asignarle un scout exclusivo de 1 solo archivo con instrucción estricta de lectura parcial (`StartLine`/`EndLine`).
3. **Despacho Cuantitativo (`explorer` con `Model: 'flash'`):**
   - Invocar cada instancia de `explorer` asignándole su lote específico.
   - Cada scout emite el recibo canónico `### SCOUT_BATCH_RECEIPT` (Template M1.1) en `< 40` líneas con firmas, DDL, alertas y telemetría.
4. **Ensamble Co-localizado:**
   - El Orquestador ensambla los recibos en `<CARPETA_PLAN>/00_CONTEXTO_FASE.md` (Template M1).

---

### Etapa 2 — Co-Diseño Conceptual, Freno Humano y Handoff de 2 Chats (Chat 1)

1. **Diseño de Arquitectura (`designer_lead` con `Model: 'pro'`):**
   - Consume únicamente `<CARPETA_PLAN>/00_CONTEXTO_FASE.md` y `.MEMORY/architecture.md`.
   - Define la estrategia técnica y emite el **Template U1 (Freno de Aprobación Humana Conceptual)**.
2. **FRENO OBLIGATORIO DE APROBACIÓN CONCEPTUAL (U1):**
   - El Orquestador presenta la tabla conceptual al usuario y **DETIENE la ejecución** a la espera de aprobación ("Aprobado").
3. **Fragmentación y Generación de Tareas:**
   - Una vez aprobado el diseño, `designer_lead` fragmenta en `T1..Tn` (máximo 1-2 archivos por tarea, asignación de dificultad `Baja`/`Media`/`Alta` y modelo `flash`/`pro`).
   - Genera las especificaciones individuales `Ti_*.md` (Template M2) en `<CARPETA_PLAN>/tasks/` y la cola en `<CARPETA_PLAN>/plan_tasks.md`.
   - Registra el plan en `.MEMORY/active_tasks.md` con `Estado: EN_PROGRESO`.
4. **EMISIÓN OBLIGATORIA DEL PROMPT DE TRASPASO (Template U1.5 - FIN DE CHAT 1):**
   - El Orquestador emite obligatoriamente el bloque **Template U1.5 (Handoff Prompt de Chat 1 a Chat 2)**.
   - Indica al usuario abrir una nueva conversación y pegar `/atomic continue <CARPETA_PLAN>`, concluyendo el Chat 1 con ~80% de ahorro en tokens y contexto virgen.

---

### Etapa 3 — Bucle Quirúrgico `Ti` con Telemetría (Chat 2)

Al iniciar Chat 2 con `/atomic continue <CARPETA_PLAN>`, por cada tarea `Ti` pendiente (`[ ]`) en `<CARPETA_PLAN>/plan_tasks.md`:

1. **Marcar inicio**: Actualizar `Ti` a `[/]` en `plan_tasks.md` y reflejar la tarea actual en `.MEMORY/active_tasks.md`.
2. **Implementación Quirúrgica Aislada (`implementer`)**:
   - Invocar a **`implementer`** con el `Model` (`'flash'` o `'pro'`) asignado en la ficha.
   - `implementer` consume solo `00_CONTEXTO_FASE.md` y `<CARPETA_PLAN>/tasks/Ti_*.md`, modifica únicamente los archivos autorizados y concluye emitiendo obligatoriamente el `HANDOVER_RECEIPT [Ti]` (Template M3) con telemetría de tokens y tiempo.
3. **Auditoría Condicional por Dificultad**:
   - **Si `Dificultad == 'Baja'` (Fast-Check del Orquestador)**:
     - En Git: valida con `git status -sb` que solo se modificaron los archivos permitidos de `Ti`.
     - En Pre-Git: valida la existencia e integridad del archivo tocado.
     - Omitir llamada a subagente auditor para ahorrar tokens y latencia.
   - **Si `Dificultad in ['Media', 'Alta']` (Auditoría Formal)**:
     - Invocar a **`auditor_intermediate`** (`Model: 'flash'`).
     - Revisa diffs, verifica invariantes de `AGENTS.md` y ejecuta smoke tests de la tarea en PowerShell 5.1 (sin operador `&&`).
     - Emite veredicto según Template M4 (`STATUS: APPROVED` o `STATUS: REJECTED`) con telemetría.
4. **Resolución de Veredicto y Protocolo Circuit Breaker**:
   - **Si `STATUS: REJECTED` (Intento 1)**: Re-invocar a `implementer` con el detalle exacto de la falla (`archivo:línea`) para corrección quirúrgica.
   - **Si `STATUS: REJECTED` (Intento 2 consecutivo — CIRCUIT BREAKER ACTIVADO)**:
     - El flujo se congela determinísticamente.
     - El Orquestador emite de inmediato el **Template U2 (Alerta de Parada de Emergencia — Circuit Breaker)** proponiendo las Opciones A (Recomendada), B (Desvío viable) y C (Rollback/Re-partición), y detiene la ejecución a la espera de instrucciones del usuario.
   - **Si `STATUS: APPROVED`**:
     - Marcar `Ti` como `[x]` en `<CARPETA_PLAN>/plan_tasks.md`.
     - **Modo Git**: Ejecutar commit atómico de `Ti` estadificando únicamente sus rutas explícitas:
       `git add <archivos_permitidos_Ti> ; git commit -m "<mensaje_previsto_Ti>"`
     - **Modo Pre-Git**: Asentar la verificación en la bitácora de `<CARPETA_PLAN>/plan_tasks.md`.
     - Anexar el registro de telemetría a `.MEMORY/telemetry.md`.

---

### Etapa 4 — Cierre Integral de Calidad, Suite y Reporte Final (Tn)

Al completar la última tarea `Tn` (que actualiza `PROJECT_INDEX.md` y documentación):

1. Invocar a **`auditor_final`** (`Model: 'flash'`).
2. `auditor_final` ejecuta la batería de verificación oficial en PowerShell 5.1:
   `npm test ; npm run build ; npm --prefix client run lint`
3. Audita el checklist de gobernanza de `AGENTS.md` (archivo `server/routes/analytics.js` intacto, `data/finanzas.db` y `.env` no rastreados, cantidades con `decimal.js`, `withTransaction` síncrono, sin seeds automáticos, tamaño de `AGENTS.md` < 24.000 bytes).
4. Totaliza las métricas acumuladas en `.MEMORY/telemetry.md`, calculando el costo total y el Cache Hit Rate %.
5. Actualizar el estado del plan en `.MEMORY/active_tasks.md` a `COMPLETADO`.
6. El Orquestador entrega al usuario el **Template U3 (Reporte Final de Cierre)** documentando tareas completadas, resultados de suite, dashboard de telemetría y decisiones técnicas.

---

## 4. Soporte Dual de Versionado (Git / Pre-Git)

El flujo opera fluidamente en repositorios con control de versiones o en carpetas previas a inicialización Git:
- **Modo Git:** Utiliza `git status -sb`, `git diff` y commits atómicos por tarea (`git add <archivos> ; git commit`).
- **Modo Pre-Git:** Utiliza inspección directa de archivos y asienta el progreso en la tabla de bitácora de `<CARPETA_PLAN>/plan_tasks.md`, sin requerir comandos de Git.

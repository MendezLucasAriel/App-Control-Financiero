---
name: atomic
description: >-
  Ejecuta el flujo de trabajo por Tareas Atómicas con Aislamiento de Contexto v2
  (MEMORY/, explorer, designer_lead, designer_reviewer, implementer, auditor_intermediate, auditor_final)
  con auditoría condicional por dificultad y Circuit Breaker fail-fast.
---

# Flujo de Orquestación por Tareas Atómicas (`/atomic` v2 — Antigravity / Gemini)

Cuando el usuario invoca `/atomic <solicitud o ruta de fase>` (o `/atomic continue`), el agente principal actúa **exclusivamente como Orquestador de Estado**.

> **Regla de Oro de Aislamiento de Contexto:** El Orquestador **NUNCA** lee archivos largos de `server/`, `client/` o `tests/`, ni edita código de negocio directamente. Toda exploración, co-diseño, implementación y auditoría se delega a subagentes con contexto limpio, comunicándose mediante `00_CONTEXTO_FASE.md`, `MEMORY/architecture.md` y `MEMORY/active_tasks.md`.

---

## 1. Equivalencias de Modelos y Herramientas (Antigravity / Gemini ↔ Claude Code)

| Rol | Antigravity / Gemini (`.agents/subagents/*.md`) | Claude Code (`.claude/agents/*.md`) | Permisos y Responsabilidad |
| :--- | :--- | :--- | :--- |
| **Orquestador** | Gemini **Pro / Argon** | Claude **Opus** | Gestiona el ciclo de vida, solicita aprobación humana, ejecuta commits atómicos y gestiona el Circuit Breaker. |
| **Scout / Indexador (`explorer`)** | Gemini **`flash` / `flash_lite`** (`enable_write_tools: false`, documentado en `.agents/subagents/explorer.md`) | Claude **Haiku** (`tools: Read, Grep, Glob` en `.claude/agents/explorer.md`) | Solo lectura. Releva contratos, DDL y componentes, generando `00_CONTEXTO_FASE.md` (Template M1). |
| **Diseñador Principal (`designer_lead`)** | Gemini **`pro`** (`enable_write_tools: true`, documentado en `.agents/subagents/designer_lead.md`) | Claude **Opus / Sonnet** (`tools: Read, Grep, Glob, Write, Edit` en `.claude/agents/designer_lead.md`) | Diseña `T1..Tn` (máx 1–2 archivos), clasifica dificultad (`Baja`/`Media`/`Alta`), asigna modelo del implementador (`flash`/`pro`), genera fichas `Ti_*.md` y actualiza `MEMORY/active_tasks.md`. |
| **Diseñador Crítico (`designer_reviewer`)** | Gemini **`pro`** (`enable_write_tools: false`, documentado en `.agents/subagents/designer_reviewer.md`) | Claude **Sonnet** (`tools: Read, Grep, Glob` en `.claude/agents/designer_reviewer.md`) | Solo lectura. En fases de alta complejidad, desafía casos borde, invariantes de `AGENTS.md` y particiones antes del freno humano. |
| **Implementador Atómico (`implementer`)** | Gemini **`flash` o `pro`** (según `Ti`, documentado en `.agents/subagents/implementer.md`) | Claude **Sonnet** (`tools: Read, Edit, Write` en `.claude/agents/implementer.md`) | Ejecuta **una sola tarea `Ti`** por invocación con contexto limpio, sin explorar el repositorio, y emite el `HANDOVER_RECEIPT` (Template M3). |
| **Auditor Intermedio (`auditor_intermediate`)** | Gemini **`flash`** (`enable_write_tools: true` para `run_command`, documentado en `.agents/subagents/auditor_intermediate.md`) | Claude **Sonnet** (`tools: Read, Grep, Bash` en `.claude/agents/auditor_intermediate.md`) | Audita tareas `Media/Alta`: git diff, handover receipt y smoke tests. Ante 2 rechazos consecutivos activa el Circuit Breaker. |
| **Auditor Final (`auditor_final`)** | Gemini **`flash`** (`enable_write_tools: true` para `run_command`, documentado en `.agents/subagents/auditor_final.md`) | Claude **Sonnet** (`tools: Read, Grep, Bash` en `.claude/agents/auditor_final.md`) | Cierre de fase en `Tn`. Suite oficial completa (`npm test`, `build`, `lint`) + Checklist de Gobernanza de `AGENTS.md`. |

### Exigencias Clave en Antigravity

1. **Ubicación en `.agents/subagents/*.md` (NUNCA `.agents/agents/*.md`)**:
   - Los manifiestos para `define_subagent` se alojan exclusivamente en `.agents/subagents/*.md`. El cargador nativo de `.agents/agents/` bloquea herramientas de escritura (`write_file`, `edit_file`, `run_command`) dejando los agentes en modo solo lectura.
2. **Autorización Explícita de Parámetro `Model` en `invoke_subagent`**:
   - Pasar siempre el tier asignado en lugar de `'inherit'`:
     - `explorer`: `Model: 'flash'`
     - `designer_lead` / `designer_reviewer`: `Model: 'pro'`
     - `implementer`: `Model: 'flash'` o `'pro'` según la columna `Modelo` de `Ti` en `MEMORY/active_tasks.md`
     - `auditor_intermediate` / `auditor_final`: `Model: 'flash'`

---

## 2. Las 4 Etapas del Ciclo `/atomic` v2

```mermaid
flowchart TD
    E0["Etapa 0: Sincronización y Continuación"] --> CheckRes{"¿Continuar fase pendiente?"}
    CheckRes -- "Sí (EN_PROGRESO)" --> E3["Etapa 3: Bucle Atómico Ti"]
    CheckRes -- "No" --> E1["Etapa 1: Scout e Indexación (explorer)"]
    E1 --> E2["Etapa 2: Co-Diseño y Freno Humano"]
    E2 --> Freno{"FRENO HUMANO: Template U1"}
    Freno -- "Aprobado" --> E3
    E3 --> CheckFin{"¿Última tarea Tn?"}
    CheckFin -- "No" --> E3
    CheckFin -- "Sí" --> E4["Etapa 4: Cierre Integral y Gobernanza (auditor_final)"]
```

### Etapa 0 — Sincronización de Memoria y Continuación (`/atomic continue`)

1. Leer `MEMORY/architecture.md` y `MEMORY/active_tasks.md`.
2. Registrar en la sesión los subagentes vía `define_subagent` tomando sus especificaciones de `.agents/subagents/*.md`.
3. **Modo Continuación (`/atomic continue` o estado `EN_PROGRESO`)**:
   - Si `MEMORY/active_tasks.md` está en `EN_PROGRESO` con tareas pendientes (`[ ]`) o en curso (`[/]`), retomar directamente desde la primera tarea en la **Etapa 3**, sin re-explorar ni re-planificar.
4. Si `MEMORY/active_tasks.md` está en `INACTIVO` o se inicia una nueva fase, avanzar a la **Etapa 1**.

---

### Etapa 1 — Scout e Indexación de Contexto (`explorer`)

1. **Aislamiento**: El Orquestador no debe escanear archivos extensos de código.
2. Invocar a **`explorer`** (`Model: 'flash'`) con el requerimiento o la ruta del plan de fase.
3. `explorer` releva contratos, esquemas DDL y componentes clave, generando `docs/plan-<modulo>/<FASE>/00_CONTEXTO_FASE.md` según el Template M1 de `docs/atomic_v2/00_SISTEMA_MULTI_AGENTE_ATOMIC_V2.md`.
4. El Orquestador confirma la recepción del contexto sintetizado (< 30 líneas).

---

### Etapa 2 — Co-Diseño Atómico y Freno Humano (`designer_lead` + `designer_reviewer`)

1. Invocar a **`designer_lead`** (`Model: 'pro'`) con `00_CONTEXTO_FASE.md`.
2. `designer_lead` diseña la fragmentación `T1..Tn`:
   - Máximo 1–2 archivos de código por tarea.
   - Clasificación explícita de `Dificultad` (`Baja`, `Media`, `Alta`).
   - Asignación de `Modelo` (`flash` o `pro`) para cada `Ti`.
   - Generación de `00_FASE_OVERVIEW.md` y fichas individuales `Ti_*.md` (Template M2) en `docs/plan-<modulo>/<FASE>/`.
   - Registro en `MEMORY/active_tasks.md` con `Estado Global: PENDIENTE_APROBACION`.
3. **Desafío Crítico (Fases de Alta Complejidad)**:
   - En fases con cambios DDL, colas asíncronas o motores de valuación, invocar a **`designer_reviewer`** (`Model: 'pro'`) para desafiar casos borde e invariantes de `AGENTS.md`.
4. **FRENO OBLIGATORIO DE APROBACIÓN HUMANA**:
   - Presentar al usuario el **Template U1 (Freno de Aprobación Humana)** conteniendo tabla resumen y detalle de alcance por tarea.
   - **DETENER la ejecución inmediatamente** (terminar turno) esperando respuesta explícita ("Aprobado").

---

### Etapa 3 — Bucle Quirúrgico `Ti` con Auditoría Condicional y Circuit Breaker

Por cada tarea `Ti` pendiente (`[ ]`) en `MEMORY/active_tasks.md`:

1. **Marcar en progreso**: Actualizar `Ti` a `[/]` en `MEMORY/active_tasks.md`.
2. **Implementación Aislada (`implementer`)**:
   - Invocar a **`implementer`** usando el `Model` (`'flash'` o `'pro'`) asignado a `Ti`.
   - `implementer` consume solo `00_CONTEXTO_FASE.md` y `Ti_*.md`, modifica solo los archivos permitidos y concluye emitiendo obligatoriamente el `HANDOVER_RECEIPT [Ti]` (Template M3).
3. **Auditoría Condicional por Dificultad**:
   - **Si `Dificultad == 'Baja'` (Fast-Check del Orquestador)**:
     - El Orquestador ejecuta `git status -sb` y revisa que solo se hayan modificado los archivos permitidos de `Ti`.
     - Omitir llamada a subagente auditor para ahorrar tokens y latencia.
   - **Si `Dificultad in ['Media', 'Alta']` (Auditoría Formal)**:
     - Invocar a **`auditor_intermediate`** (`Model: 'flash'`).
     - `auditor_intermediate` corre `git status`, `git diff`, verifica invariantes y ejecuta smoke tests de la tarea en PowerShell 5.1 (sin operador `&&`).
     - Emite veredicto según Template M4 (`STATUS: APPROVED` o `STATUS: REJECTED`).
4. **Resolución de Veredicto y Protocolo Circuit Breaker**:
   - **Si `REJECTED` (Intento 1)**: Re-invocar a `implementer` con el detalle exacto de la falla (`archivo:línea`) para corrección quirúrgica.
   - **Si `REJECTED` (Intento 2 consecutivo — CIRCUIT BREAKER ACTIVADO)**:
     - El flujo se congela determinísticamente.
     - El Orquestador emite de inmediato el **Template U2 (Alerta de Parada de Emergencia — Circuit Breaker)** proponiendo las Opciones A (Recomendada), B (Desvío viable) y C (Rollback/Re-partición), y detiene la ejecución a la espera de instrucciones del usuario.
   - **Si `APPROVED`**:
     - Marcar `Ti` como `[x]` en `MEMORY/active_tasks.md`.
     - Ejecutar commit atómico con rutas explícitas:
       `git add <archivos_permitidos_Ti> ; git commit -m "<mensaje_previsto_Ti>"`
       *(No incluir `MEMORY/active_tasks.md` en commits intermedios).*

---

### Etapa 4 — Cierre Integral de Calidad y Gobernanza (`auditor_final` en `Tn`)

Al finalizar la última tarea `Tn` (que actualiza `PROJECT_INDEX.md`):

1. Invocar a **`auditor_final`** (`Model: 'flash'`).
2. `auditor_final` ejecuta la batería de verificación oficial:
   `npm test ; npm run build ; npm --prefix client run lint`
3. Audita el checklist de gobernanza de `AGENTS.md` (archivo `server/routes/analytics.js` intacto, `data/finanzas.db` y `.env` no rastreados, cantidades con `decimal.js`, `withTransaction` síncrono, sin seeds automáticos, tamaño de `AGENTS.md` < 24.000 bytes).
4. Restablecer `MEMORY/active_tasks.md` a `Estado Global: INACTIVO` e incluirlo en el commit de cierre de `Tn`.
5. El Orquestador entrega al usuario el **Template U3 (Reporte Final de Cierre de Fase)** documentando tareas completadas, resultados de suite, desvíos y decisiones técnicas.

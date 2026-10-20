---
name: atomic
description: >-
  Ejecuta el flujo de trabajo por Tareas Atómicas con Aislamiento de Contexto v2
  (MEMORY/, explorer, designer_lead, designer_reviewer, implementer, auditor_intermediate, auditor_final)
  con auditoría condicional por dificultad y Circuit Breaker fail-fast.
---

# Flujo de Orquestación por Tareas Atómicas (`/atomic` v2 — Claude Code)

Cuando se invoca `/atomic <solicitud o ruta de fase>` (o `/atomic continue`), la sesión principal actúa **exclusivamente como Orquestador de Estado**.

> **Regla de Oro de Aislamiento de Contexto:** El Orquestador **NUNCA** lee archivos largos de `server/`, `client/` o `tests/`, ni edita código de negocio por su cuenta. Toda lectura profunda, diseño, codificación y verificación se delega a subagentes efímeros con ventanas de contexto limpias, comunicándose a través de `00_CONTEXTO_FASE.md`, `MEMORY/architecture.md` y `MEMORY/active_tasks.md`.

---

## 1. Equivalencias de Modelos y Herramientas (Claude Code ↔ Antigravity / Gemini)

| Rol | Claude Code (`.claude/agents/*.md`) | Antigravity / Gemini (`.agents/subagents/*.md`) | Permisos y Responsabilidad |
| :--- | :--- | :--- | :--- |
| **Orquestador** | Claude **Opus** | Gemini **Pro / Argon** | Coordina el ciclo de vida, presenta el plan al usuario, ejecuta commits atómicos y gestiona el Circuit Breaker. |
| **Scout / Indexador (`explorer`)** | Claude **Haiku** (`tools: Read, Grep, Glob` en `.claude/agents/explorer.md`) | Gemini **`flash` / `flash_lite`** (`enable_write_tools: false`, documentado en `.agents/subagents/explorer.md`) | Solo lectura. Releva contratos, DDL y componentes, generando `00_CONTEXTO_FASE.md` (Template M1). |
| **Diseñador Principal (`designer_lead`)** | Claude **Opus / Sonnet** (`tools: Read, Grep, Glob, Write, Edit` en `.claude/agents/designer_lead.md`) | Gemini **`pro`** (`enable_write_tools: true`, documentado en `.agents/subagents/designer_lead.md`) | Diseña `T1..Tn` (máx 1–2 archivos), clasifica dificultad (`Baja`/`Media`/`Alta`), asigna modelo del implementador (`flash`/`pro`), genera fichas `Ti_*.md` y actualiza `MEMORY/active_tasks.md`. |
| **Diseñador Crítico (`designer_reviewer`)** | Claude **Sonnet** (`tools: Read, Grep, Glob` en `.claude/agents/designer_reviewer.md`) | Gemini **`pro`** (`enable_write_tools: false`, documentado en `.agents/subagents/designer_reviewer.md`) | Solo lectura. En fases complejas, desafía casos borde, invariantes de `AGENTS.md` y particiones antes del freno humano. |
| **Implementador Atómico (`implementer`)** | Claude **Sonnet** (`tools: Read, Edit, Write` en `.claude/agents/implementer.md`) | Gemini **`flash` o `pro`** (según `Ti`, documentado en `.agents/subagents/implementer.md`) | Ejecuta **una sola tarea `Ti`** por invocación con contexto limpio, sin explorar el repositorio, y emite el `HANDOVER_RECEIPT` (Template M3). |
| **Auditor Intermedio (`auditor_intermediate`)** | Claude **Sonnet** (`tools: Read, Grep, Bash` en `.claude/agents/auditor_intermediate.md`) | Gemini **`flash`** (`enable_write_tools: true` para `run_command`, documentado en `.agents/subagents/auditor_intermediate.md`) | Audita tareas `Media/Alta`: git diff, handover receipt y smoke tests. Ante 2 rechazos consecutivos activa el Circuit Breaker. |
| **Auditor Final (`auditor_final`)** | Claude **Sonnet** (`tools: Read, Grep, Bash` en `.claude/agents/auditor_final.md`) | Gemini **`flash`** (`enable_write_tools: true` para `run_command`, documentado en `.agents/subagents/auditor_final.md`) | Cierre de fase en `Tn`. Suite oficial completa (`npm test`, `build`, `lint`) + Checklist de Gobernanza de `AGENTS.md`. |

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

1. Leer únicamente `MEMORY/architecture.md` y `MEMORY/active_tasks.md`.
2. **Detección de reanudación (`/atomic continue` o estado `EN_PROGRESO`)**:
   - Si `MEMORY/active_tasks.md` tiene `Estado Global: EN_PROGRESO` y existen tareas pendientes (`[ ]`) o en curso (`[/]`), **no re-explorar ni re-planificar**.
   - Retomar directamente en la **Etapa 3** desde la primera tarea `[/]` o `[ ]` (ideal tras `/clear`).
3. Si `MEMORY/active_tasks.md` está en `INACTIVO` o se solicita una nueva fase, avanzar a la **Etapa 1**.

---

### Etapa 1 — Scout e Indexación de Contexto (`explorer`)

1. **Aislamiento**: El Orquestador no debe inspeccionar archivos extensos de código.
2. Invocar a **`explorer`** (`model: haiku`) con el requerimiento o la ruta del documento de fase.
3. `explorer` releva firmas, contratos, esquemas DDL y componentes clave, generando `docs/plan-<modulo>/<FASE>/00_CONTEXTO_FASE.md` según el Template M1 de `docs/atomic_v2/00_SISTEMA_MULTI_AGENTE_ATOMIC_V2.md`.
4. El Orquestador confirma la recepción del contexto sintetizado (< 30 líneas).

---

### Etapa 2 — Co-Diseño Atómico y Freno Humano (`designer_lead` + `designer_reviewer`)

1. Invocar a **`designer_lead`** (`model: opus` o `sonnet`) con `00_CONTEXTO_FASE.md`.
2. `designer_lead` diseña la partición `T1..Tn`:
   - Máximo 1–2 archivos de código por tarea.
   - Clasificación explícita de `Dificultad` (`Baja`, `Media`, `Alta`).
   - Asignación de `Modelo` para cada `Ti`.
   - Generación de `00_FASE_OVERVIEW.md` y especificaciones individuales `Ti_*.md` (Template M2) en `docs/plan-<modulo>/<FASE>/`.
   - Registro en `MEMORY/active_tasks.md` con `Estado Global: PENDIENTE_APROBACION`.
3. **Desafío Crítico (Fases de Alta Complejidad)**:
   - En fases con cambios DDL, colas asíncronas o motores de valuación, invocar a **`designer_reviewer`** (`model: sonnet`) para desafiar casos borde e invariantes de `AGENTS.md`.
4. **FRENO OBLIGATORIO DE APROBACIÓN HUMANA**:
   - Presentar al usuario el **Template U1 (Freno de Aprobación Humana)** con tabla resumen y detalle de alcance por tarea.
   - **DETENER la ejecución inmediatamente** esperando respuesta explícita ("Aprobado").

---

### Etapa 3 — Bucle Quirúrgico `Ti` con Auditoría Condicional y Circuit Breaker

Por cada tarea `Ti` pendiente (`[ ]`) en `MEMORY/active_tasks.md`:

1. **Marcar inicio**: Actualizar el estado de `Ti` a `[/]` en `MEMORY/active_tasks.md`.
2. **Implementación aislada (`implementer`)**:
   - Invocar a **`implementer`** (`model: sonnet`) pasándole la ficha de `Ti` y su lista de `Archivos Permitidos`.
   - `implementer` ejecuta los cambios en contexto limpio y concluye emitiendo obligatoriamente el `HANDOVER_RECEIPT [Ti]` (Template M3).
3. **Auditoría Condicional por Dificultad**:
   - **Si `Dificultad == 'Baja'` (Fast-Check del Orquestador)**:
     - El Orquestador ejecuta `git status -sb` y valida que solo se hayan modificado los archivos permitidos de `Ti`.
     - Omitir invocación a subagente auditor.
   - **Si `Dificultad in ['Media', 'Alta']` (Auditoría Formal)**:
     - Invocar a **`auditor_intermediate`** (`model: sonnet`).
     - `auditor_intermediate` corre `git status`, `git diff`, verifica invariantes y ejecuta smoke tests en PowerShell 5.1 (sin operador `&&`).
     - Emite veredicto según Template M4 (`STATUS: APPROVED` o `STATUS: REJECTED`).
4. **Resolución de Veredicto y Protocolo Circuit Breaker**:
   - **Si `STATUS: REJECTED` (Intento 1)**: Re-invocar a `implementer` con el detalle exacto de la falla (`archivo:línea`) para corrección quirúrgica.
   - **Si `STATUS: REJECTED` (Intento 2 consecutivo — CIRCUIT BREAKER ACTIVADO)**:
     - El flujo se detiene de forma determinística.
     - El Orquestador emite de inmediato el **Template U2 (Alerta de Parada de Emergencia — Circuit Breaker)** proponiendo las Opciones A (Recomendada), B (Desvío viable) y C (Rollback/Re-partición), y detiene la ejecución a la espera de instrucciones del usuario.
   - **Si `STATUS: APPROVED`**:
     - Marcar `Ti` como `[x]` en `MEMORY/active_tasks.md`.
     - Ejecutar commit atómico de `Ti` estadificando únicamente sus rutas explícitas:
       `git add <archivo_1_de_Ti> <archivo_2_de_Ti> ; git commit -m "<mensaje_previsto_de_Ti>"`
       *(No incluir `MEMORY/active_tasks.md` en commits intermedios).*

---

### Etapa 4 — Cierre Integral de Calidad y Gobernanza (`auditor_final` en `Tn`)

Al completar la última tarea `Tn` (que incluye la actualización de `PROJECT_INDEX.md`):

1. Invocar a **`auditor_final`** (`model: sonnet`).
2. `auditor_final` ejecuta la verificación integral final en PowerShell 5.1:
   `npm test ; npm run build ; npm --prefix client run lint`
3. Audita el checklist de gobernanza de `AGENTS.md` (archivo `server/routes/analytics.js` intacto, `data/finanzas.db` y `.env` no rastreados, cantidades con `decimal.js`, `withTransaction` síncrono, sin seeds automáticos, tamaño de `AGENTS.md` < 24.000 bytes).
4. Restablecer `MEMORY/active_tasks.md` a `Estado Global: INACTIVO` e incluirlo en el commit de cierre de `Tn`.
5. El Orquestador entrega al usuario el **Template U3 (Reporte Final de Cierre de Fase)** documentando tareas completadas, resultados de la suite, desvíos y decisiones técnicas.

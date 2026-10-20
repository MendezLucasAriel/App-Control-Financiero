---
name: atomic
description: >-
  Ejecuta el flujo de trabajo por Tareas Atómicas con Aislamiento de Contexto
  (MEMORY/, explorer, planner, implementer, auditor) para optimizar el consumo
  de tokens y garantizar la calidad en cada paso.
---

# Flujo de Orquestación por Tareas Atómicas (`/atomic` — Antigravity / Gemini)

Cuando el usuario invoca `/atomic <solicitud o ruta de fase>` (o `/atomic continue`), el agente principal actúa **exclusivamente como Orquestador de Estado**.

> **Regla de Oro de Aislamiento de Contexto:** El Orquestador **NUNCA** lee archivos largos de `server/`, `client/` o `tests/`, ni edita código de negocio directamente. Toda exploración, planificación, implementación y auditoría se delega a subagentes con contexto aislado usando `MEMORY/architecture.md` y `MEMORY/active_tasks.md` como memoria compartida.

---

## 1. Equivalencias de Modelos y Herramientas (Antigravity / Gemini ↔ Claude Code)

| Rol | Antigravity / Gemini (`.agents/subagents/*.md`) | Claude Code (`.claude/agents/*.md`) | Permisos y Responsabilidad |
| :--- | :--- | :--- | :--- |
| **Orquestador** | Gemini **Pro / Argon** | Claude **Opus** | Registra subagentes con `define_subagent`, coordina las etapas, pide aprobación humana y ejecuta `git commit` por tarea aprobada. |
| **`explorer`** | Gemini **`flash` / `flash_lite`** (`enable_write_tools: false` o subagente `research`, documentado en `.agents/subagents/explorer.md`) | Claude **Haiku** (`Read, Grep, Glob` en `.claude/agents/explorer.md`) | Solo lectura. Consulta `MEMORY/architecture.md` y `PROJECT_INDEX.md` y devuelve coordenadas exactas (`archivo:LíneaInicio-LíneaFin`) en `< 40` líneas. |
| **`planner`** | Gemini **`pro`** (`enable_write_tools: true`, documentado en `.agents/subagents/planner.md`) | Claude **Opus / Sonnet** (`.claude/agents/planner.md`) | Diseña la cola de tareas atómicas (`T1..Tn`, máx 1–2 archivos por tarea), escribe en `MEMORY/active_tasks.md` y genera la carpeta de especificaciones de tareas en `docs/plan-*/<fase_carpeta>/` (`00_FASE_OVERVIEW.md` y `Ti_*.md`). |
| **`implementer`** | Gemini **`pro` / `flash`** (`enable_write_tools: true`, documentado en `.agents/subagents/implementer.md`) | Claude **Sonnet** (`.claude/agents/implementer.md`) | Ejecuta **una única tarea `Ti`** por invocación, leyendo y modificando solo los archivos y rangos permitidos para `Ti`. |
| **`auditor`** | Gemini **`flash`** (`enable_write_tools: true` en `.agents/subagents/auditor.md` para habilitar `run_command`, prohibido editar archivos) | Claude **Sonnet** (`Read, Grep, Bash` en `.claude/agents/auditor.md`) | Ejecuta `git status -sb`, `git diff`, tests/build/lint según corresponda y emite veredicto binario: `STATUS: APPROVED` o `STATUS: REJECTED`. |

### Exigencias Clave en Antigravity (Lecciones Aprendidas en Producción)

1. **Ubicación obligatoria en `.agents/subagents/*.md` (NUNCA `.agents/agents/*.md`)**:
   - Los templates de subagentes para Antigravity se guardan en `.agents/subagents/*.md` y el Orquestador los registra dinámicamente en la sesión mediante `define_subagent`:
     - `explorer`: `enable_write_tools: false`
     - `planner`: `enable_write_tools: true` (para poder escribir en `MEMORY/active_tasks.md`)
     - `implementer`: `enable_write_tools: true` (para editar los archivos de la tarea `Ti`)
     - `auditor`: `enable_write_tools: true` (necesario en Antigravity para habilitar `run_command`, con prohibición por prompt de editar archivos)
   - **Importante**: Nunca guardar archivos en `.agents/agents/*.md`, porque el cargador estático de `.agents/agents/` en Antigravity pisa los subagentes dinámicos en caché y los deja en modo solo lectura (sin `write_to_file`, `replace_file_content` ni `run_command`).
2. **Parámetro `Model` en `invoke_subagent` (Autorización Explícita Permanente del Usuario)**:
   - El usuario solicita y autoriza explícitamente seleccionar el tier de modelo específico en `invoke_subagent` según el rol del subagente y la complejidad de cada tarea `Ti` (en lugar de usar `'inherit'` para todo):
     - **`explorer`**: `Model: 'flash'` (o `'flash_lite'`).
     - **`planner`**: `Model: 'pro'`.
     - **`auditor`**: `Model: 'flash'`.
     - **`implementer`**: Usar el tier (`'flash'` o `'pro'`) indicado en la columna **`Modelo`** de la tarea `Ti` dentro de `MEMORY/active_tasks.md` (`'flash'` para tareas mecánicas, de cableado o con código de referencia directo; `'pro'` para lógica algorítmica/financiera densa, orquestación asíncrona/colas, suites complejas de tests o componentes UI extensos).

---

## 2. Las 4 Etapas del Ciclo `/atomic`

### Etapa 0 — Sincronización de Memoria y Continuación (`/atomic continue`)

1. Leer `MEMORY/architecture.md` y `MEMORY/active_tasks.md`.
2. Asegurar que los 4 subagentes (`explorer`, `planner`, `implementer`, `auditor`) estén registrados en la sesión vía `define_subagent` tomando sus instrucciones de `.agents/subagents/*.md`.
3. **Modo Continuación (`/atomic continue` o estado `EN_PROGRESO`)**:
   - Si `MEMORY/active_tasks.md` está en `EN_PROGRESO` con tareas pendientes (`[ ]`) o en curso (`[/]`), retomar directamente desde la primera tarea `[/]` o `[ ]` en la **Etapa 3**, sin re-explorar ni re-planificar (ideal tras `/compact` o al abrir una nueva conversación en Antigravity).
4. Si `MEMORY/active_tasks.md` está en `INACTIVO` o se solicita un nuevo requerimiento, avanzar a la **Etapa 1**.

---

### Etapa 1 — Reconocimiento Quirúrgico (`explorer`)

1. **Prohibido** que el Orquestador lea archivos largos de `server/`, `client/` o `tests/`.
2. Invocar a **`explorer`** vía `invoke_subagent` pasándole el requerimiento del usuario o el archivo de fase (`docs/plan-cartera/...` o `docs/plan-inversiones/...`).
3. Recibir el mapa de coordenadas exactas (`< 40` líneas) con rutas y rangos de líneas (`L10-L85`).

---

### Etapa 2 — Planificación Atómica (`planner`) + Documentación Automática + FRENO DE APROBACIÓN

1. Invocar a **`planner`** vía `invoke_subagent` (`Model: 'pro'`) con el objetivo y el mapa de coordenadas entregado por `explorer`.
2. `planner` diseña la cola de tareas atómicas (`T1..Tn`, máximo 1–2 archivos por tarea, asignando en la columna **`Modelo`** el tier `'flash'` o `'pro'` para `implementer` según la dificultad de cada `Ti`, y cerrando siempre con la actualización de `PROJECT_INDEX.md`).
3. **Paso de Documentación Automática de la Fragmentación**:
   - `planner` crea la subcarpeta respectiva de la fase en `docs/plan-<modulo>/<FASE_NOMBRE>/` (ej: `docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/`).
   - Genera `00_FASE_OVERVIEW.md` con el resumen ejecutivo de la fase, objetivos, prerrequisitos, ramas y tabla secuencial de tareas.
   - Genera los archivos individuales de especificación para cada tarea atómica: `Ti_<nombre_descriptivo>.md` conteniendo: Prerrequisitos, Archivos permitidos (acciones crear/modificar), Instrucciones detalladas de implementación, Criterios de verificación y Commit previsto.
4. `planner` escribe la cola de tareas atómicas en `MEMORY/active_tasks.md` con enlaces a cada especificación (`Ti_*.md`) y `Estado Global: PENDIENTE_APROBACION`.
5. **FRENO OBLIGATORIO DE APROBACIÓN HUMANA**:
   - Mostrar al usuario la tabla de tareas atómicas propuestas en `MEMORY/active_tasks.md` y **detener la ejecución inmediatamente** (terminar el turno sin llamar a más herramientas) hasta recibir confirmación humana.

---

### Etapa 3 — Bucle de Ejecución de Una Sola Tarea a la Vez (`implementer` → `auditor` → Commit)

Por cada tarea `Ti` pendiente (`[ ]`) en `MEMORY/active_tasks.md`:

1. **Marcar en progreso**: Actualizar el estado de `Ti` a `[/]` en `MEMORY/active_tasks.md`.
2. **Implementar `Ti` (`implementer`)**:
   - Invocar a **`implementer`** vía `invoke_subagent` usando el `Model` (`'flash'` o `'pro'`) especificado para `Ti` en `MEMORY/active_tasks.md`, **exclusivamente** para ejecutar `Ti` (pasándole solo los `Archivos Permitidos` y rangos de líneas de `Ti` en un contexto limpio).
3. **Auditar `Ti` (`auditor`)**:
   - Invocar a **`auditor`** vía `invoke_subagent` (`Model: 'flash'`) para validar `Ti`.
   - `auditor` ejecuta en PowerShell 5.1 (**sin usar `&&`**, encadenando con `;`):
     - `git status -sb` y `git diff` (verifica que solo se modificaron los `Archivos Permitidos` de `Ti` y que jamás se tocaron `data/finanzas.db`, `.env` ni `server/routes/analytics.js`).
     - Reglas de `AGENTS.md` (`decimal.js`, `roundMoney`, `withTransaction` síncrono, `formatCurrency` intacto, íconos permitidos, textos visibles en castellano rioplatense).
     - `npm test` si `Ti` tocó `server/` o `tests/`.
     - `npm run build ; npm --prefix client run lint` si `Ti` tocó `client/`.
4. **Procesar veredicto de `auditor`**:
   - **Si `REJECTED`**: Re-invocar a **`implementer`** con el error puntual (`FILE:LINE`) reportado por `auditor` y volver a auditar (máximo **2 reintentos**; si persiste, frenar y consultar al usuario).
   - **Si `APPROVED`**:
     1. Marcar `Ti` como `[x]` en `MEMORY/active_tasks.md`.
     2. Hacer el commit de `Ti` con `git add <rutas_explicitas_de_Ti> ; git commit -m "<mensaje_previsto_de_Ti>"` (**sin incluir `MEMORY/active_tasks.md` en commits intermedios**).

---

### Etapa 4 — Cierre y Limpieza de Memoria

Tras completar y auditar la última tarea `Tn` (`PROJECT_INDEX.md` actualizado y `MEMORY/architecture.md` actualizado si cambió la estructura base):

1. Correr la verificación final completa en PowerShell 5.1:
   - `npm test ; npm run build ; npm --prefix client run lint`
2. Restablecer `MEMORY/active_tasks.md` a su plantilla limpia (`Estado Global: INACTIVO`), incluirlo en el commit final de `Tn` y entregar el **Reporte Final** al usuario.

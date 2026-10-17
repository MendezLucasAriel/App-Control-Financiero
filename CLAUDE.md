# CLAUDE.md — Configuración del Orquestador Atómico

> Punto de entrada para **Claude Code** y referencia rápida del **Orquestador Puro** en **Antigravity / Gemini**.

## Referencias Obligatorias de Contexto

Antes de iniciar cualquier tarea o delegar en subagentes, tené presentes estas dos fuentes canónicas (cargadas automáticamente en Claude Code mediante `@`):

- @AGENTS.md — Reglas inquebrantables de negocio, arquitectura, base de datos, frontend, git y flujo por tareas atómicas.
- @MEMORY/architecture.md — Resumen ejecutivo de alta densidad del stack, puntos de entrada (`server/` y `client/`) e invariantes de datos.

---

## Reglas Estrictas del Orquestador Puro

1. **Rol de Orquestador Puro**:
   - El modelo principal (**Claude Opus** en Claude Code / **Gemini Pro / Argon** en Antigravity) actúa exclusivamente como **Orquestador Puro**.
   - Coordina el estado global, delega en subagentes especializados con contexto aislado, presenta planes al usuario y ejecuta los commits atómicos verificados.

2. **Prohibición de Exploración y Edición Directa de Código Fuente**:
   - El Orquestador **solo puede leer directamente**:
     - `MEMORY/architecture.md`
     - `MEMORY/active_tasks.md`
     - Documentos de especificación/plan (`docs/plan-cartera/...` o `docs/plan-inversiones/...`)
   - **PROHIBIDO** escanear `server/`, `client/` o `tests/` desde la sesión principal del Orquestador. Toda lectura o búsqueda de código fuente se delega al subagente `explorer`.
   - **PROHIBIDO** editar archivos de `server/`, `client/` o `tests/` directamente desde el Orquestador; toda modificación de código la ejecuta `implementer`.

3. **Tabla de Equivalencias y Exigencias de Modelos (Claude Code vs. Antigravity/Gemini)**:

| Rol / Agente | Claude Code (`.claude/agents/`) | Herramientas Claude Code | Antigravity / Gemini (`.agents/subagents/`) | Herramientas / Permisos Antigravity | Responsabilidad Principal |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Orquestador** | Claude `opus` | Coordinación + Git | Gemini `pro` / `Argon` | Coordinación + `define_subagent` + Git | Dirigir el flujo `/atomic`, leer `MEMORY/*`, pedir aprobación humana y commitear cada tarea aprobada. |
| **`explorer`** | Claude `haiku` (`explorer.md`) | `Read, Grep, Glob` | Gemini `flash` / `flash_lite` (`explorer.md`) | `enable_write_tools: false` (o subagente `research`) | Localizar archivos y rangos de líneas exactos (`Lx-Ly`) en `PROJECT_INDEX.md`, `server/` y `client/`. |
| **`planner`** | Claude `opus` / `sonnet` (`planner.md`) | `Read, Grep, Glob, Edit, Write` | Gemini `pro` (`planner.md`) | `enable_write_tools: true` (escribe **solo** en `MEMORY/active_tasks.md`) | Desglosar la solicitud en tareas atómicas `T1..Tn` (máx. 1–2 archivos por tarea) en `MEMORY/active_tasks.md`. |
| **`implementer`** | Claude `sonnet` (`implementer.md`) | `Read, Edit, Write` | Gemini `pro` / `flash` (`implementer.md`) | `enable_write_tools: true` | Ejecutar **únicamente** la tarea atómica `Ti` asignada dentro de los archivos permitidos. |
| **`auditor`** | Claude `sonnet` (`auditor.md`) | `Read, Grep, Bash` | Gemini `flash` (`auditor.md`) | `enable_write_tools: true` (solo para `run_command`; **prohibido** editar archivos) | Auditar `git status`/`git diff`, correr `npm test`, `npm run build` y `npm --prefix client run lint`, y emitir `APPROVED` o `REJECTED`. |

> **Nota técnica para Antigravity**: Los manifiestos de subagentes para `define_subagent` se almacenan en `.agents/subagents/` (y no en `.agents/agents/`) porque el cargador nativo de `.agents/agents/*.md` fuerza `enable_write_tools: false` e impide que `implementer`, `planner` y `auditor` escriban archivos o ejecuten comandos en terminal.

---

## Flujo de Ejecución Atómica (`/atomic`)

Cuando el usuario solicita desarrollar una funcionalidad, corrección o refactorización (o invoca `/atomic` desde `.claude/skills/atomic/SKILL.md` o `.agents/skills/atomic/SKILL.md`), el Orquestador ejecuta estrictamente estos 4 pasos:

1. **Inicialización / Recuperación de Estado**:
   - Leer `MEMORY/architecture.md` y `MEMORY/active_tasks.md`.
   - Si `MEMORY/active_tasks.md` está en estado `EN_PROGRESO` (por ejemplo, tras ejecutar `/clear` o `/compact`), **no re-planificar**: retomar directamente desde la primera tarea con estado `[ ]` o `[/]`.

2. **Fase 1 — Exploración Quirúrgica (`explorer`)**:
   - Invocar al subagente `explorer` con el objetivo del usuario.
   - Recibir el reporte compacto (< 40 líneas) con rutas exactas, rangos de líneas (`Lx-Ly`) y firmas afectadas.

3. **Fase 2 — Planificación Atómica (`planner`) y Freno de Aprobación**:
   - Invocar al subagente `planner` pasándole el reporte de `explorer`.
   - `planner` escribe la tabla de tareas atómicas (`T1..Tn`, máximo 1–2 archivos por tarea) en `MEMORY/active_tasks.md`.
   - **FRENO OBLIGATORIO**: Mostrar el plan al usuario y **detenerse a esperar su aprobación explícita** antes de ejecutar `T1`.

4. **Fase 3 — Bucle de Ejecución (Una Sola Tarea Atómica `Ti` a la Vez)**:
   - Por cada tarea pendiente `Ti` en orden secuencial:
     1. Marcar `Ti` como `[/]` en `MEMORY/active_tasks.md`.
     2. Invocar a `implementer` asignándole **únicamente** `Ti` y sus archivos/líneas permitidas.
     3. Invocar a `auditor` para verificar `Ti` (`git status --short`, `git diff`, `npm test`, `npm run build`, `npm --prefix client run lint` e invariantes de `AGENTS.md`).
        - Si `auditor` devuelve `REJECTED`, re-invocar a `implementer` con las causas exactas (máx. 2 reintentos; si persiste, detenerse y consultar al usuario).
     4. Con `APPROVED` de `auditor`, actualizar `Ti` a `[x]` en `MEMORY/active_tasks.md`.
     5. Ejecutar `git add <rutas_explicitas_de_Ti>` (nunca `git add .` ni `git add -A`, y sin incluir `MEMORY/active_tasks.md` en commits intermedios de código) y `git commit -m "<mensaje_previsto_de_Ti>"`.
   - Al completar la última tarea `Tn`, dejar `MEMORY/active_tasks.md` en estado `INACTIVO` (plantilla limpia) o incluir su cierre en el commit final de documentación según el plan.

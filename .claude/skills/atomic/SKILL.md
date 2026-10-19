---
name: atomic
description: >-
  Ejecuta el flujo de trabajo por Tareas Atómicas con Aislamiento de Contexto
  (MEMORY/, explorer, planner, implementer, auditor) para optimizar el consumo
  de tokens y garantizar la calidad en cada paso.
---

# Flujo de Orquestación por Tareas Atómicas (`/atomic`)

Cuando se invoca `/atomic <solicitud o ruta de fase>` (o `/atomic continue`), la sesión principal actúa **exclusivamente como Orquestador de Estado**.

> **Regla de Oro de Aislamiento de Contexto:** El Orquestador **NUNCA** lee archivos largos de `server/`, `client/` o `tests/`, ni edita código de negocio por su cuenta. Toda lectura profunda, planificación, codificación y verificación se delega a subagentes efímeros con ventanas de contexto limpias, comunicándose a través de `MEMORY/architecture.md` y `MEMORY/active_tasks.md`.

---

## 1. Equivalencias de Modelos y Herramientas (Claude Code ↔ Antigravity / Gemini)

| Rol | Claude Code (`.claude/agents/*.md`) | Antigravity / Gemini (`.agents/subagents/*.md`) | Permisos y Responsabilidad |
| :--- | :--- | :--- | :--- |
| **Orquestador** | Claude **Opus** | Gemini **Pro / Argon** | Coordina el ciclo, presenta el plan al usuario y ejecuta `git commit` por tarea aprobada. |
| **`explorer`** | Claude **Haiku** (`tools: Read, Grep, Glob` en `.claude/agents/explorer.md`) | Gemini **`flash` / `flash_lite`** (`enable_write_tools: false` o `research`, documentado en `.agents/subagents/explorer.md`) | Solo lectura. Busca en `MEMORY/architecture.md` y `PROJECT_INDEX.md` y devuelve coordenadas exactas (`archivo:LíneaInicio-LíneaFin`) en `< 40` líneas. |
| **`planner`** | Claude **Opus / Sonnet** (`tools: Read, Grep, Glob, Write, Edit` en `.claude/agents/planner.md`) | Gemini **`pro`** (`enable_write_tools: true`, documentado en `.agents/subagents/planner.md`) | Diseña la cola de tareas atómicas (`T1..Tn`, máx 1–2 archivos por tarea), escribe en `MEMORY/active_tasks.md` y genera la carpeta de especificaciones de tareas en `docs/plan-*/<fase_carpeta>/` (`00_FASE_OVERVIEW.md` y `Ti_*.md`). |
| **`implementer`** | Claude **Sonnet** (`tools: Read, Write, Edit, Grep, Glob` en `.claude/agents/implementer.md`) | Gemini **`pro` / `flash`** (`enable_write_tools: true`, documentado en `.agents/subagents/implementer.md`) | Ejecuta **una única tarea `Ti`** por invocación, leyendo y modificando solo los archivos y rangos permitidos para `Ti`. |
| **`auditor`** | Claude **Sonnet** (`tools: Read, Grep, Bash` en `.claude/agents/auditor.md`) | Gemini **`flash`** (`enable_write_tools: true` en `.agents/subagents/auditor.md` para habilitar `run_command`, prohibido editar archivos) | Corre `git status -sb`, `git diff`, tests/build/lint según corresponda y emite veredicto binario: `STATUS: APPROVED` o `STATUS: REJECTED`. |

### Nota de compatibilidad entre plataformas
- **En Claude Code**: los subagentes se descubren nativamente desde `.claude/agents/*.md` con su frontmatter YAML (`name`, `description`, `model`, `tools`).
- **En Antigravity / Gemini**: los templates de subagentes se almacenan en `.agents/subagents/*.md` (nunca en `.agents/agents/*.md`, ya que el cargador estático de `.agents/agents/` fuerza modo solo lectura en caché y deshabilita `write_to_file` y `run_command`). El Orquestador en Antigravity los registra en la sesión con `define_subagent` (`enable_write_tools: true` para `planner`, `implementer` y `auditor`; `false` para `explorer`) y los invoca con `invoke_subagent` usando `Model: 'inherit'` por defecto (salvo que el usuario autorice explícitamente en el prompt usar los tiers `'flash_lite'`, `'flash'` o `'pro'`).

---

## 2. Las 4 Etapas del Ciclo `/atomic`

### Etapa 0 — Sincronización de Memoria y Continuación (`/atomic continue`)

1. Leer únicamente `MEMORY/architecture.md` y `MEMORY/active_tasks.md`.
2. **Detección de reanudación (`/atomic continue` o estado `EN_PROGRESO`)**:
   - Si `MEMORY/active_tasks.md` tiene `Estado Global: EN_PROGRESO` y existen tareas pendientes (`[ ]`) o en curso (`[/]`), **no re-explorar ni re-planificar**.
   - Retomar directamente en la **Etapa 3** desde la primera tarea `[/]` o `[ ]` (ideal después de ejecutar `/clear` en Claude Code o iniciar una nueva conversación en Antigravity).
3. Si `MEMORY/active_tasks.md` está en `INACTIVO` o el usuario solicitó una nueva feature/fase, avanzar a la **Etapa 1**.

---

### Etapa 1 — Reconocimiento Quirúrgico (`explorer`)

1. **Prohibición estricta**: El Orquestador NO debe usar herramientas de lectura/búsqueda sobre archivos largos de `server/`, `client/` o `tests/`.
2. Invocar al subagente **`explorer`** pasándole el requerimiento del usuario o la ruta del documento de fase (`docs/plan-cartera/fase-*.md` o `docs/plan-inversiones/fase-*.md`).
3. Recibir el mapa compacto de coordenadas (`< 40` líneas) con archivos, rangos de líneas exactos (`L10-L85`), funciones y dependencias afectadas.

---

### Etapa 2 — Planificación Atómica (`planner`) + Documentación Automática + FRENO DE APROBACIÓN

1. Invocar al subagente **`planner`** pasándole el objetivo del usuario y el reporte de coordenadas devuelto por `explorer`.
2. `planner` descompone el trabajo en tareas atómicas secuenciales (`T1`, `T2`, ..., `Tn`):
   - Cada tarea modifica como máximo **1 a 2 archivos** (ej. `T1`: migración/schema en `server/db.js`; `T2`: servicio/ruta + test; `T3`: API client + componente UI; `Tn`: actualizar `PROJECT_INDEX.md`).
3. **Paso de Documentación Automática de la Fragmentación**:
   - `planner` crea la subcarpeta respectiva de la fase en `docs/plan-<modulo>/<FASE_NOMBRE>/` (ej: `docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/`).
   - Genera `00_FASE_OVERVIEW.md` con el resumen ejecutivo de la fase, objetivos, prerrequisitos, ramas y tabla secuencial de tareas.
   - Genera los archivos individuales de especificación para cada tarea atómica: `Ti_<nombre_descriptivo>.md` conteniendo: Prerrequisitos, Archivos permitidos (acciones crear/modificar), Instrucciones detalladas de implementación, Criterios de verificación y Commit previsto.
4. `planner` guarda la tabla completa en `MEMORY/active_tasks.md` con enlaces a cada especificación (`Ti_*.md`) y `Estado Global: PENDIENTE_APROBACION`.
5. **FRENO OBLIGATORIO DE APROBACIÓN HUMANA**:
   - El Orquestador presenta al usuario la tabla de tareas atómicas propuesta en `MEMORY/active_tasks.md` y **detiene su turno inmediatamente**.
   - **Prohibido ejecutar `T1`** hasta que el usuario confirme explícitamente el plan (o indique ajustes).

---

### Etapa 3 — Bucle de Ejecución de Una Sola Tarea a la Vez (`implementer` → `auditor` → Commit)

Una vez aprobado el plan por el usuario, cambiar `Estado Global` a `EN_PROGRESO` en `MEMORY/active_tasks.md` y ejecutar **una sola tarea `Ti` a la vez**:

1. **Marcar inicio**: Actualizar el estado de `Ti` a `[/]` en `MEMORY/active_tasks.md`.
2. **Implementación aislada (`implementer`)**:
   - Invocar al subagente **`implementer`** pasándole **exclusivamente** la especificación de `Ti` y su lista de `Archivos Permitidos` (con rangos de líneas).
   - `implementer` ejecuta los cambios en un contexto limpio sin arrastrar el historial de tareas anteriores.
3. **Auditoría de calidad (`auditor`)**:
   - Invocar al subagente **`auditor`** indicando el ID `Ti` y los `Archivos Permitidos` de `Ti`.
   - `auditor` verifica con comandos compatibles con Windows PowerShell 5.1 (**sin usar `&&`**, separando con `;`):
     - `git status -sb` y `git diff` (alcance estricto y ausencia de cambios en `data/finanzas.db`, `.env` y `server/routes/analytics.js`).
     - Reglas de dominio de `AGENTS.md` (`decimal.js`, `roundMoney`, `withTransaction` síncrono, `formatCurrency` intacto, íconos permitidos, castellano rioplatense).
     - `npm test` si se tocaron archivos en `server/` o `tests/`.
     - `npm run build ; npm --prefix client run lint` si se tocaron archivos en `client/`.
4. **Resolución del veredicto**:
   - **Si `STATUS: REJECTED`**: Re-invocar a **`implementer`** pasándole únicamente el error puntual y `FILE:LINE` reportados por `auditor`, y volver a auditar (máximo **2 reintentos**; si persiste el fallo, detener el bucle y consultar al usuario).
   - **Si `STATUS: APPROVED`**:
     1. Marcar `Ti` como `[x]` y registrar el resultado en `MEMORY/active_tasks.md`.
     2. Realizar el commit atómico de `Ti` estadificando **únicamente** las rutas explícitas de `Ti`:
        - `git add <archivo_1_de_Ti> <archivo_2_de_Ti>`
        - `git commit -m "<mensaje_previsto_de_Ti>"`
        - **Importante**: No incluir `MEMORY/active_tasks.md` en commits intermedios (`T1..Tn-1`) para mantener el historial Git limpio.
5. Pasar a la siguiente tarea `Ti+1` o, si el contexto de la sesión creció demasiado, sugerir al usuario usar `/clear` seguido de `/atomic continue`.

---

### Etapa 4 — Cierre y Limpieza de Memoria

Al completar la última tarea `Tn` (que incluye la actualización de `PROJECT_INDEX.md` y, si cambió la arquitectura base, de `MEMORY/architecture.md`):

1. Ejecutar la verificación integral final en PowerShell 5.1:
   - `npm test ; npm run build ; npm --prefix client run lint`
2. Restablecer `MEMORY/active_tasks.md` a su plantilla limpia con `Estado Global: INACTIVO` (listo para la próxima solicitud) e incluirlo en el commit de cierre de `Tn`.
3. Entregar al usuario el **Reporte Final** con la lista de tareas completadas (`T1..Tn`), commits generados y resultados de verificación.

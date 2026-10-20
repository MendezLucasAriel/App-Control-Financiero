# [T4] Especialización de Auditores (`auditor_intermediate` y `auditor_final`)

- **Fase:** Infraestructura de Agentes `atomic_v2`
- **Dificultad:** Media
- **Modelo Asignado:** `flash` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Requerida
- **Archivos Permitidos:**
  - `.agents/subagents/auditor_intermediate.md` (CREAR)
  - `.agents/subagents/auditor_final.md` (CREAR)
  - `.agents/subagents/auditor.md` (ELIMINAR o REDIRIGIR)
  - `.claude/agents/auditor_intermediate.md` (CREAR)
  - `.claude/agents/auditor_final.md` (CREAR)
  - `.claude/agents/auditor.md` (ELIMINAR)

---

## 1. Objetivo y Responsabilidad
Reemplazar el subagente auditor genérico por dos roles especializados según el momento del ciclo de vida:

1. **`auditor_intermediate` (Auditor de Tarea Atómica):**
   - Se invoca condicionalmente al terminar cada tarea `Ti` de dificultad **Media o Alta**.
   - Ejecuta: `git status -sb`, `git diff --stat` y valida el `HANDOVER_RECEIPT` del implementador.
   - Ejecuta los tests específicos de la tarea en PowerShell 5.1 (sin operador `&&`).
   - Emite veredicto estructurado (`STATUS: APPROVED` o `STATUS: REJECTED` con archivo:línea).
   - **Regla Fail-Fast Circuit Breaker:** Si detecta un 2do rechazo consecutivo en la misma tarea, instruye al Orquestador a disparar el **Template U2 (Circuit Breaker con Opciones A/B/C)**.

2. **`auditor_final` (Auditor de Cierre de Fase y Gobernanza):**
   - Se invoca una sola vez, en la última tarea de la fase (`Tn`).
   - Ejecuta la batería de verificación oficial completa: `npm test ; npm run build ; npm --prefix client run lint`.
   - Realiza la inspección de **Gobernanza `AGENTS.md`**:
     - `server/routes/analytics.js` no modificado.
     - `data/finanzas.db` y `.env` no tocados.
     - Cantidades con `decimal.js` (sin `Number()` / `parseFloat()`).
     - `withTransaction` síncrono.
     - Sin seeds automáticos en `db.js`.
     - Tamaño de `AGENTS.md` < 24.000 bytes.
   - Emite el dictamen final para el Template U3.

---

## 2. Instrucciones Específicas de Edición

### 2.1 En `.agents/subagents/`
- Crear `auditor_intermediate.md` con `enable_write_tools: true` (necesario en Antigravity para `run_command`, con prohibición explícita de editar archivos).
- Crear `auditor_final.md` con `enable_write_tools: true` (para correr comandos completos de build/test/lint).
- Eliminar o redirigir `auditor.md`.

### 2.2 En `.claude/agents/`
- Crear `.claude/agents/auditor_intermediate.md` (`tools: Read, Grep, Bash`).
- Crear `.claude/agents/auditor_final.md` (`tools: Read, Grep, Bash`).
- Eliminar `.claude/agents/auditor.md`.

---

## 3. Criterio de Verificación
- Existen ambas definiciones con prompts especializados y sin permisos de edición sobre archivos de código.
- Se formaliza el protocolo del Circuit Breaker en `auditor_intermediate`.

---

## 4. Commit Previsto
`feat(atomic-v2): T4 especializar auditores en intermedio y final de gobernanza`

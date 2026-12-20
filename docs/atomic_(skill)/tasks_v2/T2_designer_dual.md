# [T2] Co-Diseño Dual (`designer_lead` y `designer_reviewer`)

- **Fase:** Infraestructura de Agentes `atomic_v2`
- **Dificultad:** Media
- **Modelo Asignado:** `pro` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Requerida
- **Archivos Permitidos:**
  - `.agents/subagents/designer_lead.md` (CREAR a partir de `planner.md`)
  - `.agents/subagents/designer_reviewer.md` (CREAR)
  - `.agents/subagents/planner.md` (ELIMINAR o REDIRIGIR a `designer_lead.md`)
  - `.claude/agents/designer_lead.md` (CREAR)
  - `.claude/agents/designer_reviewer.md` (CREAR)
  - `.claude/agents/planner.md` (ELIMINAR)

---

## 1. Objetivo y Responsabilidad
Implementar la división del rol de planificación en un **Co-Diseño Dual**:
1. **`designer_lead`**: Arquitecto principal. Lee `00_CONTEXTO_FASE.md` (no explora código), diseña la cola de tareas `T1..Tn` (1-2 archivos máx por tarea), clasifica la `Dificultad` (`Baja`/`Media`/`Alta`) y asigna el `Modelo` (`flash`/`pro`) para cada implementador. Genera las especificaciones individuales `Ti_*.md` y escribe en `MEMORY/active_tasks.md`.
2. **`designer_reviewer`**: Revisor crítico. En fases de alta complejidad (cambios de base de datos, colas asíncronas, motores matemáticos o financieros), lee el plan borrador de `designer_lead` y desafía:
   - Casos borde de nulos o tipos.
   - Restricciones de `AGENTS.md` (sin `Number()` en cantidades, sin `async` en `withTransaction`).
   - Tareas que toquen más de 2 archivos.
   - Dependencias cruzadas o circulares.

---

## 2. Instrucciones Específicas de Edición

### 2.1 En `.agents/subagents/`
- Crear `designer_lead.md` con permisos `enable_write_tools: true` (para escribir planes y `active_tasks.md`).
- Crear `designer_reviewer.md` con permisos `enable_write_tools: false` (solo lectura y feedback vía `send_message`).
- Eliminar o limpiar `planner.md`.

### 2.2 En `.claude/agents/`
- Crear `.claude/agents/designer_lead.md` con herramientas de lectura y edición (`Read, Edit, Write, Grep, Glob`).
- Crear `.claude/agents/designer_reviewer.md` con herramientas de solo lectura (`Read, Grep, Glob`).
- Eliminar `.claude/agents/planner.md`.

---

## 3. Criterio de Verificación
- Existen las definiciones en ambas plataformas para `designer_lead` y `designer_reviewer`.
- `designer_lead` incluye la obligación de clasificar dificultad y modelo por tarea.

---

## 4. Commit Previsto
`feat(atomic-v2): T2 implementar subagentes de co-diseno designer_lead y reviewer`

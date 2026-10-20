# [T2] Motor de Aislamiento Multi-Plan (Alternativa 2: Co-localización de Contexto)

- **Fase:** Infraestructura `/atomic` v5
- **Dificultad:** Baja
- **Modelo Asignado:** `flash` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Fast-Check
- **Archivos Permitidos:**
  - `.MEMORY/active_tasks.md` (MODIFICAR)
  - `docs/atomic_(skill)/v5_plan_tasks.md` (VALIDAR/MODIFICAR)

---

## 1. Objetivo y Responsabilidad
Implementar formalmente la **Alternativa 2 (Co-localización en Carpeta Documental del Plan)** para erradicar el cuello de botella que impedía el paralelismo entre múltiples planes:

1. **Eliminar el Contexto Global:** Se fija la regla estricta de que `00_CONTEXTO_FASE.md` **NUNCA** se ubica en la raíz de `.MEMORY/`. Reside exclusivamente dentro de la carpeta del plan respectivo (ej. `docs/plan-cartera/C4_ibkr/00_CONTEXTO_FASE.md` o `Planes_de_implementacion/1. Plan_A/00_CONTEXTO_FASE.md`).
2. **Dashboard de Planes en Vuelo:** Actualizar `.MEMORY/active_tasks.md` para que funcione como un índice global multiruta que registra:
   - Nombre de cada plan / fase activa.
   - Ruta relativa de su carpeta documental (`Ruta de Carpeta`).
   - Estado del plan (`INACTIVO`, `PLANIFICADO`, `EN_PROGRESO`, `COMPLETADO`).
   - Tarea actual en ejecución y modelo asignado.
3. **Cola Aislada por Plan:** Cada plan mantiene su propio archivo de cola (`plan_tasks.md`) y su subcarpeta de especificaciones (`tasks/` o `tareas_plan_*/`) sin tocar el estado de otros planes.
4. **Protocolo de Traspaso de 2 Chats:** Asentar la regla operativa de que el Chat 1 (Diseño) concluye emitiendo el Template U1.5 (Handoff Prompt) para iniciar la implementación en un Chat 2 con contexto cero.

---

## 2. Criterios de Aceptación
1. `.MEMORY/active_tasks.md` contiene la tabla de dashboard multiruta de planes activos.
2. `docs/atomic_(skill)/v5_plan_tasks.md` queda registrado como el sub-plan activo de infraestructura v5.
3. Se documenta la regla de resolución: si `/atomic continue` se invoca sin ruta, toma el plan que tenga `Estado: EN_PROGRESO` en el dashboard global.

---

## 3. Commit Previsto
`feat(atomic-v5): T2 implementar aislamiento multi-plan co-localizando contexto y handoff prompt`

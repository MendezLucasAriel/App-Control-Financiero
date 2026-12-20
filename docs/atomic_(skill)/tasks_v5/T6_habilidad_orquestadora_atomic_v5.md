# [T6] Habilidad Orquestadora `/atomic` v5 (Multi-Plan, Handoff Prompt y Scouts Paralelos)

- **Fase:** Infraestructura `/atomic` v5
- **Dificultad:** Alta
- **Modelo Asignado:** `pro` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Requerida
- **Archivos Permitidos:**
  - `.agents/skills/atomic/SKILL.md` (MODIFICAR)
  - `.claude/skills/atomic/SKILL.md` (MODIFICAR)

---

## 1. Objetivo y Responsabilidad
Actualizar la habilidad orquestadora en ambas plataformas para incorporar el ciclo de vida v5 completo:

1. **Invocación Multiruta:**
   - Soportar `/atomic <ruta_carpeta_plan>` (ej. `docs/plan-cartera/C4_ibkr` o `Planes_de_implementacion/1. Plan_A`).
   - Soportar `/atomic continue [ruta_carpeta_plan]` (con fallback al plan `EN_PROGRESO` en `.MEMORY/active_tasks.md`).
2. **Etapa 1 (Scouts Cuantitativos en Paralelo):**
   - Partición matemática de archivos: $\lceil N / 2 \rceil$ scouts.
   - Despacho en micro-lotes $\le 2$ archivos y ensamble en `<CARPETA_PLAN>/00_CONTEXTO_FASE.md`.
3. **Etapa 2 (Co-Diseño, Aprobación y Handoff de 2 Chats):**
   - `designer_lead` diseña arquitectura y emite **Template U1 (Freno de Aprobación Conceptual)**.
   - Al recibir aprobación del diseño, realiza la fragmentación quirúrgica generando `<CARPETA_PLAN>/tasks/` y `<CARPETA_PLAN>/plan_tasks.md`.
   - **Emisión Obligatoria del Template U1.5 (Handoff Prompt):** El Chat 1 concluye entregando el bloque copy-paste ready para arrancar el Chat 2 con contexto virgen.
4. **Etapa 3 (Bucle de Implementación en Chat 2):**
   - Ejecución secuencial aislada con telemetría.
   - Registro acumulativo de métricas en `.MEMORY/telemetry.md`.
5. **Etapa 4 (Cierre y Gobernanza):**
   - Cierre con `auditor_final`, suite completa y emisión del Template U3 con dashboard de telemetría y costo.
6. **Soporte Dual Git / Pre-Git:**
   - Commit atómico si hay Git, o asiento en la bitácora de `<CARPETA_PLAN>/plan_tasks.md` si está en Pre-Git.

---

## 2. Criterios de Aceptación
1. `.agents/skills/atomic/SKILL.md` y `.claude/skills/atomic/SKILL.md` contienen las 5 etapas actualizadas con scouts cuantitativos, rutas dinámicas de planes, Template U1.5 y telemetría.

---

## 3. Commit Previsto
`feat(atomic-v5): T6 orquestador atomic v5 con soporte multi-plan scouts paralelos y telemetria`

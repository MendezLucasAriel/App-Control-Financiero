# [T5] Adaptación de Implementador y Auditores con Telemetría y Soporte Pre-Git

- **Fase:** Infraestructura `/atomic` v5
- **Dificultad:** Media
- **Modelo Asignado:** `flash` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Requerida
- **Archivos Permitidos:**
  - `.agents/subagents/implementer.md`, `.claude/agents/implementer.md`
  - `.agents/subagents/auditor_intermediate.md`, `.claude/agents/auditor_intermediate.md`
  - `.agents/subagents/auditor_final.md`, `.claude/agents/auditor_final.md`

---

## 1. Objetivo y Responsabilidad
Actualizar los subagentes ejecutores y validadores para incorporar la telemetría sistemática y el soporte de entornos sin Git:

1. **`implementer`:**
   - Incorporar en el prompt la obligación de emitir las métricas de telemetría al concluir `Ti` dentro de `### HANDOVER_RECEIPT [Ti]`.
   - Soporte Pre-Git: Declarar con exactitud las rutas y rangos de líneas editados (`Lstart-Lend`) para permitir auditoría por lectura directa si Git no está inicializado.
2. **`auditor_intermediate`:**
   - Auditoría Dual: Verificar por `git status -sb` y `git diff --stat` si hay Git, o mediante inspección de rangos declarados con `read_file` en entornos Pre-Git.
   - Emitir en el veredicto M4 la telemetría de su turno de validación.
3. **`auditor_final`:**
   - Consolidar la tabla completa de telemetría de la fase al cerrar la última tarea `Tn`.
   - Proveer la sección de rendimiento operativo y costo para el Template U3.

---

## 2. Criterios de Aceptación
1. Las definiciones de `implementer`, `auditor_intermediate` y `auditor_final` en ambas plataformas reflejan la emisión de telemetría.
2. Se contempla la verificación en modalidad Git y Pre-Git.

---

## 3. Commit Previsto
`feat(atomic-v5): T5 adaptar implementer y auditores con telemetria y soporte pre-git`

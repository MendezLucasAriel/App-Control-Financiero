# [T3] Aislamiento del Implementador y Ficha de Entrega (`Handover Receipt`)

- **Fase:** Infraestructura de Agentes `atomic_v2`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Fast-Check
- **Archivos Permitidos:**
  - `.agents/subagents/implementer.md` (MODIFICAR)
  - `.claude/agents/implementer.md` (MODIFICAR)

---

## 1. Objetivo y Responsabilidad
Actualizar las directrices del subagente `implementer` para asegurar dos invariantes críticos de ahorro de tokens y trazabilidad:
1. **Aislamiento Estricto:** Tiene **prohibido** realizar búsquedas exploratorias del repositorio (`grep_search`, recorridos de carpetas o lectura de archivos fuera de los permitidos de `Ti`). Toda la información de contratos la obtiene exclusivamente de `00_CONTEXTO_FASE.md` o de la ficha `Ti_*.md` asignada.
2. **Ficha de Entrega Estructurada Obligatoria (`Handover Receipt`):** Al concluir su desarrollo y smoke test local, el implementador debe emitir obligatoriamente el bloque de entrega estructurado (según Template M3 de `docs/atomic_v2/00_SISTEMA_MULTI_AGENTE_ATOMIC_V2.md`) conteniendo:
   - Archivos modificados y rangos.
   - Contratos agregados o consumidos.
   - Resultado del smoke test local.
   - Alertas o advertencias para el auditor.

---

## 2. Instrucciones Específicas de Edición

### 2.1 En `.agents/subagents/implementer.md`
- Actualizar el `system_prompt` incorporando:
  - Regla: "Prohibido explorar directorios o buscar archivos fuera de los asignados a `Ti`".
  - Regla: "Al terminar, tu respuesta DEBE concluir obligatoriamente con el bloque `### HANDOVER_RECEIPT [Ti]`".
  - Incluir el formato exacto del template de entrega.

### 2.2 En `.claude/agents/implementer.md`
- Sincronizar las mismas reglas operativas en la definición de Claude Code.

---

## 3. Criterio de Verificación
- Ambos archivos contienen la prohibición de exploración y la plantilla obligatoria de entrega.

---

## 4. Commit Previsto
`feat(atomic-v2): T3 agregar aislamiento de contexto y handover receipt al implementer`

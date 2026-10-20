# [T6] Plantillas de Memoria, Gobernanza y Cierre

- **Fase:** Infraestructura de Agentes `atomic_v2`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Fast-Check
- **Archivos Permitidos:**
  - `MEMORY/active_tasks.md` (MODIFICAR)
  - `AGENTS.md` (MODIFICAR Sección 12)
  - `PROJECT_INDEX.md` (MODIFICAR)

---

## 1. Objetivo y Responsabilidad
1. **Actualizar la Plantilla Base de `MEMORY/active_tasks.md`:**
   - Incorporar las columnas `Dificultad` (`Baja`/`Media`/`Alta`) y `Auditoría` (`Fast-Check`/`Intermedia`).
   - Agregar la sección para documentar incidentes de Circuit Breaker.
2. **Sincronizar `AGENTS.md` (Sección 12):**
   - Actualizar la tabla de equivalencias de subagentes con los nuevos nombres (`designer_lead`, `designer_reviewer`, `auditor_intermediate`, `auditor_final`).
   - Documentar la regla de auditoría condicional por dificultad y el Circuit Breaker de 2 rechazos.
   - **Invariante Crítico:** Verificar que `AGENTS.md` permanezca por debajo del límite de 24.000 bytes.
3. **Actualizar `PROJECT_INDEX.md`:**
   - Registrar la documentación de `docs/atomic_v2/` y la versión v2 de la habilidad `/atomic`.

---

## 2. Instrucciones Específicas de Edición

### 2.1 En `MEMORY/active_tasks.md`
- Actualizar la tabla modelo de tareas para incluir `Dificultad` y `Auditoría`.

### 2.2 En `AGENTS.md`
- Localizar la Sección 12 ("Flujo por Tareas Atómicas y Subagentes").
- Reemplazar la tabla de equivalencias por la nueva topología.
- Condensar el texto para asegurar que el tamaño total del archivo no exceda los 24.000 bytes.

### 2.3 En `PROJECT_INDEX.md`
- Agregar la referencia a `docs/atomic_v2/00_SISTEMA_MULTI_AGENTE_ATOMIC_V2.md`.

---

## 3. Criterio de Verificación
- `Get-Item AGENTS.md | Select-Object Length` < 24.000 bytes.
- `PROJECT_INDEX.md` incluye las nuevas referencias.

---

## 4. Commit Previsto
`docs(atomic-v2): T6 sincronizar plantillas de memoria gobernanza y PROJECT_INDEX`

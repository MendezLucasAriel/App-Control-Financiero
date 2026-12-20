# [T1] Migración a `.MEMORY/`, Catálogo de Templates y Arquitectura Desacoplada

- **Fase:** Infraestructura `/atomic` v5
- **Dificultad:** Baja
- **Modelo Asignado:** `flash` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Fast-Check (revisión de archivos y git status)
- **Archivos Permitidos:**
  - `.MEMORY/architecture.md` (CREAR a partir de `MEMORY/architecture.md`)
  - `.MEMORY/templates.md` (CREAR)
  - `.MEMORY/active_tasks.md` (CREAR a partir de `MEMORY/active_tasks.md`)
  - `MEMORY/` (ELIMINAR tras migrar)

---

## 1. Objetivo y Responsabilidad
1. Renombrar y estandarizar la carpeta de memoria persistente de `MEMORY/` a `.MEMORY/` (con punto) para distinguirla visualmente en la raíz y alinearla con `.agents/` y `.claude/`.
2. Crear `.MEMORY/templates.md` centralizando los **9 templates canónicos oficiales**:
   - **M1:** Contexto Sintetizado de Fase (`00_CONTEXTO_FASE.md`).
   - **M1.1:** Recibo de Lote de Scout (`SCOUT_BATCH_RECEIPT` con telemetría).
   - **M2:** Ficha de Tarea Atómica (`Ti_<nombre>.md`).
   - **M3:** Handover Receipt del Implementador (con telemetría).
   - **M4:** Veredicto del Auditor Intermedio (con telemetría).
   - **U1:** Freno de Aprobación Humana Conceptual.
   - **U1.5:** Prompt de Traspaso Canónico (Handoff Prompt de Chat 1 a Chat 2).
   - **U2:** Alerta Circuit Breaker (Fail-Fast 2 Errores A/B/C).
   - **U3:** Reporte Final de Cierre (con dashboard de telemetría y costo).
3. Reestructurar `.MEMORY/architecture.md` en **dos capas explícitas** (< 120 líneas):
   - **Capa 1:** Invariantes de Negocio / Dominio inmutables (precisión decimal, no tocar analytics.js ni bases reales, etc.).
   - **Capa 2:** Invariantes de Stack tecnológico actual (Node 22, Express, node:sqlite, React 19, PowerShell 5.1).

---

## 2. Criterios de Aceptación
1. Existe la carpeta `.MEMORY/` conteniendo `architecture.md`, `templates.md` y `active_tasks.md`.
2. La carpeta anterior `MEMORY/` fue removida.
3. `.MEMORY/architecture.md` no excede las 120 líneas y separa con claridad Capa 1 y Capa 2.
4. `.MEMORY/templates.md` contiene el catálogo completo de los 9 templates.

---

## 3. Commit Previsto
`docs(atomic-v5): T1 migrar a .MEMORY con catalogo de templates y arquitectura desacoplada`

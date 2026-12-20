# [T1] Scout / Indexador Liviano de Contexto

- **Fase:** Infraestructura de Agentes `atomic_v2`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash` (Antigravity) / `haiku` (Claude Code)
- **Auditoría Intermedia:** Fast-Check (revisión de archivos y git status)
- **Archivos Permitidos:**
  - `.agents/subagents/explorer.md` (MODIFICAR)
  - `.claude/agents/explorer.md` (MODIFICAR)

---

## 1. Objetivo y Responsabilidad
Redefinir el rol del subagente `explorer` para convertirlo en un **Scout / Indexador Liviano de Contexto**:
1. No debe devolver simplemente un listado de coordenadas (`archivo:LX-LY`).
2. Debe leer los archivos involucrados en la fase y **sintetizar el contexto técnico** (firmas de funciones, contratos de endpoints, esquemas DDL de SQLite y componentes UI compartidos) en el archivo de contexto de la fase (`docs/plan-<modulo>/<FASE>/00_CONTEXTO_FASE.md` o sección de memoria activa).
3. Debe incluir una directiva explícita que prohíbe que el resto de los subagentes (`designer_lead`, `implementer`) realicen búsquedas o lecturas masivas del repositorio.

---

## 2. Instrucciones Específicas de Edición

### 2.1 En `.agents/subagents/explorer.md`
- Actualizar `description` y el bloque `system_prompt`.
- Indicar que su modelo por defecto es `flash` o `flash_lite`.
- Instruir que al recibir un requerimiento de fase:
  - Localiza los archivos del scope.
  - Extrae firmas reales (`export function ...`), interfaces, esquemas DDL y exports clave.
  - Redacta el documento de contexto condensado siguiendo la plantilla M1 de `docs/atomic_v2/00_SISTEMA_MULTI_AGENTE_ATOMIC_V2.md`.
  - Devuelve al Orquestador la confirmación y la ruta del archivo generado en `< 30` líneas.

### 2.2 En `.claude/agents/explorer.md`
- Replicar exactamente la directriz y el rol para paridad en Claude Code (`tools: Read, Grep, Glob`).
- Mantener el límite de salida condensada.

---

## 3. Criterio de Verificación
- Ambos archivos (`.agents/subagents/explorer.md` y `.claude/agents/explorer.md`) reflejan el rol de Scout/Indexador.
- No se tocan archivos fuera de los permitidos.

---

## 4. Commit Previsto
`feat(atomic-v2): T1 configurar subagente explorer como scout indexador`

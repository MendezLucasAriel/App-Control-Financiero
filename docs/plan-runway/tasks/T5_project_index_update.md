# [T5] Documentación y Actualización de Estructura (PROJECT_INDEX)

- **Fase / Plan:** `docs/plan-runway/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja)
- **Archivos Permitidos:** `PROJECT_INDEX.md` (1 archivo)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y tareas `T1-T4`.

### Descripción y Alcance
1. **Actualización de `PROJECT_INDEX.md`:**
   - Registrar el nuevo router y endpoints en la sección de Backend (`server/routes/runway.js` -> `GET /api/runway`).
   - Registrar el nuevo componente `client/src/components/RunwayCard.jsx` y su función asociada en `client/src/services/api.js` (`fetchRunway`).
   - Dar de baja la entrada de `client/src/components/CapitalProjectionCard.jsx`.
   - Actualizar el estado de la fase `plan-runway` en el índice de módulos del proyecto.

- **Criterio de Aceptación:**
  - `PROJECT_INDEX.md` refleja con fidelidad matemática el estado real del árbol de archivos, endpoints y componentes de la aplicación.
  - Ninguna discrepancia en nombres de archivos o rutas.
- **Smoke Test Local:**
  Verificación de sintaxis Markdown y referencias a archivos existentes.
- **Commit Previsto:** `docs(runway): T5 actualizar PROJECT_INDEX con nuevo modulo de runway`

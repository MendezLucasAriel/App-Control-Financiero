# [T4] Integración en Dashboard & Cleanup de Monolito

- **Fase / Plan:** `docs/plan-runway/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja)
- **Archivos Permitidos:** `client/src/components/DashboardView.jsx`, `client/src/components/CapitalProjectionCard.jsx` (2 archivos)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y componente creado en `T3`.

### Descripción y Alcance
1. **Integración en `DashboardView.jsx`:**
   - Remover el import de `CapitalProjectionCard`.
   - Importar `RunwayCard` desde `./RunwayCard.jsx`.
   - Ubicar `RunwayCard` en la sección correspondiente del Dashboard en reemplazo del monolito de proyecciones.
   - Pasar props necesarias (ej. `refreshKey` o control de actualización).
2. **Eliminación / Retiro de `CapitalProjectionCard.jsx`:**
   - Eliminar el archivo `client/src/components/CapitalProjectionCard.jsx` (961 líneas, 49 KB) o vaciar su export si hay referencias residuales (confirmar que no queden referencias vivas en la app).
   - Remover cualquier import huérfano relacionado en el frontend.

- **Criterio de Aceptación:**
  - El Dashboard compila limpiamente sin advertencias de imports faltantes.
  - El bundle de Vite reduce su tamaño al eliminar el monolito redundante.
  - `npm run build` y `npm --prefix client run lint` pasan en verde.
- **Smoke Test Local:**
  `npm run build ; npm --prefix client run lint`
- **Commit Previsto:** `refactor(dashboard): T4 integrar RunwayCard y eliminar CapitalProjectionCard`

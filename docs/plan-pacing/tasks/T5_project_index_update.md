# [T5] Actualización de Documentación en PROJECT_INDEX

- **Fase / Plan:** `docs/plan-pacing/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Orquestador)
- **Archivos Permitidos:** `PROJECT_INDEX.md` (1 archivo)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y tareas `T1` a `T4`.

---

### Descripción y Alcance

1. **Catálogo de Endpoints y Rutas Backend:**
   - Registrar la nueva ruta `server/routes/pacing.js`:
     - `GET /api/pacing`: Ritmo de gasto mensual, variables proyectados, benchmark histórico de 3 meses, compromisos fijos y semáforo de alerta.
   - Registrar el nuevo archivo de pruebas `server/routes/pacing.test.js`.

2. **Catálogo de Componentes y Servicios Frontend:**
   - Registrar en `client/src/services/api.js` el método `fetchPacing`.
   - Registrar en componentes `client/src/components/PacingCard.jsx`: Widget de ritmo de gasto mensual, termómetro de días vs variables y semáforo visual.
   - Actualizar la referencia de `client/src/components/DashboardView.jsx` indicando la inclusión del widget `PacingCard`.

3. **Estado de Planes:**
   - Documentar la finalización del plan de Pacing de Gastos y Predicción Mensual (`docs/plan-pacing`).

---

- **Criterio de Aceptación:**
  - Sin roturas de formato Markdown en `PROJECT_INDEX.md`.
  - Rutas y nombres de componentes exactos y consistentes con la implementación real.
- **Smoke Test Local:**
  Inspección y verificación del archivo modificado.
- **Commit Previsto:** `docs(pacing): T5 actualizar PROJECT_INDEX con módulo de pacing y predicción mensual`

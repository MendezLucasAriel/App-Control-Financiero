# [T2] Registro en Index & Smoke Tests

- **Fase / Plan:** `docs/plan-runway/`
- **Dificultad:** Media
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/index.js`, `tests/runway.test.js` (2 archivos)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2 y especificación de `T1`.

### Descripción y Alcance
1. **Registro en `server/index.js`:**
   - Importar `runwayRouter` desde `./routes/runway.js`.
   - Registrar la ruta: `app.use('/api/runway', runwayRouter);`.
2. **Suite de Pruebas `tests/runway.test.js`:**
   - Crear test automatizado que use el runner oficial (`server/scripts/run-tests.js`).
   - Validar:
     - `GET /api/runway?mode=ars`: retorna status 200, estructura esperada con `runway_months`, `break_date`, `status` y array de compromisos mensuales.
     - `GET /api/runway?mode=consolidated`: retorna total efectivo consolidando divisas líquidas.
     - Simulación de casos borde (sin liquidez, sin gastos fijos o sin cuotas).

- **Criterio de Aceptación:**
  - El endpoint responde correctamente bajo las convenciones Express del proyecto.
  - La suite de tests pasa en verde con base temporal aislada.
  - Sin warnings ni excepciones no controladas.
- **Smoke Test Local:**
  `npm test`
- **Commit Previsto:** `test(runway): T2 registrar endpoint en index y agregar tests automatizados`

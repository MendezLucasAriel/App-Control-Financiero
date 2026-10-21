# [T2] Registro de Endpoint en Index y Tests Unitarios

- **Fase / Plan:** `docs/plan-pacing/`
- **Dificultad:** Media
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/index.js`, `server/routes/pacing.test.js` (máximo 2 archivos)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1, §2 y ficha `T1_backend_pacing_router.md`.

---

### Descripción y Alcance

1. **Registro en `server/index.js`:**
   - Importar `pacingRouter` desde `./routes/pacing.js`.
   - Registrar la ruta: `app.use('/api/pacing', pacingRouter);` manteniendo la convención de rutas de la app.

2. **Creación de Tests en `server/routes/pacing.test.js`:**
   - Usar `node:test` (`describe`, `it`, `before`, `after`) y `node:assert/strict`.
   - Preparar datos de prueba en la base SQLite temporal:
     - Crear transacciones de tipo `'gasto'` variables para el mes actual y meses anteriores.
     - Crear un gasto con `fixed_expense_id` y verificar que NO se compute en variables.
     - Crear una transacción vinculada en `installment_payments` y verificar que NO se compute en variables.
     - Configurar versión de gasto fijo y cuota de tarjeta activa para verificar compromisos fijos ($C_m$).
   - Casos a validar:
     - `GET /api/pacing`: Responde 200 con estructura esperada (`days`, `variable_expenses`, `fixed_commitments`, `total_monthly`, `pacing`).
     - Validación de moneda: `currency=INVALID` responde 400.
     - Cálculo de días: `days.total` coincide con el mes, `days.elapsed` respeta la fecha.
     - Exclusión de fijos y cuotas: `variable_expenses.accumulated` contiene únicamente los variables puros.
     - Benchmark histórico: promedio correcto de los 3 meses previos.
     - Semáforo y límites:
       - Si variable proyectado <= benchmark -> `status: 'under_control'`.
       - Si variable proyectado está entre 100% y 115% del benchmark -> `status: 'warning'`.
       - Si variable proyectado > 115% del benchmark -> `status: 'danger'`.
     - Suavizado en días 1 a 3: la proyección pondera con benchmark en vez de extrapolación lineal pura.
     - Mes cerrado pasado: `days.elapsed === days.total`, proyección igual al acumulado.

---

- **Criterio de Aceptación:**
  - Registro limpio en `server/index.js` sin alterar otras rutas ni middlewares.
  - La suite de tests pasa en verde de forma aislada e independiente.
  - No deja efectos secundarios en la base de datos (limpieza en `after` o rollback/truncate).
- **Smoke Test Local:**
  `node --test server/routes/pacing.test.js`
- **Commit Previsto:** `test(pacing): T2 registrar ruta /api/pacing y agregar tests unitarios exhaustivos`

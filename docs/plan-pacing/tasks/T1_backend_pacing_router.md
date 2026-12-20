# [T1] Backend Pacing Router & Engine

- **Fase / Plan:** `docs/plan-pacing/`
- **Dificultad:** Alta
- **Modelo Asignado:** `pro`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/routes/pacing.js` (nuevo archivo, 1 archivo)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2, §3, §4.

---

### Descripción y Alcance
Crear el router Express en `server/routes/pacing.js` que exponga `GET /api/pacing`.

#### Parámetros Query:
- `month`: Formato `YYYY-MM`. Si se omite o es inválido, tomar el mes actual derivado de `todayISO().slice(0, 7)`.
- `currency`: `'ARS' | 'USD'`. Default `'ARS'`. Si no es una de las dos, responder `400 Bad Request` con `{ success: false, error: 'Moneda no soportada' }`.

#### Lógica de Cálculo y Reglas de Negocio:

1. **Días del Mes y Progreso Temporal:**
   - Obtener el número total de días del mes $D$ (usando fecha nativa de JS o cálculo de días por mes considerando bisiestos).
   - Determinar fecha actual `today = todayISO()` (`YYYY-MM-DD`). Mes actual `curMonth = today.slice(0, 7)`.
   - Si `month === curMonth`:
     - Días transcurridos $d = \text{parseInt}(today.slice(8, 10), 10)$.
   - Si `month < curMonth` (mes cerrado pasado):
     - Días transcurridos $d = D$.
   - Si `month > curMonth` (mes futuro):
     - Días transcurridos $d = 0$.
   - Días restantes: $D - d$.
   - Porcentaje de progreso temporal: $p_t = \min(100, \text{roundMoney}((d / D) * 100, 'ARS'))$.

2. **Gastos Variables Puros Acumulados ($V_t$):**
   - Transacciones donde:
     - `type = 'gasto'`
     - `currency = ?`
     - `date >= ? AND date <= ?` (primer día del mes hasta el último día transcurrido del mes; si es el mes actual, hasta `today`; si es pasado, todo el mes).
     - `fixed_expense_id IS NULL`
     - `id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)`
     - `id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)`
   - Suma acumulada: $V_t = \text{roundMoney}(\sum \text{amount}, \text{currency})$.

3. **Benchmark Histórico ($B_{3m}$):**
   - Calcular los 3 meses calendario cerrados previos al `month` consultado (ej: si `month = '2026-10'`, los 3 meses previos son `'2026-07'`, `'2026-08'`, `'2026-09'`).
   - Para cada uno de esos 3 meses, calcular la suma de gastos variables puros del mes completo con el mismo filtro anterior.
   - Contar cuántos de esos meses tuvieron al menos 1 transacción de gasto (`mesesConDatos`).
   - Si `mesesConDatos > 0`, $B_{3m} = \text{roundMoney}(\frac{\sum \text{total\_meses}}{mesesConDatos}, \text{currency})$.
   - Si ningún mes previo tuvo gastos (`mesesConDatos === 0`), $B_{3m} = \text{null}$.

4. **Compromisos Conocidos ($C_m$):**
   - **Gastos Fijos Vigentes:** Sumar `amount` de `fixed_expenses` que tengan versión activa en el mes vía `fixed_expense_versions` (`effective_from <= month AND (effective_to IS NULL OR effective_to >= month)`), filtrado por `currency`.
   - **Cuotas de Tarjeta del Mes:**
     - Si `currency === 'ARS'`: Sumar `installment_amount` de cuotas activas en `installments` (`is_active = 1 AND start_month <= ? AND end_month >= ?`).
     - Si `currency === 'USD'`: Asignar cuotas en `0` (la tabla `installments` opera en moneda base ARS y carece de columna `currency`).
   - Compromisos totales: $C_m = \text{roundMoney}(\text{fijos} + \text{cuotas}, \text{currency})$.

5. **Proyección de Variables a Fin de Mes ($V_{\text{proy}}$):**
   - Si el mes ya cerró ($d = D$): $V_{\text{proy}} = V_t$.
   - Si el mes es futuro ($d = 0$): $V_{\text{proy}} = B_{3m} \text{ o } 0$.
   - Si el mes está en curso ($0 < d < D$):
     - Extrapolación lineal base: $V_{\text{lin}} = (V_t / d) * D$.
     - **Suavizado de primeros 3 días:**
       - Si $d = 1$ y $B_{3m} > 0$: $V_{\text{proy}} = (0.2 * V_{\text{lin}}) + (0.8 * B_{3m})$.
       - Si $d = 2$ y $B_{3m} > 0$: $V_{\text{proy}} = (0.5 * V_{\text{lin}}) + (0.5 * B_{3m})$.
       - Si $d = 3$ y $B_{3m} > 0$: $V_{\text{proy}} = (0.7 * V_{\text{lin}}) + (0.3 * B_{3m})$.
       - Si $d > 3$ o no hay $B_{3m}$: $V_{\text{proy}} = V_{\text{lin}}$.
   - Redondear: $V_{\text{proy}} = \text{roundMoney}(V_{\text{proy}}, \text{currency})$.

6. **Totales Proyectados y Desvío / Semáforo:**
   - Gasto total actual acumulado: $G_{\text{act}} = \text{roundMoney}(C_m + V_t, \text{currency})$.
   - Gasto total proyectado: $G_{\text{proy}} = \text{roundMoney}(C_m + V_{\text{proy}}, \text{currency})$.
   - Gasto esperado a la fecha para variables: $V_{\text{esp}} = B_{3m} ? \text{roundMoney}((B_{3m} / D) * d, \text{currency}) : null$.
   - Ratio de Pacing y Semáforo:
     - Si $B_{3m} > 0$:
       - `ratio_pct = Math.round((V_proy / B_3m) * 1000) / 10`
       - `delta_pct = Math.round(((V_proy - B_3m) / B_3m) * 1000) / 10`
       - Status:
         - `ratio_pct <= 100` -> `'under_control'`
         - `ratio_pct > 100 && ratio_pct <= 115` -> `'warning'`
         - `ratio_pct > 115` -> `'danger'`
     - Si no hay benchmark ($B_{3m} === null$ o 0):
       - `ratio_pct = null`, `delta_pct = null`, `status = 'under_control'`.

#### Formato de Respuesta HTTP:
```json
{
  "success": true,
  "data": {
    "month": "2026-10",
    "currency": "ARS",
    "days": {
      "total": 31,
      "elapsed": 21,
      "remaining": 10,
      "progress_pct": 67.7
    },
    "variable_expenses": {
      "accumulated": 320000.00,
      "projected": 472380.95,
      "daily_average": 15238.10,
      "benchmark_3m": 420000.00,
      "expected_to_date": 284516.13
    },
    "fixed_commitments": {
      "fixed_expenses": 250000.00,
      "installments": 110000.00,
      "total": 360000.00
    },
    "total_monthly": {
      "current_spent": 680000.00,
      "projected_total": 832380.95,
      "benchmark_total": 780000.00
    },
    "pacing": {
      "ratio_pct": 112.5,
      "delta_pct": 12.5,
      "status": "warning"
    }
  }
}
```

---

- **Criterio de Aceptación:**
  - Exporta un `express.Router()` por defecto.
  - Prohibido importar o modificar `server/routes/analytics.js`.
  - Consultas síncronas a SQLite vía `getDb()` de `server/db.js`.
  - Montos redondeados con `roundMoney` de `server/utils/decimal.js`.
  - Respuestas envueltas en try/catch devolviendo `{ success: false, error: err.message }` en caso de fallo.
- **Smoke Test Local:**
  `node -e "import('./server/routes/pacing.js').then(() => console.log('OK')).catch(console.error)"`
- **Commit Previsto:** `feat(pacing): T1 implementar router y motor de cálculo de pacing y predicción mensual`

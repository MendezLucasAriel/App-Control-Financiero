# [T1] Backend Runway Router & Engine

- **Fase / Plan:** `docs/plan-runway/`
- **Dificultad:** Alta
- **Modelo Asignado:** `pro`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/routes/runway.js` (nuevo archivo, 1 archivo)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2 y §3.

### Descripción y Alcance
Crear el router Express `server/routes/runway.js` con el endpoint `GET /api/runway`.
Parámetros query aceptados:
- `mode`: `'ars'` (default, solo cuentas ARS) | `'consolidated'` (incluye USD y USDT consolidados a CCL).
- `months_ahead`: número de meses a proyectar (default: 24).

Lógica de cálculo:
1. **Liquidez Inicial ($L$):**
   - Calcular saldo actual de cuentas líquidas (`type IN ('cash', 'bank', 'wallet')`, opcionalmente broker si tiene saldo líquido) sumando `account_movements.amount` hasta la fecha de hoy.
   - En modo `'ars'`: tomar únicamente el saldo líquido en ARS.
   - En modo `'consolidated'`: sumar saldo ARS + (saldo USD + saldo USDT) * tipo de cambio CCL (obtenido de `settings` o tabla de tipos de cambio con fallback seguro).
2. **Gastos Obligatorios Mensuales ($C_m$):**
   - **Gastos Fijos:** Sumar gastos fijos activos (`fixed_expenses` vigentes) en ARS (y convertidos si hay en USD).
   - **Cuotas / Installments:** Para cada mes futuro $m$, calcular cuotas activas que vencen en ese mes a partir de `installments` (`total_amount / installments_count` para cuotas pendientes con fecha de vencimiento en mes $m$).
   - Total mensual: $C_m = \text{Fijos}_m + \text{Cuotas}_m$.
3. **Simulación de Runway y Desendeudamiento:**
   - Iterar mes a mes restando $C_m$ de la liquidez restante.
   - Si la liquidez cae por debajo de 0 en el mes $k$:
     - Fracción de mes = $\text{Liquidez Previa} / C_k$.
     - $\text{Runway} = (k - 1) + \text{Fracción}$.
     - Estimar `break_date` (fecha exacta calculando días en base a la fracción del mes).
   - Si la liquidez sobrevive todo el horizonte de 24 meses: `runway_months: 24`, `break_date: null`.
4. **Semáforo de Salud:**
   - `runway_months < 3`: `'danger'` (Rojo).
   - `3 <= runway_months <= 6`: `'warning'` (Amarillo).
   - `runway_months > 6`: `'healthy'` (Verde).

### Payload de Respuesta:
```json
{
  "success": true,
  "data": {
    "mode": "ars",
    "liquid_capital": {
      "ars": 1500000,
      "usd": 200,
      "usdt": 100,
      "ccl_rate": 1200,
      "total_effective": 1500000
    },
    "runway_months": 5.4,
    "break_date": "2027-04-12",
    "status": "warning",
    "monthly_commitments": [
      {
        "month": "2026-11",
        "fixed_expenses": 150000,
        "installments": 80000,
        "total": 230000,
        "remaining_liquidity": 1270000
      }
    ]
  }
}
```

- **Criterio de Aceptación:**
  - Sin tocar `server/routes/analytics.js`.
  - Consultas SQLite síncronas nativas.
  - Manejo de decimales y redondeo conforme a `AGENTS.md` (no NaN, no floats desbordados).
  - Respuestas estructuradas `{ success: true, data }` o `{ success: false, error }`.
- **Smoke Test Local:**
  `node -e "import('./server/routes/runway.js').then(() => console.log('OK')).catch(console.error)"`
- **Commit Previsto:** `feat(runway): T1 implementar router y motor de calculo de runway`

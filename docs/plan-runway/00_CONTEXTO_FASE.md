# CONTEXTO SINTETIZADO: Plan Runway de Emergencia y Desacople de Proyecciones
> Generado por scouts atómicos cuantitativos (<= 2 archivos por lote).
> Prohibido a los implementadores y diseñadores escanear el repositorio fuera de este documento.

---

## 1. Rutas y Módulos Relevantes
- `client/src/components/CapitalProjectionCard.jsx` (49 KB, 961 líneas): Monolito a retirar/desacoplar del Dashboard.
- `client/src/components/DashboardView.jsx` (23.4 KB): Integra actualmente `CapitalProjectionCard` y posee `Hero Card 1` (`projected_month_balance`).
- `client/src/services/api.js`: Posee `fetchCapitalProjection` y servicios de analítica / cuentas / saldos.
- `server/routes/analytics.js` (41.6 KB): Endpoint `GET /api/analytics/projection` (L453-L738) y cálculo de saldos líquidos. **NOTA**: Sujeto a la regla de intocabilidad de `AGENTS.md` si no se autoriza o si se prefiere crear un endpoint nuevo/limpio en un router desacoplado (ej. `server/routes/runway.js` o similar).
- `client/src/components/common/ui.jsx`: Primitivas visuales (`Card`, `Badge`, `Button`, etc.).
- `client/src/utils/format.js`: `formatMoney(amount, currency)`, `formatDate(dateStr)`, `formatPct(val)`.

---

## 2. Contratos, Firmas y Funciones Exportadas

### Frontend
```javascript
// client/src/services/api.js
export async function fetchCapitalProjection(params = {}) {
  // params: { month, currency, months_ahead, mode, base_income, variable_expense }
  // GET /api/analytics/projection
}

// client/src/components/DashboardView.jsx
export default function DashboardView({
  analytics, // contiene analytics.projected_month_balance, analytics.current_balance, etc.
  currentMonth,
  currency,
  onCurrencyChange,
  refreshKey,
  onOpenAntExpense,
  onNavigateToTab
})
```

### Backend (Endpoints y helpers)
```javascript
// server/routes/analytics.js
// GET /api/analytics/projection?month=YYYY-MM&months_ahead=6&currency=ARS&mode=runway...
// Retorna:
// {
//   success: true,
//   data: {
//     currency: 'ARS',
//     mode: 'runway',
//     current_balance: 1500000,
//     pending_current_month: 200000,
//     end_of_current_month_balance: 1300000,
//     projections: [
//       {
//         month: '2026-11',
//         fixed_expenses: 150000,
//         installments: 80000,
//         total_commitments: 230000,
//         projected_balance: 1070000,
//         ...
//       }
//     ]
//   }
// }
```

---

## 3. Esquemas de Datos y Consultas Involucradas

### Tablas Relevantes
- `accounts`: Cuentas activas (`id`, `name`, `currency`, `type IN ('cash', 'bank', 'wallet', 'broker')`, `is_active`).
- `account_movements`: Movimientos (`account_id`, `amount`, `currency`, `date`, `ref_type`, `ref_id`).
- `fixed_expenses` y `fixed_expense_versions`: Gastos fijos vigentes por mes y moneda.
- `installments`: Cuotas de compras con tarjeta de crédito (`total_amount`, `installments_count`, `first_due_date`, `currency`).
- `settings`: Tipo de cambio de consolidación (`ccl` o `cripto`, cotizaciones USD/ARS, `usdt_usd_rate`).

### Lógica Matemática de Runway Crudo
- **Liquidez Inmediata ($L$):**
  - Opción Moneda Local: $\text{Saldo Líquido en ARS}$.
  - Opción Multimoneda Consolidada: $\text{Saldo ARS} + (\text{Saldo USD} + \text{Saldo USDT}) \times \text{Cotización}$.
- **Compromisos Mensuales Obligatorios ($C_m$):**
  - $C_m = \text{Gastos Fijos Activos}_m + \text{Cuotas de Tarjeta que vencen en el mes } m$.
  - Desciende con el tiempo a medida que vencen las cuotas (desendeudamiento).
- **Runway ($R$ en meses):**
  - Cantidad de meses continuos en que $L - \sum_{i=1}^{k} C_i \ge 0$.
  - Si en el mes $k$ el saldo restante $L_{rem} < C_k$, la fracción de mes adicional es $L_{rem} / C_k$.
  - **Fecha de Quiebre:** Día/mes estimado en que el saldo llega a 0.

---

## 4. Alertas Técnicas y Casos Borde Relevados
1. **Regla AGENTS.md sobre `server/routes/analytics.js`**: `AGENTS.md` prohíbe tocar `server/routes/analytics.js` en cualquier fase. Por ende, para no violar esta regla ni quebrar la suite existente, la lógica de Runway puede exponerse limpiamente en un nuevo router específico (ej. `server/routes/runway.js`) o resolver la agregación de manera desacoplada consumiendo los datos existentes.
2. **Monedas y Cuotas**: Las cuotas de tarjetas en el sistema actual están modeladas mayormente en ARS. La liquidez de choque debe permitir alternar entre "Solo ARS" o "Consolidado Total (ARS + USD/USDT)".
3. **Hero Card 1 del Dashboard**: La Hero Card 1 ya computa `projected_month_balance` para el cierre del mes en curso. No debe competir con el Runway, sino complementarse: la Hero Card 1 muestra el **cierre mensual inmediato**, mientras que la tarjeta de Runway muestra la **pista de emergencia y desendeudamiento futuro**.

# CONTEXTO SINTETIZADO: Plan Pacing de Gastos y Predicción Mensual (`plan-pacing`)
> Generado por scouts atómicos cuantitativos (<= 2 archivos por lote).
> Prohibido a los implementadores y diseñadores escanear el repositorio fuera de este documento.

---

## 1. Rutas y Módulos Relevantes
- `server/db.js`: Esquemas de `transactions`, `categories`, `fixed_expenses`, `fixed_expense_versions`, `installments`, `installment_payments`.
- `server/routes/transactions.js`: Endpoints y consultas de transacciones (`type = 'gasto'`).
- `client/src/services/api.js`: Catálogo de clientes HTTP (`API_BASE`, `buildQuery`, `sendJson`).
- `client/src/components/DashboardView.jsx`: Vista principal del Dashboard bimonetario con tarjetas de KPIs y widgets modulares (`NetWorthStrip`, `RunwayCard`, `AntExpenseRadar`).
- `client/src/utils/format.js`: Utilidades de formateo (`formatMoney`, `formatDate`, `formatPct`).

---

## 2. Contratos, Firmas y Funciones Exportadas

### Backend
- Base de datos: SQLite nativo (`node:sqlite`), transacciones síncronas `withTransaction(fn)`.
- Manejo de decimales y dinero: `roundMoney(val, currency)` de `server/utils/decimal.js`. Monedas: `'ARS' | 'USD' | 'USDT'`.
- Fecha actual: `todayISO()` de `server/utils/validation.js`.

### Frontend
```javascript
// client/src/services/api.js
export async function fetchPacing(params = {}) {
  // params: { month, currency }
  // GET /api/pacing
}

// client/src/components/DashboardView.jsx
export default function DashboardView({
  analytics,
  currentMonth,
  currency,
  onCurrencyChange,
  refreshKey,
  onOpenAntExpense,
  onNavigateToTab
})
```

---

## 3. Esquemas de Datos y DDL Relevante

### `transactions`
```sql
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('ingreso', 'gasto')),
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'ARS',
  date TEXT NOT NULL, -- Format YYYY-MM-DD
  time TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  subdivision_id INTEGER REFERENCES subdivisions(id) ON DELETE SET NULL,
  description TEXT,
  payment_method TEXT,
  is_microexpense INTEGER DEFAULT 0,
  fixed_expense_id INTEGER REFERENCES fixed_expenses(id) ON DELETE SET NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
);
```

### `fixed_expenses` y `installments`
- Fijos: `fixed_expenses` vigentes en el mes vía `fixed_expense_versions` (`effective_from <= M AND (effective_to IS NULL OR effective_to >= M)`).
- Cuotas: `installments` activas en el mes (`is_active = 1 AND start_month <= M AND end_month >= M`).

---

## 4. Lógica de Pacing y Predicción

1. **Variables Puros ($V_t$):**
   - Transacciones donde `type = 'gasto'` y `fixed_expense_id IS NULL` y no vinculadas a cuotas en `installment_payments`.
   - Fecha en el mes consultado hasta el día actual ($d$).
2. **Benchmark Histórico ($B_{3m}$):**
   - Promedio de gastos variables de los últimos 3 meses cerrados previos al mes consultado.
3. **Proyección Lineal por Ritmo de Días:**
   - Si el mes tiene $D$ días totales y transcurrieron $d$ días:
   - $\text{Variable Proyectado} = \frac{V_t}{d} \times D$.
   - $\text{Compromisos Conocidos} = \text{Gastos Fijos Vigentes} + \text{Cuotas de Tarjeta del Mes}$.
   - $\text{Total Gasto Mes Proyectado} = \text{Compromisos Conocidos} + \text{Variable Proyectado}$.
4. **Semáforo y Alerta:**
   - Desvío de Variables: $\Delta\% = \frac{\text{Variable Proyectado}}{B_{3m}} - 1$.
   - Verde (`under_control`): $\le 100\%$ del benchmark ($\Delta\% \le 0\%$).
   - Amarillo (`warning`): entre $100\%$ y $115\%$ ($0\% < \Delta\% \le 15\%$).
   - Rojo (`danger` / sobregiro): $> 115\%$ ($\Delta\% > 15\%$).

---

## 5. Alertas Técnicas y Casos Borde Relevados

1. **Regla de Intocabilidad de Analytics:** Prohibido modificar `server/routes/analytics.js`. La lógica de Pacing debe aislarse completamente en un router dedicado `server/routes/pacing.js`.
2. **Meses con pocos días transcurridos:** En los primeros días del mes (ej. día 1 a 3), la extrapolación lineal pura $\frac{V_t}{d} \times D$ puede presentar alta volatilidad si hay un gasto puntual fuerte. Debe aplicarse un suavizado o benchmark ponderado durante los primeros días.
3. **Monedas:** Pacing debe calcularse segregado por moneda (`currency: 'ARS' | 'USD'`), siendo ARS la moneda primaria operativa.
4. **Desacople en Dashboard:** El nuevo componente `PacingCard.jsx` debe ser un widget autónomo estilizado con Tailwind 4, montado en `DashboardView.jsx` y sincronizado mediante `refreshKey`.

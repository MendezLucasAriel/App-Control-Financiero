# Cola de Tareas Atómicas: Plan Pacing de Gastos y Predicción Mensual (`plan-pacing`)

> **Ruta del Plan:** `docs/plan-pacing/`  
> **Estado:** `COMPLETADO`  
> **Objetivo:** Implementar el motor de ritmo de gasto (pacing) y proyección fin de mes segregado por moneda (`ARS` / `USD`), benchmarks de 3 meses cerrados, suavizado en primeros días y visualización de semáforo con termómetro en el Dashboard bimonetario sin alterar `server/routes/analytics.js`.

---

## 1. Resumen Ejecutivo de Tareas

| Tarea | Nombre Corto | Dificultad | Modelo | Auditoría | Archivos Involucrados |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **[x] T1** | Backend Pacing Router & Engine | Alta | `pro` | Requerida (`auditor_intermediate`) | `server/routes/pacing.js` | Commit: `548c56a` |
| **[x] T2** | Registro en Index & Tests Unitarios | Media | `flash` | Requerida (`auditor_intermediate`) | `server/index.js`, `server/routes/pacing.test.js` | Commit: `174f8f4` |
| **[x] T3** | API Service & PacingCard Component | Media | `pro` | Requerida (`auditor_intermediate`) | `client/src/services/api.js`, `client/src/components/PacingCard.jsx` | Commit: `a82d4a3` |
| **[x] T4** | Integración DashboardView | Baja | `flash` | Fast-Check (Orquestador) | `client/src/components/DashboardView.jsx` | Commit: `3d6ffb2` |
| **[x] T5** | Documentación PROJECT_INDEX | Baja | `flash` | Fast-Check (Orquestador) | `PROJECT_INDEX.md` | Commit: `3826e90` |

---

## 2. Invariantes Específicas de la Fase

1. **Intocabilidad de Analytics:** Prohibido modificar `server/routes/analytics.js`. Toda la lógica de cálculo y estimación se aísla en `server/routes/pacing.js`.
2. **Segregación de Variables Puros:** Excluir estrictamente gastos con `fixed_expense_id IS NOT NULL` y transacciones vinculadas a `installment_payments`.
3. **Ponderación y Suavizado Inicial:** En los días 1 a 3 del mes en curso, aplicar suavizado ponderado con el benchmark histórico ($B_{3m}$) para mitigar volatilidad de pagos tempranos.
4. **Semáforo Canónico de Desvío:**
   - $\le 100\%$ ($\Delta\% \le 0\%$): `'under_control'` (Verde).
   - $100\% - 115\%$ ($0\% < \Delta\% \le 15\%$): `'warning'` (Amarillo).
   - $> 115\%$ ($\Delta\% > 15\%$): `'danger'` (Rojo).
5. **Moneda y Dinero:** Operación primaria en `ARS`, soporte para `USD`. Redondeo estricto con `roundMoney(val, currency)`.
6. **Frontend y Diseño:** Componente autónomo con tema oscuro `bg-slate-900 border border-slate-800 rounded-2xl`, sincronizado por `refreshKey` y usando exclusivamente íconos autorizados de `lucide-react`.
7. **Aislamiento Quirúrgico:** Máximo 1 a 2 archivos tocados por cada tarea atómica.

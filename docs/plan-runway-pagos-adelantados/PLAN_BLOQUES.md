# Plan de Implementación: Runway con Deducción de Compromisos Pagados y Adelantados

> **Ruta del Plan:** `docs/plan-runway-pagos-adelantados/PLAN_BLOQUES.md`  
> **Estado:** `COMPLETADO`  
> **Objetivo:** Evitar la doble deducción en el cálculo de Runway (`/api/runway`), reconociendo y descontando de los compromisos mensuales obligatorios (mes actual y meses futuros proyectados) los gastos fijos y cuotas de tarjetas que ya hayan sido registrados como pagados en `fixed_expense_payments` e `installment_payments`.

---

## 1. Contexto y Problema Detectado

1. **El Problema:**
   - Cuando el usuario paga por adelantado un compromiso futuro (ej. alquiler o gimnasio del mes siguiente) o durante el mes en curso, el dinero sale de su cuenta bancaria/billetera, reduciendo su `liquid_capital` disponible hoy.
   - Sin embargo, el simulador en `server/routes/runway.js` sumaba la plantilla teórica completa de `fixed_expenses` e `installments` para cada mes proyectado sin verificar si alguno de ellos ya había sido saldado (`status = 'paid'`).
   - Esto generaba un **doble descuento**: el dinero se restaba una vez al salir de la cuenta hoy, y una segunda vez como compromiso projected futuro, disminuyendo artificialmente los meses de supervivencia estimados.

2. **Reglas Acordadas con el Usuario:**
   - **Mes en curso:** Si ya se pagaron compromisos en el mes actual, solo se debe restar lo pendiente de pago (si no falta pagar nada, resta 0).
   - **Meses futuros:** Si se adelantó un pago para un mes futuro, dicho compromiso ya está cubierto y no se descuenta de nuevo en ese mes.
   - **Circuito oficial:** Solo se consideran pagos registrados a través del circuito oficial (`fixed_expense_payments` e `installment_payments`).
   - **Pagos parciales:** Si en el futuro existieran o si el estado es `'paid'`, se computa cubierto el compromiso para no duplicar el gasto.

---

## 2. Bloques Cohesivos de Implementación (`/atomic` v6)

| Bloque | Capa / Alcance | Archivos a Modificar | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | **Backend / Engine Runway + Tests** | `server/routes/runway.js`<br>`server/routes/runway.test.js` | `npm test` | `feat(runway): B1 deducir compromisos pagados en simulacion y tests` |
| **B2** | **Frontend UI / RunwayCard** | `client/src/components/RunwayCard.jsx` | `npm run build ; npm --prefix client run lint` | `feat(runway): B2 adaptar RunwayCard a compromisos pendientes y cubiertos` |
| **B3** | **Cierre y Documentación** | `PROJECT_INDEX.md`<br>`.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(runway): B3 actualizar PROJECT_INDEX y active_tasks` |

---

## 3. Especificación Detallada por Bloque

### Bloque B1: Backend Runway Engine & Tests
* **Modificación en `server/routes/runway.js`:**
  - Actualizar `fixedStmt` para hacer `LEFT JOIN fixed_expense_payments fep ON fep.fixed_expense_id = fe.id AND fep.month = ?`, excluyendo aquellos con `fep.status = 'paid'`.
  - Actualizar `installmentsStmt` para hacer `LEFT JOIN installment_payments ip ON ip.installment_id = i.id AND ip.month = ?`, excluyendo aquellos con `ip.status = 'paid'`.
  - Enriquecer los objetos de `monthly_commitments` con:
    - `fixed_expenses`: monto pendiente.
    - `installments`: monto pendiente.
    - `total`: total pendiente (`fixed_expenses + installments`).
    - `paid_fixed_expenses` y `paid_installments`: montos cubiertos en ese mes (útil para auditoría y visualización).
    - `remaining_liquidity`: liquidez tras descontar únicamente los compromisos pendientes.
* **Modificación en `server/routes/runway.test.js`:**
  - Agregar casos de prueba deterministas:
    1. Mes en curso con gastos fijos parcialmente pagados y totalmente pagados.
    2. Mes futuro con pago adelantado: verificar que `total` sea menor y que la liquidez restante no caiga.
    3. Comparación de supervivencia: verificar que adelantar un pago no reduzca `runway_months`.
* **Validación:** `npm test`.

### Bloque B2: Frontend UI & Sincronización (`RunwayCard.jsx`)
* **Modificación en `client/src/components/RunwayCard.jsx`:**
  - Unificar el acceso a las proyecciones: `data?.monthly_commitments || data?.projections || []`.
  - Soportar las propiedades `p.total ?? p.total_commitments` y `p.remaining_liquidity ?? p.remaining_capital`.
  - En la tabla de desendeudamiento y compromisos, si un mes tiene gastos fijos o cuotas cubiertas por adelantado (`fixed_expenses === 0` o `installments === 0` cuando había compromiso), mostrar un distintivo sutil o texto accesible (ej. `$ 0 (Cubierto)` o badge esmeralda).
* **Validación:** `npm run build ; npm --prefix client run lint`.

### Bloque B3: Cierre, Suite Oficial y Documentación
* **Modificación en `PROJECT_INDEX.md`:** Registrar las capacidades de deducción de pagos en Runway y compatibilidad en `RunwayCard`.
* **Modificación en `.MEMORY/active_tasks.md`:** Marcar la tarea como completada.
* **Validación:** Suite completa `npm test ; npm run build ; npm --prefix client run lint`.

---

## 4. Decisiones Técnicas y Reglas Invariantes
1. **Regla de Analytics Intocable:** `server/routes/analytics.js` **NO** se toca en ningún momento. Toda la solución reside en `server/routes/runway.js` y `RunwayCard.jsx`.
2. **Compatibilidad hacia atrás:** Si ningún compromiso está marcado como pago, el comportamiento y los resultados numéricos son idénticos a los actuales.
3. **Persistencia y transacciones:** No se requieren transacciones de escritura porque el endpoint es de solo lectura (`GET`).
4. **Shell de Windows:** Sin `&&`; encadenar con `;`.

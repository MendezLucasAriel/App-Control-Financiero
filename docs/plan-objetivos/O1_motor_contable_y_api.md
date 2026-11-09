# Fase O1 · Motor Contable de Reservas, Ritmo de Ahorro y API REST (`docs/plan-objetivos/O1_motor_contable_y_api.md`)

> **Módulo:** Objetivos de Ahorro (`docs/plan-objetivos/`)  
> **Flujo:** `/atomic` v6 Lean (Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2)  
> **Branch sugerida:** `feat/objetivos-o1-backend`  
> **Estado:** `EN_PROGRESO`

---

## 1. Contexto a Leer y Prerrequisitos

1. **Lectura obligatoria antes de codificar:**
   - `.MEMORY/architecture.md`
   - `docs/plan-objetivos/00_FLUJO_DE_TRABAJO.md` (Decisiones `D1` a `D11` y modelo de datos)
   - `server/db.js`
   - `server/utils/ledger.js`
   - `server/routes/accounts.js`
   - `server/routes/transactions.js`
   - `server/routes/settings.js`
2. **Prerrequisitos:**
   - Suite actual en verde (`npm test`).
   - **Prohibido** tocar `server/routes/analytics.js`, `server/routes/runway.js` o `data/finanzas.db`.

---

## 2. Archivos Permitidos en O1

- `server/db.js` (agregar tablas `savings_goals` y `savings_goal_movements`)
- `server/services/savingsGoalsService.js` (nuevo: motor contable de reservas, ritmo/pacing, conversión FX automática, gasto desde objetivo, cancelación y deducción por invasión)
- `server/services/savingsGoalsService.test.js` (nuevo: tests unitarios del servicio)
- `server/routes/savingsGoals.js` (nuevo: endpoints REST `/api/savings-goals`)
- `server/routes/savingsGoals.test.js` (nuevo: tests de integración HTTP de objetivos y blindaje de cuentas/transacciones)
- `server/index.js` (registrar `/api/savings-goals`)
- `server/routes/accounts.js` (enriquecer saldos con `reserved` y `available`; bloquear desactivación/borrado con fondos encerrados; chequeo/deducción de invasión de ahorros en transferencias, conversiones y ajustes)
- `server/routes/transactions.js` (chequeo/deducción de invasión de ahorros en `POST /api/transactions` para gastos vinculados a cuenta)
- `server/routes/settings.js` (agregar `savings_goals` y `savings_goal_movements` a `PATRIMONIO_TABLES`)
- `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md` (en el Bloque B3)

---

## 3. Especificación Técnica Detallada por Bloque

### Bloque B1: Esquema SQLite (`db.js`) y Servicio `server/services/savingsGoalsService.js` + Tests Unitarios

#### 3.1.1 Esquema en `server/db.js`
Dentro de `initDatabase()`, crear `savings_goals` y `savings_goal_movements` con sus índices tal como se define en `docs/plan-objetivos/00_FLUJO_DE_TRABAJO.md` §2.

#### 3.1.2 Funciones de `server/services/savingsGoalsService.js`
1. **Cálculo de Reservas por Cuenta y por Objetivo:**
   - `getGoalAccountBreakdown(goalId)`:
     Devuelve por cada cuenta que interactuó con el objetivo:
     ```js
     [{
       account_id,
       account_name,
       account_type,
       account_color,
       is_active,
       contributed_amount,
       withdrawn_amount,
       spent_amount,
       auto_deducted_amount,
       cancel_released_amount,
       refunded_amount,
       reserved_amount // max(0, contributed - withdrawn - spent - auto_deducted - cancel_released) (0 si goal.status === 'cancelled')
     }]
     ```
   - `getAccountReservedMap()`:
     Retorna `{ [accountId]: { ARS: number, USD: number, USDT: number } }` sumando `reserved_amount` de todos los objetivos con `status IN ('active', 'completed')`.
   - `getAccountReservedDetails(accountId, currency = null)`:
     Lista qué objetivos activos tienen `reserved_amount > 0` en esa cuenta (y moneda opcional), ordenados por `COALESCE(target_date, '9999-12-31') DESC, id DESC` (fecha objetivo más lejana primero, según **D8**).

2. **Motor Matemático de Ritmo de Ahorro (`computeGoalPacing(goal, metrics, movements, todayStr = todayISO())`):**
   - `saved_total = roundMoney(metrics.reserved_current + metrics.spent_total, goal.currency)`
   - `remaining_amount = roundMoney(Math.max(0, goal.target_amount - saved_total), goal.currency)`
   - `progress_pct = Number(Math.min(100, (saved_total / goal.target_amount) * 100).toFixed(1))`
   - **Cronograma Lineal a Hoy (`Schedule Pacing`):**
     - Si `goal.target_date` existe y `goal.target_date > goal.start_date`:
       - `total_days = Math.max(1, diffDays(goal.start_date, goal.target_date))`
       - `elapsed_days = clamp(diffDays(goal.start_date, todayStr), 0, total_days)`
       - `remaining_days = Math.max(0, diffDays(todayStr, goal.target_date))`
       - `expected_by_today = roundMoney(goal.target_amount * (elapsed_days / total_days), goal.currency)`
       - `schedule_diff = roundMoney(saved_total - expected_by_today, goal.currency)`
       - `required_monthly_rate = remaining_days > 0 ? roundMoney(remaining_amount / Math.max(remaining_days / 30.4375, 1), goal.currency) : remaining_amount`
     - Si no tiene `target_date`, esos campos devuelven `null`.
   - **Velocidad Real Mensual (`actual_monthly_rate`) y Fecha Estimada (`estimated_completion_date`):**
     - Para evitar la distorsión del depósito inicial (*Lump Sum* del día 0, **Falla 6 / D9**):
       - Si `elapsed_days >= 15`: se toman los aportes posteriores a `start_date` (`is_initial = 0` y `date > goal.start_date`) menos retiros/auto_deducts, divididos por `Math.max(elapsed_days / 30.4375, 1)`. Si no hubo aportes posteriores al inicial, se usa `saved_total / Math.max(elapsed_days / 30.4375, 1)`.
       - Si `elapsed_days < 15`: `actual_monthly_rate = roundMoney(saved_total, goal.currency)` y `estimated_completion_date = null` (muestra diagnóstico basado en `schedule_diff`).
     - Si `actual_monthly_rate > 0` y `remaining_amount > 0` y `elapsed_days >= 15`:
       - `months_to_finish = remaining_amount / actual_monthly_rate`
       - `estimated_completion_date = addDaysISO(todayStr, Math.ceil(months_to_finish * 30.4375))`
   - **Semáforo `pacing_status` y `pacing_diagnosis` (texto en castellano rioplatense):**
     - `'completed'`: `saved_total >= goal.target_amount` $\rightarrow$ *"¡Objetivo alcanzado! Ya reuniste el 100% de la meta."*
     - `'overdue'`: `goal.target_date && todayStr > goal.target_date && saved_total < goal.target_amount` $\rightarrow$ *"Plazo cumplido con saldo pendiente para alcanzar la meta."*
     - `'ahead'`: `schedule_diff > goal.target_amount * 0.05` $\rightarrow$ *"Venís ahorrando por encima del ritmo necesario (adelantado respecto a la meta)."*
     - `'behind'`: `schedule_diff < -(goal.target_amount * 0.05)` $\rightarrow$ *"Ritmo insuficiente: venís por debajo del ahorro esperado al día de hoy."*
     - `'on_track'`: caso contrario $\rightarrow$ *"Venís ahorrando a buen ritmo, alineado con el tiempo acordado."*

3. **Operaciones Transaccionales del Servicio:**
   - `contributeToGoal(goalId, payload)`:
     - Soporta aporte directo en `goal.currency` o aporte con conversión desde `source_currency !== goal.currency` (**D3**).
     - Si `source_currency === goal.currency`:
       - Verifica saldo `available` de la cuenta (`total - reserved`). Si `amount > available`, permite guardar o bloquea si supera el `total` real de la cuenta (`400 Bad Request`: *"No podés reservar más dinero del saldo total existente en la cuenta."*).
       - Inserta `kind = 'contribute'` en `savings_goal_movements`.
     - Si `source_currency !== goal.currency`:
       - Requiere `source_amount > 0` y `exchange_rate > 0` (o calcula `amount` en `goal.currency` usando `exchange_rate`).
       - Verifica que la cuenta tenga saldo disponible en `source_currency` (o al menos saldo total suficiente en `source_currency`).
       - Dentro de `withTransaction()`:
         1. Inserta la conversión en `currency_conversions` (`from_currency = source_currency`, `from_amount = source_amount`, `to_currency = goal.currency`, `to_amount = target_amount_credited`) y los 2 movimientos en `account_movements` (`fx_out` en `source_currency` y `fx_in` en `goal.currency`).
         2. Inserta `kind = 'contribute'` en `savings_goal_movements` por `target_amount_credited` en `goal.currency` con `conversion_id`.
   - `withdrawFromGoal(goalId, { account_id, amount, date, notes })`:
     - Verifica que `amount <= Reserved(goalId, account_id)` (**D4**). Si supera, lanza `400` (*"La cuenta seleccionada solo tiene $X reservados en este objetivo."*).
     - Inserta `kind = 'withdraw'` en `savings_goal_movements`.
   - `spendFromGoal(goalId, { account_id, amount, date, category_id, subdivision_id, description, notes })`:
     - Verifica que `amount <= Reserved(goalId, account_id)` (**D5**).
     - Verifica que la moneda del objetivo sea compatible con `transactions` (`ARS` o `USD`; si el objetivo es `USDT`, convierte o requiere cuenta; nota: si `goal.currency === 'USDT'`, registra el movimiento de liberación y ajuste o transacción equivalente).
     - En `withTransaction()`:
       1. Inserta el gasto en `transactions` (`type = 'gasto'`, `account_id`, `currency`, `amount`, `description`, `category_id`, `subdivision_id`, `date`).
       2. Inserta `kind = 'spend'` en `savings_goal_movements` con `transaction_id`.
       3. Si con este gasto o ahorro `saved_total >= goal.target_amount` y `reserved_current === 0`, marca opcionalmente o permite marcar `status = 'completed'`.
   - `cancelGoal(goalId, { spent_resolution = 'total_loss', partial_refunds = [], date = todayISO(), notes })`:
     - Para cada cuenta con `reserved_amount > 0`, inserta `kind = 'cancel_release'` por `reserved_amount` (**D6**).
     - Si el objetivo tenía `spent_total > 0`:
       - Valida `spent_resolution IN ('total_loss', 'full_refund', 'partial_refund')`.
       - Si `'full_refund'`: por cada cuenta con `spent_amount > 0`, crea en `transactions` un `ingreso` por `spent_amount` vinculado a esa `account_id` (`description: "Reembolso cancelación objetivo: <goal.name>"`) e inserta `kind = 'refund'` en `savings_goal_movements`.
       - Si `'partial_refund'`: valida `partial_refunds` (`[{ account_id, amount }]` donde `0 <= amount <= spent_amount` de esa cuenta y suma > 0), creando en `transactions` los ingresos por los montos recuperados e insertando `kind = 'refund'`.
     - Actualiza `savings_goals` a `status = 'cancelled'`, `cancelled_at = datetime('now')`, `cancel_resolution`.
   - `checkAndApplyReserveInvasion({ account_id, currency, amount_needed, allow_goal_deduction = false, goal_deductions = null, date = todayISO(), ref_info = {} })`:
     - Calcula `total = getBalances(account_id)[currency]`, `reserved = getAccountReservedMap()[account_id]?.[currency] || 0`, `available = roundMoney(total - reserved, currency)`.
     - Si `amount_needed <= available` o `reserved <= 0`: retorna `{ invaded: false, warnings: [] }`.
     - Si `amount_needed > available` y `reserved > 0`:
       - `invasion_amount = roundMoney(Math.min(reserved, amount_needed - Math.max(0, available)), currency)`
       - Obtiene `affected_goals = getAccountReservedDetails(account_id, currency)`.
       - Si `!allow_goal_deduction`: retorna `{ invaded: true, requires_confirmation: true, invasion_amount, available_balance: Math.max(0, available), total_balance: total, reserved_balance: reserved, affected_goals }` para que el endpoint devuelva `409 Conflict` (`code: 'GOAL_RESERVE_INVASION'`).
       - Si `allow_goal_deduction === true`:
         - Reparte `invasion_amount` entre los objetivos de esa cuenta (usando `goal_deductions` si fue provisto y válido, o bien en cascada empezando por el de `target_date` más lejana).
         - Inserta filas `kind = 'auto_deduct'` en `savings_goal_movements` y devuelve `{ invaded: true, requires_confirmation: false, deductions: [...], warnings: [...] }`.

---

### Bloque B2: Router `/api/savings-goals` + Blindaje en `accounts.js`, `transactions.js`, `settings.js` + Tests HTTP

1. **Endpoints en `server/routes/savingsGoals.js` (registrado en `server/index.js` como `/api/savings-goals`):**
   - `GET /api/savings-goals?status=all|active|completed|cancelled`: Lista todos los objetivos enriquecidos con `saved_total`, `reserved_current`, `spent_total`, `pacing` (todas las métricas de ritmo), `by_account` y resumen global.
   - `GET /api/savings-goals/:id`: Detalle del objetivo + `by_account` + historial `movements`.
   - `POST /api/savings-goals`: Crea objetivo (con `initial_contribution` opcional dentro de la misma transacción, marcando `is_initial = 1`).
   - `PUT /api/savings-goals/:id`: Edita `name`, `target_amount`, `start_date`, `target_date`, `color`, `icon`, `notes` o marca como `completed`.
   - `POST /api/savings-goals/:id/contribute`: Aporta fondos desde una cuenta (misma moneda o con conversión FX automática).
   - `POST /api/savings-goals/:id/withdraw`: Retira parcialmente fondos de vuelta a una de las cuentas aportantes.
   - `POST /api/savings-goals/:id/spend`: Registra un gasto real del objetivo contra una de sus cuentas respaldatorias.
   - `POST /api/savings-goals/:id/cancel`: Cancela el objetivo, libera automáticamente las reservas a sus cuentas origen y procesa `spent_resolution` (`total_loss` | `full_refund` | `partial_refund`).
   - `DELETE /api/savings-goals/:id`: Solo permite eliminar objetivos ya cancelados o sin reservas activas (si tiene reservas activas, pide usar `/cancel` primero o las libera).

2. **Integración en `server/routes/accounts.js`:**
   - En `GET /api/accounts` y `GET /api/accounts/net-worth`: agregar en cada cuenta `reserved_balances: { ARS, USD, USDT }` y `available_balances: { ARS, USD, USDT }` (manteniendo `balances` y `liquidity` intactos para no romper ningún consumidor existente).
   - En `PUT /api/accounts/:id` (si `is_active` cambia a `0`) y `DELETE /api/accounts/:id`: si la cuenta tiene reservas activas en objetivos (`getAccountReservedDetails(id).length > 0`), responder `409 Conflict` con `{ success: false, error: 'No podés desactivar ni eliminar esta cuenta porque tiene fondos reservados en objetivos de ahorro activos (...). Liberá o cancelá esos objetivos primero.', affected_goals }`.
   - En `POST /api/accounts/transfers`, `POST /api/accounts/conversions` y `POST /api/accounts/:id/adjustments` (cuando `amount < 0`): invocar `checkAndApplyReserveInvasion`. Si `requires_confirmation`, devolver `409` con `code: 'GOAL_RESERVE_INVASION'`; si `allow_goal_deduction: true`, ejecutar la deducción dentro de `withTransaction` y anexar los `warnings`.

3. **Integración en `server/routes/transactions.js`:**
   - En `POST /api/transactions` (cuando `type === 'gasto'` y `resolved.accountId !== null`): invocar `checkAndApplyReserveInvasion`. Si `requires_confirmation`, devolver `409` con `code: 'GOAL_RESERVE_INVASION'` (y `message`/`error` claros); si `allow_goal_deduction: true`, aplicar la deducción en `withTransaction` junto con la inserción del gasto y devolver `warnings` y `goal_deductions`.

4. **Integración en `server/routes/settings.js`:**
   - Agregar `'savings_goals'` y `'savings_goal_movements'` al final de `PATRIMONIO_TABLES`.

---

## 📋 Plan de Ejecución por Bloques: Fase O1 (`docs/plan-objetivos/O1_motor_contable_y_api.md`)

- **Objetivo:** Implementar el esquema SQLite, el motor contable de reservas/bolsillo virtual, el calculador de ritmo de ahorro (pacing), el router `/api/savings-goals` y el blindaje de cuentas y transacciones.
- **Documento del Plan:** `docs/plan-objetivos/O1_motor_contable_y_api.md`
- **Archivos Involucrados:** `server/db.js`, `server/services/savingsGoalsService.js`, `server/services/savingsGoalsService.test.js`, `server/routes/savingsGoals.js`, `server/routes/savingsGoals.test.js`, `server/index.js`, `server/routes/accounts.js`, `server/routes/transactions.js`, `server/routes/settings.js`, `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md`

### Bloques Cohesivos de Implementación (1 solo Ejecutor con Prompt Cache)
| Bloque | Capa / Alcance | Archivos a Modificar / Crear | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | Esquema DB + Motor `savingsGoalsService` + Tests Unitarios | `server/db.js`<br>`server/services/savingsGoalsService.js`<br>`server/services/savingsGoalsService.test.js` | `npm test` | `feat(objetivos): B1 esquema sqlite y motor contable savingsGoalsService con tests` |
| **B2** | Router `/api/savings-goals` + Blindaje Cuentas/Tx/Backup + Tests HTTP | `server/routes/savingsGoals.js`<br>`server/index.js`<br>`server/routes/accounts.js`<br>`server/routes/transactions.js`<br>`server/routes/settings.js`<br>`server/routes/savingsGoals.test.js` | `npm test` | `feat(objetivos): B2 endpoints savings-goals y blindaje de reservas en cuentas y transacciones` |
| **B3** | Cierre de Fase O1 y Documentación | `PROJECT_INDEX.md`<br>`.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(objetivos): actualizar PROJECT_INDEX para fase O1` |

### Decisiones y Casos Borde Acordados
- Las reservas no alteran `getBalances()` ni `runway.js` ni `analytics.js` (Invariantes **D1** y **D2**).
- Aportar en una moneda distinta a la del objetivo crea automáticamente la conversión FX en `currency_conversions` y `account_movements` dentro de `withTransaction()` (**D3**).
- Gastar desde el objetivo (`kind = 'spend'`) crea el gasto real en `transactions`, libera la reserva de la cuenta pero mantiene intacto `saved_total` (**D5**).
- Cancelar el objetivo devuelve todas las reservas activas a sus cuentas origen y exige `spent_resolution` (`total_loss` | `full_refund` | `partial_refund`) si hubo gastos previos (**D6**).

---
### 🚀 Listo para Ejecutar en Chat 2 (Contexto Limpio + Caché Continua)

Abrí un **nuevo chat** (con **Claude Sonnet** o **Gemini Pro** en exigencia **Media**) y pegá:

```text
/atomic continue docs/plan-objetivos/O1_motor_contable_y_api.md
Implementá de forma continua los bloques B1 a B3 definidos en docs/plan-objetivos/O1_motor_contable_y_api.md, validando cada bloque por consola y haciendo un commit por bloque hasta el cierre de la fase.
```

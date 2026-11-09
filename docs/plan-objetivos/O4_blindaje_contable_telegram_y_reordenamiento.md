# Fase O4 · Blindaje Contable de Reservas, Copiloto Telegram Completo y Reordenamiento de Objetivos (`docs/plan-objetivos/O4_blindaje_contable_telegram_y_reordenamiento.md`)

> **Módulo:** Objetivos de Ahorro + Cuentas + Telegram (`docs/plan-objetivos/`)  
> **Flujo:** `/atomic` v6 Lean (Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2)  
> **Branch sugerida:** `feat/objetivos-o4-blindaje-y-reordenamiento`  
> **Prerrequisito:** Fases `O1`, `O2` y `O3` completadas.  
> **Estado:** `DISEÑO`

---

## 1. Contexto a Leer y Prerrequisitos

1. **Lectura obligatoria antes de codificar:**
   - `.MEMORY/architecture.md`
   - `server/routes/accounts.js`
   - `server/routes/transactions.js`
   - `server/routes/settings.js`
   - `server/routes/installments.test.js`
   - `server/routes/savingsGoals.js`
   - `server/services/savingsGoalsService.js`
   - `server/services/telegramBot.js`
   - `client/src/services/api.js`
   - `client/src/components/savingsGoals/SavingsGoalsView.jsx`
   - `client/src/components/savingsGoals/SavingsGoalCard.jsx`
2. **Prerrequisitos:**
   - Fases O1, O2 y O3 completadas en la rama base (`feat/objetivos-o3-integracion`).

---

## 2. Archivos Permitidos en O4

- `server/routes/accounts.js` (corregir doble deducción en `POST /transfers`, `POST /conversions` y `POST /:id/adjustments`; limpiar `savings_goal_movements` en `DELETE /transfers/:id` y `DELETE /conversions/:id`)
- `server/routes/transactions.js` (limpiar `savings_goal_movements` con `kind = 'auto_deduct'` y revertir `installment_payments` a `pending` en `DELETE /:id`)
- `server/routes/settings.js` (incluir `currency` al restaurar `transactions` en `POST /restore`)
- `server/routes/installments.test.js` (ajustar fecha/vencimiento en el paso 7 de la línea 296-306 para que no falle al cruzar el día 5 del mes)
- `server/services/telegramBot.js` (emitir `notifyTransactionChange` por SSE en `insertTransfer`, `deleteTransferById`, `insertInstallment`, `deleteInstallmentById`; aplicar `checkAndApplyReserveInvasion` en `insertTransfer` y mostrar aviso en `formatTransferReceipt`)
- `server/services/telegramBot.test.js` (tests unitarios de invasión de reservas en transferencias por Telegram y emisión SSE)
- `server/services/savingsGoalsService.js` (asignar `display_order = max + 1` al crear objetivo y agregar `reorderSavingsGoals(orderedIds)`)
- `server/routes/savingsGoals.js` (endpoint `PUT /api/savings-goals/reorder` registrado antes de `PUT /:id`)
- `server/routes/savingsGoals.test.js` (verificar monto exacto descontado sin duplicación en transferencias/conversiones/ajustes, reversión en `DELETE` y endpoint `PUT /api/savings-goals/reorder`)
- `client/src/services/api.js` (agregar `reorderSavingsGoals(orderedIds)`)
- `client/src/components/savingsGoals/SavingsGoalsView.jsx` (modo `"Organizar Objetivos"` con drag & drop, flechas izquierda/derecha y actualización optimista)
- `client/src/components/savingsGoals/SavingsGoalCard.jsx` (soporte de `isOrganizing`, `draggable`, manija de arrastre y botones de movimiento)
- `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md` (en el Bloque B3)

---

## 3. Especificación Técnica Detallada por Bloque

### Bloque B1: Blindaje Contable en Cuentas, Transacciones, Backup, Telegram y Reordenamiento Backend

1. **Corrección del doble descuento en `server/routes/accounts.js`:**
   - En `POST /api/accounts/transfers`, `POST /api/accounts/conversions` y `POST /api/accounts/:id/adjustments`:
     - El chequeo preventivo inicial a `checkAndApplyReserveInvasion` debe invocarse siempre con `allow_goal_deduction: false`.
     - Si `invasionCheck.requires_confirmation && !allow_goal_deduction`, retornar `409 GOAL_RESERVE_INVASION`.
     - Solo dentro de `withTransaction` (o al confirmar el ajuste), cuando `allow_goal_deduction && invasionCheck.invaded`, invocar `checkAndApplyReserveInvasion` con `allow_goal_deduction: true` y `invasion_amount: invasionCheck.invasion_amount`, guardando el resultado en `invasionResult` para retornar `warnings` y `goal_deductions` reales.

2. **Reversión al eliminar desde la Web (`accounts.js` y `transactions.js`):**
   - En `DELETE /api/accounts/transfers/:id`: dentro de `withTransaction`, agregar `db.prepare('DELETE FROM savings_goal_movements WHERE transfer_id = ?').run(id);`.
   - En `DELETE /api/accounts/conversions/:id`: dentro de `withTransaction`, agregar `db.prepare('DELETE FROM savings_goal_movements WHERE conversion_id = ?').run(id);`.
   - En `DELETE /api/transactions/:id` (`server/routes/transactions.js`): envolver en `withTransaction`:
     - Revertir `fixed_expense_payments` (`SET status = 'pending', paid_at = NULL, transaction_id = NULL WHERE transaction_id = ?`).
     - Revertir `installment_payments` (`SET status = 'pending', paid_at = NULL, transaction_id = NULL WHERE transaction_id = ?`).
     - Eliminar deducciones de reservas asociadas: `db.prepare("DELETE FROM savings_goal_movements WHERE transaction_id = ? AND kind = 'auto_deduct'").run(id);`.
     - Eliminar la fila de `transactions`.

3. **Preservación de `currency` en `POST /api/settings/restore` (`server/routes/settings.js`):**
   - En el paso 8 (`Transactions`), incluir la columna `currency` en el `INSERT INTO transactions` usando `tx.currency ?? 'ARS'`.

4. **Corrección de test sensible a fecha en `server/routes/installments.test.js`:**
   - En la tarjeta de prueba `'Visa Test Inst'` (o en el paso 7), usar un mes futuro dinámico o `due_day: 28` para que el chequeo de cuota pendiente no falle según el día del mes en que corra la suite.

5. **Transferencias y SSE en `server/services/telegramBot.js`:**
   - En `insertTransfer`:
     - Antes de insertar la transferencia dentro de `withTransaction`, verificar `checkAndApplyReserveInvasion({ account_id: source.id, currency, amount_needed: amount, allow_goal_deduction: false, date })`.
     - Si `invCheck.invaded`, luego de insertar en `account_transfers` aplicar `checkAndApplyReserveInvasion({ ..., allow_goal_deduction: true, invasion_amount: invCheck.invasion_amount, ref_info: { transfer_id: id, notes: ... } })`.
     - Adjuntar `transfer.invasion_notice` y mostrarlo al final de `formatTransferReceipt`.
   - Emitir `notifyTransactionChange` en `insertTransfer`, `deleteTransferById`, `insertInstallment` y `deleteInstallmentById` para que la Web se actualice en tiempo real vía SSE.

6. **Endpoint de reordenamiento de Objetivos (`savingsGoalsService.js` y `savingsGoals.js`):**
   - En `createSavingsGoal`: si no se especifica `display_order` (> 0), asignar `COALESCE(MAX(display_order), 0) + 1`.
   - En `savingsGoalsService.js`: exportar `reorderSavingsGoals(orderedIds)` que valida un array no vacío de enteros positivos y actualiza `display_order = index + 1` dentro de `withTransaction`.
   - En `server/routes/savingsGoals.js`: registrar `PUT /reorder` **antes** de `PUT /:id`.

---

### Bloque B2: Reordenamiento Interactivo de Objetivos en Frontend (`SavingsGoalsView` y `SavingsGoalCard`)

1. **Cliente HTTP (`client/src/services/api.js`):**
   - Agregar `export const reorderSavingsGoals = async (orderedIds) => { ... }` (`PUT /api/savings-goals/reorder` con `{ ordered_ids: orderedIds }`).
2. **Vista `SavingsGoalsView.jsx`:**
   - Agregar estado `isOrganizing`, `draggedId` y `reorderError`.
   - Mostrar botón **"Organizar Objetivos"** / **"Listo"** en la barra superior cuando haya más de 1 objetivo en la lista actual.
   - Implementar `handleMoveGoal(fromIdx, toIdx)` con actualización optimista del array `goals` y persistencia vía `reorderSavingsGoals(orderedIds)` (con rollback si falla).
   - Implementar handlers `handleDragStart`, `handleDragOver`, `handleDrop` y `handleDragEnd`.
3. **Tarjeta `SavingsGoalCard.jsx`:**
   - Soportar props `isOrganizing`, `canMoveLeft`, `canMoveRight`, `onMoveLeft`, `onMoveRight`, `onDragStart`, `onDragOver`, `onDragEnd`, `onDrop`, `isDragging`.
   - Cuando `isOrganizing === true`, habilitar `draggable` en el contenedor y mostrar en el pie de la tarjeta los controles de mover a izquierda/derecha (`ChevronRight` rotado y normal) y el ícono SVG de agarre (*drag handle*).

---

### Bloque B3: Cierre Final y Documentación

1. Actualizar `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md` (`COMPLETADO`).
2. Ejecutar suite completa oficial (`npm test ; npm run build ; npm --prefix client run lint`).

---

## 📋 Plan de Ejecución por Bloques: Fase O4 (`docs/plan-objetivos/O4_blindaje_contable_telegram_y_reordenamiento.md`)

- **Objetivo:** Corregir el doble descuento de reservas en operaciones de cuentas, restaurar reservas al eliminar operaciones en la web, preservar moneda en restore de backups, sumar SSE + invasión de reservas en transferencias de Telegram e implementar el reordenamiento interactivo de Objetivos de Ahorro.
- **Documento del Plan:** `docs/plan-objetivos/O4_blindaje_contable_telegram_y_reordenamiento.md`
- **Archivos Involucrados:** `server/routes/accounts.js`, `server/routes/transactions.js`, `server/routes/settings.js`, `server/routes/installments.test.js`, `server/services/telegramBot.js`, `server/services/telegramBot.test.js`, `server/services/savingsGoalsService.js`, `server/routes/savingsGoals.js`, `server/routes/savingsGoals.test.js`, `client/src/services/api.js`, `client/src/components/savingsGoals/SavingsGoalsView.jsx`, `client/src/components/savingsGoals/SavingsGoalCard.jsx`, `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md`

### Bloques Cohesivos de Implementación (1 solo Ejecutor con Prompt Cache)
| Bloque | Capa / Alcance | Archivos a Modificar | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | Blindaje Contable Backend + Telegram + Endpoint Reorder + Tests | `server/routes/accounts.js`<br>`server/routes/transactions.js`<br>`server/routes/settings.js`<br>`server/routes/installments.test.js`<br>`server/services/telegramBot.js`<br>`server/services/telegramBot.test.js`<br>`server/services/savingsGoalsService.js`<br>`server/routes/savingsGoals.js`<br>`server/routes/savingsGoals.test.js` | `npm test` | `fix(objetivos): B1 blindaje de reservas en cuentas, reversion en deletes, backup currency, telegram y endpoint reorder` |
| **B2** | Reordenamiento Interactivo de Objetivos en Frontend | `client/src/services/api.js`<br>`client/src/components/savingsGoals/SavingsGoalsView.jsx`<br>`client/src/components/savingsGoals/SavingsGoalCard.jsx` | `npm run build ; npm --prefix client run lint` | `feat(objetivos): B2 reordenamiento interactivo de objetivos con drag and drop y flechas` |
| **B3** | Cierre y Documentación | `PROJECT_INDEX.md`<br>`.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(objetivos): actualizar PROJECT_INDEX para fase O4` |

### Decisiones y Casos Borde Acordados
- **Runway Financiero (`runway.js`):** Se mantiene intencionalmente sobre el Saldo Total líquido (en situación de emergencia se dispone de todo el capital).
- **Eliminación de transacciones en Web:** `DELETE /api/transactions/:id` sólo revierte movimientos de metas con `kind = 'auto_deduct'` (si el gasto era un `spend` intencional desde el modal de Objetivo, se elimina también o se revierte el gasto del objetivo para mantener consistencia).
- **Íconos en `SavingsGoalCard.jsx`:** Se respetan estrictamente los íconos permitidos en `AGENTS.md` §8 (usando `ChevronRight` con `rotate-180` para mover a la izquierda y SVG nativo para la manija de arrastre).

---
### 🚀 Listo para Ejecutar en Chat 2 (Contexto Limpio + Caché Continua)

Abrí un **nuevo chat** (con **Claude Sonnet** o **Gemini Pro** en exigencia **Media**) y pegá:

```text
/atomic continue docs/plan-objetivos/O4_blindaje_contable_telegram_y_reordenamiento.md
Implementá de forma continua los bloques B1 a B3 definidos en docs/plan-objetivos/O4_blindaje_contable_telegram_y_reordenamiento.md, validando cada bloque por consola y haciendo un commit por bloque hasta el cierre de la fase.
```

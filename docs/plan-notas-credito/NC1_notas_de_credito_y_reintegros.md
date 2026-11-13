# Fase NC1 · Notas de Crédito y Reintegros frente a Gastos (`docs/plan-notas-credito/NC1_notas_de_credito_y_reintegros.md`)

> **Módulo:** Transacciones + Cuentas + Estadísticas/Pacing + Telegram (`docs/plan-notas-credito/`)  
> **Flujo:** `/atomic` v6 Lean (Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2)  
> **Branch sugerida:** `feat/notas-de-credito-reintegros`  
> **Prerrequisito:** Esquema actual de `transactions`, `accounts` y `analytics` en `main` / rama activa.  
> **Estado:** `COMPLETADO`

---

## 1. Objetivo y Caso de Uso Principal

Permitir registrar **Notas de Crédito / Reintegros** que compensan total o parcialmente un gasto puntual (ej. pagar una cena de \$45.000 con amigos desde Mercado Pago y recibir dos transferencias de \$15.000 en Ualá y Efectivo) o una categoría/subdivisión de gasto (ej. reintegro o promoción bancaria general en Supermercado o Combustible), cumpliendo simultáneamente dos invariantes:

1. **Invariante de Caja y Cuentas (`ledger.js`):** El dinero físico entra en la cuenta y fecha reales en que te transfieren (ej. -\$45.000 en Mercado Pago, +\$15.000 en Ualá, +\$15.000 en Efectivo).
2. **Invariante de Estadísticas y Pacing (`analytics.js` y `pacingService.js`):** El reintegro **no infla los ingresos del mes**, sino que **descuenta del gasto** en la categoría/subdivisión correspondiente (ej. *Ocio y Salidas* refleja \$15.000 netos en vez de \$45.000 brutos) e impacta estadísticamente en el mes del gasto padre cuando está vinculado a uno.

---

## 2. Contexto a Leer y Prerrequisitos

1. **Lectura obligatoria antes de codificar:**
   - `.MEMORY/architecture.md`
   - `server/db.js`
   - `server/routes/transactions.js`
   - `server/routes/analytics.js` (autorizado expresamente por el usuario para esta fase)
   - `server/services/pacingService.js`
   - `server/routes/settings.js`
   - `server/services/telegramBot.js`
   - `client/src/services/api.js`
   - `client/src/App.jsx`
   - `client/src/components/QuickExpenseModal.jsx`
   - `client/src/components/TransactionsView.jsx`

---

## 3. Archivos Permitidos en NC1

- `server/db.js` (agregar columnas `is_credit_note` y `parent_transaction_id` en `transactions` vía `addColumnIfMissing` + índice `idx_tx_parent_id`)
- `server/routes/transactions.js` (validación y persistencia de `is_credit_note` y `parent_transaction_id`, herencia de categoría/subdivisión/moneda del gasto padre, tope de monto reembolsable y enriquecimiento en `GET /api/transactions` con `credit_notes`, `reimbursed_amount`, `net_amount` y `parent_description`)
- `server/routes/analytics.js` (neteo de notas de crédito en `computeMonthlyData`, `/projection` y `/distribution` usando el mes efectivo `COALESCE(pt.date, t.date)`)
- `server/services/pacingService.js` (neteo de notas de crédito en `V_t`, serie diaria y `B_3m` usando `COALESCE(pt.date, t.date)`)
- `server/routes/settings.js` (incluir `is_credit_note` y `parent_transaction_id` en `POST /api/settings/restore`)
- `server/services/telegramBot.js` (botón inline `[ ↩️ Reintegro ]` en recibos de gastos, flujo interactivo de respuesta y detección por lenguaje natural de reintegros/notas de crédito)
- `server/services/telegramBot.test.js` (tests unitarios de notas de crédito vía Telegram)
- `server/routes/transactions.creditNotes.test.js` (nuevo archivo de tests integrales para notas de crédito: CRUD, saldos en distintas cuentas, neteo en `analytics` y `pacing`, desfasaje de mes y backup/restore)
- `client/src/App.jsx` (pasar estado `creditNoteParentTx` a `QuickExpenseModal` al disparar un reintegro rápido desde `TransactionsView`)
- `client/src/components/QuickExpenseModal.jsx` (modo `'nota_credito'` con selector/buscador opcional de gasto padre o categoría de gasto, cuenta destino y monto)
- `client/src/components/TransactionsView.jsx` (vista combinada: badge de monto neto y desglose desplegable de reintegros dentro de la fila del gasto original, botón rápido `➕ Reintegro` con ícono `RotateCcw`, etiqueta en filas de nota de crédito y filtro `nota_credito`)
- `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md` (en el Bloque B3)

---

## 4. Especificación Técnica Detallada por Bloque

### Bloque B1: Esquema DB, API de Transacciones, Neteo en Analytics/Pacing, Backup y Telegram Backend

1. **Evolución de Esquema en `server/db.js`:**
   - Usar `addColumnIfMissing`:
     - `addColumnIfMissing('transactions', 'is_credit_note', 'INTEGER NOT NULL DEFAULT 0');`
     - `addColumnIfMissing('transactions', 'parent_transaction_id', 'INTEGER REFERENCES transactions(id) ON DELETE SET NULL');`
   - Crear índice:
     - `CREATE INDEX IF NOT EXISTS idx_tx_parent_id ON transactions(parent_transaction_id);`
   - **Nota sobre `ledger.js`:** Como toda Nota de Crédito se guarda en `transactions` con `type = 'ingreso'`, `is_credit_note = 1` y su propio `account_id` + `date`, `txImpactSql()` en `server/utils/ledger.js` suma automáticamente el dinero en la cuenta destino en la fecha real de la transferencia sin cambios adicionales.

2. **Reglas y Contratos en `server/routes/transactions.js`:**
   - **`POST /api/transactions` y `PUT /api/transactions/:id`:**
     - Aceptar `is_credit_note` (booleano o `0|1`) y `parent_transaction_id` (`number | null`).
     - Si `is_credit_note` es verdadero o `parent_transaction_id` está presente:
       - Forzar `type = 'ingreso'` e `is_credit_note = 1`.
       - Si se envía `parent_transaction_id`:
         - Buscar `parentTx` en `transactions`. Si no existe, retornar `404` (`"El gasto original especificado no existe"`).
         - Validar que `parentTx.type === 'gasto'` y `!parentTx.is_credit_note`. Si no, retornar `400` (`"Solo se puede asociar una nota de crédito a un gasto original"`).
         - Heredar `category_id = category_id || parentTx.category_id`, `subdivision_id = subdivision_id || parentTx.subdivision_id`, `currency = currency || parentTx.currency`, `is_microexpense = is_microexpense !== undefined ? (is_microexpense ? 1 : 0) : parentTx.is_microexpense`.
         - Validar que la suma de notas de crédito previas del mismo `parent_transaction_id` (excluyendo `id` en caso de `PUT`) más `amount` no supere `parentTx.amount + 0.01`. Si lo supera, retornar `400` (`"El total de reintegros supera el monto del gasto original"`).
       - Si `parent_transaction_id` es `null` (Nota de Crédito suelta contra categoría de gasto):
         - Validar que `category_id` esté presente y corresponda a una categoría con `type = 'gasto'`. Si no, retornar `400` (`"Una nota de crédito debe asociarse a un gasto o a una categoría de gasto"`).
   - **`GET /api/transactions`:**
     - Soportar query params adicionales: `is_credit_note` (`'1'` o `'0'`) y `parent_transaction_id`.
     - Si `type === 'ingreso'` y no se pidió `is_credit_note = '1'`, mantener comportamiento o permitir filtrar en frontend:
       - Incluir en el `SELECT` principal: `t.is_credit_note`, `t.parent_transaction_id`, `pt.description AS parent_description`, `pt.date AS parent_date`, `pt.amount AS parent_amount` mediante `LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id`.
     - Para todas las filas de `type === 'gasto'` y `is_credit_note = 0` devueltas en la consulta, buscar sus notas de crédito hijas (`WHERE parent_transaction_id IN (...) ORDER BY date ASC, id ASC`) —incluyendo aquellas con fecha en meses posteriores— y adjuntar en cada gasto:
       - `credit_notes`: array de notas de crédito hijas (con `id`, `date`, `time`, `amount`, `currency`, `description`, `payment_method`, `account_id`, `account_name`).
       - `reimbursed_amount`: suma redondeada de `credit_notes`.
       - `net_amount`: `Math.max(0, roundMoney(t.amount - reimbursed_amount, t.currency))`.

3. **Neteo en `server/routes/analytics.js` (Regla de Mes Efectivo A2):**
   - Definir mes efectivo de una transacción como `strftime('%Y-%m', COALESCE(pt.date, t.date))` donde `pt` es el gasto padre (`LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id`).
   - En **`computeMonthlyData(month, usdRate)`**:
     - Reemplazar la consulta de transacciones del mes por:
       ```sql
       SELECT t.*, c.name as category_name, c.type as category_type, s.name as subdivision_name,
              pt.date as parent_date, pt.is_microexpense as parent_is_microexpense
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id
       LEFT JOIN subdivisions s ON t.subdivision_id = s.id
       LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
       WHERE (
         (t.is_credit_note = 0 AND strftime('%Y-%m', t.date) = ?)
         OR
         (t.is_credit_note = 1 AND strftime('%Y-%m', COALESCE(pt.date, t.date)) = ?)
       )
       ```
     - Al iterar sobre `transactions`:
       - Si `tx.is_credit_note === 1`:
         - **No** sumar a `totalIncome` ni a `incomeByCategoryMap`.
         - Restar `amountArs` de `totalVariableExpenses` (`totalVariableExpenses -= amountArs`).
         - Si `tx.is_microexpense === 1 || tx.parent_is_microexpense === 1`, restar `amountArs` de `totalMicroExpenses`.
         - En `expensesByCategoryMap`, restar `amountArs` (y `tx.amount` si es USD) de la categoría `tx.category_id`.
       - Al finalizar el loop, asegurar `totalVariableExpenses = Math.max(0, totalVariableExpenses)` y `totalMicroExpenses = Math.max(0, totalMicroExpenses)`, y filtrar o acotar a `0` cualquier categoría en `expensesByCategory` cuyo `total` haya quedado `<= 0`.
   - En **`GET /api/analytics/projection`**:
     - En las consultas de `var3mRows` y `var6mRows`, incluir tanto `t.type = 'gasto'` (que suman `t.amount`) como `t.is_credit_note = 1` (que restan `-t.amount`) filtrando por fecha efectiva `strftime('%Y-%m', COALESCE(pt.date, t.date))`.
   - En **`GET /api/analytics/distribution`**:
     - Si `reqType === 'ingreso'`: agregar `AND t.is_credit_note = 0` para que las notas de crédito nunca aparezcan en la torta de ingresos.
     - Si `reqType === 'gasto'`: consultar filas donde `(t.type = 'gasto' AND strftime('%Y-%m', t.date) = ?) OR (t.is_credit_note = 1 AND strftime('%Y-%m', COALESCE(pt.date, t.date)) = ?)`, firmando el monto con `const signedAmount = r.is_credit_note ? -r.amount : r.amount`. Al armar `distribution` y `subdivisions`, omitir o acotar a 0 ítems con `total <= 0`.

4. **Neteo en `server/services/pacingService.js` (`calculatePacing`):**
   - En el cálculo de `V_t` y `dailyStmt` del mes actual (`month`), consultar con `LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id`:
     - Día efectivo dentro del mes: si `t.is_credit_note = 1` y `pt.date` pertenece al mes, usar `pt.date` cuando `t.date` sea de otro mes (o `t.date` si está en el mismo mes y `<= todayStr`), restando `-t.amount`.
   - En el benchmark histórico `histStmt` (`B_3m`), incluir `t.type = 'gasto'` (`+t.amount`) y `t.is_credit_note = 1` (`-t.amount`) filtrando por mes efectivo `strftime('%Y-%m', COALESCE(pt.date, t.date))`.

5. **Backup y Restore en `server/routes/settings.js`:**
   - En `POST /api/settings/restore`, paso 8 (`Transactions`), agregar `is_credit_note` y `parent_transaction_id` al `INSERT INTO transactions` (`tx.is_credit_note ? 1 : 0`, `tx.parent_transaction_id ?? null`), ordenando la inserción para que los gastos normales (`!tx.is_credit_note`) se inserten antes que las notas de crédito y las FK a `parent_transaction_id` sean válidas.

6. **Copiloto de Telegram en `server/services/telegramBot.js`:**
   - En `buildReceiptKeyboard(txId, isExpense = true)`: cuando se registra un gasto (`type === 'gasto'`), incluir botón `[ ↩️ Reintegro ]` con `callback_data: rmb_${txId}`.
   - Al recibir el callback `rmb_<txId>`, guardar estado en memoria para el chat (`pendingReimbursementByChat.set(chatId, { parentTxId: txId, expiresAt: ... })`) y responder pidiendo monto y cuenta destino (ej. *"↩️ Indicá el monto del reintegro para **Cena ($45.000)** y a qué cuenta entró (ej: `15000 Uala` o `15000 efectivo`):"*).
   - Soportar también detección directa por mensaje de texto: si el mensaje comienza o contiene palabras clave de reintegro (`/\b(reintegro|nota de cr[eé]dito|me devolvieron|me transfiri[oó]|me pag[oó] mi parte)\b/i`), extraer monto, cuenta destino y buscar si hace referencia a un gasto reciente del mes o a una categoría de gasto, insertando la transacción con `is_credit_note = 1` y respondiendo con el recibo detallado (mostrando Gasto Original, Reintegro acreditado, Cuenta destino y Nuevo Gasto Neto).

---

### Bloque B2: Experiencia en Frontend (`QuickExpenseModal`, `TransactionsView`, `App.jsx`)

1. **Estado de Vínculo Rápido en `client/src/App.jsx`:**
   - Permitir que `handleOpenQuickExpense(mode, parentTx = null)` reciba opcionalmente el gasto padre `parentTx` y se lo pase a `<QuickExpenseModal initialParentTx={quickExpenseParentTx} ... />`.

2. **Modal de Carga `client/src/components/QuickExpenseModal.jsx`:**
   - Agregar pestaña/modo **`↩️ Reintegro`** (`mode === 'nota_credito'`) en el selector superior junto a *Gasto*, *Hormiga* e *Ingreso*.
   - Cuando `mode === 'nota_credito'`:
     - Permitir vincular a un **Gasto Padre puntual** (si se abrió desde el botón `➕ Reintegro` de una fila ya viene preseleccionado; si se abrió desde el botón general, ofrecer un selector buscable con los gastos recientes y la opción *"Sin gasto puntual (Reintegro general a categoría)"*).
     - Si hay un gasto padre seleccionado:
       - Mostrar resumen compacto: `"Compensando: [Descripción] — Pagado: $45.000 (Restante reembolsable: $30.000)"`.
       - Sincronizar automáticamente Categoría, Subdivisión y Moneda con las del gasto padre.
     - Si es reintegro general sin gasto padre:
       - Mostrar en el selector de Categorías las categorías de tipo **`gasto`** (para elegir a qué rubro de gasto descuenta el reintegro).
     - El selector de Medio de Pago / Cuenta (`AccountSelect`) pregunta **"¿A qué cuenta o medio entró el reintegro?"** (ej. Ualá, Efectivo, Mercado Pago).
     - Enviar a `createTransaction`: `{ type: 'ingreso', is_credit_note: true, parent_transaction_id: selectedParentId || null, ... }`.

3. **Vista Combinada en `client/src/components/TransactionsView.jsx`:**
   - En el selector `typeFilter`, agregar:
     - `<option value="nota_credito">Solo Notas de Crédito / Reintegros ↩️</option>`
   - En cada fila de gasto (`item.type === 'gasto'`):
     - En la columna **Acciones**, junto al botón de eliminar, agregar botón **`➕ Reintegro`** (ícono `RotateCcw` de `lucide-react`) con tooltip *"Registrar reintegro / nota de crédito sobre este gasto"*, que invoca `onOpenQuickExpense('nota_credito', item)`.
     - Si `item.credit_notes && item.credit_notes.length > 0`:
       - Debajo del monto bruto (que se muestra tachado o atenuado), mostrar el **Neto real**: `Neto: - $15.000` y un pill interactivo `↩️ +$30.000 (2 reintegros)` con `ChevronDown` / `ChevronRight` para desplegar/ocultar las sub-filas con el detalle de cada reintegro (fecha, concepto, cuenta a la que entró, monto y botón de eliminar).
   - En las filas independientes que son `item.is_credit_note === 1`:
     - Mostrar badge **`↩️ Nota de Crédito`** e indicar debajo del concepto `"Compensa: ${item.parent_description}"` cuando tenga gasto padre.

---

### Bloque B3: Cierre Final y Documentación

1. Actualizar `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md` (`COMPLETADO`).
2. Ejecutar suite completa oficial (`npm test ; npm run build ; npm --prefix client run lint`).

---

## 📋 Plan de Ejecución por Bloques: Fase NC1 (`docs/plan-notas-credito/NC1_notas_de_credito_y_reintegros.md`)

- **Objetivo:** Implementar el soporte completo de Notas de Crédito y Reintegros frente a gastos (vinculados a un gasto padre o a una categoría de gasto), impactando el saldo real en la cuenta y fecha de cobro mientras netea las estadísticas, gráficos de categorías y Pacing en el mes del gasto original, con vista combinada en Movimientos y soporte en Telegram.
- **Documento del Plan:** `docs/plan-notas-credito/NC1_notas_de_credito_y_reintegros.md`
- **Archivos Involucrados:** `server/db.js`, `server/routes/transactions.js`, `server/routes/analytics.js`, `server/services/pacingService.js`, `server/routes/settings.js`, `server/services/telegramBot.js`, `server/services/telegramBot.test.js`, `server/routes/transactions.creditNotes.test.js`, `client/src/App.jsx`, `client/src/components/QuickExpenseModal.jsx`, `client/src/components/TransactionsView.jsx`, `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md`

### Bloques Cohesivos de Implementación (1 solo Ejecutor con Prompt Cache)
| Bloque | Capa / Alcance | Archivos a Modificar | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | DB + API Transacciones + Analytics/Pacing + Backup + Telegram + Tests | `server/db.js`<br>`server/routes/transactions.js`<br>`server/routes/analytics.js`<br>`server/services/pacingService.js`<br>`server/routes/settings.js`<br>`server/services/telegramBot.js`<br>`server/services/telegramBot.test.js`<br>`server/routes/transactions.creditNotes.test.js` | `npm test` | `feat(transactions): B1 soporte de notas de credito y reintegros en db, api, analytics, pacing y telegram` |
| **B2** | Frontend: Modal de Reintegro y Vista Combinada en Movimientos | `client/src/App.jsx`<br>`client/src/components/QuickExpenseModal.jsx`<br>`client/src/components/TransactionsView.jsx` | `npm run build ; npm --prefix client run lint` | `feat(ui): B2 modo reintegro en modal y vista combinada de notas de credito en movimientos` |
| **B3** | Cierre y Documentación | `PROJECT_INDEX.md`<br>`.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(transactions): actualizar PROJECT_INDEX para fase NC1` |

### Decisiones y Casos Borde Acordados
- **Vínculo flexible (A1):** Permite asociar la Nota de Crédito a un gasto padre puntual (`parent_transaction_id`) o cargarla suelta contra cualquier categoría/subdivisión de `type = 'gasto'`.
- **Impacto por mes efectivo vs. caja real (A2):** En cuentas bancarias (`ledger.js`), el ingreso suma en la cuenta y fecha exacta de la transferencia; en estadísticas (`analytics.js` y `pacingService.js`), si tiene gasto padre descuenta en el mes del gasto padre (`COALESCE(pt.date, t.date)`).
- **Vista combinada en UI (A3):** En la fila del gasto padre se muestra el monto neto y un desglose desplegable de sus reintegros junto con un botón rápido `➕ Reintegro` (`RotateCcw`), además de poder ver/filtrar las notas de crédito en la tabla.
- **Soporte en Telegram (A4):** Incluye botón inline `[ ↩️ Reintegro ]` en los recibos de gastos y carga por texto natural.
- **Autorización sobre `analytics.js` (A5):** Expresamente autorizada por el usuario para netear gastos variables, gastos hormiga, proyecciones y distribución por categorías/subdivisiones.

---
### 🚀 Listo para Ejecutar en Chat 2 (Contexto Limpio + Caché Continua)

Abrí un **nuevo chat** (con **Claude Sonnet** o **Gemini Pro** en exigencia **Media**) o pedime ejecutarlo acá mismo con:

```text
/atomic continue docs/plan-notas-credito/NC1_notas_de_credito_y_reintegros.md
Implementá de forma continua los bloques B1..B3 definidos en docs/plan-notas-credito/NC1_notas_de_credito_y_reintegros.md, validando cada bloque por consola y haciendo un commit por bloque hasta el cierre de la fase.
```

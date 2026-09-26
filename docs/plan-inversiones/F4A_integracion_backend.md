# F4A · Integración Transacciones ↔ Cuentas (backend)

**Branch:** `feat/inv-f4a-integracion-backend`
**Objetivo (decisión 4):** los ingresos y gastos de `transactions` impactan en el saldo de la cuenta donde ocurrieron. El vínculo se hace **por id** (`transactions.account_id`) y el texto libre `payment_method` se mapea a cuentas con la tabla `payment_method_accounts`. **Si la cuenta no existe, se crea** desde la pantalla de vinculación.

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md`
- `docs/00_Implementation_Plan_Opus.md` sección 1.7
- `server/db.js`, `server/utils/ledger.js`, `server/services/portfolioQueries.js`, `server/routes/accounts.js`
- `server/routes/transactions.js`, `server/routes/fixedExpenses.js` (POST `/:id/payment`), `server/routes/installments.js` (POST `/:id/payment`), `server/routes/settings.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR |
| `server/utils/paymentMethods.js` | CREAR |
| `server/utils/paymentMethods.test.js` | CREAR |
| `server/utils/ledger.js` | MODIFICAR |
| `server/services/portfolioQueries.js` | MODIFICAR: solo `getNetContributions` |
| `server/routes/accounts.js` | MODIFICAR |
| `server/routes/transactions.js` | MODIFICAR |
| `server/routes/fixedExpenses.js` | MODIFICAR: solo el INSERT de la transacción en `/:id/payment` |
| `server/routes/installments.js` | MODIFICAR: solo el INSERT de la transacción en `/:id/payment` |
| `server/routes/settings.js` | MODIFICAR |
| `PROJECT_INDEX.md` | MODIFICAR |

## Reglas (no cambiar)
- Las transacciones son **siempre en ARS** (la app no tiene moneda por transacción). Una transacción con cuenta suma (`ingreso`) o resta (`gasto`) al saldo **ARS** de esa cuenta.
- Las transacciones **no se copian** al ledger: `getBalances` las suma directamente. Así, editar o borrar una transacción desde cualquier pantalla actualiza el saldo solo, sin sincronizar nada.
- Los **ingresos espejo de rentas** (`asset_yields.transaction_id`) **se excluyen** del saldo (la renta ya está en el ledger). Si no se excluyen, se cuentan dos veces.
- Un `account_id` explícito siempre gana. Si no viene, se busca el `payment_method` en `payment_method_accounts`. Si no hay mapeo, o el mapeo es "ignorar" (`account_id` NULL), la transacción queda sin cuenta.
- **No tocar `analytics.js`**: el "Dinero restante" del Dashboard sigue calculándose igual.
- En `transactions.js`, `fixedExpenses.js` e `installments.js` los errores 400 se devuelven con la clave **`message`** (el frontend existente lee `res.message`). Es la única excepción a la regla 5.1.

---

## T1 · Esquema (`server/db.js`)
1. `addColumnIfMissing` ya existe en este mismo archivo (F0) y, al ser una declaración de función, se puede llamar desde `initDatabase()` sin importar nada.
2. En `initDatabase()`, después del bloque `// --- Strategies module ---`, agregar:
```js
  // --- Integration: transactions <-> accounts ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS payment_method_accounts (
      payment_method TEXT PRIMARY KEY COLLATE NOCASE,
      account_id INTEGER,            -- NULL = ignore this payment method
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );
  `);
  addColumnIfMissing('transactions', 'account_id', 'INTEGER REFERENCES accounts(id) ON DELETE SET NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id, date);');
```
3. **No** modificar el `CREATE TABLE transactions` original.

**Check:** arrancar el server dos veces. `PRAGMA table_info(transactions)` incluye `account_id` y los datos existentes siguen ahí.
**Commit:** `feat(inv-f4a): T1 columna account_id y tabla de mapeo de medios de pago`

---

## T2 · `server/utils/paymentMethods.js` + test

`paymentMethods.js`, exacto:
```js
import { db } from '../db.js';

// Suggests an account type from a free-text payment method.
// Returns null for credit cards (suggest "ignore": a card is not an account with balance).
export function guessAccountType(name) {
  const n = String(name || '').toLowerCase();
  if (/efectivo|cash/.test(n)) return 'cash';
  if (/visa|master|amex|american express|tarjeta|cr[eé]dito|cabal|naranja(?! x)/.test(n)) return null;
  if (/banco|bbva|santander|galicia|macro|naci[oó]n|provincia|icbc|hsbc|patagonia|supervielle|credicoop|ciudad|brubank/.test(n)) return 'bank';
  if (/binance|bybit|okx|kraken|coinbase|ripio|buenbit/.test(n)) return 'exchange';
  if (/iol|invertir online|balanz|cocos|ppi|bull market|ibkr|interactive|schwab/.test(n)) return 'broker';
  return 'wallet';
}

// Resolves the account of a transaction. Explicit id wins, then payment method mapping.
// Returns { accountId } or { error }.
export function resolveTransactionAccount(accountIdInput, paymentMethod) {
  if (accountIdInput !== undefined && accountIdInput !== null && accountIdInput !== '') {
    const acc = db.prepare('SELECT id FROM accounts WHERE id = ?').get(Number(accountIdInput));
    if (!acc) return { error: 'La cuenta indicada no existe.' };
    return { accountId: acc.id };
  }
  const pm = String(paymentMethod || '').trim();
  if (pm) {
    const map = db.prepare('SELECT account_id FROM payment_method_accounts WHERE payment_method = ?').get(pm);
    if (map && map.account_id) return { accountId: map.account_id };
  }
  return { accountId: null };
}
```

`paymentMethods.test.js`, exacto:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { guessAccountType } from './paymentMethods.js';

test('guessAccountType classifies common Argentine payment methods', () => {
  assert.equal(guessAccountType('Efectivo'), 'cash');
  assert.equal(guessAccountType('Visa Santander'), null);
  assert.equal(guessAccountType('Mastercard Mercado Pago'), null);
  assert.equal(guessAccountType('Banco Santander'), 'bank');
  assert.equal(guessAccountType('Mercado Pago'), 'wallet');
  assert.equal(guessAccountType('Naranja X'), 'wallet');
  assert.equal(guessAccountType('Binance'), 'exchange');
  assert.equal(guessAccountType('IOL'), 'broker');
});
```
> Este test importa `db.js`, que abre la base local. Es aceptable, porque no escribe nada.

**Check:** `npm test` → 25 pass.
**Commit:** `feat(inv-f4a): T2 clasificación y resolución de medios de pago`

---

## T3 · Saldos con transacciones (`server/utils/ledger.js`)
Agregar esta constante debajo de los imports:
```js
// ARS balance impact of transactions linked to accounts.
// Mirror incomes of asset yields are excluded (the yield is already in the ledger).
const TX_IMPACT_SQL = `
  SELECT t.account_id, COALESCE(SUM(CASE WHEN t.type = 'ingreso' THEN t.amount ELSE -t.amount END), 0) AS total
  FROM transactions t
  WHERE t.account_id IS NOT NULL
    AND t.date <= ?
    AND t.id NOT IN (SELECT transaction_id FROM asset_yields WHERE transaction_id IS NOT NULL)
`;
```
- En `getBalances(accountId, until)`: antes del `return`, agregar
```js
  const tx = db.prepare(`${TX_IMPACT_SQL} AND t.account_id = ? GROUP BY t.account_id`).get(until, accountId);
  if (tx) balances.ARS = roundMoney(balances.ARS + tx.total, 'ARS');
```
- En `getAllBalances(until)`: antes del `return`, agregar
```js
  for (const tx of db.prepare(`${TX_IMPACT_SQL} GROUP BY t.account_id`).all(until)) {
    if (!result[tx.account_id]) result[tx.account_id] = EMPTY_BALANCES();
    result[tx.account_id].ARS = roundMoney(result[tx.account_id].ARS + tx.total, 'ARS');
  }
```
- `negativeBalanceWarnings` no cambia (usa `getBalances`).

**Commit:** `feat(inv-f4a): T3 saldos incluyen transacciones vinculadas`

---

## T4 · Transacciones y pagos

### `server/routes/transactions.js`
1. Import: `import { resolveTransactionAccount } from '../utils/paymentMethods.js';`
2. En las **tres** consultas `SELECT t.*, c.name as category_name, …` (GET, POST y PUT): agregar `a.name as account_name` a las columnas y `LEFT JOIN accounts a ON t.account_id = a.id` a los joins.
3. `GET /`: nuevo filtro opcional `account_id` (`AND t.account_id = ?`).
4. `POST /`:
   - Leer `account_id` del body.
   - `const resolved = resolveTransactionAccount(account_id, payment_method);` y si `resolved.error` → `res.status(400).json({ success: false, message: resolved.error })`.
   - Si `resolved.accountId` existe y `payment_method` está vacío → usar el nombre de la cuenta (`SELECT name FROM accounts WHERE id = ?`) como `payment_method`.
   - Agregar la columna `account_id` al INSERT con valor `resolved.accountId`.
5. `PUT /:id`: **solo si** `Object.prototype.hasOwnProperty.call(req.body, 'account_id')`:
   - `null` o `''` → `UPDATE transactions SET account_id = NULL WHERE id = ?`
   - cualquier otro valor → validar con `resolveTransactionAccount(req.body.account_id)` (400 con `message` si no existe) y `UPDATE transactions SET account_id = ? WHERE id = ?`.
   - Ejecutarlo **antes** del SELECT final. El UPDATE con `COALESCE` existente no se toca.

### `server/routes/fixedExpenses.js` y `server/routes/installments.js` (solo `POST /:id/payment`)
- Import de `resolveTransactionAccount`.
- Leer `account_id` del body (junto a `payment_method`).
- Antes del INSERT de la transacción: `const pm = <el mismo valor de payment_method que ya se inserta>; const resolved = resolveTransactionAccount(account_id, pm);`. Si `resolved.error` → `400` con `message`.
- Agregar `account_id` a la lista de columnas y `resolved.accountId` a los valores del INSERT.
- **Nada más** en esos archivos.

**Check:** smoke test pasos 1 a 4.
**Commit:** `feat(inv-f4a): T4 transacciones y pagos con cuenta`

---

## T5 · Endpoints de vinculación (`server/routes/accounts.js`)
Import: `import { guessAccountType } from '../utils/paymentMethods.js';`. Declarar estas rutas **antes** de las rutas `/:id`.

### 5.1 `GET /api/accounts/payment-methods`
```sql
SELECT TRIM(payment_method) AS payment_method,
       COUNT(*) AS tx_count,
       SUM(CASE WHEN account_id IS NOT NULL THEN 1 ELSE 0 END) AS linked_count
FROM transactions
WHERE payment_method IS NOT NULL AND TRIM(payment_method) <> ''
GROUP BY TRIM(payment_method) COLLATE NOCASE
ORDER BY tx_count DESC
```
Para cada fila:
- `mapping = SELECT pma.account_id, a.name AS account_name FROM payment_method_accounts pma LEFT JOIN accounts a ON a.id = pma.account_id WHERE pma.payment_method = ?`
- `status`: `'mapped'` si hay mapping con `account_id`; `'ignored'` si hay mapping con `account_id` NULL; si no, `'pending'`.
- `suggested_account_id`: id de una cuenta con `name = payment_method COLLATE NOCASE`, o null.
- `suggested_type = guessAccountType(payment_method)`.
- `suggested_action`: `'map'` si hay `suggested_account_id`; `'ignore'` si `suggested_type === null`; si no, `'create'`.

Respuesta: `{ success: true, data: [ { payment_method, tx_count, linked_count, status, account_id, account_name, suggested_account_id, suggested_type, suggested_action } ] }`.

### 5.2 `POST /api/accounts/payment-methods/map`
Body:
```json
{
  "apply_to_existing": true,
  "mappings": [
    { "payment_method": "Mercado Pago", "action": "create", "create": { "name": "Mercado Pago", "type": "wallet" } },
    { "payment_method": "Banco Santander", "action": "map", "account_id": 3 },
    { "payment_method": "Visa Santander", "action": "ignore" }
  ]
}
```
Validaciones (400 con `error`): `mappings` array no vacío; cada `payment_method` no vacío; `action` en `map | create | ignore`; `map` requiere una cuenta existente; `create` requiere `create.type` válido (`create.name` default = `payment_method`, 1..60 caracteres).

Proceso en `withTransaction`:
1. `create`: si ya existe una cuenta con ese nombre (NOCASE), **se reutiliza** su id (decisión 4: "si no existe, se crea"). Si no, `INSERT INTO accounts (name, type, include_in_portfolio) VALUES (?, ?, ?)` con `include_in_portfolio = 1` para broker/exchange y 0 para el resto.
2. Upsert del mapeo:
```sql
INSERT INTO payment_method_accounts (payment_method, account_id, updated_at)
VALUES (?, ?, datetime('now'))
ON CONFLICT(payment_method) DO UPDATE SET account_id = excluded.account_id, updated_at = excluded.updated_at
```
   (`account_id` NULL para `ignore`).
3. Si `apply_to_existing` y hay `accountId`:
```sql
UPDATE transactions SET account_id = ?
WHERE account_id IS NULL AND TRIM(payment_method) = ? COLLATE NOCASE
```
   y sumar `info.changes`. **Nunca** pisar transacciones que ya tienen cuenta.

Respuesta: `{ success: true, data: { created_accounts: [{ id, name, type }], reused_accounts: [{ id, name }], mappings_saved: n, transactions_updated: n } }`.

### 5.3 Ajustes a endpoints existentes de `accounts.js`
- `DELETE /:id`: el 409 también aplica si existe `SELECT 1 FROM transactions WHERE account_id = ? LIMIT 1`, con el mismo mensaje.
- `GET /movements`: nuevo query param `include_transactions` (`'1'`). Si viene, y no hay filtro `currency` distinto de ARS ni filtro `kind`, sumar las transacciones con cuenta (respetando `account_id`, `from` y `to`, y excluyendo los espejos de rentas) mapeadas a:
```js
{ id: `tx-${t.id}`, account_id: t.account_id, account_name, currency: 'ARS',
  amount: t.type === 'ingreso' ? t.amount : -t.amount,
  kind: t.type === 'ingreso' ? 'income' : 'expense',
  ref_type: 'transaction', ref_id: t.id, date: t.date, notes: t.description }
```
  Unir con los movimientos, ordenar por `date DESC` y aplicar `offset`/`limit` **después** de unir.

**Commit:** `feat(inv-f4a): T5 vinculación de medios de pago con cuentas`

---

## T6 · Aportes netos (`portfolioQueries.getNetContributions`)
Agregar antes del `return`:
```js
  // Incomes/expenses registered directly on portfolio accounts are contributions/withdrawals (ARS).
  const tx = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN t.type = 'ingreso' THEN t.amount ELSE -t.amount END), 0) AS total
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE a.include_in_portfolio = 1 AND t.date <= ?
      AND t.id NOT IN (SELECT transaction_id FROM asset_yields WHERE transaction_id IS NOT NULL)
  `).get(until);
  result.ARS += tx.total;
```
**Commit:** `feat(inv-f4a): T6 aportes netos incluyen transacciones`

---

## T7 · Backup y documentación
- `settings.js`:
  - En el INSERT de restore de `transactions` (paso 8), agregar la columna `account_id` y el valor `tx.account_id ?? null`.
  - `PATRIMONIO_TABLES`: agregar `'payment_method_accounts'` al final.
  - `version: '1.5'`.
- `PROJECT_INDEX.md`: columna `transactions.account_id`, tabla `payment_method_accounts`, reglas de la sección "Reglas" de este archivo, endpoints nuevos y backup v1.5.

**Commits:** `feat(inv-f4a): T7 backup v1.5` y `docs(inv-f4a): actualizar PROJECT_INDEX`

---

## Smoke test (PowerShell, con backup previo)
```powershell
$acc='http://127.0.0.1:3001/api/accounts'; $tx='http://127.0.0.1:3001/api/transactions'
function Post($u,$b){ Invoke-RestMethod -Method Post -Uri $u -ContentType 'application/json' -Body ($b|ConvertTo-Json -Depth 6) }

# 1. Estado de medios de pago
(Invoke-RestMethod "$acc/payment-methods").data | Format-Table payment_method, tx_count, status, suggested_action, suggested_type

# 2. Crear/vincular "Mercado Pago" y aplicar a existentes
$r = (Post "$acc/payment-methods/map" @{ apply_to_existing=$true; mappings=@(@{ payment_method='Mercado Pago'; action='create'; create=@{ name='Mercado Pago'; type='wallet' } }) }).data
$r.transactions_updated   # > 0 si había transacciones con ese medio
$mp = ($r.created_accounts + $r.reused_accounts)[0].id

# 3. El saldo ARS de Mercado Pago = ingresos - gastos vinculados (hasta hoy)
((Invoke-RestMethod $acc).data | Where-Object id -eq $mp).balances.ARS

# 4. Nueva transacción con medio mapeado -> se vincula sola
(Post $tx @{ type='gasto'; amount=1000; date=(Get-Date -Format 'yyyy-MM-dd'); payment_method='mercado pago' }).data.account_name   # Mercado Pago
# account_id inexistente -> 400
try { Post $tx @{ type='gasto'; amount=1; date='2026-09-01'; account_id=99999 } } catch { $_.Exception.Response.StatusCode }

# 5. Ignorar tarjeta
Post "$acc/payment-methods/map" @{ apply_to_existing=$true; mappings=@(@{ payment_method='Visa Santander'; action='ignore' }) } | Out-Null

# 6. Movimientos incluyendo transacciones
(Invoke-RestMethod "$acc/movements?account_id=$mp&include_transactions=1").data | Select-Object -First 5 date, kind, amount
```

## Verificación manual de la fase
- [ ] `npm test` → 25 pass.
- [ ] Smoke test OK.
- [ ] El Dashboard ("Dinero restante", proyecciones) muestra **exactamente** los mismos números que antes de esta fase.
- [ ] Una renta con ingreso espejo **no** duplica el saldo de la cuenta.
- [ ] Borrar una transacción vinculada actualiza el saldo de la cuenta.
- [ ] Marcar como pagado un gasto fijo con `payment_method` mapeado crea la transacción con `account_id`.
- [ ] Backup/restore: `version` 1.5, las transacciones mantienen su `account_id`.

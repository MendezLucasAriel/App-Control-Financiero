# C0 · Tarea T5: Exclusión tolerante de `asset_yields` en el ledger (D3)

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `feat(cartera-c0): T5 exclusión tolerante de rentas en el ledger`

---

## 1. Prerrequisitos
- [ ] Tarea T4 commiteada (`feat(cartera-c0): T4 proveedor de valuación para el patrimonio`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/utils/ledger.js` | MODIFICAR (reemplazar subquery estático por exclusión tolerante) |
| `server/routes/accounts.js` | MODIFICAR (usar `mirrorIncomeExclusionSql()` en `/movements`) |
| `server/utils/ledger.test.js` | CREAR |

---

## 3. Instrucciones detalladas

### 5.1 Modificar `server/utils/ledger.js`
1. Reemplazar **solo** este bloque:
```js
// Multi-currency balance impact of transactions linked to accounts.
// Mirror incomes of asset yields are excluded (the yield is already in the ledger).
const TX_IMPACT_SQL = `
  SELECT t.account_id,
         COALESCE(t.currency, 'ARS') AS currency,
         COALESCE(SUM(CASE WHEN t.type = 'ingreso' THEN t.amount ELSE -t.amount END), 0) AS total
  FROM transactions t
  WHERE t.account_id IS NOT NULL
    AND t.date <= ?
    AND t.id NOT IN (SELECT transaction_id FROM asset_yields WHERE transaction_id IS NOT NULL)
`;
```
por **exactamente**:
```js
// True if a table exists in the current database.
function tableExists(name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

// SQL fragment that excludes mirror incomes of asset yields (the yield is already in the ledger).
// Returns '' when the legacy asset_yields table does not exist, so Accounts works without it.
// Expects the transactions table aliased as `t`.
export function mirrorIncomeExclusionSql(hasAssetYields = tableExists('asset_yields')) {
  return hasAssetYields
    ? 'AND t.id NOT IN (SELECT transaction_id FROM asset_yields WHERE transaction_id IS NOT NULL)'
    : '';
}

// Multi-currency balance impact of transactions linked to accounts.
function txImpactSql() {
  return `
  SELECT t.account_id,
         COALESCE(t.currency, 'ARS') AS currency,
         COALESCE(SUM(CASE WHEN t.type = 'ingreso' THEN t.amount ELSE -t.amount END), 0) AS total
  FROM transactions t
  WHERE t.account_id IS NOT NULL
    AND t.date <= ?
    ${mirrorIncomeExclusionSql()}
`;
}
```
2. Reemplazar las **2 apariciones** de `${TX_IMPACT_SQL}` (en `getBalances` y en `getAllBalances`) por `${txImpactSql()}`.

### 5.2 Modificar `server/routes/accounts.js`
1. En el import de `../utils/ledger.js`, agregar `mirrorIncomeExclusionSql`:
```js
import { insertMovement, deleteMovementsFor, getBalances, getAllBalances, negativeBalanceWarnings, mirrorIncomeExclusionSql } from '../utils/ledger.js';
```
2. En `GET /movements`, dentro de la consulta `txQuery`, reemplazar la línea:
```js
        AND t.id NOT IN (SELECT transaction_id FROM asset_yields WHERE transaction_id IS NOT NULL)
```
por **exactamente**:
```js
        ${mirrorIncomeExclusionSql()}
```

### 5.3 Crear `server/utils/ledger.test.js`
Crear [`server/utils/ledger.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/utils/ledger.test.js) con **exactamente** este contenido:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { mirrorIncomeExclusionSql } from './ledger.js';

test('mirror income exclusion is skipped when asset_yields does not exist', () => {
  assert.equal(mirrorIncomeExclusionSql(false), '');
  assert.match(mirrorIncomeExclusionSql(true), /NOT IN \(SELECT transaction_id FROM asset_yields/);
});

test('mirror income exclusion is on while the legacy table exists', () => {
  assert.match(mirrorIncomeExclusionSql(), /asset_yields/);
});
```

---

## 4. Checks de verificación

Ejecutar en PowerShell:
1. `npm test`  
   *(Todo en verde, incluyendo `analytics.test.js` y `transactions.test.js` que dependen de `getLiquidBalance` y `getBalances`).*
2. Confirmar que la consulta a `asset_yields` no esté duplicada:
   ```powershell
   Select-String -Path server/utils/ledger.js,server/routes/accounts.js -Pattern "FROM asset_yields"
   ```
   *(Debe aparecer **una sola vez en total**, dentro de la función `mirrorIncomeExclusionSql` en `ledger.js`).*

---

## 5. Commit
```bash
git add server/utils/ledger.js server/utils/ledger.test.js server/routes/accounts.js
git commit -m "feat(cartera-c0): T5 exclusión tolerante de rentas en el ledger"
```

---

## 6. Hand-off Prompt para el siguiente paso (T6)
*(El implementador debe copiar y pegar este prompt para continuar con la tarea siguiente):*

```text
Continuamos con la fase C0 de Cartera (Desacople de Cuentas).
La tarea T5 ya está finalizada y commiteada con `feat(cartera-c0): T5 exclusión tolerante de rentas en el ledger`.

Ahora implementá la tarea T6 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C0_desacople_cuentas/T6_ui_y_labels_cuentas.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T7.
```

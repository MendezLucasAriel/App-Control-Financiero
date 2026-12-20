# C0 · Tarea T4: Proveedor de valuación para el patrimonio (D2)

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `feat(cartera-c0): T4 proveedor de valuación para el patrimonio`

---

## 1. Prerrequisitos
- [ ] Tarea T3 commiteada (`feat(cartera-c0): T3 servicio fx y consultas de cuentas`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/services/assetValuation.js` | CREAR |
| `server/services/assetValuation.test.js` | CREAR |
| `server/routes/accounts.js` | MODIFICAR (reemplazar `loadPositions` por `getAssetValuesByAccount`) |
| `server/index.js` | MODIFICAR (registrar el proveedor de valuación) |

---

## 3. Instrucciones detalladas

### 4.1 Crear `server/services/assetValuation.js`
Crear [`server/services/assetValuation.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/assetValuation.js) con **exactamente** este contenido:
```js
// Lets an investments module report asset values per account to Accounts (net-worth)
// without Accounts importing it. Only one provider at a time: registering replaces it.
// No provider -> no asset values (Accounts works on its own).

const ASSET_CURRENCIES = ['ARS', 'USD', 'USDT'];
let provider = null;

// fn() must return an array of { account_id, currency, value } (value in `currency`).
export function registerAssetValuationProvider(fn) {
  if (typeof fn !== 'function') throw new Error('Asset valuation provider must be a function');
  provider = fn;
}

export function clearAssetValuationProvider() {
  provider = null;
}

// Sums provider values per account and currency: { [account_id]: { ARS, USD, USDT } }.
// Currencies outside ARS/USD/USDT are ignored (the ledger cannot hold them).
export function getAssetValuesByAccount() {
  const result = {};
  if (!provider) return result;
  for (const item of provider()) {
    if (!ASSET_CURRENCIES.includes(item.currency)) continue;
    if (!result[item.account_id]) result[item.account_id] = { ARS: 0, USD: 0, USDT: 0 };
    result[item.account_id][item.currency] += item.value;
  }
  return result;
}
```

### 4.2 Crear `server/services/assetValuation.test.js`
Crear [`server/services/assetValuation.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/assetValuation.test.js) con **exactamente** este contenido:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerAssetValuationProvider, clearAssetValuationProvider, getAssetValuesByAccount
} from './assetValuation.js';

test('without provider there are no asset values', () => {
  clearAssetValuationProvider();
  assert.deepEqual(getAssetValuesByAccount(), {});
});

test('provider values are summed per account and currency', () => {
  registerAssetValuationProvider(() => [
    { account_id: 1, currency: 'USD', value: 100 },
    { account_id: 1, currency: 'USD', value: 50.5 },
    { account_id: 2, currency: 'ARS', value: 1000 },
    { account_id: 2, currency: 'EUR', value: 7 }
  ]);
  assert.deepEqual(getAssetValuesByAccount(), {
    1: { ARS: 0, USD: 150.5, USDT: 0 },
    2: { ARS: 1000, USD: 0, USDT: 0 }
  });
  clearAssetValuationProvider();
});

test('registering a provider replaces the previous one', () => {
  registerAssetValuationProvider(() => [{ account_id: 1, currency: 'USD', value: 1 }]);
  registerAssetValuationProvider(() => [{ account_id: 3, currency: 'USDT', value: 2 }]);
  assert.deepEqual(getAssetValuesByAccount(), { 3: { ARS: 0, USD: 0, USDT: 2 } });
  clearAssetValuationProvider();
});

test('a non-function provider is rejected', () => {
  assert.throws(() => registerAssetValuationProvider(null));
});
```

### 4.3 Modificar `server/routes/accounts.js`
1. Reemplazar la línea:
```js
import { loadPositions } from '../services/portfolioQueries.js';
```
por **exactamente**:
```js
import { getAssetValuesByAccount } from '../services/assetValuation.js';
```
2. En el handler `GET /net-worth`, reemplazar el bloque:
```js
    const assetsByAccount = {};
    for (const p of loadPositions({ includeClosed: false })) {
      if (!assetsByAccount[p.account_id]) assetsByAccount[p.account_id] = { ARS: 0, USD: 0, USDT: 0 };
      assetsByAccount[p.account_id][p.currency] += p.value;
    }
```
por **exactamente**:
```js
    const assetsByAccount = getAssetValuesByAccount();
```
*(El resto de `accounts.js` queda idéntico).*

### 4.4 Modificar `server/index.js`
1. Debajo de `import { startTelegramBot } from './services/telegramBot.js';`, agregar:
```js
import { registerAssetValuationProvider } from './services/assetValuation.js';
import { loadPositions } from './services/portfolioQueries.js';
```
2. Inmediatamente antes de la línea `// API Routes`, agregar:
```js
// Legacy investments module reports its open positions to Accounts net-worth.
// Cartera replaces this registration when it takes over positions (C3).
registerAssetValuationProvider(() => loadPositions({ includeClosed: false }));

```

---

## 4. Checks de verificación

Ejecutar en PowerShell:
1. `npm test`  
   *(Todo en verde con +4 tests nuevos de `assetValuation.test.js`).*
2. Confirmar que `server/routes/accounts.js` ya no menciona `portfolio`:
   ```powershell
   Select-String -Path server/routes/accounts.js -Pattern "portfolio"
   ```
   *(No debe arrojar ningún resultado).*
3. Validar consistencia de `GET /net-worth` comparando la respuesta antes y después.

---

## 5. Commit
```bash
git add server/services/assetValuation.js server/services/assetValuation.test.js server/routes/accounts.js server/index.js
git commit -m "feat(cartera-c0): T4 proveedor de valuación para el patrimonio"
```

---

## 6. Hand-off Prompt para el siguiente paso (T5)
*(El implementador debe copiar y pegar este prompt para continuar con la tarea siguiente):*

```text
Continuamos con la fase C0 de Cartera (Desacople de Cuentas).
La tarea T4 ya está finalizada y commiteada con `feat(cartera-c0): T4 proveedor de valuación para el patrimonio`.

Ahora implementá la tarea T5 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C0_desacople_cuentas/T5_ledger_tolerante.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T6.
```

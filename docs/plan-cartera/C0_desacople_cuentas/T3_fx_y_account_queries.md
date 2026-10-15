# C0 · Tarea T3: `fx.js` y `accountQueries.js` (Lógica de Cuentas fuera del módulo viejo)

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `feat(cartera-c0): T3 servicio fx y consultas de cuentas`

---

## 1. Prerrequisitos
- [ ] Tarea T2 commiteada (`feat(cartera-c0): T2 correr tests sobre base temporal`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/services/fx.js` | CREAR |
| `server/services/fx.test.js` | CREAR |
| `server/services/accountQueries.js` | CREAR |
| `server/services/accountQueries.test.js` | CREAR |
| `server/services/portfolio.js` | MODIFICAR (sacar 4 funciones y re-exportarlas) |
| `server/services/portfolioQueries.js` | MODIFICAR (sacar 9 exports y re-exportarlos) |
| `server/routes/accounts.js` | MODIFICAR (solo actualizar imports) |

---

## 3. Instrucciones detalladas

### 3.1 Crear `server/services/fx.js`
Crear el archivo [`server/services/fx.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/fx.js).
Encabezado exacto:
```js
// Currency helpers and USD average used by Accounts. Pure functions (no db).
// Moved from portfolio.js in C0; portfolio.js re-exports them for the legacy module.

```
Y mover a él, **sin cambiar ni una sola línea**, el bloque de [`server/services/portfolio.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/portfolio.js) que va desde el comentario `// Convert an amount in \`currency\` to its USD equivalent.` hasta la llave de cierre de `computeUsdAverage` (funciones `toUsd`, `toBase`, `conversionRate` y `computeUsdAverage` con sus comentarios).  
*(Nota: `fx.js` no importa nada).*

### 3.2 Modificar `server/services/portfolio.js`
1. Borrar el bloque movido a `fx.js` y la línea `// ===================== F1A: currency helpers & USD average =====================`.
2. Debajo de `import { dec, normalizeQty, toNumber } from '../utils/decimal.js';`, agregar **exactamente**:
```js
// Currency helpers moved to fx.js (C0). Re-exported until the legacy module is removed (C8).
export { toUsd, toBase, conversionRate, computeUsdAverage } from './fx.js';
```
*(No tocar nada más en este archivo).*

### 3.3 Crear `server/services/accountQueries.js`
Crear [`server/services/accountQueries.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/accountQueries.js) con este encabezado **exacto**:
```js
import { db } from '../db.js';

// Accounts, settings and FX rate queries. Moved from portfolioQueries.js in C0;
// portfolioQueries.js re-exports them for the legacy module.

```
Y mover debajo, **sin cambiar ni una sola línea**, desde [`server/services/portfolioQueries.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/portfolioQueries.js):
`RATE_TYPES`, `CONSOLIDATION_RATE_TYPES`, `getSetting`, `getUsdtUsdRate`, `resolveRateType`, `getLatestRate`, `getLatestRates`, `getAccount` y `getActiveAccount` (con todos sus comentarios).

### 3.4 Modificar `server/services/portfolioQueries.js`
1. Borrar los 9 exports movidos a `accountQueries.js`.
2. Debajo de la línea `import { replayPositions, valuate, daysBetween } from './portfolio.js';`, agregar **exactamente**:
```js
// Accounts/FX queries moved to accountQueries.js (C0). Re-exported until the legacy module is removed (C8).
export {
  RATE_TYPES, CONSOLIDATION_RATE_TYPES, getSetting, getUsdtUsdRate, resolveRateType,
  getLatestRate, getLatestRates, getAccount, getActiveAccount
} from './accountQueries.js';
```
> ⚠️ Si `getAsset`, `getPositionTrades`, `loadPositions` o `getNetContributions` requirieran alguno de los 9 movidos, **detenerse y avisar**.

### 3.5 Actualizar imports en `server/routes/accounts.js`
Reemplazar en [`server/routes/accounts.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/routes/accounts.js) las líneas:
```js
import { toBase, conversionRate, computeUsdAverage } from '../services/portfolio.js';
import { RATE_TYPES, getUsdtUsdRate, resolveRateType, getLatestRate, getLatestRates, getAccount, getActiveAccount, loadPositions } from '../services/portfolioQueries.js';
```
por **exactamente**:
```js
import { toBase, conversionRate, computeUsdAverage } from '../services/fx.js';
import { RATE_TYPES, getUsdtUsdRate, resolveRateType, getLatestRate, getLatestRates, getAccount, getActiveAccount } from '../services/accountQueries.js';
import { loadPositions } from '../services/portfolioQueries.js';
```
*(`loadPositions` se desacopla en T4).*

### 3.6 Crear tests unitarios
Crear [`server/services/fx.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/fx.test.js) con contenido **exacto**:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fx from './fx.js';
import * as portfolio from './portfolio.js';

test('fx converts between ARS, USD and USDT', () => {
  assert.equal(fx.toBase(1500, 'ARS', 'USD', 1500), 1);
  assert.equal(fx.toUsd(10, 'USDT', null, 1), 10);
  assert.equal(fx.toBase(10, 'USD', 'ARS', null), null);
});

test('portfolio.js re-exports the same fx functions', () => {
  assert.equal(portfolio.toUsd, fx.toUsd);
  assert.equal(portfolio.toBase, fx.toBase);
  assert.equal(portfolio.conversionRate, fx.conversionRate);
  assert.equal(portfolio.computeUsdAverage, fx.computeUsdAverage);
});
```

Crear [`server/services/accountQueries.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/accountQueries.test.js) con contenido **exacto**:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as accountQueries from './accountQueries.js';
import * as portfolioQueries from './portfolioQueries.js';

test('accountQueries keeps the consolidation rate types', () => {
  assert.deepEqual(accountQueries.CONSOLIDATION_RATE_TYPES, ['ccl', 'cripto']);
  assert.equal(accountQueries.resolveRateType('cripto'), 'cripto');
});

test('portfolioQueries.js re-exports the same account queries', () => {
  for (const name of ['RATE_TYPES', 'CONSOLIDATION_RATE_TYPES', 'getSetting', 'getUsdtUsdRate', 'resolveRateType',
    'getLatestRate', 'getLatestRates', 'getAccount', 'getActiveAccount']) {
    assert.equal(portfolioQueries[name], accountQueries[name], name);
  }
});
```

---

## 4. Checks de verificación

Ejecutar en PowerShell:
1. `npm test`  
   *(Deben pasar todos los tests existentes más los 4 tests nuevos de `fx.test.js` y `accountQueries.test.js`).*
2. Probar que el endpoint de cuentas funcione:
   Iniciando el servidor o con tests HTTP:
   ```powershell
   Invoke-RestMethod "http://127.0.0.1:3001/api/accounts/usd-stats"
   ```
   *(Debe responder `{ success: true, ... }`).*

---

## 5. Commit
```bash
git add server/services/fx.js server/services/fx.test.js server/services/accountQueries.js server/services/accountQueries.test.js server/services/portfolio.js server/services/portfolioQueries.js server/routes/accounts.js
git commit -m "feat(cartera-c0): T3 servicio fx y consultas de cuentas"
```

---

## 6. Hand-off Prompt para el siguiente paso (T4)
*(El implementador debe copiar y pegar este prompt para continuar con la tarea siguiente):*

```text
Continuamos con la fase C0 de Cartera (Desacople de Cuentas).
La tarea T3 ya está finalizada y commiteada con `feat(cartera-c0): T3 servicio fx y consultas de cuentas`.

Ahora implementá la tarea T4 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C0_desacople_cuentas/T4_proveedor_valuacion.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T5.
```

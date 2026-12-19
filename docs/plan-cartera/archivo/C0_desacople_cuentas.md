# C0 · Desacople de Cuentas

**Branch:** `feat/cartera-c0-desacople-cuentas`
**Tamaño:** L
**Objetivo:** que la pestaña **Cuentas** (y todo lo que usa cuentas: Dashboard, Gastos Fijos, carga rápida, escaneo) funcione **sin depender del módulo viejo de inversiones**, para poder construir Cartera aparte y borrar el módulo viejo en C8 sin romper nada. Además: `npm test` deja de escribir en la base real (D19) y se corrige `AGENTS.md` (D17).

**Regla de oro de esta fase: la app tiene que funcionar exactamente igual que antes.** Las únicas diferencias visibles permitidas son:
1. En Cuentas aparece el botón **"Cargar cotización"** (hoy solo existe dentro de Patrimonio & Inversiones).
2. "Ver detalle" en la franja de patrimonio del Dashboard lleva a **Cuentas** en vez de a Patrimonio & Inversiones.

No se crea ninguna tabla, columna, endpoint ni pestaña. Patrimonio & Inversiones sigue funcionando igual.

Decisiones que aplica (ver `01_DECISIONES_Y_MODELO.md`): D2 (proveedor de valuación), D3 (exclusión tolerante de `asset_yields`), D17 (AGENTS.md y PROJECT_INDEX), D19 (base temporal para tests), y la propuesta de reparto de §1.4.

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] `main` local actualizado con `origin/main` (`git pull`). Debe contener el merge `ae085bf` (hub de Cuentas) **y** el merge `e0c28ed` (reordenamiento de cuentas: `display_order`, `PUT /api/accounts/reorder`, modo "Organizar" en `AccountsView.jsx` y `server/routes/accounts.test.js`). Este plan se escribió contra esa versión (`origin/main` = `a802d4d`, 2026-10-15).
- [ ] El desacople **no** está hecho todavía (verificado el 2026-10-15 en todas las branches locales y remotas): `server/routes/accounts.js` importa `loadPositions` de `portfolioQueries.js`, `AccountsView.jsx` importa 7 piezas de `investments/` y `ledger.js` referencia `asset_yields` sin condición. Si al empezar alguna de estas tres cosas ya no es cierta, **detenerse y avisar**: alguien avanzó en paralelo.
- [ ] `docs/plan-cartera/` está commiteado en `main` (paso 0 de `00_FLUJO_DE_TRABAJO.md`).
- [ ] `git status` en `main` está limpio. En particular, **no** hay cambios sin commitear en `package.json`, `server/db.js` ni `AGENTS.md`: esta fase los modifica.
- [ ] No existen todavía `server/services/fx.js`, `server/services/accountQueries.js`, `server/services/assetValuation.js`, `client/src/components/common/` ni `client/src/components/accounts/`.

## Contexto a leer
- `AGENTS.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`, `docs/plan-cartera/02_CAMBIOS_AGENTS.md`
- `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §1 (revisión de código) y §1.4 (reparto)
- `server/db.js` (líneas 1-30), `server/index.js`, `package.json`
- `server/services/portfolio.js` (líneas 1-95), `server/services/portfolioQueries.js` (líneas 1-70), `server/services/portfolio.test.js` (imports)
- `server/utils/ledger.js`, `server/routes/accounts.js` (imports, `GET /movements`, `GET /net-worth`), `server/routes/accounts.test.js`
- `client/src/components/investments/ui.jsx`, `client/src/components/investments/labels.js`
- `client/src/components/AccountsView.jsx`, `AccountsHistory.jsx`, `DashboardView.jsx` (línea 313), `FixedExpensesView.jsx`, `QuickExpenseModal.jsx`, `SmartUploadModal.jsx`
- `client/src/components/investments/NetWorthPanel.jsx`, `OperationsHistory.jsx` (solo imports)
- `PROJECT_INDEX.md`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `AGENTS.md` | MODIFICAR (solo los 12 cambios de `02_CAMBIOS_AGENTS.md`) |
| `package.json` (raíz) | MODIFICAR (solo el script `"test"`) |
| `server/db.js` | MODIFICAR (solo la línea de `dbPath`) |
| `server/scripts/run-tests.js` | CREAR |
| `server/services/fx.js` | CREAR |
| `server/services/fx.test.js` | CREAR |
| `server/services/accountQueries.js` | CREAR |
| `server/services/accountQueries.test.js` | CREAR |
| `server/services/assetValuation.js` | CREAR |
| `server/services/assetValuation.test.js` | CREAR |
| `server/services/portfolio.js` | MODIFICAR (sacar 4 funciones y re-exportarlas) |
| `server/services/portfolioQueries.js` | MODIFICAR (sacar 9 exports y re-exportarlos) |
| `server/utils/ledger.js` | MODIFICAR (exclusión tolerante) |
| `server/utils/ledger.test.js` | CREAR |
| `server/routes/accounts.js` | MODIFICAR (solo imports, `GET /movements` y `GET /net-worth`) |
| `server/index.js` | MODIFICAR (solo registrar el proveedor de valuación) |
| `client/src/components/common/ui.jsx` | MOVER desde `client/src/components/investments/ui.jsx` |
| `client/src/components/investments/ui.jsx` | CREAR de nuevo (re-export de 2 líneas) |
| `client/src/components/accounts/labels.js` | CREAR |
| `client/src/components/investments/labels.js` | MODIFICAR (sacar constantes de cuentas y re-exportarlas) |
| `client/src/components/accounts/AccountCard.jsx`, `AccountSelect.jsx`, `NetWorthStrip.jsx`, `UsdAveragePanel.jsx` | MOVER desde `client/src/components/investments/` (+ ajustar imports) |
| `client/src/components/accounts/modals/AccountModal.jsx`, `AdjustmentModal.jsx`, `TransferModal.jsx`, `ConversionModal.jsx`, `FxRateModal.jsx`, `PaymentMethodMappingModal.jsx` | MOVER desde `client/src/components/investments/modals/` (+ ajustar imports) |
| `client/src/components/AccountsView.jsx` | MODIFICAR (imports + botón y modal de cotización) |
| `client/src/components/AccountsHistory.jsx`, `FixedExpensesView.jsx`, `QuickExpenseModal.jsx`, `SmartUploadModal.jsx` | MODIFICAR (solo imports) |
| `client/src/components/DashboardView.jsx` | MODIFICAR (import + línea 313) |
| `client/src/components/investments/NetWorthPanel.jsx`, `OperationsHistory.jsx` | MODIFICAR (solo imports) |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No tocar `server/routes/analytics.js`, `investments.js`, `strategies.js`, `settings.js`, `telegramBot.js` ni ningún test existente (`*.test.js` que ya está en `main`).
- No crear tablas ni columnas. No tocar `initDatabase()` ni `seedInitialData()`.
- No cambiar textos, estilos ni comportamiento de ningún componente movido: **solo** cambian las rutas de los `import`.
- No mover `AssetModal`, `TradeModal`, `PriceUpdateModal`, `YieldModal`, `StrategyModal` ni ningún otro archivo del módulo viejo que no esté en la tabla.
- No borrar `investments/ui.jsx` ni las constantes de cuentas de `investments/labels.js` sin dejar el re-export: el módulo viejo las sigue usando.
- No usar `FINANZAS_DB_PATH` fuera de `db.js` y `run-tests.js`.

---

## T1 · Aplicar los cambios a `AGENTS.md` (D17 y otras)
Aplicar los **12 cambios** de `docs/plan-cartera/02_CAMBIOS_AGENTS.md`, en orden, reemplazando cada "Texto actual" por su "Texto nuevo" **exacto**. En el Cambio 2, renumerar los puntos siguientes de la sección 1 (el viejo 2 pasa a 3 y el viejo 3 pasa a 4) sin cambiar su texto.

Si algún "Texto actual" no aparece literal en `AGENTS.md`, **detenerse y avisar**.

**Check:** `git diff --stat AGENTS.md` muestra solo `AGENTS.md`. Buscar que ya no exista la frase vieja: `Select-String -Path AGENTS.md -Pattern "son \*\*siempre ARS\*\*"` no devuelve nada.
**Commit:** `docs(cartera-c0): T1 aplicar cambios a AGENTS.md`

---

## T2 · Tests sobre base temporal (D19)

### 2.1 `server/db.js`
Reemplazar **solo** esta línea:
```js
const dbPath = path.join(dataDir, 'finanzas.db');
```
por **exactamente**:
```js
// FINANZAS_DB_PATH is only set by server/scripts/run-tests.js (throwaway test database).
const dbPath = process.env.FINANZAS_DB_PATH || path.join(dataDir, 'finanzas.db');
```

### 2.2 `server/scripts/run-tests.js`
Crear con **exactamente** este contenido:
```js
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Runs the backend test suite against a throwaway SQLite file, never data/finanzas.db.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzas-test-'));
const dbPath = path.join(tmpDir, 'finanzas.test.db');
process.env.FINANZAS_DB_PATH = dbPath;

// Create the schema once, before the test files run in parallel.
const { db, initDatabase } = await import('../db.js');
initDatabase();
db.close();

const result = spawnSync(process.execPath, ['--test', 'server/**/*.test.js'], {
  stdio: 'inherit',
  env: { ...process.env, FINANZAS_DB_PATH: dbPath }
});

fs.rmSync(tmpDir, { recursive: true, force: true });
process.exit(result.status ?? 1);
```

### 2.3 `package.json`
En `"scripts"`, reemplazar **solo** el valor de `"test"`:
```json
"test": "node --test \"server/**/*.test.js\""
```
por **exactamente**:
```json
"test": "node server/scripts/run-tests.js"
```

**Checks:**
1. Antes de correr los tests: `$antes = (Get-Item data\finanzas.db).LastWriteTime`
2. `npm test` → todos los tests pasan (la misma cantidad que en `main`).
3. `(Get-Item data\finanzas.db).LastWriteTime -eq $antes` → `True` (la base real no se tocó).
4. No queda ninguna carpeta `finanzas-test-*` en `$env:TEMP`.

Si un test que pasaba en `main` **falla solo con la base temporal** (por ejemplo, porque dependía de datos reales), **detenerse y avisar** con el nombre del test. No modificarlo.

**Commit:** `feat(cartera-c0): T2 correr tests sobre base temporal`

---

## T3 · `fx.js` y `accountQueries.js` (lógica de Cuentas fuera del módulo viejo)

### 3.1 `server/services/fx.js`
Crear el archivo y **mover** a él, **sin cambiar ni una línea**, el bloque de `server/services/portfolio.js` que va desde el comentario `// Convert an amount in \`currency\` to its USD equivalent.` hasta la llave que cierra `computeUsdAverage` (las funciones `toUsd`, `toBase`, `conversionRate` y `computeUsdAverage`, con sus comentarios). Encabezado del archivo, **exacto**, antes del bloque movido:
```js
// Currency helpers and USD average used by Accounts. Pure functions (no db).
// Moved from portfolio.js in C0; portfolio.js re-exports them for the legacy module.

```
`fx.js` **no importa nada** (esas funciones no usan `decimal.js`).

### 3.2 `server/services/portfolio.js`
1. Borrar el bloque movido y la línea `// ===================== F1A: currency helpers & USD average =====================`.
2. Debajo de la línea `import { dec, normalizeQty, toNumber } from '../utils/decimal.js';` agregar **exactamente**:
```js
// Currency helpers moved to fx.js (C0). Re-exported until the legacy module is removed (C8).
export { toUsd, toBase, conversionRate, computeUsdAverage } from './fx.js';
```
3. No tocar nada más (`tradeCashAmount`, `replayPositions`, etc. quedan iguales). Esas 4 funciones no se usan dentro del resto de `portfolio.js`.

### 3.3 `server/services/accountQueries.js`
Crear el archivo con este encabezado **exacto**:
```js
import { db } from '../db.js';

// Accounts, settings and FX rate queries. Moved from portfolioQueries.js in C0;
// portfolioQueries.js re-exports them for the legacy module.

```
y **mover** debajo, **sin cambiar ni una línea**, desde `server/services/portfolioQueries.js`: `RATE_TYPES`, `CONSOLIDATION_RATE_TYPES`, `getSetting`, `getUsdtUsdRate`, `resolveRateType`, `getLatestRate`, `getLatestRates`, `getAccount` y `getActiveAccount` (con sus comentarios).

### 3.4 `server/services/portfolioQueries.js`
1. Borrar los 9 exports movidos.
2. Debajo de la línea `import { replayPositions, valuate, daysBetween } from './portfolio.js';` agregar **exactamente**:
```js
// Accounts/FX queries moved to accountQueries.js (C0). Re-exported until the legacy module is removed (C8).
export {
  RATE_TYPES, CONSOLIDATION_RATE_TYPES, getSetting, getUsdtUsdRate, resolveRateType,
  getLatestRate, getLatestRates, getAccount, getActiveAccount
} from './accountQueries.js';
```
3. Si `getAsset`, `getPositionTrades`, `loadPositions` o `getNetContributions` usaran alguno de los 9 movidos, **detenerse y avisar** (la revisión del plan no encontró ninguno).

### 3.5 Imports de `server/routes/accounts.js`
Reemplazar las líneas:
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
(`loadPositions` se saca en T4.)

### 3.6 Tests nuevos
`server/services/fx.test.js`, **exacto**:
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
`server/services/accountQueries.test.js`, **exacto**:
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

**Checks:** `npm test` → todo verde (los tests viejos de `portfolio.test.js` siguen pasando sin tocarlos, más los 4 nuevos). `npm run server` arranca y `GET http://127.0.0.1:3001/api/accounts/usd-stats` responde `success: true`.
**Commit:** `feat(cartera-c0): T3 servicio fx y consultas de cuentas`

---

## T4 · Proveedor de valuación para el patrimonio (D2)

### 4.1 `server/services/assetValuation.js`
Crear con **exactamente** este contenido:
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

### 4.2 `server/services/assetValuation.test.js`
Crear con **exactamente** este contenido:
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

### 4.3 `server/routes/accounts.js`
1. Reemplazar la línea `import { loadPositions } from '../services/portfolioQueries.js';` (agregada en T3) por **exactamente**:
```js
import { getAssetValuesByAccount } from '../services/assetValuation.js';
```
2. En `GET /net-worth`, reemplazar **solo** este bloque:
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
El resto del handler queda igual.

### 4.4 `server/index.js`
1. Debajo de `import { startTelegramBot } from './services/telegramBot.js';` agregar **exactamente**:
```js
import { registerAssetValuationProvider } from './services/assetValuation.js';
import { loadPositions } from './services/portfolioQueries.js';
```
2. Inmediatamente antes de la línea `// API Routes`, agregar **exactamente**:
```js
// Legacy investments module reports its open positions to Accounts net-worth.
// Cartera replaces this registration when it takes over positions (C3).
registerAssetValuationProvider(() => loadPositions({ includeClosed: false }));

```

**Checks:**
1. `npm test` → todo verde (+4 tests nuevos).
2. **Antes de empezar la fase** (en `main`, server corriendo) guardar en un archivo **fuera del repo** la respuesta de patrimonio y compararla ahora. No pegar los valores en el reporte ni en logs: solo informar "iguales" o "distintos".
   ```powershell
   # En main, antes de T1:
   Invoke-RestMethod "http://127.0.0.1:3001/api/accounts/net-worth?base=USD" | ConvertTo-Json -Depth 6 | Out-File -Encoding utf8 $env:TEMP\nw-antes.json
   # Ahora, con el server de la branch:
   Invoke-RestMethod "http://127.0.0.1:3001/api/accounts/net-worth?base=USD" | ConvertTo-Json -Depth 6 | Out-File -Encoding utf8 $env:TEMP\nw-despues.json
   (Get-FileHash $env:TEMP\nw-antes.json).Hash -eq (Get-FileHash $env:TEMP\nw-despues.json).Hash
   ```
   Debe dar `True` (si la base no cambió entre las dos corridas). Al terminar, borrar los dos archivos de `$env:TEMP`.
3. `Select-String -Path server/routes/accounts.js -Pattern "portfolio"` no devuelve nada.

**Commit:** `feat(cartera-c0): T4 proveedor de valuación para el patrimonio`

---

## T5 · Exclusión tolerante de `asset_yields` en el ledger (D3)

### 5.1 `server/utils/ledger.js`
Reemplazar **solo** este bloque:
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
Y reemplazar las **2** apariciones de `${TX_IMPACT_SQL}` (en `getBalances` y en `getAllBalances`) por `${txImpactSql()}`. Nada más cambia en `ledger.js`.

### 5.2 `server/routes/accounts.js`
1. En el import de `../utils/ledger.js`, agregar `mirrorIncomeExclusionSql` a la lista:
```js
import { insertMovement, deleteMovementsFor, getBalances, getAllBalances, negativeBalanceWarnings, mirrorIncomeExclusionSql } from '../utils/ledger.js';
```
2. En `GET /movements`, dentro de `txQuery`, reemplazar **solo** la línea:
```js
        AND t.id NOT IN (SELECT transaction_id FROM asset_yields WHERE transaction_id IS NOT NULL)
```
por **exactamente**:
```js
        ${mirrorIncomeExclusionSql()}
```

### 5.3 `server/utils/ledger.test.js`
Crear con **exactamente** este contenido:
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

**Checks:**
1. `npm test` → todo verde (incluye `analytics.test.js` y `transactions.test.js`, que usan `getLiquidBalance`, `getBalances` y `getAllBalances`).
2. `Select-String -Path server/utils/ledger.js,server/routes/accounts.js -Pattern "FROM asset_yields"` → aparece **una sola vez**, dentro de `mirrorIncomeExclusionSql`.
3. Repetir la comparación de patrimonio del check 2 de T4 → `True`.
4. En la app: Cuentas → historial "Movimientos" con transacciones incluidas muestra lo mismo que antes.

**Commit:** `feat(cartera-c0): T5 exclusión tolerante de rentas en el ledger`

---

## T6 · Primitivas de UI y etiquetas de Cuentas fuera de `investments/`

### 6.1 `ui.jsx` → `common/ui.jsx`
1. `git mv client/src/components/investments/ui.jsx client/src/components/common/ui.jsx` (sin cambiar su contenido: solo importa `react` y `lucide-react`).
2. Crear de nuevo `client/src/components/investments/ui.jsx` con **exactamente**:
```js
// Moved to components/common/ui.jsx (C0). Kept so the legacy module works until C8.
export * from '../common/ui';
```

### 6.2 `client/src/components/accounts/labels.js`
Crear el archivo y **mover** a él, **sin cambiar ni una línea**, desde `client/src/components/investments/labels.js`, todo lo que va desde la primera línea (`import { Landmark, Wallet, BarChart3, Layers, DollarSign } from 'lucide-react';`) hasta `export const todayISO = () => new Date().toISOString().slice(0, 10);` inclusive. Son: `CURRENCIES`, `ACCOUNT_TYPES`, `accountTypeLabel`, `accountTypeIcon`, `RATE_TYPES`, `CONSOLIDATION_RATE_TYPES`, `rateTypeLabel`, `MOVEMENT_KIND_LABELS` y `todayISO`.

### 6.3 `client/src/components/investments/labels.js`
Borrar el bloque movido y poner al principio del archivo **exactamente**:
```js
// Account labels moved to components/accounts/labels.js (C0). Re-exported until the legacy module is removed (C8).
export {
  CURRENCIES, ACCOUNT_TYPES, accountTypeLabel, accountTypeIcon,
  RATE_TYPES, CONSOLIDATION_RATE_TYPES, rateTypeLabel, MOVEMENT_KIND_LABELS, todayISO
} from '../accounts/labels';

```
El resto (`ASSET_TYPES`, `YIELD_TYPES`, `priceDecimals`, `QTY_REGEX`, `ALLOCATION_TYPES`, `TYPE_COLORS`, etc.) queda igual. Esas constantes no usan nada del bloque movido; si alguna lo usara, **detenerse y avisar**.

**Checks:** `npm run build` OK. `npm --prefix client run lint` sin errores nuevos. `npm run dev` → Patrimonio & Inversiones abre y sus 4 sub-pestañas cargan igual que antes.
**Commit:** `feat(cartera-c0): T6 ui común y etiquetas de cuentas`

---

## T7 · Mover componentes y modales de Cuentas a `components/accounts/`

### 7.1 Movimientos (con `git mv`, para conservar el historial)
| Desde `client/src/components/investments/` | Hacia `client/src/components/accounts/` |
|---|---|
| `AccountCard.jsx` | `AccountCard.jsx` |
| `AccountSelect.jsx` | `AccountSelect.jsx` |
| `NetWorthStrip.jsx` | `NetWorthStrip.jsx` |
| `UsdAveragePanel.jsx` | `UsdAveragePanel.jsx` |
| `modals/AccountModal.jsx` | `modals/AccountModal.jsx` |
| `modals/AdjustmentModal.jsx` | `modals/AdjustmentModal.jsx` |
| `modals/TransferModal.jsx` | `modals/TransferModal.jsx` |
| `modals/ConversionModal.jsx` | `modals/ConversionModal.jsx` |
| `modals/FxRateModal.jsx` | `modals/FxRateModal.jsx` |
| `modals/PaymentMethodMappingModal.jsx` | `modals/PaymentMethodMappingModal.jsx` |

### 7.2 Imports dentro de los archivos movidos
Solo cambia la ruta de `ui`. `labels`, `services/api` y `utils/format` quedan a la misma profundidad y **no** cambian.
| Archivo | Cambiar | Por |
|---|---|---|
| `accounts/AccountCard.jsx`, `accounts/NetWorthStrip.jsx`, `accounts/UsdAveragePanel.jsx` | `from './ui'` | `from '../common/ui'` |
| Los 6 de `accounts/modals/` | `from '../ui'` | `from '../../common/ui'` |
| `accounts/AccountSelect.jsx` | — | sin cambios |

### 7.3 Consumidores
| Archivo | Cambiar | Por |
|---|---|---|
| `components/AccountsView.jsx` | `'./investments/ui'` | `'./common/ui'` |
| | `'./investments/AccountCard'` | `'./accounts/AccountCard'` |
| | `'./investments/modals/<X>'` (5 líneas) | `'./accounts/modals/<X>'` |
| `components/AccountsHistory.jsx` | `'./investments/labels'` | `'./accounts/labels'` |
| | `'./investments/ui'` | `'./common/ui'` |
| | `'./investments/UsdAveragePanel'` | `'./accounts/UsdAveragePanel'` |
| `components/DashboardView.jsx` | `'./investments/NetWorthStrip'` | `'./accounts/NetWorthStrip'` |
| `components/FixedExpensesView.jsx` | `'./investments/AccountSelect'` | `'./accounts/AccountSelect'` |
| | `'./investments/ui'` | `'./common/ui'` |
| `components/QuickExpenseModal.jsx` | `'./investments/AccountSelect'` | `'./accounts/AccountSelect'` |
| `components/SmartUploadModal.jsx` | `'./investments/AccountSelect'` | `'./accounts/AccountSelect'` |
| `components/investments/NetWorthPanel.jsx` | `'./AccountCard'` | `'../accounts/AccountCard'` |
| | `'./modals/<X>'` (6 líneas: Account, Adjustment, Transfer, Conversion, FxRate, PaymentMethodMapping) | `'../accounts/modals/<X>'` |
| `components/investments/OperationsHistory.jsx` | `'./UsdAveragePanel'` | `'../accounts/UsdAveragePanel'` |

**Checks:**
1. `npm run build` OK y `npm --prefix client run lint` sin errores nuevos.
2. Fuera de `investments/`, solo `App.jsx` (y `services/api.js`, por las URLs) mencionan `investments/`:
   ```powershell
   Get-ChildItem client/src -Recurse -Include *.js,*.jsx | Where-Object { $_.FullName -notmatch '\\components\\investments\\' } | Select-String "investments/"
   ```
   Solo deben aparecer `App.jsx` (import de `InvestmentsView`) y líneas de `services/api.js` con `/investments/` en la URL.
3. `Get-ChildItem client/src/components/accounts,client/src/components/common -Recurse | Select-String "investments"` no devuelve nada.

**Commit:** `feat(cartera-c0): T7 mover componentes de cuentas a components/accounts`

---

## T8 · Cotizaciones desde Cuentas y enlace del Dashboard

### 8.1 `client/src/components/AccountsView.jsx`
1. En el import de `lucide-react`, agregar `DollarSign` al final de la lista, sin tocar los demás. Con la versión de `main` de este plan queda:
```js
import { Loader2, Plus, ArrowRight, RotateCcw, Edit3, Tags, Landmark, Info, Layers, Check, DollarSign } from 'lucide-react';
```
2. Debajo de `import PaymentMethodMappingModal from './accounts/modals/PaymentMethodMappingModal';` agregar:
```js
import FxRateModal from './accounts/modals/FxRateModal';
```
3. Debajo de `const [isPaymentMethodModalOpen, setIsPaymentMethodModalOpen] = useState(false);` agregar:
```js
  const [isFxRateModalOpen, setIsFxRateModalOpen] = useState(false);
```
4. En la botonera, **inmediatamente después** del botón "Vincular medios de pago" y **antes** del bloque `{activeAccounts.length > 1 && ( … )}` del botón de organizar cuentas, agregar **exactamente**:
```jsx
        <button
          type="button"
          onClick={() => setIsFxRateModalOpen(true)}
          className={secondaryButtonClass}
        >
          <DollarSign className="w-4 h-4" />
          <span>Cargar cotización</span>
        </button>
```
5. Después del bloque `{isPaymentMethodModalOpen && ( … )}` agregar **exactamente**:
```jsx
      {isFxRateModalOpen && (
        <FxRateModal
          defaultRateType="ccl"
          onClose={() => setIsFxRateModalOpen(false)}
          onSaved={handleSaved}
        />
      )}
```
(`"ccl"` porque `AccountsView` ya consulta el patrimonio con `rate_type: 'ccl'`.)

### 8.2 `client/src/components/DashboardView.jsx`
En la línea del `NetWorthStrip`, cambiar **solo** `onNavigateToTab('investments')` por `onNavigateToTab('accounts')`:
```jsx
      <NetWorthStrip refreshKey={refreshKey} onNavigate={() => onNavigateToTab('accounts')} />
```

**Checks:**
1. `npm run build` OK y lint sin errores nuevos.
2. En la app (con backup previo de la base): Cuentas → "Cargar cotización" abre el mismo modal que en Patrimonio & Inversiones; cargar una cotización CCL de prueba → se cierra y la tarjeta/consolidado se refresca; borrarla desde el mismo modal.
3. Dashboard → "Ver detalle" en la franja de patrimonio → abre **Cuentas**.

**Commit:** `feat(cartera-c0): T8 cotizaciones en Cuentas y enlace desde el Dashboard`

---

## T9 · Documentación (`PROJECT_INDEX.md`)
- Árbol de `server/`:
  - `scripts/`: agregar `run-tests.js` (corre `npm test` sobre una base SQLite temporal).
  - `services/`: agregar `fx.js` (conversiones de moneda y dólar promedio de Cuentas, puro), `fx.test.js`, `accountQueries.js` (cuentas, settings y cotizaciones), `accountQueries.test.js`, `assetValuation.js` (registro del proveedor de valuación de inversiones para el patrimonio), `assetValuation.test.js`. En `portfolio.js` y `portfolioQueries.js`, aclarar "módulo viejo; re-exporta lo movido a `fx.js` / `accountQueries.js`".
  - `utils/`: agregar `ledger.test.js`; en `ledger.js`, mencionar `mirrorIncomeExclusionSql`.
- Árbol de `client/src/components/`: agregar `common/ui.jsx` y la carpeta `accounts/` (con `labels.js`, los 4 componentes y `modals/` con los 6 modales). Sacarlos del árbol de `investments/` y anotar que `investments/ui.jsx` y las constantes de cuentas de `investments/labels.js` son re-exports.
- Sección 2: en `account_movements`, documentar los `CHECK` de `currency`, `kind` y `ref_type` (`'transfer'`, `'conversion'`, `'trade'`, `'yield'`). En las reglas de Integración, reemplazar "Se excluyen del saldo los ingresos espejo…" por la versión con `mirrorIncomeExclusionSql()`.
- Sección 3.H: en `GET /api/accounts/movements`, cambiar "transacciones en ARS" por "transacciones en ARS y USD". En `GET /api/accounts/net-worth`, aclarar que el valor de los activos viene del proveedor registrado en `assetValuation.js` (hoy, el módulo viejo).
- Sección 4.A: agregar la pestaña `'accounts'` (`AccountsView.jsx`: hub de Cuentas con botonera, incluida "Cargar cotización", e historial) y corregir `'fixed_expenses'` → `'fixed-expenses'`.
- Sección 5: `npm test` corre sobre una base temporal (`server/scripts/run-tests.js`), no sobre `data/finanzas.db`.
- Actualizar la fecha de "Última actualización".

**Commit:** `docs(cartera-c0): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Con backup previo: `Copy-Item data\finanzas.db data\finanzas.pre-c0.db`.

- [ ] `npm test` → todos los tests de `main` + 10 nuevos (`fx` 2, `accountQueries` 2, `assetValuation` 4, `ledger` 2), 0 fallas, y `data/finanzas.db` sin modificar (check de T2).
- [ ] `npm run build` OK. `npm --prefix client run lint` sin errores nuevos.
- [ ] Patrimonio: respuesta de `net-worth` idéntica a la de `main` (check 2 de T4).
- [ ] **Cuentas:** tarjetas de liquidez, grilla de cuentas, Nueva cuenta, Transferir, Convertir moneda, Ajustar saldo, Vincular medios de pago, **Cargar cotización**, modo "Organizar" (arrastrar y flechas) e historial (3 pestañas, incluido Dólar Promedio) funcionan igual.
- [ ] **Dashboard:** carga igual; la franja de patrimonio muestra los mismos números; "Ver detalle" → Cuentas.
- [ ] **Gastos Fijos, carga rápida y escaneo:** el selector de cuenta (`AccountSelect`) aparece y guarda igual.
- [ ] **Transacciones y Cuotas:** sin cambios.
- [ ] **Patrimonio & Inversiones** (modo Pro): las 4 sub-pestañas cargan y operan igual (crear y borrar un trade de prueba; cargar y borrar una cotización).
- [ ] Bot de Telegram (si está configurado): `/cuentas` muestra los mismos saldos.
- [ ] Chequeos de independencia: check 3 de T4 y checks 2-3 de T7.
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c0.db`.

## Qué queda para fases siguientes (no hacer acá)
- C3 reemplaza el registro del proveedor en `server/index.js` por el de Cartera y decide D18.
- C8 borra el módulo viejo, los re-exports (`investments/ui.jsx`, parte de `investments/labels.js`, re-exports de `portfolio.js` y `portfolioQueries.js`) y decide D20.

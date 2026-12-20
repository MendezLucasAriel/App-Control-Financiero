# C8 · Limpieza del módulo viejo de Patrimonio & Inversiones

**Branch:** `feat/cartera-c8-limpieza`
**Tamaño:** M
**Objetivo:** sacar de la app el módulo viejo (pestaña "Patrimonio & Inversiones", rutas `/api/investments` y `/api/strategies`, su lógica, sus componentes y su script de datos de prueba), ahora que Cuentas es independiente (C0) y Cartera cubre activos, precios, operaciones, posiciones y vistas (C1 a C7).

Decisiones que aplica:
- **D12:** estrategias y rebalanceo se descartan.
- **D20:** los tests de lo que se queda se **mueven** tal cual al archivo de su función; se **borran** solo los tests del código que se borra, todos listados por nombre en esta fase.
- **D21:** las 5 tablas del módulo viejo **no se borran**: se renombran con el sufijo `_old` y dejan de entrar en el backup.

**Regla de oro:** Cuentas, Dashboard, Transacciones, Gastos Fijos, Cuotas, Tarjetas, Telegram y Cartera tienen que funcionar exactamente igual que antes. Lo único que desaparece es la pestaña "Patrimonio & Inversiones".

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] C7 mergeada en `main` (existe `server/routes/carteraCalendar.js`).
- [ ] Ningún archivo fuera de `client/src/components/investments/` importa algo de esa carpeta, salvo `client/src/App.jsx` (lo garantizó C0):
  ```powershell
  Get-ChildItem client/src -Recurse -Include *.js,*.jsx | Where-Object { $_.FullName -notmatch '\\components\\investments\\' } | Select-String "investments/"
  ```
  Solo deben aparecer `App.jsx` y líneas de `services/api.js` con `/investments/` en la URL. Si aparece otro archivo, **detenerse y avisar**.
- [ ] Ningún archivo de Cartera ni de Cuentas importa `portfolio.js` ni `portfolioQueries.js`:
  ```powershell
  Select-String -Path server/routes/*.js,server/services/*.js,server/utils/*.js -Pattern "portfolio\.js|portfolioQueries\.js" | Where-Object { $_.Path -notmatch 'investments\.js|strategies\.js|portfolio\.test\.js|transactions\.test\.js|portfolioQueries\.js|accountQueries\.test\.js|fx\.test\.js|positions\.test\.js|\\index\.js' }
  ```
  No debe devolver nada. (`index.js` ya no importa `portfolioQueries.js` desde C3; si lo hace, avisar.)
- [ ] Cantidad de filas de las tablas viejas, **sin leer montos**, para el reporte:
  ```powershell
  node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('data/finanzas.db',{readOnly:true});for(const t of ['investment_assets','asset_trades','asset_yields','investment_strategies','strategy_allocations'])console.log(t, d.prepare('SELECT COUNT(*) n FROM '+t).get().n)"
  ```
  Al escribir el plan estaban en 0 en las dos bases. Si alguna tiene filas, **no** es motivo de corte (D21 las conserva), pero se anota en el reporte.
- [ ] Backup de la base: `Copy-Item data\finanzas.db data\finanzas.pre-c8.db`.

## Contexto a leer
- `AGENTS.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`, `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §4.4 y §6.1
- `docs/plan-cartera/02_CAMBIOS_AGENTS.md` (texto de AGENTS.md vigente desde C0)
- `server/index.js`, `server/db.js` (tablas viejas e índices), `server/routes/settings.js`
- `server/services/portfolio.js`, `server/services/portfolio.test.js`, `server/services/portfolioQueries.js`
- `server/utils/ledger.js`, `server/utils/ledger.test.js`, `server/routes/accounts.js` (`GET /movements`)
- `server/services/carteraQueries.js` (`legacyTradesExist`), `server/routes/carteraTrades.js`, `server/routes/carteraImport.js`, `server/routes/carteraTrades.test.js`
- `server/services/fx.test.js`, `server/services/accountQueries.test.js`, `server/services/positions.test.js`, `server/routes/transactions.test.js`
- `client/src/App.jsx`, `client/src/components/Header.jsx`, `client/src/components/SettingsView.jsx` (línea del ícono de `'investments'`), `client/src/utils/viewModes.js`, `client/src/services/api.js`
- `package.json`, `README.md`, `PROJECT_INDEX.md`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `AGENTS.md` | MODIFICAR (solo los cambios de T1) |
| `server/routes/investments.js`, `server/routes/strategies.js` | BORRAR |
| `server/services/portfolio.js`, `server/services/portfolioQueries.js` | BORRAR |
| `server/services/portfolio.test.js` | BORRAR (después de mover sus tests, T2) |
| `server/utils/ledger.test.js` | BORRAR (D20) |
| `server/scripts/seed_dev_db.js` | BORRAR |
| `server/services/fx.test.js`, `server/services/positions.test.js` | MODIFICAR (recibir tests movidos; borrar 1 test cada uno) |
| `server/services/accountQueries.test.js` | MODIFICAR (borrar 1 test) |
| `server/routes/transactions.test.js` | MODIFICAR (borrar solo el bloque de `getNetContributions`) |
| `server/routes/carteraTrades.test.js` | MODIFICAR (borrar solo 2 casos) |
| `server/db.js` | MODIFICAR (sacar 5 `CREATE TABLE` viejos; renombrar tablas viejas; exportar la función de renombrado) |
| `server/db.test.js` | CREAR |
| `server/utils/ledger.js` | MODIFICAR (sacar la exclusión de `asset_yields`) |
| `server/routes/accounts.js` | MODIFICAR (solo el uso de `mirrorIncomeExclusionSql`) |
| `server/routes/settings.js` | MODIFICAR (`PATRIMONIO_TABLES` y `version`) |
| `server/services/carteraQueries.js`, `server/routes/carteraTrades.js`, `server/routes/carteraImport.js` | MODIFICAR (sacar `legacyTradesExist` y sus chequeos) |
| `server/index.js` | MODIFICAR (sacar los 2 routers viejos) |
| `client/src/components/investments/` (carpeta completa) | BORRAR |
| `client/src/App.jsx`, `client/src/components/Header.jsx`, `client/src/components/SettingsView.jsx`, `client/src/utils/viewModes.js` | MODIFICAR (sacar la pestaña `'investments'`) |
| `client/src/services/api.js` | MODIFICAR (sacar las 20 funciones del módulo viejo) |
| `package.json` | MODIFICAR (sacar el script `db:seed-dev`) |
| `README.md` | MODIFICAR (sacar la sección del seed de desarrollo) |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- **No** borrar tablas ni filas (D21: se renombran). No correr `seed_dev_db.js` "por última vez".
- **No** borrar ni modificar ningún test que no esté listado en T2. No cambiar aserciones de los tests que se mueven.
- No tocar `docs/plan-inversiones/` (queda como historial) ni `server/routes/analytics.js`.
- No tocar el código de Cuentas más allá de lo indicado (la columna `accounts.include_in_portfolio` y su badge en `AccountCard` **se quedan**: son de Cuentas).
- No agregar nada nuevo a Cartera.

---

## T1 · `AGENTS.md`
Partiendo del texto vigente (el de `02_CAMBIOS_AGENTS.md`, aplicado en C0). Si algún "texto actual" no coincide, **detenerse y avisar**.

1. **Encabezado.** Reemplazar:
```markdown
> Módulos en curso: **Cartera** (`docs/plan-cartera/`), que reemplaza a Patrimonio / Inversiones / Estrategias (`docs/plan-inversiones/`, módulo viejo, se borra en la fase C8).
```
por:
```markdown
> Módulo de inversiones: **Cartera** (`docs/plan-cartera/`). El módulo viejo (Patrimonio / Inversiones / Estrategias) se eliminó en la fase C8; `docs/plan-inversiones/` queda solo como historial.
```
2. **§1.** Borrar completo el punto que empieza con `3. Si la tarea es del módulo **Patrimonio / Inversiones / Estrategias**` (con todos sus sub-ítems, hasta el que termina en `no lo implementes.`) y renumerar el punto siguiente (`4. Revisá \`git status\`…` pasa a ser `3.`). En el punto 2 (Cartera), borrar el sub-ítem `- Los planes de \`docs/plan-inversiones/\` describen el módulo viejo: **no se implementan** para Cartera.`
3. **§6, ingresos espejo.** Borrar el ítem completo que empieza con `- Los ingresos espejo de rentas (\`asset_yields.transaction_id\`)`.
4. **§7, lógica compartida.** Borrar el ítem `- Módulo viejo de inversiones: \`server/services/portfolio.js\` y \`portfolioQueries.js\` (re-exportan lo que se movió a \`fx.js\` y \`accountQueries.js\`; se limpian en C8).`
5. **§8.** En el ítem de primitivas de UI, borrar la oración final `El módulo viejo (\`client/src/components/investments/\`) solo se toca si la fase lo indica.`
6. **§5.** Debajo del ítem que empieza con `- Las tablas del módulo se exportan y restauran con la lista \`PATRIMONIO_TABLES\``, agregar:
```markdown
- Las tablas con sufijo `_old` (`investment_assets_old`, `asset_trades_old`, `asset_yields_old`, `investment_strategies_old`, `strategy_allocations_old`) son del módulo viejo: no las use ningún código nuevo, no se exportan y no se borran sin un plan específico.
```
7. **§10, punto 1 (D20).** Reemplazar:
```markdown
1. `npm test`: todo en verde. **Nunca** modifiques ni borres un test para que pase. Si creés que el test está mal, detenete y reportalo.
```
por:
```markdown
1. `npm test`: todo en verde. **Nunca** modifiques ni borres un test para que pase. Si creés que el test está mal, detenete y reportalo. **Única excepción (D20):** si la fase lo indica por nombre, un test se puede **mover** de archivo sin cambiar sus aserciones (cuando su función se muda) o **borrar** (cuando la fase borra la función que prueba).
```

**Check:** `Select-String -Path AGENTS.md -Pattern "plan-inversiones"` solo devuelve la línea del encabezado.
**Commit:** `docs(cartera-c8): T1 actualizar AGENTS.md sin el módulo viejo`

---

## T2 · Backend del módulo viejo y tests (D20)
Hacer todo en esta tarea y correr `npm test` al final. Las tablas viejas todavía existen con su nombre original (se renombran en T3), así que nada falla a mitad de camino.

### 2.1 Borrar archivos
`server/routes/investments.js`, `server/routes/strategies.js`, `server/services/portfolio.js`, `server/services/portfolioQueries.js`, `server/scripts/seed_dev_db.js`.

### 2.2 `server/index.js`
Sacar `import investmentsRouter from './routes/investments.js';`, `import strategiesRouter from './routes/strategies.js';`, `app.use('/api/investments', investmentsRouter);` y `app.use('/api/strategies', strategiesRouter);`.

### 2.3 Exclusión de `asset_yields` (ya no existe)
- `server/utils/ledger.js`: borrar `tableExists` y `mirrorIncomeExclusionSql` (C0), y dejar `txImpactSql()` sin la línea `${mirrorIncomeExclusionSql()}`. El comentario de la función queda como `// Multi-currency balance impact of transactions linked to accounts.`.
- `server/routes/accounts.js`: sacar `mirrorIncomeExclusionSql` del import de `ledger.js` y borrar la línea `${mirrorIncomeExclusionSql()}` de `GET /movements`.

### 2.4 Red de seguridad de D18 (ya no hace falta)
- `server/services/carteraQueries.js`: borrar `legacyTradesExist`.
- `server/routes/carteraTrades.js` y `server/routes/carteraImport.js`: borrar el import de `legacyTradesExist` y los `if (legacyTradesExist()) { … 409 … }`.

### 2.5 Tests: mover (sin cambiar aserciones)
Desde `server/services/portfolio.test.js`:
- A `server/services/fx.test.js`, agregar al import `toUsd, toBase, conversionRate, computeUsdAverage` desde `./fx.js` (el archivo ya importa `* as fx`; agregar un import con nombre) y **mover** estos tests, tal cual:
  - `toBase converts between ARS, USD and USDT`
  - `conversionRate is always ARS per USD, in both directions`
  - `USD average: two buys give 1250`
  - `USD average is over the CURRENT holding (buy, sell all, buy again)`
  - `USD average: partial sell keeps the average; ARS fee adds to cost`
  - `USD average: USDT counts as USD using usdt rate; swaps ignored; unmatched sells reported`
  - `USD average: same-date sorting tiebreakers and foreign currency fees`
  - Si alguno usa el helper `close`, copiar también `const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, \`${a} !~ ${b}\`);` arriba de los tests movidos.
- A `server/services/positions.test.js`, agregar al import `tradeCashAmount` (junto a `replayPositions`), copiar los helpers `close` y `T` (`const T = (id, trade_type, quantity, price, fee, date) => ({ id, trade_type, quantity, price, fee, date });`) y **mover** estos tests, tal cual:
  - `AAPL case from the original plan (PPP 150.15 -> 160.15, PnL 98.25)`
  - `BTC with 12 decimals keeps exact quantity`
  - `buy 0.1 + 0.2 and sell 0.3 closes the position exactly`
  - `big quantity keeps all digits`
  - `selling more than held throws INSUFFICIENT_QUANTITY`
  - `trades are replayed by date, not by insertion order (backdated buy)`
  - `removing a middle trade recomputes the average`
  - `bonds use price_divisor 100`

### 2.6 Tests: borrar (su código se borra)
| Archivo | Test o bloque a borrar | Motivo |
|---|---|---|
| `portfolio.test.js` (el archivo entero, después de 2.5) | `valuate: no price -> valued at cost; plazo fijo accrues TNA`, `validateAllocations: sum tolerance and exclusivity`, `bucketize + compareAllocations`, `suggestRebalance only with contribution (no sells)`, `suggestRebalance with sells balances to targets`, `strategyOverlap`, `valuate: zero cost basis and plazo fijo accrual edge cases`, `validateAllocations edge cases: null array, 100% boundary, tolerance margin`, `compareAllocations: zero total and unassigned bucket handling`, `suggestRebalance: zero contribution returns empty actions without allocating` (y el fixture `allWeather` que solo usan ellos) | `valuate` y las funciones de estrategias se borran (D12) |
| `fx.test.js` | `portfolio.js re-exports the same fx functions` | `portfolio.js` se borra |
| `accountQueries.test.js` | `portfolioQueries.js re-exports the same account queries` (y su `import * as portfolioQueries`) | `portfolioQueries.js` se borra |
| `positions.test.js` | `portfolio.js re-exports the moved replay functions` (y su `import * as portfolio`) | `portfolio.js` se borra |
| `server/utils/ledger.test.js` (el archivo entero) | los 2 tests de `mirrorIncomeExclusionSql` | la función se borra (2.3) |
| `server/routes/transactions.test.js` | la línea `import { getNetContributions } from '../services/portfolioQueries.js';` y el bloque comentado `// 5. Check getNetContributions` con sus 3 líneas | `getNetContributions` era del módulo viejo (aportes a cuentas de inversión) |
| `server/routes/carteraTrades.test.js` | los casos "Módulo viejo" (`POST /api/investments/trades` → 409) y "Red de seguridad D18" (fila en `asset_trades` → 409), con sus imports y montajes (`investmentsRouter`) | la ruta vieja y `legacyTradesExist` se borran |

Antes de borrar, anotar en el reporte cuántos tests corrían y cuántos se borraron. Después, `npm test` tiene que dar **anteriores − borrados**.

**Checks:**
1. `npm test` → todo verde, con la cuenta de arriba.
2. `Select-String -Path server -Recurse -Include *.js -Pattern "investment_assets|asset_trades|asset_yields|investment_strategies|strategy_allocations|portfolioQueries|services/portfolio\.js"` → solo aparece `server/db.js` (los `CREATE TABLE` viejos, que se sacan en T3).
3. `npm run server` arranca y `GET /api/accounts/net-worth` responde igual que antes de la fase.

**Commit:** `feat(cartera-c8): T2 borrar el backend del módulo viejo (tests movidos o borrados según D20)`

---

## T3 · Renombrar las tablas viejas (D21)
### 3.1 `server/db.js`
1. Borrar los 5 `CREATE TABLE IF NOT EXISTS` del módulo viejo y sus índices: `investment_assets`, `asset_trades` (con `idx_trades_position`), `asset_yields`, `investment_strategies`, `strategy_allocations` (y cualquier `CREATE INDEX` que apunte a esas tablas). En una base existente las tablas siguen ahí (las renombra el paso 2); en una base nueva ya no se crean.
2. Agregar **antes** de `export function withTransaction(fn) {`, **exacto**:
```js
// C8 (D21): the legacy investments tables are kept with the _old suffix (no data is deleted).
// SQLite updates the foreign keys between them when a table is renamed. Idempotent.
export const LEGACY_TABLES = ['strategy_allocations', 'investment_strategies', 'asset_yields', 'asset_trades', 'investment_assets'];

export function renameLegacyInvestmentTables() {
  const exists = (name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
  for (const table of LEGACY_TABLES) {
    if (!exists(table)) continue;
    if (exists(`${table}_old`)) {
      console.warn(`[db] ${table} y ${table}_old existen a la vez: no se renombra ${table}.`);
      continue;
    }
    db.exec(`ALTER TABLE ${table} RENAME TO ${table}_old`);
    const rows = db.prepare(`SELECT COUNT(*) AS n FROM ${table}_old`).get().n;
    if (rows > 0) console.warn(`[db] ${table}_old conserva ${rows} filas y ya no entra en el backup.`);
  }
}
```
3. En `initDatabase()`, **inmediatamente antes** de `seedInitialData();`, agregar:
```js
  renameLegacyInvestmentTables();

```
(Verificado al escribir el plan con `node:sqlite` y SQLite 3.50.4: al renombrar `investment_assets`, la FK de `asset_trades_old` pasa a apuntar a `investment_assets_old` y `PRAGMA foreign_key_check` no da errores.)

### 3.2 `server/db.test.js` (exacto)
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, renameLegacyInvestmentTables } from './db.js';

const exists = (name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

test('legacy investments tables are renamed with _old and keep their foreign keys', () => {
  db.exec('DROP TABLE IF EXISTS asset_trades_old; DROP TABLE IF EXISTS investment_assets_old;');
  db.exec(`
    CREATE TABLE investment_assets (id INTEGER PRIMARY KEY);
    CREATE TABLE asset_trades (id INTEGER PRIMARY KEY, asset_id INTEGER REFERENCES investment_assets(id));
    INSERT INTO investment_assets (id) VALUES (1);
    INSERT INTO asset_trades (id, asset_id) VALUES (1, 1);
  `);
  try {
    renameLegacyInvestmentTables();
    assert.equal(exists('investment_assets'), false);
    assert.equal(exists('investment_assets_old'), true);
    assert.equal(exists('asset_trades_old'), true);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM asset_trades_old').get().n, 1);
    assert.match(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'asset_trades_old'").get().sql, /investment_assets_old/);
    renameLegacyInvestmentTables(); // idempotent
    assert.equal(exists('investment_assets_old'), true);
  } finally {
    db.exec('DROP TABLE IF EXISTS asset_trades_old; DROP TABLE IF EXISTS investment_assets_old;');
  }
});
```
(Corre sobre la base temporal de `npm test`; las tablas del test se crean y se borran ahí, nunca en `data/finanzas.db`.)

### 3.3 `server/routes/settings.js`
1. Sacar de `PATRIMONIO_TABLES`: `'investment_assets'`, `'asset_trades'`, `'asset_yields'`, `'investment_strategies'`, `'strategy_allocations'`.
2. `version: '1.11'` → `version: '2.0'`.
3. No tocar nada más del restore. Resultado: un backup viejo que traiga esas claves se restaura igual, y esas claves se ignoran.

**Checks:**
1. Con el backup hecho, `npm run server` arranca. Las tablas quedaron renombradas:
   ```powershell
   node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('data/finanzas.db',{readOnly:true});console.log(d.prepare(\"SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%_old' ORDER BY name\").all().map(r=>r.name).join(','))"
   ```
   Debe listar las 5 tablas `_old` (con el server parado, para no competir por la base).
2. Reiniciar el server otra vez: arranca igual (idempotente).
3. `npm test` → todo verde, con **un test más** (`db.test.js`).
4. `Select-String -Path server -Recurse -Include *.js -Pattern "investment_assets|asset_trades|asset_yields|investment_strategies|strategy_allocations"` → solo `server/db.js` (`LEGACY_TABLES`) y `server/db.test.js`.

**Commit:** `feat(cartera-c8): T3 renombrar las tablas del módulo viejo con sufijo _old`

---

## T4 · Frontend del módulo viejo
1. Borrar la carpeta `client/src/components/investments/` completa.
2. `client/src/App.jsx`: sacar `import InvestmentsView from './components/investments/InvestmentsView';` y el bloque `{activeTab === 'investments' && ( … )}`.
3. `client/src/components/Header.jsx`: sacar el bloque `{isTabVisible('investments') && ( … )}`. Si el ícono `Landmark` queda sin uso en el archivo, sacarlo del import.
4. `client/src/components/SettingsView.jsx`: sacar **solo** la rama `else if (t.id === 'investments') { TabIcon = Landmark; iconColor = 'text-emerald-300'; }`. Si `Landmark` queda sin uso, sacarlo del import.
5. `client/src/utils/viewModes.js`: sacar `'investments'` de `VIEW_PROFILES.pro.tabs` y la entrada `{ id: 'investments', … }` de `ALL_NAV_TABS`. Cambiar la descripción del perfil Pro de `'Todas las pestañas disponibles, incluyendo Inversiones y Categorías.'` a `'Todas las pestañas disponibles, incluyendo Cartera y Categorías.'`.
6. `client/src/services/api.js`: borrar `fetchAssets`, `createAsset`, `updateAsset`, `updateAssetPrice`, `deleteAsset`, `fetchPositions`, `fetchTrades`, `createTrade`, `updateTrade`, `deleteTrade`, `fetchYields`, `createYield`, `deleteYield`, `fetchInvestmentsSummary`, `fetchStrategies`, `createStrategy`, `updateStrategy`, `deleteStrategy`, `compareStrategy`, `rebalanceStrategy` (y el comentario de sección que las agrupa, si queda vacío). **Antes**, confirmar con `Select-String` que ninguna se usa fuera de la carpeta borrada; si alguna se usa, **detenerse y avisar**.

Notas:
- Un perfil "Personalizado" guardado con `'investments'` en su lista sigue funcionando: la pestaña simplemente no existe más.
- **Fuera de alcance:** si `activeTab` arranca en `'investments'` (no se persiste), no hace falta migrar nada.

**Checks:**
1. `npm run build` OK. `npm --prefix client run lint` sin errores nuevos.
2. `Get-ChildItem client/src -Recurse -Include *.js,*.jsx | Select-String "investments"` → solo las URLs `/cartera/...`, nada de `/investments/` ni `'investments'`.

**Commit:** `feat(cartera-c8): T4 borrar el frontend del módulo viejo`

---

## T5 · Scripts y documentación de uso
- `package.json`: sacar `"db:seed-dev": "node server/scripts/seed_dev_db.js"` (y la coma que corresponda).
- `README.md`: sacar la sección "### Reinicio y datos de prueba para desarrollo:" completa (título, párrafo y bloque `npm run db:seed-dev`).

**Check:** `npm run` lista los scripts sin `db:seed-dev`.
**Commit:** `feat(cartera-c8): T5 quitar el seed de desarrollo del módulo viejo`

---

## T6 · Documentación (`PROJECT_INDEX.md`)
- Árbol: sacar `investments.js`, `strategies.js`, `portfolio.js`, `portfolio.test.js`, `portfolioQueries.js`, `seed_dev_db.js`, `ledger.test.js` y la carpeta `components/investments/`. Agregar `server/db.test.js`.
- Sección 2: sacar las 5 tablas viejas y el bloque "Reglas de negocio del módulo de Estrategias"; agregar una nota con las 5 tablas `_old` (conservadas, sin uso, fuera del backup). En "Integración Transacciones ↔ Cuentas", sacar los ítems de ingresos espejo y de `getNetContributions`.
- Sección 3: sacar "I. Inversiones" y "J. Estrategias". En 3.G, backup `version 2.0` sin las tablas viejas.
- Sección 4.A: sacar la pestaña `'investments'`.
- Sección 5: sacar `npm run db:seed-dev`.
- Actualizar "Última actualización".

**Commit:** `docs(cartera-c8): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Backup ya hecho en los prerrequisitos (`data\finanzas.pre-c8.db`).

- [ ] `npm test` → todo verde (cuenta: anteriores − borrados + 1). `npm run build` OK. Lint sin errores nuevos.
- [ ] La pestaña "Patrimonio & Inversiones" ya no aparece en ningún perfil; en Configuración, la lista de pestañas personalizables tampoco la muestra.
- [ ] **Cuentas:** saldos, Nueva cuenta, Transferir, Convertir moneda, Ajustar saldo, Vincular medios de pago, Cargar cotización, Organizar e historial funcionan igual.
- [ ] **Dashboard:** mismos números; la franja de patrimonio suma lo de Cartera.
- [ ] **Transacciones, Gastos Fijos, Cuotas, Tarjetas:** sin cambios. **Telegram** `/cuentas`: mismos saldos.
- [ ] **Cartera:** Resumen, Catálogo, Watchlists, Operaciones (con importador) y Calendario funcionan igual.
- [ ] `GET /api/investments/assets` y `GET /api/strategies` → 404.
- [ ] Backup: `GET /api/settings/backup` → `version: '2.0'`, sin las claves viejas. Restaurar ese backup en una copia de la base (no en la real) funciona.
- [ ] La base tiene las 5 tablas `_old` y ninguna con el nombre viejo.
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c8.db` si algo salió mal.

---

## Diferencias con el Paso 1
| Cambio | Motivo |
|---|---|
| Las tablas viejas **no se borran**: se renombran a `*_old` (D21) | Decisión del usuario al escribir C8: conservar el esquema y cualquier dato, sin que el código nuevo las use. |
| Sin migración de historial | Módulo viejo vacío en las dos bases (§6.1, D18). |
| Se borran `getNetContributions` y su chequeo en `transactions.test.js` | Era del módulo viejo (aportes a cuentas de inversión); D20 permite borrar el test de una función que se borra. |
| `include_in_portfolio` se queda | Es una columna de Cuentas con su badge en `AccountCard`; sacarla sería un cambio de Cuentas fuera de alcance. |

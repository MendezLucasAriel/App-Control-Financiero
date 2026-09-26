# F3A · Planificador de estrategias (backend)

**Branch:** `feat/inv-f3a-estrategias-backend`
**Objetivo:** CRUD de estrategias (carteras modelo) con pesos objetivo, comparación Cartera Real vs Estrategia, comparación Estrategia A vs B (overlap) y sugerencia de rebalanceo (con aporte, con o sin ventas). **Sin frontend.**

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-inversiones/F2A_inversiones_backend.md` (`loadPositions`, `/summary`)
- `server/services/portfolio.js`, `server/services/portfolioQueries.js`, `server/routes/investments.js`, `server/routes/settings.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR: 2 tablas |
| `server/services/portfolio.js` | MODIFICAR: agregar al final |
| `server/services/portfolio.test.js` | MODIFICAR: import + tests al final |
| `server/routes/strategies.js` | CREAR |
| `server/routes/investments.js` | MODIFICAR: solo `DELETE /assets/:id` |
| `server/index.js` | MODIFICAR |
| `server/routes/settings.js` | MODIFICAR: `PATRIMONIO_TABLES` y versión |
| `PROJECT_INDEX.md` | MODIFICAR |

## Reglas de negocio (no cambiar)
- **Alcance de la "cartera real"**: solo las **posiciones abiertas** y la **liquidez** de cuentas con `include_in_portfolio = 1`.
- Una asignación apunta a **un activo** (`asset_id`) **o** a **una clase** (`asset_type`, que incluye `'cash'` = Liquidez), nunca a los dos.
- **Buckets**: cada posición va al bucket de su activo si la estrategia lo nombra; si no, al de su clase; si tampoco, a "Sin asignar". La liquidez va al bucket `cash` si existe; si no, a "Sin asignar".
- Los pesos deben sumar 100 ± 0,01.
- Todo se compara en la moneda `base` (ARS o USD) con la cotización `rate_type` (CCL o Cripto).
- **No hay métricas de riesgo** (volatilidad, correlaciones): no se implementan.

---

## T1 · Tablas (`server/db.js`)
Después del bloque `// --- Investments module ...` de F2A:
```js
  // --- Strategies module ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS investment_strategies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS strategy_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      strategy_id INTEGER NOT NULL,
      asset_id INTEGER,
      asset_type TEXT CHECK(asset_type IS NULL OR asset_type IN ('stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other', 'cash')),
      target_weight_pct REAL NOT NULL CHECK(target_weight_pct > 0 AND target_weight_pct <= 100),
      notes TEXT,
      CHECK((asset_id IS NULL) <> (asset_type IS NULL)),
      UNIQUE(strategy_id, asset_id),
      UNIQUE(strategy_id, asset_type),
      FOREIGN KEY (strategy_id) REFERENCES investment_strategies(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES investment_assets(id) ON DELETE RESTRICT
    );
  `);
```
**Commit:** `feat(inv-f3a): T1 tablas de estrategias`

---

## T2 · Funciones puras + tests

Agregar **al final** de `server/services/portfolio.js`, exactamente:
```js
// ===================== F3A: strategies =====================

export const WEIGHT_TOLERANCE = 0.01;

// Returns null if valid, or an error message (Spanish) if not.
export function validateAllocations(allocations) {
  if (!Array.isArray(allocations) || allocations.length === 0) {
    return 'La estrategia debe tener al menos una asignación.';
  }
  const seen = new Set();
  let sum = 0;
  for (const a of allocations) {
    const hasAsset = a.asset_id !== undefined && a.asset_id !== null;
    const hasType = a.asset_type !== undefined && a.asset_type !== null && a.asset_type !== '';
    if (hasAsset === hasType) return 'Cada asignación debe tener un activo o una clase de activo (no ambos).';
    const key = hasAsset ? `asset:${Number(a.asset_id)}` : `type:${a.asset_type}`;
    if (seen.has(key)) return 'Hay asignaciones repetidas.';
    seen.add(key);
    const w = Number(a.target_weight_pct);
    if (!Number.isFinite(w) || w <= 0 || w > 100) return 'Cada peso debe ser mayor a 0 y menor o igual a 100.';
    sum += w;
  }
  if (Math.abs(sum - 100) > WEIGHT_TOLERANCE) {
    return `Los pesos deben sumar 100% (suman ${Math.round(sum * 100) / 100}%).`;
  }
  return null;
}

export function allocationKey(a) {
  return a.asset_id !== null && a.asset_id !== undefined ? `asset:${a.asset_id}` : `type:${a.asset_type}`;
}

// positions: [{ asset_id, asset_type, value_base }]  (open positions of portfolio accounts, already in base)
// cashBase: liquidity of portfolio accounts, in base
// allocations: [{ asset_id, asset_type, label }]
// Returns { buckets: { [key]: value }, total }
export function bucketize(positions, cashBase, allocations) {
  const keys = new Set(allocations.map(allocationKey));
  const buckets = {};
  for (const k of keys) buckets[k] = 0;
  buckets.unassigned = 0;

  for (const p of positions) {
    const assetKey = `asset:${p.asset_id}`;
    const typeKey = `type:${p.asset_type}`;
    const key = keys.has(assetKey) ? assetKey : (keys.has(typeKey) ? typeKey : 'unassigned');
    buckets[key] += p.value_base;
  }
  const cashKey = 'type:cash';
  buckets[keys.has(cashKey) ? cashKey : 'unassigned'] += cashBase;

  const total = Object.values(buckets).reduce((s, v) => s + v, 0);
  return { buckets, total };
}

// Real vs target rows. allocations: [{ asset_id, asset_type, target_weight_pct, label }]
export function compareAllocations(buckets, total, allocations) {
  const rows = allocations.map((a) => {
    const key = allocationKey(a);
    const actual = buckets[key] || 0;
    const actualPct = total > 0 ? (actual / total) * 100 : 0;
    const targetValue = (a.target_weight_pct / 100) * total;
    return {
      key,
      label: a.label,
      target_pct: a.target_weight_pct,
      actual_pct: actualPct,
      actual_value: actual,
      target_value: targetValue,
      diff_pct: actualPct - a.target_weight_pct,
      diff_value: targetValue - actual
    };
  });
  const unassigned = buckets.unassigned || 0;
  if (unassigned > 0) {
    rows.push({
      key: 'unassigned',
      label: 'Sin asignar',
      target_pct: 0,
      actual_pct: total > 0 ? (unassigned / total) * 100 : 0,
      actual_value: unassigned,
      target_value: 0,
      diff_pct: total > 0 ? (unassigned / total) * 100 : 0,
      diff_value: -unassigned
    });
  }
  return rows;
}

// rows: output of compareAllocations. Returns { actions, unallocated }
export function suggestRebalance(rows, total, contribution, allowSells) {
  const newTotal = total + contribution;
  const actions = [];
  let unallocated = 0;

  if (allowSells) {
    for (const r of rows) {
      const adjust = (r.target_pct / 100) * newTotal - r.actual_value;
      if (Math.abs(adjust) >= 0.01) {
        actions.push({ key: r.key, label: r.label, action: adjust > 0 ? 'buy' : 'sell', amount: Math.abs(adjust) });
      }
    }
    return { actions, unallocated: 0 };
  }

  const deficits = rows
    .filter((r) => r.key !== 'unassigned')
    .map((r) => ({ r, d: Math.max(0, (r.target_pct / 100) * newTotal - r.actual_value) }));
  const D = deficits.reduce((s, x) => s + x.d, 0);
  if (D <= 0 || contribution <= 0) {
    return { actions: [], unallocated: contribution };
  }
  const scale = D <= contribution ? 1 : contribution / D;
  for (const { r, d } of deficits) {
    const amount = d * scale;
    if (amount >= 0.01) actions.push({ key: r.key, label: r.label, action: 'buy', amount });
  }
  unallocated = D < contribution ? contribution - D : 0;
  return { actions, unallocated };
}

// Overlap between two strategies (0..100): sum of min weights of identical keys.
export function strategyOverlap(allocsA, allocsB) {
  const mapB = new Map(allocsB.map((a) => [allocationKey(a), a.target_weight_pct]));
  let overlap = 0;
  for (const a of allocsA) {
    const wb = mapB.get(allocationKey(a));
    if (wb !== undefined) overlap += Math.min(a.target_weight_pct, wb);
  }
  return overlap;
}
```

En `portfolio.test.js`:
1. Agregar al import: `validateAllocations, bucketize, compareAllocations, suggestRebalance, strategyOverlap`.
2. Agregar **al final**:
```js
// ---------------- F3A ----------------
const allWeather = [
  { asset_id: 1, asset_type: null, target_weight_pct: 40, label: 'VOO' },
  { asset_id: null, asset_type: 'bond', target_weight_pct: 30, label: 'Bonos' },
  { asset_id: null, asset_type: 'crypto', target_weight_pct: 15, label: 'Cripto' },
  { asset_id: null, asset_type: 'cash', target_weight_pct: 15, label: 'Liquidez' }
];

test('validateAllocations: sum tolerance and exclusivity', () => {
  assert.equal(validateAllocations(allWeather), null);
  assert.equal(validateAllocations([{ asset_type: 'stock', target_weight_pct: 99.995 }]), null);
  assert.match(validateAllocations([
    { asset_type: 'stock', target_weight_pct: 50 }, { asset_type: 'bond', target_weight_pct: 50.02 }
  ]), /100%/);
  assert.match(validateAllocations([{ asset_id: 1, asset_type: 'stock', target_weight_pct: 100 }]), /no ambos/);
  assert.match(validateAllocations([
    { asset_type: 'stock', target_weight_pct: 50 }, { asset_type: 'stock', target_weight_pct: 50 }
  ]), /repetidas/);
});

test('bucketize + compareAllocations', () => {
  const positions = [
    { asset_id: 1, asset_type: 'etf', value_base: 4800 },
    { asset_id: 2, asset_type: 'bond', value_base: 2100 },
    { asset_id: 3, asset_type: 'crypto', value_base: 1400 },
    { asset_id: 4, asset_type: 'stock', value_base: 0 }
  ];
  const { buckets, total } = bucketize(positions, 1700, allWeather);
  assert.equal(total, 10000);
  const rows = compareAllocations(buckets, total, allWeather);
  const voo = rows.find((r) => r.key === 'asset:1');
  assert.equal(voo.actual_pct, 48);
  assert.equal(voo.diff_pct, 8);
  close(rows.reduce((s, r) => s + r.actual_pct, 0), 100);
});

test('suggestRebalance only with contribution (no sells)', () => {
  const { buckets, total } = bucketize([
    { asset_id: 1, asset_type: 'etf', value_base: 4800 },
    { asset_id: 2, asset_type: 'bond', value_base: 2100 },
    { asset_id: 3, asset_type: 'crypto', value_base: 1400 }
  ], 1700, allWeather);
  const rows = compareAllocations(buckets, total, allWeather);
  const r = suggestRebalance(rows, total, 500, false);
  close(r.actions.reduce((s, a) => s + a.amount, 0), 500);
  assert.ok(r.actions.every((a) => a.action === 'buy'));
  assert.ok(!r.actions.find((a) => a.key === 'asset:1'));
});

test('suggestRebalance with sells balances to targets', () => {
  const rows = compareAllocations({ 'type:stock': 80, 'type:bond': 20, unassigned: 0 }, 100, [
    { asset_type: 'stock', asset_id: null, target_weight_pct: 50, label: 'Acciones' },
    { asset_type: 'bond', asset_id: null, target_weight_pct: 50, label: 'Bonos' }
  ]);
  const r = suggestRebalance(rows, 100, 0, true);
  assert.deepEqual(r.actions.map((a) => [a.key, a.action, a.amount]), [['type:stock', 'sell', 30], ['type:bond', 'buy', 30]]);
});

test('strategyOverlap', () => {
  assert.equal(strategyOverlap(allWeather, allWeather), 100);
  assert.equal(strategyOverlap(
    [{ asset_type: 'stock', asset_id: null, target_weight_pct: 70 }, { asset_type: 'bond', asset_id: null, target_weight_pct: 30 }],
    [{ asset_type: 'stock', asset_id: null, target_weight_pct: 40 }, { asset_type: 'crypto', asset_id: null, target_weight_pct: 60 }]
  ), 40);
});
```
> `close` ya está definido en el bloque de tests de F2A: **no** redefinirlo.

**Check:** `npm test` → 24 pass.
**Commit:** `feat(inv-f3a): T2 funciones de estrategias y tests`

---

## T3 · Router `server/routes/strategies.js`

Imports y constantes:
```js
import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { cleanText } from '../utils/validation.js';
import { getAllBalances } from '../utils/ledger.js';
import {
  toBase, validateAllocations, bucketize, compareAllocations, suggestRebalance, strategyOverlap
} from '../services/portfolio.js';
import { getUsdtUsdRate, resolveRateType, getLatestRate, loadPositions } from '../services/portfolioQueries.js';

const router = Router();
const ALLOCATION_TYPES = ['stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other', 'cash'];
const TYPE_LABELS = {
  stock: 'Acciones', cedear: 'CEDEARs', etf: 'ETFs', crypto: 'Cripto', bond: 'Bonos',
  fci: 'FCI', plazo_fijo: 'Plazos Fijos', other: 'Otros', cash: 'Liquidez'
};
const r2 = (n) => Math.round(n * 100) / 100;
```

Helpers locales:
```js
// Strategy with allocations (each with label, ticker and the asset_type of its asset).
function loadStrategy(id) {
  const strategy = db.prepare('SELECT * FROM investment_strategies WHERE id = ?').get(Number(id));
  if (!strategy) return null;
  const allocations = db.prepare(`
    SELECT sa.*, a.ticker, a.asset_type AS asset_asset_type
    FROM strategy_allocations sa
    LEFT JOIN investment_assets a ON a.id = sa.asset_id
    WHERE sa.strategy_id = ?
    ORDER BY sa.target_weight_pct DESC, sa.id ASC
  `).all(strategy.id).map((a) => ({
    ...a,
    label: a.asset_id ? a.ticker : TYPE_LABELS[a.asset_type]
  }));
  return { ...strategy, allocations };
}

// Portfolio snapshot in base currency. Returns { positions, cashBase, missingRate, rate }.
function portfolioSnapshot(base, rateType) {
  const rate = getLatestRate(rateType);
  const usdtRate = getUsdtUsdRate();
  let missingRate = false;
  const conv = (amount, currency) => {
    if (!amount) return 0;
    const v = toBase(amount, currency, base, rate?.ars_per_usd, usdtRate);
    if (v === null) { missingRate = true; return 0; }
    return v;
  };

  const positions = loadPositions({ includeClosed: false })
    .filter((p) => p.include_in_portfolio === 1)
    .map((p) => ({ asset_id: p.asset_id, asset_type: p.asset_type, value_base: conv(p.value, p.currency) }));

  const portfolioIds = db.prepare('SELECT id FROM accounts WHERE include_in_portfolio = 1').all().map((r) => r.id);
  const balances = getAllBalances();
  let cashBase = 0;
  for (const id of portfolioIds) {
    const b = balances[id];
    if (!b) continue;
    for (const c of ['ARS', 'USD', 'USDT']) cashBase += conv(b[c], c);
  }
  return { positions, cashBase, missingRate, rate };
}

// Validates body.allocations and existence of assets. Returns error string or null.
function checkAllocationsBody(allocations) {
  const err = validateAllocations(allocations);
  if (err) return err;
  for (const a of allocations) {
    if (a.asset_id !== undefined && a.asset_id !== null) {
      if (!db.prepare('SELECT id FROM investment_assets WHERE id = ?').get(Number(a.asset_id))) {
        return `El activo ${a.asset_id} no existe.`;
      }
    } else if (!ALLOCATION_TYPES.includes(a.asset_type)) {
      return 'Clase de activo inválida en una asignación.';
    }
  }
  return null;
}

function insertAllocations(strategyId, allocations) {
  const stmt = db.prepare(`
    INSERT INTO strategy_allocations (strategy_id, asset_id, asset_type, target_weight_pct, notes)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const a of allocations) {
    const hasAsset = a.asset_id !== undefined && a.asset_id !== null;
    stmt.run(strategyId, hasAsset ? Number(a.asset_id) : null, hasAsset ? null : a.asset_type,
      Number(a.target_weight_pct), cleanText(a.notes));
  }
}
```

**Orden de rutas:** `GET /`, `POST /`, `GET /:id/compare`, `POST /:id/rebalance`, `GET /:id`, `PUT /:id`, `DELETE /:id`.

### 3.1 `GET /api/strategies`
Todas las estrategias (`ORDER BY name`) con `loadStrategy(id)`, más `total_weight` (suma de pesos, `r2`).

### 3.2 `POST /api/strategies`
Body:
```json
{ "name": "All-Weather 2026", "description": "…", "notes": "…",
  "allocations": [
    { "asset_id": 5, "target_weight_pct": 40 },
    { "asset_type": "bond", "target_weight_pct": 30 },
    { "asset_type": "crypto", "target_weight_pct": 15 },
    { "asset_type": "cash", "target_weight_pct": 15, "notes": "Colchón" }
  ] }
```
- `name` requerido (1..80) → `'El nombre es requerido (máx. 80 caracteres).'`; duplicado → **409** `'Ya existe una estrategia con ese nombre.'`
- `checkAllocationsBody` → 400 con su mensaje.
- `withTransaction`: insertar la estrategia y las asignaciones.
- Respuesta: `loadStrategy(id)`.

### 3.3 `GET /api/strategies/:id`
`loadStrategy` o 404 `'Estrategia no encontrada.'`.

### 3.4 `PUT /api/strategies/:id`
Mismo body (todos los campos requeridos, **reemplazo completo**). `withTransaction`: `UPDATE investment_strategies SET name, description, notes, updated_at = datetime('now')`, `DELETE FROM strategy_allocations WHERE strategy_id = ?` y reinsertar. Respuesta: `loadStrategy(id)`.

### 3.5 `DELETE /api/strategies/:id`
404 si no existe. `DELETE` (las asignaciones caen por CASCADE). Mensaje `'Estrategia eliminada.'`.

### 3.6 `GET /api/strategies/:id/compare?against=portfolio|<otroId>&base=USD&rate_type=ccl`
- `base = req.query.base === 'ARS' ? 'ARS' : 'USD'`, `rateType = resolveRateType(req.query.rate_type)`.
- Estrategia A = `loadStrategy(id)` (404 si no existe).
- **Si `against` es `'portfolio'` o no viene:**
  - `snap = portfolioSnapshot(base, rateType)`. Si `snap.missingRate` → 400 `` `No hay cotización ${rateType.toUpperCase()} cargada; es necesaria para comparar en ${base}.` ``
  - `{ buckets, total } = bucketize(snap.positions, snap.cashBase, A.allocations)`
  - `rows = compareAllocations(buckets, total, A.allocations)` redondeando `*_pct` y `*_value` con `r2`.
  - Respuesta: `{ mode: 'portfolio', strategy: { id, name }, base, rate_type: rateType, rate: snap.rate, total: r2(total), rows }`.
- **Si `against` es un id:**
  - B = `loadStrategy(against)` (404 `'Estrategia a comparar no encontrada.'`).
  - Unión de claves (`asset:<id>` / `type:<t>`) de A y B. Por cada clave: `{ key, label, a_pct, b_pct, diff_pct: a_pct - b_pct }` (0 si no está en una de las dos).
  - `overlap_pct = r2(strategyOverlap(A.allocations, B.allocations))`
  - `by_type`: para A y para B, suma de pesos por clase. Para asignaciones por activo usar `asset_asset_type`; para las de clase, su `asset_type`. Formato `{ a: { stock: 40, bond: 30, … }, b: { … } }`.
  - Respuesta: `{ mode: 'strategy', a: { id, name }, b: { id, name }, rows, overlap_pct, by_type }`.

### 3.7 `POST /api/strategies/:id/rebalance`
Body `{ "contribution": 500, "allow_sells": false, "base": "USD", "rate_type": "ccl" }`.
- `contribution` ≥ 0 (default 0) → `'El aporte debe ser 0 o mayor.'`
- `allow_sells` default `false`.
- Si `contribution === 0 && !allow_sells` → 400 `'Indicá un aporte o permití ventas para rebalancear.'`
- Snapshot + bucketize + compareAllocations (igual que 3.6), después `suggestRebalance(rows, total, contribution, allow_sells)`.
- Respuesta: `{ base, rate_type, total: r2(total), contribution, allow_sells, rows, actions: [{ key, label, action, amount: r2(amount) }], unallocated: r2(unallocated) }`.

**Commit:** `feat(inv-f3a): T3 endpoints de estrategias, comparación y rebalanceo`

---

## T4 · Integraciones
- `server/routes/investments.js`, en `DELETE /assets/:id`: agregar a la verificación del 409 si existe alguna fila en `strategy_allocations` con ese `asset_id`, con el mensaje `'El activo está usado en estrategias o tiene operaciones. Desactivalo en lugar de borrarlo.'` (usar este mismo mensaje para los tres casos).
- `server/index.js`: `import strategiesRouter from './routes/strategies.js';` y `app.use('/api/strategies', strategiesRouter);`.
- `server/routes/settings.js`: agregar `'investment_strategies', 'strategy_allocations'` al final de `PATRIMONIO_TABLES` y pasar a `version: '1.4'`.
- `PROJECT_INDEX.md`: tablas, sección `J. Estrategias (server/routes/strategies.js)`, reglas de buckets (copiar "Reglas de negocio" de este archivo) y backup v1.4.

**Commits:** `feat(inv-f3a): T4 integración de estrategias` y `docs(inv-f3a): actualizar PROJECT_INDEX`

---

## Smoke test (PowerShell)
Partiendo de los datos del smoke test de F2A (IBKR con AAPL y AL30D, y cotización CCL cargada):
```powershell
$st = 'http://127.0.0.1:3001/api/strategies'
function Post($u,$b){ Invoke-RestMethod -Method Post -Uri $u -ContentType 'application/json' -Body ($b|ConvertTo-Json -Depth 6) }
$aaplId = ((Invoke-RestMethod 'http://127.0.0.1:3001/api/investments/assets?q=AAPL').data)[0].id

$a = (Post $st @{ name='All-Weather'; allocations=@(
  @{ asset_id=$aaplId; target_weight_pct=40 }, @{ asset_type='bond'; target_weight_pct=30 },
  @{ asset_type='crypto'; target_weight_pct=15 }, @{ asset_type='cash'; target_weight_pct=15 }) }).data
$a.allocations | Select-Object label, target_weight_pct

# Suma != 100 -> 400
try { Post $st @{ name='Mala'; allocations=@(@{ asset_type='stock'; target_weight_pct=90 }) } } catch { $_.Exception.Response.StatusCode }

(Invoke-RestMethod "$st/$($a.id)/compare?against=portfolio&base=USD").data.rows | Format-Table label, target_pct, actual_pct, diff_pct
(Post "$st/$($a.id)/rebalance" @{ contribution=500; allow_sells=$false; base='USD' }).data.actions | Format-Table

$b = (Post $st @{ name='Tech'; allocations=@(@{ asset_type='stock'; target_weight_pct=70 }, @{ asset_type='crypto'; target_weight_pct=30 }) }).data
(Invoke-RestMethod "$st/$($a.id)/compare?against=$($b.id)").data.overlap_pct   # 15
```

## Verificación manual de la fase
- [ ] `npm test` → 24 pass.
- [ ] En el smoke test: la suma de `actual_pct` da 100, el rebalanceo sin ventas reparte exactamente 500 y el overlap da 15.
- [ ] Borrar un activo usado en una estrategia → 409.
- [ ] Backup/restore conserva las estrategias (`version` 1.4).

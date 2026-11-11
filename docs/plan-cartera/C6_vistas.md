# C6 · Vistas: resumen, tabla de posiciones y watchlists con métricas

**Branch:** `feat/cartera-c6-vistas`
**Tamaño:** M
**Objetivo:** armar la vista principal de Cartera (borrador §1 y §4.6), hecha de cero con React y Tailwind, sin copiar el dashboard de referencia:
1. **Resumen** (vista por defecto de la pestaña):
   - **4 tarjetas:** valor total, P&L no realizado, cash y cantidad de posiciones.
   - **Tabla de posiciones**, una fila por activo:
     - **% Total Cartera:** peso del activo sobre el valor consolidado de toda la cartera (con su valor de mercado en USD).
     - **% Plataforma:** peso de la posición en relación a su broker/exchange específico (ej. 100% de Binance, o 50% de IBKR).
     - Valor, P&L, call propio (y de la IA), valuación (PE fwd, PEG), calidad (ROIC, margen operativo, FCF yield), consenso de analistas, upside al precio objetivo y lectura propia. Cada fila se expande con el detalle por cuenta con su % en esa plataforma.
2. **Watchlists** con **las mismas métricas** que la tabla de posiciones, para comparar directo (borrador §4.1b).

Todo se calcula al pedirlo (nada de posiciones ni totales guardados). Los montos se consolidan en **USD o ARS** con la cotización de referencia (CCL por defecto, o Cripto) que ya usa Cuentas.

**Fuera de alcance:** gráficos, rentabilidad histórica, P&L realizado en el resumen (está en "Operaciones"), calendario (C7), cambios en la vista Catálogo.

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] C5 mergeada en `main` (existe `server/routes/carteraLlm.js`). C3 aporta `loadCarteraPositions`; C2, `price` y `fundamentals`; C5, `llm_suggestion`.
- [ ] No existen `server/services/carteraPortfolio.js`, `server/routes/carteraPortfolio.js` ni `client/src/components/cartera/SummaryView.jsx`.

## Contexto a leer
- `AGENTS.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-cartera/00_BORRADOR_IDEAS.md` §1, §4.1b y §4.6; `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §4.3 y §5 (D2, D4, D5)
- `server/services/fx.js` (`toBase`), `server/services/accountQueries.js` (`resolveRateType`, `getLatestRate`, `getUsdtUsdRate`), `server/utils/ledger.js` (`getAllBalances`)
- `server/services/carteraQueries.js` (`loadCarteraPositions`, `listCarteraAssets`)
- `server/routes/accounts.js` (`GET /net-worth`: mismo criterio de consolidación y avisos)
- `client/src/components/cartera/*` (en especial `CarteraView.jsx`, `CatalogView.jsx` y `WatchlistsView.jsx`), `client/src/components/common/ui.jsx`, `client/src/utils/format.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/services/carteraPortfolio.js` | CREAR |
| `server/services/carteraPortfolio.test.js` | CREAR |
| `server/routes/carteraPortfolio.js` | CREAR |
| `server/routes/carteraPortfolio.test.js` | CREAR |
| `server/index.js` | MODIFICAR (solo registrar el router) |
| `client/src/services/api.js` | MODIFICAR (solo agregar una función al final) |
| `client/src/components/cartera/MetricCells.jsx` | CREAR |
| `client/src/components/cartera/SummaryView.jsx` | CREAR |
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR (vista "Resumen" por defecto) |
| `client/src/components/cartera/WatchlistsView.jsx` | MODIFICAR (columnas de métricas) |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No guardar totales, pesos ni posiciones: se calculan en cada pedido.
- No agregar tablas, columnas, settings ni dependencias. No usar `recharts` en esta fase.
- No cambiar `CatalogView.jsx` ni ninguna vista que no esté en la tabla.
- No usar `Number()`/`parseFloat()` sobre cantidades en el backend (la suma de cantidades usa `dec`).
- No tocar Cuentas, el módulo viejo ni `analytics.js`.
- No usar íconos fuera de la lista de AGENTS.md §8.

---

## T1 · Agregación pura (`server/services/carteraPortfolio.js`)
Crear con **exactamente** este contenido (probado al escribir el plan; en la prueba se importó `toBase` desde `portfolio.js` porque `fx.js` todavía no existe: es la misma función, que C0 mueve a `fx.js`):
```js
import { dec, normalizeQty } from '../utils/decimal.js';
import { toBase } from './fx.js';

// Pure aggregation of Cartera positions into a portfolio view (no db).
// Values are converted to `base` ('USD' | 'ARS') with the reference rate; null when a needed rate is missing.
// Ratios (weight, unrealized_return) are fractions: 0.25 = 25 %.

const sumOrNull = (values) => (values.some((v) => v === null) ? null : values.reduce((a, b) => a + b, 0));

function primaryTicker(asset) {
  const listings = asset?.listings || [];
  return (listings.find((l) => l.is_primary === 1) || listings[0] || {}).ticker || null;
}

// positions: open positions from loadCarteraPositions. assets: rows from listCarteraAssets (any status).
// cash: { ARS, USD, USDT } of the active broker/exchange accounts.
export function aggregatePortfolio({ positions, assets, cash, base, arsPerUsd = null, usdtRate = 1 }) {
  const conv = (amount, currency) => toBase(amount, currency, base, arsPerUsd, usdtRate);
  const assetsById = new Map((assets || []).map((a) => [a.id, a]));
  const groups = new Map();

  for (const p of positions || []) {
    if (p.is_closed) continue;
    if (!groups.has(p.asset_id)) groups.set(p.asset_id, []);
    groups.get(p.asset_id).push(p);
  }

  let missingRate = false;
  const rows = [];
  for (const [assetId, list] of groups) {
    const asset = assetsById.get(assetId) || {};
    const values = list.map((p) => conv(p.value, p.currency));
    const costs = list.map((p) => conv(p.cost_basis, p.currency));
    if (values.includes(null) || costs.includes(null)) missingRate = true;
    const valueBase = sumOrNull(values);
    const costBase = sumOrNull(costs);
    const pnl = valueBase === null || costBase === null ? null : valueBase - costBase;
    rows.push({
      asset_id: assetId,
      ticker: primaryTicker(asset) || list[0].ticker,
      name: asset.name || list[0].asset_name,
      asset_class: asset.asset_class || list[0].asset_class,
      category: asset.category || null,
      my_call: asset.my_call || null,
      my_thesis: asset.my_thesis || null,
      llm_suggestion: asset.llm_suggestion || null,
      price: asset.price || null,
      fundamentals: asset.fundamentals || null,
      quantity: normalizeQty(list.reduce((acc, p) => acc.plus(dec(p.quantity)), dec(0))),
      value_base: valueBase,
      cost_base: costBase,
      unrealized_pnl_base: pnl,
      unrealized_return: pnl !== null && costBase > 0 ? pnl / costBase : null,
      price_missing: list.some((p) => p.price_missing),
      weight: null,
      positions: list.map((p) => ({
        listing_id: p.listing_id,
        account_id: p.account_id,
        account_name: p.account_name,
        ticker: p.ticker,
        currency: p.currency,
        quantity: p.quantity,
        avg_price: p.avg_price,
        cost_basis: p.cost_basis,
        value: p.value,
        unrealized_pnl: p.unrealized_pnl,
        price_missing: p.price_missing
      }))
    });
  }

  const cashParts = ['ARS', 'USD', 'USDT'].filter((c) => (cash?.[c] || 0) !== 0).map((c) => conv(cash[c], c));
  if (cashParts.includes(null)) missingRate = true;
  const cashBase = sumOrNull(cashParts);
  const positionsValue = sumOrNull(rows.map((r) => r.value_base));
  const cost = sumOrNull(rows.map((r) => r.cost_base));
  const total = positionsValue === null || cashBase === null ? null : positionsValue + cashBase;
  const pnl = positionsValue === null || cost === null ? null : positionsValue - cost;

  for (const r of rows) r.weight = total && r.value_base !== null ? r.value_base / total : null;
  rows.sort((a, b) => (b.value_base ?? -Infinity) - (a.value_base ?? -Infinity) || a.name.localeCompare(b.name, 'es'));

  const priceMissingCount = rows.filter((r) => r.price_missing).length;
  const warnings = [];
  if (missingRate) warnings.push('Falta la cotización de referencia para convertir algunos montos: los totales no se pueden calcular.');
  if (priceMissingCount > 0) warnings.push(`${priceMissingCount} posición(es) sin precio: se valúan a costo.`);

  return {
    summary: {
      base,
      total_value: total,
      positions_value: positionsValue,
      cost,
      unrealized_pnl: pnl,
      unrealized_return: pnl !== null && cost > 0 ? pnl / cost : null,
      cash: { ARS: cash?.ARS || 0, USD: cash?.USD || 0, USDT: cash?.USDT || 0 },
      cash_base: cashBase,
      cash_weight: total && cashBase !== null ? cashBase / total : null,
      positions_count: rows.length,
      price_missing_count: priceMissingCount
    },
    rows,
    warnings
  };
}
```
Criterios (para el reporte, no para cambiar el código):
- **Una fila por activo**, sumando todas sus posiciones abiertas (distintas cuentas o cotizaciones).
- **Peso** = valor de la fila / (valor de todas las posiciones + cash), en la moneda base. Si falta una cotización, los totales y los pesos quedan en `null` y se avisa (mismo criterio que `GET /api/accounts/net-worth`).
- **Cash** = saldo de las cuentas activas de tipo `broker` y `exchange` (D4: el cash de IBKR en Cuentas).
- Las posiciones sin precio se valúan **a costo** y se avisa.

Crear `server/services/carteraPortfolio.test.js` con **exactamente** este contenido (datos inventados):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregatePortfolio } from './carteraPortfolio.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// Invented positions in the shape of loadCarteraPositions.
const pos = (assetId, accountId, currency, quantity, cost, value, extra = {}) => ({
  asset_id: assetId, account_id: accountId, account_name: `Cuenta ${accountId}`, listing_id: assetId * 10,
  ticker: `ZZ${assetId}`, asset_name: `Activo ${assetId}`, asset_class: 'stock', currency, quantity,
  avg_price: null, cost_basis: cost, value, unrealized_pnl: value - cost, price_missing: false, is_closed: false, ...extra
});
const assets = [
  { id: 1, name: 'Activo 1', asset_class: 'stock', listings: [{ ticker: 'ZZ1', is_primary: 1 }], my_call: 'BUY' },
  { id: 2, name: 'Activo 2', asset_class: 'etf', listings: [{ ticker: 'ZZ2', is_primary: 1 }] }
];

test('aggregates per asset across accounts, with weights over positions plus cash', () => {
  const r = aggregatePortfolio({
    positions: [
      pos(1, 7, 'USD', '2', 200, 300),
      pos(1, 8, 'USD', '0.5', 50, 75),
      pos(2, 7, 'USD', '10', 600, 500, { price_missing: true })
    ],
    assets,
    cash: { ARS: 0, USD: 125, USDT: 0 },
    base: 'USD'
  });
  assert.equal(r.rows.length, 2);
  const [a1, a2] = r.rows;
  assert.equal(a1.asset_id, 2); // sorted by value: 500 (asset 2) before 375 (asset 1)
  assert.equal(a2.quantity, '2.5');
  assert.equal(a2.value_base, 375);
  assert.equal(a2.unrealized_pnl_base, 125);
  close(a2.unrealized_return, 0.5);
  assert.equal(a2.my_call, 'BUY');
  assert.equal(a2.positions.length, 2);
  assert.equal(r.summary.total_value, 1000);
  close(a1.weight, 0.5);
  close(r.summary.cash_weight, 0.125);
  assert.equal(r.summary.unrealized_pnl, 25);
  assert.equal(r.summary.positions_count, 2);
  assert.equal(r.summary.price_missing_count, 1);
  assert.equal(r.warnings.length, 1);
});

test('ARS amounts need the reference rate', () => {
  const input = {
    positions: [pos(1, 7, 'ARS', '1', 1000, 1500)],
    assets,
    cash: { ARS: 0, USD: 10, USDT: 0 },
    base: 'USD'
  };
  const noRate = aggregatePortfolio(input);
  assert.equal(noRate.summary.total_value, null);
  assert.equal(noRate.rows[0].weight, null);
  assert.match(noRate.warnings[0], /cotización/);
  const withRate = aggregatePortfolio({ ...input, arsPerUsd: 1000 });
  close(withRate.summary.total_value, 11.5);
  close(withRate.rows[0].value_base, 1.5);
});

test('closed positions and empty portfolios', () => {
  const r = aggregatePortfolio({ positions: [pos(1, 7, 'USD', '0', 0, 0, { is_closed: true })], assets, cash: {}, base: 'USD' });
  assert.equal(r.rows.length, 0);
  assert.equal(r.summary.total_value, 0);
  assert.equal(r.summary.unrealized_return, null);
});
```
**Check:** `npm test` → +3 tests.
**Commit:** `feat(cartera-c6): T1 agregación de la cartera`

---

## T2 · Endpoint (`server/routes/carteraPortfolio.js`) y registro
Un `Router()` montado en `/api/cartera/portfolio`. Implementación de referencia (copiar tal cual):
```js
import { Router } from 'express';
import { db } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { getAllBalances } from '../utils/ledger.js';
import { resolveRateType, getLatestRate, getUsdtUsdRate } from '../services/accountQueries.js';
import { loadCarteraPositions, listCarteraAssets } from '../services/carteraQueries.js';
import { aggregatePortfolio } from '../services/carteraPortfolio.js';

const router = Router();

// GET /api/cartera/portfolio?base=USD|ARS&rate_type=ccl|cripto
router.get('/', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const rate = getLatestRate(rateType);

    // Cash = balances of the active broker/exchange accounts (D4).
    const balances = getAllBalances();
    const cash = { ARS: 0, USD: 0, USDT: 0 };
    const brokerAccounts = db.prepare("SELECT id FROM accounts WHERE is_active = 1 AND type IN ('broker', 'exchange')").all();
    for (const acc of brokerAccounts) {
      const b = balances[acc.id];
      if (!b) continue;
      for (const c of Object.keys(cash)) cash[c] += b[c] || 0;
    }
    for (const c of Object.keys(cash)) cash[c] = roundMoney(cash[c], c);

    const result = aggregatePortfolio({
      positions: loadCarteraPositions({ includeClosed: false }),
      assets: listCarteraAssets({ includeInactive: true }),
      cash,
      base,
      arsPerUsd: rate ? rate.ars_per_usd : null,
      usdtRate: getUsdtUsdRate()
    });

    res.json({
      success: true,
      data: {
        summary: {
          ...result.summary,
          rate_type: rateType,
          rate: rate ? { date: rate.date, ars_per_usd: rate.ars_per_usd } : null
        },
        rows: result.rows
      },
      warnings: result.warnings
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
```

En `server/index.js`:
1. Debajo de `import carteraLlmRouter from './routes/carteraLlm.js';`: `import carteraPortfolioRouter from './routes/carteraPortfolio.js';`
2. **Antes** de `app.use('/api/cartera/llm', carteraLlmRouter);`: `app.use('/api/cartera/portfolio', carteraPortfolioRouter);`

**Check:** `Invoke-RestMethod "http://127.0.0.1:3001/api/cartera/portfolio?base=USD"` → `success: True` con `summary` y `rows`.
**Commit:** `feat(cartera-c6): T2 endpoint del resumen de cartera`

---

## T3 · Tests HTTP (`server/routes/carteraPortfolio.test.js`)
Montar `carteraPortfolioRouter` en `/api/cartera/portfolio`, `carteraMarketRouter` en `/api/cartera/market`, `carteraTradesRouter` y `carteraCatalogRouter` en `/api/cartera`, y `accountsRouter` en `/api/accounts`. Datos inventados. Limpieza en `finally`: borrar operaciones, precio manual, activo, cotización y cuenta (en ese orden).

Para no interferir con otros archivos de test que corren en paralelo sobre la misma base temporal, este test usa **`rate_type=cripto`** (los demás usan CCL por defecto).

Casos obligatorios:
1. **Cuenta y operación:** cuenta `broker` "ZZ Broker" con `opening_balances: [{ currency: 'USD', amount: 1000 }]`; activo manual `ZZP1`; precio manual 150; compra `'2'` a 100 sin comisión. `GET /api/cartera/portfolio?base=USD&rate_type=cripto` → la fila de `ZZP1` tiene `value_base: 300`, `unrealized_pnl_base: 100` y `quantity: '2'`. `summary.cash.USD` incluye los 800 de la cuenta.
   - El test **no** compara `summary.total_value` contra un número fijo: otros archivos pueden tener cuentas broker con saldo en paralelo. Compara que `total_value === positions_value + cash_base` y que `weight` de la fila = `300 / total_value`.
2. **ARS sin cotización:** con `base=ARS&rate_type=cripto` y sin cotización Cripto cargada → la fila de `ZZP1` tiene `value_base: null` y `warnings` menciona "cotización".
3. **ARS con cotización:** `POST /api/accounts/fx-rates` `{ date: <hoy>, rate_type: 'cripto', ars_per_usd: 1000 }` → con `base=ARS&rate_type=cripto`, la fila de `ZZP1` tiene `value_base: 300000` y `summary.rate.ars_per_usd: 1000`. Borrar la cotización al final (`DELETE /api/accounts/fx-rates/:id`).
4. **Sin precio:** borrar el precio manual → la fila tiene `price_missing: true`, `value_base: 200` (a costo) y `warnings` menciona "a costo".

**Check:** `npm test` verde.
**Commit:** `test(cartera-c6): T3 tests HTTP del resumen`

---

## T4 · Frontend: celdas de métricas compartidas (`client/src/components/cartera/MetricCells.jsx`)
Componentes que usan **las dos tablas** (Resumen y Watchlists), así las métricas se ven igual en las dos:
- `MARKET_METRIC_HEADERS`: `['Upside', 'PE fwd', 'PEG', 'ROIC', 'Margen op.', 'FCF yield', 'Consenso']`.
- `MarketMetricsHeader()`: renderiza esos `<th>` (clases de encabezado de las tablas existentes de Cartera).
- `MarketMetricsCells({ fundamentals })`: los `<td>` en el mismo orden:
  - "Upside": `formatPct(upside * 100)` con `text-emerald-400` si > 0 y `text-rose-400` si < 0.
  - "PE fwd" y "PEG": `formatDecimal(valor, 1)`.
  - "ROIC", "Margen op." (`operating_margin`) y "FCF yield": `formatPct(valor * 100, { signed: false, decimals: 1 })`.
  - "Consenso": `<ConsensusBar recommendations={...} />`.
  - Sin `fundamentals`, todas las celdas muestran "—".
- `ConsensusBar({ recommendations })`: barra horizontal de 64 px × 6 px (`rounded-full overflow-hidden flex`) con 5 tramos proporcionales a `strong_buy`, `buy`, `hold`, `sell`, `strong_sell` (`bg-emerald-500`, `bg-emerald-300`, `bg-slate-400`, `bg-rose-300`, `bg-rose-500`). `title` = "Compra fuerte {a} · Compra {b} · Mantener {c} · Venta {d} · Venta fuerte {e}". Sin datos (o todo en 0): "—".
- `CallBadge({ myCall, suggestion })`: el call propio con `callLabel`/`callClass` (o "—") y, si hay `suggestion`, debajo "IA: {callLabel(suggested_call)}" en `text-[10px]` con `callClass` y `title` = `summary`.
- `PriceCell({ price })`: igual que la celda "Precio" de `CatalogView` (C2): precio, fuente y antigüedad, en ámbar si tiene más de 24 h.

Sin lógica de datos: solo presentación, con `formatPct`, `formatDecimal`, `formatMoney` y las etiquetas de `labels.js`.

**Check:** `npm run build` y lint OK.
**Commit:** `feat(cartera-c6): T4 celdas de métricas compartidas`

---

## T5 · Frontend: vista "Resumen" (`client/src/components/cartera/SummaryView.jsx`)
### 5.1 `client/src/services/api.js`: agregar al final
```js
// ---------------- Cartera: portfolio summary (C6) ----------------
export async function fetchCarteraPortfolio(params = {}) {
  const res = await fetch(`${API_BASE}/cartera/portfolio${buildQuery(params)}`);
  return res.json();
}
```

### 5.2 `SummaryView.jsx`
- Props: `reloadToken`. Estado: `base` (`'USD'` por defecto), datos y filtros. Carga `fetchCarteraPortfolio({ base })` al montar y cuando cambian `base` o `reloadToken`. Spinner `Loader2` en la primera carga.
- **Encabezado de la vista:** `SegmentedControl` USD / ARS. Debajo, en `text-xs text-slate-400`: "Cotización {rateTypeLabel(rate_type)}: {formatMoney(ars_per_usd, 'ARS')} por USD · {formatDate(date)}", o nada si no hay (el aviso va en `warnings`). `rateTypeLabel` viene de `components/accounts/labels.js` (C0).
- `warnings` en `WarningBox`.
- **Tarjetas** (grilla `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4`, tarjeta `bg-slate-900 border border-slate-800 rounded-2xl p-5`):
  1. "Valor total": `formatMoney(total_value, base)`; debajo, en `text-xs text-slate-500`: "Posiciones {formatMoney(positions_value, base)} · Cash {formatMoney(cash_base, base)}".
  2. "P&L no realizado": `formatMoney(unrealized_pnl, base)` con `amountColor` y, al lado, `formatPct(unrealized_return * 100)`. Debajo: "Sobre un costo de {formatMoney(cost, base)}".
  3. "Cash": `formatMoney(cash_base, base)`; debajo, los montos por moneda distintos de 0 (`formatMoney(cash.USD, 'USD')` · …) y "en cuentas Broker y Exchange".
  4. "Posiciones": `positions_count`; si `price_missing_count > 0`, debajo en ámbar "{n} a costo (sin precio)".
  - Si un valor es `null` (falta cotización): "—".
- **Filtros** de la tabla: select de clase ("Todas las clases" + `ASSET_CLASSES`) y de categoría ("Todas las categorías" + las categorías presentes en las filas).
- **Tabla de posiciones** (tarjeta con `overflow-x-auto`):
  - Columnas: (botón para expandir: `ChevronRight` / `ChevronDown`), "Activo" (`ticker` en negrita, `name` y `assetClassLabel(asset_class)` en `text-xs text-slate-500`, punto de color de la categoría si tiene), "% Total" (`formatPct(weight * 100, { signed: false, decimals: 1 })` más barrita de ancho proporcional `bg-emerald-500/60 h-1 rounded`), "% Plataforma" (en la fila agrupada muestra la plataforma o plataformas y en la subtabla expandida el peso relativo dentro de esa cuenta, ej. 100% en Binance o 50% en IBKR), "Valor" (`formatMoney(value_base, base)`; si `price_missing`, etiqueta "a costo" en ámbar), "P&L" (`formatMoney(unrealized_pnl_base, base)` con `amountColor` y `formatPct(unrealized_return * 100)` debajo), "Call" (`CallBadge`), `MarketMetricsHeader`/`MarketMetricsCells`, y "Lectura" (`my_thesis` cortado a 80 caracteres con "…", y el texto completo en `title`; "—" si no hay).
  - **Orden:** clic en el encabezado de "% Total", "% Plataforma", "Valor", "P&L", "Upside", "PE fwd", "ROIC" o "FCF yield" ordena por esa columna (descendente; segundo clic, ascendente; los `null` siempre al final). Por defecto, "% Total" descendente. El encabezado activo muestra `ChevronDown` o `ChevronRight` (ascendente).
  - **Fila expandida:** subtabla con las posiciones de `positions`: "Cuenta", "Cotización" (`ticker` · `currency`), "Cantidad" (`formatQuantity`), "PPP" (`formatMoney(avg_price, currency)`), "% en esta Cuenta" (`platform_weight`), "Costo", "Valor" y "P&L" en la moneda de la cotización (con `amountColor`), y "a costo" si `price_missing`.
  - **Vacío:** "Todavía no tenés posiciones. Cargalas en «Operaciones» o importalas de IBKR."
- Debajo de la tabla, si alguna fila tiene `llm_suggestion`: `LLM_DISCLAIMER` en `text-[10px] text-slate-500`.

### 5.3 `CarteraView.jsx`
- Agregar `{ value: 'summary', label: 'Resumen' }` como **primera** opción del `SegmentedControl` y hacerla la vista **por defecto**. Las demás quedan en este orden: Catálogo, Watchlists, Operaciones.
- Renderizar `<SummaryView reloadToken={reloadToken} />`.

**Checks:** `npm run build` y lint OK.
**Commit:** `feat(cartera-c6): T5 vista Resumen con tarjetas y tabla de posiciones`

---

## T6 · Frontend: métricas en Watchlists (`WatchlistsView.jsx`)
- Columnas nuevas, **después** de "Categoría": "Precio" (`PriceCell`) y, en lugar de la columna "Call" actual, "Call" con `CallBadge` (muestra también la sugerencia de la IA). A continuación, `MarketMetricsHeader`/`MarketMetricsCells`. Las columnas "Watchlists", "Nota" y la de quitar quedan al final, como estaban.
- Si alguna fila tiene `llm_suggestion`, `LLM_DISCLAIMER` debajo de la tabla.
- Nada más cambia (selector, botones, modales).

**Checks:** `npm run build` y lint OK.
**Commit:** `feat(cartera-c6): T6 watchlists con las mismas métricas`

---

## T7 · Documentación (`PROJECT_INDEX.md`)
- Árbol: `carteraPortfolio.js` (+ test), `routes/carteraPortfolio.js` (+ test), `cartera/MetricCells.jsx`, `cartera/SummaryView.jsx`.
- Sección 3: `GET /api/cartera/portfolio` con sus parámetros y la forma de `summary` y `rows`.
- Sección 4.A: la pestaña Cartera abre en "Resumen" (Resumen / Catálogo / Watchlists / Operaciones).
- Reglas: peso sobre posiciones + cash; cash = cuentas broker y exchange activas; consolidación con la cotización de referencia; posiciones sin precio a costo.
- Actualizar "Última actualización".

**Commit:** `docs(cartera-c6): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Con backup previo: `Copy-Item data\finanzas.db data\finanzas.pre-c6.db`.

- [ ] `npm test` → todo verde. `npm run build` OK. Lint sin errores nuevos.
- [ ] Abrir Cartera → arranca en "Resumen" con las 4 tarjetas y la tabla.
- [ ] Con 2 o 3 posiciones (de C3/C4): los pesos suman, junto con el cash, 100 % (con redondeo); el valor total coincide con posiciones + cash.
- [ ] El "Cash" coincide con la suma de los saldos de las cuentas Broker/Exchange en Cuentas.
- [ ] Expandir una fila muestra el detalle por cuenta; si el mismo activo está en dos cuentas, la fila suma las dos.
- [ ] Ordenar por Valor, P&L y ROIC funciona; los "—" quedan al final.
- [ ] Cambiar a ARS: con cotización CCL cargada se convierte; sin cotización aparecen "—" y el aviso.
- [ ] Una posición sin precio aparece "a costo" y la tarjeta "Posiciones" lo avisa.
- [ ] Watchlists: muestran precio, call (con IA) y las mismas métricas que la tabla de posiciones.
- [ ] El patrimonio de Cuentas y la franja del Dashboard siguen mostrando lo mismo que antes de la fase.
- [ ] El resto de la app sigue igual.
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c6.db`.

---

## Decisiones de diseño de esta fase (no estaban en el Paso 1)
| Tema | Decisión | Motivo |
|---|---|---|
| Peso de cada activo | Sobre **posiciones + cash** | El cash es parte de la cartera del broker (D4); así la suma de pesos más el peso del cash da 100 %. |
| Filas de la tabla | Una por **activo**, con detalle por cuenta al expandir | El borrador habla de "tabla de activos"; tener el mismo activo en dos cuentas no debería duplicar la fila. |
| Moneda | USD por defecto, con selector USD/ARS y la cotización de referencia de Cuentas | Mismo criterio que el patrimonio de Cuentas; la cartera de IBKR está en USD. |
| Gráficos | Ninguno en esta fase | El borrador pide tarjetas, tabla y watchlists; un gráfico sería alcance extra. |

## Qué queda para fases siguientes (no hacer acá)
- C7: calendario de earnings y reuniones de la Fed.
- C8: limpieza del módulo viejo.


---

## 📋 Plan de Ejecución por Bloques: Cartera C6 (Vistas, Resumen y Métricas)

- **Objetivo:** Implementar la vista principal "Resumen" (4 tarjetas consolidadas + tabla de posiciones con % Total Cartera y % Plataforma), el servicio de agregación pura en memoria, el endpoint HTTP correspondiente y las columnas de métricas de mercado en Watchlists.
- **Documento del Plan:** `docs/plan-cartera/C6_vistas.md`
- **Archivos Involucrados:**
  - `server/services/carteraPortfolio.js` (CREAR)
  - `server/services/carteraPortfolio.test.js` (CREAR)
  - `server/routes/carteraPortfolio.js` (CREAR)
  - `server/routes/carteraPortfolio.test.js` (CREAR)
  - `server/index.js` (MODIFICAR)
  - `client/src/services/api.js` (MODIFICAR)
  - `client/src/components/cartera/MetricCells.jsx` (CREAR)
  - `client/src/components/cartera/SummaryView.jsx` (CREAR)
  - `client/src/components/cartera/CarteraView.jsx` (MODIFICAR)
  - `client/src/components/cartera/WatchlistsView.jsx` (MODIFICAR)
  - `PROJECT_INDEX.md` (MODIFICAR)
  - `.MEMORY/active_tasks.md` (MODIFICAR)

### Bloques Cohesivos de Implementación (1 solo Ejecutor con Prompt Cache)
| Bloque | Capa / Alcance | Archivos a Modificar | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | Backend Core, Agregación y Tests HTTP (T1 + T2 + T3) | `server/services/carteraPortfolio.js`, `server/services/carteraPortfolio.test.js`, `server/routes/carteraPortfolio.js`, `server/routes/carteraPortfolio.test.js`, `server/index.js` | `npm test` | `feat(cartera-c6): B1 agregacion y endpoint de cartera con tests` |
| **B2** | Frontend: Métricas Compartidas, Resumen y Watchlists (T4 + T5 + T6) | `client/src/services/api.js`, `client/src/components/cartera/MetricCells.jsx`, `client/src/components/cartera/SummaryView.jsx`, `client/src/components/cartera/CarteraView.jsx`, `client/src/components/cartera/WatchlistsView.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): B2 vistas de resumen, tabla de posiciones y watchlists` |
| **B3** | Cierre, Documentación y Suite Completa (T7) | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): B3 actualizar PROJECT_INDEX y cierre de fase` |

### Decisiones y Casos Borde Acordados
1. **Pureza de Agregación e Invariantes de Datos:**
   - Cero persistencia de saldos, tenencias o pesos en base de datos. `aggregatePortfolio()` corre on-the-fly al recibir la petición.
   - Cantidades operadas exclusivamente con strings y `dec` (`server/utils/decimal.js`).
   - Moneda base configurable (`base='USD'` o `'ARS'`). Si falta cotización de referencia (CCL o Cripto), los totales y pesos quedan en `null` y se genera warning descriptivo sin romper la respuesta.
   - Posiciones sin precio de mercado se valúan a costo base (`cost_basis`) con flag `price_missing: true` y aviso explícito.
2. **Cálculo de Pesos y Liquidez:**
   - `% Total Cartera` se calcula sobre `posiciones + cash` consolidado (`total_value`). La suma de activos más cash da 100%.
   - Cash proviene exclusivamente de cuentas activas de tipo `broker` y `exchange`.
   - `% Plataforma`: En la fila agrupada principal se indica el broker o exchange donde reside el activo. En la subtabla expandida se desagrega cada cuenta y su peso relativo dentro de esa plataforma (`platform_weight`).
3. **Frontend y Componentes Reutilizables:**
   - `MetricCells.jsx` centraliza `MarketMetricsHeader`, `MarketMetricsCells`, `ConsensusBar`, `CallBadge` y `PriceCell`, reutilizados tanto en `SummaryView.jsx` como en `WatchlistsView.jsx`.
   - `SummaryView.jsx` incluye 4 tarjetas de KPI, filtros por clase y categoría, ordenamiento interactivo por columnas clave (`% Total`, `Valor`, `P&L`, `Upside`, `PE fwd`, `ROIC`, `FCF yield`), subtabla expandible y disclaimer paramétrico si hay llamadas de IA.
   - `CarteraView.jsx` establece "Resumen" como vista por defecto en el selector inicial.

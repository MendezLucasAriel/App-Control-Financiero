# C2 · Tarea T11: Columnas de mercado y señal DCF en `CatalogView.jsx` y `reloadToken` en `WatchlistsView.jsx`

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T11 columnas de mercado en Catálogo`

---

## 1. Prerrequisitos
- [ ] Tarea T10 commiteada (`feat(cartera-c2): T10 refresco al abrir, estado y botón Actualizar`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `client/src/components/cartera/CatalogView.jsx` | MODIFICAR | Imports (`L9-L21`), `loadData` (`L39-L72`), `thead` y filas (`L183-L270`) |
| `client/src/components/cartera/WatchlistsView.jsx` | MODIFICAR | Prop `reloadToken` (`L24`, `L78-L81`) |

---

## 3. Instrucciones detalladas

### 3.1 Modificar `client/src/components/cartera/CatalogView.jsx`
En [`client/src/components/cartera/CatalogView.jsx`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/cartera/CatalogView.jsx):
1. Importar desde `../../utils/format`:
   ```js
   import { formatMoney, formatPct, formatDecimal } from '../../utils/format';
   ```
2. Importar desde `./labels`:
   ```js
   import {
     ASSET_CLASSES,
     DEFAULT_CATEGORY_COLOR,
     PRICE_SOURCE_LABELS,
     STALE_PRICE_MS,
     VALUATION_SIGNAL_LABELS,
     assetClassLabel,
     callLabel,
     callClass,
     ageLabel,
     valuationSignalClass
   } from './labels';
   ```
3. Aceptar la prop `{ reloadToken = 0 }` en `export default function CatalogView({ reloadToken = 0 })` (`L21`) y sumarla a las dependencias del `useEffect` que ejecuta `loadData()` (`L70-L72`):
   ```jsx
   useEffect(() => {
     loadData();
   }, [loadData, reloadToken]);
   ```
4. En la tabla (`L184-L265`):
   - Agregar en `<thead>` **después** de `"Clase"`: `"Precio"` y `"Upside"`.
   - Agregar en `<thead>` **después** de `"Call"`: `"Señal DCF"`, `"PE fwd"`, `"ROIC"` y `"FCF yield"`.
   - En cada fila (`<tbody>`):
     - **Celda `"Precio"`** (después de `"Clase"`):
       - Si `asset.price`: `formatMoney(asset.price.price, asset.price.currency, { maxDecimals: asset.price.price < 1 ? 6 : 2 })` y debajo, en `text-[10px]`, `${PRICE_SOURCE_LABELS[asset.price.source] || asset.price.source}, ${ageLabel(asset.price.fetched_at)}`. Si `Date.now() - new Date(asset.price.fetched_at.includes('T') ? asset.price.fetched_at : asset.price.fetched_at.replace(' ', 'T') + 'Z').getTime() > STALE_PRICE_MS`, ese subtexto va en `text-amber-300`; si no, en `text-slate-500`.
       - Si no hay `asset.price`: `'—'`.
     - **Celda `"Upside"`** (después de `"Precio"`):
       - Si `asset.fundamentals?.upside !== null && asset.fundamentals?.upside !== undefined`: `formatPct(asset.fundamentals.upside * 100)` con clase `text-emerald-400` si `> 0`, `text-rose-400` si `< 0`, o `text-slate-300` si `=== 0`.
       - Si no: `'—'`.
     - **Celda `"Señal DCF"`** (después de `"Call"`):
       - Si `asset.fundamentals?.valuation`: mostrar `VALUATION_SIGNAL_LABELS[asset.fundamentals.valuation.signal] || asset.fundamentals.valuation.signal` con `valuationSignalClass(asset.fundamentals.valuation.signal)` y debajo en `text-[10px] text-slate-500` el Valor Justo Ponderado: `VJ: ${formatMoney(asset.fundamentals.valuation.blended_fair_value, asset.fundamentals.target_currency || 'USD')}`.
       - Si no: `'—'`.
     - **Celda `"PE fwd"`**: `formatDecimal(asset.fundamentals?.pe_forward, 1)`.
     - **Celda `"ROIC"`**: `asset.fundamentals?.roic !== null && asset.fundamentals?.roic !== undefined ? formatPct(asset.fundamentals.roic * 100, { signed: false, decimals: 1 }) : '—'`.
     - **Celda `"FCF yield"`**: `asset.fundamentals?.fcf_yield !== null && asset.fundamentals?.fcf_yield !== undefined ? formatPct(asset.fundamentals.fcf_yield * 100, { signed: false, decimals: 1 }) : '—'`.

### 3.2 Modificar `client/src/components/cartera/WatchlistsView.jsx`
En [`client/src/components/cartera/WatchlistsView.jsx`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/cartera/WatchlistsView.jsx#L24-L81):
- Aceptar la prop `{ reloadToken = 0 }` en `export default function WatchlistsView({ reloadToken = 0 })` (`L24`) y sumarla a las dependencias del `useEffect` que ejecuta `loadData(selectedWatchlistId)` (`L78-L80`):
  ```jsx
  useEffect(() => {
    loadData(selectedWatchlistId);
  }, [selectedWatchlistId, loadData, reloadToken]);
  ```
- **No** agregar columnas de métricas en `WatchlistsView.jsx` en esta fase (eso corresponde a la Fase C6).

---

## 4. Checks de verificación
```powershell
npm run build ; if ($?) { npm --prefix client run lint }
# Build y lint sin errores nuevos.
```

---

## 5. Commit
```powershell
git add client/src/components/cartera/CatalogView.jsx client/src/components/cartera/WatchlistsView.jsx
git commit -m "feat(cartera-c2): T11 columnas de mercado en Catálogo"
```

---

## 6. Hand-off Prompt para T12
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T11 ya está finalizada y commiteada con `feat(cartera-c2): T11 columnas de mercado en Catálogo`.

Ahora implementá la tarea T12 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T12_modal_activo_datos_mercado.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T13.
```

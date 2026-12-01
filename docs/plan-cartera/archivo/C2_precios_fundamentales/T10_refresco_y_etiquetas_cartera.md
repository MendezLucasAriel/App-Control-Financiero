# C2 · Tarea T10: Etiquetas de fuentes/antigüedad y barra de refresco en `CarteraView.jsx` (`labels.js` y `CarteraView.jsx`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T10 refresco al abrir, estado y botón Actualizar`

---

## 1. Prerrequisitos
- [ ] Tarea T9 commiteada (`feat(cartera-c2): T9 cliente API de mercado y formatDecimal`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `client/src/components/cartera/labels.js` | MODIFICAR | Al final del archivo (`L34-L35`) |
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR | Todo el archivo (`L1-L43`) |

---

## 3. Instrucciones detalladas

### 3.1 Modificar `client/src/components/cartera/labels.js`
Agregar al final de [`client/src/components/cartera/labels.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/cartera/labels.js#L34-L35) **exactamente**:

```js
export const PRICE_SOURCE_LABELS = { finnhub: 'Finnhub', alphavantage: 'Alpha Vantage', manual: 'Manual' };

// "hace 5 min" style age from an ISO or SQLite UTC datetime.
export function ageLabel(value, now = Date.now()) {
  if (!value) return '—';
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '—';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

export const STALE_PRICE_MS = 24 * 60 * 60 * 1000;

export const VALUATION_SIGNAL_LABELS = {
  'STRONG BUY': 'COMPRA FUERTE',
  BUY: 'COMPRA',
  HOLD: 'MANTENER',
  'REDUCE / TRIM': 'REDUCIR',
  SELL: 'VENTA'
};

export function valuationSignalClass(signal) {
  if (signal === 'STRONG BUY' || signal === 'BUY') return 'text-emerald-400';
  if (signal === 'HOLD') return 'text-sky-400';
  if (signal === 'REDUCE / TRIM') return 'text-amber-400';
  if (signal === 'SELL') return 'text-rose-400';
  return 'text-slate-500';
}
```

### 3.2 Modificar `client/src/components/cartera/CarteraView.jsx`
Reemplazar [`client/src/components/cartera/CarteraView.jsx`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/cartera/CarteraView.jsx#L1-L43) con **exactamente**:
- Estado `reloadToken` (número) pasado a `CatalogView` y `WatchlistsView`.
- Al montar: llama a `refreshCarteraMarket({})`. Al terminar incrementa `reloadToken`. Si `fundamentals_started === true` (o `status.running === true`), consulta `fetchCarteraRefreshStatus()` cada 5 segundos hasta que `running === false` (máximo 5 minutos; limpia el intervalo al desmontar) y vuelve a incrementar `reloadToken`.
- Botón **"Actualizar"** (`secondaryButtonClass`, ícono `RotateCcw` / `Loader2` con `animate-spin` mientras corre): llama a `refreshCarteraMarket({ force: true })`.
- Línea de estado debajo del encabezado (`text-xs text-slate-400`) mostrando si la rotación está corriendo y el presupuesto de Alpha Vantage (`"Alpha Vantage: {alphavantage_calls_24h} de {alphavantage_budget} consultas usadas en las últimas 24 h."`).
- `warnings` acumulados sin duplicados en `WarningBox`.

```jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Layers, RotateCcw, Loader2 } from 'lucide-react';
import { SegmentedControl, WarningBox, secondaryButtonClass } from '../common/ui';
import { refreshCarteraMarket, fetchCarteraRefreshStatus } from '../../services/api';
import CatalogView from './CatalogView';
import WatchlistsView from './WatchlistsView';

const POLL_INTERVAL_MS = 5000;
const MAX_POLL_DURATION_MS = 5 * 60 * 1000;

export default function CarteraView() {
  const [view, setView] = useState('catalog');
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const pollRef = useRef(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const mergeWarnings = useCallback((newList = []) => {
    if (!Array.isArray(newList) || newList.length === 0) return;
    setWarnings((prev) => Array.from(new Set([...prev, ...newList])));
  }, []);

  const startPollingStatus = useCallback(() => {
    stopPolling();
    const startedAt = Date.now();
    pollRef.current = setInterval(async () => {
      if (Date.now() - startedAt > MAX_POLL_DURATION_MS) {
        stopPolling();
        return;
      }
      try {
        const res = await fetchCarteraRefreshStatus();
        if (res?.success && res.data) {
          setStatus(res.data);
          if (!res.data.running) {
            stopPolling();
            mergeWarnings(res.data.warnings);
            setReloadToken((t) => t + 1);
          }
        }
      } catch {
        // Ignore transient polling errors
      }
    }, POLL_INTERVAL_MS);
  }, [stopPolling, mergeWarnings]);

  const runRefresh = useCallback(async ({ force = false } = {}) => {
    setRefreshing(true);
    if (force) setWarnings([]);
    try {
      const res = await refreshCarteraMarket({ force });
      if (res?.success && res.data) {
        setStatus(res.data.status || null);
        mergeWarnings(res.warnings);
        setReloadToken((t) => t + 1);
        if (res.data.fundamentals_started || res.data.status?.running) {
          startPollingStatus();
        }
      }
    } catch {
      // Handled silently if backend is unreachable
    } finally {
      setRefreshing(false);
    }
  }, [mergeWarnings, startPollingStatus]);

  useEffect(() => {
    runRefresh({ force: false });
    return () => stopPolling();
  }, [runRefresh, stopPolling]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <Layers className="w-6 h-6 text-emerald-400" />
              Cartera
            </h1>
            <span className="text-xs bg-slate-800 text-slate-400 px-2.5 py-1 rounded-full border border-slate-700/50">
              Foto al día de hoy
            </span>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Tus activos registrados y tus watchlists.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => runRefresh({ force: true })}
            disabled={refreshing}
            className={`${secondaryButtonClass} flex items-center gap-2`}
          >
            {refreshing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RotateCcw className="w-4 h-4" />
            )}
            Actualizar
          </button>

          <SegmentedControl
            value={view}
            onChange={setView}
            options={[
              { value: 'catalog', label: 'Catálogo' },
              { value: 'watchlists', label: 'Watchlists' }
            ]}
          />
        </div>
      </div>

      {status && (
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
          {status.running && (
            <span className="flex items-center gap-1.5 text-emerald-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Actualizando fundamentales en segundo plano…
            </span>
          )}
          <span>
            Alpha Vantage: {status.alphavantage_calls_24h} de {status.alphavantage_budget} consultas usadas en las últimas 24 h.
          </span>
        </div>
      )}

      <WarningBox warnings={warnings} />

      {view === 'catalog' && <CatalogView reloadToken={reloadToken} />}
      {view === 'watchlists' && <WatchlistsView reloadToken={reloadToken} />}
    </div>
  );
}
```

---

## 4. Checks de verificación
```powershell
npm run build ; if ($?) { npm --prefix client run lint }
# Build y lint sin errores nuevos.
```

---

## 5. Commit
```powershell
git add client/src/components/cartera/labels.js client/src/components/cartera/CarteraView.jsx
git commit -m "feat(cartera-c2): T10 refresco al abrir, estado y botón Actualizar"
```

---

## 6. Hand-off Prompt para T11
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T10 ya está finalizada y commiteada con `feat(cartera-c2): T10 refresco al abrir, estado y botón Actualizar`.

Ahora implementá la tarea T11 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T11_columnas_mercado_catalogo.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T12.
```

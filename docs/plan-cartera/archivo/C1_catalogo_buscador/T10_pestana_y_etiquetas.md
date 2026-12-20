# C1 · Tarea T10: Pestaña Cartera, etiquetas y vista contenedora

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T10 pestaña Cartera`

---

## 1. Prerrequisitos
- [ ] Tarea T9 commiteada (`feat(cartera-c1): T9 funciones de API del frontend`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/components/cartera/labels.js` | CREAR |
| `client/src/components/cartera/CarteraView.jsx` | CREAR |
| `client/src/components/cartera/CatalogView.jsx` | CREAR (stub inicial para que compile) |
| `client/src/components/cartera/WatchlistsView.jsx` | CREAR (stub inicial para que compile) |
| `client/src/utils/viewModes.js` | MODIFICAR (agregar `'cartera'`) |
| `client/src/components/Header.jsx` | MODIFICAR (botón de Cartera en barra de navegación) |
| `client/src/App.jsx` | MODIFICAR (render de la vista `CarteraView`) |

---

## 3. Instrucciones detalladas

### 10.1 Crear `client/src/components/cartera/labels.js`
```js
export const CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT'];

export const ASSET_CLASSES = [
  { value: 'stock', label: 'Acción' },
  { value: 'etf', label: 'ETF' },
  { value: 'crypto', label: 'Cripto' },
  { value: 'cedear', label: 'CEDEAR' },
  { value: 'bond', label: 'Bono' },
  { value: 'fund', label: 'Fondo' },
  { value: 'other', label: 'Otro' }
];
export const assetClassLabel = (v) => ASSET_CLASSES.find((x) => x.value === v)?.label || v;

export const CALLS = [
  { value: 'BUY', label: 'BUY', className: 'text-emerald-400' },
  { value: 'HOLD', label: 'HOLD', className: 'text-slate-300' },
  { value: 'HOLD_ROTATE', label: 'HOLD → ROTAR', className: 'text-amber-300' },
  { value: 'SELL', label: 'SELL', className: 'text-rose-400' }
];
export const callLabel = (v) => CALLS.find((x) => x.value === v)?.label || '—';
export const callClass = (v) => CALLS.find((x) => x.value === v)?.className || 'text-slate-500';

export const DEFAULT_CATEGORY_COLOR = '#6366f1';
```

### 10.2 Stubs iniciales de vistas
Crear temporalmente `CatalogView.jsx` y `WatchlistsView.jsx` dentro de `client/src/components/cartera/` para que `CarteraView.jsx` compile sin errores:
- `CatalogView.jsx`: `export default function CatalogView() { return <div>Catálogo</div>; }`
- `WatchlistsView.jsx`: `export default function WatchlistsView() { return <div>Watchlists</div>; }`

### 10.3 Crear `client/src/components/cartera/CarteraView.jsx`
```jsx
import React, { useState } from 'react';
import { Layers } from 'lucide-react';
import { SegmentedControl } from '../common/ui';
import CatalogView from './CatalogView';
import WatchlistsView from './WatchlistsView';

export default function CarteraView() {
  const [view, setView] = useState('catalog');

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

        <SegmentedControl
          value={view}
          onChange={setView}
          options={[
            { value: 'catalog', label: 'Catálogo' },
            { value: 'watchlists', label: 'Watchlists' }
          ]}
        />
      </div>

      {view === 'catalog' && <CatalogView />}
      {view === 'watchlists' && <WatchlistsView />}
    </div>
  );
}
```

### 10.4 Navegación y Header
1. **`client/src/utils/viewModes.js`:**
   - En `VIEW_PROFILES.pro.tabs`: agregar `'cartera'` **inmediatamente después** de `'investments'`.
   - En `ALL_NAV_TABS`: agregar `{ id: 'cartera', label: 'Cartera', required: false }` **después** de la entrada de `'investments'`.
2. **`client/src/components/Header.jsx`:**
   - Agregar `Layers` al import de `lucide-react` si no está.
   - Después del botón de `'investments'`, agregar el botón para `'cartera'` usando `isTabVisible('cartera')`, `onTabChange('cartera')`, `activeTab === 'cartera'`, ícono `<Layers className="w-3.5 h-3.5 text-emerald-300" />` y texto `Cartera`.
3. **`client/src/App.jsx`:**
   - Importar `import CarteraView from './components/cartera/CarteraView';`
   - Debajo del bloque `{activeTab === 'investments' && ( ... )}`, agregar:
     ```jsx
     {activeTab === 'cartera' && (
       <CarteraView />
     )}
     ```

---

## 4. Checks de verificación

```powershell
npm run build
npm --prefix client run lint
```
*(Al correr `npm run dev` en modo Pro, debe aparecer la pestaña Cartera y abrir con el selector Catálogo/Watchlists).*

---

## 5. Commit
```bash
git add client/src/components/cartera/ client/src/utils/viewModes.js client/src/components/Header.jsx client/src/App.jsx
git commit -m "feat(cartera-c1): T10 pestaña Cartera"
```

---

## 6. Hand-off Prompt para T11
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T10 ya está finalizada y commiteada con `feat(cartera-c1): T10 pestaña Cartera`.

Ahora implementá la tarea T11 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T11_vista_catalogo_modales.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T12.
```

# C0 · Tarea T6: Primitivas de UI y etiquetas de Cuentas fuera de `investments/`

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `feat(cartera-c0): T6 ui común y etiquetas de cuentas`

---

## 1. Prerrequisitos
- [ ] Tarea T5 commiteada (`feat(cartera-c0): T5 exclusión tolerante de rentas en el ledger`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/components/common/ui.jsx` | MOVER (con `git mv` desde `components/investments/ui.jsx`) |
| `client/src/components/investments/ui.jsx` | CREAR de nuevo (re-export de 2 líneas) |
| `client/src/components/accounts/labels.js` | CREAR (mover constantes de cuentas) |
| `client/src/components/investments/labels.js` | MODIFICAR (re-exportar constantes movidas) |

---

## 3. Instrucciones detalladas

### 6.1 Mover `ui.jsx` a `common/ui.jsx`
1. Mover el archivo con `git mv` para preservar historial:
```bash
git mv client/src/components/investments/ui.jsx client/src/components/common/ui.jsx
```
*(No modificar su contenido interno: solo importa `react` y `lucide-react`).*

2. Recrear [`client/src/components/investments/ui.jsx`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/investments/ui.jsx) con **exactamente**:
```js
// Moved to components/common/ui.jsx (C0). Kept so the legacy module works until C8.
export * from '../common/ui';
```

### 6.2 Crear `client/src/components/accounts/labels.js`
Crear [`client/src/components/accounts/labels.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/accounts/labels.js) y **mover** a él, **sin cambiar ni una línea**, el bloque inicial de [`client/src/components/investments/labels.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/investments/labels.js), desde la primera línea (`import { Landmark, Wallet, BarChart3, Layers, DollarSign } from 'lucide-react';`) hasta `export const todayISO = () => new Date().toISOString().slice(0, 10);` inclusive.  
Contiene: `CURRENCIES`, `ACCOUNT_TYPES`, `accountTypeLabel`, `accountTypeIcon`, `RATE_TYPES`, `CONSOLIDATION_RATE_TYPES`, `rateTypeLabel`, `MOVEMENT_KIND_LABELS` y `todayISO`.

### 6.3 Modificar `client/src/components/investments/labels.js`
1. Borrar el bloque movido a `accounts/labels.js`.
2. Al inicio del archivo, agregar **exactamente**:
```js
// Account labels moved to components/accounts/labels.js (C0). Re-exported until the legacy module is removed (C8).
export {
  CURRENCIES, ACCOUNT_TYPES, accountTypeLabel, accountTypeIcon,
  RATE_TYPES, CONSOLIDATION_RATE_TYPES, rateTypeLabel, MOVEMENT_KIND_LABELS, todayISO
} from '../accounts/labels';

```
*(El resto de constantes de inversiones: `ASSET_TYPES`, `YIELD_TYPES`, etc. quedan intactas).*

---

## 4. Checks de verificación

Ejecutar en PowerShell:
1. `npm run build`  
   *(El bundle de Vite debe compilar sin ningún error).*
2. `npm --prefix client run lint`  
   *(Sin errores de lint).*

---

## 5. Commit
```bash
git add client/src/components/common/ui.jsx client/src/components/investments/ui.jsx client/src/components/accounts/labels.js client/src/components/investments/labels.js
git commit -m "feat(cartera-c0): T6 ui común y etiquetas de cuentas"
```

---

## 6. Hand-off Prompt para el siguiente paso (T7)
*(El implementador debe copiar y pegar este prompt para continuar con la tarea siguiente):*

```text
Continuamos con la fase C0 de Cartera (Desacople de Cuentas).
La tarea T6 ya está finalizada y commiteada con `feat(cartera-c0): T6 ui común y etiquetas de cuentas`.

Ahora implementá la tarea T7 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C0_desacople_cuentas/T7_mover_componentes.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T8.
```

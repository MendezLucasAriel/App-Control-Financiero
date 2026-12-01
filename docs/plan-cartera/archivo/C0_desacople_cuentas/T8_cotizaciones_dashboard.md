# C0 · Tarea T8: Cotizaciones desde Cuentas y enlace del Dashboard

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `feat(cartera-c0): T8 cotizaciones en Cuentas y enlace desde el Dashboard`

---

## 1. Prerrequisitos
- [ ] Tarea T7 commiteada (`feat(cartera-c0): T7 mover componentes de cuentas a components/accounts`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/components/AccountsView.jsx` | MODIFICAR (agregar botón y modal de cotizaciones) |
| `client/src/components/DashboardView.jsx` | MODIFICAR (enlace de patrimonio hacia Cuentas) |

---

## 3. Instrucciones detalladas

### 8.1 Modificar `client/src/components/AccountsView.jsx`
1. En el import de `lucide-react`, agregar `DollarSign` al final de la lista de íconos:
```js
import { Loader2, Plus, ArrowRight, RotateCcw, Edit3, Tags, Landmark, Info, Layers, Check, DollarSign } from 'lucide-react';
```
2. Debajo del import de `PaymentMethodMappingModal`, agregar:
```js
import FxRateModal from './accounts/modals/FxRateModal';
```
3. Debajo de `const [isPaymentMethodModalOpen, setIsPaymentMethodModalOpen] = useState(false);`, agregar:
```js
  const [isFxRateModalOpen, setIsFxRateModalOpen] = useState(false);
```
4. En la botonera de acciones, **inmediatamente después** del botón "Vincular medios de pago" y **antes** del bloque condicional del botón de organizar cuentas (`{activeAccounts.length > 1 && ...}`), agregar **exactamente**:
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
5. Después del bloque `{isPaymentMethodModalOpen && ( ... )}`, agregar **exactamente**:
```jsx
      {isFxRateModalOpen && (
        <FxRateModal
          defaultRateType="ccl"
          onClose={() => setIsFxRateModalOpen(false)}
          onSaved={handleSaved}
        />
      )}
```

### 8.2 Modificar `client/src/components/DashboardView.jsx`
En la línea donde se renderiza `NetWorthStrip`, cambiar el target de navegación de `'investments'` a `'accounts'`:
```jsx
      <NetWorthStrip refreshKey={refreshKey} onNavigate={() => onNavigateToTab('accounts')} />
```

---

## 4. Checks de verificación

Ejecutar en PowerShell:
1. `npm run build` y `npm --prefix client run lint`  
   *(Deben compilar sin errores ni advertencias nuevas).*
2. Verificación en navegador (`npm run dev`):
   - En **Cuentas**: hacer clic en el nuevo botón **"Cargar cotización"** $\rightarrow$ se abre el modal de cotización correctamente.
   - En **Dashboard**: hacer clic en "Ver detalle" en la franja de patrimonio $\rightarrow$ navega directamente a la pestaña **Cuentas**.

---

## 5. Commit
```bash
git add client/src/components/AccountsView.jsx client/src/components/DashboardView.jsx
git commit -m "feat(cartera-c0): T8 cotizaciones en Cuentas y enlace desde el Dashboard"
```

---

## 6. Hand-off Prompt para el siguiente paso (T9)
*(El implementador debe copiar y pegar este prompt para continuar con la tarea siguiente):*

```text
Continuamos con la fase C0 de Cartera (Desacople de Cuentas).
La tarea T8 ya está finalizada y commiteada con `feat(cartera-c0): T8 cotizaciones en Cuentas y enlace desde el Dashboard`.

Ahora implementá la tarea T9 (cierre y documentación de fase) siguiendo al pie de la letra el archivo:
docs/plan-cartera/C0_desacople_cuentas/T9_documentacion.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks finales y hacer el commit indicado. Al terminar, entregá el Reporte Final de la fase.
```

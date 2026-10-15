# C0 · Tarea T7: Mover componentes y modales de Cuentas a `components/accounts/`

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `feat(cartera-c0): T7 mover componentes de cuentas a components/accounts`

---

## 1. Prerrequisitos
- [ ] Tarea T6 commiteada (`feat(cartera-c0): T6 ui común y etiquetas de cuentas`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
- **Movidos:**
  - `client/src/components/accounts/AccountCard.jsx`
  - `client/src/components/accounts/AccountSelect.jsx`
  - `client/src/components/accounts/NetWorthStrip.jsx`
  - `client/src/components/accounts/UsdAveragePanel.jsx`
  - `client/src/components/accounts/modals/AccountModal.jsx`
  - `client/src/components/accounts/modals/AdjustmentModal.jsx`
  - `client/src/components/accounts/modals/TransferModal.jsx`
  - `client/src/components/accounts/modals/ConversionModal.jsx`
  - `client/src/components/accounts/modals/FxRateModal.jsx`
  - `client/src/components/accounts/modals/PaymentMethodMappingModal.jsx`
- **Consumidores con imports actualizados:**
  - `client/src/components/AccountsView.jsx`
  - `client/src/components/AccountsHistory.jsx`
  - `client/src/components/DashboardView.jsx`
  - `client/src/components/FixedExpensesView.jsx`
  - `client/src/components/QuickExpenseModal.jsx`
  - `client/src/components/SmartUploadModal.jsx`
  - `client/src/components/investments/NetWorthPanel.jsx`
  - `client/src/components/investments/OperationsHistory.jsx`

---

## 3. Instrucciones detalladas

### 7.1 Mover los archivos con `git mv`
Ejecutar en la terminal:
```bash
git mv client/src/components/investments/AccountCard.jsx client/src/components/accounts/AccountCard.jsx
git mv client/src/components/investments/AccountSelect.jsx client/src/components/accounts/AccountSelect.jsx
git mv client/src/components/investments/NetWorthStrip.jsx client/src/components/accounts/NetWorthStrip.jsx
git mv client/src/components/investments/UsdAveragePanel.jsx client/src/components/accounts/UsdAveragePanel.jsx

git mv client/src/components/investments/modals/AccountModal.jsx client/src/components/accounts/modals/AccountModal.jsx
git mv client/src/components/investments/modals/AdjustmentModal.jsx client/src/components/accounts/modals/AdjustmentModal.jsx
git mv client/src/components/investments/modals/TransferModal.jsx client/src/components/accounts/modals/TransferModal.jsx
git mv client/src/components/investments/modals/ConversionModal.jsx client/src/components/accounts/modals/ConversionModal.jsx
git mv client/src/components/investments/modals/FxRateModal.jsx client/src/components/accounts/modals/FxRateModal.jsx
git mv client/src/components/investments/modals/PaymentMethodMappingModal.jsx client/src/components/accounts/modals/PaymentMethodMappingModal.jsx
```

### 7.2 Ajustar imports dentro de los archivos movidos
*(Solo cambia la ruta hacia `ui`, los demás imports quedan a la misma profundidad):*
- En `AccountCard.jsx`, `NetWorthStrip.jsx`, `UsdAveragePanel.jsx`:
  - Cambiar `from './ui'` por `from '../common/ui'`
- En los 6 modales movidos (`AccountModal`, `AdjustmentModal`, `TransferModal`, `ConversionModal`, `FxRateModal`, `PaymentMethodMappingModal`):
  - Cambiar `from '../ui'` por `from '../../common/ui'`
- En `AccountSelect.jsx`: no requiere cambios.

### 7.3 Actualizar consumidores
Actualizar las rutas de importación en los siguientes archivos:

1. **`client/src/components/AccountsView.jsx`:**
   - `'./investments/ui'` $\rightarrow$ `'./common/ui'`
   - `'./investments/AccountCard'` $\rightarrow$ `'./accounts/AccountCard'`
   - `'./investments/modals/<X>'` (5 modales) $\rightarrow$ `'./accounts/modals/<X>'`
2. **`client/src/components/AccountsHistory.jsx`:**
   - `'./investments/labels'` $\rightarrow$ `'./accounts/labels'`
   - `'./investments/ui'` $\rightarrow$ `'./common/ui'`
   - `'./investments/UsdAveragePanel'` $\rightarrow$ `'./accounts/UsdAveragePanel'`
3. **`client/src/components/DashboardView.jsx`:**
   - `'./investments/NetWorthStrip'` $\rightarrow$ `'./accounts/NetWorthStrip'`
4. **`client/src/components/FixedExpensesView.jsx`:**
   - `'./investments/AccountSelect'` $\rightarrow$ `'./accounts/AccountSelect'`
   - `'./investments/ui'` $\rightarrow$ `'./common/ui'`
5. **`client/src/components/QuickExpenseModal.jsx` y `SmartUploadModal.jsx`:**
   - `'./investments/AccountSelect'` $\rightarrow$ `'./accounts/AccountSelect'`
6. **`client/src/components/investments/NetWorthPanel.jsx`:**
   - `'./AccountCard'` $\rightarrow$ `'../accounts/AccountCard'`
   - `'./modals/<X>'` (6 modales) $\rightarrow$ `'../accounts/modals/<X>'`
7. **`client/src/components/investments/OperationsHistory.jsx`:**
   - `'./UsdAveragePanel'` $\rightarrow$ `'../accounts/UsdAveragePanel'`

---

## 4. Checks de verificación

Ejecutar en PowerShell:
1. `npm run build` y `npm --prefix client run lint`.
2. Confirmar que fuera de `components/investments/`, solo `App.jsx` y `services/api.js` contengan la palabra `investments/`:
   ```powershell
   Get-ChildItem client/src -Recurse -Include *.js,*.jsx | Where-Object { $_.FullName -notmatch '\\components\\investments\\' } | Select-String "investments/"
   ```
3. Confirmar que dentro de `accounts/` y `common/` no haya quedado ningún import apuntando a `investments`:
   ```powershell
   Get-ChildItem client/src/components/accounts,client/src/components/common -Recurse | Select-String "investments"
   ```
   *(No debe devolver nada).*

---

## 5. Commit
```bash
git add client/src/components/accounts/ client/src/components/AccountsView.jsx client/src/components/AccountsHistory.jsx client/src/components/DashboardView.jsx client/src/components/FixedExpensesView.jsx client/src/components/QuickExpenseModal.jsx client/src/components/SmartUploadModal.jsx client/src/components/investments/NetWorthPanel.jsx client/src/components/investments/OperationsHistory.jsx
git commit -m "feat(cartera-c0): T7 mover componentes de cuentas a components/accounts"
```

---

## 6. Hand-off Prompt para el siguiente paso (T8)
*(El implementador debe copiar y pegar este prompt para continuar con la tarea siguiente):*

```text
Continuamos con la fase C0 de Cartera (Desacople de Cuentas).
La tarea T7 ya está finalizada y commiteada con `feat(cartera-c0): T7 mover componentes de cuentas a components/accounts`.

Ahora implementá la tarea T8 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C0_desacople_cuentas/T8_cotizaciones_dashboard.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T9.
```

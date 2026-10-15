# C0 · Tarea T1: Aplicar cambios a `AGENTS.md`

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `docs(cartera-c0): T1 aplicar cambios a AGENTS.md`

---

## 1. Prerrequisitos
- [ ] Rama actual: `feat/cartera-c0-desacople-cuentas` (creada a partir de `feat/cartera_de_inversiones_v2`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `AGENTS.md` | MODIFICAR únicamente |

*(Prohibido modificar o crear cualquier otro archivo en este paso).*

---

## 3. Instrucciones detalladas

Aplicar los **12 cambios** normativos de [`docs/plan-cartera/02_CAMBIOS_AGENTS.md`](../02_CAMBIOS_AGENTS.md) en [`AGENTS.md`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/AGENTS.md), en orden estricto. Reemplazar cada bloque "Texto actual" por su "Texto nuevo" exacto:

### Cambio 1 · Encabezado
Reemplazar:
```markdown
> Proyecto: App de control financiero personal. Backend Node 22 + Express + `node:sqlite`; frontend React 19 + Vite + Tailwind 4. Proyecto compartido entre dos personas.
```
Por:
```markdown
> Proyecto: App de control financiero personal. Backend Node 22 + Express + `node:sqlite`; frontend React 19 + Vite + Tailwind 4. Proyecto compartido entre dos personas.
> Módulos en curso: **Cartera** (`docs/plan-cartera/`), que reemplaza a Patrimonio / Inversiones / Estrategias (`docs/plan-inversiones/`, módulo viejo, se borra en la fase C8).
```

### Cambio 2 · §1, nuevo punto para Cartera
Insertar un punto **antes** del actual punto 2 de la sección 1, renumerando los siguientes (el viejo 2 pasa a 3 y el viejo 3 pasa a 4):
```markdown
2. Si la tarea es del módulo **Cartera** o del **desacople de Cuentas** (catálogo de activos, buscador, watchlists, precios, fundamentales, trades nuevos, importador IBKR, calls con LLM, calendario, limpieza del módulo viejo):
   - Leé **completo** `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` (decisiones cerradas, branches, contrato técnico).
   - Identificá la fase (`C0`, `C1`, …) y leé **completo** su archivo en `docs/plan-cartera/`.
   - Leé los archivos de la sección "Contexto a leer" de esa fase y confirmá sus "Prerrequisitos". Si no se cumplen, **detenete y avisá**.
   - Si un archivo de fase y `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` se contradicen, **manda el archivo de fase**.
   - Los planes de `docs/plan-inversiones/` describen el módulo viejo: **no se implementan** para Cartera.
```

### Cambio 3 · §5, tests y base de datos
Reemplazar:
```markdown
- Antes de pruebas manuales que escriben datos, hacé un backup: `Copy-Item data\finanzas.db data\finanzas.pre-<fase>.db`. Al terminar, ofrecé restaurarlo.
```
Por:
```markdown
- Antes de pruebas manuales que escriben datos, hacé un backup: `Copy-Item data\finanzas.db data\finanzas.pre-<fase>.db`. Al terminar, ofrecé restaurarlo.
- `npm test` corre sobre una **base temporal** (`server/scripts/run-tests.js` define `FINANZAS_DB_PATH`), nunca sobre `data/finanzas.db`. No corras los tests con `node --test` directo: usá siempre `npm test`. No uses `FINANZAS_DB_PATH` para otra cosa.
```

### Cambio 4 · §5, restricciones de `account_movements`
Reemplazar:
```markdown
  - Los `CHECK` no se pueden cambiar después: respetá exactamente los del plan.
```
Por:
```markdown
  - Los `CHECK` no se pueden cambiar después: respetá exactamente los del plan.
  - `account_movements` tiene `CHECK` cerrados: `currency` ∈ `ARS`/`USD`/`USDT`, `ref_type` ∈ `transfer`/`conversion`/`trade`/`yield` (o `NULL`) y una lista fija de `kind`. **No se pueden agregar valores nuevos.** Un módulo que escriba en el ledger usa los existentes, según lo que diga su plan.
```

### Cambio 5 · §6, monedas
Reemplazar:
```markdown
- **Monedas**: solo `'ARS' | 'USD' | 'USDT'`.
```
Por:
```markdown
- **Monedas**: solo `'ARS' | 'USD' | 'USDT'` en cuentas, ledger y saldos. **Excepción Cartera**: las monedas de activos y listings se validan en código contra `CARTERA_CURRENCIES` (sin `CHECK` en la tabla); hoy la lista es la misma, y un trade en otra moneda se rechaza porque no puede escribir el ledger.
```

### Cambio 6 · §6, saldos
Reemplazar:
```markdown
- **Saldos**: **nunca** se guardan. Son `SUM(account_movements.amount)` con `date <= hoy` (y desde F4A, más las transacciones vinculadas en ARS).
```
Por:
```markdown
- **Saldos**: **nunca** se guardan. Son `SUM(account_movements.amount)` con `date <= hoy`, más las transacciones vinculadas a la cuenta, cada una en su moneda (ARS o USD).
```

### Cambio 7 · §6, transacciones
Reemplazar:
```markdown
- Las transacciones (`transactions`) son **siempre ARS**. No agregues moneda por transacción.
```
Por:
```markdown
- Las transacciones (`transactions`) tienen moneda `'ARS' | 'USD'` (columna `transactions.currency`, default `'ARS'`). No agregues `USDT` ni otras monedas a las transacciones.
```

### Cambio 8 · §6, ingresos espejo
Reemplazar:
```markdown
- Los ingresos espejo de rentas (`asset_yields.transaction_id`) **se excluyen** de los saldos, para no contarlos dos veces.
```
Por:
```markdown
- Los ingresos espejo de rentas (`asset_yields.transaction_id`) **se excluyen** de los saldos, para no contarlos dos veces. La exclusión se arma con `mirrorIncomeExclusionSql()` de `server/utils/ledger.js` (no escribas el subquery a mano): si la tabla `asset_yields` no existe, no se excluye nada.
```

### Cambio 9 · §7, lógica compartida de Cuentas
Reemplazar:
```markdown
- Lógica financiera **pura** en `server/services/portfolio.js` (sin `db`). Consultas en `server/services/portfolioQueries.js`. Ledger en `server/utils/ledger.js`.
```
Por:
```markdown
- Lógica de **Cuentas**: conversiones y dólar promedio en `server/services/fx.js` (pura); consultas de cuentas, settings y cotizaciones en `server/services/accountQueries.js`; ledger en `server/utils/ledger.js`. **Cuentas no importa nada de inversiones ni de Cartera**: el valor de las inversiones en el patrimonio llega por `server/services/assetValuation.js`.
- Módulo viejo de inversiones: `server/services/portfolio.js` y `portfolioQueries.js` (re-exportan lo que se movió a `fx.js` y `accountQueries.js`; se limpian en C8).
- Cuando una fase mueve funciones a otro archivo, el archivo viejo las **re-exporta** para no tocar consumidores ni tests, salvo que la fase diga otra cosa.
```

### Cambio 10 · §7, llamadas salientes
Reemplazar:
```markdown
- Única llamada saliente permitida: `dolarapi.com` (fase F4C, desde el backend y sin enviar datos). No agregues otras APIs externas.
```
Por:
```markdown
- Llamadas salientes permitidas, **solo desde el backend** y solo en la fase que las introduce:
  - `dolarapi.com` (cotizaciones, sin enviar datos).
  - `finnhub.io`, `www.alphavantage.co`, `api.openfigi.com` y, si el spike de C2 lo aprueba, `financialmodelingprep.com`: **solo** con ticker, ISIN o símbolo del proveedor como parámetro.
  - `www.federalreserve.gov` (C7): solo lectura de la página pública del calendario FOMC.
  - El proveedor de LLM que defina C5 (por defecto Gemini, ya configurado): solo ticker y métricas públicas del activo.
  - Nunca se envían montos, cantidades, precios de compra, cuentas ni datos personales. Las keys van en `.env` y nunca se loguean ni se devuelven al frontend. No agregues otros destinos.
```

### Cambio 11 · §8, ubicación de componentes
Reemplazar:
```markdown
- El módulo vive en `client/src/components/investments/`. Reutilizá `ui.jsx` (`ModalShell`, `Field`, `WarningBox`, `ErrorBox`, `SegmentedControl`, clases de botones e inputs) y `labels.js`.
```
Por:
```markdown
- Primitivas de UI en `client/src/components/common/ui.jsx` (`ModalShell`, `Field`, `WarningBox`, `ErrorBox`, `SegmentedControl`, clases de botones e inputs). Componentes, modales y etiquetas de Cuentas en `client/src/components/accounts/` (`labels.js`). Cartera vive en `client/src/components/cartera/`. El módulo viejo (`client/src/components/investments/`) solo se toca si la fase lo indica.
```

### Cambio 12 · §8, pestaña
Reemplazar:
```markdown
- La pestaña del módulo es una **foto al día de hoy**: no depende del selector de mes del Header.
```
Por:
```markdown
- Las pestañas Cuentas y Cartera son una **foto al día de hoy**: no dependen del selector de mes del Header.
```

> ⚠️ Si algún texto no coincide exactamente con el contenido actual de `AGENTS.md`, **detenerse y avisar**.

---

## 4. Checks de verificación

Ejecutar en PowerShell:
1. `git diff --stat AGENTS.md` (debe mostrar únicamente `AGENTS.md`).
2. Comprobar que no quedó el texto viejo:
   ```powershell
   Select-String -Path AGENTS.md -Pattern "son \*\*siempre ARS\*\*"
   ```
   *(No debe devolver nada).*

---

## 5. Commit
```bash
git add AGENTS.md
git commit -m "docs(cartera-c0): T1 aplicar cambios a AGENTS.md"
```

---

## 6. Hand-off Prompt para el siguiente paso (T2)
*(El implementador debe copiar y pegar este prompt para continuar con la tarea siguiente):*

```text
Continuamos con la fase C0 de Cartera (Desacople de Cuentas).
La tarea T1 ya está finalizada y commiteada con `docs(cartera-c0): T1 aplicar cambios a AGENTS.md`.

Ahora implementá la tarea T2 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C0_desacople_cuentas/T2_tests_base_temporal.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T3.
```

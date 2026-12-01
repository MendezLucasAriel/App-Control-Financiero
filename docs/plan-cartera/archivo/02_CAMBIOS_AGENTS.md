# 02 · Cambios propuestos a `AGENTS.md`

> Estado: **propuesta**. Se aplica en la tarea **T1 de C0** (`C0_desacople_cuentas.md`), copiando cada bloque "Texto nuevo" **exacto** en lugar del "Texto actual".
> Motivos: D17 (corregir reglas desactualizadas), D19 (tests sobre base temporal), D5 (monedas de Cartera), y las llamadas salientes de D6, D7, D13 y D16. Ver `01_DECISIONES_Y_MODELO.md`.
> Si al aplicarlo el "Texto actual" no coincide con `AGENTS.md` (porque alguien lo cambió), **frenar y avisar**: no fusionar a ojo.

---

## Cambio 1 · Encabezado (descripción del proyecto)

**Texto actual:**
```markdown
> Proyecto: App de control financiero personal. Backend Node 22 + Express + `node:sqlite`; frontend React 19 + Vite + Tailwind 4. Proyecto compartido entre dos personas.
```

**Texto nuevo:**
```markdown
> Proyecto: App de control financiero personal. Backend Node 22 + Express + `node:sqlite`; frontend React 19 + Vite + Tailwind 4. Proyecto compartido entre dos personas.
> Módulos en curso: **Cartera** (`docs/plan-cartera/`), que reemplaza a Patrimonio / Inversiones / Estrategias (`docs/plan-inversiones/`, módulo viejo, se borra en la fase C8).
```

---

## Cambio 2 · §1, nuevo punto para Cartera

**Texto actual** (punto 2 de la sección 1, primera línea):
```markdown
2. Si la tarea es del módulo **Patrimonio / Inversiones / Estrategias** (cuentas, transferencias, FX, activos, trades, rentas, estrategias o vinculación de medios de pago):
```

**Texto nuevo** (se inserta un punto **antes** del actual y el actual queda igual, renumerado como 3; el viejo 3 pasa a 4):
```markdown
2. Si la tarea es del módulo **Cartera** o del **desacople de Cuentas** (catálogo de activos, buscador, watchlists, precios, fundamentales, trades nuevos, importador IBKR, calls con LLM, calendario, limpieza del módulo viejo):
   - Leé **completo** `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` (decisiones cerradas, branches, contrato técnico).
   - Identificá la fase (`C0`, `C1`, …) y leé **completo** su archivo en `docs/plan-cartera/`.
   - Leé los archivos de la sección "Contexto a leer" de esa fase y confirmá sus "Prerrequisitos". Si no se cumplen, **detenete y avisá**.
   - Si un archivo de fase y `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` se contradicen, **manda el archivo de fase**.
   - Los planes de `docs/plan-inversiones/` describen el módulo viejo: **no se implementan** para Cartera.
```

---

## Cambio 3 · §5, tests y base de datos

**Texto actual:**
```markdown
- Antes de pruebas manuales que escriben datos, hacé un backup: `Copy-Item data\finanzas.db data\finanzas.pre-<fase>.db`. Al terminar, ofrecé restaurarlo.
```

**Texto nuevo:**
```markdown
- Antes de pruebas manuales que escriben datos, hacé un backup: `Copy-Item data\finanzas.db data\finanzas.pre-<fase>.db`. Al terminar, ofrecé restaurarlo.
- `npm test` corre sobre una **base temporal** (`server/scripts/run-tests.js` define `FINANZAS_DB_PATH`), nunca sobre `data/finanzas.db`. No corras los tests con `node --test` directo: usá siempre `npm test`. No uses `FINANZAS_DB_PATH` para otra cosa.
```

---

## Cambio 4 · §5, restricciones de `account_movements`

**Texto actual:**
```markdown
  - Los `CHECK` no se pueden cambiar después: respetá exactamente los del plan.
```

**Texto nuevo:**
```markdown
  - Los `CHECK` no se pueden cambiar después: respetá exactamente los del plan.
  - `account_movements` tiene `CHECK` cerrados: `currency` ∈ `ARS`/`USD`/`USDT`, `ref_type` ∈ `transfer`/`conversion`/`trade`/`yield` (o `NULL`) y una lista fija de `kind`. **No se pueden agregar valores nuevos.** Un módulo que escriba en el ledger usa los existentes, según lo que diga su plan.
```

---

## Cambio 5 · §6, monedas (D5)

**Texto actual:**
```markdown
- **Monedas**: solo `'ARS' | 'USD' | 'USDT'`.
```

**Texto nuevo:**
```markdown
- **Monedas**: solo `'ARS' | 'USD' | 'USDT'` en cuentas, ledger y saldos. **Excepción Cartera**: las monedas de activos y listings se validan en código contra `CARTERA_CURRENCIES` (sin `CHECK` en la tabla); hoy la lista es la misma, y un trade en otra moneda se rechaza porque no puede escribir el ledger.
```

---

## Cambio 6 · §6, saldos (D17)

**Texto actual:**
```markdown
- **Saldos**: **nunca** se guardan. Son `SUM(account_movements.amount)` con `date <= hoy` (y desde F4A, más las transacciones vinculadas en ARS).
```

**Texto nuevo:**
```markdown
- **Saldos**: **nunca** se guardan. Son `SUM(account_movements.amount)` con `date <= hoy`, más las transacciones vinculadas a la cuenta, cada una en su moneda (ARS o USD).
```

---

## Cambio 7 · §6, transacciones (D17)

**Texto actual:**
```markdown
- Las transacciones (`transactions`) son **siempre ARS**. No agregues moneda por transacción.
```

**Texto nuevo:**
```markdown
- Las transacciones (`transactions`) tienen moneda `'ARS' | 'USD'` (columna `transactions.currency`, default `'ARS'`). No agregues `USDT` ni otras monedas a las transacciones.
```

---

## Cambio 8 · §6, ingresos espejo (D3)

**Texto actual:**
```markdown
- Los ingresos espejo de rentas (`asset_yields.transaction_id`) **se excluyen** de los saldos, para no contarlos dos veces.
```

**Texto nuevo:**
```markdown
- Los ingresos espejo de rentas (`asset_yields.transaction_id`) **se excluyen** de los saldos, para no contarlos dos veces. La exclusión se arma con `mirrorIncomeExclusionSql()` de `server/utils/ledger.js` (no escribas el subquery a mano): si la tabla `asset_yields` no existe, no se excluye nada.
```

---

## Cambio 9 · §7, lógica compartida de Cuentas

**Texto actual:**
```markdown
- Lógica financiera **pura** en `server/services/portfolio.js` (sin `db`). Consultas en `server/services/portfolioQueries.js`. Ledger en `server/utils/ledger.js`.
```

**Texto nuevo:**
```markdown
- Lógica de **Cuentas**: conversiones y dólar promedio en `server/services/fx.js` (pura); consultas de cuentas, settings y cotizaciones en `server/services/accountQueries.js`; ledger en `server/utils/ledger.js`. **Cuentas no importa nada de inversiones ni de Cartera**: el valor de las inversiones en el patrimonio llega por `server/services/assetValuation.js`.
- Módulo viejo de inversiones: `server/services/portfolio.js` y `portfolioQueries.js` (re-exportan lo que se movió a `fx.js` y `accountQueries.js`; se limpian en C8).
- Cuando una fase mueve funciones a otro archivo, el archivo viejo las **re-exporta** para no tocar consumidores ni tests, salvo que la fase diga otra cosa.
```

---

## Cambio 10 · §7, llamadas salientes (D6, D7, D13, D16)

**Texto actual:**
```markdown
- Única llamada saliente permitida: `dolarapi.com` (fase F4C, desde el backend y sin enviar datos). No agregues otras APIs externas.
```

**Texto nuevo:**
```markdown
- Llamadas salientes permitidas, **solo desde el backend** y solo en la fase que las introduce:
  - `dolarapi.com` (cotizaciones, sin enviar datos).
  - `finnhub.io`, `www.alphavantage.co`, `api.openfigi.com` y, si el spike de C2 lo aprueba, `financialmodelingprep.com`: **solo** con ticker, ISIN o símbolo del proveedor como parámetro.
  - `www.federalreserve.gov` (C7): solo lectura de la página pública del calendario FOMC.
  - El proveedor de LLM que defina C5 (por defecto Gemini, ya configurado): solo ticker y métricas públicas del activo.
  - Nunca se envían montos, cantidades, precios de compra, cuentas ni datos personales. Las keys van en `.env` y nunca se loguean ni se devuelven al frontend. No agregues otros destinos.
```

---

## Cambio 11 · §8, ubicación de componentes

**Texto actual:**
```markdown
- El módulo vive en `client/src/components/investments/`. Reutilizá `ui.jsx` (`ModalShell`, `Field`, `WarningBox`, `ErrorBox`, `SegmentedControl`, clases de botones e inputs) y `labels.js`.
```

**Texto nuevo:**
```markdown
- Primitivas de UI en `client/src/components/common/ui.jsx` (`ModalShell`, `Field`, `WarningBox`, `ErrorBox`, `SegmentedControl`, clases de botones e inputs). Componentes, modales y etiquetas de Cuentas en `client/src/components/accounts/` (`labels.js`). Cartera vive en `client/src/components/cartera/`. El módulo viejo (`client/src/components/investments/`) solo se toca si la fase lo indica.
```

---

## Cambio 12 · §8, pestaña

**Texto actual:**
```markdown
- La pestaña del módulo es una **foto al día de hoy**: no depende del selector de mes del Header.
```

**Texto nuevo:**
```markdown
- Las pestañas Cuentas y Cartera son una **foto al día de hoy**: no dependen del selector de mes del Header.
```

---

## Lo que NO cambia

- §2 (cuándo detenerse), §3 (alcance), §4 (entorno), §9 (git), §10 (verificación) y §11 (seguridad) quedan igual.
- La regla "Nunca modifiques ni borres un test para que pase" (§10) queda igual. Cómo se tratan los tests de código que se borra se decide en C8 (D20).

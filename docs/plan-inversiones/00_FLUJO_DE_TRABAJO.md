# 00 · Flujo de trabajo, reglas y contrato común

> **Leé este archivo COMPLETO antes de cualquier fase.** Todas las fases (`F0` … `F4C`) asumen que conocés estas reglas y el contrato técnico común (sección 5).
> El diseño y su justificación están en [`docs/00_Implementation_Plan_Opus.md`](../00_Implementation_Plan_Opus.md). Este directorio es la **especificación ejecutable**: si hay diferencias, **manda lo que dice este directorio**.

---

## 1. Decisiones tomadas (cerradas, no reabrir)

| # | Decisión | Cómo se aplica |
|---|---|---|
| 1 | Se usa la librería **`big.js`** | Toda aritmética sobre **cantidades de activos** usa `server/utils/decimal.js` (wrapper de big.js). Prohibido `Number()`/`parseFloat()` sobre cantidades. |
| 2 | **Compra sin liquidez: se avisa, no se bloquea** | El backend guarda igual y devuelve `warnings: [...]`. El modal muestra el aviso ámbar **antes** de guardar y los `warnings` del backend **después**. Se aplica igual a transferencias y conversiones (cualquier débito que deje saldo negativo). |
| 3 | **USDT se consolida 1:1 con USD por defecto, configurable** | Setting `usdt_usd_rate` (default `'1'`). Toda conversión USDT→USD multiplica por ese valor. |
| 4 | **Sí se integra `transactions` con cuentas (Fase 4). El mapeo es por id y, si la cuenta no existe, se crea** | Columna `transactions.account_id` (FK). Tabla `payment_method_accounts` que mapea el texto `payment_method` → `account_id`. Pantalla de vinculación con acciones *vincular / crear cuenta / ignorar*. |
| 5 | **Dólar de referencia: CCL / Cripto** | Selector de consolidación con solo dos opciones: **CCL** (default) y **Cripto**. Setting `consolidation_rate_type` (default `'ccl'`). La tabla `fx_rates` admite además `mep`, `oficial` y `custom` para registro histórico, pero la UI de consolidación solo ofrece `ccl` y `cripto`. |

---

## 2. Branches y orden de ejecución

Una branch por archivo de fase. **Secuenciales**: no se crea la siguiente hasta que la anterior esté mergeada en `main`.

| Orden | Archivo | Branch | Depende de | Tamaño |
|:---:|---|---|---|:---:|
| 1 | `F0_base.md` | `feat/inv-f0-base` | — | S |
| 2 | `F1A_cuentas_backend.md` | `feat/inv-f1a-cuentas-backend` | F0 | M |
| 3 | `F1B_cuentas_frontend.md` | `feat/inv-f1b-cuentas-frontend` | F1A | M |
| 4 | `F2A_inversiones_backend.md` | `feat/inv-f2a-inversiones-backend` | F1B | L |
| 5 | `F2B_inversiones_frontend.md` | `feat/inv-f2b-inversiones-frontend` | F2A | L |
| 6 | `F3A_estrategias_backend.md` | `feat/inv-f3a-estrategias-backend` | F2B | M |
| 7 | `F3B_estrategias_frontend.md` | `feat/inv-f3b-estrategias-frontend` | F3A | M |
| 8 | `F4A_integracion_backend.md` | `feat/inv-f4a-integracion-backend` | F3B | M |
| 9 | `F4B_integracion_frontend.md` | `feat/inv-f4b-integracion-frontend` | F4A | M |
| 10 | `F4C_cotizaciones_dolarapi.md` *(opcional)* | `feat/inv-f4c-dolarapi` | F1B (puede ir en cualquier momento después) | S |

**Por qué separar backend (A) y frontend (B):** PRs más chicos y fáciles de revisar. El backend se prueba con tests y llamadas HTTP antes de construir la UI, y si el agente se desvía el daño queda acotado a una capa.

**Archivos "calientes":** `App.jsx`, `Header.jsx`, `api.js`, `db.js`, `settings.js`, `index.js` y `PROJECT_INDEX.md` se tocan en varias fases. Si uno de ustedes trabaja en otra feature en paralelo, coordinen para no editar estos archivos a la vez, o mergeen `main` en la branch antes de abrir el PR.

---

## 3. Flujo por branch (checklist humano)

```text
0. (UNA sola vez, antes de F0) Commitear en main la carpeta docs/plan-inversiones/
   + docs/00_Implementation_Plan_Opus.md + AGENTS.md, para que el agente los lea desde el repo.

Por cada fase:
1. git checkout main
   git pull
   git checkout -b <branch de la tabla>
2. Backup de tu base local:  copy data\finanzas.db data\finanzas.pre-<fase>.db
3. Darle a Antigravity el PROMPT de la sección 4 (cambiando el nombre del archivo).
4. El agente implementa tarea por tarea: 1 commit por tarea, sin push.
5. Revisar el "Reporte final" del agente (sección 6) y correr vos mismo:
      npm test
      npm run build
      npm --prefix client run lint
   y el checklist "Verificación manual" del archivo de la fase.
6. (Recomendado) Pedirle a Claude Code que revise la branch contra el archivo de la fase:
      "Revisá el diff de esta branch contra docs/plan-inversiones/<archivo>.md
       y marcá desvíos, faltantes y bugs."
7. git push -u origin <branch>
   Abrir PR a main con la plantilla de la sección 7.
8. El OTRO integrante revisa el PR (no el que lo generó) y mergea con "Create a merge commit".
9. Borrar la branch remota. Volver al paso 1 con la fase siguiente.
```

> ⚠️ **Base de datos local y DDL**: `CREATE TABLE IF NOT EXISTS` no modifica tablas ya creadas. Si **después de mergear** hay que corregir una tabla (columna, CHECK), **no se edita el `CREATE TABLE`**: se agrega una migración con `addColumnIfMissing` o se pide un plan específico. Cada uno de ustedes tiene su propia `data/finanzas.db`.

---

## 4. Prompt para Antigravity (copiar y pegar, cambiando `<ARCHIVO>`)

```text
Vas a implementar UNA fase del módulo de Inversiones del proyecto App-Control-Financiero.

Antes de escribir código:
1. Leé completo docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md (reglas + contrato común).
2. Leé completo docs/plan-inversiones/<ARCHIVO>.md (la fase a implementar).
3. Leé los archivos listados en la sección "Contexto a leer" de esa fase.

Reglas:
- Implementá las tareas EN ORDEN. Después de cada tarea: corré los checks de esa tarea,
  hacé `git status` para confirmar que solo tocaste archivos permitidos, y hacé UN commit
  con el mensaje exacto indicado en la tarea.
- Solo podés crear/modificar los archivos de la sección "Archivos permitidos".
- No agregues nada que no esté pedido (ni endpoints, ni campos, ni pantallas, ni refactors).
- Si algo del plan es ambiguo, contradice el código existente o un check falla y no sabés
  por qué: DETENETE y preguntame. No improvises.
- No hagas push ni merge.
Al terminar, respondé con el "Reporte final" de la sección 6 del archivo 00.
```

---

## 5. Contrato técnico común (vale para TODAS las fases)

### 5.1 Convenciones de backend (copiar el estilo existente)
- ES Modules. Importar la base así: `import { db } from '../db.js';`.
- Un `Router()` por archivo en `server/routes/`, exportado con `export default router;`.
- **Cada handler** está envuelto en `try { … } catch (err) { res.status(500).json({ success: false, error: err.message }); }`.
- Respuestas:
  - OK: `res.json({ success: true, data })`. Si el endpoint puede avisar: `res.json({ success: true, data, warnings })`, con `warnings` **siempre presente** (array, puede ir vacío).
  - Error de validación: `res.status(400).json({ success: false, error: '<mensaje en castellano>' })`.
  - No encontrado: `404` con el mismo formato. Conflicto (no se puede borrar, nombre duplicado): `409`.
  - **Usar siempre la clave `error`**, nunca `message`, en las rutas nuevas.
- Toda operación que escribe en **más de una tabla** va dentro de `withTransaction(() => { … })` (se crea en F0).
- **Rutas literales antes que rutas con parámetro** dentro de cada router (ej.: `/transfers` antes de `/:id`).
- Comentarios de código en **inglés** (como el repo). Textos para el usuario en **castellano rioplatense**.
- No tocar `server/routes/analytics.js` en ninguna fase.

### 5.2 Tipos y formatos
| Concepto | Regla |
|---|---|
| Monedas | Exactamente `'ARS' | 'USD' | 'USDT'`. Constante `CURRENCIES` en `server/utils/validation.js`. |
| Fechas | String `'YYYY-MM-DD'`. "Hoy" = `new Date().toISOString().slice(0, 10)` (mismo criterio que el repo). |
| Montos de dinero | `REAL` en SQLite, `number` en JSON. Redondeo al guardar con `roundMoney(value, currency)`: **ARS y USD a 2 decimales, USDT a 6**. |
| Cantidades de activos | `TEXT` en SQLite, **string** en JSON (`"0.000045123987"`). Regex: `^\d+(\.\d{1,12})?$`. Siempre se normalizan con `normalizeQty()`. |
| Precios | `REAL`, `>= 0`. |
| Booleanos en DB | `INTEGER` 0/1 (como el repo). En JSON de entrada se acepta `true/false` o `1/0`. |
| Saldos | Se calculan con `date <= hoy` (lo futuro no cuenta, igual que en `analytics.js`). |

### 5.3 Settings nuevos (tabla `settings` existente)
| key | default | fase | uso |
|---|---|---|---|
| `consolidation_rate_type` | `'ccl'` | F1A | `'ccl'` o `'cripto'` |
| `usdt_usd_rate` | `'1'` | F1A | multiplicador USDT→USD |

Se crean con `INSERT OR IGNORE` en `seedInitialData()`, igual que `currency_symbol`. Se leen y guardan con los endpoints **existentes** `GET/POST /api/settings` (no hace falta tocarlos).

### 5.4 Convenciones de frontend
- React 19 con componentes funcionales y hooks. Sin librerías nuevas en el cliente.
- Tailwind con los tokens visuales del repo:
  - Tarjeta: `bg-slate-900 border border-slate-800 rounded-2xl p-5`
  - Texto secundario: `text-slate-400`. Positivo: `text-emerald-400`. Negativo: `text-rose-400`.
  - Aviso: `bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl p-3 text-xs`
  - Error: `bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl p-3 text-xs`
  - Botón primario: `bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl px-3.5 py-2 text-xs font-semibold`
  - Botón secundario: `bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-xl px-3 py-2 text-xs`
  - Overlay de modal: `fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm`, y adentro una tarjeta `w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-xl p-6`.
- **Íconos**: usar SOLO íconos de `lucide-react` que ya se usan en el repo: `AlertTriangle, ArrowDownLeft, ArrowRight, ArrowUpRight, BarChart3, Calculator, Check, ChevronDown, ChevronRight, DollarSign, Edit3, History, Info, Landmark, Layers, Loader2, Percent, PieChart, Plus, RotateCcw, Save, Tags, Target, Trash2, TrendingDown, TrendingUp, Wallet, X`.
- Gráficos: `recharts` (ya instalado).
- Llamadas HTTP: **solo** a través de funciones nuevas en `client/src/services/api.js`, con el estilo existente (`fetch` + `return res.json()`).
- Confirmaciones de borrado con `window.confirm('<texto>')` (patrón del repo).
- Formateo de dinero y cantidades: **solo** con `formatMoney`, `formatQuantity` y `formatPct` de `client/src/utils/format.js` (se crean en F1B).

### 5.5 Etiquetas de UI (usar textos EXACTOS)
| Valor | Etiqueta |
|---|---|
| `bank` / `wallet` / `broker` / `exchange` / `cash` | Banco / Billetera virtual / Broker / Exchange / Efectivo |
| `stock` / `cedear` / `etf` / `crypto` / `bond` / `fci` / `plazo_fijo` / `other` | Acciones / CEDEARs / ETFs / Cripto / Bonos / FCI / Plazos Fijos / Otros |
| `cash` (bucket de estrategia) | Liquidez |
| `ccl` / `cripto` / `mep` / `oficial` / `custom` | CCL / Cripto / MEP / Oficial / Personalizado |
| `dividend` / `coupon` / `interest` / `amortization` / `other` | Dividendo / Cupón / Interés / Amortización / Otro |

---

## 6. Plantilla de "Reporte final" (la completa el agente)

```markdown
## Reporte final – <FASE>
**Branch:** <nombre>
**Commits:** (salida de `git log --oneline main..HEAD`)

### Tareas
- [x] T1 …  (repetir por cada tarea)

### Checks
- npm test: <PASS/FAIL + cantidad de tests>
- npm run build: <PASS/FAIL>
- npm --prefix client run lint: <PASS/FAIL + warnings>
- Verificación manual: <qué casos corrí y resultado>

### Archivos tocados
(salida de `git diff --stat main..HEAD`)

### Desvíos del plan
<"Ninguno" o lista con el motivo de cada uno>

### Dudas / cosas que no pude resolver
<lista>
```

---

## 7. Plantilla de PR

```markdown
## <FASE> – <título>
Implementa `docs/plan-inversiones/<ARCHIVO>.md`.

### Checklist
- [ ] Solo se tocaron archivos permitidos
- [ ] `npm test` pasa
- [ ] `npm run build` pasa
- [ ] `npm --prefix client run lint` sin errores
- [ ] Verificación manual de la fase completa
- [ ] PROJECT_INDEX.md actualizado
- [ ] Backup/restore probado (si la fase agrega tablas)

### Reporte del agente
<pegar reporte final>
```

---

## 8. Convención de commits
`feat(inv-<fase>): T<n> <descripción corta>`. Ejemplo: `feat(inv-f1a): T3 endpoints de transferencias`.
El último commit de cada fase es siempre `docs(inv-<fase>): actualizar PROJECT_INDEX`.

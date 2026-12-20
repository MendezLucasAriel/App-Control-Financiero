# AGENTS.md: reglas obligatorias para agentes de IA

> Este archivo se carga automáticamente en cada sesión. Sus reglas valen **siempre**, aunque el usuario no las mencione.
> Proyecto: App de control financiero personal. Backend Node 22 + Express + `node:sqlite`; frontend React 19 + Vite + Tailwind 4. Compartido entre dos personas.
> Módulo en curso: **Cartera** (`docs/plan-cartera/`), reemplaza a Inversiones (`docs/plan-inversiones/`, módulo viejo que se borra en C8).

---

## 1. Antes de escribir código (SIEMPRE)

1. Leé `PROJECT_INDEX.md` y actualizalo tras cualquier cambio de estructura, endpoints, tablas o componentes.
2. Si la tarea es de **Cartera** o del **desacople de Cuentas**:
   - Leé completo `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` y el archivo de la fase (`C0`, `C1`, …).
   - Leé el "Contexto a leer" y confirmá "Prerrequisitos" (si no se cumplen, **detenete y avisá**).
   - Si el archivo de fase y `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` discrepan, **manda el archivo de fase**.
   - Los planes de `docs/plan-inversiones/` pertenecen al módulo viejo: **no se implementan** para Cartera.
3. Si la tarea es de **Patrimonio / Inversiones / Estrategias** (módulo viejo):
   - Leé `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md` y el archivo de la fase (`F0`, `F1A`, …). Confirmá fase previa en `main`.
4. Revisá `git status` y la branch actual. **Nunca trabajes directo sobre `main`.**

## 2. Cuándo DETENERSE y preguntar (no improvisar)

- Plan ambiguo o contradictorio con el código real.
- Necesidad de tocar archivos fuera de "Archivos permitidos".
- Tests o checks fallan sin causa clara.
- Requiere dependencia nueva, columna/tabla no especificada o endpoint/pantalla no planificada.
- Implicaría borrar datos, correr `seed_dummy_data.js`, restaurar backup o tocar `data/`.
- Dudas de diseño o sospecha de error en el plan: reportar el motivo, **no "corregir" por cuenta propia**.

## 3. Alcance: hacé SOLO lo pedido

- Cero refactors, renombres, reformateos o "limpiezas" de código existente.
- No alterar comportamiento de endpoints ni pantallas existentes salvo indicación explícita.
- **PROHIBIDO tocar `server/routes/analytics.js`** en cualquier fase.
- Sin placeholders de fases futuras (sub-pestañas vacías, endpoints stub, TODOs).
- Usar nombres exactos de tablas, columnas, rutas, props y textos de UI del plan.

## 4. Entorno (Windows)

- Shell: **PowerShell 5.1**. **PROHIBIDO usar `&&`**; encadenar con `;` o `if ($?) { … }`. HTTP por CLI con `Invoke-RestMethod` o `curl.exe` (no alias `curl`).
- Si `node`/`npm` no responden: `$env:Path = "C:\Program Files\nodejs;" + $env:Path`.
- Comandos: `npm run dev` (3001 + 5173), `npm test`, `npm run build`, `npm --prefix client run lint`.
- Server escucha solo en `127.0.0.1` y CORS restringido a `localhost`/`127.0.0.1` en 5173 y 3001. No abrir a `0.0.0.0`.

## 5. Base de datos: letra chica

- `data/finanzas.db` es personal y real (`.gitignore`): **nunca commitear, borrar ni reemplazar**. Backup previo si se prueba manual: `Copy-Item data\finanzas.db data\finanzas.pre-<fase>.db`.
- `npm test` corre sobre base temporal (`FINANZAS_DB_PATH` en `server/scripts/run-tests.js`). No correr `node --test` directo.
- `CREATE TABLE IF NOT EXISTS` no altera tablas ya existentes. Esquema existente solo evoluciona con `addColumnIfMissing()` en `server/db.js`.
- Respetar constraints `CHECK`. `account_movements` tiene `CHECK` cerrados (`currency` ∈ ARS/USD/USDT; `ref_type` ∈ transfer/conversion/trade/yield o NULL; lista fija de `kind`). No agregar valores nuevos.
- **Sin seeds** en `db.js`.
- `node:sqlite` (`DatabaseSync`) es **síncrono**: transacciones con `withTransaction(() => { … })` (prohibido `async`/`await` adentro).
- `info.lastInsertRowid` convertir siempre con `Number(...)`.
- `POST /api/settings/restore` maneja su propia transacción (desactiva FKs; no usar `withTransaction`).
- Tablas del módulo se exportan y restauran en `PATRIMONIO_TABLES` (`settings.js`) en orden padre $\rightarrow$ hijo.

## 6. Dinero, cantidades y cálculos

- **Monedas**: `'ARS' | 'USD' | 'USDT'` en cuentas, ledger y saldos. En Cartera, activos y listings se validan contra `CARTERA_CURRENCIES`. Transacciones solo `'ARS' | 'USD'`.
- **Montos**: `REAL` / `number`, redondeados al guardar con `roundMoney(value, currency)` (ARS/USD 2 dec, USDT 6 dec).
- **Cantidades de activos**: `TEXT` / string (hasta 12 dec). **PROHIBIDO** `Number()`, `parseFloat()` o `+x` en backend. Usar `dec`, `normalizeQty`, `isValidQuantity`, `isZero` de `server/utils/decimal.js` (big.js). Frontend envía cantidad como string.
- **Saldos**: **nunca se guardan**. Son `SUM(account_movements.amount)` (`date <= hoy`) + transacciones vinculadas a la cuenta.
- Operaciones en `account_movements` llevan `ref_type` + `ref_id`. Borrado con `deleteMovementsFor(ref_type, id)` dentro de `withTransaction`.
- **Posiciones, PPP, costo y PnL**: **nunca se guardan**. Calculados on-the-fly con `replayPositions()` (`date`, `id`). Venta mayor a tenencia (`INSUFFICIENT_QUANTITY`) bloquea con 400.
- Liquidez insuficiente **no bloquea**: guarda con `warnings: [...]`.
- Cotización de consolidación: `ccl` (default) o `cripto`. USDT $\rightarrow$ USD vía setting `usdt_usd_rate` (default 1).
- Rentas espejo (`asset_yields.transaction_id`) se excluyen de saldos con `mirrorIncomeExclusionSql()` de `server/utils/ledger.js`.

## 7. Backend: convenciones

- ES Modules (`.js` en imports). Un `Router()` por archivo en `server/routes/`, registrado en `server/index.js`.
- Handlers en `try/catch`; en catch: `res.status(500).json({ success: false, error: err.message })`.
- Respuestas: `{ success: true, data, warnings? }`. Errores: 400, 404, 409 con clave `error` (salvo legacy `transactions.js`, `fixedExpenses.js`, `installments.js` que usan `message`).
- Rutas literales antes que parametrizadas (`/transfers` antes de `/:id`). Validar con `server/utils/validation.js`.
- Separación de servicios: Cuentas (`fx.js`, `accountQueries.js`, `ledger.js`) no importa nada de Cartera/Inversiones. Valuación patrimonial entra vía `server/services/assetValuation.js`.
- Comentarios en inglés; mensajes al usuario y errores en castellano rioplatense.
- Salidas externas autorizadas solo desde backend: `dolarapi.com`, `finnhub.io`, `api.openfigi.com`, `yahoo-finance2` (C3B), Binance público (C3B), `alphavantage.co`, `federalreserve.gov` (C7) y Gemini (C5). **Nunca enviar montos, precios, cuentas ni datos personales.** Keys en `.env`.

## 8. Frontend: convenciones

- Componentes funcionales + hooks. **Sin librerías nuevas**, sin `localStorage` ni estado global ajeno.
- HTTP solo vía `client/src/services/api.js`.
- Formateo solo con `formatMoney`, `formatQuantity`, `formatPct`, `formatDate` de `client/src/utils/format.js`. **No tocar `formatCurrency`**.
- Primitivas UI en `client/src/components/common/ui.jsx`. Tema oscuro: tarjetas `bg-slate-900 border border-slate-800 rounded-2xl`; positivo `text-emerald-400`; negativo `text-rose-400`; avisos ámbar.
- Íconos Lucide permitidos: `AlertTriangle, ArrowDownLeft, ArrowRight, ArrowUpRight, BarChart3, Calculator, Check, ChevronDown, ChevronRight, DollarSign, Edit3, History, Info, Landmark, Layers, Loader2, Percent, PieChart, Plus, RotateCcw, Save, Tags, Target, Trash2, TrendingDown, TrendingUp, Wallet, X`. Otros requieren consulta previa.
- Gráficos con `recharts`. Confirmaciones con `window.confirm(...)`. Modales: `inputMode="decimal"` para montos; alertar si hay `warnings`. Pestañas Cuentas y Cartera son foto al día de hoy (ignoran mes del Header).

## 9. Git y entrega

- Branch por fase (`00_FLUJO_DE_TRABAJO.md`) desde `main`. Un commit por tarea (`feat(scope): Tn …`). Último commit: `docs(scope): actualizar PROJECT_INDEX`.
- `git add` con **rutas explícitas** (prohibido `git add .` o `git add -A`).
- **PROHIBIDO push, merge o rebase sin autorización explícita del usuario.** Nunca usar `--force` ni `--no-verify`.
- Nunca commitear `data/*.db`, `uploads/*`, `.env` ni `node_modules/`.

## 10. Verificación obligatoria antes de reportar

1. `npm test` en verde (nunca modificar ni borrar tests para forzar el paso).
2. `npm run build` sin errores.
3. `npm --prefix client run lint` sin errores nuevos.
4. Reporte final con plantilla oficial de sección 6 de `00_FLUJO_DE_TRABAJO.md`.

## 11. Seguridad y privacidad

- Datos financieros reales: no imprimir en logs ni compartir externamente.
- No tocar `.env` ni credenciales. Mantener CORS y bind local.
- Comandos destructivos (`Remove-Item` en `data/`, `DELETE` masivos, seeds) exigen confirmación humana explícita.

## 12. Flujo Lean de 2 Sesiones (`/atomic` v6 — Co-Diseño + Ejecución Continua por Bloques)

> Arquitectura optimizada para *Prompt Caching* y cero burocracia de artefactos intermedios: **1 sesión de Co-Diseño (Chat 1)** + **1 sesión de Ejecución Continua por Bloques (Chat 2)** con validación determinista por consola.

1. **Memoria Ligera (`.MEMORY/`):**
   - `.MEMORY/architecture.md`: Invariantes de Dominio (Capa 1) y Stack (Capa 2) (< 60 líneas). Lectura obligatoria al iniciar cualquier sesión.
   - `.MEMORY/templates.md`: Contiene solo **Template U1** (Plan por Bloques + Handoff) y **Template U2** (Reporte Final de Cierre).
   - `.MEMORY/active_tasks.md`: Índice ligero de planes y su estado (`DISEÑO`, `EN_PROGRESO`, `COMPLETADO`).
   - **Prohibido** generar carpetas `tasks/Ti.md`, archivos `00_CONTEXTO_FASE.md`, `plan_tasks.md` separados o recibos intermedios `M1..M4`.

2. **Modelos y Exigencia Recomendados por Etapa:**

| Etapa | Sesión / Agente | Modelo Recomendado | Exigencia (*Effort*) | Responsabilidad |
| :--- | :--- | :--- | :---: | :--- |
| **1. Co-Diseño (`/atomic <ruta>`)** | **Chat 1** (Agente principal interactivo) | Gemini `Pro` / Claude `Opus` o `Sonnet` | **Alta (`High`)** | Lee `architecture.md`, `PROJECT_INDEX.md` y 3-6 archivos clave (sin scouts). Co-diseña con el usuario, define 2-4 Bloques Cohesivos (`B1..Bn`) en el documento del plan y emite el Handoff (**Template U1**). |
| **2. Ejecución (`/atomic continue`)** | **Chat 2** (1 solo Agente Ejecutor continuo) | Claude `Sonnet` / Gemini `Pro` | **Media (`Medium`)** | Ejecuta todos los bloques `B1..Bn` en la misma sesión reutilizando el *Prompt Cache*. Valida cada bloque por consola (`npm test`, `build`, `lint`) y hace 1 commit por bloque. |
| **Búsqueda Masiva (Opcional)** | Subagente `research` / `Explore` | Gemini `Flash` / Claude `Haiku` | **Baja (`Low`)** | Solo cuando se necesita localizar código en > 20 archivos sin ensuciar el Chat 1. |
| **Delegación Background (Opcional)** | 1 subagente `implementer` (`.agents/subagents/implementer.md`) | Gemini `Pro` / Claude `Sonnet` | **Media (`Medium`)** | Solo si el usuario pide ejecutar toda la fase en background sin abrir un Chat 2. Se invoca **1 sola vez para toda la fase**, nunca por archivo. |

3. **Ciclo Operativo en 2 Etapas:**
   - **Etapa 1 (Co-Diseño — Chat 1):** Exploración directa focalizada $\rightarrow$ resolución de dudas con el usuario $\rightarrow$ escritura de bloques `B1..Bn` (ej. *B1: Backend + Tests*, *B2: Frontend + Build/Lint*, *B3: Suite completa + `PROJECT_INDEX.md`*) $\rightarrow$ emisión del **Template U1 (Handoff Prompt)**.
   - **Etapa 2 (Ejecución Continua — Chat 2):** Un único agente ejecuta `B1..Bn` en secuencia $\rightarrow$ valida cada bloque con comandos reales en consola (0 subagentes auditores) $\rightarrow$ si un bloque falla 2 veces por contradicción del plan, frena y consulta al usuario $\rightarrow$ commit explícito por bloque $\rightarrow$ cierra con suite oficial (`npm test ; npm run build ; npm --prefix client run lint`) y **Template U2**.

4. **Variante Híbrida con LLMs Locales (`/atomic_local` — `.agents/skills/atomic_local/SKILL.md`):**
   - Convive con `/atomic` sin reemplazarlo. En la Etapa 1 (Nube) el agente co-diseña, genera el arnés inmutable de tests (`*_test.go` / `*.test.js` / `golden.json`) y arma `local_tasks.json`.
   - En la Etapa 2 (`/atomic_local continue`), `scripts/atomic_local_runner.py` levanta automáticamente `llama-server.exe` según la exigencia (`fast` $\rightarrow$ `Qwen3-8B`, `heavy` $\rightarrow$ `Qwen3-Coder-30B-A3B` MoE, o `cascade`), escribe los archivos en disco y ejecuta el bucle **Régimen C (`Single-Turn Reset & Inject`, $N^* = 3$)** en background (`BelowNormal`, `-t 5`, `GOMAXPROCS=5`). Guía de portabilidad a otros proyectos en `.agents/skills/atomic_local/PORTABILIDAD_PYTHON_GO.md`.

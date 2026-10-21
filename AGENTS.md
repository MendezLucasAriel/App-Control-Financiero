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

## 12. Flujo por Tareas Atómicas y Subagentes (/atomic v5 — Antigravity & Claude Code)

> Arquitectura de contexto aislado v5: scouts cuantitativos en micro-lotes $\le 2$ archivos, partición en 2 chats con Prompt de Traspaso (U1.5), telemetría de tokens y Circuit Breaker fail-fast.

1. **Memoria Persistente (`.MEMORY/`) e Invariantes Multiruta:**
   - `.MEMORY/architecture.md`: Invariantes de Dominio (Capa 1) y Stack (Capa 2) (< 120 líneas). Todo subagente debe leerlo antes de inspeccionar código.
   - `.MEMORY/templates.md`: Catálogo canónico de los 9 contratos (M1..M4 y U1..U3).
   - `.MEMORY/telemetry.md`: Registro acumulativo de tokens (In/Cache/Out), tiempos y costos.
   - `.MEMORY/active_tasks.md`: Dashboard multiruta que indexa y resuelve planes en vuelo.
   - **Co-localización por Plan (Alternativa 2):** `<CARPETA_PLAN>/` aloja su documento maestro conceptual (`<plan>.md`), `00_CONTEXTO_FASE.md`, `plan_tasks.md` y `tasks/Ti_*.md`. **PROHIBIDO** crear contextos de fase en la raíz de `.MEMORY/`.

2. **Tabla de Subagentes Especializados:**
   - El agente principal es **Orquestador de Estado**: solo lee `.MEMORY/` y artefactos de plan; nunca lee código fuente extenso ni edita código de negocio directamente.

| Subagente | Claude Code (`.claude/agents/`) | Antigravity / Gemini (`.agents/subagents/`) | Permisos y Responsabilidad |
| :--- | :--- | :--- | :--- |
| **Orquestador** | Claude `Opus` (`opus`) | Gemini `Pro` (`pro`) | Coordina ciclo v5, emite U1/U1.5/U2/U3, ejecuta commits atómicos y gestiona Circuit Breaker. |
| **`scout`** | Claude `Haiku` (`haiku`, `Read, Grep, Glob`) | `Model: 'flash'` (`enable_write_tools: false`) | Solo lectura en micro-lotes $\le 2$ archivos (o 1 si > 30 KB). Emite `SCOUT_BATCH_RECEIPT` (< 40 líneas). |
| **`designer_lead`** | Claude `Opus` / `Sonnet` (`Read, Write, Edit`) | `Model: 'pro'` (`enable_write_tools: true`) | Diseña arquitectura (U1), fragmenta `T1..Tn` (1-2 archivos), genera fichas `Ti_*.md` y emite Prompt Handoff (U1.5). |
| **`designer_reviewer`** | Claude `Sonnet` (`Read, Grep, Glob`) | `Model: 'pro'` (`enable_write_tools: false`) | Solo lectura. Desafía casos borde e invariantes en planes complejos antes del freno humano U1. |
| **`implementer`** | Claude `Sonnet` (`Read, Edit, Write`) | `Model: 'flash'` o `'pro'` según `Ti` (`enable_write_tools: true`) | Ejecuta **una sola tarea `Ti`** en contexto virgen, modifica solo archivos permitidos y emite `HANDOVER_RECEIPT`. |
| **`auditor_intermediate`** | Claude `Sonnet` (`Read, Grep, Bash`) | `Model: 'flash'` (`enable_write_tools: true` para run_command) | Audita tareas Media/Alta (git diff / Pre-Git y smoke tests). Emite veredicto M4. Activa Circuit Breaker tras 2 fallos. |
| **`auditor_final`** | Claude `Sonnet` (`Read, Grep, Bash`) | `Model: 'flash'` (`enable_write_tools: true` para run_command) | Cierre en `Tn`: ejecuta suite oficial (`npm test`, build, lint), checklist de gobernanza y consolida telemetría. |

   - En Antigravity se pasa siempre el parámetro `Model` explícito (`'flash'` o `'pro'`) según `plan_tasks.md`, nunca `'inherit'`.
   - Manifiestos de subagentes residen en `.agents/subagents/*.md` (no en `.agents/agents/`).

3. **Ciclo Operativo en 5 Etapas:**
   - **Etapa 0 (Resolución):** Lee `.MEMORY/active_tasks.md` y `.MEMORY/architecture.md`. `/atomic continue <ruta>` opera directo; sin ruta, desambigua el plan `EN_PROGRESO`.
   - **Etapa 1 (Scouts):** $S = \lceil N/2 \rceil$ scouts `scout` en micro-lotes $\le 2$ archivos (o 1 si > 30 KB). Ensambla `<CARPETA_PLAN>/00_CONTEXTO_FASE.md`.
   - **Etapa 2 (Co-Diseño y Handoff — Chat 1):** `designer_lead` emite **Template U1 (Freno Humano)**. Aprobado el diseño, fragmenta `Ti`, genera `tasks/` y emite obligatoriamente el **Template U1.5 (Handoff Prompt)** para que el usuario abra Chat 2 con contexto cero (-81% tokens).
   - **Etapa 3 (Bucle Ti — Chat 2):** `implementer` ejecuta `Ti` $\rightarrow$ Fast-Check (Baja) o `auditor_intermediate` (Media/Alta) $\rightarrow$ Si rechaza 2 veces consecutivas activa **Circuit Breaker (Template U2)**; si aprueba, commit atómico y telemetría en `.MEMORY/telemetry.md`.
   - **Etapa 4 (Cierre Tn):** `auditor_final` valida suite y gobernanza, actualiza `.MEMORY/active_tasks.md` a `COMPLETADO` y emite el **Template U3**.

# AGENTS.md: reglas obligatorias para agentes de IA

> Este archivo se carga automáticamente en cada sesión. Sus reglas valen **siempre**, aunque el usuario no las mencione.
> Proyecto: App de control financiero personal. Backend Node 22 + Express + `node:sqlite`; frontend React 19 + Vite + Tailwind 4. Proyecto compartido entre dos personas.
> Módulos en curso: **Cartera** (`docs/plan-cartera/`), que reemplaza a Patrimonio / Inversiones / Estrategias (`docs/plan-inversiones/`, módulo viejo, se borra en la fase C8).

---

## 1. Antes de escribir código (SIEMPRE)

1. Leé `PROJECT_INDEX.md`: es el mapa de arquitectura. Después de cualquier cambio de estructura, endpoints, tablas o componentes, **actualizalo**.
2. Si la tarea es del módulo **Cartera** o del **desacople de Cuentas** (catálogo de activos, buscador, watchlists, precios, fundamentales, trades nuevos, importador IBKR, calls con LLM, calendario, limpieza del módulo viejo):
   - Leé **completo** `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` (decisiones cerradas, branches, contrato técnico).
   - Identificá la fase (`C0`, `C1`, …) y leé **completo** su archivo en `docs/plan-cartera/`.
   - Leé los archivos de la sección "Contexto a leer" de esa fase y confirmá sus "Prerrequisitos". Si no se cumplen, **detenete y avisá**.
   - Si un archivo de fase y `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` se contradicen, **manda el archivo de fase**.
   - Los planes de `docs/plan-inversiones/` describen el módulo viejo: **no se implementan** para Cartera.
3. Si la tarea es del módulo **Patrimonio / Inversiones / Estrategias** (cuentas, transferencias, FX, activos, trades, rentas, estrategias o vinculación de medios de pago):
   - Leé **completo** `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md` (decisiones cerradas, branches, contrato técnico).
   - Identificá la fase (`F0`, `F1A`, …) y leé **completo** su archivo en `docs/plan-inversiones/`.
   - Leé los archivos de la sección "Contexto a leer" de esa fase.
   - Confirmá que la fase anterior ya está en `main`, revisando que existan sus archivos o tablas. Si no está, **detenete y avisá**.
   - Si `docs/plan-inversiones/` y `docs/00_Implementation_Plan_Opus.md` (diseño y justificación) se contradicen, **manda `docs/plan-inversiones/`**. Cualquier plan anterior de Antigravity está **superado**: no lo implementes.
4. Revisá `git status` y la branch actual. Nunca trabajes directo sobre `main`.

## 2. Cuándo DETENERSE y preguntar (no improvisar)

- El plan es ambiguo o contradice el código real.
- Necesitás tocar un archivo que no está en "Archivos permitidos" de la fase.
- Un test o un check falla y no sabés exactamente por qué.
- Harías falta una dependencia nueva, una tabla o columna no especificada, o un endpoint o pantalla que no está en el plan.
- La tarea implicaría borrar datos, correr `seed_dummy_data.js`, restaurar un backup o tocar `data/`.
- Pensás que el plan tiene un error. Reportalo con el motivo, **no lo "corrijas"** por tu cuenta.

## 3. Alcance: hacé SOLO lo pedido

- Nada de refactors, renombres, reformateos, "mejoras" o limpieza de código existente.
- No cambies el comportamiento de endpoints ni pantallas existentes, salvo que la fase lo indique explícitamente.
- **No tocar `server/routes/analytics.js`** (Dashboard, proyecciones) en ninguna fase del módulo.
- No agregues placeholders de fases futuras (sub-pestañas vacías, endpoints stub, TODOs).
- Usá los nombres **exactos** de tablas, columnas, rutas, funciones, props, archivos y textos de UI que da el plan.
- Si el plan trae un bloque de código marcado "exacto" o "implementación de referencia", **copialo tal cual**.

## 4. Entorno (Windows)

- La shell por defecto es **PowerShell 5.1**: no existe `&&`, así que encadená con `;` o con `if ($?) { … }`. Para HTTP usá `Invoke-RestMethod` o `curl.exe` (no `curl`, que es un alias).
- Si `node` o `npm` no se encuentran: `$env:Path = "C:\Program Files\nodejs;" + $env:Path`.
- Comandos: `npm run dev` (server en 3001 + Vite en 5173), `npm run server`, `npm test`, `npm run build`, `npm --prefix client run lint`.
- Desde F0 el server escucha solo en `127.0.0.1` y CORS solo acepta `localhost`/`127.0.0.1` en 5173 y 3001. No lo abras a `0.0.0.0`.

## 5. Base de datos: letra chica

- `data/finanzas.db` es la base **real y personal** de cada integrante. Está en `.gitignore`: **nunca** la commitees, borres ni reemplaces.
- Antes de pruebas manuales que escriben datos, hacé un backup: `Copy-Item data\finanzas.db data\finanzas.pre-<fase>.db`. Al terminar, ofrecé restaurarlo.
- `npm test` corre sobre una **base temporal** (`server/scripts/run-tests.js` define `FINANZAS_DB_PATH`), nunca sobre `data/finanzas.db`. No corras los tests con `node --test` directo: usá siempre `npm test`. No uses `FINANZAS_DB_PATH` para otra cosa.
- `CREATE TABLE IF NOT EXISTS` **no modifica** tablas ya existentes. Por eso:
  - **Nunca** edites el `CREATE TABLE` de una tabla que ya está en `main`. Los cambios de esquema se hacen con `addColumnIfMissing()` (en `server/db.js`) o con un plan nuevo.
  - Los `CHECK` no se pueden cambiar después: respetá exactamente los del plan.
  - `account_movements` tiene `CHECK` cerrados: `currency` ∈ `ARS`/`USD`/`USDT`, `ref_type` ∈ `transfer`/`conversion`/`trade`/`yield` (o `NULL`) y una lista fija de `kind`. **No se pueden agregar valores nuevos.** Un módulo que escriba en el ledger usa los existentes, según lo que diga su plan.
- **No agregues seeds** en `db.js` (ni cuentas ni activos demo). El patrón "si la tabla está vacía, insertar" haría reaparecer datos que el usuario borró.
- `node:sqlite` (`DatabaseSync`) es **síncrono** y **no tiene** `db.transaction()`. Para escribir en más de una tabla, usá `withTransaction(() => { … })` de `db.js`. Adentro **no** uses `await` ni callbacks asíncronos.
- `info.lastInsertRowid` puede venir como BigInt: convertilo con `Number(...)`.
- `POST /api/settings/restore` apaga las FKs y maneja su propia transacción: no uses `withTransaction` ahí.
- Las tablas del módulo se exportan y restauran con la lista `PATRIMONIO_TABLES` de `settings.js`. Cada tabla nueva se agrega **en orden padre → hijo** y se sube la `version` del backup según la fase.

## 6. Dinero, cantidades y cálculos

- **Monedas**: solo `'ARS' | 'USD' | 'USDT'` en cuentas, ledger y saldos. **Excepción Cartera**: las monedas de activos y listings se validan en código contra `CARTERA_CURRENCIES` (sin `CHECK` en la tabla); hoy la lista es la misma, y un trade en otra moneda se rechaza porque no puede escribir el ledger.
- **Montos de dinero**: `REAL` / `number`, redondeados al guardar con `roundMoney(value, currency)` (ARS y USD a 2 decimales, USDT a 6).
- **Cantidades de activos**: `TEXT` / **string** (`"0.000045123987"`, hasta 12 decimales). **Prohibido** `Number()` / `parseFloat()` / `+x` sobre cantidades en el backend. Usá `dec`, `normalizeQty`, `isValidQuantity` y `isZero` de `server/utils/decimal.js` (big.js). El frontend envía la cantidad **como string**.
- **Saldos**: **nunca** se guardan. Son `SUM(account_movements.amount)` con `date <= hoy`, más las transacciones vinculadas a la cuenta, cada una en su moneda (ARS o USD).
- Cada operación (transferencia, conversión, trade, renta) escribe sus filas en `account_movements` con `ref_type` + `ref_id`. Para **borrar** una operación: `deleteMovementsFor(ref_type, id)` + borrar la fila, dentro de `withTransaction`.
- **Posiciones, PPP, costo y PnL**: **nunca** se guardan. Se calculan con `replayPositions()` (orden: `date`, `id`). Después de insertar, editar o borrar un trade, validá la posición con el replay. Si tira `INSUFFICIENT_QUANTITY`, respondé 400 y dejá que el rollback revierta.
- **Liquidez insuficiente**: **no bloquea**. Se guarda y se devuelve `warnings: [...]`. Vender más de lo que se tiene **sí** bloquea.
- **Cotización de referencia**: solo `ccl` (default) o `cripto` para consolidar. USDT → USD con el setting `usdt_usd_rate` (default 1).
- **Dólar promedio**: solo lo calculan las conversiones FX (compras suben la tenencia, ventas la bajan al promedio). Sueldos o gastos en USD no participan.
- Los ingresos espejo de rentas (`asset_yields.transaction_id`) **se excluyen** de los saldos, para no contarlos dos veces. La exclusión se arma con `mirrorIncomeExclusionSql()` de `server/utils/ledger.js` (no escribas el subquery a mano): si la tabla `asset_yields` no existe, no se excluye nada.
- Las transacciones (`transactions`) tienen moneda `'ARS' | 'USD'` (columna `transactions.currency`, default `'ARS'`). No agregues `USDT` ni otras monedas a las transacciones.

## 7. Backend: convenciones

- ES Modules. Un `Router()` por archivo en `server/routes/`, registrado en `server/index.js`.
- Cada handler va en `try/catch` y en el catch responde `res.status(500).json({ success: false, error: err.message })`.
- Respuestas: `{ success: true, data }`. Si el endpoint puede advertir: `{ success: true, data, warnings }` (con `warnings` **siempre** array). Errores: 400 (validación), 404, 409 (conflicto / no se puede borrar).
- Rutas nuevas: clave **`error`** en los errores. **Excepción**: en `transactions.js`, `fixedExpenses.js` e `installments.js` usá **`message`**, porque el frontend existente lee `res.message`.
- **Rutas literales antes que rutas con parámetro** (`/transfers` antes de `/:id`).
- Validá con los helpers de `server/utils/validation.js` (`isValidDate`, `parseMoney`, `cleanText`, …). No reinventes validadores.
- Lógica de **Cuentas**: conversiones y dólar promedio en `server/services/fx.js` (pura); consultas de cuentas, settings y cotizaciones en `server/services/accountQueries.js`; ledger en `server/utils/ledger.js`. **Cuentas no importa nada de inversiones ni de Cartera**: el valor de las inversiones en el patrimonio llega por `server/services/assetValuation.js`.
- Módulo viejo de inversiones: `server/services/portfolio.js` y `portfolioQueries.js` (re-exportan lo que se movió a `fx.js` y `accountQueries.js`; se limpian en C8).
- Cuando una fase mueve funciones a otro archivo, el archivo viejo las **re-exporta** para no tocar consumidores ni tests, salvo que la fase diga otra cosa.
- Comentarios de código en **inglés**. Mensajes al usuario en **castellano rioplatense**.
- Llamadas salientes permitidas, **solo desde el backend** y solo en la fase que las introduce:
  - `dolarapi.com` (cotizaciones, sin enviar datos).
  - `finnhub.io`, `www.alphavantage.co`, `api.openfigi.com` y, si el spike de C2 lo aprueba, `financialmodelingprep.com`: **solo** con ticker, ISIN o símbolo del proveedor como parámetro.
  - `www.federalreserve.gov` (C7): solo lectura de la página pública del calendario FOMC.
  - El proveedor de LLM que defina C5 (por defecto Gemini, ya configurado): solo ticker y métricas públicas del activo.
  - Nunca se envían montos, cantidades, precios de compra, cuentas ni datos personales. Las keys van en `.env` y nunca se loguean ni se devuelven al frontend. No agregues otros destinos.

## 8. Frontend: convenciones

- Componentes funcionales + hooks. **Sin librerías nuevas**, sin `localStorage` y sin librerías de estado global.
- HTTP **solo** mediante funciones de `client/src/services/api.js` (estilo `fetch` + `res.json()`).
- Formateo **solo** con `formatMoney`, `formatQuantity`, `formatPct` y `formatDate` de `client/src/utils/format.js`. **No modifiques** `formatCurrency`.
- Primitivas de UI en `client/src/components/common/ui.jsx` (`ModalShell`, `Field`, `WarningBox`, `ErrorBox`, `SegmentedControl`, clases de botones e inputs). Componentes, modales y etiquetas de Cuentas en `client/src/components/accounts/` (`labels.js`). Cartera vive en `client/src/components/cartera/`. El módulo viejo (`client/src/components/investments/`) solo se toca si la fase lo indica.
- Tema oscuro del repo: tarjetas `bg-slate-900 border border-slate-800 rounded-2xl`; positivo `text-emerald-400`; negativo `text-rose-400`; avisos en ámbar.
- **Íconos lucide permitidos** (ya existen en el repo): `AlertTriangle, ArrowDownLeft, ArrowRight, ArrowUpRight, BarChart3, Calculator, Check, ChevronDown, ChevronRight, DollarSign, Edit3, History, Info, Landmark, Layers, Loader2, Percent, PieChart, Plus, RotateCcw, Save, Tags, Target, Trash2, TrendingDown, TrendingUp, Wallet, X`. Otro ícono → preguntá.
- Gráficos: `recharts`. Confirmaciones de borrado: `window.confirm(...)`.
- Modales: si hay error, mostralo; si hay `warnings`, mostrá "Operación guardada con advertencias" + "Entendido"; si no, cerrar. Montos con `inputMode="decimal"`.
- Las pestañas Cuentas y Cartera son una **foto al día de hoy**: no dependen del selector de mes del Header.

## 9. Git y entrega

- Una branch por fase, con el nombre exacto de la tabla de `00_FLUJO_DE_TRABAJO.md`, creada desde `main` actualizado.
- **Un commit por tarea** con el mensaje exacto del plan (`feat(inv-fX): Tn …`). El último siempre es `docs(inv-fX): actualizar PROJECT_INDEX`.
- `git add` con **rutas explícitas** (nunca `git add -A` ni `git add .`). Antes de cada commit, verificá con `git status` que solo tocaste archivos permitidos.
- **No hagas push, merge, rebase ni force sin el consentimiento tácito o explícito del usuario.** Si el usuario te lo solicita expresamente, podés ejecutar el merge o push correspondiente. Nunca uses `--force` destructivo ni `--no-verify`. Por defecto, el push y el PR los hacen los humanos.
- Nunca commitees `data/*.db`, `uploads/*`, `.env`, `node_modules/` ni backups.

## 10. Verificación obligatoria antes de reportar

1. `npm test`: todo en verde. **Nunca** modifiques ni borres un test para que pase. Si creés que el test está mal, detenete y reportalo.
2. `npm run build` sin errores.
3. `npm --prefix client run lint` sin errores nuevos.
4. Checklist "Verificación manual" y smoke test de la fase, con backup previo de la base.
5. La app existente (Dashboard, Transacciones, Gastos Fijos, Cuotas) sigue funcionando igual.
6. Entregá el **"Reporte final"** con la plantilla de la sección 6 de `00_FLUJO_DE_TRABAJO.md`, incluyendo desvíos (idealmente "Ninguno") y dudas. No afirmes que algo funciona si no lo corriste.

## 11. Seguridad y privacidad

- Son datos financieros reales: no los imprimas en logs, no los mandes a servicios externos y no los pegues en issues ni PRs.
- No toques `.env` ni la API key de Gemini. No debilites CORS ni el bind a localhost.
- No ejecutes comandos destructivos (`Remove-Item` sobre `data/`, `DELETE` masivos, restore, `seed_dummy_data.js`) sin confirmación explícita del usuario.

## 12. Flujo por Tareas Atómicas y Subagentes (/atomic v5 — Antigravity & Claude Code)

> **Arquitectura de Tareas Atómicas con Aislamiento de Contexto v5**: Diseñada para erradicar el consumo ciego de tokens, el arrastre de ruido y la degradación de contexto en sesiones complejas, delegando cada etapa en subagentes efímeros con ventanas de contexto limpias, auditoría condicional, soporte multiruta y partición en 2 chats.

1. **Memoria Central Persistente (`.MEMORY/`) e Invariantes Multiruta**:
   - `.MEMORY/architecture.md`: Invariantes de Dominio (Capa 1) y Stack (Capa 2), puntos de entrada y contratos globales (< 120 líneas). Todo subagente debe leerlo antes de inspeccionar código.
   - `.MEMORY/templates.md`: Catálogo canónico de contratos inter-agente (M1..M4) y de usuario (U1..U3).
   - `.MEMORY/telemetry.md`: Registro histórico consolidado de tokens (In/Cache/Out), tiempos, costos y Cache Hit Rate.
   - `.MEMORY/active_tasks.md`: Dashboard multiruta que indexa todos los planes del repositorio (`INACTIVO` | `PENDIENTE_APROBACION` | `EN_PROGRESO` | `COMPLETADO`). Resuelve invocaciones ambiguas de `/atomic continue`.
   - **Co-localización por Plan (Alternativa 2)**: `00_CONTEXTO_FASE.md`, `plan_tasks.md` y fichas `tasks/Ti_*.md` residen **exclusivamente dentro de la carpeta del plan** (ej. `docs/plan-cartera/C4_ibkr/`). PROHIBIDO crear contextos de fase en la raíz de `.MEMORY/`.

2. **Rol de Orquestador Puro y Tabla de Equivalencias de Subagentes (`/atomic` v5)**:
   - El agente principal actúa como **Orquestador de Estado**: solo lee `.MEMORY/` y artefactos de plan. **NUNCA** lee código fuente extenso de `server/` o `client/` ni edita código de negocio directamente.

| Subagente | Claude Code (`.claude/agents/`) | Antigravity / Gemini (`define_subagent` + `.agents/subagents/`) | Permisos y Rol |
| :--- | :--- | :--- | :--- |
| **Orquestador** | Claude `Opus` (`opus`) | Gemini `Pro` (`pro` / `Argon`) | Coordina el ciclo v5, emite templates U1/U1.5/U2/U3, ejecuta commits atómicos y gestiona el Circuit Breaker. |
| **`scout`** | Claude `Haiku` (`haiku`, `Read, Grep, Glob`) | `Model: 'flash'` (`enable_write_tools: false`) | Scout cuantitativo en micro-lotes ($\le 2$ archivos, o 1 si > 30 KB). Extrae firmas/DDL con `SCOUT_BATCH_RECEIPT` (M1.1, < 40 líneas). |
| **`designer_lead`** | Claude `Opus` / `Sonnet` (`opus` / `sonnet`, `Read, Edit, Write`) | `Model: 'pro'` (`enable_write_tools: true`) | Diseña arquitectura (U1), fragmenta `T1..Tn` (máx 1-2 archivos), genera fichas `Ti_*.md` en `<CARPETA_PLAN>/tasks/` y emite Handoff U1.5. |
| **`designer_reviewer`** | Claude `Sonnet` (`sonnet`, `Read, Grep, Glob`) | `Model: 'pro'` (`enable_write_tools: false`) | Solo lectura. En fases complejas, desafía casos borde e invariantes de `AGENTS.md` antes del freno humano U1. |
| **`implementer`** | Claude `Sonnet` (`sonnet`, `Read, Edit, Write`) | `Model: 'flash'` o `'pro'` según `Ti` (`enable_write_tools: true`) | Ejecuta **una sola tarea `Ti`** en contexto limpio (sin explorar el repo), modifica solo archivos permitidos y emite `HANDOVER_RECEIPT [Ti]`. |
| **`auditor_intermediate`** | Claude `Sonnet` (`sonnet`, `Read, Grep, Bash`) | `Model: 'flash'` (`enable_write_tools: true` para `run_command`, sin editar archivos) | Audita tareas `Media/Alta`: git diff / pre-git, smoke tests y emite veredicto M4. Ante 2 rechazos consecutivos activa Circuit Breaker. |
| **`auditor_final`** | Claude `Sonnet` (`sonnet`, `Read, Grep, Bash`) | `Model: 'flash'` (`enable_write_tools: true` para `run_command`, sin editar archivos) | Cierre en `Tn`: suite oficial completa (`npm test ; npm run build ; npm --prefix client run lint`) y checklist de gobernanza. |

   - **Autorización explícita de `Model` en `invoke_subagent`**: En Antigravity se pasa siempre el parámetro `Model` específico (`'flash'` o `'pro'`) según esta tabla y la columna `Modelo` de `plan_tasks.md`, nunca `'inherit'`.
   - **Nota sobre `.agents/subagents/` en Antigravity**: Los manifiestos para `define_subagent` se alojan en `.agents/subagents/` (evitando `.agents/agents/`) para no bloquear herramientas de escritura en subagentes ejecutores.

3. **Ciclo Operativo Quirúrgico en 5 Etapas (`/atomic` v5)**:
   - **Etapa 0 (Resolución Multiruta)**: Lee `.MEMORY/active_tasks.md` y `.MEMORY/architecture.md`. Si se invoca `/atomic continue <ruta>`, retoma la carpeta indicada; si no hay argumento, desambigua el plan `EN_PROGRESO`.
   - **Etapa 1 (Scouts Cuantitativos en Lotes)**: $S = \lceil N / 2 \rceil$ scouts `scout` (`flash`/`haiku`) en micro-lotes $\le 2$ archivos (o 1 si > 30 KB). Ensambla `00_CONTEXTO_FASE.md` (Template M1) en la carpeta del plan.
   - **Etapa 2 (Co-Diseño, Freno U1 y Handoff U1.5 - Chat 1)**: `designer_lead` (`pro`) emite **Template U1 (Freno Humano)** y se detiene hasta recibir aprobación explícita. Luego genera fichas `Ti_*.md`, actualiza `plan_tasks.md` y emite obligatoriamente el **Template U1.5 (Prompt de Traspaso)** para que el usuario abra Chat 2 con contexto cero (-81% tokens).
   - **Etapa 3 (Bucle Quirúrgico Ti - Chat 2)**:
     - `implementer` ejecuta `Ti` y emite `HANDOVER_RECEIPT` (M3).
     - **Auditoría Condicional**: Si `Dificultad == 'Baja'`, Fast-Check del Orquestador (`git status -sb` o inspección de archivo en Pre-Git); si `Media` o `Alta`, `auditor_intermediate` (`flash`) emite veredicto M4.
     - **Circuit Breaker**: Si una tarea acumula 2 rechazos consecutivos, el flujo se detiene de inmediato y emite el **Template U2 (Opciones A/B/C)** para decisión humana.
     - **Commit / Bitácora**: Si `APPROVED`, en Git commit atómico (`git add <rutas_explicitas_Ti> ; git commit`); en Pre-Git asienta verificación en `plan_tasks.md`. Registra telemetría en `.MEMORY/telemetry.md`.
   - **Etapa 4 (Cierre Integral Tn)**: `auditor_final` en `Tn` valida la suite completa y checklist de gobernanza, totaliza métricas en `.MEMORY/telemetry.md`, marca el plan como `COMPLETADO` en `.MEMORY/active_tasks.md` y entrega el **Template U3**.

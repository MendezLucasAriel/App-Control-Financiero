# 00 · Flujo de trabajo, reglas y contrato común (Cartera)

> **Leé este archivo COMPLETO antes de cualquier fase.** Todas las fases (`C0` … `C8`) asumen que conocés estas reglas y el contrato técnico común (sección 5).
> El diseño, la investigación de APIs y la justificación de cada decisión están en [`01_DECISIONES_Y_MODELO.md`](01_DECISIONES_Y_MODELO.md). Las ideas originales y las fases ya cerradas (`C0..C5`) están archivadas en [`archivo/`](archivo/).
> La especificación técnica del motor cuantitativo de valuación (DCF de 6 regímenes, múltiplos P/E, valor intrínseco, margen de seguridad y zonas de compra) está en [`SPEC_VALUACION_DCF.md`](SPEC_VALUACION_DCF.md).
> La especificación de la arquitectura de auditoría LLM de 3 pasadas está en [`SPEC_ARQUITECTURA_LLM_3_PASADAS.md`](SPEC_ARQUITECTURA_LLM_3_PASADAS.md), y los proveedores fundamentales SEC EDGAR en [`SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md`](SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md).
> Este directorio es la **especificación ejecutable**: si un archivo de fase y `01_DECISIONES_Y_MODELO.md` se contradicen, **manda el archivo de fase**. Si un archivo de fase contradice el código real, **no se corrige solo: se frena y se avisa**.
> Los planes de `docs/plan-inversiones/` describen el módulo viejo: sirven como referencia de estilo y de código existente, pero **no se implementan**.

---

## 1. Decisiones tomadas (cerradas, no reabrir)

Validadas por el usuario el 2026-10-15. El detalle y las alternativas descartadas están en `01_DECISIONES_Y_MODELO.md` §5 y §6.

| # | Decisión | Cómo se aplica |
|---|---|---|
| D1 | El broker de Cartera **es una cuenta de Cuentas** | `cartera_trades.account_id` → `accounts(id)`. No existe tabla de brokers propia. |
| D2 | Cuentas **no importa** Cartera | El patrimonio (`GET /api/accounts/net-worth`) pide el valor de las inversiones a un **proveedor registrado** (`server/services/assetValuation.js`). Sin proveedor → `assets = 0`. Se crea en C0. |
| D3 | La exclusión de `asset_yields` en `ledger.js` **tolera que la tabla no exista** | Helper `mirrorIncomeExclusionSql()` en `ledger.js` (C0). |
| D4 | Los trades **mueven el ledger** de la cuenta broker | Compra: −(cantidad × precio + comisión). Venta: +(cantidad × precio − comisión). `kind = 'trade_buy' \| 'trade_sell'`. El `ref_type` se fija en C3 (ver D18). |
| D5 | Monedas de Cartera **sin `CHECK`**, validadas en código | Constante `CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT']`. No se aceptan trades en otra moneda, porque `account_movements.currency` solo admite ARS/USD/USDT. |
| D6 | Fuentes de precio: **Finnhub → Alpha Vantage → manual** | Sin Yahoo Finance. Sin integración con IBKR para precios. |
| D7 | **ROIC y FCF yield se calculan** | Con `INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW` y `OVERVIEW` de Alpha Vantage, una vez por trimestre (C2). |
| D8 | El import de IBKR **no da de alta activos solo** | Fila `unmapped` → el usuario registra el activo con el buscador prellenado con el ISIN. |
| D9 | Import IBKR **por archivo** | Activity Flex Query en CSV subido a mano. Sin Flex Web Service por ahora. |
| D10 | Dividendos y retenciones de IBKR **fuera del alcance inicial** | — |
| D11 | Activos viejos `bond`/`fci`/`plazo_fijo` | **Sin efecto**: el módulo viejo está vacío en las dos bases y no se migra nada (ver D18). |
| D12 | Estrategias y rebalanceo **se descartan** | Se borran en C8, con backup previo. |
| D13 | LLM para calls: **Gemini** por defecto | Detrás de una interfaz `llmProvider` para poder cambiarlo (C5). |
| D14 | "HOLD → ROTAR" **solo con candidatas de la watchlist** | A la LLM se le mandan métricas públicas; nunca pesos ni montos del usuario sin opt-in. |
| D15 | Refresco | Precios al abrir la pestaña (TTL 15 min); fundamentales en rotación con presupuesto diario; botón "Actualizar". |
| D16 | Reuniones de la Fed: **página oficial + carga manual de respaldo** | Botón que lee `federalreserve.gov` y el usuario confirma antes de guardar (C7). |
| D17 | AGENTS.md y PROJECT_INDEX **se corrigen en C0** | Ver `02_CAMBIOS_AGENTS.md`. |
| D18 | Movimientos de `cartera_trades` con **`ref_type = 'trade'`** | `ref_id = cartera_trades.id`. Desde C3 el módulo viejo queda en solo lectura para operaciones, y Cartera no registra operaciones si `asset_trades` tiene filas. Sin migración (módulo viejo vacío en las dos bases). |
| D19 | `npm test` **corre sobre una base temporal** | Variable `FINANZAS_DB_PATH` + `server/scripts/run-tests.js` (C0). |
| D20 | Tests de código que se mueve o se borra | Se **mueven** tal cual con su función; se **borran** solo los del código que se borra, listados por nombre en la fase (C8). Excepción escrita en AGENTS.md §10 desde C8. |
| D21 | Tablas del módulo viejo | Se **renombran** con sufijo `_old` en C8 (no se borran) y salen del backup. |
| D22 | Plataforma preferida por cotización con auto-desbloqueo (Opción A) | Cada cotización soporta una cuenta habitual (`default_account_id`). En `TradeModal` se preselecciona sin bloquear. Si se opera en otra cuenta, se auto-desbloquea a `NULL` (Opción A). Selector opcional en alta (Paso 2) y en catálogo (C3.1/C3.2). |

### 1.1 Decisiones que se toman más adelante

Ninguna: todas las decisiones del Paso 1 y del Paso 2 están cerradas. Si una fase necesita algo que no está decidido acá ni en su archivo, **se frena y se pregunta**.

---

## 2. Branches y orden de ejecución

Una branch por fase. **Secuenciales**: se crean desde la branch de integración `feat/cartera_de_inversiones_v2` (que a su vez parte de `main`). No se crea la siguiente branch hasta que la anterior esté mergeada en `feat/cartera_de_inversiones_v2`. Una vez completadas y probadas todas las fases de Cartera, `feat/cartera_de_inversiones_v2` se mergea a `main`.

| Orden | Archivo | Branch | Depende de | Tamaño | Estado del archivo |
|:---:|---|---|---|:---:|---|
| 1 | `archivo/C0_desacople_cuentas.md` | `feat/cartera-c0-desacople-cuentas` | — | L | Implementado (archivado) |
| 2 | `archivo/C1_catalogo_buscador.md` | `feat/cartera-c1-catalogo` | C0 | L | Implementado (archivado) |
| 3 | `archivo/C2_precios_fundamentales.md` | `feat/cartera-c2-precios` | C1 | L | Implementado (archivado) |
| 4 | `archivo/C3_posiciones_trades.md` | `feat/cartera-c3-trades` | C2 | L | Implementado (archivado) |
| 4.1 | `archivo/C3_1_plataforma_preferida.md` | `feat/cartera-c3-trades` | C3 | S | Implementado (archivado) |
| 4b | `archivo/C3B_mercados_adicionales_crypto_etf_cedear.md` | `feat/cartera-c3b-mercados` | C3 | M | Implementado (archivado) |
| 5 | `archivo/C4_importador_ibkr.md` + `archivo/C4B_autoregistro_activos_ibkr.md` | `feat/cartera-c4-ibkr` | C3B | M | Implementado (archivado) |
| 6 | `archivo/C5_apis_dcf_llm.md` | `feat/cartera-c5-apis-dcf-llm` | C4 | XL | Implementado (archivado) |
| 7 | `C6_CORE_SATELLITE_PLAN.md` | `feat/cartera-c6-core-satellite` | C5 | XL (E1–E10) | **Activo · E1–E9 hechas, sigue E10** |
| 7.2 | `C6_comite_estrategias_llm.md` | *(pendiente)* | C6 | M | Especificación (+ repaso APIs/IA post-C6) |
| 7.3 | `C6_radar_oportunidades.md` | *(pendiente)* | C6 | L | Borrador de diseño |
| 8 | `C7_calendario.md` | `feat/cartera-c7-calendario` | C6 | M | Escrito |
| 9 | `C8_limpieza.md` | `feat/cartera-c8-limpieza` | C7 | M | Escrito |

> **Nota sobre la secuencia de trabajo de C6 (Core-Satellite, Rendimiento IBKR, Riesgo/Correlación, APIs/IA y Radar):**
> 1. **C6 Core-Satellite (`C6_CORE_SATELLITE_PLAN.md` · branch única `feat/cartera-c6-core-satellite`):** Reemplaza al plan inicial archivado en `archivo/C6_vistas.md`. Se ejecuta en 10 etapas secuenciales mediante commits en la misma branch: `E1` Auditoría/Terceros/DCA/Posiciones/Layout ancho ✅ → `E2` Motor Core-Satellite/Bandas ±m/Cash Reservado/Perfiles/Estrategia ✅ → `E3` Convicción/Playbook/Snapshot `.md` Privado ✅ → `E4` Catálogo en lote/Roles customizables/Plantilla virtual/Variación diaria ✅ → `E5` Watchlists Radar/Operaciones reales/Capital Propio vs. Ganancias ✅ → `E6` 6ª pestaña `Rendimiento` estilo IBKR (`Valor` + `TWR vs. Benchmark` con granularidad customizable) ✅ → `E7` Mini-fix API ETFs UCITS Irlanda ✅ → `E8` Drawdown ("Estómago de Cartera") & Rangos extendidos (`2a..10a, DTD`) ✅ → `E9` Matriz de Correlación Multi-Mercado (`Diario / Semanal / Mensual`) & Selecciones Guardadas (`cartera_correlation_sets`, backup `v1.13`) ✅ → `E10` Estandarización de Filtros en `Rendimiento` (Barra Global Única Opción B + desacople opcional en Correlación + Sync unificado + fix overflow `min-w-0`).
> 2. **Post-C6 · Repaso de Consultas API e IA + C6.2 Comité Macro IA (`C6_comite_estrategias_llm.md`):** Revisión integral de proveedores de mercado/fundamentales + Comité Macro consumiendo el `publicPortfolioSnapshot` generado en C6-E3 (`MANTENER`, `ACUMULAR`, `REBALANCEAR`, `ROTAR`).
> 3. **C6.3 Radar de Oportunidades (`C6_radar_oportunidades.md`):** Screener quantamental masivo con SEC EDGAR + Yahoo Finance sobre ~500 empresas del mercado con auditoría LLM on-demand.

**Archivos "calientes":** `App.jsx`, `Header.jsx`, `api.js`, `db.js`, `settings.js`, `index.js`, `package.json` y `PROJECT_INDEX.md` se tocan en varias fases. Si uno de ustedes trabaja en otra feature en paralelo, coordinen para no editarlos a la vez, o mergeen `feat/cartera_de_inversiones_v2` en la branch antes de abrir el PR.

---

## 3. Flujo por branch (checklist humano)

```text
0. (UNA sola vez, antes de C0)
   Crear la branch de integración desde main:
      git checkout main
      git pull
      git checkout -b feat/cartera_de_inversiones_v2
   Commitear en ella la carpeta docs/plan-cartera/, para que los agentes la lean.
   Resolver antes los cambios sin commitear ajenos al plan.

Por cada fase:
1. git checkout feat/cartera_de_inversiones_v2
   git pull (si aplica)
   git checkout -b <branch de la tabla>
2. Backup de tu base local:  Copy-Item data\finanzas.db data\finanzas.pre-<fase>.db
   (desde C0, npm test ya no escribe en esta base; el backup protege las pruebas manuales)
3. Darle al agente el PROMPT de la sección 4 (cambiando el nombre del archivo).
4. El agente implementa tarea por tarea: 1 commit por tarea, sin push.
5. Revisar el "Reporte final" del agente (sección 6) y correr vos mismo:
      npm test
      npm run build
      npm --prefix client run lint
   y el checklist "Verificación manual" del archivo de la fase.
6. (Recomendado) Pedirle a Claude Code que revise la branch contra el archivo de la fase:
      "Revisá el diff de esta branch contra docs/plan-cartera/<archivo>.md
       y marcá desvíos, faltantes y bugs."
7. git push -u origin <branch>
   Abrir PR hacia feat/cartera_de_inversiones_v2 con la plantilla de la sección 7.
8. El OTRO integrante revisa el PR (no el que lo generó) y mergea con "Create a merge commit".
9. Borrar la branch remota. Volver al paso 1 con la fase siguiente.

Al finalizar la última fase (C8):
10. Abrir el PR final de feat/cartera_de_inversiones_v2 hacia main con verificación completa.
```

> ⚠️ **Base de datos local y DDL**: `CREATE TABLE IF NOT EXISTS` no modifica tablas ya creadas. Si **después de mergear** hay que corregir una tabla (columna, CHECK), **no se edita el `CREATE TABLE`**: se agrega una migración con `addColumnIfMissing` o se pide un plan específico. Cada uno de ustedes tiene su propia `data/finanzas.db`.

---

## 4. Prompt para el agente (copiar y pegar, cambiando `<ARCHIVO>`)

```text
Vas a implementar UNA fase del módulo Cartera del proyecto App-Control-Financiero.

Antes de escribir código:
1. Leé completo AGENTS.md.
2. Leé completo docs/plan-cartera/00_FLUJO_DE_TRABAJO.md (reglas + contrato común).
3. Leé completo docs/plan-cartera/<ARCHIVO>.md (la fase a implementar).
4. Leé los archivos listados en la sección "Contexto a leer" de esa fase.
5. Confirmá que la fase anterior está en feat/cartera_de_inversiones_v2 (sección "Prerrequisitos" de la fase).
   Si no está, detenete y avisame.

Reglas:
- Implementá las tareas EN ORDEN. Después de cada tarea: corré los checks de esa tarea,
  hacé `git status` para confirmar que solo tocaste archivos permitidos, y hacé UN commit
  con el mensaje exacto indicado en la tarea, usando `git add` con rutas explícitas.
- Solo podés crear/modificar/mover los archivos de la sección "Archivos permitidos".
- Si la tarea trae un bloque marcado "exacto", copialo tal cual.
- No agregues nada que no esté pedido (ni endpoints, ni campos, ni pantallas, ni refactors).
- Si algo del plan es ambiguo, contradice el código existente o un check falla y no sabés
  por qué: DETENETE y preguntame. No improvises.
- No hagas push ni merge.
Al terminar, respondé con el "Reporte final" de la sección 6 del archivo 00.
```

---

## 5. Contrato técnico común (vale para TODAS las fases)

Todo lo de `AGENTS.md` sigue valiendo. Esta sección agrega lo específico de Cartera.

### 5.1 Backend
- Convenciones de AGENTS.md §7: ES Modules, un `Router()` por archivo, `try/catch` con 500, `{ success: true, data }`, `warnings` siempre array, errores con clave **`error`**, rutas literales antes que con parámetro, validación con `server/utils/validation.js`.
- No tocar `server/routes/analytics.js` en ninguna fase.
- **Prefijo de tablas nuevas:** `cartera_`. Conviven con las viejas (`investment_assets`, `asset_trades`, …) hasta C8.
- **Prefijo de rutas nuevas:** `/api/cartera/...`, en archivos `server/routes/cartera*.js`.
- Lógica pura (sin `db`) en `server/services/`, testeable con `node:test`. Consultas en un archivo `*Queries.js` aparte.
- **Cuentas no importa nada de Cartera** (D2). Si Cartera necesita algo de Cuentas, lo importa de `server/services/accountQueries.js`, `server/services/fx.js` o `server/utils/ledger.js` (los tres existen desde C0).
- **Código movido:** cuando una fase mueve funciones a un archivo nuevo, el archivo viejo las **re-exporta** (`export { … } from './nuevo.js';`) para no tocar a los consumidores ni a los tests viejos. Los re-exports se limpian en C8.

### 5.2 Tipos y formatos
| Concepto | Regla |
|---|---|
| Monedas de ledger y saldos | `'ARS' \| 'USD' \| 'USDT'` (`CURRENCIES` de `validation.js`). |
| Monedas de Cartera | `CARTERA_CURRENCIES` (D5). Validación en código, **sin `CHECK`** en la tabla. |
| Montos de dinero | `REAL` / `number`, `roundMoney(value, currency)` al guardar. |
| Cantidades de activos | `TEXT` / string, `normalizeQty`, `isValidQuantity`, big.js. Prohibido `Number()`/`parseFloat()` en el backend. |
| Posiciones, PPP, P&L | **Nunca se guardan**: replay ordenado por `date`, `time`, `id`. |
| Fechas | `'YYYY-MM-DD'`. Horas de eventos en UTC (`event_time_utc`); la UI las muestra en hora de Buenos Aires. |
| Hora de trades de IBKR | Se guarda como viene (hora de Nueva York) en `time`; la UI la convierte. |

### 5.3 Llamadas salientes y privacidad
- Solo desde el **backend**. Nunca desde el navegador.
- Destinos permitidos (según `02_CAMBIOS_AGENTS.md`): `dolarapi.com` (existente), `finnhub.io`, `www.alphavantage.co`, `api.openfigi.com`, `financialmodelingprep.com` (opcional, si el spike de C2 lo justifica), `www.federalreserve.gov` (C7) y el proveedor de LLM (C5).
- Parámetros permitidos: **ticker, ISIN, símbolo del proveedor**. Nunca cantidades, precios de compra, cuentas, montos ni nombres de cuentas.
- Keys en `.env` (`FINNHUB_API_KEY`, `ALPHAVANTAGE_API_KEY`, `OPENFIGI_API_KEY`, `FMP_API_KEY`). Si falta una key, esa fuente se saltea y la UI muestra un aviso; la app no se rompe.
- Las keys nunca se loguean ni se devuelven al frontend.

### 5.4 Tests y base de datos
- Desde C0, `npm test` corre sobre una base temporal (`FINANZAS_DB_PATH`, D19). Igual: **nunca** modificar ni borrar un test para que pase.
- Las pruebas manuales siguen usando `data/finanzas.db`: backup antes, ofrecer restaurarlo al final.
- Tablas nuevas → se agregan a `PATRIMONIO_TABLES` de `settings.js` en orden padre → hijo y se sube la `version` del backup (la fase indica a cuál).

### 5.5 Frontend
- Convenciones de AGENTS.md §8: hooks, sin librerías nuevas, sin `localStorage`, HTTP solo vía `client/src/services/api.js`, formateo solo con `client/src/utils/format.js`.
- Primitivas de UI desde `client/src/components/common/ui.jsx` (existe desde C0).
- Componentes de Cuentas en `client/src/components/accounts/` (desde C0). Cartera vive en `client/src/components/cartera/` (desde C1).
- Íconos: solo la lista de AGENTS.md §8. Otro ícono → preguntar.
- La pestaña Cartera es una **foto al día de hoy**: no depende del selector de mes del Header.

---

## 6. Plantilla de "Reporte final" (la completa el agente)

```markdown
## Reporte final – <FASE>
**Branch:** <nombre>
**Commits:** (salida de `git log --oneline feat/cartera_de_inversiones_v2..HEAD`)

### Tareas
- [x] T1 …  (repetir por cada tarea)

### Checks
- npm test: <PASS/FAIL + cantidad de tests>
- npm run build: <PASS/FAIL>
- npm --prefix client run lint: <PASS/FAIL + warnings nuevos>
- Verificación manual: <qué casos corrí y resultado>

### Archivos tocados
(salida de `git diff --stat feat/cartera_de_inversiones_v2..HEAD`)

### Desvíos del plan
<"Ninguno" o lista con el motivo de cada uno>

### Dudas / cosas que no pude resolver
<lista>
```

---

## 7. Plantilla de PR

```markdown
## <FASE> – <título>
Implementa `docs/plan-cartera/<ARCHIVO>.md`.

### Checklist
- [ ] Solo se tocaron archivos permitidos
- [ ] `npm test` pasa
- [ ] `npm run build` pasa
- [ ] `npm --prefix client run lint` sin errores nuevos
- [ ] Verificación manual de la fase completa
- [ ] PROJECT_INDEX.md actualizado
- [ ] Backup/restore probado (si la fase agrega tablas)

### Reporte del agente
<pegar reporte final>
```

---

## 8. Convención de commits
`feat(cartera-<fase>): T<n> <descripción corta>`. Ejemplo: `feat(cartera-c0): T2 servicio fx y consultas de cuentas`.
Las tareas solo de documentación usan `docs(cartera-<fase>): …` y las que solo agregan tests, `test(cartera-<fase>): …`. El último commit de cada fase es siempre `docs(cartera-<fase>): actualizar PROJECT_INDEX`.

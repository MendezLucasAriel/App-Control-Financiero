# Plan Maestro · Cartera C6 Core-Satellite (10 Etapas · `E1` a `E10` en Branch Única)

> **Estado:** `EN_PROGRESO (E1..E9 COMPLETADAS · E10 LISTA PARA EJECUTAR)`
> **Branch única de todo C6:** `feat/cartera-c6-core-satellite` (creada limpia desde `feat/cartera_de_inversiones_v2` HEAD `41ef2b0`, sin mergear la vieja `feat/cartera-c6-vistas`). Todas las etapas (`E1` a `E10`) se implementan con commits secuenciales sobre **esta misma branch** (1 chat limpio por etapa para cuidar contexto y *Prompt Cache*).
> **Rescate aplicado en E1 (`temp/rescate_c6/`):** 5 archivos sólidos y puros de `feat/cartera-c6-vistas` ya integrados en `E1-B1` y `E1-B2`.
> **Metodología:** `/atomic` v6 Lean (Bloques Cohesivos `B1..B3` por etapa, 1 ejecutor continuo por etapa con validación determinista por consola).
> **Reglas obligatorias:** `AGENTS.md`, `.MEMORY/architecture.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`.

---

## 0. Base Limpia y Archivos Rescatados (`temp/rescate_c6/`)

En `feat/cartera_de_inversiones_v2`, `CarteraView.jsx` solo tiene 3 pestañas (`Catálogo | Watchlists | Operaciones`). Al no mergear `feat/cartera-c6-vistas`, construimos directamente las **5 pestañas limpias y definitivas** sin vistas viejas duplicadas que limpiar después:
- **Etapa 1 (`C6-E1`):** suma **`Posiciones`** (4 pestañas: `Posiciones | Catálogo | Watchlists | Operaciones`), fix ancho `max-w-[1600px]`, `MetricCells` en `Posiciones` y `Watchlists`, custodia de terceros por persona (`Juli`/`Luna`) + doble línea en Dashboard (`NetWorthStrip`), PPP unitario y métricas DCA del ciclo actual.
- **Etapa 2 (`C6-E2`):** suma **`Estrategia`** como vista por defecto (5 pestañas definitivas: `Estrategia | Posiciones | Catálogo | Watchlists | Operaciones`), árbol 2 niveles en `cartera_categories`, perfiles comparables, bandas con margen simétrico `±m` (`En Piso / En Techo`), Cash Libre + Cash Reservado, sub-distribución interna base 100%, doble tope individual + doble exposición sectorial, y agrupación `Por Bloque Estratégico` en `Posiciones`.
- **Etapa 3 (`C6-E3`):** `conviction_tier` + `exit_rule` ortogonales a `my_call`, panel **Playbook & Hoja de Ruta** en `Estrategia`, y **Exportador Snapshot `.md`** (Modo Privado solo `%` por defecto / Modo Completo opcional) alineado al futuro Comité Macro Nivel 2 (`C6_comite_estrategias_llm.md`).

### Archivos rescatados en `temp/rescate_c6/` (persisten en local al cambiar de branch)
| Origen en `temp/rescate_c6/` | Destino en la nueva branch | Cuándo se copia |
| :--- | :--- | :---: |
| `temp/rescate_c6/server/services/carteraPortfolio.js` | `server/services/carteraPortfolio.js` *(base a extender en E1-B1)* | `E1-B1` |
| `temp/rescate_c6/server/services/carteraPortfolio.test.js` | `server/services/carteraPortfolio.test.js` *(conservar tests base + agregar casos E1)* | `E1-B1` |
| `temp/rescate_c6/server/routes/carteraPortfolio.js` | `server/routes/carteraPortfolio.js` *(base a extender en E1-B1)* | `E1-B1` |
| `temp/rescate_c6/server/routes/carteraPortfolio.test.js` | `server/routes/carteraPortfolio.test.js` *(conservar tests base + agregar casos E1)* | `E1-B1` |
| `temp/rescate_c6/client/src/components/cartera/MetricCells.jsx` | `client/src/components/cartera/MetricCells.jsx` *(tal cual)* | `E1-B2` |

> **⚠️ REGLA CRÍTICA:** **NUNCA** copiar `server/index.js` ni `client/src/services/api.js` desde `feat/cartera-c6-vistas` (borrarían Objetivos O1–O4, NC1, LM Studio OCR y el Importador PDF de Mercado Pago). En ambos archivos solo se **agregan manualmente** los registros y funciones nuevas sobre la base de `feat/cartera_de_inversiones_v2`.

---

## 1. Decisiones de Diseño Cerradas (`A1..A12`)

| ID | Decisión | Contrato Técnico |
| :---: | :--- | :--- |
| **A1** | Taxonomía Core-Satellite en 2 niveles | Evolucionar `cartera_categories` con `parent_id`, `role_group` (`risk \| defense \| tactical \| discarded`), `sort_order`, `exit_rule` + tablas `cartera_strategy_profiles` y `cartera_strategy_targets`. Cada activo apunta a un único `category_id` (un sub-bloque hijo como *Compounders* sube automáticamente al bloque padre *Satélite*). |
| **A2** | Pestaña `Estrategia` nueva desde 0 | Construida limpia como pestaña principal de Cartera en Etapa 2 (5 pestañas definitivas: `Estrategia \| Posiciones \| Catálogo \| Watchlists \| Operaciones`). |
| **A3** | Custodia de terceros por persona (`Juli`, `Luna`) | Tablas `cartera_custody_groups` + `cartera_position_exclusions` a nivel `(listing_id, account_id)`. En Dashboard (`NetWorthStrip.jsx`, vía `assetValuation.js` respetando **D2** y sin tocar `analytics.js`): **Patrimonio propio** en grande + sub-línea **Total en cuentas / En custodia (Juli · Luna)**. Excluidas del 100% de `Estrategia`, auditables por grupo en `Posiciones` sin borrar trades. |
| **A4** | Efectivo / Liquidez + Cash Reservado | Fila separada **Efectivo / Liquidez** en la Tabla Maestra de `Estrategia` (banda opcional; si `min/max = 0` queda informativa) con 2 sub-filas: **Cash Libre** por broker y **Cash Reservado** (tabla `cartera_cash_reservations`, sin tocar `account_movements`) asignable a un activo o bloque destino (ej. `$500 USDT Binance → BTC DCA`), con tag informativo sutil en el destino y aviso ámbar si la reserva supera el saldo real. |
| **A5** | Perfiles comparables | 1 perfil activo editable (*Mi Plan*) + N perfiles de referencia comparables (*Balanceado*, *Agresivo*, *All-Weather*) desde Etapa 2, con botón explícito en UI *"Cargar plantilla Core-Satellite"* (**cero seeds en `db.js`**). |
| **A6** | Estados automáticos y margen simétrico `±m` | Parámetro configurable `band_margin_pct` (ej. `0,5%` o `1,0%`, validando `2m < max - min`) en el perfil. Estados exactos: **`Sin implementar`** (`0%` con `max > 0`), **`En construcción`** (`< min - m`), **`En Piso`** (`min - m ≤ x ≤ min + m`), **`En rango ideal`** (`min + m < x < max - m`), **`En Techo`** (`max - m ≤ x ≤ max + m`), **`Sobreponderado`** (`> max + m`), **`Temporal`** (`role_group = 'tactical'`). Tenencias sin bloque van a fila ámbar **`Sin clasificar`** para sumar 100%. |
| **A7** | Tácticos y Descartados en base 100% | Denominador **100% Total** por defecto + switch **"Simular sin tácticos"** para ver pesos estructurales limpios; bloques `discarded` ocultos bajo toggle *"Ver descartados"*. |
| **A8** | Doble tope individual + Doble exposición sectorial | Topes configurables en el perfil sobre **acciones individuales / CEDEARs** (eximiendo ETFs núcleo como `VWRA`): `max_single_asset_block_pct` (ej. `40%` en Acciones) **y** `max_single_asset_portfolio_pct` (ej. `15%` del Patrimonio Total), con alertas diferenciadas por límite. En sectores (ej. Tech): muestra **ambas** columnas — *Exposición Directa (acciones)* y *Exposición Real Estimada (acciones + look-through manual opcional en ETFs)*. |
| **A9** | `Posiciones` desde 0 + DCA ciclo actual | Vista **`Posiciones`** construida limpia desde 0 con selector **Agrupar por: `Bloque Estratégico` \| `Clase` \| `Cuenta / Broker`** (Cash del broker al pie, `% Broker` y `% Consolidado`, **PPP unitario** real + Costo total, custodia terceros por propietario). Métricas DCA (`buy_count`, `min_buy_price`, `max_buy_price`, `first_buy_date`, `last_buy_date`) sobre el **ciclo abierto actual** en `positions.js`. |
| **A10** | Convicción vs. `Tu Call` | Campos ortogonales en `cartera_assets`: `conviction_tier` (`tier_1 \| tier_2 \| tier_3`) y `exit_rule` conviven sin romper `my_call` (`BUY \| HOLD \| HOLD_ROTATE \| SELL`) ni la triple columna de C5. |
| **A11** | Playbook & Snapshot `.md` | Panel propio **Principios, Reglas Operativas y Hoja de Ruta** en `Estrategia` (separado de `Marco IA` Nivel 1 en Catálogo). Botón **Exportar Snapshot `.md`** en **Modo Privado (solo `%` y ratios)** por defecto, con checkbox opcional para incluir montos USD/ARS, alineado al contrato `publicPortfolioSnapshot` de `C6_comite_estrategias_llm.md`. |
| **A12** | Layout ancho + Base Git limpia | `<main>` en `client/src/App.jsx` ensanchado a `max-w-[1600px]` **solo cuando `activeTab === 'cartera'`** (resto en `max-w-7xl`), + columna `Acciones` compacta/sticky en `CatalogView` y `WatchlistsView`. Fix de 1 línea en `CarteraView.jsx`: `<WarningBox items={warnings} />` (en HEAD tenía `warnings={warnings}`). |

### Invariantes Obligatorias (`AGENTS.md` / `.MEMORY/architecture.md`)
- **PROHIBIDO** tocar `server/routes/analytics.js`, `data/finanzas.db`, `.env`, `uploads/*` ni alterar `formatCurrency`.
- **PROHIBIDO** `Number()` / `parseFloat()` / `+qty` sobre cantidades de activos en backend: usar siempre `dec`, `normalizeQty`, `toNumber` de `server/utils/decimal.js` (`big.js`).
- **PROHIBIDO** guardar saldos, tenencias, PPP o PnL en DB y **PROHIBIDO** seeds automáticos en `server/db.js`.
- **PROHIBIDO** que Cuentas (`accounts.js`, `accountQueries.js`, `fx.js`, `ledger.js`) importe Cartera (**D2**: la comunicación pasa exclusivamente por `server/services/assetValuation.js`).
- Tablas nuevas con prefijo `cartera_`, `CREATE TABLE IF NOT EXISTS` / `addColumnIfMissing()`, registradas en `PATRIMONIO_TABLES` (`server/routes/settings.js`) en orden padre → hijo.
- Íconos `lucide-react` exclusivamente de la lista permitida de `AGENTS.md` §8. Sin librerías nuevas ni `localStorage` en React.
- PowerShell 5.1 en Windows: encadenar comandos con `;` (prohibido `&&`).

---

## 2. Esquema de Base de Datos (`server/db.js` + `server/routes/settings.js`)

### 2.1 Tablas nuevas (prefijo `cartera_`)
```sql
-- Etapa 1 · Grupos de custodia de terceros (A3: Juli, Luna, etc.)
CREATE TABLE IF NOT EXISTS cartera_custody_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  color TEXT NOT NULL DEFAULT '#f59e0b',
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Etapa 1 · Exclusión / asignación a tercero por posición (listing + account)
CREATE TABLE IF NOT EXISTS cartera_position_exclusions (
  listing_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  custody_group_id INTEGER NOT NULL,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (listing_id, account_id),
  FOREIGN KEY (listing_id) REFERENCES cartera_listings(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (custody_group_id) REFERENCES cartera_custody_groups(id) ON DELETE CASCADE
);

-- Etapa 2 · Perfiles de estrategia comparables (A5, A6, A8)
CREATE TABLE IF NOT EXISTS cartera_strategy_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 0,
  band_margin_pct REAL NOT NULL DEFAULT 0.5 CHECK(band_margin_pct >= 0 AND band_margin_pct <= 10),
  max_single_asset_block_pct REAL CHECK(max_single_asset_block_pct IS NULL OR (max_single_asset_block_pct > 0 AND max_single_asset_block_pct <= 100)),
  max_single_asset_portfolio_pct REAL CHECK(max_single_asset_portfolio_pct IS NULL OR (max_single_asset_portfolio_pct > 0 AND max_single_asset_portfolio_pct <= 100)),
  cash_min_pct REAL NOT NULL DEFAULT 0 CHECK(cash_min_pct >= 0 AND cash_min_pct <= 100),
  cash_max_pct REAL NOT NULL DEFAULT 0 CHECK(cash_max_pct >= 0 AND cash_max_pct <= 100),
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Etapa 2 · Bandas objetivo por perfil y bloque/sub-bloque (A1, A5)
CREATE TABLE IF NOT EXISTS cartera_strategy_targets (
  profile_id INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  min_pct REAL NOT NULL DEFAULT 0 CHECK(min_pct >= 0 AND min_pct <= 100),
  target_pct REAL NOT NULL DEFAULT 0 CHECK(target_pct >= 0 AND target_pct <= 100),
  max_pct REAL NOT NULL DEFAULT 0 CHECK(max_pct >= 0 AND max_pct <= 100),
  PRIMARY KEY (profile_id, category_id),
  FOREIGN KEY (profile_id) REFERENCES cartera_strategy_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES cartera_categories(id) ON DELETE CASCADE
);

-- Etapa 2 · Reservas virtuales de Cash en brokers sin tocar el ledger (A4)
CREATE TABLE IF NOT EXISTS cartera_cash_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  currency TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount > 0),
  target_asset_id INTEGER,
  target_category_id INTEGER,
  note TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (target_asset_id) REFERENCES cartera_assets(id) ON DELETE SET NULL,
  FOREIGN KEY (target_category_id) REFERENCES cartera_categories(id) ON DELETE SET NULL
);

-- Etapa 9 · Selecciones custom guardadas para Matriz de Correlación (E9)
CREATE TABLE IF NOT EXISTS cartera_correlation_sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  asset_ids_json TEXT NOT NULL DEFAULT '[]',
  include_benchmark INTEGER NOT NULL DEFAULT 1,
  default_window TEXT NOT NULL DEFAULT '6m',
  default_frequency TEXT NOT NULL DEFAULT 'weekly',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
```

### 2.2 Columnas nuevas vía `addColumnIfMissing()`
- **Etapa 2 (`cartera_categories`):** `parent_id INTEGER REFERENCES cartera_categories(id) ON DELETE SET NULL`, `role_group TEXT NOT NULL DEFAULT 'risk'`, `sort_order INTEGER NOT NULL DEFAULT 0`, `exit_rule TEXT`.
- **Etapa 2 (`cartera_assets`):** `sector_weights_json TEXT` (look-through sectorial manual opcional en ETFs, ej. `{"Technology": 25.0}`).
- **Etapa 3 (`cartera_assets`):** `conviction_tier TEXT` (`NULL | 'tier_1' | 'tier_2' | 'tier_3'`), `exit_rule TEXT`.
- **Etapa 3 (`settings`):** key `cartera_strategy_playbook` (JSON `{ rules, roadmap }`).

### 2.3 Orden en `PATRIMONIO_TABLES` (`server/routes/settings.js`) y Backup
Evolución de versión de backup: `'1.10'` → `'1.11'` (E1–E2) → `'1.12'` (E4 `cartera_role_groups`) → **`'1.13'`** (E9 `cartera_correlation_sets`; **E8 no agrega tablas**):
```text
..., 'cartera_role_groups', 'cartera_categories', 'cartera_assets', 'cartera_listings', 'cartera_watchlists',
'cartera_watchlist_items', 'cartera_prices', 'cartera_fundamentals',
'cartera_import_batches', 'cartera_trades', 'cartera_llm_suggestions',
'cartera_custody_groups', 'cartera_position_exclusions',
'cartera_strategy_profiles', 'cartera_strategy_targets', 'cartera_cash_reservations',
'cartera_correlation_sets',
'savings_goals', 'savings_goal_movements'
```

---

## 3. Etapa 1 (`E1`) · Auditoría Real, Terceros por Persona, DCA y Layout Ancho

**Branch:** `feat/cartera-c6-core-satellite` (commits `E1-B1`, `E1-B2`, `E1-B3`).
**Objetivo:** Tener números 100% exactos por broker (con Cash al pie), PPP unitario real, métricas DCA del ciclo actual, custodia de terceros por grupo (`Juli`/`Luna`) con doble línea en Dashboard, pestaña **`Posiciones`** construida limpia desde 0, `MetricCells` en `Posiciones` y `Watchlists`, y layout ancho en Cartera.

### Contratos Técnicos de Etapa 1
1. **`server/services/positions.js` (`replayPositions`):**
   - Rastrear sobre el **ciclo abierto actual** (reseteando al cerrar a `0`): `buy_count`, `min_buy_price`, `max_buy_price`, `first_buy_date` (`= opened_at`), `last_buy_date`. Exponerlos en `loadCarteraPositions()` (`carteraQueries.js`).
2. **`server/services/carteraPortfolio.js` + `server/routes/carteraPortfolio.js`:**
   - Partir de los 4 archivos rescatados en `temp/rescate_c6/server/` (manteniendo compatibilidad con los tests base!).
   - Extender `aggregatePortfolio()` con:
     - `cashByAccount` (`[{ account_id, account_name, ARS, USD, USDT }]`) — retrocompatible si solo se pasa `cash` en tests viejos.
     - `exclusionsMap` (`Map<"listingId:accountId", { custody_group_id, group_name, group_color, notes }>`).
     - Separación limpia entre `rows` (propias) y `third_party: { total_value_base, groups: [{ id, name, color, total_value_base, total_cost_base, unrealized_pnl_base, positions: [...] }] }`.
     - Por cada fila consolidada: `avg_price_base` calculado con `big.js` (`dec(costBase).div(dec(totalQty))`).
     - Por cada sub-posición `p` dentro de `row.positions`: `value_base`, `cost_base`, `unrealized_pnl_base`, `avg_price`, `avg_price_base`, `weight_total`, `weight_account` (sobre `positions_base + cash_base` de ese broker), `buy_count`, `min_buy_price`, `max_buy_price`, `first_buy_date`, `last_buy_date`.
     - En `data`: exponer `cash_by_account` (cada cuenta con `ARS`, `USD`, `USDT`, `cash_base`, `positions_base`, `account_total_base`, `weight_total`).
   - Registrar manualmente en `server/index.js`: `/api/cartera/portfolio` y `/api/cartera/custody`.
3. **Custodia de terceros (`server/routes/carteraCustody.js` + `assetValuation.js` + `accounts.js`):**
   - Endpoints en `/api/cartera/custody`: `GET/POST /groups`, `PUT/DELETE /groups/:id`, `GET/PUT /exclusions`, `DELETE /exclusions/:listingId/:accountId`.
   - `server/index.js`: proveedor registrado en `registerAssetValuationProvider(...)` adjunta `custody_group_id`, `custody_group_name`, `custody_group_color` desde `cartera_position_exclusions`.
   - `server/services/assetValuation.js`: `getAssetValuesByAccount()` filtra **solo propias** (`!item.custody_group_id`); nuevo `getThirdPartyAssetValues()` devuelve `{ byGroup, totalByCurrency }` sin que Cuentas importe Cartera (**D2**).
   - `GET /api/accounts/net-worth`: agrega `third_party_total`, `third_party_by_group` (`[{ id, name, color, value_base }]`) y `gross_total_custodied` (`consolidated + third_party_total`).
4. **Frontend Etapa 1 (`E1-B2`):**
   - `App.jsx`: `<main>` con `max-w-[1600px]` cuando `activeTab === 'cartera'` (resto en `max-w-7xl`).
   - `NetWorthStrip.jsx`: mantiene `Patrimonio neto` (propio) en grande + sub-línea de cuadre cuando `third_party_total > 0` (`Total en cuentas: $X · En custodia: $Y (Juli $A · Luna $B)`).
   - `CarteraView.jsx`: corregir `<WarningBox items={warnings} />` y agregar pestaña **`Posiciones`** (por defecto `'positions'`, orden: `Posiciones | Catálogo | Watchlists | Operaciones`).
   - Copiar `temp/rescate_c6/client/src/components/cartera/MetricCells.jsx` a `client/src/components/cartera/MetricCells.jsx`.
   - `PositionsView.jsx` (nueva desde 0) + `PositionDrawer.jsx` (nuevo limpio) + `CustodyGroupsModal.jsx`:
     - Selector **Agrupar por: `Cuenta / Broker` | `Clase`** *(Etapa 2 suma `Bloque Estratégico`)*.
     - En modo **Cuenta / Broker**: una tarjeta por broker (ej. `Cartera IBKR`, `Binance`) con fila fija **`Cash <Broker>`** al pie, columnas `% Broker` y `% Consolidado`, **PPP unitario** destacado + **Costo total** debajo, y strip/subtítulo DCA (`N compras · mín $X – máx $Y`) en activos con `buy_count >= 2` y dentro del `PositionDrawer`.
     - Toggle Lente **Financiera** vs **Fundamental** (usando `MetricCells.jsx`).
     - Toggle *"Mostrar custodia de terceros"* → sección separada agrupada por grupo (`Juli`, `Luna`) con subtotal propio y acción rápida para asignar/quitar custodia en cada posición.
   - `CatalogView.jsx` y `WatchlistsView.jsx`: sumar `MetricCells` en `WatchlistsView.jsx` (solo las columnas de métricas sobre la tabla actual, sin reescribir su estética) y asegurar que `+ Operar` / `Acciones` no se corte en pantallas de 1366px+.

### Bloques Cohesivos · Etapa 1 (`E1`)
| Bloque | Alcance | Archivos a Crear / Modificar | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E1-B1** | Rescate backend `carteraPortfolio` + custodia terceros + DCA ciclo actual + `/net-worth` + tests | `server/db.js`, `server/routes/settings.js`, `server/services/positions.js`, `server/services/positions.test.js`, `server/services/carteraQueries.js`, `server/services/carteraPortfolio.js`, `server/services/carteraPortfolio.test.js`, `server/routes/carteraPortfolio.js`, `server/routes/carteraPortfolio.test.js`, `server/routes/carteraCustody.js`, `server/routes/carteraCustody.test.js`, `server/services/assetValuation.js`, `server/services/assetValuation.test.js`, `server/routes/accounts.js`, `server/index.js` | `npm test` | `feat(cartera-c6): E1-B1 custodia terceros, DCA ciclo actual y carteraPortfolio por broker` |
| **E1-B2** | Layout ancho `App.jsx`, `NetWorthStrip`, rescate `MetricCells`, `PositionsView` limpia, `PositionDrawer`, `CustodyGroupsModal` y `WatchlistsView` | `client/src/App.jsx`, `client/src/services/api.js`, `client/src/components/accounts/NetWorthStrip.jsx`, `client/src/components/cartera/CarteraView.jsx`, `client/src/components/cartera/MetricCells.jsx`, `client/src/components/cartera/PositionsView.jsx`, `client/src/components/cartera/PositionDrawer.jsx`, `client/src/components/cartera/modals/CustodyGroupsModal.jsx`, `client/src/components/cartera/CatalogView.jsx`, `client/src/components/cartera/WatchlistsView.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E1-B2 layout ancho, doble linea patrimonio, Posiciones y MetricCells` |
| **E1-B3** | Cierre E1 y documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E1-B3 actualizar PROJECT_INDEX` |

---

## 4. Etapa 2 (`E2`) · Motor Core-Satellite, Bandas `±m`, Cash Reservado y Pestaña `Estrategia`

**Branch:** `feat/cartera-c6-core-satellite` (continuación directa sobre los commits de `E1`).
**Objetivo:** Incorporar planificación Core-Satellite con bloques en 2 niveles, bloques en 0% (*Sin implementar*), estados con margen simétrico `±m` (`En Piso / En Techo`), Efectivo Libre + Cash Reservado, perfiles comparables, sub-distribución interna base 100%, doble tope individual + doble exposición sectorial, y nueva pestaña **`Estrategia`** como pantalla principal.

### Contratos Técnicos de Etapa 2
1. **Árbol 2 niveles en `cartera_categories`:** validar en `POST/PUT /api/cartera/categories` máximo 2 niveles (un hijo no puede ser padre; no auto-referencia; hijo hereda `role_group` del padre).
2. **Motor puro `server/services/carteraStrategy.js`:**
   - `evaluateStatus(actualPct, minPct, maxPct, roleGroup, bandMarginPct)` con guarda `effectiveMargin = Math.min(bandMarginPct, Math.max(0, (maxPct - minPct) / 2 - 0.01))`:
     - `tactical` → `TEMPORAL` (`>0`) / `CERRADO` (`0`)
     - `actual <= 0.0001 && max > 0` → `SIN_IMPLEMENTAR`
     - `actual < min - m` → `EN_CONSTRUCCION`
     - `actual <= min + m` → `EN_PISO` (**En Piso**)
     - `actual < max - m` → `EN_RANGO_IDEAL` (**En rango ideal**)
     - `actual <= max + m` → `EN_TECHO` (**En Techo**)
     - `actual > max + m` → `SOBREPONDERADO` (**Sobreponderado**)
   - **Tabla Maestra:** incluye todos los bloques Nivel 1 (incluidos los que están en `0%`), fila ámbar **`Sin clasificar`** para tenencias sin bloque, switch `excludeTactical` (*Simular sin tácticos*), toggle `includeDiscarded` (*Ver descartados*), y fila separada **`Efectivo / Liquidez`** (evaluada con banda solo si `cash_max_pct > 0`, si no informativa) con 2 sub-filas: **Cash Libre** por broker y **Cash Reservado** (con flag `exceeds_balance` si la reserva excede el saldo real de esa cuenta+moneda, más `reserved_cash_base` como dato informativo en el bloque/activo destino).
   - **Sub-distribución interna base 100%:** para cada bloque Nivel 1 con hijos Nivel 2 (ej. Satélite / Acciones), calcula pesos internos sobre 100% del bloque + estado por banda.
   - **Concentraciones transversales:**
     - **Doble tope individual** (solo `asset_class IN ('stock', 'cedear')`, eximiendo ETFs núcleo): chequea `weight_block > max_single_asset_block_pct` (ej. `40%`) y `weight_total > max_single_asset_portfolio_pct` (ej. `15%`), devolviendo alertas diferenciadas.
     - **Doble exposición sectorial:** `direct_pct` (acciones por `sector`) + `etf_lookthrough_pct` (ETFs con `sector_weights_json`) = `estimated_total_pct`, + `etfs_missing_lookthrough`.
3. **Endpoints (`/api/cartera/strategy`):**
   - `GET /overview`, CRUD `/profiles`, `POST /profiles/:id/activate`, `PUT /profiles/:id/targets`, `POST /init-template` (acción explícita del usuario en UI: Core `40–45%`, Satélite `20–25%` + 5 sub-factores `30/25/20/15/10%`, Asimétrico `5–15%`, Cobertura Real Oro `7,5–10%`, Estabilizador `5–10%`, Táctico `0%`, margen `0,5%`, topes `40%` bloque / `15%` total + perfiles comparables *Balanceado*, *Agresivo*, *All-Weather*), y CRUD `/reservations`.
4. **Frontend Etapa 2 (`E2-B2`):**
   - `CarteraView.jsx`: sumar pestaña **`Estrategia`** como vista por defecto (`Estrategia | Posiciones | Catálogo | Watchlists | Operaciones`).
   - `StrategyView.jsx` + `StrategyProfileModal.jsx` + `CashReservationModal.jsx` + evolución de `CategoriesModal.jsx` (árbol 2 niveles) + campo opcional `% sectorial (Look-through)` en `AssetModal.jsx` (solo ETFs).
   - `PositionsView.jsx`: sumar 3ª opción de agrupación **`Bloque Estratégico`** (mostrando bloque padre + sub-bloque).

### Bloques Cohesivos · Etapa 2 (`E2`)
| Bloque | Alcance | Archivos a Crear / Modificar | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E2-B1** | Schema 2 niveles + perfiles + reservas + `carteraStrategy.js` + rutas + tests | `server/db.js`, `server/routes/settings.js`, `server/routes/carteraCatalog.js`, `server/services/carteraQueries.js`, `server/services/carteraStrategy.js`, `server/services/carteraStrategy.test.js`, `server/routes/carteraStrategy.js`, `server/routes/carteraStrategy.test.js`, `server/index.js` | `npm test` | `feat(cartera-c6): E2-B1 motor Core-Satellite, bandas ±m, perfiles y cash reservado` |
| **E2-B2** | Pestaña `Estrategia`, modales bloques/perfiles/reservas, look-through ETF y agrupación por bloque en `Posiciones` | `client/src/services/api.js`, `client/src/components/cartera/CarteraView.jsx`, `client/src/components/cartera/StrategyView.jsx`, `client/src/components/cartera/PositionsView.jsx`, `client/src/components/cartera/modals/CategoriesModal.jsx`, `client/src/components/cartera/modals/StrategyProfileModal.jsx`, `client/src/components/cartera/modals/CashReservationModal.jsx`, `client/src/components/cartera/modals/AssetModal.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E2-B2 pestana Estrategia, sub-distribucion 100%, concentraciones y reservas` |
| **E2-B3** | Cierre E2 y documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E2-B3 actualizar PROJECT_INDEX` |

---

## 5. Etapa 3 (`E3`) · Gobernanza Viva, Exportador Snapshot `.md` y Puente al Comité IA Nivel 2

**Branch:** `feat/cartera-c6-core-satellite` (continuación directa sobre los commits de `E2`).
**Objetivo:** Convicción por activo ortogonal a `Tu Call`, Playbook + Hoja de Ruta viva en `Estrategia`, y Exportador Snapshot `.md` (Privado por defecto) listo para IAs externas o el Comité Macro Nivel 2 (`C6_comite_estrategias_llm.md`).

### Bloques Cohesivos · Etapa 3 (`E3`)
| Bloque | Alcance | Archivos a Crear / Modificar | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E3-B1** | `conviction_tier` + `exit_rule`, endpoints Playbook (`settings`), `carteraSnapshot.js` + tests estrictos de privacidad | `server/db.js`, `server/routes/carteraCatalog.js`, `server/services/carteraPortfolio.js`, `server/routes/carteraStrategy.js`, `server/services/carteraSnapshot.js`, `server/services/carteraSnapshot.test.js`, `server/routes/carteraPortfolio.js` | `npm test` | `feat(cartera-c6): E3-B1 conviccion, playbook y exportador snapshot markdown privado` |
| **E3-B2** | UI Convicción (`AssetModal`, `PositionsView`, `PositionDrawer`), Panel Playbook/Hoja de Ruta y Modal Export `.md` | `client/src/services/api.js`, `client/src/components/cartera/labels.js`, `client/src/components/cartera/StrategyView.jsx`, `client/src/components/cartera/PositionsView.jsx`, `client/src/components/cartera/PositionDrawer.jsx`, `client/src/components/cartera/modals/AssetModal.jsx`, `client/src/components/cartera/modals/PlaybookModal.jsx`, `client/src/components/cartera/modals/SnapshotExportModal.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E3-B2 gobernanza viva, hoja de ruta y exportador snapshot .md` |
| **E3-B3** | Cierre final C6 y documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E3-B3 actualizar PROJECT_INDEX y cierre de fase` |

---

## 6. Ampliación Post-E3 (`M1..M6` + `E7`) · Decisiones Cerradas y Esquema Incremental

Tras completar `E1..E3`, se cerraron las mejoras de `Catálogo`, `Watchlists`, `Operaciones`, la 6ª pestaña `Rendimiento` estilo IBKR y un mini-fix de cierre para ETFs de Irlanda antes de pasar al repaso general de consultas API e IA post-C6:

| ID | Decisión cerrada |
| :---: | :--- |
| **M1** | **Catálogo en lote + UX:** checkboxes por fila + barra flotante con **Asignar Bloque/Sub-bloque en lote**, **Asignar Convicción en lote** y **Eliminar en lote** (los activos con operaciones en `cartera_trades`, incluso con tenencia actual `0`, quedan protegidos y se ofrece **Desactivar** `is_active = 0`). Suma badges `En Cartera / Watchlist / Sin seguimiento`, botón `+ Operar`, toggle de densidad **Compacta / Cómoda** (`≡`) y selector *Vista Operativa vs. Análisis DCF/IA*. |
| **M2** | **Roles customizables + Plantilla Default Virtual:** nueva tabla `cartera_role_groups (id, slug, name, color, behavior, sort_order)` donde `behavior ∈ 'structural' \| 'tactical' \| 'discarded'`, permitiendo crear/renombrar roles libres (ej. *Crecimiento*, *Estabilidad*, *Flujo / Renta*) sin romper el switch *Simular sin tácticos*. Si `cartera_strategy_profiles` está vacía al arrancar (**0 seeds en `db.js`**), `GET /api/cartera/strategy/overview` devuelve una **plantilla de referencia virtual en memoria** con 4 plantillas completas seleccionables (Core-Satellite 80/20 con los 5 sub-factores exactos de Satélite, Balanceado 60/40, Agresivo 90/10, All-Weather / Bogleheads) y botón 1-clic **"Adoptar y Personalizar"**. |
| **M3** | **Watchlists Radar Accionable:** `target_buy_price` en `cartera_watchlist_items`, barra/badge de proximidad al precio objetivo (*En zona* en verde), **Bloque Estratégico destino** (marcando si cubre un hueco `Sin implementar` / `En construcción`), variación diaria `%`, Señal DCF y botón directo **`+ Operar`**. |
| **M4** | **Operaciones · Rangos IBKR + KPIs Reales + Capital Propio vs. Ganancias:** rangos **`1s \| 2s \| MTD \| 1m \| 3m \| 6m \| YTD \| 1a \| Todo`** + selector de agrupación **`Plana \| Semanal \| Mensual \| Trimestral`** (default inteligente según rango) + borrado en lote de trades. Se descartan "Total Compras / Total Ventas" brutos y se muestran **4 KPIs reales**: (1) **Aporte Neto Propio**, (2) **PyG Realizada Neta**, (3) **Origen del Capital (Propio vs. Ganancias)** con fórmula `propio = min(V, max(0, aporteNeto))`, `ganancias = max(0, V - propio)` (en pérdida siempre 100% propio), y (4) **Comisiones & Actividad**. La micro-barra Propio/Ganancias se muestra también en `Estrategia` y `Rendimiento`. |
| **M5** | **6ª Pestaña `Rendimiento` estilo IBKR:** tabla `market_price_history` en `data/market_fundamentals.db` (100% aislada de `finanzas.db`), sync incremental vía `yahoo-finance2` (solo símbolos públicos), cálculo diario interno de **Valor** y **TWR encadenado** + Benchmarks (`^GSPC`, `^IXIC`, `^RUT`, `VWRA.L`, `BTC-USD`, `^GDAXI`, `^N225`, `^HSI`), **9 rangos** (`1s..Todo`) + selector de **Granularidad customizable** (`Auto \| Diario \| Semanal \| Mensual`), rail lateral compacto y tarjeta **Posiciones Principales** (barra lateral verde, último y cambio del día). |
| **M6** | **Alcance:** `E4`, `E5`, `E6` y `E7` corren sobre la misma branch `feat/cartera-c6-core-satellite` antes de cerrar C6. |
| **E7** | **Mini-fix API ETFs Irlanda UCITS + Verificación integral C6:** corregir resolución de tickers/exchanges/divisas de ETFs UCITS domiciliados en Irlanda (`VWRA`, `IMID`, `CSPX`, `SGLN`, `VWCE`, `LSEETF`/`SMART`, `GBp`/`GBX`) para cotización diaria e histórico TWR antes de cerrar C6 (dejando el rediseño profundo de consultas API e IA para la fase post-C6). |

### Esquema Incremental (`E4..E6`)
- **`server/db.js` (`finanzas.db`) + `PATRIMONIO_TABLES` (subir backup `version` a `'1.12'` en E4):**
  - Nueva tabla **`cartera_role_groups`** (en `PATRIMONIO_TABLES` antes de `cartera_categories`):
    ```sql
    CREATE TABLE IF NOT EXISTS cartera_role_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL COLLATE NOCASE UNIQUE,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#3b82f6',
      behavior TEXT NOT NULL DEFAULT 'structural' CHECK(behavior IN ('structural', 'tactical', 'discarded')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    ```
    *(Compatibilidad retroactiva: `cartera_categories.role_group` sigue almacenando el `slug` del rol —ej. `'risk'`, `'defense'`, `'tactical'`, `'discarded'` o slugs custom creados por el usuario— con resolución por defecto si `cartera_role_groups` está vacía).*
  - **`cartera_prices` (`addColumnIfMissing` en E4):** `prev_close REAL`, `change_pct REAL`.
  - **`cartera_watchlist_items` (`addColumnIfMissing` en E5):** `target_buy_price REAL`.
- **`server/marketDb.js` (`data/market_fundamentals.db`, en E6 — fuera de `finanzas.db` y de `PATRIMONIO_TABLES`):**
  ```sql
  CREATE TABLE IF NOT EXISTS market_price_history (
    symbol TEXT NOT NULL,
    date TEXT NOT NULL,
    close REAL NOT NULL CHECK(close >= 0),
    currency TEXT NOT NULL DEFAULT 'USD',
    source TEXT NOT NULL DEFAULT 'yahoo',
    fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (symbol, date)
  );
  CREATE INDEX IF NOT EXISTS idx_market_price_history_lookup ON market_price_history(symbol, date DESC);
  ```

---

## 7. Etapa 4 (`E4`) · Catálogo en Lote, Roles Customizables, Plantilla Virtual y Variación Diaria

**Branch:** `feat/cartera-c6-core-satellite` (commits `E4-B1`, `E4-B2`, `E4-B3`).
**Objetivo:** Agilizar mantenimiento masivo en Catálogo, habilitar roles editables + plantilla virtual sin seeds en `db.js`, alinear los 5 sub-factores exactos de Satélite, y capturar variación diaria (`prev_close`, `change_pct`) sin llamadas API adicionales.

### Contratos Técnicos de Etapa 4
1. **Acciones en lote en `server/routes/carteraCatalog.js`:**
   - `POST /api/cartera/assets/bulk-update`: `{ asset_ids: number[], category_id?, conviction_tier?, my_call?, is_active? }` ejecutado en `withTransaction`. Valida existencia de `category_id` y enums permitidos.
   - `POST /api/cartera/assets/bulk-delete`: `{ asset_ids: number[] }` en `withTransaction`. Verifica por cada ID si existe en `cartera_trades`: borra los que NO tienen trades y retorna `{ deleted_ids, skipped_with_trades: [{ id, ticker, name, trade_count }] }` sin abortar el lote.
2. **Roles customizables y Plantillas (`server/routes/carteraStrategy.js` + `server/services/carteraStrategy.js`):**
   - CRUD `/api/cartera/strategy/roles` (`GET`, `POST`, `PUT /:id`, `DELETE /:id` bloqueando borrar si hay categorías usándolo o reasignando a `'risk'`).
   - Catálogo de plantillas puras (`STRATEGY_TEMPLATES` en `server/services/carteraStrategy.js`):
     - `core_satellite` (default, con los 5 hijos exactos de Satélite: `Calidad / Compounders` 30% [25–35], `Tecnología y Plataformas` 25% [20–30], `Defensivas / Anticíclicas` 20% [15–25], `Cíclicas / Reales` 15% [10–20], `Crecimiento Asimétrico / Emergentes` 10% [5–15]), `balanced_60_40`, `aggressive_90_10`, `all_weather`, `bogleheads`.
   - `GET /api/cartera/strategy/templates`: lista las plantillas disponibles con sus roles, bloques y bandas.
   - `GET /api/cartera/strategy/overview`: cuando `cartera_strategy_profiles` está vacía, evalúa en memoria contra la plantilla seleccionada (`?template_id=core_satellite`) devolviendo `is_virtual_template: true` (cero escrituras en DB).
   - `POST /api/cartera/strategy/init-template`: acepta `{ template_id }` para persistir roles + categorías + perfiles de la plantilla elegida (solo acción explícita del usuario).
3. **Variación Diaria y PyG Realizada (`carteraRefresh.js`, `finnhub.js`, `yahooFinance.js`, `binance.js`, `carteraPortfolio.js`):**
   - Guardar `prev_close` y `change_pct` en `cartera_prices` durante el refresco existente (`finnhub`: `pc`/`dp`, `yahoo`: `regularMarketPreviousClose`/`regularMarketChangePercent`, `binance`: `priceChangePercent` + `prevClosePrice`).
   - En `carteraPortfolio.js`: calcular `day_change_base` y `day_change_pct` por posición y en `summary`, más `realized_pnl_total` (suma de `realized_pnl` de posiciones abiertas y cerradas).
4. **UI Etapa 4 (`E4-B2`):**
   - `CatalogView.jsx`: checkboxes + barra flotante (*Asignar Bloque*, *Asignar Convicción*, *Eliminar / Desactivar protegidos*), badge de estado (`En Cartera (N)` / `En Watchlist` / `Sin seguimiento`), filtro por estado, cambio diario `%`, botón `+ Operar`, toggle **Densidad Compacta/Cómoda (`≡`)** y toggle *Vista Operativa vs. Análisis DCF/IA*.
   - `StrategyView.jsx` + `CategoriesModal.jsx` + `StrategyProfileModal.jsx`: banner *"Plantilla de referencia (no guardada)"* con selector de plantilla + botón **"Adoptar y Personalizar"** cuando `is_virtual_template === true`; pestaña/sección de gestión de **Roles Customizables** (`cartera_role_groups`) y resumen dinámico por rol (no hardcodeado solo a `risk`/`defense`).
   - `PositionsView.jsx`: mostrar cambio diario `%` junto al precio de mercado y toggle de densidad `Compacta / Cómoda`.

### Bloques Cohesivos · Etapa 4 (`E4`)
| Bloque | Alcance | Archivos a Crear / Modificar | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E4-B1** | `cartera_role_groups`, `bulk-update`/`bulk-delete`, plantillas virtuales + 5 sub-factores exactos, `prev_close`/`change_pct` + tests | `server/db.js`, `server/routes/settings.js`, `server/routes/carteraCatalog.js`, `server/routes/carteraStrategy.js`, `server/services/carteraStrategy.js`, `server/services/carteraStrategy.test.js`, `server/services/carteraPortfolio.js`, `server/services/carteraPortfolio.test.js`, `server/services/carteraQueries.js`, `server/services/carteraRefresh.js`, `server/services/marketData/finnhub.js`, `server/services/marketData/yahooFinance.js`, `server/services/marketData/binance.js`, `server/routes/carteraStrategy.test.js`, `server/routes/cartera.test.js` | `npm test` | `feat(cartera-c6): E4-B1 acciones en lote catalogo, roles customizables, plantilla virtual y cambio diario` |
| **E4-B2** | UI Catálogo lote + densidad, gestor de Roles + selector plantillas en `Estrategia`, cambio diario en `Posiciones` | `client/src/services/api.js`, `client/src/components/cartera/CatalogView.jsx`, `client/src/components/cartera/StrategyView.jsx`, `client/src/components/cartera/PositionsView.jsx`, `client/src/components/cartera/MetricCells.jsx`, `client/src/components/cartera/modals/CategoriesModal.jsx`, `client/src/components/cartera/modals/StrategyProfileModal.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E4-B2 catalogo en lote, roles editables, plantilla virtual y densidad` |
| **E4-B3** | Cierre E4 y documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E4-B3 actualizar PROJECT_INDEX` |

---

## 8. Etapa 5 (`E5`) · Watchlists Radar Accionable y Operaciones con Flujo Real + Capital Propio vs. Ganancias

**Branch:** `feat/cartera-c6-core-satellite` (commits `E5-B1`, `E5-B2`, `E5-B3`).
**Objetivo:** Convertir Watchlists en un radar conectado a tu Estrategia (Buy Target + bloque destino + `+ Operar`) y transformar Operaciones en un panel de auditoría real con 9 rangos, agrupación customizable, borrado en lote y desglose **Capital Propio vs. Ganancias**.

### Contratos Técnicos de Etapa 5
1. **Watchlists Radar (`carteraWatchlists.js` + `WatchlistsView.jsx`):**
   - `addColumnIfMissing('cartera_watchlist_items', 'target_buy_price', 'REAL')`.
   - `PUT /api/cartera/watchlists/:id/items/:assetId` acepta `target_buy_price` (`number > 0 | null`) junto con `note`.
   - En `WatchlistsView.jsx`: columna **Buy Target & Proximidad** (edición inline; badge verde *En zona* si `price <= target_buy_price`, o `% arriba`), **Bloque Estratégico destino** (cruzando con el estado actual del bloque en `overview`, destacando si está `Sin implementar` / `En construcción`), variación diaria `%`, filtros rápidos (*En zona de compra*, *Cubre hueco estrategia*, *Call IA BUY*) y botón **`+ Operar`** (`TradeModal` preseleccionado).
2. **Motor de Aporte Neto Propio & Origen del Capital (`server/services/carteraCapital.js`):**
   - Calcula **Aporte Neto Propio** (`net_contributions_base`) a partir de flujos externos reales sobre cuentas activas `broker`/`exchange`: `opening` + `adjustment` + `transfer_in` (desde cuenta no-broker) − `transfer_out` (hacia cuenta no-broker), excluyendo el costo de posiciones de terceros si existieran.
   - Si no existen movimientos de depósito/apertura registrados (ej. cuentas creadas sin fondeo previo), usa fallback transparente `max(0, cost_basis_total - realized_pnl_total)` con flag `is_estimated: true`.
   - Aplica la fórmula exacta de **Origen del Capital Invertido**:
     - `own_capital_base = total_value <= 0 ? 0 : Math.min(total_value, Math.max(0, net_contributions_base))`
     - `gain_capital_base = Math.max(0, total_value - own_capital_base)`
     - `own_capital_pct`, `gain_capital_pct` (en pérdida total: `own_capital_pct = 100%`, `gain_capital_pct = 0%`).
   - Se expone en `GET /api/cartera/portfolio` (`summary.capital_origin`) y en `GET /api/cartera/trades/summary`.
3. **Operaciones con 9 Rangos, Granularidad y Borrado en Lote (`carteraTrades.js` + `OperationsView.jsx`):**
   - `POST /api/cartera/trades/bulk-delete`: `{ trade_ids: number[] }` en `withTransaction` — elimina los trades seleccionados, revierte sus `account_movements` con `deleteMovementsFor('trade', id)` y re-ejecuta `replayPositions()` en las posiciones afectadas (rollback completo con `400` si algún borrado parcial dejara una venta posterior sin tenencia suficiente).
   - `OperationsView.jsx`:
     - Selector de **Rango**: `1s | 2s | MTD | 1m | 3m | 6m | YTD | 1a | Todo`.
     - Selector de **Agrupación**: `Plana | Semanal | Mensual | Trimestral` (default automático: *Semanal* en `1s/2s/MTD/1m`, *Mensual* en `3m/6m/YTD/1a/Todo`).
     - **4 KPIs Reales** (sin Compras/Ventas brutas): (1) *Aporte Neto Propio*, (2) *PyG Realizada Neta (rango)*, (3) *Origen del Capital (barra Propio % / Ganancias %)*, (4) *Comisiones Pagadas & Actividad (N compras · M ventas · % ganadoras)*.
     - Filtros por tipo (`Compra/Venta`), origen (`IBKR/Manual`), búsqueda por ticker/nombre y checkboxes para **Eliminar seleccionados en lote**.
   - Replicar micro-barra compacta **Capital Propio vs. Ganancias** en el Hero de `StrategyView.jsx`.

### Bloques Cohesivos · Etapa 5 (`E5`)
| Bloque | Alcance | Archivos a Crear / Modificar | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E5-B1** | `target_buy_price` en Watchlists, `carteraCapital.js` (Aporte Neto + Propio/Ganancias), `trades/bulk-delete` + tests | `server/db.js`, `server/routes/carteraWatchlists.js`, `server/services/carteraQueries.js`, `server/services/carteraCapital.js`, `server/services/carteraCapital.test.js`, `server/services/carteraPortfolio.js`, `server/routes/carteraPortfolio.js`, `server/routes/carteraTrades.js`, `server/routes/carteraTrades.test.js`, `server/routes/cartera.test.js` | `npm test` | `feat(cartera-c6): E5-B1 buy target watchlists, motor capital propio vs ganancias y bulk-delete trades` |
| **E5-B2** | UI Watchlists Radar (`+ Operar`, proximidad, bloque destino), `OperationsView` (9 rangos, agrupación, 4 KPIs reales, lote) y micro-barra en `Estrategia` | `client/src/services/api.js`, `client/src/components/cartera/WatchlistsView.jsx`, `client/src/components/cartera/OperationsView.jsx`, `client/src/components/cartera/StrategyView.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E5-B2 watchlists radar accionable y operaciones con KPIs reales y rangos` |
| **E5-B3** | Cierre E5 y documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E5-B3 actualizar PROJECT_INDEX` |

---

## 9. Etapa 6 (`E6`) · Nueva 6ª Pestaña `Rendimiento` estilo IBKR (`Valor` + `TWR vs. Benchmark`)

**Branch:** `feat/cartera-c6-core-satellite` (commits `E6-B1`, `E6-B2`, `E6-B3`).
**Objetivo:** Incorporar seguimiento histórico real con gráfico dual **Valor** / **Rendimiento TWR vs. Benchmark**, 9 rangos (`1s..Todo`), granularidad customizable (`Auto | Diario | Semanal | Mensual`), rail lateral compacto y tarjeta **Posiciones Principales**.

### Contratos Técnicos de Etapa 6
1. **Caché histórico incremental en `data/market_fundamentals.db` (`server/marketDb.js` + `yahooFinance.js`):**
   - Tabla `market_price_history (symbol, date, close, currency, source, fetched_at, PRIMARY KEY(symbol, date))`.
   - `getHistoricalCloses(symbol, period1, period2)` en `server/services/marketData/yahooFinance.js` usando `yahooFinance.chart(symbol, { period1, period2, interval: '1d' })`.
   - Sync incremental: para cada símbolo público (listings con trades + benchmark elegido), consulta `MAX(date)` en `market_price_history`; si ya cubre hasta el último día hábil (TTL diario), **0 llamadas de red**; si no, pide solo el delta desde `lastDate` (o backfill desde `minTradeDate - 7d`). **Jamás se envían montos, cantidades ni fechas privadas.**
   - Benchmarks soportados: `NONE`, `SP500` (`^GSPC`), `NASDAQ` (`^IXIC`), `RUSSELL` (`^RUT`), `VWRA` (`VWRA.L`), `BTC` (`BTC-USD`), `DAX` (`^GDAXI`), `N225` (`^N225`), `HSI` (`^HSI`).
2. **Motor puro `server/services/carteraPerformance.js`:**
   - **Cálculo siempre en resolución DIARIA interna:** reconstruye tenencias propias diarias (excluyendo `cartera_position_exclusions`), saldo líquido diario de brokers (`account_movements`), y flujos externos diarios `CF_t` (depósitos/retiros netos del día `t`).
   - **TWR diario encadenado (Modified Dietz / True TWR):**
     - Para cada día `t`: $r_t = \frac{V_t - CF_t}{V_{t-1}} - 1$ (si $V_{t-1} > 0$), encadenando $TWR_t = \prod_{i=1}^{t}(1 + r_i) - 1$. Así un depósito nuevo NO infla ni distorsiona el `%` de rentabilidad.
   - **Downsampling de visualización (`granularity`):** `'auto' | 'daily' | 'weekly' | 'monthly'` aplicado sobre la serie diaria ya calculada (en `'auto'`: diario para `1s..1a`, semanal para `Todo` si supera 400 puntos; siempre respetando el último punto real de hoy).
   - **Cobertura transparente:** forward-fill para días no hábiles o activos sin serie Yahoo (ej. precios manuales) devolviendo `coverage_pct` y `fallback_tickers`.
3. **Endpoints (`server/routes/carteraPortfolio.js`):**
   - `GET /api/cartera/portfolio/performance?base=USD|ARS&range=1s|2s|MTD|1m|3m|6m|YTD|1a|Todo&granularity=auto|daily|weekly|monthly&benchmark=SP500`
   - `POST /api/cartera/portfolio/performance/sync` (sincroniza delta de cierres diarios de tus activos + benchmark elegido).
4. **UI Etapa 6 (`E6-B2`):**
   - `CarteraView.jsx`: 6 pestañas definitivas: **`Estrategia | Rendimiento | Posiciones | Catálogo | Watchlists | Operaciones`**.
   - `PerformanceView.jsx` (layout estilo IBKR con Recharts):
     - **Rail izquierdo compacto:** Valor Consolidado, Variación Hoy (`$` y `%`), micro-barra **Propio vs. Ganancias**, Efectivo Libre / Reservado, PyG No Realizada, PyG Realizada, Custodia Terceros y atajos (`+ Operación`, `Importar IBKR`, `Exportar .md`).
     - **Gráfico principal Recharts:** toggle **`Valor` | `Rendimiento (TWR)`**, selector de **Benchmark**, pills de **Rango** (`1s | 2s | MTD | 1m | 3m | 6m | YTD | 1a | Todo`), selector de **Granularidad** (`Auto | Diario | Semanal | Mensual`), botón *"Sincronizar histórico"*, y curva TWR con split de color **verde sobre `0%` / rojo debajo de `0%`** + línea violeta de Benchmark + tooltip oscuro completo.
     - **Tarjeta Posiciones Principales** (Top 5 con barra vertical verde, valor de mercado, último precio y `% cambio diario`) + aviso discreto de cobertura histórica si hay activos manuales.

### Bloques Cohesivos · Etapa 6 (`E6`)
| Bloque | Alcance | Archivos a Crear / Modificar | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E6-B1** | `market_price_history` (`marketDb.js`), `getHistoricalCloses` (`yahooFinance.js`), motor puro `carteraPerformance.js` + endpoints + tests TWR/granularidad | `server/marketDb.js`, `server/services/marketData/yahooFinance.js`, `server/services/carteraPerformance.js`, `server/services/carteraPerformance.test.js`, `server/routes/carteraPortfolio.js`, `server/routes/carteraPortfolio.test.js` | `npm test` | `feat(cartera-c6): E6-B1 serie historica incremental, motor TWR diario vs benchmark y granularidad` |
| **E6-B2** | 6ª pestaña `Rendimiento` (`PerformanceView.jsx`) con gráfico Valor/TWR Recharts, rail IBKR y Top Holdings | `client/src/services/api.js`, `client/src/components/cartera/CarteraView.jsx`, `client/src/components/cartera/PerformanceView.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E6-B2 pestana Rendimiento estilo IBKR con Valor, TWR vs benchmark y Top Holdings` |
| **E6-B3** | Cierre E6 y documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E6-B3 actualizar PROJECT_INDEX` |

---

## 10. Etapa 7 (`E7`) · Mini-Fix Consultas API ETFs Irlanda UCITS y Verificación Integral C6

**Branch:** `feat/cartera-c6-core-satellite` (commits `E7-B1`, `E7-B2`).
**Objetivo:** Parche focalizado para que los ETFs UCITS domiciliados en Irlanda (`VWRA`, `IMID`, `CSPX`, `SGLN`, `VWCE`, `VUAA`, `IWDA`, `EIMI`, etc.) resuelvan correctamente precio actual, variación diaria e histórico TWR sin fallar ni quemar cupo de Finnhub/AlphaVantage, y validar end-to-end todo C6 antes de mergear. *(El rediseño profundo de proveedores API e IA queda para la fase siguiente post-C6).*

### Contratos Técnicos de Etapa 7
1. **Resolución y normalización de ETFs UCITS Irlanda (`yahooFinance.js` + `carteraRefresh.js` + `carteraPerformance.js`):**
   - Auditar `resolveYahooSymbol()` y `carteraRefresh.js`:
     - Ruteo directo a Yahoo Finance para ETFs no-US (`asset_class === 'etf'` con exchange europeo `LSE`, `LSEETF`, `EBS`, `IBIS`, `IBIS2`, `XETRA`, `AEB`, `BVME`, `SBF`, o `isin` iniciando en `'IE'`, `'LU'`) evitando intentos fallidos contra Finnhub `/quote`.
     - Fallback inteligente cuando un ETF con `isin` `'IE...'` viene importado de IBKR con `exchange = 'SMART'` o `'OTHER'` sin sufijo: intentar sufijo según divisa (`USD` → `.L`, `EUR` → `.DE` / `.AS`, `GBP` → `.L`) o `yahooFinance.search(isin)` guardando `provider_symbol` resuelto para próximas consultas.
     - **Guardia `GBp` / `GBX` (peniques de Londres):** si Yahoo devuelve `currency === 'GBp'` o `'GBX'`, dividir precio y `prev_close` por `100` y normalizar moneda a `'GBP'` (o priorizar el listing en `USD` si el `listing.currency === 'USD'`), evitando precios multiplicados ×100.
   - Reutilizar exactamente el mismo resolvedor en `getHistoricalCloses()` de E6 para que los ETFs Irlanda entren al 100% en el gráfico `Valor / TWR`.
2. **Verificación integral de cierre C6 (`E7-B2`):**
   - Tests unitarios y de integración específicos para ETFs Irlanda (`VWRA`, `IMID`, `CSPX`, `SGLN`, `VWCE`, `LSEETF`, `SMART`, `GBp`).
   - Suite completa (`npm test ; npm run build ; npm --prefix client run lint`), prueba de export/restore de backup `v1.12` y actualización final de `PROJECT_INDEX.md` + `.MEMORY/active_tasks.md` (`COMPLETADO · E1..E7`).

### Bloques Cohesivos · Etapa 7 (`E7`)
| Bloque | Alcance | Archivos a Crear / Modificar | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E7-B1** | Mini-fix resolución, moneda `GBp`, ruteo y serie histórica de ETFs UCITS Irlanda + tests | `server/services/marketData/yahooFinance.js`, `server/services/marketData/marketData.test.js`, `server/services/carteraRefresh.js`, `server/services/carteraPerformance.js`, `server/routes/carteraMarket.test.js` | `npm test` | `fix(cartera-c6): E7-B1 corregir resolucion API y cierres historicos de ETFs UCITS Irlanda` |
| **E7-B2** | Verificación integral C6 (`E1..E7`), backup/restore `v1.12` y cierre de documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E7-B2 cierre integral C6 Core-Satellite (E1..E7)` |

---

## 11. Etapa 8 (`E8`) · Drawdown ("Estómago de Cartera") & Rangos Extendidos (`2a..10a, DTD`)

**Branch:** `feat/cartera-c6-core-satellite` (commits `E8-B1`, `E8-B2`, `E8-B3`).
**Objetivo:** Incorporar análisis de riesgo y drawdown ("estómago de cartera") en la pestaña `Rendimiento` reutilizando **100% la serie TWR diaria (`cum_index`) y `market_price_history` de E6** (**0 tablas nuevas en DB, 0 llamadas extra a APIs externas**), y ampliar los rangos temporales de Cartera con **`2a | 3a | 5a | 7a | 10a | DTD`** (*Década hasta la fecha*).
**Prototipo visual validado:** `temp/reportes_html/cartera_e8_e9_drawdown_correlacion.html` (gitignored, solo referencia local).

### Contratos Técnicos de Etapa 8
1. **Ampliación centralizada de rangos (`server/services/carteraCapital.js`):**
   - Ampliar `TRADE_RANGE_KEYS` de 9 a **15 rangos**:
     `['1s', '2s', 'MTD', '1m', '3m', '6m', 'YTD', '1a', '2a', '3a', '5a', '7a', '10a', 'DTD', 'Todo']`.
   - En `resolveDateRange(rangeKey, today, customFrom, customTo)`:
     - `'2a' | '3a' | '5a' | '7a' | '10a'`: `subtractMonthsIso(to, 24 | 36 | 60 | 84 | 120)`.
     - `'DTD'` (*Decade-To-Date / Década hasta la fecha*): `formatIsoDate(Math.floor(y / 10) * 10, 1, 1)` (ej. en `2026` → `'2020-01-01'`).
   - En `downsamplePerformanceSeries()` (`server/services/carteraPerformance.js`):
     - `'auto'` pasa a `'weekly'` siempre que `dailyPoints.length > 400` (aplica también a `2a..10a` y `DTD`, no solo a `'Todo'`).
     - **Protección de pisos en downsampling:** al agrupar en buckets `weekly`/`monthly`, conservar el último punto del bucket para `value`, `pnl_value`, `positions_value`, `cash_value`, `twr_pct`, `benchmark_pct`, **pero preservar el mínimo (peor caída)** dentro del bucket para `dd_pct` y `bench_dd_pct` (`Math.min`) de modo que el piso visual del gráfico Underwater coincida con el KPI `Max Drawdown`.
2. **Motor puro de Drawdown (`server/services/carteraPerformance.js`):**
   - **Cálculo 100% sobre TWR diario (`cum_index`), jamás sobre `value`:** depósitos y retiros nunca generan drawdowns falsos.
   - **Referencia de pico (`peakMode = 'window' | 'all_time'`, default `'window'`):**
     - `'window'`: inicializa `runningPeak = sliced[0].cum_index` (`runningPeakDate = sliced[0].date`) y `benchPeak` en el cierre del benchmark al inicio del rango (`viewStartIdx`).
     - `'all_time'`: inicializa `runningPeak` y `benchPeak` con el máximo histórico acumulado en `dailyRecords[0..viewStartIdx]`, permitiendo ver en rangos cortos (ej. `3m` o `YTD`) si la cartera sigue bajo el agua respecto a un máximo anterior.
   - En cada punto diario `rebasedDaily` (y preservado en `series`), agregar:
     - `dd_pct`: `<= 0` (`((cum_index / runningPeak) - 1) * 100`, clampeado a `0` si `> -0.0001`, redondeado a 4 dec).
     - `bench_dd_pct`: `<= 0 | null` (misma fórmula sobre `benchmark_close` del benchmark seleccionado).
     - `peak_date`: fecha `'YYYY-MM-DD'` del pico de referencia vigente ese día.
     - `days_since_peak`: días calendario transcurridos desde `peak_date` hasta `date`.
   - **Detector puro exportado `computeDrawdowns(dailyPoints, { minThresholdPct = 2 } = {})`:**
     - Se ejecuta **siempre sobre `rebasedDaily` completo (resolución diaria) ANTES del downsampling**.
     - Máquina de estados de episodios: abre episodio al bajar por debajo de `0%` (`dd_pct < -0.001`), rastrea `trough_date` y `max_dd_pct` mínimo, y cierra (`status = 'recovered'`, `recovery_date = date`) al volver a `0%` (nuevo pico); si termina bajo el agua al último día queda `status = 'ongoing'`, `recovery_date = null`.
     - Campos exactos por episodio:
       `{ peak_date, trough_date, recovery_date, max_dd_pct, benchmark_dd_pct, days_to_trough, days_underwater, status }`
       - **`benchmark_dd_pct`:** retorno exacto del benchmark en la **misma ventana `[peak_date → trough_date]`** (`((bench[trough] / bench[peak]) - 1) * 100`, o `null` si no hay benchmark; puede ser positivo si el mercado subió mientras tu cartera cayó).
       - `days_to_trough` y `days_underwater`: días calendario (`>= 1`).
     - Filtrado por `Math.abs(max_dd_pct) >= minThresholdPct` y ordenado del peor (`max_dd_pct` más negativo) al menos profundo.
     - Devuelve `{ kpis, episodes }`:
       - `kpis`: `{ current_dd_pct, current_days_since_peak, current_peak_date, max_dd_pct, max_dd_date, bench_max_dd_pct, longest_underwater_days, longest_underwater_status, longest_underwater_peak_date, longest_underwater_end_date, pct_days_underwater, avg_recovery_days, episode_count }`.
3. **Endpoint (`server/routes/carteraPortfolio.js`):**
   - Extender `GET /api/cartera/portfolio/performance` con query params opcionales:
     - `peak_mode`: `'window' | 'all_time'` (default `'window'`).
     - `min_dd_pct`: número `0..50` (default `2`).
   - Respuesta `data` agrega `drawdown: { peak_mode, min_dd_pct, kpis, episodes }` (respetando automáticamente `range`, `account_id` broker y `category_id` bloque/sub-bloque).
4. **UI Etapa 8 (`E8-B2`):**
   - `client/src/services/api.js`: pasar `peak_mode` y `min_dd_pct` en `fetchCarteraPerformance(params)`.
   - `client/src/components/cartera/PerformanceView.jsx`:
     - Actualizar `RANGE_OPTIONS` a los 15 rangos (agrupados visualmente con separador sutil: `1s | 2s | MTD | 1m | 3m | 6m | YTD | 1a` · `2a | 3a | 5a | 7a | 10a | DTD | Todo`).
     - **3er modo en el gráfico principal:** `Valor | Rendimiento (TWR) | Drawdown` (`SegmentedControl`).
     - En modo `Drawdown`:
       - Toggle **`Referencia pico: Período | Histórico`**.
       - `<ComposedChart>` Recharts con `<ReferenceLine y={0} />`, `<Area dataKey="dd_pct">` roja invertida desde `0%` hacia abajo (`#f43f5e`, gradiente rose oscuro), `<Line dataKey="bench_dd_pct">` violeta punteada (`#a78bfa`, `strokeDasharray="5 4"`), `<ReferenceArea>` opcional resaltando `[peak_date → recovery_date || lastDate]` cuando el usuario selecciona una fila de la tabla de episodios, y `PerformanceTooltip` oscuro con `Tu Drawdown`, `Benchmark DD`, `Resistencia (pp)`, `Días desde pico` y `TWR acumulado`.
     - En el rail lateral izquierdo: sumar micro-resumen `DD Actual` y `Max DD` del rango activo.
     - Renderizar `<DrawdownPanel />` debajo del gráfico principal.
   - `client/src/components/cartera/DrawdownPanel.jsx` *(nuevo)*:
     - **4 KPIs de riesgo/estómago:** (1) *Drawdown Actual* (`%` y días desde el pico / badge *En máximo*), (2) *Max Drawdown del período* vs. *Max DD del Benchmark*, (3) *Mayor tiempo bajo el agua* (días + fechas + badge `En curso` si aplica), (4) *% de días bajo el agua* + *Recuperación promedio (días)*.
     - **Tabla de Episodios de Drawdown:** controles de umbral (`≥ 1% | ≥ 2% | ≥ 5%`, default `≥ 2%`) y límite (`Top 5 | Top 10`, default `Top 5`). Columnas exactas:
       `# | Caída Máx. | Vs. Benchmark | Pico | Piso | Recuperación | Días caída | Bajo el agua | Estado` (`En curso` ámbar / `Recuperado` esmeralda).
     - Clic sobre una fila selecciona/deselecciona ese episodio para resaltarlo en el gráfico Underwater (pasando automáticamente el gráfico a modo `Drawdown` si estaba en `Valor`/`TWR`).
   - `client/src/components/cartera/OperationsView.jsx`: actualizar `RANGE_OPTIONS` a los mismos 15 rangos (`1s..1a | 2a..10a, DTD, Todo`) manteniendo compatibilidad total con `defaultGroupingForRange`.
   - **Íconos:** exclusivamente de la lista permitida de `AGENTS.md` §8 (`TrendingDown`, `AlertTriangle`, `BarChart3`, `Info`, `History`, `Layers`, `X`, etc.). Sin `localStorage` ni dependencias nuevas.

### Bloques Cohesivos · Etapa 8 (`E8`)
| Bloque | Alcance | Archivos Permitidos (Crear / Modificar) | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E8-B1** | 15 rangos (`2a..10a, DTD`), motor puro `computeDrawdowns`, `peak_mode`, protección de pisos en downsampling + endpoint `/performance` + tests | `server/services/carteraCapital.js`, `server/services/carteraCapital.test.js`, `server/services/carteraPerformance.js`, `server/services/carteraPerformance.test.js`, `server/routes/carteraPortfolio.js`, `server/routes/carteraPortfolio.test.js` | `npm test` | `feat(cartera-c6): E8-B1 motor drawdown sobre TWR diario, rangos extendidos 2a-10a-DTD y tests` |
| **E8-B2** | 3er modo `Drawdown` Underwater Recharts, `DrawdownPanel.jsx` (4 KPIs + Episodios interactivos), 15 rangos en `Rendimiento` y `Operaciones` | `client/src/services/api.js`, `client/src/components/cartera/DrawdownPanel.jsx`, `client/src/components/cartera/PerformanceView.jsx`, `client/src/components/cartera/OperationsView.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E8-B2 grafico Underwater, panel de drawdown con episodios y rangos extendidos en UI` |
| **E8-B3** | Cierre E8 y actualización de índice/memoria | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E8-B3 actualizar PROJECT_INDEX y estado a E9-B1` |

---

## 12. Etapa 9 (`E9`) · Matriz de Correlación Multi-Mercado (`Diario / Semanal / Mensual`) & Selecciones Guardadas

**Branch:** `feat/cartera-c6-core-satellite` (commits `E9-B1`, `E9-B2`, `E9-B3`).
**Objetivo:** Incorporar análisis de correlación de Pearson entre **Bloques Estratégicos** o entre **todos los activos elegidos** (sin tope de 10: cartera abierta completa, watchlists o selecciones personalizadas guardadas en `cartera_correlation_sets`), usando retornos observados sin forward-fill sobre `market_price_history` con frecuencias **`Diario | Semanal | Mensual`**, ventanas **`3m..DTD`** y backfill histórico hacia atrás on-demand.
**Prototipo visual validado:** `temp/reportes_html/cartera_e8_e9_drawdown_correlacion.html` (gitignored, solo referencia local).

### Contratos Técnicos de Etapa 9
1. **Persistencia de selecciones custom y backup (`server/db.js` + `server/routes/settings.js` + `server/marketDb.js`):**
   - En `server/db.js`: crear `cartera_correlation_sets` (esquema exacto de §2.1, **cero seeds automáticos**).
   - En `server/routes/settings.js`: agregar `'cartera_correlation_sets'` a `PATRIMONIO_TABLES` (después de `'cartera_cash_reservations'`) y subir `version` del backup de `'1.12'` → `'1.13'`.
   - En `server/marketDb.js`: ampliar `getLatestHistoryMeta(symbol)` para devolver `{ min_date, max_date, last_fetched_at }` (`SELECT MIN(date) AS min_date, MAX(date) AS max_date, MAX(fetched_at) AS last_fetched_at ...`).
2. **Motor puro de Correlación (`server/services/carteraCorrelations.js`):**
   - **Ventanas soportadas:** `CORRELATION_WINDOWS = ['3m', '6m', 'YTD', '1a', '2a', '3a', '5a', '7a', '10a', 'DTD']` (resueltas con `resolveDateRange` de `carteraCapital.js`).
   - **Frecuencias de retorno (`daily | weekly | monthly` + `'auto'`):**
     - **PROHIBIDO usar forward-fill** de feriados o fines de semana (evita sesgar Pearson hacia `0` con ceros artificiales).
     - `daily`: retornos entre cierres reales consecutivos de cada símbolo; intersección exacta por fecha `YYYY-MM-DD` por par `(i, j)`.
     - `weekly`: último cierre real de cada semana ISO (`YYYY-Www`) por serie; retornos semanales e intersección por semana ISO (elimina el desfase horario de 4,5h LSE↔NASDAQ y el calendario 24/7 de Crypto).
     - `monthly`: último cierre real de cada mes (`YYYY-MM`) por serie; retornos mensuales e intersección por mes (estándar institucional de largo plazo). Deshabilitado cuando la ventana es `'3m' | '6m' | 'YTD'` (si llega `'monthly'` en esas ventanas, cae a la frecuencia recomendada).
     - **Auto-selección recomendada (`recommendedFrequencyForWindow`):** `'3m'` → `'daily'`; `'6m' | 'YTD' | '1a' | '2a' | '3a'` → `'weekly'`; `'5a' | '7a' | '10a' | 'DTD'` → `'monthly'`.
     - **Mínimo de observaciones comunes:** `15` en `daily`, `10` en `weekly`, `10` en `monthly`. Si `n < minObs` o varianza `<= 1e-14` → `{ r: null, n }` (la UI muestra `—` con tooltip).
   - **2 Modos de cálculo (`mode = 'assets' | 'blocks'`):**
     - `mode = 'assets'` (**sin tope artificial de 10**):
       - Si se especifica `asset_ids` (array de IDs de `cartera_assets`), o `set_id` (resuelve desde `cartera_correlation_sets`), o `watchlist_id` (resuelve desde `cartera_watchlist_items`): evalúa exactamente esos activos del catálogo (posiciones abiertas + watchlists + catálogo).
       - Si no se especifica ninguno: evalúa **todas las posiciones abiertas propias** (excluyendo `cartera_position_exclusions` y respetando `account_id` broker y `category_id` bloque si están activos), ordenadas por peso descendente.
       - Para cada activo resuelve el símbolo Yahoo de su listing principal (priorizando listing con posición abierta o moneda USD) y lee `market_price_history` desde `from - 45d` (margen para tener primer cierre base en retornos semanales/mensuales) hasta `today`.
     - `mode = 'blocks'`: toma los bloques estratégicos padre activos con posición propia (agrupando sub-bloques hijos en su bloque padre), construye una serie índice ponderada de días hábiles reales (excluyendo fines de semana y sin forward-fill entre semanas) a partir de `market_price_history` y calcula la matriz `K×K` entre bloques.
     - **`include_benchmark` (`true | false`):** cuando es `true` y `benchmark !== 'NONE'`, agrega el benchmark al final de `entities` con `is_benchmark: true`.
   - **Salida exacta de `computeCorrelationMatrix` / `loadPortfolioCorrelations`:**
     `{ mode, window, from, to, frequency, recommended_frequency, monthly_allowed, min_obs, entities: [{ id, asset_id?, label, full_name, subtitle, weight_pct?, is_benchmark, symbol, obs_count }], matrix: [[{ r, n }]], top_correlated: [{ a_id, b_id, a_label, b_label, r, n }], top_diversifiers: [...], missing_history: [{ asset_id?, label, symbol, min_date, obs_count }] }`.
     - `top_correlated` (Top 3 mayor `r`) y `top_diversifiers` (Top 3 menor `r`) excluyen pares con `r === null` y excluyen la fila/columna del benchmark para enfocarse en el riesgo real de la selección.
   - **Backfill incremental hacia atrás on-demand (`syncCorrelationHistory`):**
     - Acepta `{ asset_ids?, watchlist_id?, set_id?, window = '1a', benchmarkId = 'SP500', force = false }`.
     - Envía **únicamente símbolos públicos y rangos de calendario** a Yahoo Finance (nunca montos, cantidades ni fechas privadas).
     - Para cada símbolo, consulta `getLatestHistoryMeta(symbol)` (`{ min_date, max_date, last_fetched_at }`):
       - Si no hay filas → pide `[neededFrom .. today + 1d]` (donde `neededFrom = addDaysIso(from, -45)`).
       - Si existe `min_date > addDaysIso(from, 14)` → pide **solo el tramo faltante hacia atrás** `[neededFrom .. addDaysIso(min_date, -1)]`!
       - Si `max_date < latestExpected` (o `force`) → pide delta reciente `[addDaysIso(max_date, 1) .. today + 1d]`.
     - Reutiliza el mismo resolvedor de ETFs UCITS Irlanda de E7 (`resolveYahooSymbol`, `getYahooCandidateSymbols`, `searchYahooSymbolByIsin`) y persiste en `market_price_history` vía `upsertMarketPriceHistory`.
3. **Endpoints en `server/routes/carteraPortfolio.js`:**
   - `GET /api/cartera/portfolio/correlations`: query params `mode`, `window`, `frequency`, `benchmark`, `include_benchmark`, `account_id`, `category_id`, `asset_ids` (CSV de IDs), `watchlist_id`, `set_id`. **0 llamadas de red externas.**
   - `POST /api/cartera/portfolio/correlations/sync`: body `{ asset_ids?, watchlist_id?, set_id?, window?, benchmark?, force? }` — ejecuta `syncCorrelationHistory`.
   - CRUD `cartera_correlation_sets`:
     - `GET /api/cartera/portfolio/correlation-sets` (lista ordenada por `updated_at DESC, name COLLATE NOCASE ASC`).
     - `POST /api/cartera/portfolio/correlation-sets`: valida `name` no vacío (409 si duplicado), `asset_ids` array con `>= 2` IDs válidos de `cartera_assets` (400 si `< 2`), `include_benchmark` booleano, `default_window` ∈ `CORRELATION_WINDOWS`, `default_frequency` ∈ `['daily', 'weekly', 'monthly']`. Devuelve `201` con `id` convertido con `Number(info.lastInsertRowid)`.
     - `PUT /api/cartera/portfolio/correlation-sets/:id`: actualiza nombre/activos/ventana/frecuencia/benchmark (404 si no existe, 409 si nombre duplicado).
     - `DELETE /api/cartera/portfolio/correlation-sets/:id`: elimina selección (404 si no existe).
4. **UI Etapa 9 (`E9-B2`):**
   - `client/src/services/api.js`: agregar `fetchCarteraCorrelations`, `syncCarteraCorrelations`, `fetchCorrelationSets`, `createCorrelationSet`, `updateCorrelationSet`, `deleteCorrelationSet`.
   - `client/src/components/cartera/CorrelationMatrixPanel.jsx` *(nuevo)*:
     - Header con toggle **`Por Bloque` | `Por Activo`** + checkbox **`+ Benchmark`**.
     - En modo **`Por Activo`**:
       - Barra de fuente: dropdown **`Selección`** agrupando *(a) Automáticos* (`Todas las posiciones abiertas`, `Watchlists` cargadas con `fetchCarteraWatchlists`) y *(b) Mis selecciones guardadas* (`cartera_correlation_sets`); botón **`Personalizar activos`**; botón **`Eliminar`** (si hay una selección guardada activa, con `window.confirm`); botón **`Sincronizar histórico ventana`** (resaltado cuando `missing_history.length > 0`).
       - Panel desplegable **`Personalizar activos`**: buscador por ticker/nombre sobre todos los activos del catálogo (`assets`), badges diferenciando *En cartera (`%`)* vs. *Watchlist / Catálogo*, atajos (`Todos en cartera`, `Limpiar`), checkboxes sin límite de 10, y barra inferior **`Guardar selección`** (input nombre + guardar/actualizar si coincide el nombre).
     - Barra temporal: 10 ventanas (`3m | 6m | YTD | 1a` · `2a | 3a | 5a | 7a | 10a | DTD`) + toggle **`Diario | Semanal | Mensual`** (`Mensual` deshabilitado en `3m / 6m / YTD` con tooltip; al cambiar ventana adopta la frecuencia recomendada y permite cambiarla manualmente).
     - **Mapa de calor oscuro (`bg-slate-900`):** escala divergente (`< -0,35` esmeralda fuerte → `-0,35..-0,15` esmeralda → `-0,15..+0,39` pizarra neutro → `+0,40..+0,69` ámbar → `+0,70..+0,84` rose → `≥ +0,85` rose intenso; diagonal `1,00` oscura; `null` como `—`). Scroll horizontal y vertical con headers sticky, densidad compacta automática cuando `entities.length > 10`, crosshair fila+columna en hover, **Inspector de Par** + tarjetas **Mayor solapamiento (Top 3)** y **Mejores diversificadores (Top 3)** + nota metodológica contextual según frecuencia activa.
   - `client/src/components/cartera/PerformanceView.jsx`: renderizar `<CorrelationMatrixPanel />` debajo de `<DrawdownPanel />` pasándole `benchmark`, `accountFilter`, `categoryFilter`, `assets`, `openHoldings` y `reloadToken`.
   - **Íconos:** exclusivamente de `AGENTS.md` §8 (`Layers`, `BarChart3`, `PieChart`, `RotateCcw`, `Save`, `Trash2`, `Info`, `AlertTriangle`, `Check`, `X`, `Plus`, `Loader2`). Sin `localStorage` ni librerías nuevas.

### Bloques Cohesivos · Etapa 9 (`E9`)
| Bloque | Alcance | Archivos Permitidos (Crear / Modificar) | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E9-B1** | Tabla `cartera_correlation_sets` + backup `v1.13`, `min_date` en `marketDb.js`, motor puro `carteraCorrelations.js` (`daily/weekly/monthly`, bloques y todos los activos, backfill hacia atrás), endpoints `/correlations`, `/correlations/sync` y CRUD `/correlation-sets` + tests | `server/db.js`, `server/routes/settings.js`, `server/marketDb.js`, `server/services/carteraCorrelations.js`, `server/services/carteraCorrelations.test.js`, `server/routes/carteraPortfolio.js`, `server/routes/carteraPortfolio.test.js`, `server/routes/cartera.test.js` | `npm test` | `feat(cartera-c6): E9-B1 motor correlacion multi-mercado, backfill historico y selecciones guardadas` |
| **E9-B2** | `CorrelationMatrixPanel.jsx` (Bloques + Todos los activos + Personalizador + Guardar selecciones + 10 ventanas + Diario/Semanal/Mensual + Heatmap oscuro) e integración en `PerformanceView.jsx` | `client/src/services/api.js`, `client/src/components/cartera/CorrelationMatrixPanel.jsx`, `client/src/components/cartera/PerformanceView.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E9-B2 matriz de correlacion interactiva con selector custom y selecciones guardadas` |
| **E9-B3** | Cierre integral C6 (`E1..E9`), prueba backup/restore `v1.13` y actualización final de documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E9-B3 cierre integral C6 Core-Satellite (E1..E9) y backup v1.13` |

---

## 13. Etapa 10 (`E10`) · Estandarización de Filtros en `Rendimiento` (Barra Global Opción B + Desacople Opcional en Correlación)

**Branch:** `feat/cartera-c6-core-satellite` (commits `E10-B1`, `E10-B2`, `E10-B3`).
**Objetivo:** Eliminar la fragmentación y duplicación de filtros en la pestaña `Rendimiento` unificando `Moneda`, `Broker`, `Bloque`, `Universo / Selección de Activos (Watchlists y Selecciones Guardadas)`, `Benchmark`, `Rango (15)`, `Granularidad` y **1 único botón `Sincronizar histórico`** en una sola **Barra Global** arriba de la vista (Opción B), permitiendo además **desacoplar opcionalmente el universo de la Matriz de Correlación** (ej. ver TWR/Drawdown de un subconjunto de activos arriba y la correlación de todas tus posiciones abiertas abajo), y corrigiendo los dos problemas visuales detectados en capturas (`min-w-0` en `xl:col-span-9` y default `Por Activo` en Correlación). **0 tablas nuevas en DB.**
**Prototipo visual validado:** `temp/reportes_html/cartera_e10_filtros_comparador.html` (gitignored, Opción B + desacople opcional).

### Contratos Técnicos de Etapa 10
1. **Filtro por subconjunto de activos y Sync unificado en Backend (`server/services/carteraPerformance.js` + `server/routes/carteraPortfolio.js`):**
   - **Extender `loadPortfolioPerformance()`** para aceptar `assetIds` (`number[] | null`, opcional):
     - Cuando `assetIds` es un array no vacío, filtrar `trades` por `a.id IN (...)` y omitir `brokerMovements` (igual que cuando se filtra por `categoryId`, ya que el efectivo es por cuenta broker y no por activo individual).
     - Construir `selection_info` (cuando `assetIds` fue enviado): `{ requested_count, held_count, unheld_tickers: string[] }` identificando qué activos de la selección elegida no tienen trades en el ámbito activo (típico al elegir una Watchlist con candidatas).
   - **Extender `GET /api/cartera/portfolio/performance`:**
     - Aceptar query params opcionales `asset_ids` (CSV de IDs enteros positivos), `set_id` (resuelve `asset_ids_json` desde `cartera_correlation_sets`) y `watchlist_id` (resuelve `asset_id` desde `cartera_watchlist_items`).
     - Si viene `asset_ids` / `set_id` / `watchlist_id`, filtrar tanto `loadPortfolioPerformance` como `top_holdings` por ese conjunto de activos, devolviendo `selection_info` en `data`.
   - **Extender `syncPerformanceHistory()` y `POST /api/cartera/portfolio/performance/sync`:**
     - Aceptar opcionalmente `{ benchmark, range?, asset_ids?, set_id?, watchlist_id?, force? }`.
     - Además de sincronizar el delta reciente de posiciones operadas + benchmark, si `range` requiere fechas anteriores a `meta.min_date` (ej. `2a..10a`, `DTD`) o si el universo incluye activos del catálogo/watchlist sin trades, ejecuta el **backfill incremental hacia atrás** (`[neededFrom .. min_date - 1]`) reutilizando el resolvedor UCITS de E7 (enviando solo símbolos públicos).
     - Mantener `POST /api/cartera/portfolio/correlations/sync` 100% operativo y retrocompatible para no romper tests de E9.
2. **Selector Reutilizable de Activos (`client/src/components/cartera/AssetSelectionDrawer.jsx`, nuevo):**
   - Extraer el panel desplegable de personalización de activos (buscador en catálogo por ticker/nombre, checkboxes sin tope con badge `%` cartera vs. `Watchlist`, atajos `Todos en cartera` / `Limpiar`, y formulario `Guardar / Actualizar selección` en `cartera_correlation_sets`) como componente puro reutilizable.
   - Consumido **tanto por la Barra Global de `PerformanceView.jsx`** (cuando el usuario personaliza el universo global) **como por `CorrelationMatrixPanel.jsx`** (cuando el usuario elige personalizar solo la matriz).
3. **Barra Global Única y Fixes Visuales (`client/src/components/cartera/PerformanceView.jsx`):**
   - **Fix desborde horizontal:** agregar `min-w-0` en `<div className="xl:col-span-9 min-w-0 space-y-6">` para que matrices `13×13` o mayores scrolleen dentro de su contenedor sin cortar los controles del header.
   - **Barra Global Única (2 filas compactas en tarjeta superior de `Rendimiento`):**
     - **Fila 1 (Universo, Benchmark & Sync):** `USD | ARS` (+ `CCL | Cripto`) · `Broker` · `Bloque` *(si existen categorías)* · **`Universo / Selección`** (`Toda la cartera (según Broker/Bloque)`, `Watchlists`, `Mis selecciones guardadas`, `Personalizada`) + botón `+ Personalizar` (abre `AssetSelectionDrawer`) + botón `Eliminar` (si hay selección guardada activa) · **`Benchmark`** (`S&P 500 ▾`) · **1 único botón `Sincronizar histórico`** (llama al sync unificado pasando `benchmark`, `range` y la selección activa, tanto global como la de correlación si estuviera desacoplada).
     - Si `data.selection_info?.unheld_tickers?.length > 0`, mostrar aviso ámbar transparente indicando que esos activos no tienen operaciones en cartera (TWR y Drawdown se calculan sobre las posiciones reales de la selección; la Matriz de Correlación incluye todos).
     - **Fila 2 (Tiempo unificado):** **15 Rangos** (`1s..1a` · `2a..10a, DTD, Todo`) + **`Granularidad`** (`Auto | Diario | Semanal | Mensual`).
   - **Tarjeta del Gráfico principal:** eliminar los controles ahora elevados a la Barra Global (deja **solo** `Valor | Rendimiento (TWR) | Drawdown`, sub-toggle `Total | PyG` en Valor, y `Pico: Período | Histórico` en Drawdown).
4. **Matriz de Correlación Acoplada con Desacople Opcional (`client/src/components/cartera/CorrelationMatrixPanel.jsx`):**
   - **Cero duplicación temporal ni de Sync:** eliminar su propia fila de 10 rangos, su toggle `Diario/Semanal/Mensual` y su botón `Sincronizar histórico ventana`.
   - Hereda automáticamente `range`, `granularity` y `benchmark` desde `PerformanceView.jsx`:
     - Mapeo limpio de rango global a ventana de correlación: `1s | 2s | MTD | 1m` → `'3m'` (mostrando badge ámbar discreto *"Piso correlación: 3m"*); `Todo` → `'10a'`; resto (`3m..DTD`) 1:1.
     - Frecuencia: pasa `granularity` global directo a `GET /api/cartera/portfolio/correlations` (`carteraCorrelations.js` ya resuelve `'auto'` y clampea `'monthly'` si `< 1a`, mostrando badge informativo con la frecuencia efectiva usada).
   - **Default inteligente (`Por Activo`):** iniciar `mode` en `'assets'` (en lugar de `'blocks'`); si el usuario cambia a `'blocks'` y la respuesta trae `< 2` bloques clasificados (ej. solo `Sin clasificar`), mostrar un aviso amigable invitando a asignar bloques en `Estrategia` o `Catálogo`.
   - **Desacople opcional de universo (para análisis cruzado):**
     - En modo `Por Activo`, ofrecer un selector compacto **`Universo`** cuyo valor por defecto es **`Seguir filtro global`** (hereda `Broker`, `Bloque` y/o la `Selección` elegida arriba).
     - Permite cambiar en 1 clic a **`Todas las posiciones abiertas`** (p. ej. si arriba estás filtrando 3 acciones para TWR/Drawdown y abajo querés ver la matriz de toda tu cartera), cualquier **`Watchlist`**, cualquier **`Selección guardada`** o **`+ Personalizar solo matriz`** (reutilizando `AssetSelectionDrawer`).
     - Cuando está desacoplada del filtro global, mostrar badge ámbar compacto con botón **`Volver al global`** (1 clic).
   - **Íconos:** solo de la lista permitida de `AGENTS.md` §8. Sin `localStorage` ni librerías nuevas.

### Bloques Cohesivos · Etapa 10 (`E10`)
| Bloque | Alcance | Archivos Permitidos (Crear / Modificar) | Validación Determinista | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **E10-B1** | Filtro `asset_ids` / `set_id` / `watchlist_id` + `selection_info` en `carteraPerformance.js` y `/performance`, sync unificado con backfill por rango + tests | `server/services/carteraPerformance.js`, `server/services/carteraPerformance.test.js`, `server/routes/carteraPortfolio.js`, `server/routes/carteraPortfolio.test.js` | `npm test` | `feat(cartera-c6): E10-B1 filtro por activos y selecciones en performance y sync historico unificado` |
| **E10-B2** | `AssetSelectionDrawer.jsx` reutilizable, Barra Global Única en `PerformanceView.jsx`, fix `min-w-0`, desacople opcional y herencia de tiempo/sync en `CorrelationMatrixPanel.jsx` | `client/src/services/api.js`, `client/src/components/cartera/AssetSelectionDrawer.jsx`, `client/src/components/cartera/PerformanceView.jsx`, `client/src/components/cartera/CorrelationMatrixPanel.jsx` | `npm run build ; npm --prefix client run lint` | `feat(cartera-c6): E10-B2 barra global unificada en Rendimiento, selector dual reutilizable y fix overflow` |
| **E10-B3** | Cierre integral C6 (`E1..E10`) y actualización de `PROJECT_INDEX.md` + `.MEMORY/active_tasks.md` | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(cartera-c6): E10-B3 cierre integral C6 Core-Satellite (E1..E10)` |

---

## 14. Prompts de Handoff (`/atomic` v6 — Template U1 · Branch Única `feat/cartera-c6-core-satellite`)

> `E1` a `E9` ya están completadas en `feat/cartera-c6-core-satellite`. La etapa **`E10`** cierra el pulido de filtros unificados en `Rendimiento` sobre **esta misma branch** (1 chat limpio con Claude Sonnet o Gemini Pro en exigencia Media).

### 🚀 Handoff · Chat Etapa 10 (`E10`: bloques `E10-B1..E10-B3`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 10 (bloques E10-B1, E10-B2 y E10-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` sobre la branch actual `feat/cartera-c6-core-satellite`.
Reglas clave de E10:
- 0 tablas nuevas en DB (reutilizar `cartera_correlation_sets` de E9). Mantener retrocompatible `POST /api/cartera/portfolio/correlations/sync` para que ningún test de E9 falle.
- En backend (`carteraPerformance.js` + `carteraPortfolio.js`): soportar `asset_ids`, `set_id` y `watchlist_id` en `GET /api/cartera/portfolio/performance` (omitiendo `brokerMovements` cuando se filtra por activos, devolviendo `selection_info: { requested_count, held_count, unheld_tickers }` y filtrando `top_holdings`), y unificar `POST /api/cartera/portfolio/performance/sync` para cubrir backfill hacia atrás según `range` + activos custom/watchlist.
- En frontend: crear `AssetSelectionDrawer.jsx` reutilizable; unificar en `PerformanceView.jsx` una sola Barra Global arriba (`USD/ARS`, `Broker`, `Bloque`, `Universo/Selección + Personalizar`, `Benchmark`, 1 único botón `Sincronizar histórico`, `15 Rangos` y `Granularidad`); aplicar fix `min-w-0` en `xl:col-span-9`; y en `CorrelationMatrixPanel.jsx` quitar barras duplicadas de rango/granularidad/sync (heredando de arriba con piso `3m` y `Todo -> 10a`), arrancar en `Por Activo` por defecto con aviso claro si `Por Bloque` tiene `< 2` bloques clasificados, y ofrecer selector compacto de desacople opcional (`Seguir filtro global` por defecto vs `Todas las posiciones abiertas` / `Watchlist` / `Guardada` / `Personalizar solo matriz`).
- Usar solo íconos Lucide permitidos de AGENTS.md §8, sin `localStorage` ni librerías nuevas.
Ejecutá E10-B1, E10-B2 y E10-B3 en secuencia, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar marcá `cartera_c6_core_satellite` como `COMPLETADO (E1..E10)` en `.MEMORY/active_tasks.md` y emití el Reporte Final (Template U2).
```

---

<details>
<summary>Prompts históricos ya ejecutados (E4..E9)</summary>

### 🚀 Handoff · Chat Etapa 8 (`E8`: bloques `E8-B1..E8-B3`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 8 (bloques E8-B1, E8-B2 y E8-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` sobre la branch actual `feat/cartera-c6-core-satellite`.
Reglas clave de E8:
- 0 tablas nuevas en DB y 0 llamadas extra a APIs externas; todo se calcula sobre la serie TWR diaria (`cum_index`) y `market_price_history` existentes.
- Ampliá `TRADE_RANGE_KEYS` en `server/services/carteraCapital.js` a los 15 rangos (`1s | 2s | MTD | 1m | 3m | 6m | YTD | 1a | 2a | 3a | 5a | 7a | 10a | DTD | Todo`) y propagalos en `PerformanceView.jsx` y `OperationsView.jsx`.
- Calculá `computeDrawdowns` SIEMPRE sobre la serie diaria completa antes del downsampling; al agrupar weekly/monthly en `downsamplePerformanceSeries()`, preservá `Math.min` para `dd_pct` y `bench_dd_pct` para no esconder pisos; soportá `peak_mode=window|all_time` (default `window`), `min_dd_pct` (default `2`) y `benchmark_dd_pct` como retorno exacto del benchmark en `[peak_date -> trough_date]`.
- En UI: 3er modo `Drawdown` (Underwater Recharts) + `DrawdownPanel.jsx` (4 KPIs + tabla de episodios Top 5/Top 10, umbral `1%/2%/5%`, clic en fila para resaltar episodio en el gráfico) usando solo íconos Lucide permitidos de AGENTS.md §8.
Ejecutá E8-B1, E8-B2 y E8-B3 en secuencia, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar actualizá el Bloque Actual en `.MEMORY/active_tasks.md` a `E9-B1` y emití el Reporte Final (Template U2).
```

### 🚀 Handoff · Chat Etapa 9 (`E9`: bloques `E9-B1..E9-B3`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 9 (bloques E9-B1, E9-B2 y E9-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` sobre la branch actual `feat/cartera-c6-core-satellite`.
Prerrequisito: verificar que E8 (`E8-B1..E8-B3`) esté commiteada en esta branch antes de empezar.
Reglas clave de E9:
- Agregá la tabla `cartera_correlation_sets` en `server/db.js` (cero seeds), registrala en `PATRIMONIO_TABLES` en `server/routes/settings.js` y subí backup `version` a `'1.13'`. Ampliá `getLatestHistoryMeta()` en `server/marketDb.js` para devolver `min_date`.
- En `server/services/carteraCorrelations.js`: retornos observados SIN forward-fill (`daily | weekly | monthly`, auto-frecuencia por ventana: `3m->daily`, `6m..3a->weekly`, `5a..10a/DTD->monthly`, deshabilitar `monthly` en `< 1a`, mínimo `15` obs en diario y `10` en semanal/mensual). Soportar `mode=blocks` y `mode=assets` SIN tope de 10 (todas las posiciones abiertas, watchlists o selección custom).
- `GET /api/cartera/portfolio/correlations` hace 0 llamadas externas; `POST /api/cartera/portfolio/correlations/sync` realiza backfill hacia atrás on-demand solo del tramo faltante `[neededFrom .. min_date - 1]` usando símbolos públicos y el resolvedor UCITS de E7.
- CRUD completo `/api/cartera/portfolio/correlation-sets` + `CorrelationMatrixPanel.jsx` en tema oscuro (`bg-slate-900`, headers sticky H+V, modo compacto `> 10` cols, buscador/personalizador de activos + guardar/borrar selección, Inspector de Par + Top 3 Solapamiento / Top 3 Diversificadores) usando solo íconos Lucide permitidos de AGENTS.md §8.
Ejecutá E9-B1, E9-B2 y E9-B3 en secuencia, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar marcá `cartera_c6_core_satellite` como `COMPLETADO (E1..E9)` en `.MEMORY/active_tasks.md` y emití el Reporte Final (Template U2).
```

### 🚀 Handoff · Chat Etapa 4 (`E4`: bloques `E4-B1..E4-B3`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 4 (bloques E4-B1, E4-B2 y E4-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` sobre la branch actual `feat/cartera-c6-core-satellite`.
Recordá respetar AGENTS.md §5 (cero seeds en db.js: la plantilla default de Estrategia es virtual en memoria hasta que el usuario haga clic en Adoptar), alinear los 5 sub-factores exactos de Satélite, y proteger en bulk-delete cualquier activo con historial en cartera_trades ofreciendo desactivarlo.
Ejecutá E4-B1, E4-B2 y E4-B3 en secuencia, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar actualizá el Bloque Actual en `.MEMORY/active_tasks.md` a `E5-B1` y emití el Reporte Final (Template U2).
```

### 🚀 Handoff · Chat Etapa 5 (`E5`: bloques `E5-B1..E5-B3`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 5 (bloques E5-B1, E5-B2 y E5-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` sobre la branch actual `feat/cartera-c6-core-satellite`.
Recordá implementar los 9 rangos (`1s | 2s | MTD | 1m | 3m | 6m | YTD | 1a | Todo`), selector de agrupación (`Plana | Semanal | Mensual | Trimestral`), los 4 KPIs reales sin compras/ventas brutas y la fórmula exacta de Capital Propio vs. Ganancias (100% propio si hay pérdida).
Ejecutá E5-B1, E5-B2 y E5-B3 en secuencia, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar actualizá el Bloque Actual en `.MEMORY/active_tasks.md` a `E6-B1` y emití el Reporte Final (Template U2).
```

### 🚀 Handoff · Chat Etapa 6 (`E6`: bloques `E6-B1..E6-B3`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 6 (bloques E6-B1, E6-B2 y E6-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` sobre la branch actual `feat/cartera-c6-core-satellite`.
Recordá guardar `market_price_history` en `data/market_fundamentals.db` (`server/marketDb.js`, aislado de `finanzas.db`), hacer sync incremental solo con símbolos públicos, calcular TWR siempre en resolución diaria interna y ofrecer selector de granularidad (`Auto | Diario | Semanal | Mensual`) sobre los 9 rangos (`1s..Todo`).
Ejecutá E6-B1, E6-B2 y E6-B3 en secuencia, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar actualizá el Bloque Actual en `.MEMORY/active_tasks.md` a `E7-B1` y emití el Reporte Final (Template U2).
```

### 🚀 Handoff · Chat Etapa 7 (`E7`: bloques `E7-B1..E7-B2`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 7 (bloques E7-B1 y E7-B2)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` sobre la branch actual `feat/cartera-c6-core-satellite`.
Foco estricto en mini-fix de resolución/precios/histórico de ETFs UCITS de Irlanda (`IE...`, `LSEETF`, `SMART`, `GBp/GBX`) y smoke-check integral de todo C6 (`E1..E7`) sin abrir todavía el rediseño grande de APIs e IA (fase post-C6).
Ejecutá E7-B1 y E7-B2 en secuencia, validando por consola (`npm test ; npm run build ; npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar marcá `cartera_c6_core_satellite` como `COMPLETADO (E1..E7)` en `.MEMORY/active_tasks.md` y emití el Reporte Final (Template U2).
```
</details>

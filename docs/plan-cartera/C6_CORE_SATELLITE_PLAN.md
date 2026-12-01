# Plan Maestro · Cartera C6 Core-Satellite (3 Etapas · `E1` a `E3` en Branch Única)

> **Estado:** `LISTO PARA EJECUTAR (A1..A12 CERRADAS · OPCIÓN 2 RESCATE QUIRÚRGICO)`
> **Branch única de todo C6:** `feat/cartera-c6-core-satellite` (creada limpia desde `feat/cartera_de_inversiones_v2` HEAD `41ef2b0`, sin mergear la vieja `feat/cartera-c6-vistas`). Las 3 etapas (`E1`, `E2`, `E3`) se implementan con commits secuenciales sobre **esta misma branch** (1 chat limpio por etapa para cuidar contexto y *Prompt Cache*).
> **Rescate preparado en local (`temp/rescate_c6/`):** 5 archivos sólidos y puros de `feat/cartera-c6-vistas` (no tocados por `Impeccable`) listos para copiar dentro de `E1-B1` y `E1-B2`.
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
```

### 2.2 Columnas nuevas vía `addColumnIfMissing()`
- **Etapa 2 (`cartera_categories`):** `parent_id INTEGER REFERENCES cartera_categories(id) ON DELETE SET NULL`, `role_group TEXT NOT NULL DEFAULT 'risk'`, `sort_order INTEGER NOT NULL DEFAULT 0`, `exit_rule TEXT`.
- **Etapa 2 (`cartera_assets`):** `sector_weights_json TEXT` (look-through sectorial manual opcional en ETFs, ej. `{"Technology": 25.0}`).
- **Etapa 3 (`cartera_assets`):** `conviction_tier TEXT` (`NULL | 'tier_1' | 'tier_2' | 'tier_3'`), `exit_rule TEXT`.
- **Etapa 3 (`settings`):** key `cartera_strategy_playbook` (JSON `{ rules, roadmap }`).

### 2.3 Orden en `PATRIMONIO_TABLES` (`server/routes/settings.js`) y Backup
Subir `version` de `'1.10'` → `'1.11'` (Etapa 1 agrega custodia; Etapa 2 agrega estrategia y reservas):
```text
..., 'cartera_categories', 'cartera_assets', 'cartera_listings', 'cartera_watchlists',
'cartera_watchlist_items', 'cartera_prices', 'cartera_fundamentals',
'cartera_import_batches', 'cartera_trades', 'cartera_llm_suggestions',
'cartera_custody_groups', 'cartera_position_exclusions',
'cartera_strategy_profiles', 'cartera_strategy_targets', 'cartera_cash_reservations',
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

## 6. Prompts de Handoff (`/atomic` v6 — Template U1 · Branch Única `feat/cartera-c6-core-satellite`)

> Todas las etapas corren sobre la **misma branch** `feat/cartera-c6-core-satellite` (haciendo backup previo de `data/finanzas.db` si probás manualmente: `Copy-Item data\finanzas.db data\finanzas.pre-c6.db`). Abrí 1 chat limpio por etapa (Claude Sonnet o Gemini Pro en exigencia Media) para mantener el *Prompt Cache* eficiente.

### 🚀 Handoff · Chat Etapa 1 (`E1`: bloques `E1-B1..E1-B3`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 1 (bloques E1-B1, E1-B2 y E1-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` sobre la branch actual `feat/cartera-c6-core-satellite`.

Reglas clave para este arranque limpio (Opción 2):
- En E1-B1 rescatá los 4 archivos base desde `temp/rescate_c6/server/` (`carteraPortfolio.js`, `carteraPortfolio.test.js`, `routes/carteraPortfolio.js`, `routes/carteraPortfolio.test.js`) y extendelos según la sección 3 del plan. NUNCA pises `server/index.js` desde otra branch: agregá manualmente el registro de `/api/cartera/portfolio` y `/api/cartera/custody`.
- En E1-B2 rescatá `temp/rescate_c6/client/src/components/cartera/MetricCells.jsx` y agregá manualmente las funciones nuevas en `client/src/services/api.js`.
- Ejecutá E1-B1, E1-B2 y E1-B3 en secuencia en esta misma sesión, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar actualizá el Bloque Actual en `.MEMORY/active_tasks.md` a `E2-B1` y emití el Reporte Final (Template U2).
```

### 🚀 Handoff · Chat Etapa 2 (`E2`: bloques `E2-B1..E2-B3`, en la misma branch `feat/cartera-c6-core-satellite`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 2 (bloques E2-B1, E2-B2 y E2-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` continuando sobre la branch actual `feat/cartera-c6-core-satellite`.
Ejecutá E2-B1, E2-B2 y E2-B3 en secuencia, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar actualizá el Bloque Actual en `.MEMORY/active_tasks.md` a `E3-B1` y emití el Reporte Final (Template U2).
```

### 🚀 Handoff · Chat Etapa 3 (`E3`: bloques `E3-B1..E3-B3`, en la misma branch `feat/cartera-c6-core-satellite`)
```text
/atomic continue docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md
Vas a ejecutar ÚNICAMENTE la **Etapa 3 (bloques E3-B1, E3-B2 y E3-B3)** del plan en `docs/plan-cartera/C6_CORE_SATELLITE_PLAN.md` continuando sobre la branch actual `feat/cartera-c6-core-satellite`.
Ejecutá E3-B1, E3-B2 y E3-B3 en secuencia, validando cada bloque por consola (`npm test`, `npm run build`, `npm --prefix client run lint`), haciendo 1 commit por bloque con `git add` explícito y sin push ni merge. Al finalizar marcá `cartera_c6_core_satellite` como `COMPLETADO` en `.MEMORY/active_tasks.md` y emití el Reporte Final (Template U2).
```

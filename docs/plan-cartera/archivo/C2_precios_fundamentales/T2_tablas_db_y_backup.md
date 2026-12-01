# C2 · Tarea T2: Tablas de precios, fundamentales y consumo de APIs (`server/db.js` y `server/routes/settings.js`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T2 tablas de precios, fundamentales y consumo de APIs`

---

## 1. Prerrequisitos
- [ ] Tarea T1 commiteada (`docs(cartera-c2): T1 resultado del spike de Alpha Vantage y quote`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `server/db.js` | MODIFICAR | Bloque `cartera_*` (`L430-L433`, justo después de `idx_cartera_watchlist_items_asset`) |
| `server/routes/settings.js` | MODIFICAR | `PATRIMONIO_TABLES` (`L8`) y `version` (`L160`) |

---

## 3. Instrucciones detalladas

### 3.1 Modificar `server/db.js`
En [`server/db.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/db.js#L430-L433), dentro del `db.exec` del bloque `// --- Cartera: catalog and watchlists (C1) ---`, **después** de `CREATE INDEX IF NOT EXISTS idx_cartera_watchlist_items_asset ON cartera_watchlist_items(asset_id);`, agregar **exactamente**:

```sql
    CREATE TABLE IF NOT EXISTS cartera_prices (
      listing_id INTEGER NOT NULL,
      source TEXT NOT NULL,
      price REAL NOT NULL CHECK(price >= 0),
      currency TEXT NOT NULL,
      as_of TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (listing_id, source),
      FOREIGN KEY (listing_id) REFERENCES cartera_listings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cartera_fundamentals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      source TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      pe_trailing REAL,
      pe_forward REAL,
      peg REAL,
      eps_ttm REAL,
      shares_outstanding REAL,
      beta REAL,
      ev_to_ebitda REAL,
      roe REAL,
      gross_margin REAL,
      operating_margin REAL,
      net_margin REAL,
      revenue_growth_yoy REAL,
      earnings_growth_yoy REAL,
      dividend_yield REAL,
      week_52_high REAL,
      week_52_low REAL,
      market_cap REAL,
      analyst_target REAL,
      target_currency TEXT,
      rec_strong_buy INTEGER,
      rec_buy INTEGER,
      rec_hold INTEGER,
      rec_sell INTEGER,
      rec_strong_sell INTEGER,
      latest_quarter TEXT,
      roic REAL,
      fcf_ttm REAL,
      ebitda_ttm REAL,
      total_cash REAL,
      total_debt REAL,
      interest_expense_ttm REAL,
      effective_tax_rate REAL,
      buyback_yield REAL,
      statements_period TEXT,
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_fundamentals_lookup ON cartera_fundamentals(asset_id, kind, fetched_at);

    CREATE TABLE IF NOT EXISTS cartera_api_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      symbol TEXT,
      status TEXT NOT NULL,
      called_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_api_calls_lookup ON cartera_api_calls(provider, called_at);
```

> **Notas de diseño:**
> - `source`, `kind`, `provider` y `status` **no** llevan `CHECK` estático en SQLite para permitir incorporar nuevas fuentes en el futuro sin recrear tablas (`AGENTS.md` §5).
> - `cartera_fundamentals` incluye en su DDL inicial tanto las columnas base de `C2` como los inputs contables de `OVERVIEW`, `INCOME_STATEMENT`, `BALANCE_SHEET` y `CASH_FLOW` requeridos por el motor cuantitativo DCF/Múltiplos (`ESPECIFICACION_VALUACION_DCF.md`), evitando futuras migraciones `ALTER TABLE`.
> - Los ratios (`roe`, `roic`, márgenes, `dividend_yield`, `revenue_growth_yoy`, `earnings_growth_yoy`, `effective_tax_rate`, `buyback_yield`) se almacenan como **fracción** (`0.25` = 25%).

### 3.2 Modificar `server/routes/settings.js`
En [`server/routes/settings.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/routes/settings.js):
1. En `PATRIMONIO_TABLES` (`L8`), agregar al final (después de `'cartera_watchlist_items'`):
   `'cartera_prices', 'cartera_fundamentals'`
   *(No agregar `cartera_api_calls`: es un registro operativo de rate-limit/presupuesto, no datos financieros del usuario).*
2. En el endpoint de backup (`L160`), actualizar la versión:
   `version: '1.6'` $\rightarrow$ `version: '1.7'`.

---

## 4. Checks de verificación
```powershell
npm test
# Todos los tests existentes deben pasar en verde.
```

---

## 5. Commit
```powershell
git add server/db.js server/routes/settings.js
git commit -m "feat(cartera-c2): T2 tablas de precios, fundamentales y consumo de APIs"
```

---

## 6. Hand-off Prompt para T3
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T2 ya está finalizada y commiteada con `feat(cartera-c2): T2 tablas de precios, fundamentales y consumo de APIs`.

Ahora implementá la tarea T3 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T3_logica_fundamentales.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T4.
```

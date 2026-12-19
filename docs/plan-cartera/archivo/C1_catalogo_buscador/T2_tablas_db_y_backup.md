# C1 · Tarea T2: Tablas en `server/db.js` y backup v1.6

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T2 tablas de catálogo y watchlists`

---

## 1. Prerrequisitos
- [ ] Tarea T1 commiteada (`docs(cartera-c1): T1 resultado del spike de Finnhub y OpenFIGI`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR (agregar las 5 tablas de Cartera) |
| `server/routes/settings.js` | MODIFICAR (agregar tablas a `PATRIMONIO_TABLES` y subir versión a `1.6`) |

---

## 3. Instrucciones detalladas

### 2.1 Tablas en `server/db.js`
Al final de la función `initDatabase()`, **inmediatamente antes** de la llamada a `seedInitialData();`, agregar **exactamente**:

```js
  // --- Cartera: catalog and watchlists (C1) ---
  db.exec(`
    CREATE TABLE IF NOT EXISTS cartera_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      color TEXT NOT NULL DEFAULT '#6366f1',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cartera_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      asset_class TEXT NOT NULL CHECK(asset_class IN ('stock', 'etf', 'crypto', 'cedear', 'bond', 'fund', 'other')),
      category_id INTEGER,
      isin TEXT UNIQUE,
      share_class_figi TEXT UNIQUE,
      country TEXT,
      sector TEXT,
      industry TEXT,
      description TEXT,
      my_call TEXT CHECK(my_call IS NULL OR my_call IN ('BUY', 'HOLD', 'HOLD_ROTATE', 'SELL')),
      my_thesis TEXT,
      my_call_updated_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES cartera_categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS cartera_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      ticker TEXT NOT NULL,
      exchange TEXT NOT NULL,
      currency TEXT NOT NULL,
      figi TEXT,
      provider_symbol TEXT,
      is_primary INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(ticker, exchange),
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_listings_asset ON cartera_listings(asset_id);

    CREATE TABLE IF NOT EXISTS cartera_watchlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cartera_watchlist_items (
      watchlist_id INTEGER NOT NULL,
      asset_id INTEGER NOT NULL,
      note TEXT,
      added_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (watchlist_id, asset_id),
      FOREIGN KEY (watchlist_id) REFERENCES cartera_watchlists(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_watchlist_items_asset ON cartera_watchlist_items(asset_id);
  `);
```
*(Nota: `currency` en `cartera_listings` NO lleva CHECK intencionalmente según Decisión D5).*

### 2.2 Backup en `server/routes/settings.js`
1. Al final del array `PATRIMONIO_TABLES`, agregar en este orden:
   `'cartera_categories', 'cartera_assets', 'cartera_listings', 'cartera_watchlists', 'cartera_watchlist_items'`
2. Cambiar `version: '1.5'` por `version: '1.6'`.

---

## 4. Checks de verificación

Ejecutar en PowerShell:
1. `npm test`  
   *(Todo en verde; los tests existentes deben seguir pasando sobre la base temporal).*
2. Iniciar el servidor y verificar el backup:
   ```powershell
   Invoke-RestMethod "http://127.0.0.1:3001/api/settings/backup" | ConvertTo-Json -Depth 3
   ```
   *(Debe retornar `version: "1.6"` y las 5 tablas nuevas como arrays vacíos).*

---

## 5. Commit
```bash
git add server/db.js server/routes/settings.js
git commit -m "feat(cartera-c1): T2 tablas de catálogo y watchlists"
```

---

## 6. Hand-off Prompt para T3
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T2 ya está finalizada y commiteada con `feat(cartera-c1): T2 tablas de catálogo y watchlists`.

Ahora implementá la tarea T3 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T3_logica_catalogo.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T4.
```

# C3 · Tarea T1: Tablas en `server/db.js` y backup v1.8

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commit de la tarea:** `feat(cartera-c3): T1 tabla de operaciones`

---

## 1. Prerrequisitos
- [x] Fase C2 mergeada.
- [x] Variable `FINANZAS_DB_PATH` activa.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR (agregar tabla `cartera_trades` e índice) |
| `server/routes/settings.js` | MODIFICAR (agregar `cartera_trades` a `PATRIMONIO_TABLES` y subir a versión `1.8`) |

---

## 3. Instrucciones detalladas

### 3.1 DDL en `server/db.js`
Agregar dentro del bloque de Cartera en `initDatabase()`:
```sql
CREATE TABLE IF NOT EXISTS cartera_trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  trade_type TEXT NOT NULL CHECK(trade_type IN ('buy', 'sell')),
  quantity TEXT NOT NULL,
  price REAL NOT NULL CHECK(price >= 0),
  fee REAL NOT NULL DEFAULT 0 CHECK(fee >= 0),
  date TEXT NOT NULL,
  time TEXT,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (listing_id) REFERENCES cartera_listings(id) ON DELETE RESTRICT,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cartera_trades_position ON cartera_trades(listing_id, account_id, date, id);
```

### 3.2 Backup en `server/routes/settings.js`
- Incluir `'cartera_trades'` al final del array `PATRIMONIO_TABLES`.
- Incrementar versión de backup: `version: '1.8'`.

---

## 4. Verificación
- `npm test` en verde.
- `GET /api/settings/backup` exporta `version: '1.8'` con `cartera_trades: []`.

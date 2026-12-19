# C3B · Tarea T1: Base de Datos Data-Lake (`server/marketDb.js` y `server/scripts/run-tests.js`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `feat(cartera-c3b): T1 base de datos data lake y cola de mercado`

---

## 1. Prerrequisitos

- [x] Rama `feat/cartera-c3b-mercados` activa.
- [x] Node.js `>=22.5` con `DatabaseSync` (`node:sqlite`).

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `server/marketDb.js` | CREAR | Conexión y DDL para Data Lake `data/market_fundamentals.db` (`raw_api_responses` y `cartera_api_queue`) |
| `server/scripts/run-tests.js` | MODIFICAR | Aislamiento de tests asignando `process.env.MARKET_DB_PATH` a directorio temporal |

---

## 3. Instrucciones detalladas

### 3.1 Creación de `server/marketDb.js`
1. Importar `DatabaseSync` desde `node:sqlite`.
2. Resolver la ruta de la base usando `process.env.MARKET_DB_PATH || path.join(__dirname, '..', 'data', 'market_fundamentals.db')`.
3. Asegurar la creación del directorio `data/` si no existe.
4. Crear las tablas e índices si no existen:
   ```sql
   CREATE TABLE IF NOT EXISTS raw_api_responses (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     provider TEXT NOT NULL,         -- 'finnhub', 'alphavantage', 'binance', 'yahoo'
     endpoint TEXT NOT NULL,         -- '/quote', 'INCOME_STATEMENT', 'ticker/24hr', etc.
     symbol TEXT NOT NULL,
     status_code INTEGER DEFAULT 200,
     fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
     payload_json TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS idx_raw_api_lookup ON raw_api_responses(provider, symbol, fetched_at);

   CREATE TABLE IF NOT EXISTS cartera_api_queue (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     provider TEXT NOT NULL,         -- 'alphavantage'
     endpoint TEXT NOT NULL,         -- 'INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW'
     symbol TEXT NOT NULL,
     priority INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL CHECK(status IN ('pending', 'processing', 'completed', 'failed')),
     attempts INTEGER NOT NULL DEFAULT 0,
     error_message TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     executed_at TEXT
   );
   CREATE INDEX IF NOT EXISTS idx_api_queue_status ON cartera_api_queue(status, priority DESC, id ASC);
   ```
5. Exportar funciones helper:
   - `getMarketDb()`: retorna la instancia de `DatabaseSync`.
   - `saveRawApiResponse(provider, endpoint, symbol, data, statusCode = 200)`: serializa `data` a JSON e inserta síncronamente en `raw_api_responses`.
   - `closeMarketDb()`: cierra la base si está abierta (útil para limpieza de tests).

### 3.2 Modificación de `server/scripts/run-tests.js`
1. Configurar `process.env.MARKET_DB_PATH = path.join(tmpDir, 'test-market.db')`.
2. Propagar `MARKET_DB_PATH` en el objeto `env` que se le pasa a `spawnSync` para correr los tests del backend.

---

## 4. Verificación

1. `npm test` debe correr y pasar sin alterar `data/market_fundamentals.db`.
2. Verificar que al invocar `saveRawApiResponse(...)`, los registros se insertan correctamente en la base temporal.

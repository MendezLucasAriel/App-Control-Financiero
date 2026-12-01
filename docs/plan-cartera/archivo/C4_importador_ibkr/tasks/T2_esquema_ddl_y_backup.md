# [T2] Esquema DDL de Lotes, Columnas Evolutivas y Configuración de Backup

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja)
- **Archivos Permitidos:** `server/db.js`, `server/routes/settings.js`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §3 (DDL de `cartera_import_batches`, migraciones evolutivas con `addColumnIfMissing` para `cartera_listings` y `cartera_trades`, y configuración de `PATRIMONIO_TABLES`).
- **Criterio de Aceptación:**
  1. En `server/db.js`:
     - Crear tabla `cartera_import_batches` con columnas: `id` (INTEGER PK AUTOINCREMENT), `source` (TEXT NOT NULL), `file_name` (TEXT), `rows_total` (INTEGER DEFAULT 0), `rows_new` (INTEGER DEFAULT 0), `rows_duplicate` (INTEGER DEFAULT 0), `rows_skipped` (INTEGER DEFAULT 0), `created_at` (TEXT DEFAULT datetime('now')).
     - Agregar columna `ibkr_conid` (TEXT) en `cartera_listings` con índice único parcial `idx_cartera_listings_ibkr_conid WHERE ibkr_conid IS NOT NULL`.
     - Agregar columnas en `cartera_trades`: `source` (TEXT NOT NULL DEFAULT 'manual'), `external_id` (TEXT), `batch_id` (INTEGER REFERENCES cartera_import_batches(id) ON DELETE SET NULL).
     - Crear índice único parcial `idx_cartera_trades_external ON cartera_trades(source, external_id) WHERE external_id IS NOT NULL`.
  2. En `server/routes/settings.js`:
     - Agregar `'cartera_import_batches'` en `PATRIMONIO_TABLES` inmediatamente antes de `'cartera_trades'`.
     - Actualizar `version: '1.8'` a `version: '1.9'`.
  3. Las migraciones deben ser 100% idempotentes al reiniciar la aplicación.
- **Smoke Test Local:** `npm test; node -e "import('./server/db.js').then(() => console.log('DB Init OK'))"`
- **Commit Previsto:** `feat(cartera-c4): T2 lotes de importación y columnas de IBKR`

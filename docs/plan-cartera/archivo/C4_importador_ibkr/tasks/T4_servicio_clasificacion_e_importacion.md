# [T4] Servicio de Clasificación, Importación Atómica y Reversión de Lotes (`carteraImport.js`)

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Alta
- **Modelo Asignado:** `pro`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/services/carteraImport.js`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2 (`withTransaction`, `CURRENCIES`, `roundMoney`, `toNumber`, `insertMovement`, `deleteMovementsFor`, `negativeBalanceWarnings`, `getActiveAccount`, `tradeCashAmount`, `replayPositions`, `getCarteraPositionTrades`, `normalizeTicker`, `parseFlexCsv`).
- **Criterio de Aceptación:**
  1. Implementar `findListingForIbkrRow(row)`:
     - Resolución jerárquica de activos: primero por `conid`, luego por `isin` (misma moneda), luego por ticker US normalizado (`BRK B` -> `BRK.B`).
  2. Implementar `classifyIbkrFile(text, accountMap = {})`:
     - Clasifica cada fila en: `new` (en catálogo y no importada), `duplicate` (mismo `external_id` ya existente o repetido en archivo), `unmapped` (no existe en catálogo) o `invalid` (moneda no soportada, comisión en otra divisa o error de parsing).
     - Retorna `{ rows, summary, ibkr_accounts, unmapped_assets }`.
  3. Implementar `confirmIbkrImport(text, fileName, accountMap = {})`:
     - Re-parsea y re-clasifica el archivo en el servidor.
     - Valida que las cuentas asociadas sean de tipo `broker` o `exchange` activas.
     - En `withTransaction`:
       - Inserta el registro en `cartera_import_batches`.
       - Inserta cada trade con `source = 'ibkr'`, `external_id` y `batch_id`.
       - Inserta movimiento en `account_movements` con `ref_type = 'trade'`, `ref_id = tradeId`.
       - Asocia `ibkr_conid` en `cartera_listings` si no estaba seteado.
       - Ejecuta `replayPositions` para cada posición impactada; si ocurre sobreventa (`InsufficientQuantityError`), la transacción hace rollback total y rechaza la importación.
     - Retorna `{ batch_id, imported, warnings }` con `negativeBalanceWarnings`.
  4. Implementar `listImportBatches()`: devuelve los últimos 20 lotes con `trades_left`.
  5. Implementar `undoImportBatch(id)`: elimina trades y sus movimientos asociados dentro de `withTransaction`, revalida tenencias con `replayPositions` y borra el registro del lote.
- **Smoke Test Local:** `node -e "import('./server/services/carteraImport.js').then(() => console.log('carteraImport syntax OK'))"`
- **Commit Previsto:** `feat(cartera-c4): T4 clasificación, importación y deshacer lotes`

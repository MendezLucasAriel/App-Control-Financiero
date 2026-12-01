# [T2] Servicio de Auto-Registro en Catálogo y Pruebas de Integración

- **Fase / Plan:** `docs/plan-cartera/C4B_autoregistro_activos_ibkr/`
- **Dificultad:** Media
- **Modelo Asignado:** `pro`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/services/carteraImport.js`, `server/routes/carteraImport.test.js`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2 (`autoRegisterAssetFromIbkr`, `withTransaction`, DDL `cartera_assets`, DDL `cartera_listings`).
- **Criterio de Aceptación:**
  1. En `server/services/carteraImport.js`:
     - Implementar `autoRegisterAssetFromIbkr(row, targetAccountId, db)`:
       - Busca si ya existe en `cartera_assets` por `isin` (si tiene ISIN) o `share_class_figi` (si tiene FIGI).
       - Si no existe activo: crea registro en `cartera_assets` con `name = row.description || row.symbol`, `asset_class = row.inferred_asset_class || 'stock'`, `isin`, `share_class_figi = row.figi`, `notes = 'Importado automáticamente desde IBKR'`.
       - Busca si ya existe listing en `cartera_listings` por `(ticker, exchange)`.
       - Si no existe listing: crea registro con `asset_id`, `ticker = row.symbol`, `exchange = row.listing_exchange || 'US'`, `currency = row.currency`, `figi = row.figi`, `ibkr_conid = row.conid`, `default_account_id = targetAccountId`, `is_primary = 1`.
       - Si el listing ya existía pero no tenía `ibkr_conid` o `default_account_id`, los actualiza.
     - En `classifyIbkrFile`:
       - Agregar flag opcional `autoRegister: true` (por defecto `true`).
       - Si una fila tiene los datos válidos del activo pero aún no existe en catálogo, clasificarla con status `'new'`, marcando `auto_create_asset: true` e incluyendo el activo en la lista `assets_to_create`.
     - En `confirmIbkrImport`:
       - Dentro de `withTransaction`: antes de insertar cada trade 'new', si el listing no existía, invocar `autoRegisterAssetFromIbkr` asignando `default_account_id = targetAccountId`.
  2. En `server/routes/carteraImport.test.js`:
     - Agregar caso de prueba de auto-creación: importar un CSV con activos inexistentes en catálogo (`ZZAUTO1`), verificar que se crea `cartera_assets`, que el listing tiene `default_account_id` apuntando a la cuenta broker, y que el trade se inserta con éxito.
- **Smoke Test Local:** `node --test server/routes/carteraImport.test.js ; if ($?) { npm test }`
- **Commit Previsto:** `feat(cartera-c4b): T2 auto-registro de activos y plataforma preferida`

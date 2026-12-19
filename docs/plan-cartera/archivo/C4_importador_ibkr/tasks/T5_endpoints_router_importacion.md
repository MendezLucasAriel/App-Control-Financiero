# [T5] Router HTTP del Importador IBKR y Registro en Servidor

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Media
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/routes/carteraImport.js`, `server/index.js`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y §2 (`cleanText` de `server/utils/validation.js`, `legacyTradesExist` de `server/services/carteraQueries.js`, funciones de `server/services/carteraImport.js`).
- **Criterio de Aceptación:**
  1. Crear `server/routes/carteraImport.js` con las siguientes rutas:
     - `POST /ibkr/preview`: recibe `{ csv_text, account_map? }`. Valida `csv_text` string no vacío de máx 10 MB. Responde con `classifyIbkrFile`.
     - `POST /ibkr/confirm`: recibe `{ csv_text, file_name?, account_map }`. Valida y responde 201 con `batch_id`, `imported` y `warnings`. Si `legacyTradesExist()`, responde 409. Si ocurre `INSUFFICIENT_QUANTITY`, responde 400.
     - `GET /batches`: devuelve la lista de lotes recientes con `listImportBatches`.
     - `DELETE /batches/:id`: elimina el lote con `undoImportBatch`. 404 si no existe, 400 si deja ventas descubiertas, 409 si hay trades legacy.
     - Seguridad y Privacidad: prohibido volcar contenidos del CSV en logs o mensajes de error del catch genérico.
  2. En `server/index.js`:
     - Importar `carteraImportRouter`.
     - Registrar `app.use('/api/cartera/import', carteraImportRouter);` antes de `carteraMarketRouter`.
- **Smoke Test Local:** `node -e "import('./server/index.js').then(() => console.log('Server routes mounted OK'))"`
- **Commit Previsto:** `feat(cartera-c4): T5 endpoints del importador de IBKR`

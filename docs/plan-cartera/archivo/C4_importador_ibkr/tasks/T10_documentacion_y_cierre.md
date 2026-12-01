# [T10] Actualización de Documentación y Catálogo del Proyecto (`PROJECT_INDEX.md`)

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja)
- **Archivos Permitidos:** `PROJECT_INDEX.md`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y §3, y `docs/plan-cartera/C4_importador_ibkr.md` §T8.
- **Criterio de Aceptación:**
  1. En `PROJECT_INDEX.md`:
     - Registrar en el árbol de archivos del repositorio: `server/services/ibkrFlex.js` (+ test), `server/services/carteraImport.js`, `server/routes/carteraImport.js` (+ test), `client/src/components/cartera/modals/IbkrImportModal.jsx`.
     - Actualizar catálogo de base de datos con la tabla `cartera_import_batches` y las nuevas columnas en `cartera_listings` (`ibkr_conid`) y `cartera_trades` (`source`, `external_id`, `batch_id`).
     - Registrar los nuevos endpoints en `/api/cartera/import` (`preview`, `confirm`, `batches`, `batches/:id`).
     - Actualizar especificación de backup/restore: versión `'1.9'` y posición de `cartera_import_batches` en `PATRIMONIO_TABLES`.
     - Documentar configuración del Flex Query y reglas de deduplicación.
     - Actualizar fecha y versión en la cabecera del documento.
- **Smoke Test Local:** `git status`
- **Commit Previsto:** `docs(cartera-c4): T10 actualizar PROJECT_INDEX`

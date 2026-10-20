# Cola de Tareas Atómicas: Cartera C4 · Importador IBKR (`plan_tasks.md`)

- **Objetivo Activo**: Importador de operaciones de acciones y ETF desde Activity Flex Query CSV de IBKR en dos pasos (preview y confirmación por lotes deshechibles), deduplicación por `external_id`, mapeo por conid/ISIN/ticker y actualización de saldo en cuenta broker.
- **Ruta del Plan**: `docs/plan-cartera/C4_importador_ibkr/`
- **Modalidad**: `GIT`
- **Estado Global**: `EN_PROGRESO` <!-- Valores: PLANIFICADO | EN_PROGRESO | COMPLETADO -->

---

## 1. Cola de Ejecución Secuencial Atómica

| ID | Estado | Dificultad | Modelo | Auditoría | Archivo de Especificación | Descripción de la Tarea Atómica | Archivos Permitidos | Criterio de Verificación | Commit Previsto |
| :---: | :---: | :---: | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| **`T1`** | `[x]` | Baja | `flash` | Fast-Check | [`tasks/T1_spike.md`](./tasks/T1_spike.md) | Spike de validación estructural con export real de IBKR sin exponer montos ni datos privados | `docs/plan-cartera/C4_spike.md` | Estructura de columnas validada, confirmación de alias y ausencia de cabeceras bloqueantes | `docs(cartera-c4): T1 resultado del spike del Flex Query` |
| **`T2`** | `[x]` | Baja | `flash` | Fast-Check | [`tasks/T2_esquema_ddl_y_backup.md`](./tasks/T2_esquema_ddl_y_backup.md) | DDL de tabla `cartera_import_batches`, columnas evolutivas en listings y trades, y backup v1.9 | `server/db.js`, `server/routes/settings.js` | Tablas y columnas creadas con `addColumnIfMissing`, índices únicos parciales, `PATRIMONIO_TABLES` ordenado y versión 1.9 | `feat(cartera-c4): T2 lotes de importación y columnas de IBKR` |
| **`T3`** | `[x]` | Media | `flash` | Requerida | [`tasks/T3_parser_ibkr_flex.md`](./tasks/T3_parser_ibkr_flex.md) | Parser puro de CSV Flex Query Trades/Executions (`ibkrFlex.js`) y suite de tests unitarios | `server/services/ibkrFlex.js`, `server/services/ibkrFlex.test.js` | Parser sin DB ni red, filtrado por STK/EXECUTION, normalización de cantidad/fechas, external_id y tests en verde | `feat(cartera-c4): T3 parser del Flex Query de IBKR` |
| **`T4`** | `[/]` | Alta | `pro` | Requerida | [`tasks/T4_servicio_clasificacion_e_importacion.md`](./tasks/T4_servicio_clasificacion_e_importacion.md) | Servicio de clasificación, importación atómica, registro en ledger y reversión de lotes | `server/services/carteraImport.js` | Mapeo por conid/ISIN/ticker, clasificación en 4 estados, inserción en `withTransaction`, replay de posiciones y undo | `feat(cartera-c4): T4 clasificación, importación y deshacer lotes` |
| **`T5`** | `[ ]` | Media | `flash` | Requerida | [`tasks/T5_endpoints_router_importacion.md`](./tasks/T5_endpoints_router_importacion.md) | Endpoints HTTP del importador (`carteraImport.js`) y registro en `server/index.js` | `server/routes/carteraImport.js`, `server/index.js` | Endpoints `preview`, `confirm`, `batches`, `batches/:id` con validaciones de tamaño y errores mapeados | `feat(cartera-c4): T5 endpoints del importador de IBKR` |
| **`T6`** | `[ ]` | Media | `flash` | Requerida | [`tasks/T6_tests_http_importacion.md`](./tasks/T6_tests_http_importacion.md) | Batería de pruebas HTTP de integración con datos sintéticos inventados | `server/routes/carteraImport.test.js` | 8 casos obligatorios cubiertos (preview, confirm, idempotencia, mapeo conid, venta sin tenencia, undo y validaciones) | `test(cartera-c4): T6 tests HTTP del importador` |
| **`T7`** | `[ ]` | Baja | `flash` | Fast-Check | [`tasks/T7_frontend_api_y_asset_search_modal.md`](./tasks/T7_frontend_api_y_asset_search_modal.md) | Funciones de cliente API frontend y prop `initialQuery` en `AssetSearchModal` | `client/src/services/api.js`, `client/src/components/cartera/modals/AssetSearchModal.jsx` | Métodos `previewIbkrImport`, `confirmIbkrImport`, `fetchImportBatches`, `undoImportBatch` y auto-búsqueda en modal | `feat(cartera-c4): T7 funciones API y soporte initialQuery en modal de búsqueda` |
| **`T8`** | `[ ]` | Media | `pro` | Requerida | [`tasks/T8_modal_importador_ibkr.md`](./tasks/T8_modal_importador_ibkr.md) | Componente modal `IbkrImportModal` con flujo en 3 pasos, preview, mapeo de cuentas y gestión de lotes | `client/src/components/cartera/modals/IbkrImportModal.jsx` | Selector de archivo, historial con deshacer, asignación de cuentas destino, chips de conteo, tabla filtrable y confirmación | `feat(cartera-c4): T8 modal IbkrImportModal de importación y gestión de lotes` |
| **`T9`** | `[ ]` | Baja | `flash` | Fast-Check | [`tasks/T9_integracion_operations_view.md`](./tasks/T9_integracion_operations_view.md) | Botón de importación y badge identificador "IBKR" en la vista de operaciones | `client/src/components/cartera/OperationsView.jsx` | Botón "Importar de IBKR" funcional con modal y etiqueta "IBKR" visualizada en transacciones importadas | `feat(cartera-c4): T9 integrar importador y badge IBKR en vista de operaciones` |
| **`T10`** | `[ ]` | Baja | `flash` | Fast-Check | [`tasks/T10_documentacion_y_cierre.md`](./tasks/T10_documentacion_y_cierre.md) | Actualización de documentación arquitectónica, catálogo de endpoints y tablas en `PROJECT_INDEX.md` | `PROJECT_INDEX.md` | `PROJECT_INDEX.md` actualizado con nuevos componentes, endpoints, tablas, versión 1.9 y checklist de gobernanza | `docs(cartera-c4): T10 actualizar PROJECT_INDEX` |

---

## 2. Registro de Incidentes y Circuit Breaker
- *Sin incidentes activos.*

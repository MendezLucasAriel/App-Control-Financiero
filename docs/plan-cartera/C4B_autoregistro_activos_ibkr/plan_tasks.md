# Cola de Tareas Atómicas: Cartera C4B · Auto-registro de Activos IBKR (`plan_tasks.md`)

- **Objetivo Activo**: Auto-registro 100% automático de activos (`cartera_assets`) y cotizaciones (`cartera_listings`) al importar el Activity Flex Query CSV de IBKR con asignación de plataforma preferida (`default_account_id`).
- **Ruta del Plan**: `docs/plan-cartera/C4B_autoregistro_activos_ibkr/`
- **Modalidad**: `GIT`
- **Estado Global**: `PLANIFICADO` <!-- Valores: PLANIFICADO | EN_PROGRESO | COMPLETADO -->

---

## 1. Cola de Ejecución Secuencial Atómica

| ID | Estado | Dificultad | Modelo | Auditoría | Archivo de Especificación | Descripción de la Tarea Atómica | Archivos Permitidos | Criterio de Verificación | Commit Previsto |
| :---: | :---: | :---: | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| **`T1`** | `[ ]` | Baja | `flash` | Fast-Check | [`tasks/T1_parser_figi_y_metadata.md`](./tasks/T1_parser_figi_y_metadata.md) | Captura de columna FIGI y detección de ETF en parser de IBKR | `server/services/ibkrFlex.js`, `server/services/ibkrFlex.test.js` | Extracción de FIGI, inferencia de stock/etf por regex y tests unitarios en verde | `feat(cartera-c4b): T1 captura de FIGI y detección de ETF en parser` |
| **`T2`** | `[ ]` | Media | `pro` | Requerida | [`tasks/T2_servicio_autoregistro_y_tests.md`](./tasks/T2_servicio_autoregistro_y_tests.md) | Servicio de auto-registro en catálogo con plataforma preferida y tests HTTP | `server/services/carteraImport.js`, `server/routes/carteraImport.test.js` | Inserción en `withTransaction`, asignación de `default_account_id` y tests de integración en verde | `feat(cartera-c4b): T2 auto-registro de activos y plataforma preferida` |
| **`T3`** | `[ ]` | Baja | `flash` | Fast-Check | [`tasks/T3_modal_ui_y_cierre.md`](./tasks/T3_modal_ui_y_cierre.md) | UI de auto-registro en modal, documentación en `PROJECT_INDEX.md` y suite final | `client/src/components/cartera/modals/IbkrImportModal.jsx`, `PROJECT_INDEX.md` | Banner de activos a crear, botón directo, build/lint en 0 y checklist de gobernanza | `feat(cartera-c4b): T3 interfaz de auto-registro y cierre en PROJECT_INDEX` |

---

## 2. Registro de Incidentes y Circuit Breaker
- *Sin incidentes activos.*

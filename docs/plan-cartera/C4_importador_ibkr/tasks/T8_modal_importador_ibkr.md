# [T8] Componente Modal `IbkrImportModal` de Importación y Gestión de Lotes

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Media
- **Modelo Asignado:** `pro`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `client/src/components/cartera/modals/IbkrImportModal.jsx`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y §2 (Primitivas UI de `ui.jsx`, `formatDate`, `formatQuantity`, `formatMoney` de `client/src/utils/format.js`, funciones de API `previewIbkrImport`, `confirmIbkrImport`, `fetchImportBatches`, `undoImportBatch`, y modal `AssetSearchModal`).
- **Criterio de Aceptación:**
  1. Crear `client/src/components/cartera/modals/IbkrImportModal.jsx` con ancho `maxWidth="max-w-4xl"` y flujo en 3 pasos:
     - **Paso 1 (Carga de Archivo e Historial):**
       - Input file (`accept=".csv,text/csv"`). Al seleccionar, lee el contenido con `file.text()` y solicita preview inicial.
       - Historial de lotes anteriores consumiendo `fetchImportBatches()`, con botón `Trash2` para deshacer previa confirmación con `window.confirm`.
     - **Paso 2 (Vista Previa y Mapeo):**
       - Chips de resumen cuantitativo: Nuevas (emerald), Duplicadas (slate), Sin activo (amber), Inválidas (rose).
       - Selectores de cuenta destino para cada `ibkr_accounts` detectada, filtrando cuentas activas tipo `broker` o `exchange` (con preselección si hay solo una).
       - Sección de activos sin registrar (`unmapped_assets`) con botón "Registrar" que abre `AssetSearchModal` prellenado con `initialQuery = isin || symbol`; al cerrar re-analiza el preview.
       - Tabla con scroll de operaciones, formateo de cantidades (`formatQuantity`), comisiones y motivos de descarte, con filtrado rápido por estado (`SegmentedControl`).
       - Botón "Importar {new} operaciones" (deshabilitado si `new === 0` o faltan cuentas asociadas).
     - **Paso 3 (Confirmación y Advertencias):**
       - Mensaje de éxito con cantidad importada y despliegue de advertencias no bloqueantes en `WarningBox` si existen `warnings`.
       - Botón "Entendido" que invoca `onSuccess()` y cierra el modal.
- **Smoke Test Local:** `npm run build; npm --prefix client run lint`
- **Commit Previsto:** `feat(cartera-c4): T8 modal IbkrImportModal de importación y gestión de lotes`

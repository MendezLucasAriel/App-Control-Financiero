# [T7] Cliente API Frontend y Soporte de `initialQuery` en `AssetSearchModal`

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja)
- **Archivos Permitidos:** `client/src/services/api.js`, `client/src/components/cartera/modals/AssetSearchModal.jsx`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2 (`sendJson`, `API_BASE = '/api'`).
- **Criterio de Aceptación:**
  1. En `client/src/services/api.js`:
     - Agregar al final las funciones del importador:
       - `previewIbkrImport(data)`: POST a `/cartera/import/ibkr/preview`
       - `confirmIbkrImport(data)`: POST a `/cartera/import/ibkr/confirm`
       - `fetchImportBatches()`: GET a `/cartera/import/batches`
       - `undoImportBatch(id)`: DELETE a `/cartera/import/batches/:id`
  2. En `client/src/components/cartera/modals/AssetSearchModal.jsx`:
     - Aceptar prop opcional `initialQuery`.
     - Si está presente, inicializar el campo de búsqueda con dicho valor y disparar automáticamente una búsqueda inicial al montar el modal.
     - Conservar intacto el comportamiento predeterminado cuando `initialQuery` no se envía.
- **Smoke Test Local:** `npm --prefix client run lint`
- **Commit Previsto:** `feat(cartera-c4): T7 funciones API y soporte initialQuery en modal de búsqueda`

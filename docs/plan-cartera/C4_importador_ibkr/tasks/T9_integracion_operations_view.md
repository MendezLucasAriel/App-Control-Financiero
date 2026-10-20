# [T9] Integración del Importador y Badge IBKR en Vista de Operaciones

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja)
- **Archivos Permitidos:** `client/src/components/cartera/OperationsView.jsx`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y `docs/plan-cartera/C4_importador_ibkr.md` §T7.3 (`secondaryButtonClass`, ícono `ArrowDownLeft`, modal `IbkrImportModal`).
- **Criterio de Aceptación:**
  1. En `client/src/components/cartera/OperationsView.jsx`:
     - Incorporar en la botonera principal, a la derecha de "Nueva operación", el botón "Importar de IBKR" (`secondaryButtonClass`, ícono `ArrowDownLeft`).
     - Al hacer clic, abre `IbkrImportModal`.
     - Al confirmar o cerrar tras una importación exitosa, invoca el refresco de las operaciones activas.
     - En la tabla de operaciones, en la columna "Tipo", renderizar una etiqueta visual `IBKR` (`text-[10px] px-1.5 rounded bg-slate-800 text-slate-300 border border-slate-700`) junto al tipo de operación (Compra/Venta) cuando `trade.source === 'ibkr'`.
- **Smoke Test Local:** `npm run build; npm --prefix client run lint`
- **Commit Previsto:** `feat(cartera-c4): T9 integrar importador y badge IBKR en vista de operaciones`

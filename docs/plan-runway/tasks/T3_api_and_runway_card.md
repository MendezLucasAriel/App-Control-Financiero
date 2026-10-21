# [T3] API Service & RunwayCard UI

- **Fase / Plan:** `docs/plan-runway/`
- **Dificultad:** Media
- **Modelo Asignado:** `pro`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `client/src/services/api.js`, `client/src/components/RunwayCard.jsx` (2 archivos)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y §2.

### Descripción y Alcance
1. **Servicio API (`client/src/services/api.js`):**
   - Exportar función `fetchRunway(params = {})`:
     ```javascript
     export async function fetchRunway(params = {}) {
       const qs = new URLSearchParams(params).toString();
       const res = await fetch(`/api/runway${qs ? `?${qs}` : ''}`);
       return handleResponse(res);
     }
     ```
2. **Componente Visual `RunwayCard.jsx` (`client/src/components/RunwayCard.jsx`):**
   - Tarjeta reactiva estilizada con Tailwind CSS 4 y convenciones de tema oscuro (`bg-slate-900 border border-slate-800 rounded-2xl`).
   - **Métrica Principal:**
     - Número grande de meses de supervivencia (`runway_months`), con decimal formateado.
     - Badge/Indicador de semáforo con color:
       - Rojo (`text-rose-400 bg-rose-500/10 border-rose-500/20`) si `< 3` meses.
       - Ámbar/Amarillo (`text-amber-400 bg-amber-500/10 border-amber-500/20`) si `3 a 6` meses.
       - Verde (`text-emerald-400 bg-emerald-500/10 border-emerald-500/20`) si `> 6` meses.
   - **Fecha de Quiebre Estimada:** Texto claro indicando `Fecha estimada de quiebre: <Fecha>` (o "Supervivencia cubierta a 2+ años" si no quiebra en el horizonte).
   - **Selector / Toggle de Liquidez:**
     - "Solo ARS (Caja Operativa)" vs "Consolidado (ARS + USD/USDT)".
     - Al alternar, consulta y actualiza el cálculo dinámicamente.
   - **Desglose de Desendeudamiento:**
     - Mini tabla o gráfico/barras compactas mostrando los próximos 6 a 12 meses:
     - Detalle de costo mensual: Gastos Fijos vs Cuotas de Tarjeta.
     - Visualización del impacto de la extinción paulatina de cuotas (desendeudamiento).
   - Uso de formateadores estándar de `client/src/utils/format.js` (`formatMoney`, `formatDate`).
   - Uso de íconos autorizados de Lucide (`AlertTriangle`, `TrendingDown`, `Shield`, `Wallet`, `Calendar`, etc., según lista de `AGENTS.md`).

- **Criterio de Aceptación:**
  - Sin librerías externas adicionales.
  - Componente autónomo y tipado limpiamente.
  - El linter de React/Vite pasa sin errores ni warnings.
- **Smoke Test Local:**
  `npm --prefix client run lint`
- **Commit Previsto:** `feat(client): T3 agregar servicio api y componente RunwayCard`

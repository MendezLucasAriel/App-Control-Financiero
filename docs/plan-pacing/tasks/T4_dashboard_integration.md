# [T4] Integración de PacingCard en DashboardView

- **Fase / Plan:** `docs/plan-pacing/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Orquestador)
- **Archivos Permitidos:** `client/src/components/DashboardView.jsx` (1 archivo)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1, §2 y ficha `T3_api_and_pacing_card.md`.

---

### Descripción y Alcance

1. **Importación del Componente:**
   - En `client/src/components/DashboardView.jsx`, importar:
     ```javascript
     import PacingCard from './PacingCard.jsx';
     ```

2. **Montaje en el Layout:**
   - Ubicar el componente inmediatamente después de `<NetWorthStrip />` y justo antes de `<RunwayCard />`, consolidando la narrativa financiera del Dashboard:
     `NetWorthStrip (Patrimonio)` -> `PacingCard (Ritmo mensual)` -> `RunwayCard (Supervivencia futura)`.
   - Pasar las props requeridas:
     ```jsx
     {/* Ritmo y Control de Gasto Mensual (Pacing) */}
     <PacingCard
       currentMonth={currentMonth}
       currency={currency}
       refreshKey={refreshKey}
     />
     ```
   - Asegurar que respete el contenedor responsivo sin desbordar ni romper la grilla flex/grid existente.

---

- **Criterio de Aceptación:**
  - `PacingCard` se renderiza correctamente dentro de `DashboardView.jsx`.
  - Reacciona fluidamente al cambio de mes (`currentMonth`), toggle de moneda (`currency`) y refresco global (`refreshKey`).
  - No altera el comportamiento ni las props de otros widgets existentes.
- **Smoke Test Local:**
  `npm --prefix client run lint`
- **Commit Previsto:** `feat(pacing): T4 integrar widget PacingCard en DashboardView`

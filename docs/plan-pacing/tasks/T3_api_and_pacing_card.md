# [T3] API Service & PacingCard Component

- **Fase / Plan:** `docs/plan-pacing/`
- **Dificultad:** Media
- **Modelo Asignado:** `pro`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `client/src/services/api.js`, `client/src/components/PacingCard.jsx` (máximo 2 archivos)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2 y ficha `T1_backend_pacing_router.md`.

---

### Descripción y Alcance

1. **Cliente HTTP en `client/src/services/api.js`:**
   - Exportar la función:
     ```javascript
     export async function fetchPacing(params = {}) {
       return sendJson(`${API_BASE}/pacing${buildQuery(params)}`);
     }
     ```

2. **Componente Autónomo `client/src/components/PacingCard.jsx`:**
   - Props esperadas: `({ currentMonth, currency, refreshKey })`.
   - Estado interno: `pacingData`, `loading`, `error`.
   - Efecto de carga reactivo ante cambios en `currentMonth`, `currency` o `refreshKey`.
   - **Diseño y Estilo (Tailwind CSS 4 & Tema Oscuro):**
     - Contenedor: `bg-slate-900 border border-slate-800 rounded-2xl p-5`.
     - **Header con Semáforo y Título:**
       - Título con ícono permitido (ej. `Target` o `BarChart3`): "Ritmo de Gasto y Predicción".
       - Badge de semáforo con colores temáticos:
         - `'under_control'`: `bg-emerald-500/10 text-emerald-400 border border-emerald-500/20` con ícono `Check` ("Bajo control").
         - `'warning'`: `bg-amber-500/10 text-amber-400 border border-amber-500/20` con ícono `AlertTriangle` ("Ritmo acelerado").
         - `'danger'`: `bg-rose-500/10 text-rose-400 border border-rose-500/20` con ícono `AlertTriangle` ("Riesgo de sobregiro").
     - **Barra de Termómetro / Ritmo de Días vs Gasto:**
       - Barra de progreso comparativa:
         - Barra de tiempo: `% de días transcurridos` ($d/D$).
         - Barra de ritmo: `% de variable acumulado vs benchmark` o `% proyectado`.
         - Marcador visual que evidencia si el gasto va por delante o por detrás del avance del calendario.
     - **Grilla de KPIs Principales:**
       - **Variables a la Fecha:** Monto acumulado y promedio diario ($V_t / d$).
       - **Proyección Fin de Mes:** Total proyectado ($G_{\text{proy}}$) discriminando variables proyectados ($V_{\text{proy}}$).
       - **Benchmark Histórico:** Promedio móvil 3M ($B_{3m}$) y desvío porcentual ($\Delta\%$) con ícono `TrendingUp` o `TrendingDown`.
       - **Compromisos Fijos:** Fijos vigentes + Cuotas de tarjetas ($C_m$).
     - **Estados Especiales:**
       - Spinner de carga con `Loader2` de `lucide-react`.
       - Fallback amigable si no hay benchmark histórico (meses iniciales) informando que la proyección es puramente lineal.
       - Mensaje de error discreto si falla la API.
   - **Restricciones Estrictas de Iconografía:**
     - Usar ÚNICAMENTE íconos permitidos por `AGENTS.md` §8: `BarChart3, Target, Check, AlertTriangle, TrendingUp, TrendingDown, Loader2, Info, Percent, Calculator`.
     - PROHIBIDO usar `Calendar` u otros íconos no listados.
   - **Formateo Monetario:**
     - Usar exclusivamente `formatMoney(val, currency)` de `../utils/format.js`.

---

- **Criterio de Aceptación:**
  - `fetchPacing` integrado limpiamente en `client/src/services/api.js`.
  - Componente autónomo y responsive, sin fugas de memoria en hooks.
  - No altera ni crea librerías externas.
  - Validación de linter de React sin advertencias ni errores.
- **Smoke Test Local:**
  `npm --prefix client run lint`
- **Commit Previsto:** `feat(pacing): T3 agregar fetchPacing en api service y crear componente PacingCard con semaforo`

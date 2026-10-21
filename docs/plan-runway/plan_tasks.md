# Cola de Tareas Atómicas: Plan Runway de Emergencia (`plan-runway`)

> **Ruta del Plan:** `docs/plan-runway/`  
> **Estado:** `COMPLETADO`  
> **Objetivo:** Desacoplar el monolito `CapitalProjectionCard.jsx` de 961 líneas, creando el endpoint limpio `GET /api/runway` (sin tocar `server/routes/analytics.js`) y el componente focalizado `RunwayCard.jsx` con semáforo de emergencia y desendeudamiento progresivo.

---

## 1. Resumen Ejecutivo de Tareas

| Tarea | Nombre Corto | Dificultad | Modelo | Auditoría | Archivos Involucrados |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **[x] T1** | Backend Runway Router & Engine | Alta | `pro` | Requerida | `server/routes/runway.js` | Commit: `94a843e` |
| **[x] T2** | Registro en Index & Smoke Tests | Media | `flash` | Requerida | `server/index.js`, `tests/runway.test.js` | Commit: `a54f3c9` |
| **[x] T3** | API Service & RunwayCard UI | Media | `pro` | Requerida | `client/src/services/api.js`, `client/src/components/RunwayCard.jsx` | Commit: `3c2f193` |
| **[x] T4** | Integración Dashboard & Cleanup | Baja | `flash` | Fast-Check | `client/src/components/DashboardView.jsx`, `client/src/components/CapitalProjectionCard.jsx` | Commit: `e64518d` |
| **[x] T5** | Documentación PROJECT_INDEX | Baja | `flash` | Fast-Check | `PROJECT_INDEX.md` | Commit: `bba1e6f` |

---

## 2. Invariantes Específicas de la Fase
1. **Regla de Intocabilidad de Analytics:** Prohibido modificar `server/routes/analytics.js`. Toda la lógica de Runway se aísla en `server/routes/runway.js`.
2. **Saldos y Monedas:** Manejo estricto de `ARS` como base operativa, con toggle opcional para consolidado multimoneda (`ARS + (USD + USDT) * CCL`).
3. **Semáforo de Emergencia:** `< 3` meses: `danger` (rojo), `3 a 6` meses: `warning` (amarillo), `> 6` meses: `healthy` (verde).
4. **Desendeudamiento Visible:** Exponer el descenso de cuotas a medida que vencen las tarjetas mes a mes.
5. **Aislamiento de Tareas:** Cada tarea toca un máximo de 1 a 2 archivos.

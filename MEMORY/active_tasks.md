# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: Rediseño y simplificación de CapitalProjectionCard (Control de Capital) con Indicador de Solvencia
- **Rama Activa**: `feat/cartera_de_inversiones_v2`
- **Estado Global**: `PENDIENTE_APROBACION`

> **Instrucciones de Uso (`/atomic` y `/atomic continue`)**:
> - Invoque `/atomic <objetivo>` para iniciar un nuevo ciclo: el Orquestador delegará en `explorer` la recolección de coordenadas, luego en `planner` la partición en tareas atómicas `T1..Tn`, y ejecutará secuencialmente cada `Ti` (`implementer` → `auditor` → commit atómico).
> - Invoque `/atomic continue` para retomar la primera tarea pendiente (`[ ]` o `[/]`) en la cola sin re-explorar todo el repositorio.
> - Al finalizar todas las tareas (`[x]`), restablezca este archivo a `Estado Global: INACTIVO`.

---

## 1. Contexto General del Objetivo

Rediseño integral y simplificación de la tarjeta de Control de Capital (`client/src/components/CapitalProjectionCard.jsx`) para eliminar la sobrecarga cognitiva y concentrar la UI en respuestas accionables directas:
1. **Eliminar la sobrecarga**:
   - Supresión de los 3 modos abstractos (`runway`, `with_salary`, `realistic`) y sus botones de alternancia.
   - Eliminación de inputs manuales forzados de sueldo base y gastos teóricos (y sus modales/modos de edición).
   - Eliminación de la calculadora apretada de meta de ahorro y barra de progreso superflua.
   - Eliminación del cronograma detallado de meses expandibles con tabla gigante de hasta 12 meses.
2. **Enfoque en las 5 Respuestas Clave**:
   - **Dinero Disponible Hoy**: Saldo líquido real actual en mano y cuentas bancarias/billeteras (`current_balance`).
   - **Compromisos Inmediatos**: Suma consolidada de pendientes de este mes (`pending_current_month`: fijos + cuotas impagas) más fijos y cuotas del mes entrante (`nextMonthProj.total_commitments`), con desglose visual claro y acceso directo a Compromisos (`fixed-expenses`).
   - **Colchón / Plata Libre Real**: Margen de seguridad estricto sin contar ingresos futuros adicionales (`end_of_current_month_balance - nextMonthCommitments`), mostrando cuánto dinero libre queda en mano tras honrar los compromisos inmediatos.
   - **Indicador de Solvencia / Semáforo**:
     - *Verde (Solvente / Holgado)*: Colchón positivo y ahorro proyectado saludable.
     - *Ámbar (Ajustado)*: Colchón positivo pero ajustado o ritmo de ahorro neutro.
     - *Rojo (Compromisos Superan Saldo / Déficit)*: Colchón negativo o compromisos mayores a la liquidez actual.
     - Acompañado de diagnóstico y mensaje en castellano rioplatense.
   - **Predicción Inteligente a 3 y 6 Meses**: Cálculo automático basado en el ritmo histórico real (usando el modo `realistic` del backend de forma transparente) con selector ágil de horizonte (`3 meses` / `6 meses`) y gráfico estilizado `AreaChart` de evolución proyectada del capital vs compromisos.
3. **Invariante Backend**: No modificar `server/routes/analytics.js` (AGENTS.md §3).

---

## 2. Mapa de Coordenadas Recolectado

- `client/src/components/CapitalProjectionCard.jsx:L1-L961` — Componente a rediseñar y simplificar completamente.
- `client/src/components/DashboardView.jsx:L316-L322` — Consumo de `CapitalProjectionCard` (props: `currentMonth`, `currency`, `onNavigateToTab`, `refreshKey`).
- `client/src/services/api.js:L220-L237` — Helper `fetchCapitalProjection(params)` (soporta `month`, `currency`, `months_ahead`, `mode: 'realistic'`).
- `PROJECT_INDEX.md:L142, L302-L308` — Documentación del componente y del endpoint de proyección.

---

## 3. Cola de Tareas Atómicas (`T1..T2`)

| ID | Estado | Modelo (`implementer` / `auditor`) | Archivo de Sub-plan / Fase | Descripción de la Tarea Atómica | Archivos Permitidos (`LX-LY`) | Criterio de Verificación | Commit Previsto |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `T1` | `[ ]` | `pro` / `flash` | `Dashboard §T1` | Rediseño integral y simplificación de `CapitalProjectionCard.jsx`: remover los 3 modos abstractos, inputs de sueldo/gastos teóricos, calculadora de metas y tabla gigante de meses; implementar UI compacta con las 5 respuestas clave (Dinero Hoy, Compromisos Inmediatos, Colchón Libre Real, Semáforo de Solvencia Verde/Ámbar/Rojo y Predicción automática 3M/6M con AreaChart limpio en modo realista sin perillas). | `client/src/components/CapitalProjectionCard.jsx` | `npm run build` y `npm --prefix client run lint` en verde sin errores ni warnings; `npm test` en verde; componente renderiza sin perillas manuales | `feat(dashboard): T1 redisenar y simplificar CapitalProjectionCard eliminando sobrecarga y agregando indicador de solvencia` |
| `T2` | `[ ]` | `flash` / `flash` | `Dashboard §T2` | Actualizar `PROJECT_INDEX.md` documentando la versión simplificada de `CapitalProjectionCard.jsx` y su consumo directo del modo de proyección realista automático sin perillas manuales. | `PROJECT_INDEX.md` | `npm test`, `npm run build` y `npm --prefix client run lint` en verde | `docs(dashboard): T2 actualizar PROJECT_INDEX con rediseño simplificado de proyeccion de capital` |

---

## 4. Bitácora de Ejecución y Auditoría

- `2026-10-18`: Fases C3, C3.1 y C3.2 completadas con éxito.
- `2026-10-19`: Planificación de rediseño de `CapitalProjectionCard.jsx` (`T1..T2`) registrada en `MEMORY/active_tasks.md` en estado `PENDIENTE_APROBACION`.

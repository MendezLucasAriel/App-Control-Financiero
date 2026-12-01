# C3B · Tarea T9: Gestión de Cola de Alpha Vantage, Presupuesto Diario UTC y Reintentos

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Estado:** Implementado y verificado

---

## 1. Contexto y Objetivos

1. **Delay Preventivo de 15 Segundos**:
   - Alpha Vantage impone un límite gratuito estricto de 5 llamadas por minuto en su tier estándar.
   - Se ajusta `DEFAULT_DELAY_MS = 15000` (15 segundos) en `server/services/carteraQueue.js` para asegurar un consumo holgado (máx 4 llamadas/minuto) y prevenir bloqueos 429 (`call frequency`).
2. **Conteo de Presupuesto Diario a 00:00 UTC**:
   - El límite diario de 25 llamadas de Alpha Vantage se renueva a las 00:00 UTC (equivalente a las 21:00 hs ART).
   - Se alinea la métrica en `carteraQueue.js` con `datetime('now', 'start of day')` para reflejar el cupo del día UTC vigente (`callsToday`).
3. **Procesamiento Multi-Símbolo Continuo**:
   - `processQueue()` recorre la cola en un bucle secuencial mientras `currentCalls < dailyBudget` y no haya rate-limits, permitiendo avanzar sobre múltiples activos (ej. GOOGL y luego MSFT) en una misma corrida si hay cupo disponible.
4. **Endpoints y UI de Monitoreo / Reintento**:
   - Endpoint `POST /api/cartera/market/queue/retry` para disparar el procesamiento manual en segundo plano.
   - Componente `QueueModal.jsx` accesible desde el banner de `CarteraView.jsx` que expone el cupo diario, el detalle de tareas en cola (`pendingTasks`) con traducción de estados contables e intentos, y botón para forzar reintento manual.
   - Banner persistente en `CarteraView.jsx` activo siempre que existan consultas pendientes (`pendingCount > 0`).

---

## 2. Archivos Modificados y Creados

| Archivo | Acción | Descripción |
|---|---|---|
| `server/services/carteraQueue.js` | MODIFICAR | `DEFAULT_DELAY_MS = 15000`, conteo a 00:00 UTC en `getCallsLast24h` / `getCallsToday`, inclusión de `callsToday` y `pendingTasks` en `getQueueStatus()`, y procesamiento multi-símbolo en `processQueue()`. |
| `server/routes/carteraMarket.js` | MODIFICAR | Registro del endpoint `POST /api/cartera/market/queue/retry` antes de rutas con parámetros dinámicos `/:id`. |
| `server/routes/carteraMarket.test.js` | MODIFICAR | Tests unitarios y de integración para `POST /api/cartera/market/queue/retry` y métricas extendidas de `queueStatus`. |
| `server/services/marketData/marketData.test.js` | MODIFICAR | Tests de parada por límite de cupo diario, detalle de tareas en `getQueueStatus` y procesamiento secuencial multi-símbolo en `processQueue()`. |
| `client/src/services/api.js` | MODIFICAR | Exportación de `retryCarteraQueue()` invocando `POST /api/cartera/market/queue/retry`. |
| `client/src/components/cartera/modals/QueueModal.jsx` | CREAR | Modal interactivo con `ModalShell` que detalla el cupo hoy ({callsToday}/25), lista tareas pendientes/en proceso con nombres contables amigables, e incluye botón de reintento manual. |
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR | Banner informativo visible con cualquier cantidad de tareas pendientes (`pendingCount > 0`), con acciones directas para ver pendientes (`QueueModal`) y reintentar la cola. |
| `PROJECT_INDEX.md` | MODIFICAR | Registro de `QueueModal.jsx` en el árbol de componentes y documentación del endpoint `POST /api/cartera/market/queue/retry`. |

---

## 3. Criterios de Aceptación y Verificación

- [x] `DEFAULT_DELAY_MS` establecido en 15000 ms.
- [x] `getCallsLast24h` utiliza `datetime('now', 'start of day')` para reflejar el día UTC.
- [x] `getQueueStatus()` devuelve `callsToday` y `pendingTasks` ordenadas por prioridad DESC e id ASC.
- [x] `processQueue()` procesa múltiples símbolos en secuencia respetando `currentCalls < dailyBudget` y pausas por rate-limit.
- [x] `POST /api/cartera/market/queue/retry` ejecuta la cola en segundo plano y devuelve 200 con `queueStatus`.
- [x] Cliente `retryCarteraQueue` funcional.
- [x] Modal `QueueModal.jsx` construido con componentes comunes, íconos lucide permitidos y textos rioplatenses.
- [x] Banner de `CarteraView.jsx` activo ante consultas pendientes con acceso a modal y botón de reintento.
- [x] `npm --prefix client run lint` en 0 errores.
- [x] `npm run build` compila correctamente.
- [x] Suites de tests de mercado y cola (`marketData.test.js`, `carteraMarket.test.js`) pasando al 100%.

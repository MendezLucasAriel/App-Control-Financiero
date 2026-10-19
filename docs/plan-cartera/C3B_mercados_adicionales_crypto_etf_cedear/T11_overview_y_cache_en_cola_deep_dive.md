# Tarea Atómica T11: Soporte de OVERVIEW en Cola y Caché TTL de 7 Días en Deep Dive

## Objetivo
1. **Evitar reconsultas redundantes a Alpha Vantage**: Si un activo ya tiene estados contables u overview completados en los últimos 7 días (`FUNDAMENTALS_TTL_DAYS = 7`), `enqueueStatements` / Deep Dive no debe volver a encolarlos ni a consumir cupo diario de 25 llamadas.
2. **Soportar endpoint `OVERVIEW` en la cola**: Incluir `OVERVIEW` en las consultas de Alpha Vantage para Deep Dive (`DEEP_DIVE_ENDPOINTS`), de modo que `description_alphavantage` (perfil cualitativo de negocio), ratios y métricas de Alpha Vantage se descarguen y persistan en `raw_api_responses`, `cartera_fundamentals` y `cartera_assets`.

---

## Archivos Permitidos
- `server/services/carteraRefresh.js`
- `server/services/carteraQueue.js`
- `server/routes/carteraMarket.js`
- `server/routes/carteraMarket.test.js`
- `server/services/marketData/marketData.test.js`
- `client/src/components/cartera/modals/AssetModal.jsx`
- `PROJECT_INDEX.md`
- `MEMORY/active_tasks.md`

---

## Cambios Requeridos

### 1. `server/services/carteraRefresh.js`
- Exportar la función `saveOverview(asset, snapshot, source = 'alphavantage')` para reutilizarla en `carteraQueue.js`.

### 2. `server/services/carteraQueue.js`
- Definir y exportar:
  `export const DEEP_DIVE_ENDPOINTS = ['OVERVIEW', 'INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW'];`
- Importar `getOverview as avGetOverview` desde `./marketData/alphavantage.js`.
- Importar `saveOverview` y `overviewToSnapshot` desde `./carteraRefresh.js` (o `carteraFundamentals.js`).
- En `enqueueStatements(symbol, priority = 0, { endpoints = STATEMENT_ENDPOINTS, force = false } = {})`:
  - Consultar tareas activas (`status IN ('pending', 'processing')`).
  - Si `!force`:
    - Consultar tareas completadas en los últimos 7 días en `cartera_api_queue`:
      `SELECT endpoint FROM cartera_api_queue WHERE provider = 'alphavantage' AND symbol = ? AND status = 'completed' AND executed_at >= datetime('now', '-7 days')`
    - Para `OVERVIEW`: verificar también si en `cartera_fundamentals` ya existe un registro reciente con `kind = 'overview'` y `source = 'alphavantage'` en los últimos 7 días.
    - Excluir de la inserción los endpoints que ya estén activos o completados recientemente.
  - Retornar `{ symbol, enqueued, alreadyQueued, cached: enqueued === 0 && !activeCount }`.
- Exportar helper:
  `export function enqueueDeepDive(symbol, priority = 0, options = {}) { return enqueueStatements(symbol, priority, { endpoints: DEEP_DIVE_ENDPOINTS, ...options }); }`
- En `processQueue`:
  - Incluir `getOverview: avGetOverview` en `fetchers`.
  - Cuando `task.endpoint === 'OVERVIEW'`:
    - Ejecutar `fetcher(task.symbol)`.
    - Guardar en `raw_api_responses` y `cartera_api_calls`.
    - Marcar tarea como `'completed'`.
    - Convertir payload con `overviewToSnapshot(data)`.
    - Si existe el activo en `cartera_assets`, persistir con `saveOverview(asset, snapshot, 'alphavantage')`, lo cual actualiza `description_alphavantage`.

### 3. `server/routes/carteraMarket.js`
- En `POST /assets/:id/deep-dive`:
  - Usar `enqueueDeepDive(ticker, 10)`.
  - Si `description_alphavantage` es NULL en `cartera_assets`, sincronizar si ya existe `overview` de Alpha Vantage en `cartera_fundamentals`.
  - Si `result.enqueued === 0`:
    - Recalcular la valuación DCF a partir de los datos existentes en `raw_api_responses` o `cartera_fundamentals` si no estaba calculada.
    - Responder con `{ success: true, data: { assetId, cached: true, enqueued: 0, message: 'Datos actualizados con la información reciente (últimos 7 días) sin consumir consultas adicionales.' } }`.
  - Si `result.enqueued > 0`:
    - Disparar `processQueue().catch(...)` en segundo plano si `!isTestRuntime()`.
    - Responder `{ success: true, data: { assetId, cached: false, enqueued: result.enqueued, queueStatus: getQueueStatus() } }`.

### 4. `client/src/components/cartera/modals/AssetModal.jsx`
- En `handleDeepDive`:
  - Si `res.data.cached`: no mostrar toast de error sino mensaje informativo de datos actualizados desde la caché.
  - Refrescar con `fetchCarteraAsset(asset.id)` para reflejar `description_alphavantage` y `description_yahoo`.

### 5. Tests
- `server/routes/carteraMarket.test.js` y `server/services/marketData/marketData.test.js`:
  - Verificar que el segundo llamado a `deep-dive` detecte la caché reciente y no gaste llamadas.
  - Verificar que `OVERVIEW` se procese y actualice `description_alphavantage`.

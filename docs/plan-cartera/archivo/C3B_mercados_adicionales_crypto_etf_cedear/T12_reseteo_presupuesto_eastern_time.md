# Tarea Atómica T12: Reseteo de Presupuesto Alpha Vantage a las 00:00 Eastern Time (ET)

## Objetivo
Configurar el cálculo y la visualización del cupo diario de 25 consultas de Alpha Vantage para que se compute estrictamente desde las **00:00 Eastern Time (ET)** de la fecha actual de EE.UU. (Boston/Nueva York, sede de Alpha Vantage), en lugar de la medianoche UTC.

## Contexto y Fundamentación
- Alpha Vantage tiene su sede en Boston, Massachusetts (`America/New_York`). Sus cuotas de API para planes gratuitos se resetean a la medianoche de su huso horario local (00:00 ET).
- En horario de verano (EDT - Daylight Saving Time, UTC-4), las 00:00 ET equivalen a las **04:00 UTC** (01:00 hs hora de Argentina).
- En horario estándar (EST, UTC-5), las 00:00 ET equivalen a las **05:00 UTC** (02:00 hs hora de Argentina).
- La función debe calcular de forma dinámica y exacta el milisegundo UTC correspondiente a las 00:00:00 del día actual en `America/New_York` utilizando `Intl.DateTimeFormat` nativo de Node.js, para ser inmune a cambios estacionales de horario.

---

## Archivos Permitidos
- `server/services/carteraQueue.js`
- `server/services/carteraRefresh.js`
- `client/src/components/cartera/CarteraView.jsx`
- `client/src/components/cartera/modals/QueueModal.jsx`
- `server/services/marketData/marketData.test.js`
- `PROJECT_INDEX.md`
- `MEMORY/active_tasks.md`

---

## Cambios Requeridos

### 1. `server/services/carteraQueue.js`
- Exportar función pura helper `getStartOfEasternDay(refDate = new Date())`:
  Calcula el timestamp UTC en formato SQLite (`YYYY-MM-DD HH:MM:SS`) correspondiente a las 00:00:00.000 del día actual en la zona horaria `America/New_York`.
- En `getCallsLast24h(provider = 'alphavantage')`:
  - Utilizar `const startUtc = getStartOfEasternDay();`
  - Filtrar: `WHERE provider = ? AND called_at >= ?`
- En `getQueueStatus()`:
  - Mantener `callsLast24h: callsToday` y `callsToday: callsToday`.

### 2. `server/services/carteraRefresh.js`
- Importar `getStartOfEasternDay` desde `./carteraQueue.js`.
- En `alphaVantageCallsLast24h()`:
  - Utilizar `getStartOfEasternDay()` en lugar de `datetime('now', 'start of day')`.

### 3. `client/src/components/cartera/CarteraView.jsx`
- Actualizar el texto informativo debajo del encabezado de Cartera:
  `Alpha Vantage: {status.alphavantage_calls_today ?? status.alphavantage_calls_24h} de {status.alphavantage_budget} consultas usadas hoy (resetea 00:00 ET / 01:00 hs ART).`

### 4. `client/src/components/cartera/modals/QueueModal.jsx`
- Actualizar el texto del banner informativo:
  `{queueStatus.callsToday}/{queueStatus.dailyBudget} consultas usadas hoy; se reinicia a las 00:00 ET / 01:00 hs ART.`

### 5. `server/services/marketData/marketData.test.js`
- Añadir tests unitarios comprobando que `getStartOfEasternDay` calcule correctamente el inicio del día en America/New_York y que las llamadas se computen a partir de ese instante.

---

## Verificación
- `npm test` en 100% verde (266+ tests).
- `npm run build` sin errores.
- `npm --prefix client run lint` sin errores.

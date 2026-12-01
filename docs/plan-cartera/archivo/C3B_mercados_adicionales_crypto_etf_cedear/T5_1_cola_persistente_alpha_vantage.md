# C3B · Tarea T5.1: Cola Persistente de Alpha Vantage y Fuentes de Precio (`server/services/carteraQueue.js`, `server/services/carteraFundamentals.js`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `feat(cartera-c3b): T5.1 cola persistente de alpha vantage y fuentes de precio`

---

## 1. Prerrequisitos

- [x] Tarea T1 completada (`cartera_api_queue` en `marketDb.js`).
- [x] Servicio `carteraFundamentals.js` operativo.

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `server/services/carteraQueue.js` | CREAR | Gestor de cola persistente para Alpha Vantage con control de cupo diario (25/25) |
| `server/services/carteraFundamentals.js` | MODIFICAR | Extender `PRICE_SOURCES` con `'binance'` y `'yahoo'`, e incorporar descripción cualitativa |

---

## 3. Instrucciones detalladas

### 3.1 `server/services/carteraFundamentals.js`
1. Extender la lista constante:
   ```js
   export const PRICE_SOURCES = ['finnhub', 'manual', 'binance', 'yahoo'];
   ```
2. Asegurar que `buildFundamentals` acepte y preserve opcionalmente campos cualitativos en el snapshot (`description`, `sector`, `industry`, `website`).

### 3.2 `server/services/carteraQueue.js`
1. **`enqueueStatements(symbol, priority = 0)`**:
   - Inserta 3 filas consecutivas en `cartera_api_queue`:
     - `('alphavantage', 'INCOME_STATEMENT', symbol, priority, 'pending')`
     - `('alphavantage', 'BALANCE_SHEET', symbol, priority, 'pending')`
     - `('alphavantage', 'CASH_FLOW', symbol, priority, 'pending')`
   - Si ya existen en estado `'pending'` o `'processing'`, no duplicar.
2. **`getQueueStatus()`**:
   - Consulta `cartera_api_queue` y cuenta: `pending`, `processing`, `completed` y `failed`.
   - Consulta las llamadas a Alpha Vantage en las últimas 24h registradas en `cartera_api_calls`.
   - Retorna:
     ```js
     {
       pendingCount,
       callsLast24h,
       dailyBudget: 25,
       isPaused: callsLast24h >= 25,
       pausedReason: callsLast24h >= 25 ? 'DAILY_BUDGET_EXCEEDED' : null
     }
     ```
3. **`processQueue({ dailyBudget = 25, delayMs = 2500 } = {})`**:
   - Si `callsLast24h >= dailyBudget`, retornar `{ paused: true, pendingCount }`.
   - Tomar el siguiente símbolo con tareas pendientes (ordenadas por `priority DESC, id ASC`).
   - Para cada estado contable, llamar al conector Alpha Vantage, persistir en `raw_api_responses` y registrar llamada en `cartera_api_calls`.
   - Respetar `delayMs` entre llamadas consecutivas mediante un helper de espera.
   - Si se completaron los 3 estados del símbolo, reconstruir métricas de estados contables y actualizar `cartera_fundamentals`.

---

## 4. Verificación

- `npm test` en verde.
- La cola persiste y despacha llamadas respetando el presupuesto máximo de 25 consultas.

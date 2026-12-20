# C3B · Tarea T2: Conector Binance para Criptomonedas (`server/services/marketData/binance.js`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `feat(cartera-c3b): T2 conector binance para criptomonedas`

---

## 1. Prerrequisitos

- [x] Tarea T1 completada (`server/marketDb.js` disponible con `saveRawApiResponse`).
- [x] `server/services/marketData/providerError.js` disponible.

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `server/services/marketData/binance.js` | CREAR | Cliente HTTP para la API pública de Binance (precios y 24hr stats) con guardado en Data Lake |

---

## 3. Instrucciones detalladas

1. **Mapeo de Pares Canónicos**:
   - Helper `toBinancePair(symbol)`: si el símbolo termina en `USDT`, `BUSD` o `USDC`, usar tal cual; de lo contrario, concatenar `USDT` (ej: `BTC` → `BTCUSDT`, `ETH` → `ETHUSDT`).
2. **Endpoints HTTP de Binance**:
   - `GET https://api.binance.com/api/v3/ticker/price?symbol=:pair`
   - `GET https://api.binance.com/api/v3/ticker/24hr?symbol=:pair`
3. **Persistencia en Data Lake**:
   - Guardar el payload completo retornado por la API invocando `saveRawApiResponse('binance', endpoint, symbol, json, res.status)`.
4. **Normalizador de Cotización**:
   - `normalizeBinanceQuote(priceData, statsData)`:
     ```js
     {
       price: Number(priceData.price),
       change: statsData ? Number(statsData.priceChange) : null,
       change_percent: statsData ? Number(statsData.priceChangePercent) : null,
       high: statsData ? Number(statsData.highPrice) : null,
       low: statsData ? Number(statsData.lowPrice) : null,
       volume: statsData ? Number(statsData.volume) : null,
       as_of: new Date().toISOString()
     }
     ```
5. **Manejo de Errores**:
   - Si la API responde status no 200 o Binance devuelve código de error (ej: `-1121 Invalid symbol`), lanzar `new ProviderError('binance', message, statusCode)`.
   - Timeout preventivo de 5000ms mediante `AbortSignal.timeout(5000)`.
6. **Exports**:
   - `getBinanceQuote(symbol, { fetchStats = true } = {})`
   - `toBinancePair(symbol)`
   - `normalizeBinanceQuote(...)`

---

## 4. Verificación

- `npm test` en verde.
- El módulo se ejecuta limpiamente y normaliza respuestas tanto con estadísticas completas como con precio puntual.

# C3B · Tarea T5.2: Dispatcher Multi-Mercado y Endpoints de Mercado (`server/services/carteraRefresh.js`, `server/routes/carteraMarket.js`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `feat(cartera-c3b): T5.2 dispatcher multi mercado y endpoints de mercado`

---

## 1. Prerrequisitos

- [x] Conector Binance (T2), Conector Yahoo Finance (T3) y Cola de Alpha Vantage (T5.1) disponibles.

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `server/services/carteraRefresh.js` | MODIFICAR | Dispatcher inteligente de cotizaciones por tipo de activo y ticker en `refreshPrices` |
| `server/routes/carteraMarket.js` | MODIFICAR | Endpoints `POST /assets/:id/deep-dive` y `GET /queue/status` |

---

## 3. Instrucciones detalladas

### 3.1 `server/services/carteraRefresh.js`
1. Enriquecer `refreshPrices(listingIds)` para inspeccionar cada cotización y activo asociado:
   - Si `asset.asset_class === 'crypto'` (o ticker de cripto conocido):
     - Consultar `getBinanceQuote(listing.ticker)`.
     - Guardar en `cartera_prices` con `source: 'binance'`.
   - Si `asset.asset_class === 'cedear'` o el ticker termina en `.BA` o `.L`:
     - Consultar `getYahooQuote(listing.ticker)`.
     - Guardar en `cartera_prices` con `source: 'yahoo'`.
   - Para acciones US estándar:
     - Consultar `getQuote(listing.ticker)` (Finnhub) con fallback a Alpha Vantage.
     - Guardar en `cartera_prices` con `source: 'finnhub'`.

### 3.2 `server/routes/carteraMarket.js`
1. **Endpoint `POST /assets/:id/deep-dive`**:
   - Validar ID de activo.
   - Invocar `getYahooAssetProfile(asset.ticker)` y guardar la descripción de negocio en `cartera_assets` si se obtuvo.
   - Encolar balances contables con `enqueueStatements(asset.ticker, 10)` (prioridad alta).
   - Ejecutar una ronda de `processQueue()`.
   - Responder `res.json({ success: true, data: { assetId, descriptionUpdated, queueStatus } })`.
2. **Endpoint `GET /queue/status`**:
   - Responder `res.json({ success: true, data: getQueueStatus() })`.
3. Registrar las rutas literales (`/queue/status`) antes de rutas parametrizadas.

---

## 4. Verificación

- `npm test` en verde.
- `refreshPrices` enruta correctamente los activos por mercado.
- Los nuevos endpoints responden `{ success: true, data }`.

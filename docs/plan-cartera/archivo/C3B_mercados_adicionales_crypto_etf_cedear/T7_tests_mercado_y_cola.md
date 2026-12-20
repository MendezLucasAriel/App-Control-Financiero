# C3B · Tarea T7: Tests Automatizados de Mercado, Cola y Valuación (`server/services/marketData/marketData.test.js`, `server/routes/carteraMarket.test.js`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `test(cartera-c3b): T7 tests unitarios y de integracion`

---

## 1. Prerrequisitos

- [x] Conectores de mercado, cola diferida y endpoints implementados (T1 a T5.2).

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `server/services/marketData/marketData.test.js` | MODIFICAR | Tests unitarios para Binance, Yahoo Finance, paridad de CEDEARs y cola diferida |
| `server/routes/carteraMarket.test.js` | MODIFICAR | Tests de integración HTTP para endpoints de Deep Dive y estado de la cola |

---

## 3. Instrucciones detalladas

### 3.1 Tests Unitarios en `server/services/marketData/marketData.test.js`
1. **Binance**:
   - Mocks de `fetch` para `/ticker/price` y `/ticker/24hr`.
   - Verificar normalización de campos, pares canónicos (BTC -> BTCUSDT) y guardado en `raw_api_responses`.
2. **Yahoo Finance**:
   - Mocks de `yahooFinance.quote` y `yahooFinance.quoteSummary`.
   - Verificar extracción de TER, AUM y descripción cualitativa.
3. **Paridad de CEDEARs**:
   - Comprobar fórmulas de precio teórico, dólar implícito y spread con datos de prueba conocidos.
4. **Cola de Alpha Vantage**:
   - Probar `enqueueStatements` sin duplicados.
   - Simular corte exacto al alcanzar 25 llamadas y verificar bandera `paused: true`.

### 3.2 Tests de Integración HTTP en `server/routes/carteraMarket.test.js`
1. `POST /api/cartera/market/assets/:id/deep-dive`: responde 200 con `{ success: true, data }` y actualiza descripción.
2. `GET /api/cartera/market/queue/status`: responde 200 con la estructura de estado de la cola.

---

## 4. Verificación

- `npm test` en verde absoluto sin modificar ni eliminar tests preexistentes.

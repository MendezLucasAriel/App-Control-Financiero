# C2 · Tarea T4: Clientes de quote (Finnhub) y Alpha Vantage (`finnhub.js`, `alphavantage.js`, `marketData.test.js`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T4 clientes de quote y Alpha Vantage`

---

## 1. Prerrequisitos
- [ ] Tarea T3 commiteada (`feat(cartera-c2): T3 cálculo de fundamentales y elección de precio`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `server/services/marketData/finnhub.js` | MODIFICAR | Al final del archivo (`L53-L54`) |
| `server/services/marketData/alphavantage.js` | CREAR | — |
| `server/services/marketData/marketData.test.js` | MODIFICAR | Imports arriba (`L1-L4`) y tests al final (`L26-L27`) |

---

## 3. Instrucciones detalladas

### 3.1 Modificar `server/services/marketData/finnhub.js`
Agregar al final de [`server/services/marketData/finnhub.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/marketData/finnhub.js#L50-L54) **exactamente**:

```js
// Price from a /quote response, or null when Finnhub has no quote (it answers c: 0 for unknown symbols).
export function normalizeQuote(body) {
  const price = Number(body?.c);
  if (!Number.isFinite(price) || price <= 0) return null;
  const t = Number(body?.t);
  return { price, as_of: Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : new Date().toISOString() };
}

export async function getQuote(symbol) {
  return normalizeQuote(await finnhubGet('/quote', { symbol }));
}
```

### 3.2 Crear `server/services/marketData/alphavantage.js`
Crear [`server/services/marketData/alphavantage.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/marketData/alphavantage.js) con **exactamente** este contenido:

```js
import { ProviderError } from './providerError.js';

// Alpha Vantage client (docs: https://www.alphavantage.co/documentation/). Only the symbol is sent.
// The API key travels as the `apikey` query param: never log request URLs.
const BASE_URL = 'https://www.alphavantage.co/query';
const TIMEOUT_MS = 15000;

export function hasAlphaVantageKey() {
  return Boolean(process.env.ALPHAVANTAGE_API_KEY);
}

// Alpha Vantage answers HTTP 200 with an `Information`, `Note` or `Error Message` key on problems.
export function avErrorFromBody(body) {
  if (!body || typeof body !== 'object') return new ProviderError('Alpha Vantage devolvió una respuesta vacía.');
  if (typeof body.Information === 'string' || typeof body.Note === 'string') {
    return new ProviderError('Alpha Vantage: límite de consultas alcanzado o función no disponible en el plan gratuito.', 429);
  }
  if (typeof body['Error Message'] === 'string') return new ProviderError('Alpha Vantage no reconoce el símbolo.', 400);
  return null;
}

async function avGet(fn, symbol) {
  const key = process.env.ALPHAVANTAGE_API_KEY;
  if (!key) throw new ProviderError('No hay clave de Alpha Vantage configurada (ALPHAVANTAGE_API_KEY en .env).');
  const url = new URL(BASE_URL);
  url.searchParams.set('function', fn);
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('apikey', key);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new ProviderError(`Alpha Vantage no respondió (${err.name}).`);
  }
  if (!res.ok) throw new ProviderError(`Alpha Vantage respondió con error ${res.status}.`, res.status);
  const body = await res.json();
  const error = avErrorFromBody(body);
  if (error) throw error;
  return body;
}

// Price from a GLOBAL_QUOTE response, or null.
export function normalizeGlobalQuote(body) {
  const q = body?.['Global Quote'];
  const price = Number(q?.['05. price']);
  if (!Number.isFinite(price) || price <= 0) return null;
  const day = q['07. latest trading day'];
  return { price, as_of: typeof day === 'string' && day !== '' ? day : new Date().toISOString().slice(0, 10) };
}

export const getOverview = (symbol) => avGet('OVERVIEW', symbol);
export const getIncomeStatement = (symbol) => avGet('INCOME_STATEMENT', symbol);
export const getBalanceSheet = (symbol) => avGet('BALANCE_SHEET', symbol);
export const getCashFlow = (symbol) => avGet('CASH_FLOW', symbol);
export async function getGlobalQuote(symbol) {
  return normalizeGlobalQuote(await avGet('GLOBAL_QUOTE', symbol));
}
```

### 3.3 Modificar `server/services/marketData/marketData.test.js`
En [`server/services/marketData/marketData.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/marketData/marketData.test.js):
1. Sumar `normalizeQuote` al import de `./finnhub.js` y agregar arriba:
   ```js
   import { normalizeGlobalQuote, avErrorFromBody } from './alphavantage.js';
   ```
2. Agregar al final del archivo **exactamente**:
   ```js
   test('normalizeQuote reads c and t, and rejects empty quotes', () => {
     assert.deepEqual(normalizeQuote({ c: 150.5, t: 1760472000 }), { price: 150.5, as_of: new Date(1760472000 * 1000).toISOString() });
     assert.equal(normalizeQuote({ c: 0, d: null }), null);
     assert.equal(normalizeQuote(null), null);
   });

   test('normalizeGlobalQuote reads the numbered keys', () => {
     assert.deepEqual(
       normalizeGlobalQuote({ 'Global Quote': { '05. price': '231.4500', '07. latest trading day': '2026-10-14' } }),
       { price: 231.45, as_of: '2026-10-14' }
     );
     assert.equal(normalizeGlobalQuote({ 'Global Quote': {} }), null);
   });

   test('avErrorFromBody detects limit and unknown symbol messages', () => {
     assert.equal(avErrorFromBody({ Information: 'any text' }).status, 429);
     assert.equal(avErrorFromBody({ Note: 'any text' }).status, 429);
     assert.equal(avErrorFromBody({ 'Error Message': 'Invalid API call.' }).status, 400);
     assert.equal(avErrorFromBody({ Symbol: 'IBM' }), null);
   });
   ```

---

## 4. Checks de verificación
```powershell
npm test
# Debe dar todo en verde con +3 tests nuevos.
```

---

## 5. Commit
```powershell
git add server/services/marketData/finnhub.js server/services/marketData/alphavantage.js server/services/marketData/marketData.test.js
git commit -m "feat(cartera-c2): T4 clientes de quote y Alpha Vantage"
```

---

## 6. Hand-off Prompt para T5
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T4 ya está finalizada y commiteada con `feat(cartera-c2): T4 clientes de quote y Alpha Vantage`.

Ahora implementá la tarea T5 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T5_servicio_refresco.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T6.
```

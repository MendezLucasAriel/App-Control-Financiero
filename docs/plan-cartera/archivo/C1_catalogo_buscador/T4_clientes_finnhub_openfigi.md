# C1 · Tarea T4: Clientes de Finnhub y OpenFIGI (`server/services/marketData/`)

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T4 clientes de Finnhub y OpenFIGI`

---

## 1. Prerrequisitos
- [ ] Tarea T3 commiteada (`feat(cartera-c1): T3 lógica pura del catálogo`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/services/marketData/providerError.js` | CREAR |
| `server/services/marketData/finnhub.js` | CREAR |
| `server/services/marketData/openfigi.js` | CREAR |
| `server/services/marketData/marketData.test.js` | CREAR |

---

## 3. Instrucciones detalladas

### 4.1 Crear `server/services/marketData/providerError.js`
```js
// Error raised by external market data providers. `status` is the HTTP status when there is one.
export class ProviderError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}
```

### 4.2 Crear `server/services/marketData/finnhub.js`
```js
import { ProviderError } from './providerError.js';

// Finnhub client (spec: https://finnhub.io/static/swagger.json). Only search text, tickers or ISINs are sent.
// The API key travels as the `token` query param: never log request URLs.
const BASE_URL = 'https://finnhub.io/api/v1';
const TIMEOUT_MS = 8000;

export function hasFinnhubKey() {
  return Boolean(process.env.FINNHUB_API_KEY);
}

async function finnhubGet(path, params) {
  const key = process.env.FINNHUB_API_KEY;
  if (!key) throw new ProviderError('No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env).');
  const url = new URL(`${BASE_URL}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('token', key);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new ProviderError(`Finnhub no respondió (${err.name}).`);
  }
  if (res.status === 429) throw new ProviderError('Finnhub: se alcanzó el límite de consultas. Esperá un minuto.', 429);
  if (!res.ok) throw new ProviderError(`Finnhub respondió con error ${res.status}.`, res.status);
  return res.json();
}

// Keeps only well-formed search results.
export function normalizeSearchResults(body) {
  const list = Array.isArray(body?.result) ? body.result : [];
  return list
    .filter((r) => r && typeof r.symbol === 'string' && r.symbol !== '')
    .map((r) => ({
      symbol: r.symbol,
      display_symbol: r.displaySymbol || r.symbol,
      description: r.description || '',
      type: r.type || ''
    }));
}

// Symbol lookup limited to US listings.
export async function searchSymbols(query) {
  return normalizeSearchResults(await finnhubGet('/search', { q: query, exchange: 'US' }));
}

// Company profile, or null when Finnhub has none (e.g. many ETFs return {}).
export async function getCompanyProfile(symbol) {
  const body = await finnhubGet('/stock/profile2', { symbol });
  return body && typeof body.name === 'string' && body.name !== '' ? body : null;
}
```

### 4.3 Crear `server/services/marketData/openfigi.js`
```js
import { ProviderError } from './providerError.js';

// OpenFIGI mapping client (docs: https://www.openfigi.com/api/documentation). Only the ticker is sent.
const MAPPING_URL = 'https://api.openfigi.com/v3/mapping';
const TIMEOUT_MS = 8000;

// First FIGI match of the first job, or null. "Not found" may come as `warning` or `error`.
export function pickFigi(body) {
  const first = Array.isArray(body) && Array.isArray(body[0]?.data) ? body[0].data[0] : null;
  if (!first) return null;
  return { figi: first.figi || null, shareClassFIGI: first.shareClassFIGI || null };
}

// Maps a US ticker (composite exchange code 'US') to { figi, shareClassFIGI } or null.
export async function mapUsTicker(ticker) {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.OPENFIGI_API_KEY) headers['X-OPENFIGI-APIKEY'] = process.env.OPENFIGI_API_KEY;
  let res;
  try {
    res = await fetch(MAPPING_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify([{ idType: 'TICKER', idValue: ticker, exchCode: 'US' }]),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (err) {
    throw new ProviderError(`OpenFIGI no respondió (${err.name}).`);
  }
  if (res.status === 429) throw new ProviderError('OpenFIGI: se alcanzó el límite de consultas.', 429);
  if (!res.ok) throw new ProviderError(`OpenFIGI respondió con error ${res.status}.`, res.status);
  return pickFigi(await res.json());
}
```

### 4.4 Crear `server/services/marketData/marketData.test.js`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSearchResults } from './finnhub.js';
import { pickFigi } from './openfigi.js';

test('normalizeSearchResults keeps valid rows and renames fields', () => {
  const body = { count: 3, result: [
    { description: 'APPLE INC', displaySymbol: 'AAPL', symbol: 'AAPL', type: 'Common Stock' },
    { description: 'no symbol', displaySymbol: '', symbol: '', type: 'Common Stock' },
    null
  ] };
  assert.deepEqual(normalizeSearchResults(body), [
    { symbol: 'AAPL', display_symbol: 'AAPL', description: 'APPLE INC', type: 'Common Stock' }
  ]);
  assert.deepEqual(normalizeSearchResults({}), []);
});

test('pickFigi reads the first match and tolerates not-found shapes', () => {
  assert.deepEqual(
    pickFigi([{ data: [{ figi: 'BBG000B9XRY4', shareClassFIGI: 'BBG001S5N8V8' }] }]),
    { figi: 'BBG000B9XRY4', shareClassFIGI: 'BBG001S5N8V8' }
  );
  assert.equal(pickFigi([{ warning: 'No identifier found.' }]), null);
  assert.equal(pickFigi([{ error: 'No identifier found.' }]), null);
  assert.equal(pickFigi(null), null);
});
```

---

## 4. Checks de verificación

```powershell
npm test
# Debe dar todo en verde con +2 tests nuevos.
```

---

## 5. Commit
```bash
git add server/services/marketData/
git commit -m "feat(cartera-c1): T4 clientes de Finnhub y OpenFIGI"
```

---

## 6. Hand-off Prompt para T5
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T4 ya está finalizada y commiteada con `feat(cartera-c1): T4 clientes de Finnhub y OpenFIGI`.

Ahora implementá la tarea T5 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T5_consultas_cartera_queries.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T6.
```

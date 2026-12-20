# C1 · Tarea T3: Lógica pura del catálogo (`server/services/carteraCatalog.js`)

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T3 lógica pura del catálogo`

---

## 1. Prerrequisitos
- [ ] Tarea T2 commiteada (`feat(cartera-c1): T2 tablas de catálogo y watchlists`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/services/carteraCatalog.js` | CREAR |
| `server/services/carteraCatalog.test.js` | CREAR |

---

## 3. Instrucciones detalladas

### 3.1 Crear `server/services/carteraCatalog.js`
Crear [`server/services/carteraCatalog.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraCatalog.js) con **exactamente** este contenido:
```js
// Pure helpers for the Cartera catalog (no db, no network).

export const CARTERA_CURRENCIES = ['USD', 'ARS', 'USDT'];
export const ASSET_CLASSES = ['stock', 'etf', 'crypto', 'cedear', 'bond', 'fund', 'other'];
export const CALLS = ['BUY', 'HOLD', 'HOLD_ROTATE', 'SELL'];

const TICKER_REGEX = /^[A-Z0-9][A-Z0-9.\-]{0,19}$/;
const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

// Uppercased, trimmed ticker, or null if it is not a valid ticker.
export function normalizeTicker(value) {
  if (typeof value !== 'string') return null;
  const t = value.trim().toUpperCase();
  return TICKER_REGEX.test(t) ? t : null;
}

// ISIN format plus check digit (letters -> numbers, then Luhn over the whole string).
export function isValidIsin(value) {
  if (typeof value !== 'string' || !ISIN_REGEX.test(value)) return false;
  const digits = value.split('').map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)).join('');
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function isValidHexColor(value) {
  return typeof value === 'string' && HEX_COLOR_REGEX.test(value);
}

// Suggested asset class from a Finnhub symbol type. The user can change it before saving.
export function suggestAssetClass(finnhubType) {
  if (finnhubType === 'Common Stock') return 'stock';
  if (finnhubType === 'ETP') return 'etf';
  return 'other';
}
```

### 3.2 Crear `server/services/carteraCatalog.test.js`
Crear [`server/services/carteraCatalog.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraCatalog.test.js) con **exactamente**:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTicker, isValidIsin, isValidHexColor, suggestAssetClass } from './carteraCatalog.js';

test('normalizeTicker uppercases and validates', () => {
  assert.equal(normalizeTicker(' aapl '), 'AAPL');
  assert.equal(normalizeTicker('BRK.B'), 'BRK.B');
  assert.equal(normalizeTicker(''), null);
  assert.equal(normalizeTicker('AA PL'), null);
  assert.equal(normalizeTicker(123), null);
});

test('isValidIsin checks format and check digit', () => {
  assert.equal(isValidIsin('US0378331005'), true);  // Apple
  assert.equal(isValidIsin('IE00B4L5Y983'), true);  // iShares Core MSCI World
  assert.equal(isValidIsin('US0378331006'), false); // wrong check digit
  assert.equal(isValidIsin('us0378331005'), false); // lowercase
  assert.equal(isValidIsin('US037833100'), false);  // too short
});

test('isValidHexColor', () => {
  assert.equal(isValidHexColor('#10b981'), true);
  assert.equal(isValidHexColor('10b981'), false);
  assert.equal(isValidHexColor('#10b98'), false);
});

test('suggestAssetClass maps Finnhub types', () => {
  assert.equal(suggestAssetClass('Common Stock'), 'stock');
  assert.equal(suggestAssetClass('ETP'), 'etf');
  assert.equal(suggestAssetClass('ADR'), 'other');
  assert.equal(suggestAssetClass(undefined), 'other');
});
```

---

## 4. Checks de verificación

```powershell
npm test
# Debe dar todo en verde con +4 tests nuevos.
```

---

## 5. Commit
```bash
git add server/services/carteraCatalog.js server/services/carteraCatalog.test.js
git commit -m "feat(cartera-c1): T3 lógica pura del catálogo"
```

---

## 6. Hand-off Prompt para T4
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T3 ya está finalizada y commiteada con `feat(cartera-c1): T3 lógica pura del catálogo`.

Ahora implementá la tarea T4 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T4_clientes_finnhub_openfigi.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T5.
```

# F0 · Base técnica

**Branch:** `feat/inv-f0-base`
**Objetivo:** preparar la infraestructura común que usan todas las fases. **No se crea ninguna tabla ni pantalla nueva.** La app debe funcionar exactamente igual que antes, salvo las restricciones de seguridad de T5.

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md`
- `server/db.js`, `server/index.js`, `package.json`, `client/vite.config.js`
- `SECURITY_AUDIT.md` (secciones SEC-01 y SEC-04)
- `DEPENDENCIES.md`, `PROJECT_INDEX.md`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `package.json` (raíz) | MODIFICAR |
| `server/utils/decimal.js` | CREAR |
| `server/utils/decimal.test.js` | CREAR |
| `server/utils/validation.js` | CREAR |
| `server/db.js` | MODIFICAR (solo agregar 2 funciones exportadas) |
| `server/index.js` | MODIFICAR (solo CORS y `listen`) |
| `client/vite.config.js` | MODIFICAR (solo el `target` del proxy) |
| `DEPENDENCIES.md`, `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No crear tablas ni tocar `initDatabase()`/`seedInitialData()`.
- No tocar rutas existentes.
- No instalar ninguna dependencia además de `big.js`.

---

## T1 · Instalar big.js y agregar el script de tests
1. En la raíz: `npm install big.js@^7.0.1` (debe quedar en `"dependencies"` del `package.json` raíz, **no** en `client/`).
2. En `package.json` raíz, dentro de `"scripts"`, agregar **exactamente**:
   ```json
   "test": "node --test \"server/**/*.test.js\""
   ```
   (No modificar los otros scripts).

**Check:** `npm ls big.js` muestra `big.js@7.x`.
**Commit:** `feat(inv-f0): T1 instalar big.js y script de tests`

---

## T2 · `server/utils/decimal.js` + tests
Crear el archivo con **exactamente** este contenido:

```js
import Big from 'big.js';

// Global big.js config: 20 decimal places for divisions, half-up rounding,
// and never use exponential notation when converting to string.
Big.DP = 20;
Big.RM = Big.roundHalfUp;
Big.NE = -30;
Big.PE = 30;

export const QTY_REGEX = /^\d+(\.\d{1,12})?$/;
export const QTY_DECIMALS = 12;

const MONEY_DECIMALS = { ARS: 2, USD: 2, USDT: 6 };

// Build a Big from string | number | Big. Throws on invalid input.
export function dec(value) {
  if (value instanceof Big) return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Invalid decimal: ${value}`);
    return new Big(String(value));
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return new Big(value.trim());
  }
  throw new Error(`Invalid decimal: ${value}`);
}

// True if str is a positive quantity string with max 12 decimals.
export function isValidQuantity(str) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  if (!QTY_REGEX.test(s)) return false;
  return new Big(s).gt(0);
}

// Canonical string for a quantity: rounded down to 12 decimals, no trailing zeros.
export function normalizeQty(value) {
  return dec(value).round(QTY_DECIMALS, Big.roundDown).toString();
}

// Round a money amount to the currency precision and return a JS number.
export function roundMoney(value, currency) {
  const dp = MONEY_DECIMALS[currency] ?? 2;
  return Number(dec(value).round(dp, Big.roundHalfUp).toString());
}

export function isZero(value) {
  return dec(value).eq(0);
}

// Big -> JS number (for money/prices only, never persist quantities with this).
export function toNumber(value) {
  return Number(dec(value).toString());
}
```

Crear `server/utils/decimal.test.js` con **exactamente** este contenido:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { dec, isValidQuantity, normalizeQty, roundMoney, isZero } from './decimal.js';

test('isValidQuantity accepts up to 12 decimals and rejects invalid values', () => {
  assert.equal(isValidQuantity('0.000045123987'), true);
  assert.equal(isValidQuantity('10'), true);
  assert.equal(isValidQuantity('0.0000451239871'), false); // 13 decimals
  assert.equal(isValidQuantity('0'), false);
  assert.equal(isValidQuantity('-1'), false);
  assert.equal(isValidQuantity('1,5'), false);
  assert.equal(isValidQuantity('abc'), false);
  assert.equal(isValidQuantity(1.5), false); // numbers are not accepted
});

test('normalizeQty keeps exact digits and never uses exponential notation', () => {
  assert.equal(normalizeQty('0.000045123987'), '0.000045123987');
  assert.equal(normalizeQty('123456789.123456789012'), '123456789.123456789012');
  assert.equal(normalizeQty('0.000000000001'), '0.000000000001');
  assert.equal(normalizeQty('10.500000000000'), '10.5');
  assert.equal(normalizeQty('0'), '0');
});

test('0.1 + 0.2 - 0.3 is exactly zero with dec()', () => {
  const r = dec('0.1').plus('0.2').minus('0.3');
  assert.equal(isZero(r), true);
  assert.equal(r.toString(), '0');
});

test('roundMoney uses 2 decimals for ARS/USD and 6 for USDT', () => {
  assert.equal(roundMoney('3.433059155', 'USD'), 3.43);
  assert.equal(roundMoney('1501.505', 'ARS'), 1501.51);
  assert.equal(roundMoney('10.1234567', 'USDT'), 10.123457);
});
```

**Check:** `npm test` → 4 tests, 0 fallas.
**Commit:** `feat(inv-f0): T2 utilidades decimales con big.js`

---

## T3 · `server/utils/validation.js`
Crear el archivo con **exactamente** este contenido:

```js
export const CURRENCIES = ['ARS', 'USD', 'USDT'];

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function isValidCurrency(value) {
  return CURRENCIES.includes(value);
}

// 'YYYY-MM-DD' and a real calendar date.
export function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// Parses a money value. Returns a finite number or null if invalid.
// options: { allowZero = false, allowNegative = false }
export function parseMoney(value, { allowZero = false, allowNegative = false } = {}) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) return null;
  if (!allowNegative && n < 0) return null;
  if (!allowZero && n === 0) return null;
  return n;
}

// Accepts true/false/1/0/'1'/'0'/'true'/'false'. Returns 1, 0 or the fallback.
export function parseBoolInt(value, fallback = 0) {
  if (value === true || value === 1 || value === '1' || value === 'true') return 1;
  if (value === false || value === 0 || value === '0' || value === 'false') return 0;
  return fallback;
}

// Trimmed string or null if empty.
export function cleanText(value, maxLength = 500) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === '' ? null : s.slice(0, maxLength);
}
```

**Check:** `node -e "import('./server/utils/validation.js').then(m => console.log(m.isValidDate('2026-02-30'), m.isValidDate('2026-02-28')))"` imprime `false true`.
**Commit:** `feat(inv-f0): T3 utilidades de validación`

---

## T4 · Helpers en `server/db.js`
Agregar **al final** de `server/db.js` (sin modificar nada existente) estas dos funciones exportadas:

```js
// Runs fn inside a SQLite transaction. Rolls back and rethrows on error.
export function withTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Idempotent ALTER TABLE ... ADD COLUMN (CREATE TABLE IF NOT EXISTS does not add columns).
export function addColumnIfMissing(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
```
**No usar** `withTransaction` dentro de `settings.js/restore` (ese endpoint maneja su propia transacción y apaga las FKs).

**Check:** `npm run server` arranca sin errores y `GET http://localhost:3001/api/health` responde `status: 'ok'`.
**Commit:** `feat(inv-f0): T4 helpers withTransaction y addColumnIfMissing`

---

## T5 · Seguridad mínima (SEC-01 y SEC-04 del audit)
En `server/index.js`:

1. Reemplazar `app.use(cors());` por:
```js
// SEC-01: only allow the local frontend origins
const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3001',
  'http://127.0.0.1:3001'
];
app.use(cors({
  origin: (origin, callback) => {
    // Requests without Origin (same-origin, curl, scripts) are allowed
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Bloqueado por política de CORS'));
  }
}));
```
2. Reemplazar el bloque `app.listen(PORT, () => { … });` por:
```js
// SEC-04: bind to localhost only
const HOST = process.env.HOST || '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`Backend server running on http://${HOST}:${PORT}`);
  console.log(`Health check: http://${HOST}:${PORT}/api/health`);
});
```

En `client/vite.config.js`: cambiar **solo** los dos `target: 'http://localhost:3001'` por `target: 'http://127.0.0.1:3001'`. Motivo: con el server escuchando solo en IPv4, `localhost` puede resolver a `::1` y el proxy fallaría.

**Checks:**
- `npm run dev`: la app abre en `http://localhost:5173` y el Dashboard carga datos.
- `npm start` + abrir `http://localhost:3001`: carga normal.
- En PowerShell: `curl.exe -s -H "Origin: https://evil.com" http://127.0.0.1:3001/api/health` debe responder un error (HTML 500 "Bloqueado por política de CORS"), **no** el JSON de health.

**Commit:** `feat(inv-f0): T5 restringir CORS y bind a localhost (SEC-01/SEC-04)`

---

## T6 · Documentación
- `DEPENDENCIES.md`: agregar `big.js` (versión instalada, uso: "aritmética decimal exacta para cantidades de activos, hasta 12 decimales"), siguiendo el formato de las otras dependencias del backend.
- `PROJECT_INDEX.md`:
  - En el árbol de `server/utils/`, agregar `decimal.js` (Aritmética decimal exacta con big.js), `decimal.test.js` y `validation.js` (validadores comunes).
  - En la sección 5 (comandos), agregar: `Tests backend: npm test (node:test nativo)`.
  - Actualizar la fecha de "Última actualización".
- `SECURITY_AUDIT.md`: **no tocar**.

**Commit:** `docs(inv-f0): actualizar PROJECT_INDEX y DEPENDENCIES`

---

## Verificación manual de la fase
- [ ] `npm test` → 4 pass.
- [ ] `npm run build` OK.
- [ ] `npm run dev` → Dashboard, Transacciones, Gastos Fijos y Cuotas funcionan como antes.
- [ ] Guardar un gasto rápido funciona (POST sigue pasando por CORS).
- [ ] La petición con `Origin: https://evil.com` queda bloqueada.

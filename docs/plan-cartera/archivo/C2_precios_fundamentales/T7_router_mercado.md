# C2 · Tarea T7: Router HTTP de mercado y registro (`server/routes/carteraMarket.js` y `server/index.js`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T7 endpoints de refresco y precio manual`

---

## 1. Prerrequisitos
- [ ] Tarea T6 commiteada (`feat(cartera-c2): T6 precio y fundamentales en el catálogo`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `server/routes/carteraMarket.js` | CREAR | — |
| `server/index.js` | MODIFICAR | Import (`L23`) y montaje `/api/cartera/market` antes de `/api/cartera` (`L84`) |

---

## 3. Instrucciones detalladas

### 3.1 Contrato de endpoints (`/api/cartera/market`)

| Método y ruta | Entrada | Respuesta OK | Errores |
|---|---|---|---|
| `POST /refresh` | `{ force?: bool, fundamentals?: bool }` (default `false` y `true`) | `data: { prices: { updated, failed, pending }, fundamentals_started: bool, status: getRefreshStatus() }`, `warnings` | — |
| `GET /refresh/status` | — | `data: getRefreshStatus()` | — |
| `PUT /listings/:id/price` | `{ price, date? }` | `data: { listing_id, source: 'manual', price, currency, as_of }` | 404 listing. 400 `'El precio tiene que ser mayor a cero.'` (`parseMoney(price)`), 400 `'Fecha inválida.'` (`isValidDate`; default hoy, `todayISO()`), 400 si `date` es futura |
| `DELETE /listings/:id/price` | — | `data: { listing_id }` (borra **solo** la fila `source = 'manual'`) | 404 si no había precio manual |

### 3.2 Crear `server/routes/carteraMarket.js`
Crear [`server/routes/carteraMarket.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/routes/carteraMarket.js) con **exactamente** este contenido:

```js
import express from 'express';
import { db } from '../db.js';
import { CURRENCIES, isValidDate, parseBoolInt, parseMoney, todayISO } from '../utils/validation.js';
import { roundMoney } from '../utils/decimal.js';
import { hasAlphaVantageKey } from '../services/marketData/alphavantage.js';
import { refreshPrices, startFundamentalsRotation, getRefreshStatus } from '../services/carteraRefresh.js';

const router = express.Router();

// POST /api/cartera/market/refresh
router.post('/refresh', async (req, res) => {
  try {
    const force = parseBoolInt(req.body?.force, 0) === 1;
    const fundamentals = parseBoolInt(req.body?.fundamentals, 1) === 1;

    const { summary: prices, warnings } = await refreshPrices({ force });
    let fundamentalsStarted = false;

    if (fundamentals) {
      if (!hasAlphaVantageKey()) {
        warnings.push('No hay clave de Alpha Vantage configurada (ALPHAVANTAGE_API_KEY en .env): no se actualizan fundamentales.');
      } else {
        fundamentalsStarted = startFundamentalsRotation();
      }
    }

    res.json({
      success: true,
      data: {
        prices,
        fundamentals_started: fundamentalsStarted,
        status: getRefreshStatus()
      },
      warnings
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/cartera/market/refresh/status
router.get('/refresh/status', (req, res) => {
  try {
    res.json({ success: true, data: getRefreshStatus() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/cartera/market/listings/:id/price
router.put('/listings/:id/price', (req, res) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(404).json({ success: false, error: 'Cotización no encontrada.' });
    }
    const listing = db.prepare('SELECT id, currency FROM cartera_listings WHERE id = ?').get(listingId);
    if (!listing) {
      return res.status(404).json({ success: false, error: 'Cotización no encontrada.' });
    }

    const parsedPrice = parseMoney(req.body?.price);
    if (parsedPrice === null || parsedPrice <= 0) {
      return res.status(400).json({ success: false, error: 'El precio tiene que ser mayor a cero.' });
    }

    const today = todayISO();
    const asOf = req.body?.date !== undefined && req.body?.date !== null && String(req.body.date).trim() !== ''
      ? String(req.body.date).trim()
      : today;

    if (!isValidDate(asOf)) {
      return res.status(400).json({ success: false, error: 'Fecha inválida.' });
    }
    if (asOf > today) {
      return res.status(400).json({ success: false, error: 'La fecha del precio no puede ser futura.' });
    }

    const finalPrice = CURRENCIES.includes(listing.currency)
      ? roundMoney(parsedPrice, listing.currency)
      : parsedPrice;

    db.prepare(`
      INSERT INTO cartera_prices (listing_id, source, price, currency, as_of, fetched_at)
      VALUES (?, 'manual', ?, ?, ?, datetime('now'))
      ON CONFLICT(listing_id, source) DO UPDATE SET
        price = excluded.price, currency = excluded.currency, as_of = excluded.as_of, fetched_at = excluded.fetched_at
    `).run(listingId, finalPrice, listing.currency, asOf);

    res.json({
      success: true,
      data: {
        listing_id: listingId,
        source: 'manual',
        price: finalPrice,
        currency: listing.currency,
        as_of: asOf
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/cartera/market/listings/:id/price
router.delete('/listings/:id/price', (req, res) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(404).json({ success: false, error: 'No había precio manual para esta cotización.' });
    }
    const info = db.prepare("DELETE FROM cartera_prices WHERE listing_id = ? AND source = 'manual'").run(listingId);
    if (info.changes === 0) {
      return res.status(404).json({ success: false, error: 'No había precio manual para esta cotización.' });
    }
    res.json({ success: true, data: { listing_id: listingId } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
```

### 3.3 Modificar `server/index.js`
En [`server/index.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/index.js#L22-L86):
1. Debajo de `import carteraWatchlistsRouter from './routes/carteraWatchlists.js';` (`L23`), agregar:
   ```js
   import carteraMarketRouter from './routes/carteraMarket.js';
   ```
2. **Antes** de `app.use('/api/cartera/watchlists', carteraWatchlistsRouter);` (`L84`), agregar:
   ```js
   app.use('/api/cartera/market', carteraMarketRouter);
   ```

---

## 4. Checks de verificación
```powershell
npm test
# Todos los tests en verde.
```

---

## 5. Commit
```powershell
git add server/routes/carteraMarket.js server/index.js
git commit -m "feat(cartera-c2): T7 endpoints de refresco y precio manual"
```

---

## 6. Hand-off Prompt para T8
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T7 ya está finalizada y commiteada con `feat(cartera-c2): T7 endpoints de refresco y precio manual`.

Ahora implementá la tarea T8 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T8_tests_http.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T9.
```

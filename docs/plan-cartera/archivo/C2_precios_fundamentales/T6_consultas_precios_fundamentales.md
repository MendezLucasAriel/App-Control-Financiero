# C2 · Tarea T6: Precio y fundamentales en consultas (`carteraQueries.js` y `routes/carteraCatalog.js`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T6 precio y fundamentales en el catálogo`

---

## 1. Prerrequisitos
- [ ] Tarea T5 commiteada (`feat(cartera-c2): T5 servicio de refresco de precios y fundamentales`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `server/services/carteraQueries.js` | MODIFICAR | Import arriba (`L1`) y bloque `withRelations` (`L30-L42`) |
| `server/routes/carteraCatalog.js` | MODIFICAR | Import `isUsExchange` (`L5-L11`) y enriquecimiento en `POST /assets` (`L311-L336`) |

---

## 3. Instrucciones detalladas

### 3.1 Modificar `server/services/carteraQueries.js`
En [`server/services/carteraQueries.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraQueries.js#L1-L42):
1. Debajo de `import { db } from '../db.js';` (`L1`), agregar:
   ```js
   import { pickBestPrice, buildFundamentals } from './carteraFundamentals.js';
   ```
2. Antes de `function withRelations(rows)` (`L31`), agregar estas dos funciones **exactas**:
   ```js
   // Price rows of several listings, grouped by listing id.
   function pricesByListing(listingIds) {
     const result = {};
     if (listingIds.length === 0) return result;
     const rows = db.prepare(`
       SELECT listing_id, source, price, currency, as_of, fetched_at
       FROM cartera_prices WHERE listing_id IN (${listingIds.map(() => '?').join(', ')})
     `).all(...listingIds);
     for (const r of rows) (result[r.listing_id] ||= []).push(r);
     return result;
   }

   // Latest snapshot per kind ('overview' | 'statements') of several assets: { [assetId]: { overview, statements } }.
   function latestFundamentalsByAsset(assetIds) {
     const result = {};
     if (assetIds.length === 0) return result;
     const rows = db.prepare(`
       SELECT f.* FROM cartera_fundamentals f
       WHERE f.asset_id IN (${assetIds.map(() => '?').join(', ')})
         AND f.id = (
           SELECT f2.id FROM cartera_fundamentals f2
           WHERE f2.asset_id = f.asset_id AND f2.kind = f.kind
           ORDER BY f2.fetched_at DESC, f2.id DESC LIMIT 1
         )
     `).all(...assetIds);
     for (const r of rows) (result[r.asset_id] ||= {})[r.kind] = r;
     return result;
   }
   ```
3. Reemplazar `withRelations(rows)` (`L31-L41`) por esta versión **exacta**:
   ```js
   function withRelations(rows) {
     const ids = rows.map((r) => r.id);
     const listings = listingsByAsset(ids);
     const watchlists = watchlistsByAsset(ids);
     const listingIds = Object.values(listings).flat().map((l) => l.id);
     const prices = pricesByListing(listingIds);
     const fundamentals = latestFundamentalsByAsset(ids);
     return rows.map(({ category_name, category_color, ...a }) => {
       const assetListings = (listings[a.id] || []).map((l) => ({ ...l, price: pickBestPrice(prices[l.id]) }));
       const primary = assetListings.find((l) => l.is_primary === 1) || assetListings[0] || null;
       const price = primary?.price || null;
       const f = fundamentals[a.id] || {};
       return {
         ...a,
         category: a.category_id ? { id: a.category_id, name: category_name, color: category_color } : null,
         listings: assetListings,
         watchlists: watchlists[a.id] || [],
         price,
         manual_price: (prices[primary?.id] || []).find((p) => p.source === 'manual') || null,
         fundamentals: buildFundamentals(f.overview || null, f.statements || null, price)
       };
     });
   }
   ```

### 3.2 Actualizar enriquecimiento en `server/routes/carteraCatalog.js`
En [`server/routes/carteraCatalog.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/routes/carteraCatalog.js#L311-L336):
1. Importar `isUsExchange` desde `../services/carteraCatalog.js`.
2. En `POST /assets` (`L311-L336`), actualizar el bloque `if (enrich && exchange === 'US')` para usar `isUsExchange(exchange)` en Finnhub y pasar `exchange` a `mapUsTicker(ticker, exchange)` cuando sea `isUsExchange(exchange) || exchange === 'LSE'`:
   ```js
    if (enrich && (isUsExchange(exchange) || exchange === 'LSE')) {
      if (isUsExchange(exchange) && hasFinnhubKey()) {
        try {
          profile = await getCompanyProfile(providerSymbol || ticker);
        } catch (err) {
          if (err instanceof ProviderError) {
            warnings.push('No se pudo traer el perfil: ' + err.message);
          } else {
            throw err;
          }
        }
      }

      try {
        figis = await mapUsTicker(ticker, isUsExchange(exchange) ? 'US' : exchange);
        if (!figis) {
          warnings.push('OpenFIGI no encontró el ticker; el activo se registra sin FIGI.');
        }
      } catch (err) {
        if (err instanceof ProviderError) {
          warnings.push('No se pudo obtener el FIGI: ' + err.message);
        } else {
          throw err;
        }
      }
    }
   ```

---

## 4. Checks de verificación
```powershell
npm test
# Todos los tests de C1 y C2 siguen pasando en verde.
```

---

## 5. Commit
```powershell
git add server/services/carteraQueries.js server/routes/carteraCatalog.js
git commit -m "feat(cartera-c2): T6 precio y fundamentales en el catálogo"
```

---

## 6. Hand-off Prompt para T7
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T6 ya está finalizada y commiteada con `feat(cartera-c2): T6 precio y fundamentales en el catálogo`.

Ahora implementá la tarea T7 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T7_router_mercado.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T8.
```

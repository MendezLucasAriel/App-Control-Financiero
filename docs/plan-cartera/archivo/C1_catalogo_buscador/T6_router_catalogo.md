# C1 · Tarea T6: Router del catálogo (`server/routes/carteraCatalog.js`)

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T6 endpoints del catálogo y buscador`

---

## 1. Prerrequisitos
- [ ] Tarea T5 commiteada (`feat(cartera-c1): T5 consultas del catálogo`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/carteraCatalog.js` | CREAR únicamente |

---

## 3. Instrucciones detalladas

Crear [`server/routes/carteraCatalog.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/routes/carteraCatalog.js) montando un `Router()` de Express.

### Reglas técnicas (AGENTS.md §7)
- ES Modules, handlers en `try/catch` respondiendo 500 (`{ success: false, error: err.message }`).
- Clave de error en respuestas 4xx: `error`.
- Validaciones con `server/utils/validation.js` y `server/services/carteraCatalog.js`.
- Multi-escrituras atómicas sincrónicas con `withTransaction(() => { ... })` de `server/db.js` (las llamadas a APIs externas van **antes**, fuera de la transacción).
- Orden de rutas: literales antes que con parámetro.

### Endpoints a implementar:

1. **Categorías:**
   - `GET /categories`: devuelve `data: [{ id, name, color, asset_count }]` ordenado por nombre.
   - `POST /categories`: body `{ name, color? }`. Valida nombre no vacío (máx 40) y color hex. 409 si el nombre ya existe (NOCASE).
   - `PUT /categories/:id`: body `{ name?, color? }`. 404 si no existe. 409 si el nombre choca con otra categoría.
   - `DELETE /categories/:id`: borra la categoría (FK `ON DELETE SET NULL` desvincula activos).

2. **Buscador de símbolos:**
   - `GET /search?q=`:
     - Si `!hasFinnhubKey()` $\rightarrow$ `{ success: true, data: [], warnings: ['No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env). Podés registrar el activo a mano.'] }`.
     - Llama a `searchSymbols(q)`. Atrapa `ProviderError` devolviendo `data: []` y el warning correspondiente.
     - En cada resultado agrega `suggested_asset_class: suggestAssetClass(type)` y `registered_asset_id` (o null si no está registrado en `cartera_listings`).

3. **Activos y cotizaciones:**
   - `GET /assets`: acepta filtros `q`, `category_id`, `asset_class`, `include_inactive`, `watchlist_id`. Usa `listCarteraAssets`.
   - `POST /assets`: registra activo y listing primario.
     - Valida `ticker` (`normalizeTicker`), `exchange` (default `'US'`), `currency` (`CARTERA_CURRENCIES`, default `'USD'`), `asset_class` (`ASSET_CLASSES`), `category_id` (si viene, debe existir), `isin` (`isValidIsin`).
     - Si ya existe un listing con `(ticker, exchange)` $\rightarrow$ 409 `'Ese activo ya está registrado en el catálogo.'`
     - Si `enrich && exchange === 'US'`: consulta `getCompanyProfile` en Finnhub y `mapUsTicker` en OpenFIGI. Atrapa `ProviderError` en array `warnings`.
     - `name`: toma el enviado o `profile?.name`. Si queda vacío $\rightarrow$ 400 `'Falta el nombre del activo.'`
     - Agrupación: busca activo existente por `isin` o por `figis?.shareClassFIGI`.
     - En `withTransaction`:
       - Si el activo ya existe: inserta solo el listing con `is_primary = 0` y agrega warning.
       - Si es nuevo: inserta en `cartera_assets` y el listing con `is_primary = 1`.
     - Responde 201 con `getCarteraAsset(id)` y `warnings`.
   - `GET /assets/:id`: devuelve `getCarteraAsset(id)` o 404.
   - `PUT /assets/:id`: actualiza campos editables (`name`, `asset_class`, `category_id`, `isin`, `country`, `sector`, `industry`, `description`, `my_call`, `my_thesis`, `notes`, `is_active`). Si cambia `my_call`, actualiza `my_call_updated_at`.
   - `DELETE /assets/:id`: borra el activo (cascada borra listings y watchlist items).
   - `DELETE /listings/:id`: borra una cotización específica. Si es la única del activo $\rightarrow$ 409 `'Un activo necesita al menos una cotización. Si querés, borrá el activo.'`. Si era la primaria, asigna primaria a la siguiente cotización existente.

---

## 4. Checks de verificación

```powershell
npm test
```

---

## 5. Commit
```bash
git add server/routes/carteraCatalog.js
git commit -m "feat(cartera-c1): T6 endpoints del catálogo y buscador"
```

---

## 6. Hand-off Prompt para T7
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T6 ya está finalizada y commiteada con `feat(cartera-c1): T6 endpoints del catálogo y buscador`.

Ahora implementá la tarea T7 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T7_router_watchlists.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T8.
```

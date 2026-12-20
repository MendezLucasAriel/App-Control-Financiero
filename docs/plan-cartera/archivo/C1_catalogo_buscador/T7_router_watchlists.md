# C1 · Tarea T7: Router de watchlists (`server/routes/carteraWatchlists.js`) y registro en `index.js`

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T7 endpoints de watchlists`

---

## 1. Prerrequisitos
- [ ] Tarea T6 commiteada (`feat(cartera-c1): T6 endpoints del catálogo y buscador`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/carteraWatchlists.js` | CREAR |
| `server/index.js` | MODIFICAR (registrar routers) |

---

## 3. Instrucciones detalladas

### 7.1 Crear `server/routes/carteraWatchlists.js`
Crear [`server/routes/carteraWatchlists.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/routes/carteraWatchlists.js) con un `Router()` montando los endpoints de watchlists:

1. `GET /`: devuelve lista `[{ id, name, item_count }]` ordenada por nombre.
2. `POST /`: body `{ name }`. Valida nombre (1 a 40 caracteres). 409 si el nombre ya existe. Responde 201 `{ id, name, item_count: 0 }`.
3. `GET /items`: `?watchlist_id=<id>`. Usa `listCarteraAssets({ watchlistId: id ?? 'any', includeInactive: true })`. 404 si vino un `watchlist_id` que no existe.
4. `PUT /:id`: body `{ name }`. 404 si no existe. 409 si el nombre choca con otra lista.
5. `DELETE /:id`: borra la watchlist (ítems se eliminan por cascade, activos quedan en catálogo).
6. `POST /:id/items`: body `{ asset_id, note? }`. 404 si la lista o el activo no existen. 409 si el activo ya pertenece a la lista. Limpia `note` con `cleanText(note, 300)`. Responde 201 `{ watchlist_id, asset_id, note }`.
7. `PUT /:id/items/:assetId`: body `{ note }`. Actualiza la nota del activo en esa lista. 404 si no existe la asociación.
8. `DELETE /:id/items/:assetId`: quita el activo de la lista. 404 si no estaba.

### 7.2 Registrar routers en `server/index.js`
1. Debajo de `import eventsRouter from './routes/events.js';` agregar:
```js
import carteraCatalogRouter from './routes/carteraCatalog.js';
import carteraWatchlistsRouter from './routes/carteraWatchlists.js';
```
2. Debajo de `app.use('/api/events', eventsRouter);` agregar **exactamente en este orden** (watchlists primero para evitar captura por la ruta padre):
```js
app.use('/api/cartera/watchlists', carteraWatchlistsRouter);
app.use('/api/cartera', carteraCatalogRouter);
```

---

## 4. Checks de verificación

Ejecutar en PowerShell:
```powershell
Invoke-RestMethod "http://127.0.0.1:3001/api/cartera/watchlists"
# Debe responder { success: true, data: [] }
```

---

## 5. Commit
```bash
git add server/routes/carteraWatchlists.js server/index.js
git commit -m "feat(cartera-c1): T7 endpoints de watchlists"
```

---

## 6. Hand-off Prompt para T8
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T7 ya está finalizada y commiteada con `feat(cartera-c1): T7 endpoints de watchlists`.

Ahora implementá la tarea T8 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T8_tests_http.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T9.
```

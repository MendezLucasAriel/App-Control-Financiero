# C1 · Tarea T9: Funciones de API del frontend (`client/src/services/api.js`)

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T9 funciones de API del frontend`

---

## 1. Prerrequisitos
- [ ] Tarea T8 commiteada (`test(cartera-c1): T8 tests HTTP de catálogo y watchlists`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/services/api.js` | MODIFICAR (agregar funciones al final) |

---

## 3. Instrucciones detalladas

En [`client/src/services/api.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/services/api.js), agregar **al final de todo el archivo** el siguiente bloque con el estilo existente:

```js
// ---------------- Cartera (C1) ----------------
export async function fetchCarteraCategories() {
  const res = await fetch(`${API_BASE}/cartera/categories`);
  return res.json();
}
export const createCarteraCategory = (data) => sendJson('POST', `${API_BASE}/cartera/categories`, data);
export const updateCarteraCategory = (id, data) => sendJson('PUT', `${API_BASE}/cartera/categories/${id}`, data);
export const deleteCarteraCategory = (id) => sendJson('DELETE', `${API_BASE}/cartera/categories/${id}`);

export async function searchCarteraSymbols(q) {
  const res = await fetch(`${API_BASE}/cartera/search${buildQuery({ q })}`);
  return res.json();
}

export async function fetchCarteraAssets(filters = {}) {
  const res = await fetch(`${API_BASE}/cartera/assets${buildQuery(filters)}`);
  return res.json();
}
export const createCarteraAsset = (data) => sendJson('POST', `${API_BASE}/cartera/assets`, data);
export const updateCarteraAsset = (id, data) => sendJson('PUT', `${API_BASE}/cartera/assets/${id}`, data);
export const deleteCarteraAsset = (id) => sendJson('DELETE', `${API_BASE}/cartera/assets/${id}`);
export const deleteCarteraListing = (id) => sendJson('DELETE', `${API_BASE}/cartera/listings/${id}`);

export async function fetchWatchlists() {
  const res = await fetch(`${API_BASE}/cartera/watchlists`);
  return res.json();
}
export async function fetchWatchlistItems(watchlistId = null) {
  const res = await fetch(`${API_BASE}/cartera/watchlists/items${buildQuery({ watchlist_id: watchlistId })}`);
  return res.json();
}
export const createWatchlist = (data) => sendJson('POST', `${API_BASE}/cartera/watchlists`, data);
export const updateWatchlist = (id, data) => sendJson('PUT', `${API_BASE}/cartera/watchlists/${id}`, data);
export const deleteWatchlist = (id) => sendJson('DELETE', `${API_BASE}/cartera/watchlists/${id}`);
export const addWatchlistItem = (id, data) => sendJson('POST', `${API_BASE}/cartera/watchlists/${id}/items`, data);
export const updateWatchlistItem = (id, assetId, data) => sendJson('PUT', `${API_BASE}/cartera/watchlists/${id}/items/${assetId}`, data);
export const removeWatchlistItem = (id, assetId) => sendJson('DELETE', `${API_BASE}/cartera/watchlists/${id}/items/${assetId}`);
```

---

## 4. Checks de verificación

```powershell
npm run build
# Debe compilar correctamente el bundle de Vite.
```

---

## 5. Commit
```bash
git add client/src/services/api.js
git commit -m "feat(cartera-c1): T9 funciones de API del frontend"
```

---

## 6. Hand-off Prompt para T10
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T9 ya está finalizada y commiteada con `feat(cartera-c1): T9 funciones de API del frontend`.

Ahora implementá la tarea T10 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T10_pestana_y_etiquetas.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T11.
```

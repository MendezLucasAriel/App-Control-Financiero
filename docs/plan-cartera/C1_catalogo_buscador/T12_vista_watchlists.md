# C1 · Tarea T12: Vista Watchlists y sus modales

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T12 vista Watchlists`

---

## 1. Prerrequisitos
- [ ] Tarea T11 commiteada (`feat(cartera-c1): T11 vista Catálogo y modales`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/components/cartera/WatchlistsView.jsx` | MODIFICAR / CREAR (versión completa) |
| `client/src/components/cartera/modals/WatchlistModal.jsx` | CREAR |
| `client/src/components/cartera/modals/AddToWatchlistModal.jsx` | CREAR |

---

## 3. Instrucciones detalladas

### 12.1 `WatchlistsView.jsx`
- Carga `fetchWatchlists()` y `fetchWatchlistItems(seleccionada)`.
- **Selector de listas (chips):** Botón "Todas" más un botón por cada watchlist (con su `item_count`). Estado activo: `bg-emerald-600 text-white`; inactivo: `bg-slate-800 text-slate-300 hover:bg-slate-700`.
- **Botonera de acciones:**
  - "Nueva watchlist" (`primaryButtonClass`, ícono `Plus`) $\rightarrow$ abre `WatchlistModal`.
  - "Agregar activo" (`secondaryButtonClass`) $\rightarrow$ abre `AddToWatchlistModal` (deshabilitado si no hay listas creadas).
  - Si hay una watchlist individual seleccionada: botones "Renombrar" (`Edit3`) y "Eliminar" (`Trash2` con `window.confirm`).
- **Tabla de ítems:**
  - Columnas: Ticker, Nombre, Clase, Categoría, Call, Watchlists (chips con los nombres de listas a las que pertenece), Nota (de la lista seleccionada; editable al hacer clic en la celda) y botón `X` para remover el activo de la lista seleccionada.
- **Estados vacíos:**
  - Sin listas: "Todavía no creaste watchlists. Creá una, por ejemplo «Considerables» o «En el radar»."
  - Lista vacía: "Esta watchlist está vacía. Agregá activos desde el catálogo."

### 12.2 `modals/WatchlistModal.jsx` (Título: "Nueva watchlist" o "Renombrar watchlist")
- Campo "Nombre" (máx. 40 caracteres).
- Botones "Cancelar" y "Guardar".
- Muestra mensajes de error del backend en `ErrorBox`.

### 12.3 `modals/AddToWatchlistModal.jsx` (Título: "Agregar a watchlist")
- Selector de Watchlist (prellenado con la lista activa).
- Buscador / filtro sobre los activos del catálogo (`fetchCarteraAssets()`).
- Lista de activos disponibles con botón "Agregar" (o "Ya está" deshabilitado si ya forma parte de esa watchlist).
- Campo de texto opcional "Nota".
- Al guardar, llama a `addWatchlistItem(watchlistId, { asset_id, note })`.

---

## 4. Checks de verificación

```powershell
npm run build
npm --prefix client run lint
```
*(Probar en la app: crear una watchlist "En el radar", agregar un activo desde el modal, editar una nota en línea y eliminar la watchlist).*

---

## 5. Commit
```bash
git add client/src/components/cartera/WatchlistsView.jsx client/src/components/cartera/modals/WatchlistModal.jsx client/src/components/cartera/modals/AddToWatchlistModal.jsx
git commit -m "feat(cartera-c1): T12 vista Watchlists"
```

---

## 6. Hand-off Prompt para T13
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T12 ya está finalizada y commiteada con `feat(cartera-c1): T12 vista Watchlists`.

Ahora implementá la tarea T13 (documentación y cierre de fase) siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T13_documentacion.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks finales y hacer el commit indicado al finalizar. Al terminar, entregá el Reporte Final de la fase.
```

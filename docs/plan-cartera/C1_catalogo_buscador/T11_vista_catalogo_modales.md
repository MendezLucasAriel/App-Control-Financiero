# C1 · Tarea T11: Vista Catálogo y sus modales

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `feat(cartera-c1): T11 vista Catálogo y modales`

---

## 1. Prerrequisitos
- [ ] Tarea T10 commiteada (`feat(cartera-c1): T10 pestaña Cartera`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `client/src/components/cartera/CatalogView.jsx` | MODIFICAR / CREAR (versión completa) |
| `client/src/components/cartera/modals/AssetSearchModal.jsx` | CREAR |
| `client/src/components/cartera/modals/AssetModal.jsx` | CREAR |
| `client/src/components/cartera/modals/CategoriesModal.jsx` | CREAR |

---

## 3. Instrucciones detalladas

### 11.1 `CatalogView.jsx`
- Carga `fetchCarteraAssets(filtros)` y `fetchCarteraCategories()` al montar y al actualizar filtros. Spinner `Loader2` durante la carga.
- **Barra de filtros:** Input de búsqueda (placeholder "Buscar por nombre, ticker o ISIN", filtra al pulsar Enter o salir del input), select de categorías ("Todas las categorías", "Sin categoría" $\rightarrow$ `none`, más cada categoría), select de clases ("Todas las clases" + `ASSET_CLASSES`) y checkbox "Mostrar inactivos".
- **Botonera:** "Agregar activo" (`primaryButtonClass`, ícono `Plus`) abre `AssetSearchModal`; "Categorías" (`secondaryButtonClass`, ícono `Tags`) abre `CategoriesModal`.
- **Tabla principal:** En tarjeta oscura `bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto`.
  - Columnas: Ticker (primario en negrita; si tiene múltiples listings muestra `+N`), Nombre, Clase (`assetClassLabel`), Categoría (punto de color + nombre), ISIN, Call (`callLabel` con `callClass`), Watchlists (cantidad), botón de editar (`Edit3`) que abre `AssetModal`.
  - Los activos inactivos se muestran atenuados con `opacity-50`.
- **Estado vacío:** Mensaje explicativo si no hay activos o si ningún activo coincide con los filtros.

### 11.2 `modals/AssetSearchModal.jsx` (Título: "Agregar activo", `maxWidth="max-w-2xl"`)
Flujo en 2 pasos:
1. **Búsqueda:** Input con botón "Buscar" (y tecla Enter). Muestra resultados de `searchCarteraSymbols`. Cada resultado muestra símbolo, descripción, tipo y botón "Elegir" (o "Ya registrado" si `registered_asset_id` no es nulo). Siempre incluye botón de texto "Registrar a mano". Si la API devolvió advertencias, mostrarlas en `WarningBox`.
2. **Confirmación / Formulario:**
   - Ticker: prellenado (solo lectura si vino del buscador, editable si es manual).
   - Bolsa: default `US`.
   - Nombre: prellenado con la descripción (editable).
   - Clase: prellenada con `suggested_asset_class` (editable).
   - Moneda: select con `CARTERA_CURRENCIES` (default `USD`).
   - Categoría: selector opcional de categorías existentes.
   - ISIN: prellenado si la búsqueda fue un ISIN válido.
   - Notas.
   - Envía a `createCarteraAsset` con `{ ticker, exchange, currency, name, asset_class, category_id, isin, notes, provider_symbol }`.

### 11.3 `modals/AssetModal.jsx` (Título: "Editar activo", `maxWidth="max-w-2xl"`)
- Edición de metadata: Nombre, Clase, Categoría, ISIN, País, Sector, Industria, Descripción (textarea), Call propio (`CALLS`), Tesis propia (textarea), Notas, Checkbox "Activo".
- Si `my_call_updated_at` está presente: mostrar "Actualizado el {formatDate(...)}" en texto pequeño.
- Sección "Cotizaciones": lista los listings del activo (`ticker`, `exchange`, `currency`, badge "Principal"). Si tiene más de una cotización, botón `Trash2` para borrar cotizaciones secundarias con confirmación.
- Botón "Eliminar activo" (rojo, a la izquierda) con confirmación `window.confirm`.
- Botones "Cancelar" y "Guardar".

### 11.4 `modals/CategoriesModal.jsx` (Título: "Categorías")
- Lista de categorías existentes con selector de color (`type="color"`), nombre editable, contador de activos asociados, botón "Guardar" y botón `Trash2` para eliminar con confirmación.
- Fila inferior para agregar nueva categoría (color, nombre y botón "Agregar").
- Al cerrar el modal, refresca los datos del catálogo.

---

## 4. Checks de verificación

```powershell
npm run build
npm --prefix client run lint
```
*(Probar en la app: crear una categoría, agregar un activo buscándolo por ticker o ISIN, editarlo y verificar que se actualiza en la tabla).*

---

## 5. Commit
```bash
git add client/src/components/cartera/CatalogView.jsx client/src/components/cartera/modals/AssetSearchModal.jsx client/src/components/cartera/modals/AssetModal.jsx client/src/components/cartera/modals/CategoriesModal.jsx
git commit -m "feat(cartera-c1): T11 vista Catálogo y modales"
```

---

## 6. Hand-off Prompt para T12
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T11 ya está finalizada y commiteada con `feat(cartera-c1): T11 vista Catálogo y modales`.

Ahora implementá la tarea T12 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T12_vista_watchlists.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T13.
```

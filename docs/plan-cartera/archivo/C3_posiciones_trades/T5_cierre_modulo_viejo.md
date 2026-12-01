# C3 · Tarea T5: Cierre del módulo viejo y filtro de cotizaciones con posición

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commits:** `feat(cartera-c3): T5.1 cierre operaciones modulo viejo` / `feat(cartera-c3): T5.2 incluir cotizaciones con posicion en refresco`

---

## 1. Prerrequisitos
- [x] Tarea T4 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/investments.js` | MODIFICAR (bloquear escritura con 409) |
| `server/routes/carteraCatalog.js` | MODIFICAR (bloquear borrado de listings/assets con trades) |
| `server/services/carteraRefresh.js` | MODIFICAR (ampliar consulta `listingsToPrice`) |

---

## 3. Instrucciones detalladas

### 3.1 Módulo viejo en solo lectura (`investments.js` y `carteraCatalog.js`)
- En `server/routes/investments.js`: Los endpoints `POST /trades`, `PUT /trades/:id` y `DELETE /trades/:id` responden `409 Conflict`: `"Las operaciones se registran desde el módulo Cartera."`.
- En `server/routes/carteraCatalog.js`: `DELETE /assets/:id` y `DELETE /listings/:id` chequean si existen trades asociados en `cartera_trades`. Si existen, responden `409`: `"No se puede eliminar un activo/cotización con operaciones registradas."`.

### 3.2 Refresco de precios con posición (`carteraRefresh.js`)
- En `listingsToPrice`, además de cotizaciones en watchlists o de activos con call propio, incluir aquellas cotizaciones que tengan operaciones en `cartera_trades` para mantener actualizado el valor de mercado de las posiciones.

---

## 4. Verificación
- `npm test` en verde.

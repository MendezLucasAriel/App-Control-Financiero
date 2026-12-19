# C3 · Tarea T3: Consultas SQL en `server/services/carteraQueries.js`

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commit de la tarea:** `feat(cartera-c3): T3 consultas de operaciones y posiciones`

---

## 1. Prerrequisitos
- [x] Tarea T2 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/services/carteraQueries.js` | MODIFICAR (agregar consultas de operaciones y posiciones) |

---

## 3. Instrucciones detalladas

Implementar en `carteraQueries.js`:
1. `TRADE_SELECT`: Query base unificando `cartera_trades`, `cartera_listings`, `cartera_assets` y `accounts`.
2. `getTrades(filters)`: Listado con filtros opcionales por `account_id`, `listing_id`, `asset_id`, rango de fechas y paginación.
3. `getTradeById(id)`: Consulta de trade individual por ID.
4. `loadTradesForReplay({ listingId, accountId })`: Carga de trades ordenada por `date ASC, time ASC, id ASC` para alimentar `replayPositions()`.
5. `loadCarteraPositions({ includeClosed, accountId, assetId })`: Carga de posiciones agrupadas por listing/cuenta, enriquecidas con precio de mercado y valuación de `positions.js`.

---

## 4. Verificación
- `npm test` en verde.

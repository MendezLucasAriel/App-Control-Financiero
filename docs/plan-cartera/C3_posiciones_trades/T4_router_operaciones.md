# C3 · Tarea T4: Router HTTP `/api/cartera/trades` y movimientos de ledger

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commit de la tarea:** `feat(cartera-c3): T4 router de operaciones`

---

## 1. Prerrequisitos
- [x] Tarea T3 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/carteraTrades.js` | CREAR |

---

## 3. Instrucciones detalladas

Implementar el router Express con handlers atómicos dentro de `withTransaction`:
1. `parseCarteraTrade(body, existing)`:
   - Validación de `listing_id`, `account_id` (cuenta broker/exchange activa).
   - Validación estricta de cantidad (`isValidQuantity`, `dec(quantity).gt(0)`).
   - Monedas: valida que la moneda del listing esté en `['ARS', 'USD', 'USDT']` para poder mover ledger.
2. `writeTradeMovement(trade, listingCurrency)`:
   - Registra en `account_movements` con `ref_type = 'trade'`, `ref_id = trade.id`, `kind = 'trade_buy' | 'trade_sell'`.
   - Monto: `tradeCashAmount` (negativo en compra, positivo neto en venta).
3. Endpoints:
   - `GET /trades`: Lista con filtros.
   - `POST /trades`: Validación previa con `replayPositions()` simulado; rechaza con 400 si `INSUFFICIENT_QUANTITY`; inserta trade y movimiento en cuenta; advierte si hay saldo negativo.
   - `PUT /trades/:id`: Re-valida replay completo de la serie; actualiza trade y reemplaza movimiento de ledger.
   - `DELETE /trades/:id`: Borra movimientos con `deleteMovementsFor('trade', id)` y borra trade si la posición resultante es válida.
   - `GET /positions`: Consulta posiciones abiertas o consolidadas.

---

## 4. Verificación
- `npm test` en verde.

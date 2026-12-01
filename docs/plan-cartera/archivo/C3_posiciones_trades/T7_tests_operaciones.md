# C3 · Tarea T7: Tests HTTP de operaciones en `server/routes/carteraTrades.test.js`

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commit de la tarea:** `test(cartera-c3): T7 suite de tests de operaciones`

---

## 1. Prerrequisitos
- [x] Tarea T6 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/carteraTrades.test.js` | CREAR |

---

## 3. Instrucciones detalladas

Desarrollar una suite completa de tests de integración para las operaciones de Cartera:
1. Compra básica crea trade y movimiento negativo en `account_movements`.
2. Venta con ganancia calcula resultado realizado (`realized_pnl`) e inserta movimiento positivo.
3. Venta en descubierto o cantidad insuficiente rechaza con status 400 (`INSUFFICIENT_QUANTITY`).
4. Edición de trade recalcula movimientos y valida consistencia de la serie temporal.
5. Borrado de trade revierte movimientos en la cuenta.
6. Moneda incompatible del listing rechaza con 400.
7. Advertencias no bloqueantes ante saldo negativo en cuenta.
8. `GET /api/cartera/positions` refleja posición abierta calculada en tiempo real.
9. Cleanup garantizado en bloques `finally`.

---

## 4. Verificación
- `npm test` en verde (10 nuevos tests pasando).

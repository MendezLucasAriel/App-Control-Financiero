# C3 · Tarea T6: Montar router y proveedor de valuación en `server/index.js`

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commit de la tarea:** `feat(cartera-c3): T6 router de trades y proveedor de valuacion`

---

## 1. Prerrequisitos
- [x] Tarea T5 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/index.js` | MODIFICAR (registrar router y cambiar proveedor de valuación) |

---

## 3. Instrucciones detalladas

1. Importar `carteraTradesRouter` desde `./routes/carteraTrades.js`.
2. Registrar la ruta bajo `/api/cartera`:
   ```js
   app.use('/api/cartera', carteraTradesRouter);
   ```
3. Reemplazar el proveedor de valuación de inversiones para Cuentas (`registerAssetValuationProvider`):
   - Dejar de usar `loadPositions` del módulo viejo.
   - Registrar `() => loadCarteraPositions({ includeClosed: false })` importado de `./services/carteraQueries.js`.

---

## 4. Verificación
- `npm test` en verde.
- `GET /api/accounts/net-worth` toma las posiciones de Cartera.

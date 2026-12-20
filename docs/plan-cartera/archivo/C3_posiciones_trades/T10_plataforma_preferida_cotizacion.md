# C3 · Tarea T10: Plataforma preferida por cotización y auto-desbloqueo (C3.1)

> **Fase:** C3.1 (Plataforma preferida por cotización)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commits:** `feat(cartera-c3): T10.1` a `T10.7`

---

## 1. Prerrequisitos
- [x] Fase C3 completada (`T1` a `T9`).

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR (agregar columna `default_account_id` e índice) |
| `server/services/carteraQueries.js` | MODIFICAR (proyectar `default_account_id`) |
| `server/routes/carteraCatalog.js` | MODIFICAR (endpoint `PUT /listings/:id`) |
| `server/routes/carteraCatalog.test.js` | MODIFICAR (tests HTTP de `PUT /listings/:id`) |
| `server/routes/carteraTrades.js` | MODIFICAR (lógica de auto-desbloqueo a NULL) |
| `server/routes/carteraTrades.test.js` | MODIFICAR (test de auto-desbloqueo a NULL) |
| `client/src/services/api.js` | MODIFICAR (`updateCarteraListing`) |
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR (selector por cotización) |
| `client/src/components/cartera/modals/TradeModal.jsx` | MODIFICAR (preselección no bloqueante) |
| `PROJECT_INDEX.md` | MODIFICAR (documentación C3.1) |

---

## 3. Instrucciones detalladas

### 3.1 Base de datos y backend
- Columna `cartera_listings.default_account_id` con FK a `accounts(id)` ON DELETE SET NULL e índice.
- Endpoint `PUT /api/cartera/listings/:id` para vincular/desvincular cuenta broker/exchange activa.
- **Auto-desbloqueo (Opción A)**: Si se registra un trade en una cuenta distinta a la asignada, `carteraTrades.js` resetea automáticamente `default_account_id = NULL` para indicar que el activo ahora opera en múltiples cuentas y no tiene exclusividad.

### 3.2 Frontend
- `AssetModal.jsx`: Selector de plataforma en la lista de cotizaciones de la ficha del activo con actualización reactiva.
- `TradeModal.jsx`: Preselección automática no bloqueante al abrir el modal o cambiar de cotización.

---

## 4. Verificación
- `npm test` en verde (+2 tests pasando).
- `npm run build` y `npm --prefix client run lint` en verde.

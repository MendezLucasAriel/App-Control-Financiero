# C3 · Tarea T11: Asignación en alta y limpieza de etiquetas de cuentas (C3.2)

> **Fase:** C3.2 (Plataforma en alta y limpieza de cuentas multimoneda)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commits:** `feat(cartera-c3): T11.1` a `T11.3`

---

## 1. Prerrequisitos
- [x] Tarea T10 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/carteraCatalog.js` | MODIFICAR (aceptar `default_account_id` en `POST /assets`) |
| `server/routes/carteraCatalog.test.js` | MODIFICAR (test de validación en alta de activo) |
| `client/src/components/cartera/modals/AssetSearchModal.jsx` | MODIFICAR (selector en Paso 2 de confirmación) |
| `client/src/components/cartera/modals/TradeModal.jsx` | MODIFICAR (eliminar `currency` de label de cuenta) |
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR (eliminar `currency` de label de cuenta) |
| `PROJECT_INDEX.md` | MODIFICAR (documentación C3.2) |

---

## 3. Instrucciones detalladas

### 3.1 Backend (`POST /api/cartera/assets`)
- Aceptar `default_account_id` en la raíz del body o dentro de `initial_listing`.
- Validar que pertenezca a una cuenta activa de tipo `broker` o `exchange`.
- Persistir el valor en la inserción de `cartera_listings`.

### 3.2 Frontend
- `AssetSearchModal.jsx`: En el Paso 2 (formulario de confirmación de alta), sumar el selector opcional «Plataforma preferida (opcional)» con las cuentas broker/exchange activas y la opción "Libre (cualquiera)".
- **Limpieza de cuentas multimoneda**: Eliminar `${account.currency}` en las opciones de cuentas de `TradeModal.jsx` y `AssetModal.jsx` para evitar etiquetas rotas como `IBKR (undefined)` o `IBKR ()`.

---

## 4. Verificación
- `npm test` en verde (+1 test pasando, 243 tests en total).
- `npm run build` y `npm --prefix client run lint` en verde.

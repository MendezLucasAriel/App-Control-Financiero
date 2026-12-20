# C3 · Tarea T9: Documentación y cierre de Fase C3

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commit de la tarea:** `docs(cartera-c3): T9 actualizar PROJECT_INDEX`

---

## 1. Prerrequisitos
- [x] Tarea T8 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `PROJECT_INDEX.md` | MODIFICAR |

---

## 3. Instrucciones detalladas

1. Registrar la tabla `cartera_trades` en la sección 2 (Base de datos) con su índice y regla de ledger (`ref_type = 'trade'`, D18).
2. Documentar los endpoints de operaciones (`GET /trades`, `POST /trades`, `PUT /trades/:id`, `DELETE /trades/:id`, `GET /positions`) en la sección 3.
3. Registrar que el módulo viejo pasa a solo lectura (409) para operaciones.
4. Actualizar versión de backup a `v1.8`.
5. Documentar `OperationsView.jsx` y `TradeModal.jsx` en la sección de Frontend.
6. Actualizar fecha en "Última actualización".

---

## 4. Verificación
- `npm test`, `npm run build` y `npm --prefix client run lint` en verde.

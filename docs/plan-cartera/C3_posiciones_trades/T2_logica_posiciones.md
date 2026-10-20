# C3 · Tarea T2: Replay y valuación en `server/services/positions.js`

> **Fase:** C3 (Posiciones y Operaciones)  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Commits:** `feat(cartera-c3): T2.1 mover replay` / `feat(cartera-c3): T2.2 tests unitarios`

---

## 1. Prerrequisitos
- [x] Tarea T1 completada.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/services/positions.js` | CREAR |
| `server/services/positions.test.js` | CREAR |
| `server/services/portfolio.js` | MODIFICAR (re-exportar funciones movidas) |

---

## 3. Instrucciones detalladas

### 3.1 Mover lógica a `server/services/positions.js`
- Mover `tradeCashAmount`, `InsufficientQuantityError` y `replayPositions` desde `portfolio.js` a `positions.js`.
- En `portfolio.js`, re-exportar estas funciones para compatibilidad con el módulo viejo.
- **Desempate por hora**: Actualizar el sort en `replayPositions` para desempatar por `time` cuando `date` sea idéntico:
  ```js
  const sorted = [...trades].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const ta = a.time || '';
    const tb = b.time || '';
    if (ta !== tb) return ta < tb ? -1 : 1;
    return a.id - b.id;
  });
  ```

### 3.2 Valuación de posiciones (`valuatePosition`)
Agregar función pura de valuación en `positions.js`:
- Si `is_closed`: valor = 0, pnl = 0, return = null.
- Si hay precio de mercado válido: `value = quantity * price`.
- Si no hay precio: valuación a costo (`value = cost_basis`, `price_missing = true`).
- Cálculo de `unrealized_pnl = value - cost_basis` y `unrealized_return = unrealized_pnl / cost_basis`.

### 3.3 Tests unitarios (`positions.test.js`)
Crear batería de pruebas unitarias cubriendo compras, ventas parciales, cierres, desempates por hora y valuación a costo.

---

## 4. Verificación
- `npm test` en verde (+4 nuevos tests en `positions.test.js`).
- `portfolio.test.js` intacto pasando en verde.

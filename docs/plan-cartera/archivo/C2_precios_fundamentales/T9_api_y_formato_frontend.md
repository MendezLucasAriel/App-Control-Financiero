# C2 · Tarea T9: Cliente API de mercado y `formatDecimal` (`client/src/services/api.js` y `client/src/utils/format.js`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T9 cliente API de mercado y formatDecimal`

---

## 1. Prerrequisitos
- [ ] Tarea T8 commiteada (`test(cartera-c2): T8 tests HTTP de precios y fundamentales`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `client/src/utils/format.js` | MODIFICAR | Al final del archivo (`L100-L102`) |
| `client/src/services/api.js` | MODIFICAR | Al final del archivo (`L448-L451`) |

---

## 3. Instrucciones detalladas

### 3.1 Modificar `client/src/utils/format.js`
Agregar al final de [`client/src/utils/format.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/utils/format.js#L100-L102) **exactamente**:
> ⚠️ **Regla `AGENTS.md` §8:** No modificar bajo ninguna circunstancia la función `formatCurrency`.

```js
// Plain number with up to `decimals` decimals (ratios like P/E). '—' when missing.
export function formatDecimal(value, decimals = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: decimals }).format(Number(value));
}
```

### 3.2 Modificar `client/src/services/api.js`
Agregar al final de [`client/src/services/api.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/services/api.js#L448-L451) **exactamente**:

```js
// ---------------- Cartera: market data (C2) ----------------
export const refreshCarteraMarket = (data = {}) => sendJson('POST', `${API_BASE}/cartera/market/refresh`, data);
export async function fetchCarteraRefreshStatus() {
  const res = await fetch(`${API_BASE}/cartera/market/refresh/status`);
  return res.json();
}
export const setCarteraManualPrice = (listingId, data) => sendJson('PUT', `${API_BASE}/cartera/market/listings/${listingId}/price`, data);
export const deleteCarteraManualPrice = (listingId) => sendJson('DELETE', `${API_BASE}/cartera/market/listings/${listingId}/price`);
```

---

## 4. Checks de verificación
```powershell
npm run build ; if ($?) { npm --prefix client run lint }
# Build y lint sin errores nuevos.
```

---

## 5. Commit
```powershell
git add client/src/utils/format.js client/src/services/api.js
git commit -m "feat(cartera-c2): T9 cliente API de mercado y formatDecimal"
```

---

## 6. Hand-off Prompt para T10
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T9 ya está finalizada y commiteada con `feat(cartera-c2): T9 cliente API de mercado y formatDecimal`.

Ahora implementá la tarea T10 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T10_refresco_y_etiquetas_cartera.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T11.
```

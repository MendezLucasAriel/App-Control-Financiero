# C1 · Tarea T8: Tests HTTP (`server/routes/cartera.test.js`)

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `test(cartera-c1): T8 tests HTTP de catálogo y watchlists`

---

## 1. Prerrequisitos
- [ ] Tarea T7 commiteada (`feat(cartera-c1): T7 endpoints de watchlists`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/cartera.test.js` | CREAR únicamente |

---

## 3. Instrucciones detalladas

Crear [`server/routes/cartera.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/routes/cartera.test.js) montando una instancia de Express local en puerto aleatorio (`app.listen(0, '127.0.0.1')`) y probando con `fetch`.

### Reglas críticas para los tests:
- Corren sobre la base temporal (aislada de `data/finanzas.db`).
- **No usan la red:** todas las altas de prueba van con `enrich: false` y sin `provider_symbol`.
- Cada test limpia lo que crea (`DELETE` de IDs creados en un bloque `finally`), porque los archivos de tests corren en paralelo.

### Casos de prueba obligatorios (en inglés):
1. **Categories:**
   - Crear `'Tecnología'` $\rightarrow$ 201.
   - Crear `'tecnología'` (duplicada case-insensitive) $\rightarrow$ 409.
   - Crear con color inválido `'verde'` $\rightarrow$ 400.
   - Renombrar categoría $\rightarrow$ 200.
   - Borrar categoría asignada a un activo $\rightarrow$ 200 y el activo queda con `category: null`.
2. **Manual Asset Creation:**
   - `POST /assets` `{ ticker: 'zzt1', asset_class: 'stock', name: 'Test Uno', enrich: false }` $\rightarrow$ 201, listing con `ticker: 'ZZT1'`, `is_primary: 1`.
   - Repetir ticker $\rightarrow$ 409.
   - Sin `asset_class` $\rightarrow$ 400.
   - Moneda no soportada (`EUR`) $\rightarrow$ 400.
   - ISIN con dígito verificador inválido $\rightarrow$ 400.
3. **ISIN Grouping:**
   - Alta de `ZZT2` con ISIN `US0378331005`.
   - Alta de `ZZT2X` en `exchange: 'MX'` con el mismo ISIN $\rightarrow$ 201, mismo `id` de activo, 2 listings y warning indicando que se agrupó.
4. **Delete Listing:**
   - Borrar la única cotización de un activo $\rightarrow$ 409.
   - Borrar la cotización primaria cuando hay dos $\rightarrow$ 200 y la otra pasa a `is_primary: 1`.
5. **Update Asset:**
   - `PUT /assets/:id` con `my_call: 'HOLD_ROTATE'` $\rightarrow$ `my_call_updated_at` actualizado con timestamp.
   - `my_call: 'INVALIDO'` $\rightarrow$ 400.
6. **Filtering:**
   - `GET /assets?q=zzt` busca por ticker.
   - `?category_id=none` filtra sin categoría.
   - `?asset_class=etf` no incluye `stock`.
7. **Watchlists:**
   - Crear lista `'Radar test'` $\rightarrow$ 201; repetida $\rightarrow$ 409.
   - Asociar activo $\rightarrow$ 201; repetirlo en la misma lista $\rightarrow$ 409.
   - Consultar `GET /items?watchlist_id=<id>` $\rightarrow$ activo presente.
   - Quitar activo $\rightarrow$ 200.
   - Borrar watchlist $\rightarrow$ activo sigue existiendo en el catálogo.
8. **Search without Key:**
   - Borrando temporalmente `process.env.FINNHUB_API_KEY`, `GET /search?q=apple` $\rightarrow$ 200 con `data: []` y warning sobre la falta de clave. `GET /search?q=` $\rightarrow$ 400.
9. **Asset Cascade Delete:**
   - Borrar un activo $\rightarrow$ se desvincula de las watchlists (decrementa `item_count`).

---

## 4. Checks de verificación

```powershell
npm test
# Debe dar todo en verde, incluyendo los nuevos tests de cartera.test.js.
```

---

## 5. Commit
```bash
git add server/routes/cartera.test.js
git commit -m "test(cartera-c1): T8 tests HTTP de catálogo y watchlists"
```

---

## 6. Hand-off Prompt para T9
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T8 ya está finalizada y commiteada con `test(cartera-c1): T8 tests HTTP de catálogo y watchlists`.

Ahora implementá la tarea T9 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T9_api_frontend.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T10.
```

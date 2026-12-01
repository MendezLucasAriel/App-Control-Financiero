# C2 · Tarea T13: Actualizar `PROJECT_INDEX.md` y verificación final

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `docs(cartera-c2): actualizar PROJECT_INDEX`

---

## 1. Prerrequisitos
- [ ] Tarea T12 commiteada (`feat(cartera-c2): T12 datos de mercado y precio manual en AssetModal`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `PROJECT_INDEX.md` | MODIFICAR |

---

## 3. Instrucciones detalladas

### 3.1 Actualizar `PROJECT_INDEX.md`
En [`PROJECT_INDEX.md`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/PROJECT_INDEX.md):
1. **Árbol de archivos**:
   - Agregar `server/services/carteraFundamentals.js` (+ `carteraFundamentals.test.js`), `server/services/carteraRefresh.js`, `server/services/marketData/alphavantage.js`, `server/routes/carteraMarket.js` (+ `carteraMarket.test.js`).
2. **Sección 2 (Esquema de Base de Datos)**:
   - Documentar las 3 tablas nuevas: `cartera_prices`, `cartera_fundamentals` (con sus columnas de `overview`, `statements` y valuación DCF) y `cartera_api_calls` (aclarando que esta última queda fuera del backup).
3. **Sección 3 (Endpoints HTTP)**:
   - Documentar los 4 endpoints de `server/routes/carteraMarket.js` (`/api/cartera/market/refresh`, `/api/cartera/market/refresh/status`, `PUT /api/cartera/market/listings/:id/price`, `DELETE /api/cartera/market/listings/:id/price`).
   - En `GET /api/cartera/assets` y `GET /api/cartera/assets/:id`, documentar que cada activo incluye `price`, `manual_price` y `fundamentals` (con `valuation` calculada por el motor DCF/Múltiplos).
4. **Sección de Backup (`settings.js`)**:
   - Actualizar versión de backup a `version 1.7` e incluir `cartera_prices` y `cartera_fundamentals` en `PATRIMONIO_TABLES`.
5. **Reglas e invariantes**:
   - TTL de precios Finnhub: 15 min; rotación de fundamentales cada 7 días con presupuesto de 20 consultas/24 h a Alpha Vantage; estados contables solo cuando hay trimestre fiscal nuevo; ratios como fracción; upside, FCF yield y valuación DCF/Múltiplos calculados al leer.
   - Variable de entorno: `ALPHAVANTAGE_API_KEY`.
6. Actualizar la fecha de `"Última actualización"`.

---

## 4. Verificación obligatoria de cierre de Fase C2

Ejecutar en PowerShell 5.1:
```powershell
npm test
npm run build
npm --prefix client run lint
```

### Checklist de verificación manual (con backup previo `Copy-Item data\finanzas.db data\finanzas.pre-c2.db`)
- [ ] `npm test` → todo en verde. `npm run build` OK. `npm --prefix client run lint` sin errores nuevos.
- [ ] Con `FINNHUB_API_KEY` y `ALPHAVANTAGE_API_KEY` en `.env` y 2 o 3 activos en el catálogo (una acción de EE.UU. y un ETF): abrir **Cartera** → los precios aparecen con `"Finnhub, recién"`; volver a abrir antes de 15 minutos no vuelve a consultar Finnhub.
- [ ] La línea de estado muestra la rotación corriendo y luego el contador de Alpha Vantage (`≤ 20`).
- [ ] Al terminar la rotación, la acción muestra `PE fwd`, `ROIC`, `FCF yield` y su `Señal DCF` (`VJ: $...`), además de completar `sector`, `industry` y `description` si estaban vacíos.
- [ ] Precio manual: cargarlo desde el modal del activo, verificar que aparece `"Manual"` si es el más reciente y luego quitarlo.
- [ ] Ninguna petición del navegador sale a dominios externos (pestaña Network).
- [ ] `GET /api/settings/backup` devuelve `version: '1.7'`.

---

## 5. Commit final de la fase
```powershell
git add PROJECT_INDEX.md
git commit -m "docs(cartera-c2): actualizar PROJECT_INDEX"
```

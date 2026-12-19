# C3B · Tarea T8: Actualización de `PROJECT_INDEX.md` y Flujo de Trabajo

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `docs(cartera-c3b): T8 actualizar PROJECT_INDEX y flujo de trabajo`

---

## 1. Prerrequisitos

- [x] Todas las tareas previas (T1 a T7) implementadas, probadas y auditadas.

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `PROJECT_INDEX.md` | MODIFICAR | Registrar Data Lake, nuevos conectores, cola de consultas, tabla de ratios y endpoints |
| `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md` | MODIFICAR | Incorporar la fase C3B en la tabla cronológica de fases de Cartera |

---

## 3. Instrucciones detalladas

### 3.1 `PROJECT_INDEX.md`
1. **Base de Datos y Almacén**:
   - Documentar `server/marketDb.js` y `data/market_fundamentals.db` (`raw_api_responses` y `cartera_api_queue`).
   - Documentar tabla `cartera_cedear_ratios` en `server/db.js`.
2. **Servicios**:
   - Registrar `server/services/marketData/binance.js` y `server/services/marketData/yahooFinance.js`.
   - Registrar `server/services/cedearValuation.js` y `server/services/carteraQueue.js`.
3. **Rutas y Frontend**:
   - Actualizar `server/routes/carteraMarket.js` con `POST /assets/:id/deep-dive` y `GET /queue/status`.
   - Documentar botón de investigación exhaustiva y paridad de CEDEARs en `AssetModal.jsx`, y banner en `CarteraView.jsx`.

### 3.2 `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- Insertar la fila de la fase `C3B` en la tabla maestra de fases entre C3 y C4 con su rama `feat/cartera-c3b-mercados`.

---

## 4. Verificación

- `npm test` en verde.
- `npm run build` sin errores.
- `npm --prefix client run lint` sin advertencias nuevas.

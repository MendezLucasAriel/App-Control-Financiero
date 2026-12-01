# C3B · Tarea T10: Soporte de Perfiles Cualitativos Multi-Fuente (Yahoo Finance, Alpha Vantage y Manual)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Estado:** Implementado y verificado

---

## 1. Contexto y Objetivos

1. **Soporte Multi-Fuente de Perfiles Cualitativos**:
   - Permitir almacenar y diferenciar descripciones corporativas obtenidas de **Yahoo Finance** (`description_yahoo`), **Alpha Vantage** (`description_alphavantage`) y la **Descripción Manual / Personalizada** (`description`).
   - Proveer coexistencia ordenada para que el usuario pueda comparar fuentes y sintetizar sus propias notas sin que actualizaciones automáticas sobreescriban su análisis personal.

2. **Base de Datos y Migración Idempotente**:
   - Incorporar columnas `description_yahoo` y `description_alphavantage` en `cartera_assets` mediante `addColumnIfMissing`.
   - Incorporar `description` en `cartera_fundamentals` con `addColumnIfMissing`.
   - Migración automática al arrancar: si `description_yahoo` es NULL y `description` tiene contenido previo, copiarlo a `description_yahoo`. Si existen descripciones de Alpha Vantage en `cartera_fundamentals`, sincronizarlas a `description_alphavantage`.

3. **Enriquecimiento en Alta y Deep Dive**:
   - En `POST /api/cartera/assets`: invocar `getYahooAssetProfile(ticker)` para inicializar `description_yahoo`, sector e industria, y cargar `description` si el usuario no especificó una manual.
   - En `PUT /api/cartera/assets/:id`: admitir actualización de `description`, `description_yahoo` y `description_alphavantage`.
   - En `POST /api/cartera/market/assets/:id/deep-dive`: persistir `description_yahoo`, sincronizar `description_alphavantage` desde `cartera_fundamentals`, y actualizar sector/industria.
   - En `saveOverview` (`carteraRefresh.js`): sincronizar `description_alphavantage` al procesar un overview de Alpha Vantage.

4. **Backfill Inicial y Endpoint Dedicado**:
   - Función `backfillYahooAssetProfiles()` ejecutada de fondo en el arranque (`server/index.js`) para activos activos con `description_yahoo IS NULL`.
   - Endpoint `POST /api/cartera/market/backfill-profiles` para invocación o verificación bajo demanda.

5. **Experiencia de Usuario en Frontend (`AssetModal.jsx`)**:
   - En la pestaña "Perfil": tarjetas dedicadas para **Yahoo Finance** (con badge y botón "Copiar a descripción manual"), **Alpha Vantage** (desplegable con badge y botón de copia), y **Descripción manual / personalizada** (textarea editable).
   - Actualización reactiva tras ejecutar "Investigación exhaustiva" (`handleDeepDive`).

---

## 2. Archivos Modificados y Creados

| Archivo | Acción | Descripción |
|---|---|---|
| `server/db.js` | MODIFICAR | `description_yahoo` y `description_alphavantage` en `cartera_assets`; `description` en `cartera_fundamentals`; migraciones idempotentes de backfill histórico en `initDatabase()`. |
| `server/routes/carteraCatalog.js` | MODIFICAR | Invocación de `getYahooAssetProfile` en `POST /assets`; soporte de campos multi-fuente en `PUT /assets/:id`. |
| `server/routes/carteraMarket.js` | MODIFICAR | Guardado de `description_yahoo` y sincronización de `description_alphavantage` en `deep-dive`; endpoint `POST /backfill-profiles`. |
| `server/services/carteraRefresh.js` | MODIFICAR | Actualización de `description_alphavantage` en `saveOverview` cuando la fuente es `alphavantage`; exportación de `backfillYahooAssetProfiles()`. |
| `server/services/carteraFundamentals.js` | MODIFICAR | Inclusión de `description` en `OVERVIEW_COLUMNS`. |
| `server/index.js` | MODIFICAR | Disparo en segundo plano de `backfillYahooAssetProfiles()` tras levantar el servidor. |
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR | Pestaña "Perfil" reestructurada en tarjetas multi-fuente (Yahoo, Alpha Vantage colapsable, Manual editable), botones con acción copiar y actualización reactiva. |
| `server/routes/carteraCatalog.test.js` | MODIFICAR | Test para `POST /assets` con enriquecimiento de Yahoo y `PUT /assets/:id` con actualización de fuentes. |
| `server/routes/carteraMarket.test.js` | MODIFICAR | Verificación de persistencia de `description_yahoo`, sincronización de `description_alphavantage` y llamada al endpoint `POST /backfill-profiles`. |
| `docs/plan-cartera/C3B_mercados_adicionales_crypto_etf_cedear/T10_perfiles_multi_fuente_yahoo_alphavantage.md` | CREAR | Documentación integral de la tarea T10. |
| `PROJECT_INDEX.md` | MODIFICAR | Actualización del índice del proyecto con los nuevos endpoints y soporte multi-fuente. |

---

## 3. Criterios de Aceptación y Verificación

- [x] Columnas `description_yahoo` y `description_alphavantage` presentes y evolucionadas con `addColumnIfMissing`.
- [x] Migración idempotente en `server/db.js` ejecutada correctamente.
- [x] `POST /api/cartera/assets` precarga perfil cualitativo de Yahoo Finance.
- [x] `PUT /api/cartera/assets/:id` permite actualizar `description`, `description_yahoo` y `description_alphavantage`.
- [x] `POST /api/cartera/market/assets/:id/deep-dive` sincroniza tanto Yahoo como Alpha Vantage.
- [x] `saveOverview` actualiza `description_alphavantage` de forma transparente.
- [x] Backfill inicial ejecutado al iniciar el servidor y vía endpoint `POST /api/cartera/market/backfill-profiles`.
- [x] Interfaz de usuario con badges de fuentes, acciones de copia a descripción manual y sección desplegable de Alpha Vantage.
- [x] `npm --prefix client run lint` en 0 errores y warnings atendidos.
- [x] `npm run build` en verde.
- [x] Tests unitarios y de rutas pasando al 100%.

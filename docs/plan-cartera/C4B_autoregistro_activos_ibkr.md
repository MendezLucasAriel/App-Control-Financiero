# C4B · Auto-registro de Activos y Cotizaciones desde IBKR

**Branch:** `feat/cartera-c4-ibkr` (o `feat/cartera-c4b-autoregistro`)  
**Tamaño:** S  
**Objetivo:** Permitir el registro 100% automático de activos en el catálogo (`cartera_assets`) y sus cotizaciones asociadas (`cartera_listings`) al importar el Activity Flex Query CSV de Interactive Brokers, aprovechando que el archivo ya provee `Conid`, `ISIN`, `FIGI`, `ListingExchange`, `CurrencyPrimary`, `Description` y `Symbol`, asignando como plataforma preferida (`default_account_id`) la cuenta broker destino seleccionada en el importador.

---

## 1. Contexto y Justificación

En la fase C4 se implementó el importador transaccional en dos pasos (preview y confirmación), deduplicación por `external_id` (vía `IBExecID` nativo o fallback SHA-256) y vinculación jerárquica con el catálogo.
Sin embargo, cuando el usuario importa un extracto de IBKR que contiene activos aún no registrados en el catálogo local, las operaciones quedaban en estado `unmapped` ("Sin activo"), exigiendo abrir manualmente el buscador y dar de alta cada activo uno por uno.

Dado que el export real de IBKR Flex Query (`EXECUTION` / `STK`) ya incluye:
1. `Conid`: ID de contrato único de IBKR (`ibkr_conid`).
2. `ISIN`: Código estándar internacional de activo.
3. `FIGI`: Identificador global (`share_class_figi` y `listings.figi`).
4. `ListingExchange`: Bolsa primaria de cotización (`exchange`).
5. `CurrencyPrimary`: Divisa de cotización (`currency`).
6. `Description`: Nombre del activo / empresa (`name`).
7. `Symbol`: Ticker del activo (`ticker`).

El sistema tiene información suficiente para **auto-registrar los activos y cotizaciones de forma transparente e instantánea**, eliminando toda fricción en la importación.

---

## 2. Decisiones Técnicas y Reglas de Negocio

1. **Plataforma Preferida Automática:**
   - La cotización creada en `cartera_listings` se guarda con `default_account_id = targetAccountId` (la cuenta local de tipo broker/exchange asignada en el mapeo de cuentas del paso 2 del modal).
2. **Detección Heurística de `asset_class`:**
   - Si `AssetClass === 'STK'` en IBKR:
     - Se clasifica como `'etf'` si `Description` o `Symbol` contienen términos identificatorios comunes (`"ETF"`, `"ISHARES"`, `"VANGUARD"`, `"INVESCO"`, `"SPDR"`, `"UCITS"`, `"INDEX"`).
     - Se clasifica como `'stock'` en caso contrario.
     - El usuario puede editar la clase posteriormente desde el Catálogo si lo desea.
3. **Idempotencia y Reutilización:**
   - Si un activo ya existe por `ISIN` o `FIGI` pero no tiene el listing en esa bolsa/divisa, se crea el listing vinculado al `asset_id` existente.
   - Si el listing ya existe (mismo `ticker` y `exchange`), se asocia y se actualiza su `ibkr_conid` si estaba ausente.
   - Si el activo no existe, se inserta en `cartera_assets` y su cotización primaria en `cartera_listings` dentro de `withTransaction`.
4. **Transaccionalidad Síncrona y Rollback:**
   - El auto-registro de activos y la inserción de operaciones en `cartera_trades` ocurren dentro del mismo bloque `withTransaction(() => { ... })`. Si el replay de posiciones falla por sobreventa o inconsistencia, ni las operaciones ni los activos residuales quedan en la base de datos.
5. **Experiencia de Usuario en el Modal:**
   - El Preview informa cuantitativamente cuántos activos nuevos serán registrados automáticamente.
   - Todas las operaciones válidas se clasifican como importables directamente.
   - El botón de confirmación indica claramente el impacto: *«Importar {N} operaciones (y registrar {M} activos)»*.

---

## 3. Archivos Permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `docs/plan-cartera/C4B_autoregistro_activos_ibkr.md` | CREAR | Especificación maestra de la fase |
| `docs/plan-cartera/C4B_autoregistro_activos_ibkr/plan_tasks.md` | CREAR | Cola de tareas atómicas para el flujo `/atomic` |
| `docs/plan-cartera/C4B_autoregistro_activos_ibkr/00_CONTEXTO_FASE.md` | CREAR | Contexto sintético para subagentes |
| `server/services/ibkrFlex.js` | MODIFICAR | Parser: soporte de columna `FIGI` y propagación de metadata |
| `server/services/ibkrFlex.test.js` | MODIFICAR | Tests unitarios del parser con campo FIGI y heurística de ETF |
| `server/services/carteraImport.js` | MODIFICAR | Lógica de auto-registro en preview y confirmación dentro de `withTransaction` |
| `server/routes/carteraImport.test.js` | MODIFICAR | Tests de integración HTTP validando auto-creación de activos y `default_account_id` |
| `client/src/components/cartera/modals/IbkrImportModal.jsx` | MODIFICAR | UI: resumen visual de activos a auto-crear y confirmación directa |
| `PROJECT_INDEX.md` | MODIFICAR | Documentar capacidad de auto-alta en catálogo y actualización de versión |

---

## 4. Tareas Atómicas Planificadas

1. **`T1` (Baja / `flash`):** Extensión del parser `ibkrFlex.js` para capturar `FIGI`, alias de bolsa y heurística de clase de activo (`stock`/`etf`), con pruebas unitarias en `ibkrFlex.test.js`.
2. **`T2` (Media / `pro`):** Servicio `carteraImport.js`: función `autoRegisterAssetFromIbkr` dentro de `withTransaction`, asignación de `default_account_id`, integración en `preview` y `confirm`, con pruebas en `carteraImport.test.js`.
3. **`T3` (Baja / `flash`):** Actualización de UI en `IbkrImportModal.jsx` (chips de activos a crear, botón de importación directa), actualización de `PROJECT_INDEX.md` y verificación de suite oficial completa (`auditor_final`).

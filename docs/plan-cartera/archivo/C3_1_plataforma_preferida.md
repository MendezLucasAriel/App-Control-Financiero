# C3.1 / C3.2 · Plataforma preferida por cotización, selector en alta y limpieza de cuentas

**Branch:** `feat/cartera-c3-trades`  
**Tamaño:** S  
**Estado:** Implementado, testeado y verificado (2026-10-18)  
**Objetivo:** Permitir asociar una cuenta broker o exchange habitual a nivel cotización (`cartera_listings.default_account_id`) para preseleccionarla automáticamente al registrar operaciones y agilizar la carga manual, manteniendo un comportamiento 100% no bloqueante con auto-desbloqueo a "Libre" (Opción A) si se opera en otra cuenta, y corrigiendo la visualización de cuentas multimoneda en la interfaz.

---

## 1. Contexto y Justificación

Al operar activos en Cartera, los usuarios suelen tener plataformas fijas o habituales para ciertos instrumentos (por ejemplo, operar acciones estadounidenses en IBKR y CEDEARs o bonos locales en un broker argentino como ARQ o Balanz). 

Sin una plataforma predeterminada, cada vez que se abría el modal de nueva operación (`TradeModal.jsx`), el usuario debía buscar y seleccionar la cuenta manualmente, aun cuando el activo siempre se utilizara en la misma plataforma.

Adicionalmente, se detectó que en los selectores de cuentas de `TradeModal.jsx` y `AssetModal.jsx` figuraba una concatenación del tipo `${account.name} (${account.currency})`, lo cual producía textos erróneos como `IBKR (undefined)` o `IBKR ()` debido a que en esta aplicación la tabla `accounts` es multimoneda (no contiene columna `currency`).

---

## 2. Decisiones de Diseño y Reglas de Negocio

1. **Asignación a Nivel Cotización (`cartera_listings`)**:
   - Un activo general (`cartera_assets`) puede cotizar en múltiples bolsas o monedas (ej. MELI en NASDAQ vía IBKR vs MELI en BYMA vía broker local).
   - Por ende, la vinculación a una plataforma preferida vive en cada cotización individual (`cartera_listings.default_account_id`), como clave foránea opcional a `accounts(id)` con `ON DELETE SET NULL`.

2. **Preselección No Bloqueante en Interfaz**:
   - Al abrir `TradeModal.jsx` o al alternar entre cotizaciones de un activo, el formulario auto-selecciona la cuenta indicada en `default_account_id`.
   - El usuario conserva total libertad para cambiar la cuenta desplegable a cualquier otro broker o exchange antes de guardar.

3. **Auto-desbloqueo a "Libre" al Operar en Otra Cuenta (Opción A)**:
   - Si un activo tenía asignada una plataforma preferida (ej. `IBKR`) y el usuario registra una operación en otra cuenta (ej. `ARQ`), o si un importador automático en Fase C4 ingresa un trade en una cuenta distinta:
     - La operación se procesa y guarda normalmente (no se bloquea).
     - De manera transparente y atómica (dentro de la misma transacción en `server/routes/carteraTrades.js`), el campo `default_account_id` de esa cotización se actualiza a `NULL` (pasa a estado "Libre").
     - Racional: si un activo se opera en más de una cuenta, deja de tener exclusividad y se desvincula para no inducir a error en futuras compras.

4. **Configuración en Alta de Activo (`AssetSearchModal.jsx`)**:
   - En el Paso 2 (formulario de confirmación de alta en el Catálogo), se incorpora el campo opcional **«Plataforma preferida (opcional)»**.
   - Lista dinámicamente las cuentas activas de tipo `broker` y `exchange`, además de la opción por defecto `Libre (cualquiera)`.
   - Permite definir la plataforma en el mismo momento de incorporar el activo, sin obligar a editarlo a posteriori.

5. **Edición en Catálogo (`AssetModal.jsx`)**:
   - Dentro de la sección Cotizaciones de la ficha de activo, cada cotización cuenta con un selector de plataforma con guardado reactivo vía `PUT /api/cartera/listings/:id`.

6. **Depuración de Etiquetas de Cuentas Multimoneda**:
   - Se eliminó cualquier referencia a `${account.currency}` en las opciones de cuentas de Cartera, mostrando limpiamente `account.name` (ej. `IBKR`, `Binance`, `ARQ`).

---

## 3. Modelo de Datos y Esquema

Modificaciones aplicadas en `server/db.js` mediante la función idempotente `addColumnIfMissing`:

```sql
-- Columna de plataforma preferida por cotización
ALTER TABLE cartera_listings ADD COLUMN default_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;

-- Índice para optimizar consultas de listings por cuenta
CREATE INDEX IF NOT EXISTS idx_cartera_listings_default_account ON cartera_listings(default_account_id);
```

---

## 4. Contratos de API y Endpoints

### 4.1 `PUT /api/cartera/listings/:id` (Nuevo)
- **Propósito**: Modificar atributos de una cotización existente (actualmente `default_account_id`).
- **Body**: `{ "default_account_id": 3 | null }`
- **Validaciones**:
  - `404 Not Found`: Si la cotización con `:id` no existe.
  - `400 Bad Request`: Si la cuenta no existe en `accounts`, `is_active !== 1` o `type` no pertenece a `['broker', 'exchange']`.
- **Respuesta (200)**: `{ "success": true, "data": { ...listingActualizado } }`

### 4.2 `POST /api/cartera/assets` (Modificado)
- **Soporte agregado**: Acepta `default_account_id` en la raíz del body o dentro de `initial_listing.default_account_id`.
- **Validación**: Verifica que sea un entero válido de una cuenta broker/exchange activa.
- **Inserción**: Graba `default_account_id` directamente en la creación de la cotización en `cartera_listings`.

### 4.3 `POST /api/cartera/trades` (Modificado)
- **Lógica de auto-desbloqueo**:
  ```js
  if (listing.default_account_id && Number(listing.default_account_id) !== Number(account_id)) {
    db.prepare('UPDATE cartera_listings SET default_account_id = NULL WHERE id = ?').run(listing_id);
  }
  ```

---

## 5. Tareas Atómicas Ejecutadas

### Fase C3.1 — Plataforma preferida por cotización y auto-desbloqueo
| ID | Tarea | Archivos Modificados | Commit |
| :--- | :--- | :--- | :--- |
| `T10.1` | Columna `default_account_id` e índice en `cartera_listings` | `server/db.js` | `39a1d43` |
| `T10.2` | Proyección en `carteraQueries.js` y endpoint `PUT /api/cartera/listings/:id` | `server/services/carteraQueries.js`, `server/routes/carteraCatalog.js` | `004df16` |
| `T10.3` | Tests unitarios y de integración para `PUT /listings/:id` | `server/routes/carteraCatalog.test.js` | `c9c8f35` |
| `T10.4` | Auto-desbloqueo a `NULL` al operar en cuenta distinta y test de trade | `server/routes/carteraTrades.js`, `server/routes/carteraTrades.test.js` | `0e1ad37` |
| `T10.5` | Helper `updateCarteraListing` en API y selector en `AssetModal.jsx` | `client/src/services/api.js`, `client/src/components/cartera/modals/AssetModal.jsx` | `1acb171` |
| `T10.6` | Preselección no bloqueante de plataforma habitual en `TradeModal.jsx` | `client/src/components/cartera/modals/TradeModal.jsx` | `8249d55` |
| `T10.7` | Actualización de `PROJECT_INDEX.md` con C3.1 | `PROJECT_INDEX.md` | `67a1039` |

### Fase C3.2 — Asignación en alta y limpieza de etiquetas
| ID | Tarea | Archivos Modificados | Commit |
| :--- | :--- | :--- | :--- |
| `T11.1` | Soporte de `default_account_id` en `POST /api/cartera/assets` y validaciones | `server/routes/carteraCatalog.js`, `server/routes/carteraCatalog.test.js` | `b7102d6` |
| `T11.2` | Selector en Paso 2 de `AssetSearchModal.jsx` y limpieza de etiquetas `(undefined)` | `client/src/components/cartera/modals/AssetSearchModal.jsx`, `TradeModal.jsx`, `AssetModal.jsx` | `d31c1fb` |
| `T11.3` | Actualización de `PROJECT_INDEX.md` con C3.2 | `PROJECT_INDEX.md` | `d9b9a89` |

---

## 6. Verificación y Calidad

- **Tests Automatizados (`npm test`)**: 243 tests pasando (0 fallos).
- **Compilación Frontend (`npm run build`)**: Vite/Rolldown exitoso en ~700ms.
- **Linter Frontend (`npm --prefix client run lint`)**: Oxlint con 0 errores.
- **Transacciones SQLite**: Operaciones de inserción y auto-desbloqueo ejecutadas dentro de `withTransaction` de forma 100% síncrona.

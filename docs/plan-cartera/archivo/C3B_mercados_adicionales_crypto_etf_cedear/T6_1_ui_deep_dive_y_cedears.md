# C3B · Tarea T6.1: Investigación Exhaustiva y Ratios de CEDEAR en `AssetModal.jsx` (`client/src/services/api.js`, `client/src/components/cartera/modals/AssetModal.jsx`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `feat(cartera-c3b): T6.1 investigacion exhaustiva y ratios de cedear en asset modal`

---

## 1. Prerrequisitos

- [x] Endpoints backend de Deep Dive y cola operativos (T5.2).
- [x] Íconos lucide permitidos en `AGENTS.md`.

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `client/src/services/api.js` | MODIFICAR | Métodos `requestAssetDeepDive` y `fetchCarteraQueueStatus` |
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR | Botón de Deep Dive, paridad de CEDEAR, descripción de negocio y badge de balances encolados |

---

## 3. Instrucciones detalladas

### 3.1 `client/src/services/api.js`
1. Exponer `requestAssetDeepDive(id)`:
   - `fetchJson('/api/cartera/market/assets/' + id + '/deep-dive', { method: 'POST' })`
2. Exponer `fetchCarteraQueueStatus()`:
   - `fetchJson('/api/cartera/market/queue/status')`

### 3.2 `client/src/components/cartera/modals/AssetModal.jsx`
1. **Botón "Investigación Exhaustiva"**:
   - Agregar en la barra de acciones superiores del modal.
   - Estado de carga con spinner durante la petición.
   - Al completarse, refrescar la información del activo y sus fundamentales.
2. **Pestaña de Perfil / Descripción**:
   - Renderizar el resumen cualitativo de negocio (`longBusinessSummary` / `description`) si está disponible.
3. **Sección CEDEAR (Paridad & Spread)**:
   - Si el activo posee ratio de conversión asociado, mostrar:
     - Ratio oficial (ej. `10:1`)
     - Precio teórico en ARS
     - Dólar implícito del CEDEAR
     - Spread porcentual frente al CCL oficial
4. **Badge de Cola Diferida**:
   - Si los balances están pendientes en la cola por cupo alcanzado, mostrar badge en ámbar: *"Balances encolados (cupo diario alcanzado). Se calculará automáticamente mañana"*.

---

## 4. Verificación

- `npm run build` sin errores de compilación.
- `npm --prefix client run lint` sin advertencias nuevas.

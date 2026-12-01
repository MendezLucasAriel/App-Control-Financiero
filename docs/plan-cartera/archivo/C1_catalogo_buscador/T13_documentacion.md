# C1 · Tarea T13: Documentación (`PROJECT_INDEX.md`) y Cierre de Fase

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `docs(cartera-c1): actualizar PROJECT_INDEX`

---

## 1. Prerrequisitos
- [ ] Tarea T12 commiteada (`feat(cartera-c1): T12 vista Watchlists`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `PROJECT_INDEX.md` | MODIFICAR únicamente |

---

## 3. Instrucciones detalladas

Actualizar [`PROJECT_INDEX.md`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/PROJECT_INDEX.md) reflejando los nuevos componentes, servicios y tablas de Cartera:

1. **Árbol de arquitectura:**
   - En `server/routes/`: documentar `carteraCatalog.js`, `carteraWatchlists.js` y `cartera.test.js`.
   - En `server/services/`: documentar `carteraCatalog.js` (+ test), `carteraQueries.js`, y la carpeta `marketData/` (`providerError.js`, `finnhub.js`, `openfigi.js`, `marketData.test.js`).
   - En `client/src/components/`: documentar la carpeta `cartera/` (`CarteraView.jsx`, `CatalogView.jsx`, `WatchlistsView.jsx`, `labels.js` y subcarpeta `modals/` con sus 4 modales).
2. **Sección 2 (Base de datos):**
   - Documentar las 5 tablas nuevas: `cartera_categories`, `cartera_assets`, `cartera_listings`, `cartera_watchlists`, `cartera_watchlist_items`.
   - Aclarar la **Decisión D5**: la columna `currency` en `cartera_listings` se valida en código y no lleva `CHECK` estático.
3. **Sección 3 (Endpoints):**
   - Agregar la subsección de Cartera documentando las rutas de `/api/cartera/categories`, `/api/cartera/search`, `/api/cartera/assets`, `/api/cartera/listings/:id` y `/api/cartera/watchlists`.
4. **Sección 3.G (Backup & Restore):**
   - Documentar backup `version: '1.6'` con las 5 tablas de Cartera incorporadas en `PATRIMONIO_TABLES`.
5. **Sección 4.A (Frontend - Vistas):**
   - Documentar la pestaña `'cartera'` (disponible en perfil Pro).
6. **Nota de privacidad:**
   - Detallar que las llamadas a `finnhub.io` y `api.openfigi.com` se realizan exclusivamente desde el backend enviando únicamente tickers o textos de búsqueda (sin exponer saldos ni cuentas).
7. **Fecha:** Actualizar "Última actualización".

---

## 4. Verificación completa de la fase C1

```powershell
# 1. Tests unitarios e integración:
npm test

# 2. Build de producción:
npm run build

# 3. Lint:
npm --prefix client run lint

# 4. Estado de Git:
git status
```

### Checklist manual de verificación:
- [ ] Búsqueda y alta de activos: buscar un ticker (ej. "apple" o "SPY") $\rightarrow$ autocompleta metadata y lo registra en el catálogo.
- [ ] Búsqueda por ISIN: registrar un activo buscando por ISIN.
- [ ] Registro manual: registrar un activo a mano sin usar la API externa.
- [ ] Categorías: crear, editar color/nombre, filtrar por categoría y eliminar.
- [ ] Edición de activo: modificar tesis, asignar call (`BUY`, `HOLD`, `HOLD → ROTAR`, `SELL`) y verificar que se visualiza con su color respectivo.
- [ ] Watchlists: crear listas, agregar activos, editar notas de activos y borrar listas.
- [ ] Backup: `GET /api/settings/backup` exporta `version: '1.6'` con las tablas `cartera_*`.
- [ ] En la consola Network del navegador, **ninguna** llamada sale hacia dominios externos directamente.

---

## 5. Commit
```bash
git add PROJECT_INDEX.md
git commit -m "docs(cartera-c1): actualizar PROJECT_INDEX"
```

---

## 6. Reporte Final de C1 para el usuario
*(El implementador debe responder con esta plantilla completa):*

```markdown
## Reporte final – Fase C1 (Catálogo y Watchlists)
**Branch:** feat/cartera-c1-catalogo
**Commits:**
(salida de `git log --oneline feat/cartera_de_inversiones_v2..HEAD`)

### Tareas completadas
- [x] T1 Spike de proveedores (Finnhub + OpenFIGI)
- [x] T2 Tablas en db.js y backup v1.6
- [x] T3 Lógica pura del catálogo
- [x] T4 Clientes de Finnhub y OpenFIGI
- [x] T5 Consultas del catálogo en carteraQueries.js
- [x] T6 Endpoints del catálogo y buscador
- [x] T7 Endpoints de watchlists y registro en index.js
- [x] T8 Tests HTTP de catálogo y watchlists
- [x] T9 Funciones de API del frontend
- [x] T10 Pestaña Cartera, etiquetas y contenedor base
- [x] T11 Vista Catálogo y modales
- [x] T12 Vista Watchlists y modales
- [x] T13 Actualizar PROJECT_INDEX

### Checks
- npm test: PASS
- npm run build: PASS
- npm --prefix client run lint: PASS
- Verificación manual: OK

### Desvíos del plan
Ninguno.

### Siguiente paso
La fase C1 está lista para revisión y PR hacia `feat/cartera_de_inversiones_v2`.
```

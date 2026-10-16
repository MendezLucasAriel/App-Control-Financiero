# C1 · Catálogo de activos, buscador y watchlists — Overview de Fase

> **Módulo:** Cartera (Fase C1)  
> **Rama base:** `feat/cartera_de_inversiones_v2`  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Plan base de referencia:** [`docs/plan-cartera/C1_catalogo_buscador.md`](../C1_catalogo_buscador.md)  
> **Reglas generales:** [`docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`](../00_FLUJO_DE_TRABAJO.md)

---

## 1. Objetivo de la fase

Crear la pestaña **Cartera** con dos vistas principales:
1. **Catálogo**: La lista central de activos registrados, con categorías editables, búsqueda y filtros. Se registran mediante un **buscador integrado** (Finnhub + OpenFIGI) o a mano. Cada activo guarda también el **call propio** (`BUY` / `HOLD` / `HOLD → ROTAR` / `SELL`) y su **tesis** en texto libre.
2. **Watchlists**: Varias listas ("Considerables", "En el radar", etc.) armadas con activos del catálogo, visualizables de forma individual o todas juntas.

### Fuera de alcance en esta fase (NO hacer acá)
Precios en tiempo real, métricas fundamentales automáticas (C2), trades y cálculo de posiciones (C3), importador IBKR (C4), calls sugeridos por Gemini (C5), resumen con tabla de posiciones consolidadas (C6), calendario (C7).

---

## 2. Prerrequisitos de la fase (verificar antes de T1)

- [ ] Fase C0 mergeada en `feat/cartera_de_inversiones_v2`: existen `server/services/fx.js`, `server/services/accountQueries.js`, `server/services/assetValuation.js`, `server/scripts/run-tests.js`, `client/src/components/common/ui.jsx` y `client/src/components/accounts/`.
- [ ] `npm test` corre sobre base temporal (`package.json` $\rightarrow$ `"test": "node server/scripts/run-tests.js"`).
- [ ] No existe ninguna tabla `cartera_*` en `server/db.js` ni la carpeta `client/src/components/cartera/`.
- [ ] API Key gratuita de Finnhub en `.env` (`FINNHUB_API_KEY=...`).
- [ ] Rama actual: `feat/cartera-c1-catalogo` creada desde `feat/cartera_de_inversiones_v2`.

---

## 3. Secuencia de tareas

| Tarea | Archivo | Descripción | Commit |
|:---:|---|---|---|
| **T1** | [`T1_spike_proveedores.md`](./T1_spike_proveedores.md) | Spike de proveedores (Finnhub + OpenFIGI) | `docs(cartera-c1): T1 resultado del spike de Finnhub y OpenFIGI` |
| **T2** | [`T2_tablas_db_y_backup.md`](./T2_tablas_db_y_backup.md) | Tablas `cartera_*` en `db.js` y backup v1.6 | `feat(cartera-c1): T2 tablas de catálogo y watchlists` |
| **T3** | [`T3_logica_catalogo.md`](./T3_logica_catalogo.md) | Lógica pura del catálogo (`carteraCatalog.js`) | `feat(cartera-c1): T3 lógica pura del catálogo` |
| **T4** | [`T4_clientes_finnhub_openfigi.md`](./T4_clientes_finnhub_openfigi.md) | Clientes de mercado en `server/services/marketData/` | `feat(cartera-c1): T4 clientes de Finnhub y OpenFIGI` |
| **T5** | [`T5_consultas_cartera_queries.md`](./T5_consultas_cartera_queries.md) | Consultas SQL en `carteraQueries.js` | `feat(cartera-c1): T5 consultas del catálogo` |
| **T6** | [`T6_router_catalogo.md`](./T6_router_catalogo.md) | Endpoints de catálogo y buscador (`carteraCatalog.js`) | `feat(cartera-c1): T6 endpoints del catálogo y buscador` |
| **T7** | [`T7_router_watchlists.md`](./T7_router_watchlists.md) | Endpoints de watchlists y registro en `index.js` | `feat(cartera-c1): T7 endpoints de watchlists` |
| **T8** | [`T8_tests_http.md`](./T8_tests_http.md) | Tests HTTP completos (`cartera.test.js`) | `test(cartera-c1): T8 tests HTTP de catálogo y watchlists` |
| **T9** | [`T9_api_frontend.md`](./T9_api_frontend.md) | Métodos fetch en `client/src/services/api.js` | `feat(cartera-c1): T9 funciones de API del frontend` |
| **T10** | [`T10_pestana_y_etiquetas.md`](./T10_pestana_y_etiquetas.md) | Pestaña Cartera, `labels.js` y contenedor base | `feat(cartera-c1): T10 pestaña Cartera` |
| **T11** | [`T11_vista_catalogo_modales.md`](./T11_vista_catalogo_modales.md) | Vista Catálogo y modales (búsqueda, alta, edición, categorías) | `feat(cartera-c1): T11 vista Catálogo y modales` |
| **T12** | [`T12_vista_watchlists.md`](./T12_vista_watchlists.md) | Vista Watchlists y sus modales asociados | `feat(cartera-c1): T12 vista Watchlists` |
| **T13** | [`T13_documentacion.md`](./T13_documentacion.md) | Actualizar `PROJECT_INDEX.md` y verificación final | `docs(cartera-c1): actualizar PROJECT_INDEX` |

### Tareas de 2da pasada (Refinamiento de Búsqueda Global y Bolsas)

| Tarea | Archivo | Descripción | Commit |
|:---:|---|---|---|
| **T2.1** | [`T2.1-backend-busqueda-global-y-bolsas.md`](./T2.1-backend-busqueda-global-y-bolsas.md) | Búsqueda global Finnhub, normalización de bolsas y detección de ISIN | `feat(cartera-c1): T2.1 backend busqueda global y bolsas` |
| **T2.2** | [`T2.2-frontend-selector-bolsas-y-tickers.md`](./T2.2-frontend-selector-bolsas-y-tickers.md) | Badges de bolsa en búsqueda, ticker limpio y prellenado de ISIN | `feat(cartera-c1): T2.2 frontend selector bolsas y tickers` |

---

## 4. Regla obligatoria para cada implementador (Hand-off Prompt)

Al finalizar la tarea y presentar el reporte, cada implementador **debe redactar el prompt exacto listo para copiar y pegar al siguiente implementador**, indicando:
1. El archivo de la tarea siguiente (`docs/plan-cartera/C1_catalogo_buscador/T<n+1>_*.md`).
2. En qué commit quedó la rama.
3. Detalles relevantes o advertencias encontradas durante la ejecución.

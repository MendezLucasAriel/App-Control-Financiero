# C3 · Posiciones y operaciones — Overview de Fase

> **Módulo:** Cartera (Fase C3 + C3.1 + C3.2)  
> **Rama base:** `feat/cartera_de_inversiones_v2`  
> **Rama de trabajo:** `feat/cartera-c3-trades`  
> **Plan base de referencia:** [`docs/plan-cartera/C3_posiciones_trades.md`](../C3_posiciones_trades.md) y [`docs/plan-cartera/C3_1_plataforma_preferida.md`](../C3_1_plataforma_preferida.md)  
> **Reglas generales:** [`docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`](../00_FLUJO_DE_TRABAJO.md)

---

## 1. Objetivo de la fase

Registrar **compras y ventas** de activos del catálogo en una cuenta broker o exchange de Cuentas, y calcular las **posiciones** (cantidad, PPP, costo, valor de mercado, resultado realizado y no realizado) **sin guardarlas**, utilizando el replay de operaciones.

Cada operación impacta el saldo de la cuenta vinculada (`ref_type = 'trade'` en `account_movements`, D18):
- **Cartera** pasa a ser la fuente que informa el valor de inversiones al patrimonio neto en Cuentas (D2).
- El **módulo viejo** de inversiones queda en **solo lectura** para operaciones (D18).
- **Plataforma preferida (C3.1 y C3.2)**: Asignación habitual de cuenta broker/exchange a nivel cotización con preselección no bloqueante, selector en alta de activo y auto-desbloqueo a "Libre" (Opción A) si se opera en otra cuenta.

---

## 2. Prerrequisitos de la fase

- [x] Fase C2 mergeada: existen `cartera_prices`, `cartera_fundamentals`, `carteraRefresh.js` y `carteraMarket.js`.
- [x] Variable `FINANZAS_DB_PATH` activa para tests temporales (`server/scripts/run-tests.js`).
- [x] Rama de trabajo: `feat/cartera-c3-trades`.

---

## 3. Secuencia de Tareas Atómicas

| Tarea | Archivo de Especificación | Descripción | Commit |
|:---:|---|---|---|
| **T1** | [`T1_tablas_db_y_backup.md`](./T1_tablas_db_y_backup.md) | Tabla `cartera_trades`, índice y backup v1.8 | `feat(cartera-c3): T1 tabla de operaciones` |
| **T2** | [`T2_logica_posiciones.md`](./T2_logica_posiciones.md) | Mover replay a `positions.js`, desempate por hora y valuación | `feat(cartera-c3): T2.1 mover replay` / `feat(cartera-c3): T2.2 tests` |
| **T3** | [`T3_consultas_sql.md`](./T3_consultas_sql.md) | Consultas SQL de operaciones y posiciones en `carteraQueries.js` | `feat(cartera-c3): T3 consultas de operaciones y posiciones` |
| **T4** | [`T4_router_operaciones.md`](./T4_router_operaciones.md) | Router HTTP `/api/cartera/trades` y ledger atómico | `feat(cartera-c3): T4 router de operaciones` |
| **T5** | [`T5_cierre_modulo_viejo.md`](./T5_cierre_modulo_viejo.md) | 409 en módulo viejo y filtro de posiciones en `listingsToPrice` | `feat(cartera-c3): T5.1 cierre módulo viejo` / `feat(cartera-c3): T5.2 filtro precios` |
| **T6** | [`T6_router_y_valuador_index.md`](./T6_router_y_valuador_index.md) | Montar router en `index.js` y registrar proveedor de patrimonio | `feat(cartera-c3): T6 router y proveedor de valuación` |
| **T7** | [`T7_tests_operaciones.md`](./T7_tests_operaciones.md) | Suite completa de tests HTTP de operaciones en `carteraTrades.test.js` | `test(cartera-c3): T7 suite de tests de operaciones` |
| **T8** | [`T8_frontend_operaciones.md`](./T8_frontend_operaciones.md) | API client, `TradeModal.jsx`, `OperationsView.jsx` y vista Cartera | `feat(cartera-c3): T8.1 api` / `T8.2 TradeModal` / `T8.3 OperationsView` |
| **T9** | [`T9_documentacion.md`](./T9_documentacion.md) | Actualizar `PROJECT_INDEX.md` con fase C3 | `docs(cartera-c3): T9 actualizar PROJECT_INDEX` |
| **T10** | [`T10_plataforma_preferida_cotizacion.md`](./T10_plataforma_preferida_cotizacion.md) | Plataforma preferida por cotización, PUT listing, auto-desbloqueo a libre | `feat(cartera-c3): T10.1`..`T10.7` |
| **T11** | [`T11_plataforma_alta_y_etiquetas.md`](./T11_plataforma_alta_y_etiquetas.md) | Plataforma preferida en alta (Paso 2) y limpieza de etiquetas multimoneda | `feat(cartera-c3): T11.1`..`T11.3` |

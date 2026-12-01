# C0 · Desacople de Cuentas — Overview de Fase

> **Módulo:** Cartera (Fase C0)  
> **Rama base:** `feat/cartera_de_inversiones_v2`  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Plan base de referencia:** [`docs/plan-cartera/C0_desacople_cuentas.md`](../C0_desacople_cuentas.md)  
> **Reglas generales:** [`docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`](../00_FLUJO_DE_TRABAJO.md)

---

## 1. Objetivo de la fase

Lograr que la pestaña **Cuentas** (y todo lo que usa cuentas: Dashboard, Gastos Fijos, carga rápida, escaneo) funcione **sin depender del módulo viejo de inversiones** (`client/src/components/investments/`, `server/services/portfolio.js`), para poder construir Cartera en ramas posteriores y borrar el módulo viejo en `C8` sin riesgo de roturas.
Además:
- `npm test` deja de escribir sobre `data/finanzas.db` y pasa a correr en una base temporal en memoria/descartable (Decisión D19).
- Se actualizan las reglas de `AGENTS.md` (Decisión D17).

### Regla de oro de C0
**La aplicación tiene que funcionar exactamente igual que antes.**  
Las únicas 2 diferencias visibles permitidas son:
1. En **Cuentas** aparece el botón **"Cargar cotización"** (para cargar cotizaciones CCL/Cripto sin necesidad de entrar a Inversiones).
2. "Ver detalle" en la franja de patrimonio del Dashboard navega a **Cuentas** en vez de a Inversiones.

---

## 2. Prerrequisitos de la fase (verificar antes de T1)

- [ ] Estar parado en la branch `feat/cartera-c0-desacople-cuentas` creada a partir de `feat/cartera_de_inversiones_v2`.
- [ ] `git status` está limpio.
- [ ] No existen todavía `server/services/fx.js`, `server/services/accountQueries.js`, `server/services/assetValuation.js`, `client/src/components/common/` ni `client/src/components/accounts/`.
- [ ] Backup previo de seguridad de tu base: `Copy-Item data\finanzas.db data\finanzas.pre-c0.db`.

---

## 3. Secuencia de tareas

| Tarea | Archivo de instrucciones | Descripción | Commit |
|:---:|---|---|---|
| **T1** | [`T1_agents_md.md`](./T1_agents_md.md) | Aplicar los 12 cambios normativos en `AGENTS.md` | `docs(cartera-c0): T1 aplicar cambios a AGENTS.md` |
| **T2** | [`T2_tests_base_temporal.md`](./T2_tests_base_temporal.md) | Configurar `FINANZAS_DB_PATH` y runner de tests temporal | `feat(cartera-c0): T2 correr tests sobre base temporal` |
| **T3** | [`T3_fx_y_account_queries.md`](./T3_fx_y_account_queries.md) | Mover lógica FX y queries de cuentas fuera de portfolio | `feat(cartera-c0): T3 servicio fx y consultas de cuentas` |
| **T4** | [`T4_proveedor_valuacion.md`](./T4_proveedor_valuacion.md) | Proveedor desacoplado de valuación para net-worth | `feat(cartera-c0): T4 proveedor de valuación para el patrimonio` |
| **T5** | [`T5_ledger_tolerante.md`](./T5_ledger_tolerante.md) | Exclusión tolerante de `asset_yields` en `ledger.js` | `feat(cartera-c0): T5 exclusión tolerante de rentas en el ledger` |
| **T6** | [`T6_ui_y_labels_cuentas.md`](./T6_ui_y_labels_cuentas.md) | Mover UI común y constantes de cuentas a sus carpetas | `feat(cartera-c0): T6 ui común y etiquetas de cuentas` |
| **T7** | [`T7_mover_componentes.md`](./T7_mover_componentes.md) | Mover componentes y modales a `components/accounts/` | `feat(cartera-c0): T7 mover componentes de cuentas a components/accounts` |
| **T8** | [`T8_cotizaciones_dashboard.md`](./T8_cotizaciones_dashboard.md) | Botón "Cargar cotización" en Cuentas y enlace Dashboard | `feat(cartera-c0): T8 cotizaciones en Cuentas y enlace desde el Dashboard` |
| **T9** | [`T9_documentacion.md`](./T9_documentacion.md) | Actualizar `PROJECT_INDEX.md` y verificación final | `docs(cartera-c0): actualizar PROJECT_INDEX` |

---

## 4. Regla obligatoria para cada implementador (Hand-off Prompt)

Al finalizar la tarea y presentar el reporte, cada implementador **debe dejar redactado el prompt exacto listo para copiar y pegar al siguiente implementador**, indicando:
1. El archivo de la tarea siguiente (`docs/plan-cartera/C0_desacople_cuentas/T<n+1>_*.md`).
2. En qué commit quedó la rama.
3. Detalles relevantes o advertencias encontradas durante la ejecución.

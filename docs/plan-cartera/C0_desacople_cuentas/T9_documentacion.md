# C0 · Tarea T9: Documentación (`PROJECT_INDEX.md`) y Cierre de Fase

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `docs(cartera-c0): actualizar PROJECT_INDEX`

---

## 1. Prerrequisitos
- [ ] Tarea T8 commiteada (`feat(cartera-c0): T8 cotizaciones en Cuentas y enlace desde el Dashboard`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `PROJECT_INDEX.md` | MODIFICAR únicamente |

---

## 3. Instrucciones detalladas

Actualizar [`PROJECT_INDEX.md`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/PROJECT_INDEX.md) reflejando la nueva arquitectura desacoplada:

1. **Árbol de `server/`:**
   - En `scripts/`: documentar `run-tests.js` (corre `npm test` sobre base SQLite temporal).
   - En `services/`: agregar `fx.js` (conversiones de moneda y dólar promedio, puro), `fx.test.js`, `accountQueries.js` (consultas de cuentas, cotizaciones y settings), `accountQueries.test.js`, `assetValuation.js` (registro del proveedor de valuación de inversiones para el patrimonio), `assetValuation.test.js`.
   - En `portfolio.js` y `portfolioQueries.js`: aclarar que son del módulo viejo y que re-exportan lo movido a `fx.js` y `accountQueries.js`.
   - En `utils/`: agregar `ledger.test.js`; en `ledger.js`, documentar `mirrorIncomeExclusionSql()`.
2. **Árbol de `client/src/components/`:**
   - Agregar `common/ui.jsx` (primitivas comunes de UI).
   - Agregar la carpeta `accounts/` (con `labels.js`, los 4 componentes `AccountCard`, `AccountSelect`, `NetWorthStrip`, `UsdAveragePanel`, y subcarpeta `modals/` con los 6 modales de cuentas).
   - Aclarar que `investments/ui.jsx` y las constantes de cuentas de `investments/labels.js` son re-exports para compatibilidad.
3. **Sección 2 (Base de datos):**
   - En `account_movements`: documentar los constraints `CHECK` existentes de `currency`, `kind` y `ref_type` (`'transfer'`, `'conversion'`, `'trade'`, `'yield'`).
   - En reglas de integración: reemplazar la exclusión fija de ingresos espejo por la versión tolerante con `mirrorIncomeExclusionSql()`.
4. **Sección 3.H (Endpoints de Cuentas):**
   - En `GET /api/accounts/movements`: documentar que lista transacciones vinculadas en ARS y USD.
   - En `GET /api/accounts/net-worth`: aclarar que el valor de activos proviene del proveedor registrado en `assetValuation.js`.
5. **Sección 4.A (Frontend - Vistas):**
   - Agregar la pestaña `'accounts'` (`AccountsView.jsx`: hub de Cuentas con botonera, "Cargar cotización" e historial).
   - Corregir el ID de la pestaña de gastos fijos: `'fixed_expenses'` $\rightarrow$ `'fixed-expenses'`.
6. **Sección 5 (Testing):**
   - Aclarar que `npm test` corre sobre una base temporal (`server/scripts/run-tests.js`) y nunca modifica `data/finanzas.db`.
7. **Fecha:** Actualizar la fecha de "Última actualización".

---

## 4. Verificación completa de la fase

Antes de dar por concluida la fase, correr todas las comprobaciones:

```powershell
# 1. Tests unitarios e integración (deben pasar todos los previos + 10 nuevos):
npm test

# 2. Build de producción:
npm run build

# 3. Lint:
npm --prefix client run lint

# 4. Confirmar que la base real no fue tocada:
git status
```

### Checklist manual:
- [ ] Tarjetas de liquidez, grilla de cuentas, modal Nueva cuenta, Transferir, Convertir, Ajustar saldo y Vincular medios de pago funcionan igual.
- [ ] Botón "Cargar cotización" en Cuentas abre el modal, permite guardar cotización CCL y refresca los números.
- [ ] En Dashboard, "Ver detalle" en patrimonio navega a Cuentas.
- [ ] Gastos Fijos, carga rápida y escaneo funcionan igual con su selector de cuentas.
- [ ] Transacciones y Cuotas funcionan igual.
- [ ] Patrimonio & Inversiones (modo Pro) carga sus 4 pestañas igual que antes.

---

## 5. Commit
```bash
git add PROJECT_INDEX.md
git commit -m "docs(cartera-c0): actualizar PROJECT_INDEX"
```

---

## 6. Reporte Final de C0 para el usuario
*(El implementador debe responder con esta plantilla completa):*

```markdown
## Reporte final – Fase C0 (Desacople de Cuentas)
**Branch:** feat/cartera-c0-desacople-cuentas
**Commits:**
(salida de `git log --oneline feat/cartera_de_inversiones_v2..HEAD`)

### Tareas completadas
- [x] T1 Aplicar cambios a AGENTS.md
- [x] T2 Tests sobre base temporal
- [x] T3 Servicio fx y consultas de cuentas
- [x] T4 Proveedor de valuación para el patrimonio
- [x] T5 Exclusión tolerante de rentas en el ledger
- [x] T6 UI común y etiquetas de cuentas
- [x] T7 Mover componentes de cuentas a components/accounts
- [x] T8 Cotizaciones en Cuentas y enlace desde el Dashboard
- [x] T9 Actualizar PROJECT_INDEX

### Checks
- npm test: PASS (todos los tests de main + 10 nuevos)
- npm run build: PASS
- npm --prefix client run lint: PASS
- Verificación manual: OK

### Desvíos del plan
Ninguno.

### Siguiente paso
La fase C0 está lista para revisión y PR hacia `feat/cartera_de_inversiones_v2`.
```

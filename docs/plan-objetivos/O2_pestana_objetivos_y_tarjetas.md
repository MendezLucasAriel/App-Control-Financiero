# Fase O2 · Nueva Pestaña "Objetivos", Tarjetas con Termómetro de Ritmo y Modales Operativos (`docs/plan-objetivos/O2_pestana_objetivos_y_tarjetas.md`)

> **Módulo:** Objetivos de Ahorro (`docs/plan-objetivos/`)  
> **Flujo:** `/atomic` v6 Lean (Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2)  
> **Branch sugerida:** `feat/objetivos-o2-frontend`  
> **Prerrequisito:** Fase `O1` completada.  
> **Estado:** `DISEÑO`

---

## 1. Contexto a Leer y Prerrequisitos

1. **Lectura obligatoria antes de codificar:**
   - `.MEMORY/architecture.md`
   - `docs/plan-objetivos/00_FLUJO_DE_TRABAJO.md`
   - `client/src/services/api.js`
   - `client/src/utils/viewModes.js`
   - `client/src/components/Header.jsx`
   - `client/src/App.jsx`
   - `client/src/components/common/ui.jsx`
   - `client/src/utils/format.js`
2. **Prerrequisitos:**
   - Endpoints `/api/savings-goals` de la Fase O1 operativos y con tests en verde (`npm test`).
   - Usar exclusivamente íconos de `lucide-react` permitidos en `AGENTS.md` §8 (`Target`, `Wallet`, `Plus`, `ArrowUpRight`, `ArrowDownLeft`, `ArrowRight`, `Calculator`, `Check`, `Edit3`, `History`, `Info`, `Landmark`, `Layers`, `Loader2`, `RotateCcw`, `Save`, `Trash2`, `TrendingUp`, `TrendingDown`, `AlertTriangle`, `X`).
   - Usar primitivas de `client/src/components/common/ui.jsx` (`ModalShell`, `Field`, `WarningBox`, `ErrorBox`, `SegmentedControl`, `inputClass`, `primaryButtonClass`, `secondaryButtonClass`) y formateadores de `client/src/utils/format.js` (`formatMoney`, `formatPct`, `formatDate`). **Prohibido tocar `formatCurrency`**.

---

## 2. Archivos Permitidos en O2

- `client/src/services/api.js` (agregar métodos HTTP para `/api/savings-goals`)
- `client/src/utils/viewModes.js` (registrar pestaña `'savings-goals'` con etiqueta `'Objetivos'`)
- `client/src/components/Header.jsx` (agregar botón de pestaña `'savings-goals'` con ícono `Target`)
- `client/src/App.jsx` (renderizar `<SavingsGoalsView />` cuando `activeTab === 'savings-goals'`)
- `client/src/components/savingsGoals/SavingsGoalsView.jsx` (nuevo: vista principal de la pestaña Objetivos)
- `client/src/components/savingsGoals/SavingsGoalCard.jsx` (nuevo: tarjeta individual con barra dual, termómetro de ritmo/pacing y desglose por cuentas)
- `client/src/components/savingsGoals/modals/GoalFormModal.jsx` (nuevo: crear/editar objetivo + aporte inicial opcional)
- `client/src/components/savingsGoals/modals/GoalContributeModal.jsx` (nuevo: transferir dinero de una cuenta al objetivo, en misma moneda o con conversión FX automática en vivo)
- `client/src/components/savingsGoals/modals/GoalWithdrawModal.jsx` (nuevo: retiro parcial hacia una de las cuentas aportantes)
- `client/src/components/savingsGoals/modals/GoalSpendModal.jsx` (nuevo: "Final Feliz" — registrar un gasto real usando la tarjeta del objetivo y eligiendo de cuál de las cuentas respaldatorias sale el dinero)
- `client/src/components/savingsGoals/modals/GoalCancelModal.jsx` (nuevo: cancelar objetivo con devolución automática de reservas a cuentas origen y selector de Devolución Total / Devolución Parcial / Pérdida Total si había dinero ya gastado)
- `client/src/components/savingsGoals/modals/GoalHistoryModal.jsx` (nuevo: historial auditable de movimientos del objetivo)
- `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md` (en el Bloque B3)

---

## 3. Especificación Técnica Detallada por Bloque

### Bloque B1: Cliente API, Navegación de Pestaña `"Objetivos"`, `SavingsGoalsView.jsx` y `SavingsGoalCard.jsx`

1. **Cliente HTTP (`client/src/services/api.js`):**
   - `getSavingsGoals(params = {})` $\rightarrow$ `GET /api/savings-goals`
   - `getSavingsGoal(id)` $\rightarrow$ `GET /api/savings-goals/:id`
   - `createSavingsGoal(payload)` $\rightarrow$ `POST /api/savings-goals`
   - `updateSavingsGoal(id, payload)` $\rightarrow$ `PUT /api/savings-goals/:id`
   - `contributeToSavingsGoal(id, payload)` $\rightarrow$ `POST /api/savings-goals/:id/contribute`
   - `withdrawFromSavingsGoal(id, payload)` $\rightarrow$ `POST /api/savings-goals/:id/withdraw`
   - `spendFromSavingsGoal(id, payload)` $\rightarrow$ `POST /api/savings-goals/:id/spend`
   - `cancelSavingsGoal(id, payload)` $\rightarrow$ `POST /api/savings-goals/:id/cancel`
   - `deleteSavingsGoal(id)` $\rightarrow$ `DELETE /api/savings-goals/:id`

2. **Barra de Navegación Superior (`viewModes.js`, `Header.jsx`, `App.jsx`):**
   - En `viewModes.js`:
     - Agregar `'savings-goals'` en `VIEW_PROFILES.simple.tabs`, `VIEW_PROFILES.standard.tabs` y `VIEW_PROFILES.pro.tabs` (inmediatamente después de `'accounts'`).
     - Agregar `{ id: 'savings-goals', label: 'Objetivos', required: false }` en `ALL_NAV_TABS`.
   - En `Header.jsx`:
     - Importar `Target` de `lucide-react` y agregar el botón de navegación para `activeTab === 'savings-goals'` (`Objetivos`) junto a `Cuentas`.
   - En `App.jsx`:
     - Renderizar `<SavingsGoalsView categories={categories} />` cuando `activeTab === 'savings-goals'`.

3. **Tarjeta `SavingsGoalCard.jsx` (Requisitos de UI de la Tarjeta):**
   - **Encabezado:** Nombre del objetivo (ej. *"Cancún 2028"*), badge de moneda (`ARS` / `USD` / `USDT`), fecha límite (`target_date`) con días/meses restantes y badge de estado de ritmo (`En ritmo`, `Adelantado`, `Ritmo insuficiente`, `¡Objetivo logrado!`, `Plazo vencido`, `Cancelado`).
   - **Métrica Principal de Ahorro (Progreso Total):**
     - `Valor Ahorrado al Día Actual (saved_total)` / `Valor Objetivo (target_amount)` y porcentaje `progress_pct`.
     - **Barra de Progreso Dual:**
       - Segmento Esmeralda (`bg-emerald-500`): dinero actualmente reservado en cuentas (`reserved_current`).
       - Segmento Índigo (`bg-indigo-500`): dinero ya utilizado en compras del propio objetivo (`spent_total`).
       - Marcador vertical blanco/ámbar sobre la barra indicando dónde debería ir el ahorro hoy (`expected_by_today`).
     - Si `spent_total > 0`, píldora informativa debajo de la barra:
       `Disponible para gastar: $X (en cuentas) · Ya utilizado en el objetivo: $Y`.
   - **Panel de Ritmo y Proyección (Pacing):**
     - **Comparativa a Hoy:** `Ahorro esperado a hoy: $X` vs. `Desvío actual: +$Y (adelantado)` o `-$Y (atrasado)`.
     - **Esfuerzo Mensual:** `Cuota necesaria para llegar a tiempo: $X/mes` vs. `Tu ritmo promedio: $Y/mes`.
     - **Diagnóstico claro:** Texto de `pacing.pacing_diagnosis` y fecha proyectada de finalización (`estimated_completion_date`) si aplica.
   - **Desglose por Cuentas Respaldatorias (`by_account`):**
     - Lista compacta de qué cuentas tienen dinero guardado en esta tarjeta (ej. `Banco Galicia: USD 1.200 · Lemon: USD 800`), mostrando exactamente a dónde volverá el dinero si se cancela o desde qué cuentas se puede gastar.
   - **Botonera de Acciones de la Tarjeta:**
     - `Aportar` (abre `GoalContributeModal`)
     - `Usar / Gastar` (abre `GoalSpendModal`, habilitado cuando `reserved_current > 0`)
     - `Retirar` (abre `GoalWithdrawModal`, habilitado cuando `reserved_current > 0`)
     - `Historial` (abre `GoalHistoryModal`)
     - `Editar` (abre `GoalFormModal`)
     - `Cancelar Objetivo` (abre `GoalCancelModal`, para objetivos activos)

---

### Bloque B2: Los 6 Modales Operativos de Objetivos

1. **`GoalFormModal.jsx` (Crear / Editar Objetivo):**
   - Campos: Nombre (`"Cancún 2028"`), Moneda (`USD`, `ARS`, `USDT`), Valor Objetivo (`inputMode="decimal"`), Fecha de inicio (`start_date`, default hoy), Fecha objetivo (`target_date`), Color y Notas.
   - Al crear: sección opcional *"¿Querés transferir un ahorro inicial ahora?"* con selector de cuenta y monto.
2. **`GoalContributeModal.jsx` (Aportar Fondos con Soporte de Conversión FX Automática — Mejora A):**
   - Selector de cuenta activa (muestra para cada cuenta su saldo `Disponible` en la moneda del objetivo y en las demás monedas).
   - Selector de moneda de origen del aporte:
     - **Misma moneda del objetivo (`goal.currency`):** Ingresa monto directo, muestra cómo quedará el progreso del objetivo y el saldo disponible de la cuenta.
     - **Otra moneda (ej. aportar `ARS` a un objetivo en `USD`):** Muestra input de *"Monto en ARS a aportar"*, precarga la cotización actual (`CCL` / `MEP` / `Cripto` desde `/api/accounts/fx-rates/latest`, editable manualmente) y calcula en vivo:
       `Aportás ARS 1.200.000 → Se compran y reservan USD 1.000 en [Cuenta] para este objetivo`.
3. **`GoalWithdrawModal.jsx` (Retiro Parcial a Cuenta Origen):**
   - Selector restringido únicamente a las cuentas que tienen `reserved_amount > 0` en este objetivo, mostrando el máximo retirable de cada cuenta.
4. **`GoalSpendModal.jsx` ("Final Feliz" — Usar la Tarjeta del Objetivo como Cuenta para un Gasto — Mejora B):**
   - Permite registrar un gasto real del objetivo (ej. *"Pasajes aéreos Cancún"*).
   - El usuario elige de cuál de las cuentas reales que respaldan el objetivo sale el dinero (mostrando cuánto tiene reservado cada cuenta en esta tarjeta), monto (`<= reserved_amount` de esa cuenta), fecha, categoría/subcategoría y descripción.
   - Aclara visualmente: *"Este gasto descontará el dinero de tu cuenta real y lo marcará como ejecutado dentro del objetivo, sin reducir tu % de logro ahorrado."*
5. **`GoalCancelModal.jsx` (Cancelación con Devolución Automática + Resolución de Dinero Gastado):**
   - Muestra la tabla resumen de **Devolución Automática de Reservas Activas**: qué monto exacto (`reserved_amount`) vuelve a estar disponible en cada cuenta de origen.
   - **Si el objetivo tiene dinero ya gastado (`spent_total > 0`)**: muestra un bloque obligatorio *"¿Qué ocurrió con los $X que ya habías gastado en este objetivo?"* con 3 opciones claras:
     1. **Pérdida total (Sin reembolso):** *"Ese dinero ya fue gastado y no se recupera. Solo se devuelven a tus cuentas los fondos que seguían reservados."*
     2. **Devolución total (Reembolso 100%):** *"Me devolvieron todo lo gastado. Además de liberar las reservas, se acreditará un ingreso de reembolso en las cuentas de donde salieron esos gastos."*
     3. **Devolución parcial:** Permite ingresar cuánto te devolvieron por cada cuenta que realizó gastos del objetivo (`0` a `spent_amount`), acreditando el reembolso parcial correspondiente.
6. **`GoalHistoryModal.jsx`:**
   - Tabla cronológica con todos los movimientos del objetivo (`Aporte`, `Aporte con FX`, `Retiro parcial`, `Gasto del objetivo`, `Deducción por falta de disponible`, `Liberación por cancelación`, `Reembolso`).

---

## 📋 Plan de Ejecución por Bloques: Fase O2 (`docs/plan-objetivos/O2_pestana_objetivos_y_tarjetas.md`)

- **Objetivo:** Incorporar la nueva pestaña `"Objetivos"` en la barra superior, las tarjetas con métricas completas de progreso y ritmo (pacing), y los 6 modales de gestión (incluyendo conversión FX automática al aportar, gastar desde la tarjeta y cancelación con devolución total/parcial/pérdida de gastos).
- **Documento del Plan:** `docs/plan-objetivos/O2_pestana_objetivos_y_tarjetas.md`
- **Archivos Involucrados:** `client/src/services/api.js`, `client/src/utils/viewModes.js`, `client/src/components/Header.jsx`, `client/src/App.jsx`, `client/src/components/savingsGoals/SavingsGoalsView.jsx`, `client/src/components/savingsGoals/SavingsGoalCard.jsx`, `client/src/components/savingsGoals/modals/GoalFormModal.jsx`, `GoalContributeModal.jsx`, `GoalWithdrawModal.jsx`, `GoalSpendModal.jsx`, `GoalCancelModal.jsx`, `GoalHistoryModal.jsx`, `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md`

### Bloques Cohesivos de Implementación (1 solo Ejecutor con Prompt Cache)
| Bloque | Capa / Alcance | Archivos a Modificar / Crear | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | Cliente API + Pestaña `"Objetivos"` + `SavingsGoalsView` y `SavingsGoalCard` | `client/src/services/api.js`<br>`client/src/utils/viewModes.js`<br>`client/src/components/Header.jsx`<br>`client/src/App.jsx`<br>`client/src/components/savingsGoals/SavingsGoalsView.jsx`<br>`client/src/components/savingsGoals/SavingsGoalCard.jsx` | `npm run build` | `feat(objetivos): B1 pestana Objetivos, vista principal y tarjetas con termometro de ritmo` |
| **B2** | Modales Operativos (Crear, Aportar FX, Retirar, Gastar, Cancelar con reembolso e Historial) | `client/src/components/savingsGoals/modals/GoalFormModal.jsx`<br>`client/src/components/savingsGoals/modals/GoalContributeModal.jsx`<br>`client/src/components/savingsGoals/modals/GoalWithdrawModal.jsx`<br>`client/src/components/savingsGoals/modals/GoalSpendModal.jsx`<br>`client/src/components/savingsGoals/modals/GoalCancelModal.jsx`<br>`client/src/components/savingsGoals/modals/GoalHistoryModal.jsx` | `npm run build ; npm --prefix client run lint` | `feat(objetivos): B2 modales de aporte FX, gasto desde objetivo y cancelacion con reembolsos` |
| **B3** | Cierre de Fase O2 y Documentación | `PROJECT_INDEX.md`<br>`.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(objetivos): actualizar PROJECT_INDEX para fase O2` |

### Decisiones y Casos Borde Acordados
- La pestaña `"Objetivos"` es una foto al día de hoy (ignora el selector de mes del Header).
- Todos los inputs de dinero utilizan `inputMode="decimal"`.
- El modal de aporte permite aportar en la moneda del objetivo o cotizar en vivo desde otra moneda de la cuenta (ej. ARS $\rightarrow$ USD).
- El modal de cancelación muestra la devolución automática a cuentas origen y, si `spent_total > 0`, pregunta si hubo devolución total, parcial o pérdida total.

---
### 🚀 Listo para Ejecutar en Chat 2 (Contexto Limpio + Caché Continua)

Abrí un **nuevo chat** (con **Claude Sonnet** o **Gemini Pro** en exigencia **Media**) y pegá:

```text
/atomic continue docs/plan-objetivos/O2_pestana_objetivos_y_tarjetas.md
Implementá de forma continua los bloques B1 a B3 definidos en docs/plan-objetivos/O2_pestana_objetivos_y_tarjetas.md, validando cada bloque por consola y haciendo un commit por bloque hasta el cierre de la fase.
```

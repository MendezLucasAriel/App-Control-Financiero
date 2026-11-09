# Fase O3 · Integración Visual en Cuentas, Confirmación de Invasión de Ahorros y Copiloto Telegram (`docs/plan-objetivos/O3_integracion_cuentas_alertas_y_telegram.md`)

> **Módulo:** Objetivos de Ahorro (`docs/plan-objetivos/`)  
> **Flujo:** `/atomic` v6 Lean (Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2)  
> **Branch sugerida:** `feat/objetivos-o3-integracion`  
> **Prerrequisito:** Fases `O1` y `O2` completadas.  
> **Estado:** `DISEÑO`

---

## 1. Contexto a Leer y Prerrequisitos

1. **Lectura obligatoria antes de codificar:**
   - `.MEMORY/architecture.md`
   - `docs/plan-objetivos/00_FLUJO_DE_TRABAJO.md` (Decisiones `D1`, `D7`, `D8`)
   - `client/src/components/accounts/AccountCard.jsx`
   - `client/src/components/accounts/modals/TransferModal.jsx`
   - `client/src/components/accounts/modals/ConversionModal.jsx`
   - `client/src/components/accounts/modals/AdjustmentModal.jsx`
   - `client/src/components/QuickExpenseModal.jsx`
   - `server/services/telegramBot.js`
   - `server/services/telegramBot.test.js`
2. **Prerrequisitos:**
   - Fases O1 y O2 completadas con `npm test` y `npm run build` en verde.

---

## 2. Archivos Permitidos en O3

- `client/src/components/accounts/AccountCard.jsx` (mostrar desglose `Total / Reservado / Disponible` por moneda cuando `reserved_balances[c] > 0`)
- `client/src/components/accounts/modals/TransferModal.jsx` (manejo de `409 GOAL_RESERVE_INVASION` con aviso de impacto en ahorros, selector de objetivo y confirmación con `allow_goal_deduction: true`)
- `client/src/components/accounts/modals/ConversionModal.jsx` (manejo de `409 GOAL_RESERVE_INVASION` con aviso y confirmación)
- `client/src/components/accounts/modals/AdjustmentModal.jsx` (manejo de `409 GOAL_RESERVE_INVASION` en ajustes negativos)
- `client/src/components/QuickExpenseModal.jsx` (manejo de `409 GOAL_RESERVE_INVASION` al registrar un gasto contra una cuenta con saldo reservado)
- `server/services/telegramBot.js` (comando `/objetivos` / `/metas`, deducción automática en gastos que invaden reservas con aviso en el recibo y restauración al tocar `[Deshacer]`)
- `server/services/telegramBot.test.js` (tests unitarios de `/objetivos`, alerta de invasión de ahorros y reversión con `[Deshacer]`)
- `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md` (en el Bloque B3)

---

## 3. Especificación Técnica Detallada por Bloque

### Bloque B1: Desglose en `AccountCard.jsx` y Flujo Interactivo de Invasión de Ahorros en Modales (`TransferModal`, `ConversionModal`, `AdjustmentModal`, `QuickExpenseModal`)

1. **Desglose `Total / Reservado / Disponible` en `AccountCard.jsx`:**
   - Para cada moneda activa en la cuenta (`ARS`, `USD`, `USDT`), mantener la fila principal con el **Saldo Total** (`liquidity[c]`, que coincide con el Home Banking).
   - Si `account.reserved_balances?.[c] > 0`, renderizar debajo una sub-fila compacta:
     - `Disponible: formatMoney(account.available_balances[c], c)` (en esmeralda/slate)
     - `Reservado: formatMoney(account.reserved_balances[c], c)` (en badge ámbar/índigo sutil).

2. **Confirmación de Invasión de Ahorros en Modales Web (**D8 / Mejora C**):**
   - Cuando `TransferModal`, `ConversionModal`, `AdjustmentModal` o `QuickExpenseModal` envían una operación y el backend responde `409` con `code === 'GOAL_RESERVE_INVASION'` (o datos de `invasion_amount` y `affected_goals`):
     - El modal **no cierra**, sino que despliega un panel de advertencia ámbar (`WarningBox`):
       *"⚠️ Esta operación supera tu saldo disponible en la cuenta ($X). Si continuás, se usarán primero los $X disponibles y se descontarán $Y de tus ahorros reservados."*
     - Muestra la lista de objetivos afectados en esa cuenta (`affected_goals`), preseleccionando por defecto el reparto sugerido por el backend (del objetivo con `target_date` más lejana al más cercano), y permitiendo al usuario elegir a cuál objetivo descontarle si hay más de uno.
     - Al pulsar **"Confirmar y descontar de ahorros"**, reenvía el request con `allow_goal_deduction: true` y `goal_deductions`.

---

### Bloque B2: Copiloto de Telegram (`/objetivos`, Alerta de Invasión y Reversión en `[Deshacer]`)

1. **Comando `/objetivos` y `/metas` en `server/services/telegramBot.js`:**
   - Consulta los objetivos activos mediante `savingsGoalsService`.
   - Formatea una respuesta clara con viñetas por cada tarjeta:
     - Nombre y moneda (`🎯 Cancún 2028 (USD)`)
     - Progreso: `Ahorrado: USD 1.500 / USD 3.000 (50%)` (y desglose `En cuentas: USD 1.000 | Ya usado: USD 500` si `spent_total > 0`)
     - Diagnóstico de ritmo (`pacing_diagnosis`) y cuota mensual necesaria (`Cuota necesaria: USD 150/mes`).
2. **Invasión de Reservas en Gastos por Telegram + `[Deshacer]`:**
   - Cuando el bot inserta un gasto (por texto, audio, foto o pago rápido de `/fijos`) vinculado a una cuenta (`account_id`):
     - Invoca `checkAndApplyReserveInvasion({ ..., allow_goal_deduction: true, ref_info: { transaction_id } })`.
     - Si `invaded === true`, agrega al recibo de Telegram:
       `⚠️ Aviso de Ahorros: Tu saldo libre no alcanzaba y se descontaron $X de tu objetivo "Y".`
     - Si el usuario presiona el botón inline **`[Deshacer]`** de ese gasto: además de eliminar la fila de `transactions`, elimina las filas `savings_goal_movements` con `kind = 'auto_deduct'` y `transaction_id = txId` (o `ON DELETE CASCADE`), restaurando automáticamente el ahorro del objetivo.

---

## 📋 Plan de Ejecución por Bloques: Fase O3 (`docs/plan-objetivos/O3_integracion_cuentas_alertas_y_telegram.md`)

- **Objetivo:** Integrar el desglose `Total / Reservado / Disponible` en las tarjetas de Cuentas, el flujo de confirmación de invasión de ahorros en los modales de transferencias/conversiones/ajustes/gastos y el comando `/objetivos` + soporte de `[Deshacer]` en el Bot de Telegram.
- **Documento del Plan:** `docs/plan-objetivos/O3_integracion_cuentas_alertas_y_telegram.md`
- **Archivos Involucrados:** `client/src/components/accounts/AccountCard.jsx`, `client/src/components/accounts/modals/TransferModal.jsx`, `ConversionModal.jsx`, `AdjustmentModal.jsx`, `client/src/components/QuickExpenseModal.jsx`, `server/services/telegramBot.js`, `server/services/telegramBot.test.js`, `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md`

### Bloques Cohesivos de Implementación (1 solo Ejecutor con Prompt Cache)
| Bloque | Capa / Alcance | Archivos a Modificar | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | Desglose en `AccountCard` + Confirmación de Invasión en Modales Web | `client/src/components/accounts/AccountCard.jsx`<br>`client/src/components/accounts/modals/TransferModal.jsx`<br>`client/src/components/accounts/modals/ConversionModal.jsx`<br>`client/src/components/accounts/modals/AdjustmentModal.jsx`<br>`client/src/components/QuickExpenseModal.jsx` | `npm run build ; npm --prefix client run lint` | `feat(objetivos): B1 desglose reservado en AccountCard y confirmacion de invasion de ahorros en modales` |
| **B2** | Bot de Telegram (`/objetivos`, aviso de invasión y `[Deshacer]`) + Tests | `server/services/telegramBot.js`<br>`server/services/telegramBot.test.js` | `npm test` | `feat(telegram): B2 comando /objetivos y soporte de invasion de ahorros con deshacer` |
| **B3** | Cierre Final del Módulo y Documentación | `PROJECT_INDEX.md`<br>`.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(objetivos): actualizar PROJECT_INDEX para fase O3` |

### Decisiones y Casos Borde Acordados
- En la Web, toda operación que supere el saldo `available` e invada `reserved` avisa primero qué objetivos se golpearán y permite confirmar/elegir antes de descontar (**D8**).
- En Telegram, el descuento se aplica sobre el objetivo con `target_date` más lejana, se informa en el recibo y se revierte íntegramente si se pulsa `[Deshacer]`.

---
### 🚀 Listo para Ejecutar en Chat 2 (Contexto Limpio + Caché Continua)

Abrí un **nuevo chat** (con **Claude Sonnet** o **Gemini Pro** en exigencia **Media**) y pegá:

```text
/atomic continue docs/plan-objetivos/O3_integracion_cuentas_alertas_y_telegram.md
Implementá de forma continua los bloques B1 a B3 definidos en docs/plan-objetivos/O3_integracion_cuentas_alertas_y_telegram.md, validando cada bloque por consola y haciendo un commit por bloque hasta el cierre de la fase.
```

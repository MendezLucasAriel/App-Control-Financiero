# 00 · Flujo de Trabajo, Decisiones Cerradas y Modelo Contable (Objetivos de Ahorro)

> **Leé este archivo COMPLETO antes de ejecutar cualquier fase (`O1`, `O2`, `O3`).**
> Este directorio contiene la especificación ejecutable del módulo **Objetivos de Ahorro** bajo el flujo `/atomic` v6 Lean (`AGENTS.md` §12).
> Si un archivo de fase contradice el código real, **no se corrige por cuenta propia: se frena y se consulta al usuario**.

---

## 1. Decisiones de Diseño Cerradas (Validadas con el Usuario)

| # | Decisión | Especificación e Impacto Arquitectónico |
| :---: | :--- | :--- |
| **D1** | **Modelo de "Reserva / Bolsillo Virtual" sobre cuentas reales** | Transferir dinero a un objetivo **no altera el saldo contable real** de la cuenta en `account_movements` (`getBalances()` sigue coincidiendo con el Home Banking del banco/billetera y `/api/accounts/net-worth` no cae artificialmente al ahorrar). Cada cuenta expone por moneda (`ARS`, `USD`, `USDT`): `total` (saldo contable real), `reserved` (suma neta encerrada en objetivos activos) y `available` (`total - reserved`). |
| **D2** | **Cero impacto en Runway de Emergencia y `analytics.js` intocable** | `server/routes/runway.js` **no se modifica**: ante una emergencia extrema ("worst-case scenario"), se asume que el usuario cancela sus vacaciones/objetivos y dispone de toda su liquidez. `server/routes/analytics.js` **no se toca** en ninguna fase (`AGENTS.md` §3). |
| **D3** | **Moneda única por objetivo + Conversión FX automática al aportar otra moneda** | Cada objetivo se define en una moneda (`currency IN ('ARS', 'USD', 'USDT')`) y todos sus movimientos en `savings_goal_movements` se registran en esa moneda (evitando que una devaluación haga retroceder la barra de progreso). Si el usuario aporta desde otra moneda (ej. aporta `ARS 1.200.000` desde *Galicia* a un objetivo en `USD` al tipo de cambio `1.200`), el backend ejecuta **atómicamente en `withTransaction()`**: (1) una conversión real en `currency_conversions` + `account_movements` (`fx_out` en ARS y `fx_in` en USD en *Galicia*), y (2) la reserva inmediata (`kind = 'contribute'`) de los `USD 1.000` resultantes en el objetivo para *Galicia*. |
| **D4** | **Trazabilidad estricta por cuenta origen y tope en retiros parciales** | Todo movimiento del objetivo registra `account_id`. El saldo actualmente reservado por una cuenta $A$ en un objetivo $G$ es `Reserved(G, A)`. Un retiro parcial (`kind = 'withdraw'`) exige indicar a qué cuenta $A$ vuelve el dinero y bloquea con `400 Bad Request` si el monto supera `Reserved(G, A)`. |
| **D5** | **"Final Feliz": Usar la tarjeta del objetivo para gastar sin destruir el progreso** | El usuario puede gastar desde el objetivo en cualquier momento (incluso antes de llegar al 100%, ej. compra de pasajes), eligiendo de cuál de las cuentas reales aportantes sale el dinero (`monto <= Reserved(G, A)`). En `withTransaction()` se crea el gasto real en `transactions` (`type = 'gasto'`, vinculado a `account_id`) y un movimiento `kind = 'spend'` en `savings_goal_movements` que libera esa reserva. El **Ahorro Logrado Neto** (`saved_total = reserved_current + spent_total`) **no baja** al gastar en el propio objetivo: la tarjeta muestra cuánto se ahorró en total (`saved_total / target_amount`), cuánto ya se usó en el objetivo (`spent_total`) y cuánto queda disponible para gastar (`reserved_current`). |
| **D6** | **Cancelación con devolución automática + Resolución de dinero ya gastado** | Al cancelar un objetivo (`POST /api/savings-goals/:id/cancel`): (1) Todo el `reserved_current` vuelve automáticamente a las cuentas exactas de donde salió mediante movimientos `kind = 'cancel_release'`. (2) Si el objetivo tenía dinero ya gastado (`spent_total > 0`), el sistema exige elegir qué pasó con ese dinero gastado (`spent_resolution`): **`'total_loss'`** (pérdida total: lo gastado fue gastado, solo se libera lo reservado no gastado), **`'full_refund'`** (devolución total 100%: además de liberar lo reservado, crea transacciones `type = 'ingreso'` de reembolso en las cuentas de donde salieron los gastos del objetivo), o **`'partial_refund'`** (devolución parcial: acredita transacciones `type = 'ingreso'` por el monto recuperado indicado para cada cuenta). |
| **D7** | **Bloqueo al desactivar o borrar cuentas con ahorros encerrados** | No se permite desactivar (`PUT /api/accounts/:id` con `is_active = 0`) ni eliminar (`DELETE /api/accounts/:id`) una cuenta que tenga `reserved > 0` en cualquier objetivo activo. Responde `409 Conflict` detallando qué objetivos tienen fondos encerrados en esa cuenta. |
| **D8** | **Invasión controlada de ahorros cuando un gasto/transferencia supera el Disponible** | Si una transferencia saliente, conversión FX, ajuste negativo o gasto vinculado a una cuenta supera el saldo `available` (`total - reserved`) e invade el saldo `reserved`: (1) En la Web, si no viene `allow_goal_deduction: true`, responde `409 Conflict` (`code: 'GOAL_RESERVE_INVASION'`) avisando qué objetivos se verán afectados para que el usuario confirme (y elija de qué objetivo descontar si hay varios en esa cuenta, priorizando por defecto el de `target_date` más lejana). (2) Al confirmar (`allow_goal_deduction: true`), consume primero la totalidad del saldo `available` y descuenta solo el faltante de las reservas de los objetivos (`kind = 'auto_deduct'`), reflejándolo en el ahorro de esos objetivos y en `warnings`. |
| **D9** | **Motor dual de Ritmo de Ahorro (Schedule Pacing + Run-rate sin distorsión de Lump Sum)** | La tarjeta informa: (1) `saved_total` vs. `target_amount` y `%`; (2) **Cumplimiento a hoy**: `expected_by_today` (curva lineal entre `start_date` y `target_date`) y desvío `schedule_diff`; (3) **Cuota mensual necesaria** (`required_monthly_rate`) de hoy a `target_date` vs. **Ritmo mensual real** (`actual_monthly_rate`, aislando el depósito inicial del día 0 para no proyectar fechas absurdas); (4) Fecha estimada de llegada y semáforo (`completed`, `ahead`, `on_track`, `behind`, `overdue`). |
| **D10** | **Nueva pestaña propia `"Objetivos"` en la barra superior** | Se registra el tab `'savings-goals'` (`label: 'Objetivos'`, ícono `Target`) en `viewModes.js` (perfiles `simple`, `standard`, `pro`), `Header.jsx` y `App.jsx`. Al igual que Cuentas y Cartera, es una foto al día de hoy (ignora el selector de mes del Header). |
| **D11** | **Persistencia en Backup (`PATRIMONIO_TABLES`)** | Las tablas `savings_goals` y `savings_goal_movements` se incluyen en `PATRIMONIO_TABLES` (`server/routes/settings.js`) en orden padre $\rightarrow$ hijo para exportación y restauración JSON completa. |

---

## 2. Modelo de Datos (`server/db.js`)

### 2.1 Tabla `savings_goals`
```sql
CREATE TABLE IF NOT EXISTS savings_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE,
  currency TEXT NOT NULL CHECK(currency IN ('ARS', 'USD', 'USDT')),
  target_amount REAL NOT NULL CHECK(target_amount > 0),
  start_date TEXT NOT NULL,           -- YYYY-MM-DD
  target_date TEXT,                   -- YYYY-MM-DD (opcional, recomendado para métricas de ritmo)
  color TEXT NOT NULL DEFAULT '#6366f1',
  icon TEXT NOT NULL DEFAULT 'target',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed', 'cancelled')),
  notes TEXT,
  cancelled_at TEXT,
  cancel_resolution TEXT CHECK(cancel_resolution IS NULL OR cancel_resolution IN ('no_spent', 'total_loss', 'partial_refund', 'full_refund')),
  completed_at TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_savings_goals_status ON savings_goals(status, display_order, id);
```

### 2.2 Tabla `savings_goal_movements`
```sql
CREATE TABLE IF NOT EXISTS savings_goal_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  currency TEXT NOT NULL CHECK(currency IN ('ARS', 'USD', 'USDT')),
  amount REAL NOT NULL CHECK(amount > 0),
  kind TEXT NOT NULL CHECK(kind IN (
    'contribute',      -- Aporte desde cuenta hacia el objetivo (+reserva, +ahorro)
    'withdraw',        -- Retiro parcial voluntario de vuelta a la cuenta origen (-reserva, -ahorro)
    'spend',           -- Uso/gasto del ahorro en el objetivo (-reserva, mantiene ahorro logrado, +spent)
    'auto_deduct',     -- Deducción por invasión de saldo disponible en gasto/transferencia normal (-reserva, -ahorro)
    'cancel_release',  -- Devolución automática de reservas a cuenta origen al cancelar el objetivo (-reserva)
    'refund'           -- Registro auditable de reembolso total o parcial de gastos al cancelar un objetivo
  )),
  is_initial INTEGER NOT NULL DEFAULT 0, -- 1 si fue el aporte inicial al crear/arrancar el objetivo
  transaction_id INTEGER,                -- FK a transactions.id cuando kind IN ('spend', 'refund', 'auto_deduct')
  conversion_id INTEGER,                 -- FK a currency_conversions.id cuando el aporte vino con conversión FX automática
  transfer_id INTEGER,                   -- FK a account_transfers.id cuando auto_deduct fue disparado por transferencia
  date TEXT NOT NULL,                    -- YYYY-MM-DD
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (goal_id) REFERENCES savings_goals(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
  FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,
  FOREIGN KEY (conversion_id) REFERENCES currency_conversions(id) ON DELETE SET NULL,
  FOREIGN KEY (transfer_id) REFERENCES account_transfers(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_sg_movements_goal ON savings_goal_movements(goal_id, date, id);
CREATE INDEX IF NOT EXISTS idx_sg_movements_account ON savings_goal_movements(account_id, currency, kind);
```

---

## 3. Fórmulas Contables Invariantes

Para un objetivo $G$ y una cuenta $A$ en la moneda del objetivo:

1. **Reserva Activa de la cuenta $A$ en el objetivo $G$ (`reserved_by_account`)**:
   - Si `G.status === 'cancelled'`, $\text{Reserved}(G, A) = 0$.
   - Si `G.status IN ('active', 'completed')`:
     $$\text{Reserved}(G, A) = \max\left(0, \sum \text{contribute} - \sum \text{withdraw} - \sum \text{spend} - \sum \text{auto\_deduct} - \sum \text{cancel\_release}\right)$$
2. **Monto Ejecutado/Gastado de la cuenta $A$ en el objetivo $G$ (`spent_by_account`)**:
   $$\text{Spent}(G, A) = \sum \text{spend}(G, A)$$
   $$\text{Refunded}(G, A) = \sum \text{refund}(G, A)$$
3. **Métricas Globales de la Tarjeta del Objetivo $G$**:
   - $\text{reserved\_current}(G) = \sum_A \text{Reserved}(G, A)$ *(dinero actualmente guardado en cuentas para este objetivo)*
   - $\text{spent\_total}(G) = \sum_A \text{Spent}(G, A)$ *(dinero ya utilizado en compras del objetivo)*
   - $\text{saved\_total}(G) = \text{reserved\_current}(G) + \text{spent\_total}(G)$ *(valor total ahorrado al día actual para medir el progreso frente a `target_amount`)*
4. **Reserva Total sobre una Cuenta $A$ en moneda $C$ (a través de todos los objetivos activos)**:
   $$\text{AccountReserved}(A, C) = \sum_{G \text{ con } G.\text{currency} = C} \text{Reserved}(G, A)$$
   $$\text{AccountAvailable}(A, C) = \text{roundMoney}(\text{AccountTotal}(A, C) - \text{AccountReserved}(A, C), C)$$

---

## 4. Mapa de Fases y Orden de Ejecución (`/atomic` v6 Lean)

Cada fase se ejecuta en una sesión continua por bloques (`B1..B3`) con validación determinista por consola (`npm test`, `npm run build`, `npm --prefix client run lint`) y 1 commit explícito por bloque.

| Orden | Fase | Archivo del Plan | Branch Sugerida | Alcance Principal | Estado |
| :---: | :---: | :--- | :--- | :--- | :---: |
| **1** | **O1** | `docs/plan-objetivos/O1_motor_contable_y_api.md` | `feat/objetivos-o1-backend` | Esquema SQLite (`savings_goals`, `savings_goal_movements`), motor `savingsGoalsService.js` (reservas, pacing, FX automático, gasto, cancelación con 3 modos de reembolso, invasión de ahorros), router `/api/savings-goals`, blindaje en `accounts.js`, `transactions.js`, `settings.js` y tests. | `DISEÑO` |
| **2** | **O2** | `docs/plan-objetivos/O2_pestana_objetivos_y_tarjetas.md` | `feat/objetivos-o2-frontend` | Nueva pestaña `"Objetivos"` en barra superior (`viewModes.js`, `Header.jsx`, `App.jsx`), vista `SavingsGoalsView.jsx`, tarjeta `SavingsGoalCard.jsx` con termómetro de ritmo y los 6 modales operativos (Crear/Editar, Aportar con FX, Retirar, Gastar desde Objetivo, Cancelar con resolución de gastos e Historial). | `DISEÑO` |
| **3** | **O3** | `docs/plan-objetivos/O3_integracion_cuentas_alertas_y_telegram.md` | `feat/objetivos-o3-integracion` | Desglose `Total / Reservado / Disponible` en `AccountCard.jsx`, modal de confirmación de invasión de ahorros en Transferencias/Conversiones/Ajustes/Gastos en UI, y comando `/objetivos` + alerta de invasión con `[Deshacer]` en el Bot de Telegram. | `DISEÑO` |

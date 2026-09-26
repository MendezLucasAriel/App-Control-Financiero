# Plan de Implementación (revisión Opus): Cuentas, Inversiones y Planificador de Estrategias

> Revisión crítica de `implementation_plan.md` (Antigravity) contrastada contra el código actual del repo.
> Fecha: 2026-09-25. **No se commiteó nada**: este documento es solo una propuesta.

---

## 0. Resumen ejecutivo

### 0.1 Mi opinión en una línea
El plan original tiene **muy buen alcance funcional y la matemática de PPP/PnL está bien** (verifiqué los casos de prueba: 150,15 → 160,15 → PnL 98,25 son correctos), pero **el modelo de datos guarda estado mutable en vez de un historial**. Eso es lo que más problemas va a traer: descuadres de saldos, trades imposibles de corregir y posiciones que "no cierran" por errores de coma flotante. Además, el módulo nuevo queda **aislado del ledger de ingresos/gastos que ya existe**, y entonces la app tendría dos "verdades" sobre cuánta plata hay.

Mi propuesta mantiene la visión del plan (cuentas unificadas, bimonetario, PPP, dólar promedio, estrategias), pero cambia el **cómo** en 5 puntos clave. También la divide en **4 fases que se pueden mergear por separado**, que es lo que conviene en un repo compartido.

### 0.2 Debilidades encontradas

| # | Severidad | Debilidad del plan original | Por qué es un problema | Propuesta |
|---|:---:|---|---|---|
| D1 | 🔴 Alta | **Saldos y posiciones como campos mutables** (`account_balances.balance`, `investment_assets.quantity/avg_buy_price/total_invested`) | Cada operación hace `UPDATE saldo = saldo ± x`. Si un paso falla a mitad o un trade se carga mal, el saldo queda descuadrado **para siempre** y no hay forma de reconstruirlo. El plan tampoco prevé editar ni borrar trades, transferencias o conversiones, y en una app de uso diario los errores de carga son seguros. | **Ledger de movimientos** (`account_movements`): el saldo es `SUM(amount)`. Las **posiciones se calculan re-procesando los trades** en orden cronológico. Borrar o editar una operación se reduce a borrar o editar su fila. |
| D2 | 🔴 Alta | **Precisión de 12 decimales sobre `REAL`** | Un `REAL` (double IEEE-754) tiene ~15-17 dígitos significativos. `123456.123456789012` se guarda como `123456.123456789`, y `50000000.000000000001` directamente como `50000000`. Con memecoins (millones de unidades) se pierden los decimales. Y `0.1 + 0.2 - 0.3 = 5.55e-17`: si vendés "todo", la posición **nunca queda en 0** y no se cierra (lo probé en Node). | **Cantidades como `TEXT` decimal** y aritmética con `big.js` en el backend. Los montos fiat siguen en `REAL`, igual que el resto de la app. |
| D3 | 🔴 Alta | **Isla contable**: las cuentas nuevas no se conectan con `transactions` | Hoy el saldo sale de `initial_balance + Σingresos − Σgastos` ([analytics.js:296](../server/routes/analytics.js:296), [analytics.js:418](../server/routes/analytics.js:418)) y `payment_method` es texto libre ("Mercado Pago", "Banco Santander"). Si cobrás el sueldo en BBVA, el saldo de BBVA en Inversiones no se mueve. Quedan dos números de "cuánta plata tengo" que no coinciden. | Fase 1: las cuentas se manejan con saldo inicial y ajustes manuales, y queda documentado que son dos vistas distintas (flujo mensual vs. patrimonio). Fase 4: `transactions.account_id` (nullable) para que ingresos y gastos impacten en la cuenta. |
| D4 | 🟠 Media | **Precio atado a la posición y no al instrumento** | `investment_assets` tiene `account_id` y `current_price`. Si tenés AAPL en IBKR y en Balanz, actualizar el precio implica tocar N filas. `strategy_allocations.asset_identifier` es texto libre ("Ticker o nombre"), sin FK, y se rompe con cualquier typo. | Separar el **instrumento** (`investment_assets`: ticker, ISIN, precio) de la **posición** (se calcula por `asset_id × account_id` a partir de los trades). Las estrategias referencian `asset_id` (FK) o una clase de activo. |
| D5 | 🟠 Media | **"Dólar promedio" mal definido** | El requisito dice "cotización promedio de la **tenencia actual**", pero la fórmula `ΣARS / ΣUSD de compras` es el promedio **histórico de todas las compras**. Ejemplo: compro 1000 USD a 1000, los vendo a 1100, compro 1000 USD a 1500. La fórmula del plan da 1250, pero la tenencia real me costó 1500. Además `effective_rate = from/to` se invierte cuando vendés USD (da 1/1200). | Tratar USD como un activo más y aplicarle **el mismo motor de PPP**: las ventas reducen la cantidad sin cambiar el promedio y generan un resultado por diferencia de cambio. La tasa se guarda **siempre normalizada como ARS por USD**. |
| D6 | 🟠 Media | **Ambigüedad en comisiones de transferencia** | El ER dice `amount_received = amount_sent − fee`, pero la sección de fórmulas dice "origen debita M + C". Son dos modelos contradictorios. | Guardar explícitamente `amount_debited` y `amount_credited`. La comisión es la diferencia y el ledger la registra como movimiento aparte. Esto cubre los dos casos. |
| D7 | 🟠 Media | **Faltan endpoints básicos** | No hay `GET` para listar trades, transferencias ni conversiones (la pestaña 4 los necesita). No hay `PUT`/`DELETE` para operaciones ni cuentas, ni forma de cargar el **saldo inicial** de una cuenta. `POST /strategies` hace "crear o editar", distinto del resto del repo (`PUT /:id`). | API completa (sección 4) separada en 3 routers. |
| D8 | 🟠 Media | **Sin transacciones SQL** | Un trade toca el trade, el saldo y la posición. Si algo tira error a mitad de camino quedan escrituras parciales. `node:sqlite` no tiene `db.transaction()` como better-sqlite3. | Helper `withTransaction(fn)` en `db.js`, con el mismo patrón `BEGIN/COMMIT/ROLLBACK` que ya usa el restore. |
| D9 | 🟡 Baja-Media | **Tipos de activo pensados "para EE.UU."** | Faltan **CEDEARs** y **FCI** (money market de MP/Ualá), muy comunes en Argentina. Los **bonos cotizan cada 100 VN** (AL30 a $80.000 son $800 por nominal), así que `qty × price` da 100 veces más. Los plazos fijos no tienen "precio": tienen capital, TNA y vencimiento. | Agregar `cedear`, `fci` y `other`. Agregar el campo `price_divisor` (1 por defecto, 100 para bonos). PF con `maturity_date` y `rate_tna` y valuación por devengamiento lineal. |
| D10 | 🟡 Baja-Media | **"Capital invertido" no es "dinero propio"** | Si sumás el costo de las posiciones abiertas, las ganancias reinvertidas inflan el "capital propio". `total_invested` además es redundante (siempre vale `qty × PPP`) y el plan no define qué pasa con él al vender. | Dos métricas separadas: **Costo base abierto** (`Σ qty × PPP`) y **Aportes netos** (plata que entró a cuentas de inversión desde afuera menos retiros). Rendimiento total = Valor actual − Aportes netos. |
| D11 | 🟡 Baja | **Seeds demo en `db.js`** | El patrón actual (`if count === 0 → insert`, [db.js:262](../server/db.js:262), [db.js:289](../server/db.js:289)) hace que si el usuario borra todas sus cuentas, **reaparezcan BBVA/IBKR al reiniciar**. | Las cuentas demo van en [server/scripts/seed_dummy_data.js](../server/scripts/seed_dummy_data.js), que ya existe para eso. No se agregan seeds de cuentas en `db.js`. |
| D12 | 🟡 Baja | **Todo en un solo router y un solo componente** | `investments.js` concentraría ~20 endpoints y `InvestmentsView.jsx` 4 sub-vistas y 3 modales. [analytics.js](../server/routes/analytics.js) ya tiene 900 líneas y [CapitalProjectionCard.jsx](../client/src/components/CapitalProjectionCard.jsx) 970. | Separar en `accounts.js`, `investments.js` y `strategies.js`, más `services/portfolio.js` con funciones puras y testeables. En el front, una subcarpeta `components/investments/`. |
| D13 | 🟡 Baja | **Sin tests automáticos** | El plan de verificación es 100% manual. La lógica de PPP, dólar promedio y rebalanceo es exactamente el tipo de código que conviene testear. | `node:test` (viene con Node, **cero dependencias**) sobre `services/portfolio.js`. |
| D14 | 🟡 Baja | **Selector de mes ignorado** | La app gira alrededor del mes del Header. El plan no dice qué pasa con el selector en la pestaña Inversiones. | v1: la pestaña muestra una foto "al día de hoy" con un badge explícito. Fase 4: "patrimonio al cierre del mes X" (posible gracias al ledger con fechas). |
| D15 | 🟡 Baja | **Seguridad** | Se suman datos todavía más sensibles (brokers, tenencias) con el CORS abierto de [index.js:29](../server/index.js:29) (SEC-01 del `SECURITY_AUDIT.md`). | Resolver SEC-01 y SEC-04 antes o junto con la Fase 1: son pocas líneas. |
| D16 | 🟡 Baja | **Estrategias: alcance y métricas sobreprometidas** | "Cartera real" no define qué cuentas cuentan: ¿la caja de ahorro del sueldo es parte de la cartera? El comparador de "diversificación" entre estrategias promete algo que sin historial de precios o correlaciones no se puede calcular. `target_annual_return_pct` no se usa en ningún cálculo. | Flag `accounts.include_in_portfolio`. El comparador muestra pesos lado a lado, desglose por clase y moneda, y el overlap entre estrategias. No promete métricas de riesgo. Se saca `target_annual_return_pct`, o queda como dato informativo. |

### 0.3 Lo que mantengo del plan original
- Concepto de **Cuentas/Entidades unificadas** (banco, billetera, broker, exchange, efectivo).
- Transferencias **solo en la misma moneda** y conversiones FX **dentro de una misma entidad**.
- Metadatos `ticker`, `isin`, `exchange`, `price_source`.
- **Método de Precio Promedio Ponderado** con comisiones incluidas en el costo, y PnL realizado y latente.
- Patrimonio **bimonetario** con toggle de consolidación.
- Estrategias con pesos objetivo que suman 100% y comparación Real vs. Objetivo.
- Los 5 casos de verificación del plan original (siguen siendo válidos y los agrego como tests).

### 0.4 Cambios respecto a la estructura existente del proyecto (y por qué)

Respeto las convenciones actuales: ES Modules, `node:sqlite` síncrono, `db.prepare()`, `try/catch` por ruta con respuesta `{ success, data }` / `{ success: false, error }`, `CREATE TABLE IF NOT EXISTS` en `initDatabase()`, Tailwind con tema `slate-950`, íconos `lucide-react`, gráficos `recharts`, UI en castellano y funciones cliente en `api.js`. **Los únicos desvíos son estos:**

| Cambio | Por qué |
|---|---|
| **Nueva subcarpeta** `client/src/components/investments/` | Hoy `components/` es plana, pero este módulo trae ~12 archivos nuevos. Meterlos sueltos duplicaría el tamaño de la carpeta y mezclaría dominios. La vista principal se importa igual desde `App.jsx`. |
| **3 routers** (`accounts.js`, `investments.js`, `strategies.js`) en lugar de 1 | Sigue la regla que ya existe de "un router por dominio" (categorías, gastos fijos y cuotas son routers separados). Las cuentas no son "inversiones": BBVA o Mercado Pago son cuentas de uso diario. |
| **Nuevo archivo** `server/services/portfolio.js` | Ya existe la carpeta `services/` (`geminiParser.js`). La lógica financiera pura queda fuera de los handlers de Express para poder testearla. |
| **Nueva dependencia** `big.js` (backend) | Es la forma segura de manejar 12 decimales (D2). Pesa ~6 KB y no tiene dependencias. Alternativa sin dependencias: `BigInt` escalado guardado como TEXT (más código propio). Hay que actualizar `DEPENDENCIES.md`. |
| **Script** `"test": "node --test server/"` en `package.json` raíz | Usa el runner nativo de Node 22, sin instalar nada. |
| **Helper** `withTransaction()` y `addColumnIfMissing()` en `db.js` | El primero garantiza atomicidad (D8). El segundo es para la migración de la Fase 4 (`ALTER TABLE transactions`), porque `CREATE TABLE IF NOT EXISTS` no agrega columnas a tablas existentes. |
| **Modales locales a la vista** (no globales en `App.jsx`) | Siguen el patrón de [InstallmentsView.jsx:504](../client/src/components/InstallmentsView.jsx:504) y [FixedExpensesView.jsx:474](../client/src/components/FixedExpensesView.jsx:474): solo se usan dentro de esa pestaña. `App.jsx` solo recibe el `import` y el `case`. |
| **Backup v1.2** | Se agregan las tablas nuevas con retrocompatibilidad: un backup v1.1 **preserva** las inversiones actuales, igual que hoy se preservan las cuotas con backups v1.0 ([settings.js:130](../server/routes/settings.js:130)). |

---

## 1. Decisiones de diseño clave

### 1.1 Ledger de movimientos en lugar de saldos mutables (resuelve D1, D6, D8)
Cada operación genera **una o más filas** en `account_movements`, con un monto con signo, y cada fila apunta a su origen (`ref_type` + `ref_id`):

| Operación | Movimientos generados |
|---|---|
| Saldo inicial / ajuste | 1 fila `opening` o `adjustment` (±) |
| Transferencia ARQ → IBKR 500 USD, comisión 3 | `transfer_out −500` (ARQ), `transfer_fee −3` (ARQ), `transfer_in +500` (IBKR) |
| Conversión 1.200.000 ARS → 1.000 USD en Balanz | `fx_out −1.200.000 ARS`, `fx_in +1.000 USD` (+ `fx_fee` si hubo) |
| Compra 10 AAPL a 150 + 1,50 | `trade_buy −1.501,50 USD` |
| Venta 5 AAPL a 180 − 1 | `trade_sell +899 USD` |
| Dividendo 12 USD (retención 3) | `yield +9 USD` |

- **Saldo** = `SELECT currency, SUM(amount) FROM account_movements WHERE account_id=? GROUP BY currency`.
- **Borrar una transferencia** = `DELETE` de la transferencia + `DELETE FROM account_movements WHERE ref_type='transfer' AND ref_id=?`, dentro de una transacción. No hay que "revertir" nada a mano.
- **Saldo a una fecha**: basta con agregar `AND date <= ?`. Esto habilita "patrimonio al cierre del mes" (D14).
- El rendimiento no es un problema: en una app personal son miles de filas, no millones. Si alguna vez hiciera falta, se agrega un índice.

### 1.2 Posiciones por replay de trades (resuelve D1, D4, D10)
`services/portfolio.js → replayPositions(trades)` recorre los trades de un `(asset_id, account_id)` **ordenados por `date, id`** y devuelve `{ quantity, avgCost, costBasis, realizedPnl, isClosed }`.
- Un trade cargado con fecha pasada, después de una venta, queda bien ubicado automáticamente.
- Borrar o editar un trade intermedio recalcula todo correctamente.
- Nada de lo derivado se persiste: `avg_buy_price`, `total_invested` y `realized_pnl` desaparecen como columnas.

### 1.3 Precisión decimal (resuelve D2)
- **Cantidades** (`asset_trades.quantity`): `TEXT` con el decimal exacto como string (`"0.000045123987"`).
- La **API recibe las cantidades como string**. Si viajan como número JSON, `JSON.parse` ya pierde precisión antes de llegar a la base.
- Toda la aritmética de cantidad y costo pasa por `big.js`. Los resultados monetarios se redondean al guardar (2 decimales en ARS/USD, 8 en USDT o cripto-moneda).
- Una posición se considera **cerrada si `quantity.eq(0)`**, con comparación exacta y sin epsilon.
- **Montos fiat** (saldos, precios, comisiones): siguen en `REAL`, igual que el resto de la app (`transactions.amount`). Cambiar todo el proyecto a enteros o centavos está fuera de alcance y no aporta demasiado.
- El frontend usa `<input type="text" inputMode="decimal">` para la cantidad, y la preview del PPP se hace con `Number` rotulada como "estimado". El backend es la autoridad.

### 1.4 Instrumento ≠ Posición (resuelve D4, D9)
- `investment_assets` = **catálogo de instrumentos**, con `UNIQUE(ticker, exchange)`. AAPL (NASDAQ, USD) y AAPL (BYMA, CEDEAR, ARS) son dos instrumentos distintos, y así debe ser porque cotizan distinto.
- La **posición** es la agregación de `asset_trades` por `(asset_id, account_id)`. El precio se actualiza una sola vez por instrumento.
- `price_divisor`: valuación = `qty × price / price_divisor`. Es 100 para bonos que cotizan cada 100 VN.

### 1.5 Multimoneda y cotización de referencia (resuelve D5 parcialmente)
- Monedas soportadas: `ARS`, `USD`, `USDT`. USDT se consolida como USD 1:1 por defecto (configurable).
- En Argentina hay muchos "dólares". Tabla `fx_rates(date, rate_type, ars_per_usd)` con `rate_type ∈ {oficial, mep, ccl, cripto, custom}`. El toggle de consolidación usa **la última cotización del tipo elegido** (setting `consolidation_rate_type`; **decidido: CCL por defecto, con opción Cripto**).
- El PnL de cada activo se muestra **en su moneda nativa**. En la vista consolidada se convierte con la cotización de referencia, con un aviso de que mezcla resultado del activo y variación del tipo de cambio.

### 1.6 Dólar promedio sobre la tenencia (resuelve D5)
- Se reutiliza `replayPositions()` tratando las conversiones como trades de un "activo USD": ARS→USD es una compra, USD→ARS una venta.
- Se considera el **grupo {USD, USDT}** de todas las cuentas juntas. Las transferencias entre cuentas no alteran el promedio.
- Tasa normalizada: `rate_ars_per_usd = monto_ARS / monto_USD`, sin importar la dirección de la operación.
- **Simplificación deliberada** (queda documentada en la UI): los USD que entran sin conversión (sueldo en USD, dividendos) o salen sin conversión (gastos en USD) **no afectan** el dólar promedio. Solo cuenta lo que compraste o vendiste.
- Métricas: `avg_rate` (de la tenencia), `usd_held_via_fx`, `realized_fx_result_ars` (resultado por las ventas de USD) y `unrealized_fx_result_ars` (contra la cotización de referencia actual).

### 1.7 Relación con el módulo existente de ingresos y gastos (resuelve D3)
- **Fases 1-3**: los dos mundos conviven sin tocarse. La pestaña Inversiones muestra **Patrimonio** (stock) y el Dashboard sigue mostrando **Flujo mensual**. Los textos de la UI lo aclaran para que nadie espere que coincidan.
- **Opcional en Fase 2**: al registrar un dividendo o cupón, checkbox *"Registrar también como ingreso"*. Crea una fila en `transactions` en la categoría **"Inversiones y Rentas"**, que ya existe en el seed ([db.js](../server/db.js), `defaultIncomes`), y guarda `asset_yields.transaction_id`.
- **Fase 4**: columna `transactions.account_id` (nullable, FK `ON DELETE SET NULL`), un selector de cuenta en QuickExpense/SmartUpload y un mapeo opcional de `payment_method` texto a cuenta. En esa fase las transacciones con cuenta generan un movimiento `ref_type='transaction'` en el ledger. **Nunca** al revés: una transferencia o un trade no es un ingreso ni un gasto.

---

## 2. Esquema de base de datos propuesto (`server/db.js`)

```mermaid
erDiagram
    accounts ||--o{ account_movements : "saldo = SUM(amount)"
    accounts ||--o{ account_transfers : "origen / destino"
    accounts ||--o{ currency_conversions : "opera FX"
    accounts ||--o{ asset_trades : "ejecuta"
    accounts ||--o{ asset_yields : "cobra"
    investment_assets ||--o{ asset_trades : "posición = replay(trades)"
    investment_assets ||--o{ asset_yields : "rentas"
    investment_assets ||--o{ strategy_allocations : "peso objetivo (opcional)"
    investment_strategies ||--o{ strategy_allocations : "define"
    transactions |o--o| asset_yields : "espejo opcional como ingreso"

    accounts {
        int id PK
        text name
        text type "bank|wallet|broker|exchange|cash"
        int include_in_portfolio "1 = cuenta para estrategia/aportes"
        text color
        text icon
        int is_active
        text notes
        text created_at
    }
    account_movements {
        int id PK
        int account_id FK
        text currency "ARS|USD|USDT"
        real amount "con signo"
        text kind "opening|adjustment|transfer_in|transfer_out|transfer_fee|fx_in|fx_out|fx_fee|trade_buy|trade_sell|yield"
        text ref_type "transfer|conversion|trade|yield|null"
        int ref_id
        text date "YYYY-MM-DD"
        text notes
    }
    account_transfers {
        int id PK
        int source_account_id FK
        int target_account_id FK
        text currency
        real amount_debited
        real amount_credited
        text date
        text notes
    }
    currency_conversions {
        int id PK
        int account_id FK
        text from_currency
        real from_amount
        text to_currency
        real to_amount
        real fee
        text fee_currency
        real rate_ars_per_usd "normalizada"
        text date
        text notes
    }
    fx_rates {
        int id PK
        text date
        text rate_type "oficial|mep|ccl|cripto|custom"
        real ars_per_usd
        text source "manual|dolarapi"
    }
    investment_assets {
        int id PK
        text ticker
        text name
        text asset_type "stock|cedear|etf|crypto|bond|fci|plazo_fijo|other"
        text currency "moneda de cotización"
        text isin
        text exchange
        text price_source "manual|coingecko|yahoo_finance|binance"
        real price_divisor "1 (100 bonos)"
        real current_price
        text last_price_date
        text maturity_date "PF/bonos"
        real rate_tna "PF"
        text notes
    }
    asset_trades {
        int id PK
        int asset_id FK
        int account_id FK
        text trade_type "buy|sell"
        text quantity "decimal exacto"
        real price
        real fee
        text date
        text notes
    }
    asset_yields {
        int id PK
        int asset_id FK
        int account_id FK
        text yield_type "dividend|coupon|interest|amortization|staking"
        real gross_amount
        real withholding_tax
        text currency
        int transaction_id FK "nullable"
        text date
        text notes
    }
    investment_strategies {
        int id PK
        text name
        text description
        text notes
        text created_at
    }
    strategy_allocations {
        int id PK
        int strategy_id FK
        int asset_id FK "nullable"
        text asset_type "nullable (bucket por clase, incluye 'cash')"
        real target_weight_pct
        text notes
    }
```

### Restricciones clave (SQL)
```sql
-- accounts
type TEXT NOT NULL CHECK(type IN ('bank','wallet','broker','exchange','cash')),

-- account_movements
currency TEXT NOT NULL CHECK(currency IN ('ARS','USD','USDT')),
FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
-- índices
CREATE INDEX IF NOT EXISTS idx_mov_account ON account_movements(account_id, currency, date);
CREATE INDEX IF NOT EXISTS idx_mov_ref     ON account_movements(ref_type, ref_id);

-- account_transfers
CHECK(source_account_id <> target_account_id),
CHECK(amount_debited >= amount_credited AND amount_credited > 0),

-- currency_conversions
CHECK(from_currency <> to_currency),

-- investment_assets
UNIQUE(ticker, exchange),

-- asset_trades
FOREIGN KEY (asset_id) REFERENCES investment_assets(id) ON DELETE RESTRICT,

-- strategy_allocations: exactamente uno de los dos
CHECK((asset_id IS NULL) <> (asset_type IS NULL)),
FOREIGN KEY (strategy_id) REFERENCES investment_strategies(id) ON DELETE CASCADE,
```
- `ON DELETE RESTRICT` en cuentas y activos: no se puede borrar una cuenta o un activo con historial. La UI ofrece **desactivar** (`is_active = 0`), igual que en gastos fijos.
- **Columnas del plan original que se eliminan** por ser derivadas: `account_balances` (tabla entera), `avg_buy_price`, `total_invested`, `quantity` en assets, `total_amount` y `realized_pnl` en trades, `effective_rate` (reemplazada por `rate_ars_per_usd`) y `target_annual_return_pct`.

---

## 3. Lógica financiera (fórmulas corregidas y completadas)

### 3.1 Compra (sin cambios respecto al original)
- Débito de liquidez = `N × P + C`
- `Q' = Q + N`
- `PPP' = (Q × PPP + N × P + C) / Q'`
- `CostBasis' = CostBasis + N × P + C` (= `Q' × PPP'`)

### 3.2 Venta (completado)
- Crédito de liquidez = `S × P − C`
- Costo atribuido = `S × PPP`
- `PnL realizado = (S × P − C) − S × PPP`
- `Q' = Q − S`. El **PPP no cambia**. `CostBasis' = CostBasis − S × PPP` (esto faltaba en el original).
- **Validación**: `S ≤ Q` a la fecha del trade (se valida en el replay). Si no se cumple, `400`.
- Si `Q' = 0` exacto (big.js), la posición queda cerrada y el PPP se resetea para una recompra futura.

### 3.3 Valuación y PnL latente
- `Valor = Q × precio / price_divisor`
- `PnL latente = Valor − CostBasis` (en % = `/ CostBasis`)
- **Plazo fijo**: `Valor = capital × (1 + TNA × días_transcurridos / 365)`, con tope en `maturity_date`.

### 3.4 Transferencia
- Origen: `−amount_credited` (`transfer_out`) y `−(amount_debited − amount_credited)` (`transfer_fee`, solo si es > 0).
- Destino: `+amount_credited` (`transfer_in`).

### 3.5 Conversión FX y dólar promedio
- `rate_ars_per_usd = monto_lado_ARS / monto_lado_USD`. **Siempre ARS por USD**, en cualquier dirección.
- La comisión se registra en su moneda (`fee_currency`), como un movimiento `fx_fee` separado. Para el dólar promedio, si la comisión es en ARS suma al costo, y si es en USD reduce los USD recibidos.
- Dólar promedio = `PPP` del replay de conversiones sobre {USD, USDT}. Ejemplo del plan original: 1.200.000/1.000 y 1.300.000/1.000 dan **1.250** (se mantiene).

### 3.6 Métricas de cartera
| Métrica | Definición |
|---|---|
| Costo base abierto | `Σ CostBasis` de las posiciones abiertas |
| Valor de mercado | `Σ Valor` |
| PnL latente | `Valor − Costo base abierto` |
| PnL realizado acumulado | `Σ PnL realizado` de las ventas |
| Rentas cobradas | `Σ (gross − withholding)` de los yields |
| **Aportes netos** | `Σ transfer_in` a cuentas con `include_in_portfolio=1` desde cuentas con `0`, **menos** el inverso, **más** los `opening/adjustment` de cuentas de cartera |
| **Resultado total** | `(Liquidez de cuentas de cartera + Valor de mercado) − Aportes netos` |

### 3.7 Estrategias: comparación y rebalanceo
- **Buckets reales**: cada posición abierta se asigna al bucket de su `asset_id` si la estrategia lo nombra; si no, al bucket de su `asset_type`; si tampoco, a "Sin asignar". La liquidez de las cuentas de cartera va al bucket `cash`.
- Todo se valúa en la **moneda base elegida** (ARS o USD, con la cotización de referencia).
- `peso_real = valor_bucket / total`, `desvío = peso_real − peso_objetivo`.
- **Rebalanceo total**: `ajuste_i = peso_obj_i × total − valor_i` (positivo = comprar, negativo = vender).
- **Rebalanceo solo con aporte X** (sin vender, que es el caso más común): se reparte X entre los buckets con déficit en proporción a su déficit, con `nuevo_total = total + X`. Es un agregado mío: es la pregunta que más te vas a hacer ("tengo 500 USD, ¿qué compro?").
- **Estrategia A vs. B**: tabla lado a lado, desglose por clase y por moneda, y **overlap** (`Σ min(wA_i, wB_i)`, entre 0% y 100%). No se calculan métricas de riesgo porque no hay historial de precios.
- Validación: `|Σ pesos − 100| ≤ 0.01` en el backend.

---

## 4. API REST

Convenciones del repo: `{ success: true, data }` / `{ success: false, error }`, códigos 400/404/500, `try/catch` por handler. Uso siempre `error` para los 400 (hoy hay rutas que devuelven `message`, como [transactions.js](../server/routes/transactions.js), y conviene no seguir esa inconsistencia).

### 4.1 `server/routes/accounts.js` → `/api/accounts`
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/` | Cuentas con `balances: { ARS, USD, USDT }`. Con `?with_assets=1` suma la valuación de activos en custodia |
| POST | `/` | Alta de cuenta. Acepta `opening_balances: [{currency, amount, date}]` opcional |
| PUT | `/:id` | Editar nombre, tipo, flags y notas |
| DELETE | `/:id` | Borra si no tiene movimientos; si tiene, `409` con sugerencia de desactivar |
| POST | `/:id/adjustments` | Ajuste manual de saldo (`currency`, `amount` ±, `date`, `notes`) |
| GET | `/movements` | Ledger filtrable (`account_id`, `currency`, `from`, `to`, `kind`) |
| GET / POST | `/transfers` | Listar / crear transferencia |
| DELETE | `/transfers/:id` | Borra la transferencia y sus movimientos (atómico) |
| GET / POST | `/conversions` | Listar / crear conversión FX |
| DELETE | `/conversions/:id` | Borra la conversión y sus movimientos (atómico) |
| GET / POST | `/fx-rates` | Historial / alta de cotización de referencia |
| GET | `/usd-stats` | Dólar promedio de la tenencia, USD vía FX, resultado FX realizado y latente |
| GET | `/net-worth?base=ARS\|USD&rate_type=ccl` | Subtotal ARS, subtotal USD, consolidado y desglose por cuenta y por tipo |

### 4.2 `server/routes/investments.js` → `/api/investments`
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/assets` | Catálogo de instrumentos (filtros `asset_type`, `currency`, `q`) |
| POST / PUT | `/assets`, `/assets/:id` | Alta / edición de instrumento |
| PUT | `/assets/:id/price` | Actualizar cotización (`price`, `date`) |
| DELETE | `/assets/:id` | Solo si no tiene trades (`409` si tiene) |
| GET | `/positions` | Posiciones por replay (`account_id`, `asset_type`, `include_closed`) con qty, PPP, costo, valor y PnL |
| GET | `/trades` | Historial (`asset_id`, `account_id`, `from`, `to`) con PnL realizado calculado |
| POST | `/trades` | Compra/venta. `quantity` **como string**. Valida saldo de títulos (400) y liquidez (warning, no bloquea: los brokers permiten margen) |
| PUT / DELETE | `/trades/:id` | Editar / borrar. Re-valida que el replay siga siendo consistente (no quedar con ventas en descubierto) |
| GET / POST / DELETE | `/yields`, `/yields/:id` | Rentas. `mirror_as_income: true` crea el ingreso espejo |
| GET | `/summary?base=USD` | Costo base, valor, PnL latente y realizado, rentas, aportes netos y resultado total |

### 4.3 `server/routes/strategies.js` → `/api/strategies`
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/` | Estrategias con sus asignaciones |
| GET | `/:id` | Detalle |
| POST | `/` | Crear (con `allocations[]`, validando la suma de 100) |
| PUT | `/:id` | Editar. Reemplaza las asignaciones dentro de una transacción |
| DELETE | `/:id` | Eliminar (cascade de asignaciones) |
| GET | `/:id/compare?against=portfolio\|<strategyId>&base=USD` | Desvíos Real vs. Objetivo, o A vs. B con overlap |
| POST | `/:id/rebalance` | `{ contribution, allow_sells, base }` → lista de compras/ventas sugeridas |

### 4.4 `server/index.js`
```js
import accountsRouter from './routes/accounts.js';
import investmentsRouter from './routes/investments.js';
import strategiesRouter from './routes/strategies.js';
// ...
app.use('/api/accounts', accountsRouter);
app.use('/api/investments', investmentsRouter);
app.use('/api/strategies', strategiesRouter);
```

---

## 5. Backend: desglose de archivos

| Archivo | Tipo | Contenido |
|---|---|---|
| `server/db.js` | MODIFY | Tablas nuevas + índices en `initDatabase()`. Helpers exportados: `withTransaction(fn)` y `addColumnIfMissing(table, col, ddl)`. **Sin seeds de cuentas.** |
| `server/services/portfolio.js` | NEW | Funciones **puras** (sin `db`): `replayPositions`, `valuate`, `computeUsdAverage`, `bucketize`, `compareAllocations`, `suggestRebalance`, `strategyOverlap`. |
| `server/services/portfolio.test.js` | NEW | Tests con `node:test` + `node:assert` (sección 9). |
| `server/utils/decimal.js` | NEW | Wrapper fino de `big.js`: `dec()`, `roundMoney(x, currency)`, `isZero()`, `toStr()`. |
| `server/utils/ledger.js` | NEW | `insertMovements(refType, refId, rows)`, `deleteMovementsFor(refType, refId)`, `getBalances(accountId, {until})`. |
| `server/routes/accounts.js` | NEW | Sección 4.1 |
| `server/routes/investments.js` | NEW | Sección 4.2 |
| `server/routes/strategies.js` | NEW | Sección 4.3 |
| `server/routes/settings.js` | MODIFY | Backup/restore v1.2 (sección 7) + settings `consolidation_rate_type`, `usdt_as_usd`. |
| `server/index.js` | MODIFY | Registrar routers. **Recomendado**: aplicar la mitigación SEC-01 (CORS restringido a localhost:5173/3001) y SEC-04 (`listen(PORT, '127.0.0.1')`). |
| `server/scripts/seed_dummy_data.js` | MODIFY | Cuentas demo (BBVA, ARQ, IBKR, Binance, Mercado Pago) + trades de ejemplo. |
| `package.json` | MODIFY | `big.js` en `dependencies` y script `"test": "node --test server/"`. |

Esqueleto del helper transaccional (mismo patrón que [settings.js](../server/routes/settings.js)):
```js
export function withTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
```

---

## 6. Frontend: diseño y componentes

### 6.1 Integración
- **`Header.jsx`**: nueva pestaña `investments` ("Patrimonio & Inversiones", ícono `Landmark` de lucide) después de "Compras en Cuotas". Estilo activo `bg-emerald-600` para diferenciarla, así como cuotas usa `bg-purple-600`.
- **`App.jsx`**: `import InvestmentsView from './components/investments/InvestmentsView'` + `{activeTab === 'investments' && <InvestmentsView refreshKey={refreshKey} />}`. No hay modales globales nuevos.
- **`services/api.js`**: una función por endpoint, con el mismo estilo actual (`fetch` + `res.json()`), agrupadas bajo el comentario `// --- Accounts / Investments / Strategies ---`.
- **`utils/format.js`**: agregar
  - `formatMoney(amount, currency)`: `$ 1.234,56` para ARS, `US$ 1.234,56` para USD y `₮ 1.234,56` para USDT. Hoy `formatCurrency` usa `$` para todo, lo que es ambiguo en una vista bimonetaria.
  - `formatQuantity(str, maxDecimals = 12)`: recibe el string, corta los ceros a la derecha y agrupa miles con `es-AR`.
  - `formatPct(x, signed = true)`.

### 6.2 Estructura de componentes
```text
client/src/components/investments/
├── InvestmentsView.jsx        # Contenedor: sub-pestañas, carga de datos, badge "al día de hoy"
├── NetWorthPanel.jsx          # Sub-tab 1: Patrimonio + grilla de cuentas
├── AccountCard.jsx            # Tarjeta de entidad
├── PortfolioTable.jsx         # Sub-tab 2: posiciones + métricas
├── StrategyPlanner.jsx        # Sub-tab 3: lista de estrategias + comparador + rebalanceo
├── OperationsHistory.jsx      # Sub-tab 4: trades / transferencias / FX / rentas + panel dólar promedio
└── modals/
    ├── AccountModal.jsx       # Alta/edición de cuenta + saldos iniciales
    ├── TradeModal.jsx         # Compra/venta con preview de PPP
    ├── TransferModal.jsx      # Transferencia con preview de débito/crédito
    ├── ConversionModal.jsx    # FX con tasa implícita en vivo
    ├── YieldModal.jsx         # Dividendo/cupón con checkbox "registrar como ingreso"
    ├── PriceUpdateModal.jsx   # Actualización rápida de cotización
    └── StrategyModal.jsx      # Editor de pesos con barra de suma 100%
```
Los modales reutilizan el contenedor de siempre: `fixed inset-0 z-50 … bg-black/75 backdrop-blur-sm` con tarjeta `bg-slate-900 border-slate-800 rounded-2xl`.

### 6.3 Wireframes

**Sub-tab 1: Patrimonio y Entidades**
```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Patrimonio neto            [ ARS | USD | Consolidado ▾ CCL 1.250 ✎ ]     │
│ ┌────────────────┐ ┌────────────────┐ ┌──────────────────────────────┐   │
│ │ Subtotal ARS   │ │ Subtotal USD   │ │ Consolidado (USD @CCL)       │   │
│ │ $ 3.450.000    │ │ US$ 12.340     │ │ US$ 15.100   ▲ 4,2% vs aport.│   │
│ │ liq. 2,1M      │ │ liq. 1.200     │ │                              │   │
│ │ activos 1,3M   │ │ activos 11.140 │ │                              │   │
│ └────────────────┘ └────────────────┘ └──────────────────────────────┘   │
│ [+ Cuenta]  [⇄ Transferir]  [💱 Convertir]  [✎ Ajustar saldo]            │
│ ┌─ BBVA · Banco ───────┐ ┌─ IBKR · Broker ◆ ────┐ ┌─ Binance · Exch ◆ ─┐  │
│ │ ARS $ 1.800.000      │ │ USD US$ 850          │ │ USDT ₮ 350         │  │
│ │ USD US$ 0            │ │ Activos US$ 10.200   │ │ Activos US$ 940    │  │
│ └──────────────────────┘ └──────────────────────┘ └────────────────────┘  │
│  ◆ = incluida en cartera (include_in_portfolio)                          │
└──────────────────────────────────────────────────────────────────────────┘
```

**Sub-tab 2: Portafolio**
```text
┌ Costo base US$ 9.800 │ Valor US$ 11.140 │ Latente +US$ 1.340 (+13,7%) │ Realizado +US$ 98 │ Rentas US$ 42 ┐
[Todos][Acciones][CEDEAR][ETF][Cripto][Bonos][FCI][PF]   Cuenta ▾   ☐ mostrar cerradas   [+ Operar]
Ticker │ Cuenta │ Cantidad        │ PPP     │ Precio  (fecha)  │ Costo   │ Valor   │ PnL        │ ⋯
VOO    │ IBKR   │ 12,5            │ 402,10  │ 455,00 (24/09) ✎ │ 5.026   │ 5.687   │ +661 +13%  │ Comprar/Vender
BTC    │ Binance│ 0,000045123987  │ 76.081  │ 71.200 (25/09) ✎ │ 3,43    │ 3,21    │ −0,22 −6%  │ ⋯
AL30D  │ Balanz │ 1.000 VN        │ 58,20*  │ 61,30  (/100)    │ 582     │ 613     │ +31        │ ⋯
```
- Precio con fecha y color ámbar si tiene más de 7 días (aviso de "precio viejo").
- Fila expandible: historial de trades de esa posición.

**Sub-tab 3: Planificador de Estrategias**
```text
┌ Estrategias ─────────┐ ┌ Comparar: [All-Weather ▾] vs [Cartera real ▾]  Base [USD] ────────┐
│ ● All-Weather 2026   │ │ Barras horizontales agrupadas (objetivo vs real) por bucket        │
│ ○ Agresiva Tech      │ │  VOO   ████████ 40%  ██████████ 48%  +8,0 ▲                        │
│ ○ Conservadora RF    │ │  Bonos ██████ 30%    ████ 21%        −9,0 ▼                        │
│ [+ Nueva]            │ │  Cripto███ 15%       ███ 14%         −1,0                          │
│                      │ │  Cash  ███ 15%       ███ 17%         +2,0                          │
│                      │ ├─ Rebalancear ──────────────────────────────────────────────────── │
│                      │ │ Aporte: [US$ 500 ]  ☐ permitir ventas   → Comprar Bonos US$ 455 …  │
└──────────────────────┘ └────────────────────────────────────────────────────────────────────┘
```
- En modo A vs. B: la misma tabla + indicador "Overlap 62%" + dos donuts (por clase y por moneda).
- En `StrategyModal`, la barra de progreso de la suma se pone roja si es ≠ 100% y el botón Guardar queda deshabilitado.
- Uso barras horizontales en lugar de radar: un radar con 3-4 ejes deforma mucho la lectura, y las barras con el desvío en número se leen mejor. Si se quiere, el radar puede quedar como alternativa.

**Sub-tab 4: Historial**
- Segmented control `Trades | Transferencias | FX | Rentas | Movimientos (ledger)`, con tablas filtrables por cuenta y fecha, y botón borrar con confirmación.
- En FX, un panel lateral **Dólar promedio**: `1.250 ARS/USD`, `USD vía FX: 1.500`, `Resultado FX realizado: +$75.000`, `Latente vs CCL: …`, más un gráfico de línea de las tasas de cada compra con la línea del promedio.

### 6.4 Selector de mes del Header
- **v1**: la pestaña ignora el mes y muestra el badge *"Foto al día de hoy"*. El selector sigue visible porque es global, pero no afecta esta vista.
- **Fase 4**: modo "Al cierre de {mes}". El ledger con `date <= fin_de_mes` da la liquidez, y la valuación usa el último precio `<= fin_de_mes` (requiere `asset_prices`, ver sección 10).

---

## 7. Backup / Restore (`server/routes/settings.js`)
- `version: '1.2'`. Se exportan `accounts`, `account_movements`, `account_transfers`, `currency_conversions`, `fx_rates`, `investment_assets`, `asset_trades`, `asset_yields`, `investment_strategies` y `strategy_allocations`.
- Restore: si `Array.isArray(backupData.accounts)`, se borran y reinsertan las tablas nuevas **en orden de dependencias** (hijas primero en el DELETE, padres primero en el INSERT). Si el backup es v1.0/1.1, **se preservan** las tablas de inversiones, con el mismo criterio que `hasInstallmentsInBackup`.
- `stats` de respuesta: se agregan conteos y `investments_preserved`.
- Las `quantity` viajan como string en el JSON y no se convierten a Number.

---

## 8. Fases de implementación

Cada fase es **mergeable y usable por sí sola**, con su propio PR. Así los dos pueden trabajar en paralelo y revisar cambios chicos.

| Fase | Entregable | Archivos principales | Tamaño |
|---|---|---|:---:|
| **0. Base** | `withTransaction`, `addColumnIfMissing`, `utils/decimal.js`, `big.js`, script de test, fix SEC-01/SEC-04 | `db.js`, `index.js`, `package.json`, `DEPENDENCIES.md` | S |
| **1. Cuentas y liquidez** | Cuentas, ledger, saldos iniciales y ajustes, transferencias, conversiones FX, `fx_rates`, dólar promedio, patrimonio (solo liquidez). Pestaña con sub-tabs 1 y 4 (Transferencias/FX). Backup v1.2 parcial | `accounts.js`, `ledger.js`, `portfolio.js` (FX), `NetWorthPanel`, `AccountCard`, `Account/Transfer/ConversionModal`, `OperationsHistory` | M |
| **2. Inversiones** | Catálogo de instrumentos, trades con replay, PnL, rentas (+ ingreso espejo), valuación, `summary`, sub-tab 2. Patrimonio incluye activos | `investments.js`, `portfolio.js` (replay), `PortfolioTable`, `Trade/Yield/PriceUpdateModal` | L |
| **3. Estrategias** | CRUD, comparación Real vs. Objetivo y A vs. B, rebalanceo con aporte, sub-tab 3 | `strategies.js`, `portfolio.js` (buckets), `StrategyPlanner`, `StrategyModal` | M |
| **4. Integración (opcional)** | `transactions.account_id`, selector de cuenta en los modales de gasto/ingreso, KPI "Patrimonio neto" en el Dashboard, `asset_prices` + vista histórica por mes, precios automáticos (CoinGecko para cripto, dolarapi.com para FX) | `db.js` (migración), `transactions.js`, `QuickExpenseModal`, `SmartUploadModal`, `DashboardView` | L |

**Al cerrar cada fase**: actualizar `PROJECT_INDEX.md` (lo exige su protocolo), `DEPENDENCIES.md` si cambió algo y la sección de funcionalidades del `README.md`.

---

## 9. Plan de verificación

### 9.1 Tests automáticos (`npm test` → `node --test server/`)
Sobre las funciones puras de `services/portfolio.js`:

| # | Caso | Esperado |
|---|---|---|
| T1 | Los 3 trades de AAPL del plan original | PPP 150,15 → 160,15; PnL venta 98,25; PPP restante 160,15; CostBasis 2.402,25 |
| T2 | Compra `"0.000045123987"` BTC a 65.000 + 0,50 | Cantidad exacta `"0.000045123987"`; costo base 3,433059155 (2,933059155 + 0,50); PPP ≈ 76.080,58 |
| T3 | Compra 0,1 + 0,2 y venta 0,3 | `quantity === "0"` y posición **cerrada** (el caso que falla con REAL) |
| T4 | Compra `"123456789.123456789012"` SHIB | Se preservan todos los dígitos |
| T5 | Venta mayor a la tenencia | Error de validación |
| T6 | Trade con fecha anterior a una venta ya cargada | El replay reordena y el PnL de la venta cambia correctamente |
| T7 | Borrar el trade intermedio | PPP recalculado = como si nunca hubiera existido |
| T8 | FX 1.200.000/1.000 y 1.300.000/1.000 | Dólar promedio 1.250 |
| T9 | FX compra 1.000@1.000, venta 1.000@1.100, compra 1.000@1.500 | Dólar promedio **1.500** (el plan original daba 1.250); resultado realizado +100.000 ARS |
| T10 | FX USD→ARS | `rate_ars_per_usd` > 1, nunca invertida |
| T11 | Bono AL30D 1.000 VN a 61,30 con `price_divisor` 100 | Valor 613 |
| T12 | Estrategia 40/30/15/15 vs. cartera | Desvíos correctos; la suma de pesos reales es 100% |
| T13 | Rebalanceo con aporte 500 y sin ventas | Σ compras = 500; solo en buckets con déficit |
| T14 | Estrategia con pesos que suman 99,99 / 100,02 | Acepta / rechaza (tolerancia 0,01) |
| T15 | Overlap de A = B | 100% |

### 9.2 Pruebas manuales / de integración
1. **Transferencia** ARQ→IBKR: `amount_debited` 503 y `amount_credited` 500. ARQ baja 503, IBKR sube 500 y en el ledger aparecen 3 movimientos. Borrar la transferencia devuelve los saldos originales.
2. **Transferencia a la misma cuenta** → 400. **Monedas distintas** → 400.
3. **Atomicidad**: forzar un error después de insertar el trade (por ejemplo, un `asset_id` inexistente en los movimientos) y verificar que no queda nada persistido.
4. **Backup v1.2 → restore**: los saldos, posiciones y estrategias quedan idénticos. **Restore de un backup v1.1**: las inversiones se preservan.
5. **Borrar una cuenta con historial** → 409 con opción de desactivar.
6. **UI**: la vista funciona con 0 cuentas (estado vacío con CTA), el toggle de consolidación cambia todos los totales y las cantidades cripto se muestran con 12 decimales sin notación científica.
7. **Build**: `npm run build` sin errores y `npm --prefix client run lint` (oxlint) limpio.

---

## 10. Fuera de alcance (anotado para después)
- **Historial de precios** (`asset_prices`) y gráfico de evolución del patrimonio. Queda para la Fase 4, y el ledger ya deja la base preparada.
- **Métricas de rendimiento avanzadas** (TWR, TIR/XIRR, volatilidad, correlaciones).
- **Impuestos** (Bienes Personales, cedular, FIFO vs. PPP a fines fiscales). El replay permite cambiar de método de costeo en el futuro sin tocar el esquema.
- **Amortizaciones de bonos** que devuelven capital: en v1 se registran como `yield_type = 'amortization'` sin ajustar el costo base (queda la limitación documentada).
- **Staking y airdrops**: en v1 se cargan como compra con precio 0 (baja el PPP, que es lo correcto contablemente).
- **Importación de extractos de brokers** (CSV de IBKR/Binance) o lectura con Gemini, reutilizando `geminiParser.js`.

---

## 11. Decisiones tomadas (2026-09-26)
1. **Aritmética decimal**: se usa `big.js`.
2. **Compra sin liquidez**: se **avisa** y se guarda igual (el mismo criterio se aplica a transferencias y conversiones).
3. **USDT**: se consolida 1:1 con USD por defecto, configurable con el setting `usdt_usd_rate`.
4. **Integración con `transactions`**: **sí**. El vínculo es por id (`transactions.account_id`) y el texto `payment_method` se mapea con la tabla `payment_method_accounts`. Si la cuenta no existe, se crea desde la pantalla de vinculación.
5. **Dólar de referencia**: **CCL** (default) o **Cripto**, elegible desde la UI.

> La especificación ejecutable fase por fase, pensada para que la implemente un agente, está en [`docs/plan-inversiones/`](plan-inversiones/00_FLUJO_DE_TRABAJO.md). Si hay diferencias con este documento, **manda `docs/plan-inversiones/`**. Esa especificación ajusta algunos detalles de este diseño: no hay columna `icon` en `accounts`, no se agregan seeds demo de cuentas y el tipo `staking` de rentas se reemplaza por una compra a precio 0.

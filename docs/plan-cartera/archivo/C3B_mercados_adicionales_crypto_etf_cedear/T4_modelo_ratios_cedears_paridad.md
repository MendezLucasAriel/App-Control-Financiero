# C3B · Tarea T4: Modelo de Ratios de CEDEARs y Valuación Local (`server/db.js`, `server/services/cedearValuation.js`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `feat(cartera-c3b): T4 modelo de ratios de cedears y calculo de paridad`

---

## 1. Prerrequisitos

- [x] Motor SQLite `server/db.js` operativo.
- [x] Utilidades decimales en `server/utils/decimal.js`.

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `server/db.js` | MODIFICAR | Crear tabla `cartera_cedear_ratios` e insertar ratios de referencia de forma idempotente |
| `server/services/cedearValuation.js` | CREAR | Función pura para cálculo de paridad teórica, dólar implícito y spread vs CCL |

---

## 3. Instrucciones detalladas

### 3.1 DDL y Semilla en `server/db.js`
1. Agregar en la sección de esquema de Cartera:
   ```sql
   CREATE TABLE IF NOT EXISTS cartera_cedear_ratios (
     ticker TEXT PRIMARY KEY,
     underlying_ticker TEXT NOT NULL,
     ratio_cedear INTEGER NOT NULL,
     ratio_underlying INTEGER NOT NULL DEFAULT 1,
     updated_at TEXT DEFAULT (datetime('now'))
   );
   ```
2. Insertar de manera idempotente (`INSERT OR IGNORE`) los ratios oficiales más comunes:
   - `AAPL`: 10:1
   - `SPY`: 20:1
   - `QQQ`: 20:1
   - `MELI`: 60:1
   - `NVDA`: 8:1
   - `MSFT`: 30:1
   - `KO`: 5:1
   - `AMZN`: 144:1
   - `GOOGL`: 58:1
   - `TSLA`: 15:1

### 3.2 Lógica Pura en `server/services/cedearValuation.js`
Implementar y exportar `calculateCedearParity({ cedearPriceArs, underlyingPriceUsd, cclRate, ratioCedear, ratioUnderlying = 1 })`:
- Validar que todos los valores sean numéricos positivos finitos y que `ratioCedear > 0`, `underlyingPriceUsd > 0` y `cclRate > 0`.
- **Precio Teórico en ARS**:
  $$ \text{theoreticalPriceArs} = \frac{\text{underlyingPriceUsd} \times \text{cclRate} \times \text{ratioUnderlying}}{\text{ratioCedear}} $$
- **Dólar Implícito del CEDEAR**:
  $$ \text{implicitUsd} = \frac{\text{cedearPriceArs} \times \text{ratioCedear}}{\text{underlyingPriceUsd} \times \text{ratioUnderlying}} $$
- **Paridad Porcentual**:
  $$ \text{parityPct} = \left(\frac{\text{cedearPriceArs}}{\text{theoreticalPriceArs}}\right) \times 100 $$
- **Spread / Desvío frente al CCL oficial**:
  $$ \text{spreadPct} = \left(\frac{\text{implicitUsd} - \text{cclRate}}{\text{cclRate}}\right) \times 100 $$
- Retornar objeto redondeado: `{ theoreticalPriceArs: roundMoney(th, 'ARS'), implicitUsd: roundMoney(imp, 'USD'), parityPct: Number(parity.toFixed(2)), spreadPct: Number(spread.toFixed(2)) }`.

---

## 4. Verificación

- `npm test` en verde.
- Verificar casos con valores conocidos (ej: subyacente \$100, ratio 10:1, CCL \$1.200 -> teórico \$12.000).

# Resultado del Spike de Proveedores de Mercado (Fase C2 · T1)

> **Fecha:** 2026-10-17  
> **Rama:** `feat/cartera-c2-precios`  
> **Objetivo:** Validar endpoints de Finnhub (`/quote`) y Alpha Vantage (`GLOBAL_QUOTE`, `OVERVIEW`, `INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`), verificando presencia de campos, comportamiento con símbolos inexistentes/ETFs y estado de la API key gratuita sin exponer claves.

---

## 1. Resumen Ejecutivo y Veredicto

> [!CAUTION]
> **REGLA DE CORTE ACTIVADA (§3.4 de T1_spike_proveedores.md)**  
> El endpoint `OVERVIEW` de Alpha Vantage devolvió un mensaje de endpoint premium (`"This is a premium endpoint"`).  
> Por el contrario:
> - **Finnhub `/quote`** funciona perfectamente para precios en tiempo real y timestamps.
> - **Alpha Vantage `INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW` y `GLOBAL_QUOTE`** están 100% operativos en el plan gratuito con 81 trimestres de historia.
> - Se requiere decisión de arquitectura antes de T2/T3 para el mapeo de `overviewToSnapshot` (ej. complementar con Finnhub `/stock/profile2` y `/stock/metric?metric=all`, ambos operativos y gratuitos).

---

## 2. Respuestas a las Preguntas de la Especificación

### 2.1 ¿`/quote` de Finnhub trae `c` y `t`? ¿Qué devuelve para un ticker inexistente (`c: 0`)?
- **AAPL (Símbolo válido):**
  - Status HTTP: `200 OK`.
  - Campos devueltos: `c`, `d`, `dp`, `h`, `l`, `o`, `pc`, `t`.
  - Ejemplo observado: `c = 343.46`, `t = 1792180800` (timestamp UNIX en segundos), `d = 1.46`, `dp = 0.4269%`, `pc = 342.00`.
- **ZZZZZZ (Símbolo inexistente):**
  - Status HTTP: `200 OK`.
  - Campos devueltos: `c: 0`, `t: 0`, `d: null`, `dp: null`, `h: 0`, `l: 0`, `o: 0`, `pc: 0`.
  - **Confirmación:** La detección de ticker inválido en Finnhub `/quote` mediante `c === 0` o `t === 0` es válida y consistente.

---

### 2.2 Para `AAPL`, ¿las 5 funciones de Alpha Vantage devolvieron datos o respondieron `Information`?
| Función Alpha Vantage | Status | Estructura devuelta | ¿Es gratuito? | Observaciones |
| :--- | :---: | :--- | :---: | :--- |
| `GLOBAL_QUOTE` | 200 | Objeto con clave `"Global Quote"` conteniendo los 10 campos (`01. symbol` a `10. change percent`) | **SÍ** | Operativo con key gratuita. Trae `05. price` y `07. latest trading day`. |
| `INCOME_STATEMENT` | 200 | Claves `symbol`, `annualReports`, `quarterlyReports` (81 trimestres) | **SÍ** | Operativo con key gratuita. 26 campos por reporte trimestral. |
| `BALANCE_SHEET` | 200 | Claves `symbol`, `annualReports`, `quarterlyReports` (81 trimestres) | **SÍ** | Operativo con key gratuita. 38 campos por reporte trimestral. |
| `CASH_FLOW` | 200 | Claves `symbol`, `annualReports`, `quarterlyReports` (81 trimestres) | **SÍ** | Operativo con key gratuita. 30 campos por reporte trimestral. |
| `OVERVIEW` | 200 | Objeto con clave única `Information` | **NO** | Devuelve: `"Thank you for using Alpha Vantage! This is a premium endpoint. You may subscribe to any of the premium plans at https://www.alphavantage.co/premium/ to instantly unlock all premium endpoints"`. |

---

### 2.3 ¿Existen todos los campos usados por `overviewToSnapshot` y `statementsToMetrics`?

#### A. Estados Contables (`statementsToMetrics`) — **100% COMPLETOS en Alpha Vantage**
En `quarterlyReports[0]` de los 3 estados contables se verificó la existencia exacta de todos los campos requeridos:
- **`INCOME_STATEMENT`**:
  - `fiscalDateEnding`: presente.
  - `ebit`: presente.
  - `ebitda`: presente.
  - `interestExpense`: presente.
  - `incomeBeforeTax`: presente.
  - `incomeTaxExpense`: presente.
- **`BALANCE_SHEET`**:
  - `fiscalDateEnding`: presente.
  - `totalShareholderEquity`: presente.
  - `shortLongTermDebtTotal`: presente.
  - `cashAndCashEquivalentsAtCarryingValue`: presente.
  - `cashAndShortTermInvestments`: presente.
  - `commonStockSharesOutstanding`: presente.
- **`CASH_FLOW`**:
  - `fiscalDateEnding`: presente.
  - `operatingCashflow`: presente.
  - `capitalExpenditures`: presente.

#### B. Snapshot de Fundamentales (`overviewToSnapshot`)
- En Alpha Vantage `OVERVIEW`: **NO disponibles** al ser endpoint premium.
- **Alternativa verificada en el spike:**
  Finnhub en su plan gratuito dispone de:
  - `/stock/profile2`: `shareOutstanding`, `marketCapitalization`, `finnhubIndustry`, `currency`, `name`.
  - `/stock/metric?metric=all`: 133 métricas, incluyendo `beta`, `peTTM`, `peNormalizedAnnual`, `epsTTM`, `52WeekHigh`, `52WeekLow`, `dividendYieldIndicatedAnnual`, `roaTTM`, `roeTTM`.
  - Alpha Vantage `BALANCE_SHEET`: ya contiene `commonStockSharesOutstanding`.

---

### 2.4 ¿Qué devuelve `OVERVIEW` para `SPY`?
- Devuelve el mismo payload con la clave `Information`:
  `{ "Information": "Thank you for using Alpha Vantage! This is a premium endpoint. You may subscribe to any of the premium plans at https://www.alphavantage.co/premium/ to instantly unlock all premium endpoints" }`.

---

### 2.5 ¿El texto de `Information` distingue límite diario / por segundo?
- Con un delay de 2.5s entre llamadas no se disparó el rate limit (25 req/día, 1 req/seg): `"no observado"`.
- El texto de `Information` recibido correspondió exclusivamente a restricción de endpoint premium.

---

## 3. Conclusiones y Recomendación para el Orquestador

1. **Estado de fuentes de precios:**
   - Finnhub `/quote` es la fuente primaria ideal: rápida, precisa, incluye `c`, `t`, `pc`, y devuelve `c: 0` ante activos no encontrados.
   - Alpha Vantage `GLOBAL_QUOTE` funciona como fallback válido para acciones US.
2. **Estado de estados financieros para DCF:**
   - La totalidad de los estados contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) de Alpha Vantage están disponibles gratuitamente con 81 trimestres de datos y todos los campos para el cálculo de NOPAT, ROIC, FCF, deuda neta y acciones en circulación.
3. **Adaptación recomendada para T3/T4:**
   - En lugar de depender de Alpha Vantage `OVERVIEW` (bloqueado como premium), poblar el snapshot combinando:
     - Finnhub `/stock/metric?symbol=...&metric=all` + `/stock/profile2` (Beta, PE, EPS, 52W High/Low, MarketCap, Shares).
     - Alpha Vantage `INCOME_STATEMENT` + `BALANCE_SHEET` + `CASH_FLOW` para las métricas contables y DCF.
   - De esta forma, el sistema sigue siendo **100% funcional con claves gratuitas existentes sin costo adicional**.

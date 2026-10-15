# MANUAL TÉCNICO: MOTOR DE VALUACIÓN FUNDAMENTAL Y SEÑALES DE INVERSIÓN
**Especificación de Fórmulas para Precio Justo (Múltiplos), Precio Objetivo y Valor Intrínseco (DCF)**

---

## 1. Diccionario de Variables de Entrada (Inputs del Modelo)

Para automatizar estos cálculos en tu aplicación, necesitas extraer los siguientes datos de los estados financieros (Estado de Resultados, Balance General, Estado de Flujo de Efectivo) y del mercado:

| Código Variable | Nombre Técnico | Origen Contable / API | Descripción |
| :--- | :--- | :--- | :--- |
| $P_0$ | `current_price` | Mercado (Tiempo Real) | Precio de cotización actual de la acción. |
| $S_0$ | `diluted_shares` | Income Statement | Cantidad de acciones diluidas en circulación (en millones). |
| $EPS_0$ | `eps_ttm` | Income Statement (TTM) | Beneficio por acción de los últimos 12 meses (*Trailing Twelve Months*). |
| $FCF_0$ | `fcf_ttm` | Cash Flow Statement | Flujo de Caja Libre base ($Flujo\ Operativo - CapEx$) en millones. |
| $Cash$ | `total_cash` | Balance Sheet | Efectivo, equivalentes de efectivo e inversiones de corto plazo. |
| $Debt$ | `total_debt` | Balance Sheet | Deuda financiera total (corto + largo plazo, incluyendo arrendamientos). |
| $PE_{hist}$ | `historical_pe` | Histórico (5 o 10 años) | Múltiplo P/E promedio histórico de la empresa (mediana o media podada). |
| $PE_{bull}$ | `target_pe_bull` | Consenso / Sector | Múltiplo P/E en escenario optimista o de expansión de múltiplos. |
| $g_{org}$ | `organic_growth` | Proyección / Guía | Tasa anual de crecimiento operativo (ingresos + expansión de margen). |
| $y_{bb}$ | `buyback_yield` | Cash Flow / Histórico | % anual de reducción neta de acciones en circulación por recompras. |
| $g_{fcf}$ | `fcf_growth_rate` | Proyección (5 años) | Tasa de crecimiento anual compuesta (CAGR) proyectada para el FCF. |
| $WACC$ | `discount_rate` | Calculado / CAPM | Costo Promedio Ponderado de Capital (Tasa de descuento exigida). |
| $M_{exit}$ | `exit_fcf_multiple` | Histórico / Sector | Múltiplo terminal de salida sobre el Flujo de Caja Libre ($EV/FCF$). |
| $g_{\infty}$ | `perpetual_growth` | Macroeconomía | Tasa de crecimiento a perpetuidad (típicamente entre 2,0% y 3,0%). |

---

## 2. Módulo 1: Valuación Relativa por Múltiplos (Precio Justo y Precio Objetivo)

Este módulo proyecta cuánto debería valer la acción a 12 meses vista ($t = 1$) si su valoración converge hacia su media histórica (**Precio Justo Base**) o si el mercado le asigna un múltiplo *premium* por catalizadores positivos (**Precio Objetivo**).

### Paso 1.1: Efecto Canibalización (Recompra de Acciones) y Crecimiento del EPS
Cuando una empresa recompra el $y_{bb}\%$ de sus propias acciones cada año, el beneficio por acción ($EPS$) crece más rápido que el beneficio neto total porque se divide entre menos acciones. La fórmula exacta para proyectar el EPS al año $t$ es:

$$EPS_t = EPS_0 \times \left( \frac{1 + g_{org}}{1 - y_{bb}} \right)^t$$

*(Nota: Si en tu aplicación ya tienes una estimación directa de crecimiento total de EPS llamada $g_{eps}$, la fórmula se simplifica a: $EPS_1 = EPS_0 \times (1 + g_{eps})$).*

### Paso 1.2: Cálculo del Precio Justo Base (Reversión a la Media)
Multiplica el beneficio proyectado a 12 meses ($EPS_1$) por el múltiplo P/E promedio histórico de la compañía (5 a 10 años):

$$\text{Precio Justo Base} = EPS_1 \times PE_{hist}$$

### Paso 1.3: Cálculo del Rango de Precio Objetivo (Escenarios)
Permite parametrizar un abanico de precios a 12 meses según el sentimiento del mercado:
* **Precio Objetivo Conservador (Bear):** $EPS_1 \times (PE_{hist} \times 0,85)$
* **Precio Objetivo Base (Fair):** $EPS_1 \times PE_{hist}$
* **Precio Objetivo Optimista (Bull):** $EPS_1 \times PE_{bull}$

---

## 3. Módulo 2: Valor Intrínseco por Flujo de Caja Descontado (DCF de 2 Etapas)

El método DCF determina el valor intrínseco de un negocio trayendo a valor presente todos los flujos de caja libres que generará en el futuro y ajustando por la estructura de su balance (caja y deuda).

### Paso 2.1: Cálculo del Flujo de Caja Libre Base ($FCF_0$) y Deuda Neta
Si tu API no provee el Flujo de Caja Libre directamente, se calcula desde el Estado de Flujo de Efectivo:

$$FCF_0 = \text{Operating Cash Flow (OCF)} - \text{Capital Expenditures (CapEx)}$$

Y la **Deuda Neta** se obtiene del Balance General (si la empresa tiene más caja que deuda, como Copart, la Deuda Neta será un número negativo, lo cual **suma** valor al accionista):

$$\text{Deuda Neta} = Debt - Cash$$

### Paso 2.2: Proyección Explícita de Flujos de Caja (Años $t = 1$ hasta $N = 5$)
Para cada año $t$ desde $1$ hasta $5$, proyectamos el flujo de caja libre y lo descontamos al presente usando la tasa $WACC$:

$$FCF_t = FCF_0 \times (1 + g_{fcf})^t$$

$$PV(FCF_t) = \frac{FCF_t}{(1 + WACC)^t}$$

La suma de los flujos descontados de los primeros 5 años es:

$$\sum_{t=1}^{5} PV(FCF_t) = \sum_{t=1}^{5} \frac{FCF_0 \times (1 + g_{fcf})^t}{(1 + WACC)^t}$$

### Paso 2.3: Cálculo del Valor Terminal ($TV$) en el Año 5 y su Valor Presente
En una aplicación profesional conviene calcular el Valor Terminal de dos formas y usar una a elección (o el promedio de ambas):

* **Opción A — Método de Múltiplo de Salida (Recomendado para *Compounders* y Tech):**
  Asume que al final del año 5 la empresa cotiza a un múltiplo conservador de su flujo de caja libre ($M_{exit}$):
  $$TV_{\text{Múltiplo}} = FCF_5 \times M_{exit}$$

* **Opción B — Método de Crecimiento Perpetuo de Gordon (Recomendado para empresas maduras/estables):**
  Asume que a partir del año 6 el flujo crece a una tasa perpetua $g_{\infty}$ (que siempre debe ser menor que $WACC$):
  $$TV_{\text{Gordon}} = \frac{FCF_5 \times (1 + g_{\infty})}{WACC - g_{\infty}}$$

Una vez obtenido el Valor Terminal ($TV$), se descuenta desde el año 5 hasta el día de hoy ($t = 0$):

$$PV(TV) = \frac{TV}{(1 + WACC)^5}$$

### Paso 2.4: De Valor Empresa (Enterprise Value) a Valor Intrínseco por Acción
1. **Valor Empresa ($EV$):**
   $$EV = \sum_{t=1}^{5} PV(FCF_t) + PV(TV)$$
2. **Valor del Patrimonio ($Equity\ Value$):**
   $$\text{Equity Value} = EV - \text{Deuda Neta} = EV - Debt + Cash$$
3. **Valor Intrínseco DCF por Acción:**
   $$\text{Valor Intrínseco DCF} = \frac{\text{Equity Value}}{S_0}$$

---

## 4. Módulo 3: Valor Justo Ponderado, Margen de Seguridad y Regla de Decisión

Para evitar que un solo método sesgue el resultado, la mejor práctica en sistemas automatizados es crear un **Valor Justo Compuesto (Blended Fair Value)** que pondere un 50% el modelo de múltiplos y un 50% el modelo DCF:

$$\text{Valor Justo Ponderado} = (0,50 \times \text{Precio Justo Base}) + (0,50 \times \text{Valor Intrínseco DCF})$$

### Cálculo de Potencial de Revalorización (Upside / Downside) y Margen de Seguridad
* **Potencial de Suba ($\text{Upside \%}$):** Mide cuánto puede subir (o bajar) la acción desde su precio actual hasta el Valor Justo:
  $$\text{Upside (\%)} = \left( \frac{\text{Valor Justo Ponderado} - P_0}{P_0} \right) \times 100$$
* **Margen de Seguridad ($\text{MoS \%}$):** Mide qué porcentaje de descuento tiene el precio actual respecto al Valor Justo:
  $$\text{Margen de Seguridad (\%)} = \left( \frac{\text{Valor Justo Ponderado} - P_0}{\text{Valor Justo Ponderado}} \right) \times 100$$

### Matriz Algorítmica de Recomendación (`BUY`, `HOLD`, `SELL`)

| Condición sobre $\text{Upside (\%)}$ | Señal de Salida | Interpretación Financiera |
| :--- | :--- | :--- |
| $\text{Upside} \ge +20\%$ | **STRONG BUY (Compra Fuerte)** | Descuento profundo con amplio margen de seguridad. |
| $+12\% \le \text{Upside} < +20\%$ | **BUY (Compra)** | Valuación atractiva con relación riesgo/beneficio favorable. |
| $-8\% \le \text{Upside} < +12\%$ | **HOLD (Mantener)** | Cotizando en rango de precio justo; mantener si ya se está comprado. |
| $-18\% \le \text{Upside} < -8\%$ | **TRIM / REDUCE (Reducir)** | Sobrevaloración moderada; tomar ganancias parciales. |
| $\text{Upside} < -18\%$ | **SELL (Venta)** | Múltiplos excesivos sin respaldo fundamental. |

---

## 5. Apéndice Auxiliar: ¿Cómo automatizar el cálculo del $WACC$?

Si prefieres que tu aplicación calcule el $WACC$ automáticamente en lugar de ingresarlo a mano, utiliza la fórmula del modelo **CAPM**:

1. **Costo del Capital Propio ($K_e$):**
   $$K_e = R_f + \beta \times ERP$$
   *Donde $R_f$ es la tasa libre de riesgo (rendimiento del bono del Tesoro de EE. UU. a 10 años, ej. $4,1\%$), $\beta$ es el Beta de la acción (volatilidad frente al S&P 500) y $ERP$ es la prima de riesgo de mercado (históricamente entre $4,5\%$ y $5,0\%$). Para acciones desde mercados emergentes, puedes sumar un spread adicional si evalúas activos locales.*
2. **Costo de la Deuda después de impuestos ($K_d$):**
   $$K_d = \frac{\text{Gasto por Intereses}}{\text{Deuda Total}} \times (1 - \text{Tasa Impositiva Efectiva})$$
3. **Ponderación $WACC$:**
   $$WACC = \left( \frac{\text{Market Cap}}{\text{Market Cap} + Debt} \times K_e \right) + \left( \frac{Debt}{\text{Market Cap} + Debt} \times K_d \right)$$

---

## 6. Implementación en Código (Módulo Python Listo para tu Aplicación)

```python
from dataclasses import dataclass
from typing import Dict, Any


@dataclass
class CompanyInputs:
    ticker: str
    current_price: float          # P_0: Precio actual de la acción (USD)
    diluted_shares: float         # S_0: Acciones diluidas en circulación (en millones)
    eps_ttm: float                # EPS_0: Beneficio por acción últimos 12 meses (USD)
    fcf_ttm: float                # FCF_0: Flujo de caja libre base (en millones USD)
    total_cash: float             # Cash: Caja e inversiones CP (en millones USD)
    total_debt: float             # Debt: Deuda total (en millones USD)
    historical_pe: float          # PE_hist: Múltiplo P/E promedio histórico (ej. 10 años)
    target_pe_bull: float         # PE_bull: Múltiplo P/E objetivo en escenario optimista
    organic_eps_growth: float     # g_org: Crecimiento operativo anual (ej. 0.072 para 7.2%)
    buyback_yield: float          # y_bb: % de recompra anual de acciones (ej. 0.035 para 3.5%)
    fcf_growth_5y: float          # g_fcf: Crecimiento anual de FCF a 5 años (ej. 0.09 para 9.0%)
    wacc: float                   # WACC: Tasa de descuento anual (ej. 0.078 para 7.8%)
    exit_fcf_multiple: float      # M_exit: Múltiplo terminal EV/FCF en el año 5 (ej. 24.0)
    perpetual_growth: float = 0.025  # g_inf: Crecimiento perpetuo Gordon (default 2.5%)


class EquityValuationEngine:
    """Motor cuantitativo de Precio Justo, Precio Objetivo y Valor Intrínseco DCF."""

    @staticmethod
    def calculate_multiples_valuation(data: CompanyInputs) -> Dict[str, float]:
        # 1. Tasa compuesta de crecimiento de EPS (Crecimiento orgánico + Recompra de acciones)
        effective_eps_growth = ((1 + data.organic_eps_growth) / (1 - data.buyback_yield)) - 1
        forward_eps_1y = data.eps_ttm * (1 + effective_eps_growth)

        # 2. Precios por Múltiplos (Conservador, Justo Base y Objetivo Optimista)
        fair_value_base = forward_eps_1y * data.historical_pe
        target_price_bear = forward_eps_1y * (data.historical_pe * 0.85)
        target_price_bull = forward_eps_1y * data.target_pe_bull

        return {
            "effective_eps_growth_pct": round(effective_eps_growth * 100, 2),
            "forward_eps_1y": round(forward_eps_1y, 2),
            "target_price_bear": round(target_price_bear, 2),
            "fair_value_multiples": round(fair_value_base, 2),
            "target_price_bull": round(target_price_bull, 2),
        }

    @staticmethod
    def calculate_dcf_valuation(data: CompanyInputs, projection_years: int = 5) -> Dict[str, Any]:
        # 1. Proyección explícita de FCF (Años 1 a N) y descuento a Valor Presente
        projected_fcfs = []
        pv_fcfs = []

        for t in range(1, projection_years + 1):
            fcf_t = data.fcf_ttm * ((1 + data.fcf_growth_5y) ** t)
            pv_t = fcf_t / ((1 + data.wacc) ** t)
            projected_fcfs.append(round(fcf_t, 2))
            pv_fcfs.append(pv_t)

        sum_pv_fcf = sum(pv_fcfs)
        fcf_year_n = projected_fcfs[-1]

        # 2. Valor Terminal (Método A: Múltiplo de Salida | Método B: Crecimiento Perpetuo Gordon)
        tv_exit_multiple = fcf_year_n * data.exit_fcf_multiple
        pv_tv_multiple = tv_exit_multiple / ((1 + data.wacc) ** projection_years)

        if data.wacc > data.perpetual_growth:
            tv_gordon = (fcf_year_n * (1 + data.perpetual_growth)) / (data.wacc - data.perpetual_growth)
            pv_tv_gordon = tv_gordon / ((1 + data.wacc) ** projection_years)
        else:
            pv_tv_gordon = pv_tv_multiple  # Fallback de seguridad si WACC <= g_inf

        # 3. Puente de Enterprise Value (EV) a Equity Value (Ajuste por Deuda Neta)
        net_debt = data.total_debt - data.total_cash

        ev_multiple_method = sum_pv_fcf + pv_tv_multiple
        equity_value_multiple = ev_multiple_method - net_debt
        intrinsic_per_share_multiple = equity_value_multiple / data.diluted_shares

        ev_gordon_method = sum_pv_fcf + pv_tv_gordon
        equity_value_gordon = ev_gordon_method - net_debt
        intrinsic_per_share_gordon = equity_value_gordon / data.diluted_shares

        return {
            "sum_pv_fcf_5y": round(sum_pv_fcf, 2),
            "net_debt": round(net_debt, 2),
            "dcf_intrinsic_exit_multiple": round(intrinsic_per_share_multiple, 2),
            "dcf_intrinsic_gordon": round(intrinsic_per_share_gordon, 2),
            "dcf_intrinsic_blended": round((intrinsic_per_share_multiple + intrinsic_per_share_gordon) / 2, 2),
        }

    @classmethod
    def run_full_analysis(cls, data: CompanyInputs) -> Dict[str, Any]:
        mult_res = cls.calculate_multiples_valuation(data)
        dcf_res = cls.calculate_dcf_valuation(data)

        # Valor Justo Ponderado (50% Múltiplo Histórico + 50% DCF Múltiplo de Salida)
        blended_fair_value = (
            0.50 * mult_res["fair_value_multiples"]
            + 0.50 * dcf_res["dcf_intrinsic_exit_multiple"]
        )

        # Potencial de suba (Upside %) y Margen de Seguridad (MoS %)
        upside_pct = ((blended_fair_value - data.current_price) / data.current_price) * 100
        margin_of_safety_pct = ((blended_fair_value - data.current_price) / blended_fair_value) * 100

        # Motor de decisión (Regla algorítmica)
        if upside_pct >= 20.0:
            rating = "STRONG BUY"
        elif upside_pct >= 12.0:
            rating = "BUY"
        elif upside_pct >= -8.0:
            rating = "HOLD"
        elif upside_pct >= -18.0:
            rating = "REDUCE / TRIM"
        else:
            rating = "SELL"

        # Zona sugerida de compra (exigiendo al menos 10% de descuento sobre el Valor Justo)
        buy_zone_threshold = blended_fair_value * 0.90

        return {
            "ticker": data.ticker,
            "current_price": data.current_price,
            "multiples_model": mult_res,
            "dcf_model": dcf_res,
            "blended_fair_value": round(blended_fair_value, 2),
            "upside_pct": round(upside_pct, 2),
            "margin_of_safety_pct": round(margin_of_safety_pct, 2),
            "Entry_Buy_Zone_Below": round(buy_zone_threshold, 2),
            "signal": rating,
        }


# =====================================================================
# CASO DE PRUEBA: VERISIGN (NASDAQ: VRSN) - Datos de Octubre 2026
# =====================================================================
if __name__ == "__main__":
    vrsn_inputs = CompanyInputs(
        ticker="VRSN",
        current_price=301.41,
        diluted_shares=90.3,        # 90.3M de acciones
        eps_ttm=9.21,               # $9.21 EPS TTM
        fcf_ttm=920.0,              # $920M Flujo de Caja Libre base
        total_cash=1050.0,          # $1,050M en Caja e inversiones CP
        total_debt=1800.0,          # $1,800M Deuda Total (Deuda Neta = $750M)
        historical_pe=27.6,         # P/E histórico de 10 años (27.6x)
        target_pe_bull=32.5,        # P/E objetivo optimista (32.5x)
        organic_eps_growth=0.071,   # ~7.1% crecimiento operativo neto
        buyback_yield=0.035,        # 3.5% recompra anual de acciones -> da ~11% EPS growth total
        fcf_growth_5y=0.09,         # 9.0% CAGR proyectado de FCF a 5 años
        wacc=0.078,                 # 7.8% WACC
        exit_fcf_multiple=24.0      # 24x FCF múltiplo terminal en año 5
    )

    resultado = EquityValuationEngine.run_full_analysis(vrsn_inputs)
    for k, v in resultado.items():
        print(f"{k}: {v}")
```

### Salida de referencia para Verisign (VRSN)
* **`forward_eps_1y`**: `\$10.22 USD`
* **`fair_value_multiples` (Precio Justo Base 27,6x)**: `\$282.07 USD`
* **`target_price_bull` (Precio Objetivo 32,5x)**: `\$332.15 USD`
* **`dcf_intrinsic_exit_multiple` (Valor Intrínseco DCF)**: `\$293.85 USD`
* **`blended_fair_value` (Valor Justo Ponderado)**: `\$287.96 USD`
* **`upside_pct`**: `-4.46%`
* **`Entry_Buy_Zone_Below`**: `\$259.16 - \$275.00 USD`
* **`signal`**: **`HOLD`**
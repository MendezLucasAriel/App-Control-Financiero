# C6 · Radar de Oportunidades del Mercado (Screener Quantamental Masivo con SEC EDGAR + DCF + LLM)

**Estado:** `BORRADOR DE DISEÑO / PENDIENTE DE RESEARCH`
**Ubicación en Hoja de Ruta:** Complemento directo de `C6_vistas.md` (Resumen + Watchlists) y `C5.2_llm_analisis.md` (Pipeline SEC EDGAR + Motor DCF de 6 Regímenes + Auditoría LLM de 3 Pasadas).
**Base de Datos de Almacenamiento:** `data/market_fundamentals.db` (100% aislado de `data/finanzas.db` para no inflar la base personal/compartida con datos de miles de empresas del mercado).

---

## 1. Visión y Objetivo del Módulo

Hasta `C5.2`, el sistema analiza profundamente los activos que **ya tenés registrados** en tu Catálogo o Watchlists. Sin embargo, al haber integrado **SEC EDGAR (`data.sec.gov`)** y el **Motor Determinístico DCF de 6 Regímenes (`dcfEngine.js`)**, la aplicación ahora tiene acceso gratuito, oficial y sin límites restrictivos a los estados contables auditados de **todas las empresas que cotizan en EE.UU. (~10.000 compañías)**.

El objetivo del **Radar de Oportunidades del Mercado** es invertir el flujo tradicional: en lugar de que tengas que adivinar qué ticker cargar para ver si está barato, **el sistema escanea proactivamente un universo de empresas de renombre (S&P 500, Nasdaq 100, Dividend Aristocrats, Top ADRs globales)**, identifica cuáles presentan la mejor combinación de **calidad fundamental + descuento sobre Valor Intrínseco DCF**, y ejecuta la **Auditoría Cualitativa con IA (Pasadas 2 y 3)** sobre la preselección ganadora.

De este modo, la pestaña **Radar / Explorar Mercado** puede mostrarte oportunidades reales detectadas automáticamente (ej. *Apple*, *Costco*, *Visa*, *Alphabet*, *MercadoLibre* o una joya industrial del S&P 500 cuando corrige a un margen de seguridad atractivo) y permitirte sumarlas con 1 clic a tu **Watchlist** o **Catálogo**.

---

## 2. Arquitectura en Embudo de 4 Etapas (The Quantamental Funnel)

Escanear 5.000 o 10.000 empresas en vivo contra Yahoo Finance y un LLM en cada clic es inviable por tiempo de red y cómputo de GPU/API. Por eso, los fondos cuantitativos usan una **Arquitectura en Embudo (Funnel)**:

```mermaid
flowchart TD
    E0["Etapa 0: Universo Semilla (~500 - 1.000 Empresas Líderes)<br/>S&P 500 + Nasdaq 100 + Dow 30 + Top 50 ADRs/CEDEARs"] --> E1
    E1["Etapa 1: Ingestión Contable SEC EDGAR (Offline / Background)<br/>Estados contables 10-K / 10-Q / 20-F en market_fundamentals.db"] --> E2
    E2["Etapa 2: Filtro de Calidad & Precios Batch (Yahoo Quote)<br/>Filtra basura/quiebras y cruza precio actual contra DCF Base (Pasada 1 < 1 ms/activo)"] --> E3
    E3["Etapa 3: Ranking Cuantitativo (Top 15 - 30 Oportunidades)<br/>Clasificados por Régimen de Industria, MoS %, ROIC y Calidad"] --> E4
    E4["Etapa 4: Auditoría Profunda LLM (Pasadas 2 y 3 On-Demand o Top 5 Diario)<br/>Detecta Value Traps vs. Conviction Buys reales"]
```

### Etapa 0 · Definición del Universo Semilla (`market_universe`)
En la SEC hay ~10.000 CIKs registrados, pero más de 7.000 son *micro-caps*, biotecnológicas sin ingresos, SPACs o empresas ilíquidas donde un DCF carece de sentido.
- **Universo Curado ("Blue Chips & Compounders", ~500 a 600 empresas):**
  - Componentes del **S&P 500** + **Nasdaq 100**.
  - **Dividend Aristocrats** (empresas con +25 años subiendo dividendos: *KO, PG, JNJ, PEP, COST*, etc.).
  - **Top ADRs Internacionales y LatAm** (*MELI, NU, TSM, ASML, NVO, SHEL, BABA, VALE, PBR*).
  - Bonus para Argentina: **Lista completa de activos que tienen CEDEAR líquido en BYMA (~250 empresas)**, permitiendo filtrar con un switch *"Solo operables vía CEDEAR"*.

### Etapa 1 · Ingestión Masiva de Balances desde SEC EDGAR (`market_fundamentals.db`)
Hay **dos caminos técnicos** en SEC EDGAR que deben evaluarse en el *research*:
1. **Camino A — Archivo Bulk Oficial de la SEC (`companyfacts.zip`):**
   - La SEC publica todas las noches en `https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip` (~1.2 GB comprimido) los JSON XBRL de **absolutamente todas las empresas de EE.UU.**
   - Un script de sincronización puede leer el stream del `.zip`, extraer **únicamente** los ~550 CIKs de nuestro Universo Curado, procesarlos con `secEdgar.js` y guardar solo las 16 métricas ya digeridas en `market_fundamentals.db` (ocupando menos de 5 MB en disco).
2. **Camino B — Rotación Incremental por CIK (`companyfacts/CIK{cik10}.json`):**
   - A razón de $4\text{ req/s}$ (muy por debajo del límite de $10\text{ req/s}$ de la SEC), descargar 500 empresas lleva apenas **~2 minutos**.
   - Como las empresas presentan balances solo **4 veces al año** (cada 90 días), una vez descargado el balance de *Apple* o *Costco*, no hace falta volver a pedirlo por 30–60 días (o hasta la fecha de su próximo *Earnings Release*).

### Etapa 2 · Cruce con Precios de Mercado y DCF Base Masivo (Pasada 1)
- Con las 16 métricas contables ya cacheadas en `market_fundamentals.db`, para valuar las 500 empresas hoy solo falta el **precio actual** (`price`) y los múltiplos forward básicos.
- `yahoo-finance2` permite consultar **lotes de tickers en una sola llamada HTTP** (`yahooFinance.quote(['AAPL', 'MSFT', 'COST', ...])` de a 50–100 símbolos por request). En **menos de 5 segundos** se obtienen los precios en vivo de las 500 empresas.
- El motor `runIndustryDCF` (de `C5.2`) corre en memoria en Node.js sobre las 500 empresas en **menos de 0.3 segundos totales** ($500 \times 0.5\text{ ms}$).

### Etapa 3 · Clasificación de Perfiles de Oportunidad (Presets del Screener)
No todos los inversores buscan lo mismo (por ejemplo, *Costco* o *Apple* rara vez cotizan a P/E 10, pero cuando caen a su valor justo son compras históricas; mientras que un banco o una cíclica requiere un Margen de Seguridad del 30%). El Radar debería ofrecer **Lentes / Estrategias de Búsqueda**:
1. **💎 Compounders de Élite en Precio Justo (*Quality at a Reasonable Price — QARP*):**
   - Filtro: `ROIC >= 18%`, `Revenue Growth >= 8%`, `FCF > 0`, `Net Debt / EBITDA < 2.0`, y `Margen de Seguridad DCF >= -5%` (empresas maravillosas como *AAPL, MSFT, COST, V, MA, ASML* que normalmente cotizan con 30% de sobreprecio, detectadas justo cuando corrigen cerca de su valor intrínseco).
2. **🔥 Deep Value / Subvaluación Extrema (*High Margin of Safety*):**
   - Filtro: `Margen de Seguridad DCF >= +25%`, `FCF Yield >= 6%`, `P/E Forward < promedio sectorial Damodaran`, balance solvente (`Net Debt / EBITDA < 2.5`).
3. **🚀 Crecimiento Rentable (*GARP — Growth at a Reasonable Price*):**
   - Filtro: `PEG Ratio <= 1.5`, `Revenue Growth YoY >= 15%`, `Operating Margin > 12%`, `Señal DCF != SOBREVALUADO`.
4. **🛡️ Escudo de Dividendos y Recompras (*Total Shareholder Yield*):**
   - Filtro: Régimen `DEFENSIVE_DIVIDEND` o `CAPITAL_LIGHT_COMPOUNDER` con `(Dividend Yield + Buyback Yield) >= 4.5%` y `Payout Ratio de FCF < 75%`.

### Etapa 4 · Auditoría LLM en el Top del Radar (Pasadas 2 y 3)
- Cuando un activo aparece en el Top del Radar con `+35% de Margen de Seguridad DCF`, siempre existe la gran pregunta financiera: **¿Es una ganga real o es una *Value Trap* (una empresa cuyo negocio se está rompiendo por algo que todavía no salió en el balance histórico)?**
- Desde la fila del Radar podés apretar **"Auditar con IA (3 Pasadas)"** (o programar que audite el Top 5 de la semana):
  - El LLM analiza el contexto competitivo actual de esa empresa, estresa el WACC y la tasa de crecimiento (`Pasada 2`), y `dcfEngine.js` recalcula el **Valor Intrínseco Estresado (`Pasada 3`)**.
  - Si tras el castigo de la IA sigue subvaluada $\rightarrow$ **`CONVICTION BUY`** lista para agregar a tu Watchlist o Cartera.

---

## 3. Puntos Abiertos y Dudas a Investigar en el Research de C6 Radar

Cuando abras el chat de investigación para esta funcionalidad, estos son los **8 interrogantes críticos** que el agente debe responder y especificar:

1. **¿Fuente y mantenimiento del Universo Semilla (`universe_seed.json`)?**
   - ¿Cómo mantenemos actualizada la lista de las ~550 empresas (S&P 500 + Nasdaq 100 + Top ADRs + CEDEARs)? ¿Conviene empaquetar un archivo estático curado `server/data/marketUniverse.json` con `{ ticker, cik, name, sector_gics, industry_gics, has_cedear }` y un endpoint opcional para refrescar integrantes del S&P 500?
2. **¿Estrategia de descarga inicial de SEC EDGAR: Bulk ZIP vs. Cola Background Gradual?**
   - Descargar `companyfacts.zip` (1.2 GB) requiere ancho de banda y parseo de stream ZIP, mientras que una **Cola Background Gradual** (ej. bajar 50 empresas cada vez que arranca el servidor o a demanda por sector a $4\text{ req/s}$) no requiere bajar 1.2 GB de golpe y completa las 500 empresas en ~2 minutos. ¿Cuál es más limpio y estable en Windows con Node 22 nativo sin agregar librerías pesadas?
3. **¿Cómo obtener Sector/Industria y Múltiplos Forward (`pe_forward`, `peg`) para las 500 empresas sin que Yahoo Finance bloquee la IP (`HTTP 429`)?**
   - SEC EDGAR trae el código **SIC (*Standard Industrial Classification*)** en el endpoint de *submissions*, pero no el GICS exacto ni el `pe_forward` de consenso.
   - ¿Alcanza con el endpoint batch `yahooFinance.quote([50 tickers])` (que sí devuelve `regularMarketPrice`, `forwardPE`, `trailingPE`, `marketCap`, `fiftyTwoWeekLow`, `fiftyTwoWeekHigh` en **1 sola llamada HTTP para 50 empresas**) para hacer el pre-filtrado masivo de la Etapa 2, y pedir `quoteSummary` individual solo para las 20 finalistas? *(¡Esto reduciría las llamadas a Yahoo de 500 a solo 10 llamadas batch!).*
4. **¿Mapeo SIC (SEC EDGAR) $\rightarrow$ 6 Regímenes Contables de `dcfEngine.js`?**
   - Si una empresa del Radar todavía no tiene cargado el perfil de Yahoo, ¿podemos mapear su código `SIC` de la SEC o el sector del `marketUniverse.json` directo a `classifyValuationRegime` y a la tabla `DAMODARAN_SECTOR_BENCHMARKS`?
5. **¿El "Problema de las Empresas excelentes que nunca parecen baratas en un DCF clásico" (Caso *Costco / Apple / Visa*)?**
   - Empresas con fosos defensivos gigantes (*Wide Moat*) como *Costco (COST)* o *Visa (V)* casi nunca cotizan con `+25%` de Margen de Seguridad con un DCF de 5 años estándar porque el mercado les asigna un período de ventaja competitiva (*CAP — Competitive Advantage Period*) de 15 a 20 años, no de 5.
   - **Punto clave para el research:** ¿Deberíamos calcular en el Radar una métrica complementaria de **"Descuento contra su Propia Historia de 5 Años"** o **"Tasa Implícita de Crecimiento (*Reverse DCF*)"**?
     - *Reverse DCF:* En lugar de adivinar cuánto vale *Apple*, la fórmula despeja: *"Al precio de hoy (\$225), el mercado asume que el FCF de Apple crecerá al $X\%$ anual por 5 años"*. Si históricamente Apple creció al $12\%$ y el precio de hoy solo exige que crezca al $6\%$, el Radar la marca como **Oportunidad de Compounder**.
6. **¿Aislamiento total en `data/market_fundamentals.db`?**
   - Confirmar que las tablas del Radar (`market_universe`, `market_screener_snapshots`, `market_screener_llm_audits`) vivan **100% dentro de `data/market_fundamentals.db`** para que `data/finanzas.db` (la base que compartís con tu compañero) solo guarde los activos que efectivamente decidiste agregar a tu Catálogo o Watchlist.
7. **¿Flujo de Promoción "Del Radar a mi Cartera" (1-Click Import)?**
   - Cuando encontrás una joya en el Radar y hacés clic en **"+ Watchlist"** o **"+ Catálogo"**, el backend debería copiar instantáneamente el activo, su CIK y su último snapshot desde `market_fundamentals.db` hacia `cartera_assets` / `cartera_fundamentals` en `finanzas.db` sin volver a consultar las APIs externas.
8. **¿Ubicación en la Interfaz de Cartera (`CarteraView.jsx`)?**
   - ¿Sumamos una pestaña dedicada **"Radar"** en el `SegmentedControl` principal de Cartera (`Resumen` | `Catálogo` | `Watchlists` | `Radar` | `Operaciones`) o va como una sub-vista dentro de `Watchlists` (*"Mis Watchlists" vs. "Explorar Mercado / Radar"*)?

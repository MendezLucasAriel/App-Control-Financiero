# ESPECIFICACIÓN TÉCNICA C5.2 · BLOQUE 1 (`B1`)
# PIPELINE MULTI-FEEDER DE PRECIOS Y FUNDAMENTALES (SEC EDGAR XBRL + YAHOO FINANCE + FINNHUB)

> **Documento:** `docs/plan-cartera/SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md`  
> **Módulo:** `server/services/marketData/secEdgar.js`, `yahooFinance.js`, `finnhub.js`, `carteraRefresh.js`, `carteraFundamentals.js`  
> **Fase:** C5.2 — Bloque 1 (`B1`)  
> **Entorno:** Node.js 22.5+ (ES Modules) + Express 4 + SQLite nativo (`node:sqlite` / `DatabaseSync`)  
> **Estado:** Especificación de Ingeniería Cerrada (Lista para codificación directa)

---

## Resumen Ejecutivo y Objetivos de Ingeniería

El presente documento establece la especificación técnica completa y cerrada del **Bloque 1 (`B1`)** de la Fase C5.2. Su objetivo es transformar el pipeline de ingestión de mercado de `App-Control-Financiero`, eliminando de raíz las dependencias frágiles de proveedores restringidos (como el cupo diario de 25 consultas y los bloqueos arbitrarios de tickers líderes en Alpha Vantage) y resolviendo las limitaciones en el soporte de precios y estados contables fuera de los Estados Unidos.

El nuevo pipeline implementa:
1. **Ruteo de Precios en Vivo con Doble Alimentador (`Primary -> Secondary Feeder`) y Resolución Canónica de Sufijos Internacionales:** Soporte automático para bolsas globales (LSE, XETRA, SIX, Euronext, TSX, B3, BCBA/BYMA) y *fallback* instantáneo `Finnhub -> Yahoo Finance` para acciones US y `Binance -> Yahoo Finance` para criptomonedas, sin requerir reintentos manuales (`force=true`) ni agotar cuotas.
2. **Ingestión de Estados Contables Oficiales Auditados vía SEC EDGAR XBRL API (`data.sec.gov`):** Conexión directa a la API pública de la SEC (gratuita, hasta 10 req/s, sin bloqueos de tickers) para extraer en una única consulta JSON el historial de hasta 20 trimestres (5 años) de balances, estados de resultados y flujos de fondos bajo normas **US-GAAP** e **IFRS** (para ADRs extranjeros como `MELI`, `NU`, `TSM`, `ASML`, `BABA`), alimentando las **16 columnas de `STATEMENTS_COLUMNS`** requeridas por el motor DCF de 6 regímenes (`SPEC_VALUACION_DCF.md` §1).
3. **Ampliación de Yahoo Finance (`quoteSummary`) y Finnhub para Cobertura Total de `OVERVIEW_COLUMNS` y Feeder Secundario de `STATEMENTS_COLUMNS`:** Captura de estimaciones forward (`pe_forward`, `peg`, `target_price`, consenso analista) y estados contables para emisores no alcanzados por la SEC (acciones europeas domésticas, etc.).
4. **Arquitectura de Cascada y Fusión Campo a Campo (*Field-Level Waterfall & Backfill*):** Detector determinista de snapshots incompletos (`isOverviewIncomplete` e `isStatementsIncomplete`) con semántica de fusión estricta `COALESCE(nuevo, secundario, previo)`. Un valor nulo jamás sobrescribe un dato numérico válido ya persistido, y los activos con métricas faltantes se reintentan inteligentemente con un *cooldown* de 24 horas para prevenir saturación de red.

---

## §1. Diagnóstico y Arquitectura General Multi-Feeder

### 1.1. Diagnóstico del Pipeline Actual y Fallas Críticas

El análisis cuantitativo del código productivo en `server/services/carteraRefresh.js`, `carteraFundamentals.js` y adaptadores de mercado revela 5 fallas estructurales:

```
[ESTADO ACTUAL - FRÁGIL Y LIMITADO]

Precios US:         Finnhub --> [Falla/Vacio/429] --> Missing (requiere force=true) --> Alpha Vantage (25 req/día)
Precios No-US:      isYahooListing() solo detecta BCBA/BYMA/LSE explícitos --> XETRA/SIX/TSX van a Finnhub y FALLAN
Cripto:             Binance --> [Falla/Timeout] --> Error directo (sin fallback a Yahoo BTC-USD)
Fundamentales:      assetsDueForOverview() exige `exchange IN (US_EXCHANGES)` --> No-US e Internacionales EXCLUIDOS
Rotación Estados:   Alpha Vantage primario (4 llamadas/activo = máx 6 empresas/día). Bloquea META con 403 Premium.
Persistencia:       Si un snapshot guardó campos en `null`, assetsDueForOverview() lo ignora 7 días.
```

1. **Falta de Fallback Inmediato en Precios:** Cuando Finnhub devuelve `c: 0` (símbolo no soportado o fuera de horario) o responde HTTP 429, el activo se agrega a un array `missing` que **solo** se procesa si el usuario envió `force=true`, canalizándose hacia `getGlobalQuote` de Alpha Vantage. Esto consume innecesariamente el presupuesto de 25 llamadas diarias de AV para cotizaciones que Yahoo Finance resuelve en milisegundos de forma gratuita.
2. **Cripto Desprotegido:** Si la API pública de Binance experimenta micro-cortes, bloqueos regionales por IP o demoras superiores a `TIMEOUT_MS = 5000`, `refreshPrices` aborta el activo y no consulta pares alternativos como `BTC-USD` en Yahoo Finance.
3. **Exclusión de Activos Fuera de EE.UU.:** La función `assetsDueForOverview()` en `carteraRefresh.js` cuenta con la cláusula `WHERE l.exchange IN (${US_EXCHANGES_SQL})`. Los activos listados en Londres (`LSE`), Suiza (`SIX`), Alemania (`XETRA`) o CEDEARs argentinos quedan completamente marginados de la actualización periódica de fundamentales.
4. **Cuello de Botella y Bloqueo de Alpha Vantage:** La recolección de estados contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) requiere 3 llamadas consecutivas adicionales a la llamada de `OVERVIEW`. Con un presupuesto de 25 llamadas por día, el sistema solo puede actualizar 6 activos al día. Además, Alpha Vantage responde con errores de "función exclusiva de planes premium" para activos líderes de gran capitalización como `META`.
5. **Carga Parcial No Recuperable (*Stale Incompleteness*):** Si en una corrida previa un activo obtuvo `market_cap` y `pe_trailing` pero `pe_forward`, `ev_to_ebitda` o `roic` resultaron en `null` (por no disponibilidad transitoria en el proveedor), la condición `last_overview < datetime('now', '-7 days')` impide que el activo sea reexaminado hasta transcurrida una semana entera.

---

### 1.2. Topología de la Arquitectura Multi-Feeder de Dos Niveles

La nueva arquitectura se divide en dos motores especializados desacoplados: **Motor de Precios en Vivo** y **Motor de Fundamentales en Cascada**.

```mermaid
flowchart TD
    subgraph LIVE_PRICES["1. Pipeline de Precios en Vivo (carteraRefresh.js)"]
        LP_IN[Activo a Cotizar] --> LP_TYPE{Clase de Activo}
        
        LP_TYPE -->|Crypto| CRYPTO_P[Feeder 1: Binance]
        CRYPTO_P -->|Éxito| LP_SAVE[Upsert cartera_prices]
        CRYPTO_P -->|Fallo / 429| CRYPTO_S[Feeder 2: Yahoo Finance 'BTC-USD']
        CRYPTO_S -->|Éxito| LP_SAVE
        CRYPTO_S -->|Fallo| LP_FAIL[Log Error / Pending]
        
        LP_TYPE -->|No-US / Intl / CEDEAR| INTL_P[Feeder 1: Yahoo Finance con resolveYahooSymbol]
        INTL_P -->|Éxito| LP_SAVE
        INTL_P -->|Fallo| INTL_S{force == true?}
        INTL_S -->|Sí| INTL_AV[Feeder 2: Alpha Vantage GLOBAL_QUOTE]
        INTL_S -->|No| LP_FAIL
        INTL_AV -->|Éxito| LP_SAVE
        
        LP_TYPE -->|US Equities / ETFs| US_P[Feeder 1: Finnhub /quote]
        US_P -->|Éxito| LP_SAVE
        US_P -->|Fallo / c=0 / 429| US_S[Feeder 2: Yahoo Finance getYahooQuote]
        US_S -->|Éxito| LP_SAVE
        US_S -->|Fallo| US_T{force == true?}
        US_T -->|Sí| US_AV[Feeder 3: Alpha Vantage GLOBAL_QUOTE]
        US_T -->|No| LP_FAIL
    end

    subgraph FUNDAMENTALS["2. Pipeline Cuantitativo de Fundamentales (carteraFundamentals.js)"]
        F_IN[Activo Elegible] --> F_SPLIT{Tipo de Datos}
        
        F_SPLIT -->|Overview: Múltiplos, Forward, Beta| OV_F1[Feeder 1: Yahoo quoteSummary]
        OV_F1 --> OV_F2[Feeder 2: Finnhub /stock/metric + recommendation]
        OV_F2 --> OV_F3[Feeder 3: Alpha Vantage OVERVIEW opcional]
        OV_F3 --> OV_MERGE[mergeOverviewSnapshots: COALESCE campo a campo]
        OV_MERGE --> OV_SAVE[(cartera_fundamentals kind='overview')]
        
        F_SPLIT -->|Statements: 16 Cols DCF, 20 Quarters| ST_CIK{Tiene CIK o Filing SEC?}
        ST_CIK -->|Sí| ST_F1[Feeder 1: SEC EDGAR XBRL companyfacts JSON]
        ST_CIK -->|No / No-US| ST_F2[Feeder 2: Yahoo quoteSummary Financial Statements]
        ST_F1 -->|Campos faltantes| ST_F2
        ST_F2 --> ST_F3[Feeder 3: Finnhub TTM Per Share Metrics]
        ST_F3 --> ST_F4[Feeder 4: Alpha Vantage Statements opcional]
        ST_F4 --> ST_MERGE[mergeStatementsSnapshots: COALESCE sin pisar con null]
        ST_MERGE --> ST_SAVE[(cartera_fundamentals kind='statements')]
    end
```

---

### 1.3. Esquema de Base de Datos y Persistencia de Caché

Para soportar la resolución de CIKs, el almacenamiento de respuestas sin procesar (*Data Lake*) y las 16 variables cuantitativas del DCF, se definen las siguientes estructuras sobre SQLite nativo (`node:sqlite`):

#### 1.3.1. Evolución de `cartera_fundamentals` y `cartera_assets` en `data/finanzas.db`

Mediante `addColumnIfMissing` en `server/db.js`, se incorporan las columnas contables faltantes sin alterar datos existentes:

```sql
-- En cartera_assets (resolución lazy de CIK para SEC EDGAR):
ALTER TABLE cartera_assets ADD COLUMN cik TEXT;

-- En cartera_fundamentals (las 7 métricas de ciclo y caja requeridas por SPEC_VALUACION_DCF.md §1):
ALTER TABLE cartera_fundamentals ADD COLUMN revenue_ttm REAL;
ALTER TABLE cartera_fundamentals ADD COLUMN nopat_ttm REAL;
ALTER TABLE cartera_fundamentals ADD COLUMN depreciation_ttm REAL;
ALTER TABLE cartera_fundamentals ADD COLUMN sbc_ttm REAL;
ALTER TABLE cartera_fundamentals ADD COLUMN book_value_total REAL;
ALTER TABLE cartera_fundamentals ADD COLUMN operating_cashflow_ttm REAL;
ALTER TABLE cartera_fundamentals ADD COLUMN avg_operating_margin_5y REAL;
```

#### 1.3.2. Tabla de Resolución y Caché CIK en `market_fundamentals.db`

En la base de datos de mercado (`server/marketDb.js`), se inicializa la tabla de mapeo oficial de la SEC:

```sql
CREATE TABLE IF NOT EXISTS sec_cik_map (
  ticker TEXT PRIMARY KEY COLLATE NOCASE,
  cik_str INTEGER NOT NULL,
  cik10 TEXT NOT NULL,
  title TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sec_cik_lookup ON sec_cik_map(ticker);
```

#### 1.3.3. Políticas de Rate-Limiting, Cuotas y Auditoría

| Proveedor | Endpoint / Función | Límite Oficial | Límite Implementado en App | Política de Retry / Fallback |
| :--- | :--- | :--- | :--- | :--- |
| **SEC EDGAR** | `companyfacts/CIK{cik10}.json` | 10 req/s con User-Agent | $\le 5\text{ req/s}$ (min interval: 200 ms) | Backoff exponencial ante 429. User-Agent obligatorio. |
| **Yahoo Finance** | `quote`, `quoteSummary` | ~2000 req/hora por IP | Intervalo mínimo 250 ms entre requests | Rotación limpia de cookies/crumb interna vía `yahoo-finance2`. |
| **Finnhub** | `/quote`, `/stock/metric` | 60 req/min (Free Tier) | Max 30 req/min con bucket de 1 req/sec | Si responde 429 o `c: 0`, fallback inmediato a Yahoo Finance. |
| **Binance** | `/api/v3/ticker/price` | 1200 req/min (IP weight) | Max 10 req/s | Si timeout > 5s o error, fallback inmediato a Yahoo Finance (`${ticker}-USD`). |
| **Alpha Vantage** | `GLOBAL_QUOTE`, `OVERVIEW` | 25 req/día (Free Tier) | Max 20 req/día (guardrail de 5 de reserva) | Solo se invoca si `force === true` o como último recurso terciario. |

---

## §2. Ruteo de Precios en Vivo Multi-Mercado y Resolución de Sufijos

### 2.1. Tabla Maestra de Mapeo de Bolsas Internacionales (`exchange -> yahooSuffix`)

Los listados en `cartera_listings` pueden provenir de importaciones de Interactive Brokers (`IBKR`), brokers locales argentinos, o cargas manuales. El resolutor canónico mapea cualquier código de intercambio conocido a su sufijo oficial de Yahoo Finance:

| Código de Exchange (`cartera_listings.exchange`) | Mercado / Bolsa | Sufijo Yahoo Finance | Ejemplo Entrada | Símbolo Resuelto Yahoo |
| :--- | :--- | :---: | :--- | :--- |
| `LSE`, `LON`, `LSEETF` | London Stock Exchange (UK) | `.L` | `VWRA` en `LSE` | `VWRA.L` |
| `XETRA`, `IBIS`, `IBIS2` | Deutsche Börse XETRA (Alemania) | `.DE` | `CSPX` en `IBIS` | `CSPX.DE` |
| `FRA`, `FWB` | Börse Frankfurt (Alemania) | `.F` | `BMW` en `FRA` | `BMW.F` |
| `SIX`, `SWX`, `EBS`, `VIRTX` | SIX Swiss Exchange (Suiza) | `.SW` | `NESN` en `SWX` | `NESN.SW` |
| `AEB`, `AMS`, `ENXTAM` | Euronext Amsterdam (Países Bajos) | `.AS` | `IWDA` en `AEB` | `IWDA.AS` |
| `SBF`, `EPA`, `PAR`, `ENXTP` | Euronext Paris (Francia) | `.PA` | `MC` en `SBF` | `MC.PA` |
| `BRU`, `ENXTB` | Euronext Brussels (Bélgica) | `.BR` | `ABI` en `BRU` | `ABI.BR` |
| `LIS`, `ENXTL` | Euronext Lisbon (Portugal) | `.LS` | `EDP` en `LIS` | `EDP.LS` |
| `BVME`, `MIL`, `MTA` | Borsa Italiana (Milán, Italia) | `.MI` | `RACE` en `BVME` | `RACE.MI` |
| `BME`, `MCE`, `BM` | Bolsas y Mercados Españoles (Madrid) | `.MC` | `SAN` en `BME` | `SAN.MC` |
| `TSX`, `TSE` | Toronto Stock Exchange (Canadá) | `.TO` | `SHOP` en `TSX` | `SHOP.TO` |
| `TSXV`, `VENTURE` | TSX Venture Exchange (Canadá) | `.V` | `HIVE` en `TSXV` | `HIVE.V` |
| `ASX` | Australian Securities Exchange | `.AX` | `BHP` en `ASX` | `BHP.AX` |
| `HKEX`, `SEHK`, `HKG` | Hong Kong Stock Exchange | `.HK` | `9988` en `HKEX` | `9988.HK` |
| `TYO`, `TSEJ` | Tokyo Stock Exchange (Japón) | `.T` | `7203` en `TYO` | `7203.T` |
| `BCBA`, `BYMA`, `BA` | Bolsa de Comercio de Buenos Aires | `.BA` | `GGAL` en `BCBA` | `GGAL.BA` |
| `B3`, `BVMF`, `SAO` | B3 - Brasil Bolsa Balcão (São Paulo) | `.SA` | `PETR4` en `B3` | `PETR4.SA` |
| `US`, `NASDAQ`, `NYSE`, `AMEX`, `BATS`, `NYSE ARCA`, `ARCA` | Bolsas de EE.UU. | `''` (ninguno) | `AAPL` en `NASDAQ` | `AAPL` |

---

### 2.2. Algoritmo Determinista `resolveYahooSymbol(listing)`

```javascript
export const YAHOO_EXCHANGE_SUFFIX_MAP = {
  LSE: '.L', LON: '.L', LSEETF: '.L',
  XETRA: '.DE', IBIS: '.DE', IBIS2: '.DE',
  FRA: '.F', FWB: '.F',
  SIX: '.SW', SWX: '.SW', EBS: '.SW', VIRTX: '.SW',
  AEB: '.AS', AMS: '.AS', ENXTAM: '.AS',
  SBF: '.PA', EPA: '.PA', PAR: '.PA', ENXTP: '.PA',
  BRU: '.BR', ENXTB: '.BR',
  LIS: '.LS', ENXTL: '.LS',
  BVME: '.MI', MIL: '.MI', MTA: '.MI',
  BME: '.MC', MCE: '.MC', BM: '.MC',
  TSX: '.TO', TSE: '.TO',
  TSXV: '.V', VENTURE: '.V',
  ASX: '.AX',
  HKEX: '.HK', SEHK: '.HK', HKG: '.HK',
  TYO: '.T', TSEJ: '.T',
  BCBA: '.BA', BYMA: '.BA', BA: '.BA',
  B3: '.SA', BVMF: '.SA', SAO: '.SA'
};

const US_EXCHANGES_SET = new Set(['US', 'NASDAQ', 'NYSE', 'AMEX', 'BATS', 'NYSE ARCA', 'ARCA']);

/**
 * Resuelve el símbolo canónico de Yahoo Finance para un listing determinado.
 * Prioridad:
 * 1. provider_symbol si ya incluye un punto identificador de mercado.
 * 2. ticker si ya incluye un punto (ej. 'VWRA.L', 'AAPL.BA').
 * 3. Mapeo por clase de activo: 'cedear' -> '.BA'; 'crypto' -> '${BASE}-USD'.
 * 4. Mapeo por exchange según YAHOO_EXCHANGE_SUFFIX_MAP.
 * 5. Si es bolsa US -> ticker limpio (sin sufijo).
 * 6. Fallback: provider_symbol || ticker.
 */
export function resolveYahooSymbol(listing) {
  if (!listing) return null;
  const rawTicker = String(listing.ticker || '').trim().toUpperCase();
  const rawProvider = String(listing.provider_symbol || '').trim().toUpperCase();
  const exchange = String(listing.exchange || '').trim().toUpperCase();
  const assetClass = String(listing.asset_class || '').trim().toLowerCase();

  // 1. Si provider_symbol ya contiene un sufijo explícito (.L, .BA, .DE, etc.)
  if (rawProvider && rawProvider.includes('.')) {
    return rawProvider;
  }

  // 2. Si ticker ya contiene un sufijo explícito
  if (rawTicker && rawTicker.includes('.')) {
    return rawTicker;
  }

  // 3. Regla específica para Crypto
  if (assetClass === 'crypto' || exchange === 'BINANCE' || exchange === 'CRYPTO') {
    let base = rawTicker;
    if (base.endsWith('USDT')) base = base.slice(0, -4);
    else if (base.endsWith('BUSD') || base.endsWith('USDC')) base = base.slice(0, -4);
    return `${base}-USD`;
  }

  // 4. Regla específica para CEDEARs
  if (assetClass === 'cedear') {
    return `${rawTicker}.BA`;
  }

  // 5. Mapeo por tabla de exchange
  if (YAHOO_EXCHANGE_SUFFIX_MAP[exchange]) {
    return `${rawTicker}${YAHOO_EXCHANGE_SUFFIX_MAP[exchange]}`;
  }

  // 6. Mercados estadounidenses no llevan sufijo en Yahoo Finance
  if (US_EXCHANGES_SET.has(exchange)) {
    return rawTicker;
  }

  // 7. Fallback seguro
  return rawProvider || rawTicker;
}
```

---

### 2.3. Lógica de Fallback Automático en Precios en Vivo

En `server/services/carteraRefresh.js`, el despacho de cotizaciones se reestructura para garantizar **cero activos perdidos por fallo transitorio de un proveedor**:

1. **Flujo Cripto (`isCryptoListing`):**
   - Intento Primario: `getBinanceQuote(symbol)`.
   - Si Binance falla (timeout, error de red o HTTP != 200) o devuelve cotización nula:
     - Intento Secundario Inmediato: `getYahooQuote(resolveYahooSymbol(listing))` (ej. `BTC-USD`).
     - Si Yahoo responde con éxito, se persiste en `cartera_prices` con `source = 'yahoo'`.
2. **Flujo Internacional / No-US / CEDEARs (`!isUsListing`):**
   - Intento Primario: `getYahooQuote(resolveYahooSymbol(listing))`.
     - Permite cotizar directamente activos de Londres (`VWRA.L`), Frankfurt (`BMW.DE`), Ámsterdam (`IWDA.AS`) y CEDEARs (`AAPL.BA`).
   - Si Yahoo falla y `force === true`:
     - Intento Secundario: Alpha Vantage `GLOBAL_QUOTE` (respetando presupuesto diario).
3. **Flujo Acciones y ETFs US (`exchange IN (${US_EXCHANGES_SQL})`):**
   - Intento Primario: Finnhub `getQuote(symbol)`.
   - Si Finnhub responde `price === 0` (símbolo no cotizado en Finnhub Free), 429 (límite alcanzado) o lanza `ProviderError`:
     - Intento Secundario Inmediato: `getYahooQuote(resolveYahooSymbol(listing))`.
     - Si Yahoo responde con éxito, se guarda con `source = 'yahoo'` y se incrementa `summary.updated`.
   - Si ambos fallan y `force === true`:
     - Intento Terciario: Alpha Vantage `GLOBAL_QUOTE`.

---

## §3. Especificación Técnica de `server/services/marketData/secEdgar.js`

### 3.1. Requisitos de Conformidad de la SEC y Rate Limiting

La SEC EDGAR API impone directrices técnicas estrictas publicadas en [sec.gov/os/accessing-edgar-data](https://www.sec.gov/os/accessing-edgar-data):
1. **Encabezado `User-Agent` Reglamentario:** Es mandatorio enviar un encabezado con el formato `NombreApp/Version (contacto@dominio)`. Las peticiones sin este encabezado o con agentes genéricos son rechazadas automáticamente con `HTTP 403 Forbidden`.
   - Formato adoptado: `User-Agent: AppControlFinanciero/1.0 (admin@appcontrolfinanciero.local)`
2. **Límite de Frecuencia (*Fair Access Threshold*):** Máximo 10 peticiones por segundo.
   - Guardrail de ingeniería: Se implementa un encolador de despacho con intervalo mínimo de **200 ms entre consultas ($\le 5\text{ req/s}$)**.
3. **Manejo de Respuestas Comprimidas:** Los endpoints `data.sec.gov` entregan cargas JSON comprimidas (`gzip`, `deflate`). El cliente `fetch` nativo de Node.js 22 descomprime los streams transparentemente.

---

### 3.2. Resolución y Caché de Ticker a CIK (`company_tickers.json`)

El CIK (*Central Index Key*) es el identificador numérico de 10 dígitos asignado por la SEC a cada entidad registrada.

#### Formato de Origen (`https://www.sec.gov/files/company_tickers.json`):
```json
{
  "0": { "cik_str": 320193, "ticker": "AAPL", "title": "Apple Inc." },
  "1": { "cik_str": 789019, "ticker": "MSFT", "title": "MICROSOFT CORP" },
  "2": { "cik_str": 1045810, "ticker": "NVDA", "title": "NVIDIA CORP" }
}
```

#### Flujo de Resolución:
1. Se verifica si el activo ya posee su CIK en `cartera_assets.cik`. Si existe, se formatea a 10 dígitos con ceros a la izquierda (`String(cik).padStart(10, '0')`).
2. Si no existe en memoria, se consulta la tabla `sec_cik_map` en `market_fundamentals.db`.
3. Si `sec_cik_map` está vacía o el registro tiene más de 30 días de antigüedad, se descarga `company_tickers.json`, se realiza un insert masivo dentro de una transacción síncrona en `market_fundamentals.db`, y se resuelve el CIK.
4. Si el ticker no aparece en el listado de la SEC (por ser una empresa extranjera no registrada o un ETF no emisor de reportes corporativos 10-K), la función retorna `null` y el pipeline pasa de inmediato al Feeder 2 (Yahoo Finance) sin demoras.

---

### 3.3. Diccionario Taxonómico de Conceptos XBRL (US-GAAP e IFRS-Full)

Los reportes XBRL en `https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10}.json` estructuran la información financiera en dos taxonomías principales:
- `us-gaap`: Empresas domésticas estadounidenses (`10-K`, `10-Q`).
- `ifrs-full`: Emisores privados extranjeros (*Foreign Private Issuers*) que presentan reportes `20-F` / `6-K` (ej. `MELI`, `NU`, `TSM`, `ASML`, `BABA`, `SAP`).

Para cada una de las 16 métricas de `STATEMENTS_COLUMNS`, se define la lista priorizada de tags XBRL:

```javascript
export const SEC_XBRL_TAGS = {
  // 1. Ingresos Operativos Netos (Revenue)
  revenue: {
    'us-gaap': [
      'RevenueFromContractWithCustomerExcludingAssessedTax',
      'SalesRevenueNet',
      'Revenues',
      'SalesRevenueGoodsNet'
    ],
    'ifrs-full': [
      'Revenue',
      'RevenueFromContractsWithCustomers'
    ]
  },

  // 2. Resultado Operativo (EBIT / Operating Income)
  operating_income: {
    'us-gaap': [
      'OperatingIncomeLoss'
    ],
    'ifrs-full': [
      'OperatingProfitLoss',
      'ProfitLossFromOperatingActivities'
    ]
  },

  // 3. Resultado Neto (Net Income)
  net_income: {
    'us-gaap': [
      'NetIncomeLoss',
      'ProfitLoss'
    ],
    'ifrs-full': [
      'ProfitLoss',
      'ProfitLossAttributableToOwnersOfParent'
    ]
  },

  // 4. Flujo de Caja Operativo (Operating Cash Flow - OCF)
  operating_cashflow: {
    'us-gaap': [
      'NetCashProvidedByUsedInOperatingActivities'
    ],
    'ifrs-full': [
      'CashFlowsFromUsedInOperatingActivities'
    ]
  },

  // 5. Inversión en Bienes de Uso (Capital Expenditures - CapEx)
  capex: {
    'us-gaap': [
      'PaymentsToAcquirePropertyPlantAndEquipment',
      'PaymentsToAcquireProductiveAssets',
      'PaymentsToAcquireProductiveAssetsAndIntangibles'
    ],
    'ifrs-full': [
      'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities',
      'PurchaseOfPropertyPlantAndEquipment'
    ]
  },

  // 6. Depreciación y Amortización (D&A)
  depreciation: {
    'us-gaap': [
      'DepreciationDepletionAndAmortization',
      'DepreciationAndAmortization',
      'Depreciation'
    ],
    'ifrs-full': [
      'DepreciationAndAmortisationExpense',
      'DepreciationExpense'
    ]
  },

  // 7. Compensación en Acciones (Stock-Based Compensation - SBC)
  sbc: {
    'us-gaap': [
      'ShareBasedCompensation',
      'AllocatedShareBasedCompensationExpense'
    ],
    'ifrs-full': [
      'ShareBasedPaymentTransactions'
    ]
  },

  // 8. Efectivo y Equivalentes + Inversiones a Corto Plazo (Total Cash)
  cash_and_equiv: {
    'us-gaap': [
      'CashAndCashEquivalentsAtCarryingValue',
      'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'
    ],
    'ifrs-full': [
      'CashAndCashEquivalents'
    ]
  },
  short_term_investments: {
    'us-gaap': [
      'MarketableSecuritiesCurrent',
      'AvailableForSaleSecuritiesCurrent',
      'ShortTermInvestments'
    ],
    'ifrs-full': [
      'CurrentFinancialAssetsAtFairValueThroughProfitOrLoss',
      'OtherCurrentFinancialAssets'
    ]
  },

  // 9. Deuda Total (Short-Term + Long-Term Debt)
  debt_current: {
    'us-gaap': [
      'DebtCurrent',
      'ShortTermBorrowings',
      'CommercialPaper'
    ],
    'ifrs-full': [
      'BorrowingsCurrent',
      'CurrentFinancialLiabilities'
    ]
  },
  debt_noncurrent: {
    'us-gaap': [
      'LongTermDebtNoncurrent',
      'LongTermDebt'
    ],
    'ifrs-full': [
      'BorrowingsNoncurrent',
      'NoncurrentFinancialLiabilities'
    ]
  },
  debt_combined: {
    'us-gaap': [
      'LongTermDebtAndCapitalLeaseObligations',
      'DebtAndCapitalLeaseObligations'
    ],
    'ifrs-full': []
  },

  // 10. Patrimonio Neto / Valor Libro (Book Value)
  equity: {
    'us-gaap': [
      'StockholdersEquity',
      'CommonStockholdersEquity'
    ],
    'ifrs-full': [
      'Equity',
      'EquityAttributableToOwnersOfParent'
    ]
  },

  // 11. Acciones en Circulación (Shares Outstanding)
  shares_outstanding: {
    'us-gaap': [
      'CommonStockSharesOutstanding',
      'WeightedAverageNumberOfDilutedSharesOutstanding'
    ],
    'ifrs-full': [
      'WeightedAverageNumberOfSharesOutstanding',
      'NumberOfSharesOutstanding'
    ]
  },

  // 12. Resultado Antes de Impuestos (Pretax Income)
  pretax_income: {
    'us-gaap': [
      'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
      'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest'
    ],
    'ifrs-full': [
      'ProfitLossBeforeTax'
    ]
  },

  // 13. Gasto por Impuesto a las Ganancias (Income Tax Expense)
  tax_expense: {
    'us-gaap': [
      'IncomeTaxExpenseBenefit',
      'CurrentIncomeTaxExpenseBenefit'
    ],
    'ifrs-full': [
      'IncomeTaxExpenseContinuingOperations',
      'IncomeTaxExpense'
    ]
  },

  // 14. Gasto Financiero por Intereses (Interest Expense)
  interest_expense: {
    'us-gaap': [
      'InterestExpense',
      'InterestAndDebtExpense'
    ],
    'ifrs-full': [
      'FinanceCosts'
    ]
  }
};
```

---

### 3.4. Algoritmo de Desacumulación YTD y Reconstrucción Trimestral

#### 3.4.1. El Desafío de los Reportes Trimestrales en XBRL
En los reportes `10-Q`, las variables de flujo (Estado de Resultados y Flujo de Efectivo) frecuentemente se informan de forma **acumulada en el año fiscal (*Year-To-Date / YTD*)**:
- **Q1:** Cubre 3 meses ($\Delta t \approx 90\text{ días}$).
- **Q2:** El reporte presenta frecuentemente el acumulado de 6 meses ($\Delta t \approx 180\text{ días}$).
- **Q3:** El reporte presenta frecuentemente el acumulado de 9 meses ($\Delta t \approx 270\text{ días}$).
- **Q4 / Anual (10-K):** La SEC **no exige un 10-Q separado para el cuarto trimestre**. El reporte anual `10-K` informa el año completo de 12 meses ($\Delta t \approx 365\text{ días}$).

Si no se desacumulan estos períodos, sumar simplemente los reportes resultaría en una duplicación masiva de flujos contables.

#### 3.4.2. Algoritmo Matemático de Desacumulación
Sea $V(start, end)$ el valor reportado de un concepto de flujo para un intervalo temporal dado:

1. **Clasificación por Duración en Días:**  
   $$\text{días} = \frac{\text{end} - \text{start}}{86400 \times 1000}$$
   - Trimestre Standalone ($3M$): $70 \le \text{días} \le 115$
   - Semestre Acumulado ($6M\text{ YTD}$): $160 \le \text{días} \le 205$
   - Nueve Meses Acumulados ($9M\text{ YTD}$): $250 \le \text{días} \le 295$
   - Año Fiscal Completo ($12M\text{ FY}$): $340 \le \text{días} \le 385$

2. **Deducción de Trimestres Standalone para el Año Fiscal $FY$:**
   - **$Q_1$:** Si existe $V_{3M}(Q_1)$, se adopta directamente:
     $$Q_1 = V_{3M}(Q_1)$$
   - **$Q_2$:** Si existe $V_{3M}(Q_2)$, se adopta directamente. De lo contrario, si existe el acumulado $V_{6M\text{ YTD}}$ y $Q_1$:
     $$Q_2 = V_{6M\text{ YTD}} - Q_1$$
   - **$Q_3$:** Si existe $V_{3M}(Q_3)$, se adopta directamente. De lo contrario, si existe $V_{9M\text{ YTD}}$:
     $$Q_3 = V_{9M\text{ YTD}} - V_{6M\text{ YTD}} \quad (\text{o } V_{9M\text{ YTD}} - [Q_1 + Q_2])$$
   - **$Q_4$ (Deducción desde el 10-K Anual):**
     $$Q_4 = V_{12M\text{ FY}} - V_{9M\text{ YTD}} \quad (\text{o } V_{12M\text{ FY}} - [Q_1 + Q_2 + Q_3])$$

3. **Variables de Saldo (*Balance Sheet / Instant Facts*):**
   No poseen `start`, únicamente fecha de corte `end`. Se toman los valores reportados al cierre de cada trimestre cronológico, descartando duplicados mediante la fecha de presentación (`filed`) más reciente.

4. **Series de 20 Trimestres (5 Años):**
   El algoritmo itera hacia atrás en el tiempo reconstruyendo hasta 20 trimestres correlativos ($q_0 \dots q_{19}$).

#### 3.4.3. Consolidación de las 16 Columnas de `STATEMENTS_COLUMNS`
A partir de la serie de 20 trimestres limpios, se calculan las métricas contables exactas:

1. `revenue_ttm` $= \sum_{k=0}^{3} \text{revenue}_{q_k}$
2. `operating_cashflow_ttm` $= \sum_{k=0}^{3} \text{ocf}_{q_k}$
3. `depreciation_ttm` $= \sum_{k=0}^{3} \text{deprec}_{q_k}$  
   *(Fallback si no hay tag: $\max(0, \text{ebitda\_ttm} - \text{ebit\_ttm})$)*
4. `sbc_ttm` $= \sum_{k=0}^{3} \text{sbc}_{q_k}$  
   *(Si no existe tag o es nulo en todos los trimestres, se asigna $0$ según `SPEC_VALUACION_DCF.md` §1.1)*
5. `capex_ttm` $= \sum_{k=0}^{3} |\text{capex}_{q_k}|$
6. `fcf_ttm` $= \text{operating\_cashflow\_ttm} - \text{capex\_ttm}$
7. `ebit_ttm` $= \sum_{k=0}^{3} \text{operating\_income}_{q_k}$
8. `ebitda_ttm` $= \text{ebit\_ttm} + \text{depreciation\_ttm}$
9. `interest_expense_ttm` $= \sum_{k=0}^{3} |\text{interest}_{q_k}|$
10. `pretax_ttm` $= \sum_{k=0}^{3} \text{pretax}_{q_k}$; `tax_ttm` $= \sum_{k=0}^{3} \text{tax}_{q_k}$
11. `effective_tax_rate` $= \text{clamp}(\text{tax\_ttm} / \text{pretax\_ttm}, 0, 0.40)$ si $\text{pretax\_ttm} > 0$; de lo contrario $0.21$ si $\text{ebit\_ttm} > 0$, o $0$.
12. `nopat_ttm` $= \text{ebit\_ttm} \times (1 - \text{effective\_tax\_rate})$
13. `book_value_total` $= \text{equity}_{q_0}$ (del último balance reportado)
14. `total_cash` $= \text{cash}_{q_0} + \text{short\_term\_investments}_{q_0}$
15. `total_debt` $= \text{debt\_current}_{q_0} + \text{debt\_noncurrent}_{q_0}$ (o `debt_combined`)
16. `buyback_yield` $= \text{clamp}\left(\frac{\text{shares}_{q_4} - \text{shares}_{q_0}}{\text{shares}_{q_4}}, -0.50, 0.25\right)$
17. `statements_period` $= \text{end}_{q_0}$ (fecha de cierre del último trimestre)
18. `avg_operating_margin_5y`: Para cada trimestre $q \in [0 \dots 19]$ con $\text{rev}_q > 0$ y $\text{ebit}_q$:  
    $$m_q = \text{clamp}\left(\frac{\text{ebit}_q}{\text{rev}_q}, -0.50, 0.75\right)$$  
    Si hay $\ge 8$ trimestres válidos: $\frac{1}{K}\sum m_q$. De lo contrario, promedio sobre reportes anuales disponibles.
19. `roic` (Mauboussin 2022 / Damodaran):  
    $$\text{Excess Cash} = \max(0, \text{total\_cash} - 0.02 \times \text{revenue\_ttm})$$  
    $$IC = \text{total\_debt} + \max(\text{book\_value\_total}, 0) - \text{Excess Cash}$$  
    $$IC_{\text{floor}} = \max(0.10 \times \text{revenue\_ttm}, 0.05 \times \text{market\_cap})$$  
    $$IC_{\text{final}} = IC \le 0 \ ?\ IC_{\text{floor}} : IC$$  
    $$\text{roic} = \text{clamp}\left(\frac{\text{nopat\_ttm}}{IC_{\text{final}}}, -0.50, 0.60\right)$$

---

## §4. Ampliación de `yahooFinance.js` y `finnhub.js` para Fundamentales

### 4.1. Módulos de Yahoo Finance `quoteSummary` y Mapeo Bidireccional

Yahoo Finance (`yahoo-finance2`) proporciona mediante el método `quoteSummary` acceso simultáneo a múltiplos de mercado, expectativas de consenso y estados contables auditados de los últimos 4 trimestres.

#### Módulos Invocados:
```javascript
const FUNDAMENTALS_MODULES = [
  'defaultKeyStatistics',
  'financialData',
  'summaryDetail',
  'recommendationTrend',
  'assetProfile',
  'incomeStatementHistoryQuarterly',
  'balanceSheetHistoryQuarterly',
  'cashflowStatementHistoryQuarterly'
];
```

#### Mapeo a `OVERVIEW_COLUMNS`:
- `pe_trailing`: `summaryDetail.trailingPE ?? defaultKeyStatistics.trailingPE`
- `pe_forward`: `financialData.forwardPE ?? defaultKeyStatistics.forwardPE ?? summaryDetail.forwardPE`
- `peg`: `defaultKeyStatistics.pegRatio`
- `eps_ttm`: `defaultKeyStatistics.trailingEps`
- `shares_outstanding`: `defaultKeyStatistics.sharesOutstanding`
- `beta`: `defaultKeyStatistics.beta`
- `ev_to_ebitda`: `defaultKeyStatistics.enterpriseToEbitda`
- `roe`: `financialData.returnOnEquity`
- `gross_margin`: `financialData.grossMargins`
- `operating_margin`: `financialData.operatingMargins`
- `net_margin`: `financialData.profitMargins`
- `revenue_growth_yoy`: `financialData.revenueGrowth`
- `earnings_growth_yoy`: `financialData.earningsGrowth ?? defaultKeyStatistics.earningsQuarterlyGrowth`
- `dividend_yield`: `summaryDetail.dividendYield`
- `week_52_high`: `summaryDetail.fiftyTwoWeekHigh`
- `week_52_low`: `summaryDetail.fiftyTwoWeekLow`
- `market_cap`: `summaryDetail.marketCap ?? defaultKeyStatistics.enterpriseValue`
- `analyst_target`: `financialData.targetMedianPrice ?? financialData.targetMeanPrice`
- `target_currency`: `financialData.financialCurrency ?? 'USD'`
- Recomendaciones: de `recommendationTrend.trend[0]`:
  `rec_strong_buy`: `trend[0].strongBuy`, `rec_buy`: `trend[0].buy`, `rec_hold`: `trend[0].hold`, `rec_sell`: `trend[0].sell`, `rec_strong_sell`: `trend[0].strongSell`
- Perfil:
  `sector`: `assetProfile.sector`, `industry`: `assetProfile.industry`, `description`: `assetProfile.longBusinessSummary`

#### Mapeo a `STATEMENTS_COLUMNS` (Feeder Secundario para empresas No-SEC o tags faltantes):
1. **Extracción desde Historias Trimestrales:**  
   Si `incomeStatementHistoryQuarterly`, `balanceSheetHistoryQuarterly` y `cashflowStatementHistoryQuarterly` contienen reportes de los últimos 4 trimestres:
   - `revenue_ttm`: suma de `totalRevenue` de los 4 trimestres.
   - `operating_cashflow_ttm`: suma de `totalCashFromOperatingActivities`.
   - `capex_ttm`: suma de `capitalExpenditures`.
   - `fcf_ttm`: `operating_cashflow_ttm - Math.abs(capex_ttm)`.
   - `ebitda_ttm`: suma de `ebit` + `depreciation` de cash flow.
   - `total_debt`: `shortLongTermDebt + longTermDebt` del balance más reciente.
   - `total_cash`: `cash + shortTermInvestments` del balance más reciente.
   - `book_value_total`: `totalStockholderEquity` del balance más reciente.
2. **Fallback desde `financialData` (Valores TTM Directos de Yahoo):**  
   Si los estados trimestrales detallados no están disponibles (caso frecuente en algunas bolsas asiáticas o europeas):
   - `revenue_ttm`: `financialData.totalRevenue`
   - `fcf_ttm`: `financialData.freeCashflow`
   - `operating_cashflow_ttm`: `financialData.operatingCashflow`
   - `ebitda_ttm`: `financialData.ebitda`
   - `total_debt`: `financialData.totalDebt`
   - `total_cash`: `financialData.totalCash`
   - `book_value_total`: `defaultKeyStatistics.bookValue * defaultKeyStatistics.sharesOutstanding`

---

### 4.2. Mejoras en `finnhubMetricsToSnapshot`

Se amplía la función `finnhubMetricsToSnapshot` en `carteraFundamentals.js` para extraer campos cuantitativos adicionales reportados en `/stock/metric?metric=all`:
- `pe_forward`: fallback a `m.peNormalizedAnnual ?? m.forwardPE`.
- `ev_to_ebitda`: `m.evEbitdaTTM ?? m['enterpriseValue/ebitdaTTM']`.
- `revenue_ttm`: `m.revenuePerShareTTM * sharesOutstanding`.
- `operating_cashflow_ttm`: `m.operatingCashFlowPerShareTTM * sharesOutstanding`.
- `book_value_total`: `m.bookValuePerShareQuarterly * sharesOutstanding`.
- `avg_operating_margin_5y`: `(m.operatingMargin5Y ?? m.operatingMarginAnnual) / 100`.

---

## §5. Motor de Cascada Campo a Campo (`mergeSnapshots`) y Detector de Carga Incompleta

### 5.1. Detectores de Completitud por Campo

Para evitar que activos cargados a medias queden congelados durante 7 días, se definen dos detectores analíticos:

```javascript
/**
 * Conjunto de campos indispensables para el análisis cuantitativo y de valuación.
 */
export const CRITICAL_OVERVIEW_FIELDS = [
  'market_cap',
  'pe_trailing',
  'pe_forward',
  'ev_to_ebitda',
  'roe',
  'operating_margin',
  'revenue_growth_yoy',
  'beta',
  'analyst_target'
];

export const CRITICAL_STATEMENTS_FIELDS = [
  'revenue_ttm',
  'nopat_ttm',
  'fcf_ttm',
  'ebitda_ttm',
  'total_debt',
  'total_cash',
  'book_value_total',
  'roic'
];

/**
 * Determina si el snapshot de overview carece de campos esenciales según la clase de activo.
 */
export function isOverviewIncomplete(snapshot, assetClass = 'stock') {
  if (!snapshot || typeof snapshot !== 'object') return true;
  
  if (assetClass === 'etf') {
    // Para ETFs, los múltiplos corporativos directos son opcionales, pero se requiere tamaño y rango
    return snapshot.market_cap == null || snapshot.week_52_high == null || snapshot.week_52_low == null;
  }

  // Para acciones o CEDEARs: si faltan más de 2 campos críticos o los forward estimates clave están vacíos
  let missingCount = 0;
  for (const field of CRITICAL_OVERVIEW_FIELDS) {
    if (snapshot[field] == null) missingCount++;
  }

  // Si faltan pe_forward Y ev_to_ebitda simultáneamente, se considera incompleto
  const missingKeyMultiples = snapshot.pe_forward == null && snapshot.ev_to_ebitda == null;

  return missingCount >= 3 || missingKeyMultiples;
}

/**
 * Determina si el snapshot de statements carece de variables indispensables para el motor DCF.
 */
export function isStatementsIncomplete(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return true;

  for (const field of CRITICAL_STATEMENTS_FIELDS) {
    if (snapshot[field] == null) return true;
  }
  return false;
}
```

---

### 5.2. Reglas de Fusión Campo a Campo (*Field-Level COALESCE*)

La regla inquebrantable de la cascada es: **Ningún proveedor puede sobreescribir un dato numérico válido existente con `null` o `undefined`**.

```javascript
/**
 * Fusiona snapshots de overview respetando la precedencia de proveedores campo a campo.
 * Precedencia: Feeder 1 (Yahoo) -> Feeder 2 (Finnhub) -> Feeder 3 (Alpha Vantage) -> Previo.
 */
export function mergeOverviewSnapshots(feeder1, feeder2, feeder3, previous) {
  const sources = [feeder1, feeder2, feeder3, previous].filter(Boolean);
  if (sources.length === 0) return null;

  const merged = {};
  for (const col of OVERVIEW_COLUMNS) {
    let chosenVal = null;
    for (const src of sources) {
      if (src[col] !== null && src[col] !== undefined) {
        chosenVal = src[col];
        break;
      }
    }
    merged[col] = chosenVal;
  }

  // Metadatos de catálogo (sector, industry, description)
  for (const meta of ['sector', 'industry', 'description']) {
    let chosenMeta = null;
    for (const src of sources) {
      if (typeof src[meta] === 'string' && src[meta].trim()) {
        chosenMeta = src[meta].trim();
        break;
      }
    }
    merged[meta] = chosenMeta;
  }

  return merged;
}

/**
 * Fusiona snapshots contables respetando la precedencia de proveedores campo a campo.
 * Precedencia: Feeder 1 (SEC EDGAR) -> Feeder 2 (Yahoo) -> Feeder 3 (Finnhub) -> Feeder 4 (Alpha Vantage) -> Previo.
 */
export function mergeStatementsSnapshots(feeder1, feeder2, feeder3, feeder4, previous) {
  const sources = [feeder1, feeder2, feeder3, feeder4, previous].filter(Boolean);
  if (sources.length === 0) return null;

  const merged = {};
  for (const col of STATEMENTS_COLUMNS) {
    let chosenVal = null;
    for (const src of sources) {
      if (src[col] !== null && src[col] !== undefined) {
        chosenVal = src[col];
        break;
      }
    }
    merged[col] = chosenVal;
  }

  // shares_outstanding de soporte
  let shares = null;
  for (const src of sources) {
    if (src.shares_outstanding !== null && src.shares_outstanding !== undefined) {
      shares = src.shares_outstanding;
      break;
    }
  }
  merged.shares_outstanding = shares;

  return merged;
}
```

---

### 5.3. Política de Cooldown y Prevención de Bucles Infinitos

Si un activo (ej. una compañía biotecnológica en fase experimental sin ingresos o un fondo cerrado) genuinamente no reporta métricas forward o EBITDA en ningún proveedor, el sistema no debe saturar la red consultando continuamente en cada ciclo de rotación.

**Mecanismo de Cooldown:**
1. Al consultar un activo, se registran las llamadas efectuadas en `cartera_api_calls`.
2. La función de selección de activos a rotar (`assetsDueForFundamentals`) evalúa:
   - Activos sin ningún fundamental (`fetched_at IS NULL`).
   - Activos cuyo fundamental tenga más de 7 días (`fetched_at < datetime('now', '-7 days')`).
   - Activos cuyo snapshot sea **incompleto**, siempre que **no hayan sido intentados en las últimas 24 horas** contra los proveedores secundarios:
     ```sql
     AND NOT EXISTS (
       SELECT 1 FROM cartera_api_calls c
       WHERE c.symbol = l.ticker
         AND c.called_at >= datetime('now', '-24 hours')
         AND c.status IN ('ok', 'empty')
       GROUP BY c.symbol
       HAVING COUNT(DISTINCT c.provider) >= 2
     )
     ```
3. Si un activo ya fue consultado en al menos 2 proveedores en las últimas 24 horas y los campos siguen nulos, entra en período de reposo hasta que se cumpla el ciclo normal de 7 días.

---

## §6. Código de Referencia Completo y Casos de Prueba

### 6.1. Implementación de Referencia: `server/services/marketData/secEdgar.js`

```javascript
import { saveRawApiResponse, getMarketDb } from '../../marketDb.js';
import { ProviderError } from './providerError.js';
import { SEC_XBRL_TAGS } from './secEdgarTags.js';

const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';
const SEC_FACTS_BASE_URL = 'https://data.sec.gov/api/xbrl/companyfacts/CIK';
const SEC_USER_AGENT = 'AppControlFinanciero/1.0 (admin@appcontrolfinanciero.local)';
const MIN_SEC_INTERVAL_MS = 200; // Max 5 req/s

let lastSecRequestTime = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function throttleSec() {
  const now = Date.now();
  const elapsed = now - lastSecRequestTime;
  if (elapsed < MIN_SEC_INTERVAL_MS) {
    await sleep(MIN_SEC_INTERVAL_MS - elapsed);
  }
  lastSecRequestTime = Date.now();
}

/**
 * Resuelve y cachea el CIK de 10 dígitos para un ticker dado.
 */
export async function resolveCik(ticker) {
  if (!ticker || typeof ticker !== 'string') return null;
  const cleanTicker = ticker.trim().toUpperCase();
  const db = getMarketDb();

  // 1. Buscar en caché local de SQLite
  const cached = db.prepare('SELECT cik10 FROM sec_cik_map WHERE ticker = ?').get(cleanTicker);
  if (cached && cached.cik10) {
    return cached.cik10;
  }

  // 2. Si no está en caché o la tabla está vacía, refrescar desde sec.gov
  await throttleSec();
  try {
    const res = await fetch(SEC_TICKERS_URL, {
      headers: { 'User-Agent': SEC_USER_AGENT, 'Accept-Encoding': 'gzip, deflate' }
    });
    if (!res.ok) {
      throw new ProviderError(`SEC EDGAR company_tickers respondió ${res.status}`, res.status);
    }
    const data = await res.json();
    
    // Inserción en lote en SQLite
    const insertStmt = db.prepare(`
      INSERT OR REPLACE INTO sec_cik_map (ticker, cik_str, cik10, title, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
    `);

    let foundCik = null;
    const entries = Object.values(data);
    
    // Ejecución dentro de una transacción síncrona
    const insertAll = () => {
      for (const item of entries) {
        if (!item || !item.ticker) continue;
        const t = String(item.ticker).trim().toUpperCase();
        const cikStr = Number(item.cik_str);
        const cik10 = String(cikStr).padStart(10, '0');
        insertStmt.run(t, cikStr, cik10, item.title || null);
        if (t === cleanTicker) {
          foundCik = cik10;
        }
      }
    };
    db.exec('BEGIN TRANSACTION;');
    try {
      insertAll();
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      throw e;
    }

    return foundCik;
  } catch (err) {
    console.warn(`[secEdgar] Error resolviendo CIK para ${cleanTicker}:`, err?.message);
    return null;
  }
}

/**
 * Consulta y extrae las 16 métricas de STATEMENTS_COLUMNS desde SEC EDGAR XBRL.
 */
export async function getSecCompanyFacts(ticker) {
  const cik10 = await resolveCik(ticker);
  if (!cik10) return null;

  await throttleSec();
  const url = `${SEC_FACTS_BASE_URL}${cik10}.json`;
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': SEC_USER_AGENT, 'Accept-Encoding': 'gzip, deflate' }
    });
  } catch (err) {
    throw new ProviderError(`SEC EDGAR no respondió para ${ticker} (${err.name})`);
  }

  if (res.status === 404) return null;
  if (res.status === 429) {
    throw new ProviderError('SEC EDGAR: Límite de consultas alcanzado. Esperando enfriamiento.', 429);
  }
  if (!res.ok) {
    throw new ProviderError(`SEC EDGAR respondió ${res.status}`, res.status);
  }

  const payload = await res.json();
  saveRawApiResponse('sec_edgar', 'companyfacts', ticker.toUpperCase(), payload, res.status);

  return parseSecFactsToMetrics(payload);
}

/**
 * Parsea el JSON de hechos contables a las 16 columnas de STATEMENTS_COLUMNS.
 */
export function parseSecFactsToMetrics(factsPayload) {
  if (!factsPayload || !factsPayload.facts) return null;
  const facts = factsPayload.facts;
  const taxonomy = facts['us-gaap'] ? 'us-gaap' : (facts['ifrs-full'] ? 'ifrs-full' : null);
  if (!taxonomy) return null;

  const conceptData = facts[taxonomy];

  // Helper para extraer lista de facts de un concepto probado en orden de preferencia
  const getFactsForConcept = (conceptKey) => {
    const candidateTags = SEC_XBRL_TAGS[conceptKey]?.[taxonomy] || [];
    for (const tag of candidateTags) {
      if (conceptData[tag] && conceptData[tag].units) {
        const units = conceptData[tag].units;
        const unitKey = units.USD ? 'USD' : Object.keys(units)[0];
        if (unitKey && Array.isArray(units[unitKey])) {
          return units[unitKey];
        }
      }
    }
    return [];
  };

  // Helper para desacumular y obtener serie trimestral cronológica (hasta 20 trimestres)
  const extractQuarterlySeries = (conceptKey) => {
    const rawList = getFactsForConcept(conceptKey);
    if (!rawList || rawList.length === 0) return [];

    // Filtrar reportes oficiales 10-Q y 10-K (o 20-F)
    const valid = rawList.filter((f) => 
      f && typeof f.end === 'string' && typeof f.val === 'number' &&
      (f.form === '10-Q' || f.form === '10-K' || f.form === '20-F' || !f.form)
    );

    // Agrupar por año fiscal y deducir trimestres
    const byEnd = new Map();
    for (const item of valid) {
      const existing = byEnd.get(item.end);
      if (!existing || (item.filed && existing.filed && item.filed > existing.filed)) {
        byEnd.set(item.end, item);
      }
    }

    const sorted = Array.from(byEnd.values()).sort((a, b) => (a.end < b.end ? 1 : -1));
    return sorted.slice(0, 20);
  };

  // Balances (instantánea)
  const extractInstantSeries = (conceptKey) => {
    const rawList = getFactsForConcept(conceptKey);
    if (!rawList || rawList.length === 0) return [];
    const valid = rawList.filter((f) => f && typeof f.end === 'string' && typeof f.val === 'number');
    const byEnd = new Map();
    for (const item of valid) {
      const existing = byEnd.get(item.end);
      if (!existing || (item.filed && existing.filed && item.filed > existing.filed)) {
        byEnd.set(item.end, item);
      }
    }
    return Array.from(byEnd.values()).sort((a, b) => (a.end < b.end ? 1 : -1)).slice(0, 5);
  };

  const revSeries = extractQuarterlySeries('revenue');
  const ocfSeries = extractQuarterlySeries('operating_cashflow');
  const capexSeries = extractQuarterlySeries('capex');
  const opIncSeries = extractQuarterlySeries('operating_income');
  const sbcSeries = extractQuarterlySeries('sbc');
  const depSeries = extractQuarterlySeries('depreciation');
  const pretaxSeries = extractQuarterlySeries('pretax_income');
  const taxSeries = extractQuarterlySeries('tax_expense');
  const intSeries = extractQuarterlySeries('interest_expense');

  const eqSeries = extractInstantSeries('equity');
  const cashSeries = extractInstantSeries('cash_and_equiv');
  const stInvSeries = extractInstantSeries('short_term_investments');
  const curDebtSeries = extractInstantSeries('debt_current');
  const nonCurDebtSeries = extractInstantSeries('debt_noncurrent');
  const sharesSeries = extractInstantSeries('shares_outstanding');

  // Sumador de los últimos 4 trimestres para TTM
  const sum4 = (series) => {
    if (!series || series.length < 3) return null;
    const count = Math.min(series.length, 4);
    let total = 0;
    for (let i = 0; i < count; i++) total += series[i].val;
    return count === 3 ? total * (4 / 3) : total;
  };

  const revenue_ttm = sum4(revSeries);
  const operating_cashflow_ttm = sum4(ocfSeries);
  const capex_ttm = sum4(capexSeries);
  const fcf_ttm = (operating_cashflow_ttm !== null && capex_ttm !== null) 
    ? operating_cashflow_ttm - Math.abs(capex_ttm) 
    : null;

  const ebit_ttm = sum4(opIncSeries);
  const depreciation_ttm = sum4(depSeries) ?? (ebit_ttm !== null ? 0 : null);
  const ebitda_ttm = (ebit_ttm !== null && depreciation_ttm !== null) 
    ? ebit_ttm + depreciation_ttm 
    : ebit_ttm;

  const sbc_ttm = sum4(sbcSeries) ?? 0;
  const interest_expense_ttm = sum4(intSeries);

  const pretax_ttm = sum4(pretaxSeries);
  const tax_ttm = sum4(taxSeries);
  let effective_tax_rate = null;
  if (pretax_ttm !== null && tax_ttm !== null && pretax_ttm > 0) {
    effective_tax_rate = Math.min(Math.max(tax_ttm / pretax_ttm, 0), 0.40);
  } else if (ebit_ttm !== null && ebit_ttm > 0) {
    effective_tax_rate = 0.21;
  }

  const nopat_ttm = ebit_ttm !== null && effective_tax_rate !== null 
    ? ebit_ttm * (1 - effective_tax_rate) 
    : null;

  // Variables de balance más reciente
  const book_value_total = eqSeries[0]?.val ?? null;
  const cash_val = cashSeries[0]?.val ?? 0;
  const st_inv_val = stInvSeries[0]?.val ?? 0;
  const total_cash = (cashSeries.length > 0 || stInvSeries.length > 0) ? cash_val + st_inv_val : null;

  const cur_debt = curDebtSeries[0]?.val ?? 0;
  const non_cur_debt = nonCurDebtSeries[0]?.val ?? 0;
  const total_debt = (curDebtSeries.length > 0 || nonCurDebtSeries.length > 0) ? cur_debt + non_cur_debt : null;

  const shares_now = sharesSeries[0]?.val ?? null;
  const shares_old = sharesSeries[4]?.val ?? null;
  let buyback_yield = null;
  if (shares_now !== null && shares_old !== null && shares_old > 0) {
    buyback_yield = Math.min(Math.max((shares_old - shares_now) / shares_old, -0.50), 0.25);
  }

  // Margen operativo promedio 5 años (hasta 20 trimestres)
  let avg_operating_margin_5y = null;
  if (revSeries.length >= 4 && opIncSeries.length >= 4) {
    const count = Math.min(revSeries.length, opIncSeries.length);
    let sumMargins = 0;
    let validCount = 0;
    for (let i = 0; i < count; i++) {
      const rev = revSeries[i].val;
      const op = opIncSeries[i].val;
      if (rev > 0 && op !== null) {
        const m = Math.min(Math.max(op / rev, -0.50), 0.75);
        sumMargins += m;
        validCount++;
      }
    }
    if (validCount >= 4) {
      avg_operating_margin_5y = sumMargins / validCount;
    }
  }

  // ROIC Mauboussin 2022
  let roic = null;
  if (nopat_ttm !== null && total_debt !== null && book_value_total !== null && total_cash !== null && revenue_ttm !== null) {
    const excessCash = Math.max(0, total_cash - 0.02 * revenue_ttm);
    const investedCapital = total_debt + Math.max(book_value_total, 0) - excessCash;
    const icFloor = 0.10 * revenue_ttm;
    const finalIc = investedCapital <= 0 ? icFloor : investedCapital;
    if (finalIc > 0) {
      roic = Math.min(Math.max(nopat_ttm / finalIc, -0.50), 0.60);
    }
  }

  const statements_period = revSeries[0]?.end || eqSeries[0]?.end || null;

  return {
    revenue_ttm,
    nopat_ttm,
    depreciation_ttm,
    sbc_ttm,
    fcf_ttm,
    ebitda_ttm,
    total_debt,
    total_cash,
    interest_expense_ttm,
    effective_tax_rate,
    book_value_total,
    operating_cashflow_ttm,
    avg_operating_margin_5y,
    buyback_yield,
    roic,
    statements_period,
    shares_outstanding: shares_now
  };
}
```

---

### 6.2. Implementación de Referencia: Ampliación de `yahooFinance.js`

```javascript
/**
 * Extrae tanto el snapshot de OVERVIEW como el de STATEMENTS de respaldo mediante quoteSummary.
 */
export async function getYahooFundamentals(symbol) {
  const cleanSymbol = normalizeSymbol(symbol);
  try {
    const rawSummary = await yahooFinance.quoteSummary(cleanSymbol, {
      modules: [
        'defaultKeyStatistics',
        'financialData',
        'summaryDetail',
        'recommendationTrend',
        'assetProfile',
        'incomeStatementHistoryQuarterly',
        'balanceSheetHistoryQuarterly',
        'cashflowStatementHistoryQuarterly'
      ]
    }, DEFAULT_FETCH_OPTIONS);

    saveRawApiResponse('yahoo', 'quoteSummary.fundamentals', cleanSymbol, rawSummary);

    const stats = rawSummary?.defaultKeyStatistics || {};
    const fin = rawSummary?.financialData || {};
    const sum = rawSummary?.summaryDetail || {};
    const profile = rawSummary?.assetProfile || {};
    const recTrend = Array.isArray(rawSummary?.recommendationTrend?.trend) 
      ? rawSummary.recommendationTrend.trend[0] 
      : null;

    // 1. Armado de Overview Snapshot
    const overview = {
      pe_trailing: sum.trailingPE ?? stats.trailingPE ?? null,
      pe_forward: fin.forwardPE ?? stats.forwardPE ?? sum.forwardPE ?? null,
      peg: stats.pegRatio ?? null,
      eps_ttm: stats.trailingEps ?? null,
      shares_outstanding: stats.sharesOutstanding ?? null,
      beta: stats.beta ?? null,
      ev_to_ebitda: stats.enterpriseToEbitda ?? null,
      roe: fin.returnOnEquity ?? null,
      gross_margin: fin.grossMargins ?? null,
      operating_margin: fin.operatingMargins ?? null,
      net_margin: fin.profitMargins ?? null,
      revenue_growth_yoy: fin.revenueGrowth ?? null,
      earnings_growth_yoy: fin.earningsGrowth ?? stats.earningsQuarterlyGrowth ?? null,
      dividend_yield: sum.dividendYield ?? null,
      week_52_high: sum.fiftyTwoWeekHigh ?? null,
      week_52_low: sum.fiftyTwoWeekLow ?? null,
      market_cap: sum.marketCap ?? stats.enterpriseValue ?? null,
      analyst_target: fin.targetMedianPrice ?? fin.targetMeanPrice ?? null,
      target_currency: fin.financialCurrency ?? 'USD',
      rec_strong_buy: recTrend?.strongBuy ?? null,
      rec_buy: recTrend?.buy ?? null,
      rec_hold: recTrend?.hold ?? null,
      rec_sell: recTrend?.sell ?? null,
      rec_strong_sell: recTrend?.strongSell ?? null,
      latest_quarter: null,
      sector: profile.sector || null,
      industry: profile.industry || null,
      description: profile.longBusinessSummary || null
    };

    // 2. Armado de Statements Snapshot de Respaldo
    const incHistory = rawSummary?.incomeStatementHistoryQuarterly?.incomeStatementHistory || [];
    const balHistory = rawSummary?.balanceSheetHistoryQuarterly?.balanceSheetStatements || [];
    const cfHistory = rawSummary?.cashflowStatementHistoryQuarterly?.cashflowStatements || [];

    let statements = null;
    if (incHistory.length >= 3 && cfHistory.length >= 3 && balHistory.length >= 1) {
      const sumField = (list, field) => {
        let total = 0;
        const count = Math.min(list.length, 4);
        for (let i = 0; i < count; i++) {
          const val = list[i][field];
          if (val == null) return null;
          total += val;
        }
        return count === 3 ? total * (4 / 3) : total;
      };

      const revenue_ttm = sumField(incHistory, 'totalRevenue') ?? fin.totalRevenue ?? null;
      const ocf = sumField(cfHistory, 'totalCashFromOperatingActivities') ?? fin.operatingCashflow ?? null;
      const capex = sumField(cfHistory, 'capitalExpenditures') ?? null;
      const fcf_ttm = (ocf !== null && capex !== null) ? ocf - Math.abs(capex) : (fin.freeCashflow ?? null);
      const ebit = sumField(incHistory, 'ebit') ?? null;
      const deprec = sumField(cfHistory, 'depreciation') ?? 0;
      const ebitda_ttm = ebit !== null ? ebit + deprec : (fin.ebitda ?? null);
      const interest_expense_ttm = sumField(incHistory, 'interestExpense');

      const bal0 = balHistory[0] || {};
      const total_cash = (bal0.cash != null || bal0.shortTermInvestments != null)
        ? (bal0.cash || 0) + (bal0.shortTermInvestments || 0)
        : (fin.totalCash ?? null);
      const total_debt = (bal0.shortLongTermDebt != null || bal0.longTermDebt != null)
        ? (bal0.shortLongTermDebt || 0) + (bal0.longTermDebt || 0)
        : (fin.totalDebt ?? null);
      const book_value_total = bal0.totalStockholderEquity ?? 
        (stats.bookValue && stats.sharesOutstanding ? stats.bookValue * stats.sharesOutstanding : null);

      const tax = sumField(incHistory, 'incomeTaxExpense');
      const pretax = sumField(incHistory, 'incomeBeforeTax');
      const taxRate = pretax !== null && tax !== null && pretax > 0 
        ? Math.min(Math.max(tax / pretax, 0), 0.40) 
        : 0.21;
      const nopat_ttm = ebit !== null ? ebit * (1 - taxRate) : null;

      let roic = null;
      if (nopat_ttm !== null && total_debt !== null && book_value_total !== null && total_cash !== null && revenue_ttm !== null) {
        const excessCash = Math.max(0, total_cash - 0.02 * revenue_ttm);
        const ic = total_debt + Math.max(book_value_total, 0) - excessCash;
        const icFloor = 0.10 * revenue_ttm;
        const finalIc = ic <= 0 ? icFloor : ic;
        if (finalIc > 0) roic = Math.min(Math.max(nopat_ttm / finalIc, -0.50), 0.60);
      }

      statements = {
        revenue_ttm,
        nopat_ttm,
        depreciation_ttm: deprec,
        sbc_ttm: 0,
        fcf_ttm,
        ebitda_ttm,
        total_debt,
        total_cash,
        interest_expense_ttm,
        effective_tax_rate: taxRate,
        book_value_total,
        operating_cashflow_ttm: ocf,
        avg_operating_margin_5y: fin.operatingMargins ?? null,
        buyback_yield: null,
        roic,
        statements_period: incHistory[0]?.endDate ? new Date(incHistory[0].endDate).toISOString().slice(0, 10) : null,
        shares_outstanding: stats.sharesOutstanding ?? null
      };
    }

    return { overview, statements };
  } catch (err) {
    throw mapYahooError(err);
  }
}
```

---

### 6.3. Casos de Prueba Unitarios Obligatorios (`carteraFundamentals.test.js`)

Se incorporan los siguientes casos de prueba deterministas para validar el Bloque 1:

```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveYahooSymbol } from '../services/marketData/yahooFinance.js';
import {
  isOverviewIncomplete,
  isStatementsIncomplete,
  mergeOverviewSnapshots,
  mergeStatementsSnapshots
} from '../services/carteraFundamentals.js';
import { parseSecFactsToMetrics } from '../services/marketData/secEdgar.js';

test('resolveYahooSymbol resuelve bolsas internacionales y códigos IBKR', () => {
  assert.equal(resolveYahooSymbol({ ticker: 'VWRA', exchange: 'LSE' }), 'VWRA.L');
  assert.equal(resolveYahooSymbol({ ticker: 'CSPX', exchange: 'IBIS' }), 'CSPX.DE');
  assert.equal(resolveYahooSymbol({ ticker: 'IWDA', exchange: 'AEB' }), 'IWDA.AS');
  assert.equal(resolveYahooSymbol({ ticker: 'NESN', exchange: 'SWX' }), 'NESN.SW');
  assert.equal(resolveYahooSymbol({ ticker: 'MC', exchange: 'SBF' }), 'MC.PA');
  assert.equal(resolveYahooSymbol({ ticker: 'RACE', exchange: 'BVME' }), 'RACE.MI');
  assert.equal(resolveYahooSymbol({ ticker: 'SHOP', exchange: 'TSX' }), 'SHOP.TO');
  assert.equal(resolveYahooSymbol({ ticker: 'GGAL', exchange: 'BCBA' }), 'GGAL.BA');
  assert.equal(resolveYahooSymbol({ ticker: 'AAPL', asset_class: 'cedear' }), 'AAPL.BA');
  assert.equal(resolveYahooSymbol({ ticker: 'AAPL', exchange: 'NASDAQ' }), 'AAPL');
  assert.equal(resolveYahooSymbol({ ticker: 'BTC', asset_class: 'crypto' }), 'BTC-USD');
  assert.equal(resolveYahooSymbol({ ticker: 'ETHUSDT', exchange: 'BINANCE' }), 'ETH-USD');
});

test('isOverviewIncomplete detecta snapshots sin múltiplos o con campos vacíos', () => {
  assert.equal(isOverviewIncomplete(null), true);
  assert.equal(isOverviewIncomplete({}), true);
  // Falta pe_forward y ev_to_ebitda
  assert.equal(isOverviewIncomplete({
    market_cap: 1000, pe_trailing: 15, pe_forward: null, ev_to_ebitda: null
  }), true);
  // Completo
  assert.equal(isOverviewIncomplete({
    market_cap: 1000, pe_trailing: 15, pe_forward: 12, ev_to_ebitda: 10,
    roe: 0.20, operating_margin: 0.15, revenue_growth_yoy: 0.10, beta: 1.1, analyst_target: 150
  }), false);
});

test('isStatementsIncomplete verifica las variables esenciales del DCF', () => {
  assert.equal(isStatementsIncomplete(null), true);
  assert.equal(isStatementsIncomplete({ revenue_ttm: 500, fcf_ttm: null }), true);
  assert.equal(isStatementsIncomplete({
    revenue_ttm: 1000, nopat_ttm: 200, fcf_ttm: 180, ebitda_ttm: 250,
    total_debt: 300, total_cash: 150, book_value_total: 800, roic: 0.18
  }), false);
});

test('mergeOverviewSnapshots aplica COALESCE campo a campo sin pisar números válidos', () => {
  const primary = { pe_trailing: 20, pe_forward: null, beta: 1.2, market_cap: null };
  const secondary = { pe_trailing: 22, pe_forward: 18, beta: null, market_cap: 50000 };
  const prev = { pe_trailing: 19, market_cap: 48000 };

  const merged = mergeOverviewSnapshots(primary, secondary, null, prev);
  assert.equal(merged.pe_trailing, 20); // Conserva el primario
  assert.equal(merged.pe_forward, 18);  // Llena desde el secundario
  assert.equal(merged.beta, 1.2);       // Conserva el primario
  assert.equal(merged.market_cap, 50000);// Llena desde el secundario
});

test('mergeStatementsSnapshots respeta precedencia SEC EDGAR sobre Yahoo Finance', () => {
  const sec = { revenue_ttm: 100000, fcf_ttm: 25000, sbc_ttm: 3000, roic: 0.22, ebitda_ttm: null };
  const yahoo = { revenue_ttm: 99000, fcf_ttm: 24000, sbc_ttm: 0, roic: 0.20, ebitda_ttm: 35000 };

  const merged = mergeStatementsSnapshots(sec, yahoo, null, null, null);
  assert.equal(merged.revenue_ttm, 100000); // Prioridad SEC
  assert.equal(merged.fcf_ttm, 25000);      // Prioridad SEC
  assert.equal(merged.sbc_ttm, 3000);       // Prioridad SEC
  assert.equal(merged.roic, 0.22);          // Prioridad SEC
  assert.equal(merged.ebitda_ttm, 35000);   // Fallback completado por Yahoo
});
```

---

## §7. Checklist de Verificación y Criterios de Aceptación para `B1`

Antes de dar por concluida la implementación del Bloque 1 en la sesión de ejecución, se deben verificar por consola los siguientes puntos deterministas:

- [ ] **Esquema SQLite:** `cartera_assets.cik` y las 7 columnas contables de `cartera_fundamentals` existen sin alterar las bases existentes.
- [ ] **Resolución de Símbolos:** `resolveYahooSymbol` mapea correctamente tickers en bolsas europeas (`.L`, `.DE`, `.SW`, `.PA`, `.AS`), Canadá (`.TO`), Brasil (`.SA`), Argentina (`.BA`), Cripto (`-USD`) y US.
- [ ] **Fallback de Precios en Vivo:** Simulación de fallo en Finnhub resuelve la cotización vía Yahoo Finance en la misma corrida sin requerir `force=true` ni tocar Alpha Vantage.
- [ ] **SEC EDGAR Client:** `getSecCompanyFacts('AAPL')` y `getSecCompanyFacts('MELI')` resuelven sus CIKs, descargan hechos XBRL (US-GAAP e IFRS) y calculan las 16 variables de `STATEMENTS_COLUMNS`.
- [ ] **Protección Anti-Pisado (*Coalesce*):** Un snapshot con campos en `null` jamás sobreescribe métricas numéricas preexistentes.
- [ ] **Tests Unitarios:** `npm test` en verde con todos los tests de resolución, desacumulación y fusión pasando sin advertencias.

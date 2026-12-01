# C3B · Tarea T3: Conector Yahoo Finance (`package.json`, `server/services/marketData/yahooFinance.js`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `feat(cartera-c3b): T3 conector yahoo finance para etfs y cedears`

---

## 1. Prerrequisitos

- [x] Tarea T1 completada (`server/marketDb.js` disponible con `saveRawApiResponse`).
- [x] Conexión a internet para instalar la dependencia npm en backend.

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `package.json` | MODIFICAR | Añadir dependencia `yahoo-finance2` en `dependencies` |
| `server/services/marketData/yahooFinance.js` | CREAR | Cliente encapsulado para Yahoo Finance (quotes .L/.BA, perfil de ETF y perfil cualitativo) |

---

## 3. Instrucciones detalladas

### 3.1 `package.json`
- Agregar `"yahoo-finance2": "^2.13.3"` (o última versión estable) a `dependencies`.

### 3.2 `server/services/marketData/yahooFinance.js`
1. **Importación Segura**:
   - `import yahooFinance from 'yahoo-finance2';`
2. **Método `getYahooQuote(symbol)`**:
   - Invoca `yahooFinance.quote(symbol)`.
   - Persiste en Data Lake: `saveRawApiResponse('yahoo', 'quote', symbol, rawQuote)`.
   - Normaliza y retorna:
     ```js
     {
       price: rawQuote.regularMarketPrice,
       currency: rawQuote.currency || 'USD',
       change: rawQuote.regularMarketChange ?? null,
       change_percent: rawQuote.regularMarketChangePercent ?? null,
       high: rawQuote.regularMarketDayHigh ?? null,
       low: rawQuote.regularMarketDayLow ?? null,
       volume: rawQuote.regularMarketVolume ?? null,
       as_of: rawQuote.regularMarketTime ? new Date(rawQuote.regularMarketTime).toISOString() : new Date().toISOString()
     }
     ```
3. **Método `getYahooEtfProfile(symbol)`**:
   - Invoca `yahooFinance.quoteSummary(symbol, { modules: ['fundProfile', 'defaultKeyStatistics'] })`.
   - Persiste en Data Lake: `saveRawApiResponse('yahoo', 'quoteSummary.etf', symbol, rawSummary)`.
   - Extrae:
     - `ter`: `fundProfile?.feesExpensesInvestment?.annualReportExpenseRatio ?? null`
     - `aum`: `defaultKeyStatistics?.totalAssets ?? null`
     - `category`: `fundProfile?.categoryName ?? null`
     - `family`: `fundProfile?.family ?? null`
4. **Método `getYahooAssetProfile(symbol)`**:
   - Invoca `yahooFinance.quoteSummary(symbol, { modules: ['assetProfile'] })`.
   - Persiste en Data Lake: `saveRawApiResponse('yahoo', 'quoteSummary.assetProfile', symbol, rawProfile)`.
   - Extrae:
     - `description`: `assetProfile?.longBusinessSummary ?? null`
     - `sector`: `assetProfile?.sector ?? null`
     - `industry`: `assetProfile?.industry ?? null`
     - `website`: `assetProfile?.website ?? null`
5. **Manejo de Errores**:
   - Envolver llamadas en `try/catch` y mapear a `ProviderError('yahoo', err.message, err.statusCode || 500)`.

---

## 4. Verificación

- `npm test` en verde.
- El módulo exporta `getYahooQuote`, `getYahooEtfProfile`, `getYahooAssetProfile`.

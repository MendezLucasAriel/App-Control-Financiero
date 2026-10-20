# [T3] Parser Puro de IBKR Activity Flex Query CSV (`ibkrFlex.js`)

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Media
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/services/ibkrFlex.js`, `server/services/ibkrFlex.test.js`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2 (`parseCSV` de `server/utils/csvParser.js`, `isValidQuantity` y `normalizeQty` de `server/utils/decimal.js`, `node:crypto`).
- **Criterio de Aceptación:**
  1. Implementar `server/services/ibkrFlex.js` como módulo puro (sin base de datos ni llamadas a red):
     - `IBKR_COLUMN_ALIASES`: diccionario de alias para resolución flexible de columnas del Flex Query.
     - `IBKR_REQUIRED`: `['symbol', 'currency', 'trade_date', 'buy_sell', 'quantity', 'price']`.
     - `mapHeader(header)`: indexa columnas conocidas.
     - `parseIbkrDate(value)`: parsea 'YYYYMMDD' o 'YYYY-MM-DD' a formato ISO 'YYYY-MM-DD'.
     - `parseIbkrTime(value)`: parsea 'HHMMSS', 'HHMM', 'HH:MM:SS' o partes horarias a 'HH:MM:SS'.
     - `normalizeIbkrQuantity(value)`: remueve comas de miles y signos, valida con `isValidQuantity` y normaliza con `normalizeQty`.
     - `buildExternalId(row)`: retorna `exec_id` si existe, o genera un hash SHA-256 determinístico con los campos clave.
     - `parseTradeRow(cells, index)`: valida `LevelOfDetail === 'EXECUTION'`, `AssetClass === 'STK'`, `Multiplier === 1`, `TransactionType === 'ExchTrade'`, signo de cantidad/tipo ('buy'/'sell'), comisión y moneda; devuelve `{ ok: true, value }` o `{ ok: false, reason, value }`.
     - `parseFlexCsv(text)`: localiza la sección Trades con `mapHeader`, ignora líneas repetidas de encabezado o anchos discordantes y retorna `{ rows: [...] }` o `{ error: string }`.
  2. Implementar `server/services/ibkrFlex.test.js` con datos sintéticos inventados (sin información real de IBKR) cubriendo compras, ventas, omisión de opciones `OPT`, generación de hash y reporte de encabezados faltantes.
- **Smoke Test Local:** `node --test server/services/ibkrFlex.test.js`
- **Commit Previsto:** `feat(cartera-c4): T3 parser del Flex Query de IBKR`

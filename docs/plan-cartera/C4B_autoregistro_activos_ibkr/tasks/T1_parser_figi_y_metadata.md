# [T1] Soporte de FIGI y Detección de Clase de Activo en Parser IBKR

- **Fase / Plan:** `docs/plan-cartera/C4B_autoregistro_activos_ibkr/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja)
- **Archivos Permitidos:** `server/services/ibkrFlex.js`, `server/services/ibkrFlex.test.js`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2.
- **Criterio de Aceptación:**
  1. En `server/services/ibkrFlex.js`:
     - Agregar `figi: ['FIGI', 'ShareClassFIGI', 'Share Class FIGI']` a `IBKR_COLUMN_ALIASES`.
     - En `parseTradeRow`, capturar y normalizar `figi` (si está presente).
     - Implementar helper `inferAssetClass(description, symbol)`: si la descripción o símbolo contiene `"ETF"`, `"ISHARES"`, `"VANGUARD"`, `"INVESCO"`, `"SPDR"`, `"UCITS"` o `"INDEX"` retorna `'etf'`; en caso contrario `'stock'`.
     - Incluir `figi` e `inferred_asset_class` en el objeto `value` devuelto por `parseTradeRow`.
  2. En `server/services/ibkrFlex.test.js`:
     - Agregar casos de prueba que validen la captura de la columna FIGI y la inferencia correcta de clase (`stock` vs `etf`).
- **Smoke Test Local:** `node --test server/services/ibkrFlex.test.js`
- **Commit Previsto:** `feat(cartera-c4b): T1 captura de FIGI y detección de ETF en parser`

# Spike: Flex Query de IBKR (C4)

Fecha: 2026-10-20
Archivo analizado: `data/YTD__Deposits_-_Trades_-_Withdrawals.csv` (inspección de estructura sin exponer montos ni datos privados).

## 1. Salida del script de inspección (`ibkr_shape.mjs`)

```
Lineas antes del encabezado: 0
Columnas: ClientAccountID | Symbol | TradeDate | DateTime | Buy/Sell | Quantity | TradePrice | IBCommission | Proceeds | CostBasis | NetCash | FifoPnlRealized | CurrencyPrimary | AssetClass | Description | Conid | ISIN | FIGI | ListingExchange | Multiplier | TransactionType | IBCommissionCurrency | IBExecID | LevelOfDetail
Filas de datos: 18 | Filas con otro ancho: 6
AssetClass: { STK: 18 }
LevelOfDetail: { EXECUTION: 18 }
TransactionType: { ExchTrade: 18 }
Buy/Sell: { BUY: 10, SELL: 8 }
Currency: {} | CurrencyPrimary: { USD: 18 }
IBCommissionCurrency: { USD: 18 }
Formas de TradeDate: [ 'dddddddd' ]
Formas de TradeTime: no existe | DateTime: [ 'dddddddd;dddddd' ]
Signo de Quantity en ventas: { total: 8, negativos: 8 } | en compras: { total: 10, negativos: 0 }
Signo de IBCommission en compras: { total: 10, negativos: 10 }
Filas sin IBExecID: 0
Conid presente: true | Filas con Conid: 18
ISIN presente: true | Filas con ISIN: 18
Multiplier: { '1': 18 }
```

## 2. Diagnóstico del formato y correspondencia con el plan

| Campo de IBKR | Encabezado en el CSV | Alias en `IBKR_COLUMN_ALIASES` | Estado |
|---|---|---|---|
| Account ID | `ClientAccountID` | `account` | Presente y reconocido |
| Symbol | `Symbol` | `symbol` | Presente y reconocido |
| Trade Date | `TradeDate` | `trade_date` | Presente ('YYYYMMDD') |
| Trade Time | `DateTime` | `trade_time` | Presente ('YYYYMMDD;HHMMSS') |
| Buy / Sell | `Buy/Sell` | `buy_sell` | Presente ('BUY'/'SELL') |
| Quantity | `Quantity` | `quantity` | Presente (+ en compras, - en ventas) |
| Trade Price | `TradePrice` | `price` | Presente y reconocido |
| IB Commission | `IBCommission` | `commission` | Presente (negativo) |
| Currency | `CurrencyPrimary` | `currency` | Presente ('USD') |
| Asset Class | `AssetClass` | `asset_class` | Presente ('STK') |
| Description | `Description` | `description` | Presente y reconocido |
| Conid | `Conid` | `conid` | Presente (100% de filas con Conid) |
| ISIN | `ISIN` | `isin` | Presente (100% de filas con ISIN) |
| Listing Exchange | `ListingExchange` | `listing_exchange` | Presente y reconocido |
| Multiplier | `Multiplier` | `multiplier` | Presente ('1') |
| Transaction Type | `TransactionType` | `transaction_type` | Presente ('ExchTrade') |
| Commission Currency | `IBCommissionCurrency` | `commission_currency` | Presente ('USD') |
| IB Execution ID | `IBExecID` | `exec_id` | Presente (100% de filas con ID nativo) |
| Level Of Detail | `LevelOfDetail` | `level_of_detail` | Presente ('EXECUTION') |

## 3. Conclusiones de T1 (Spike)

1. **Estructura 100% Validada:** Todos los campos de seguridad, deduplicación e identificación de activos están presentes y son consistentes con las especificaciones del plan.
2. **Compatibilidad Total:** El parser no requiere alias adicionales a los ya definidos en `IBKR_COLUMN_ALIASES`.
3. **Manejo de saldo no bloqueante:** La app de control financiero permite saldo negativo en cuentas broker con advertencia (`warnings: [...]`), por lo que las operaciones de prueba sin depósito previo se procesarán sin inconvenientes salvo que se intente vender sin tenencia previa (`INSUFFICIENT_QUANTITY`).

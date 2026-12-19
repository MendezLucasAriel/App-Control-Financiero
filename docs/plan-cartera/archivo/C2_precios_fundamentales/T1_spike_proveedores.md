# C2 · Tarea T1: Spike de Alpha Vantage y quote de Finnhub (`docs/plan-cartera/C2_spike.md`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `docs(cartera-c2): T1 resultado del spike de Alpha Vantage y quote`

---

## 1. Prerrequisitos
- [ ] Rama `feat/cartera-c2-precios` creada desde `feat/cartera_de_inversiones_v2`.
- [ ] `git status` limpio.
- [ ] Existen `FINNHUB_API_KEY` y `ALPHAVANTAGE_API_KEY` en `.env` (el agente **no** lee ni imprime las claves).

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `docs/plan-cartera/C2_spike.md` | CREAR |

---

## 3. Instrucciones detalladas

### 3.1 Contexto de las fuentes a verificar
- **Finnhub `/quote`**: campos `c` (precio actual), `d`, `dp`, `h`, `l`, `o`, `pc` y `t` (timestamp UNIX en segundos). Para símbolos desconocidos responde `c: 0`.
- **Alpha Vantage (`https://www.alphavantage.co/query`)**:
  - `GLOBAL_QUOTE` → `"Global Quote"` con `"05. price"` y `"07. latest trading day"`.
  - `OVERVIEW` → `Symbol`, `Currency`, `Sector`, `Industry`, `Description`, `LatestQuarter`, `MarketCapitalization`, `PERatio`, `ForwardPE`, `PEGRatio`, `EPS`, `DilutedEPSTTM`, `SharesOutstanding`, `Beta`, `EVToEBITDA`, `ReturnOnEquityTTM`, `GrossProfitTTM`, `RevenueTTM`, `OperatingMarginTTM`, `ProfitMargin`, `QuarterlyRevenueGrowthYOY`, `QuarterlyEarningsGrowthYOY`, `DividendYield`, `52WeekHigh`, `52WeekLow`, `AnalystTargetPrice`, `AnalystRatingStrongBuy`/`Buy`/`Hold`/`Sell`/`StrongSell`.
  - `INCOME_STATEMENT` (`quarterlyReports`) → `fiscalDateEnding`, `ebit`, `ebitda`, `interestExpense`, `incomeBeforeTax`, `incomeTaxExpense`.
  - `BALANCE_SHEET` (`quarterlyReports`) → `fiscalDateEnding`, `totalShareholderEquity`, `shortLongTermDebtTotal`, `cashAndCashEquivalentsAtCarryingValue`, `cashAndShortTermInvestments`, `commonStockSharesOutstanding`.
  - `CASH_FLOW` (`quarterlyReports`) → `fiscalDateEnding`, `operatingCashflow`, `capitalExpenditures`.

### 3.2 Ejecutar las consultas de prueba en PowerShell 5.1
> ⚠️ **Seguridad:** No imprimir las API keys ni las URLs completas en consola ni en `C2_spike.md`. Este spike consume **6 de las 25** consultas diarias de Alpha Vantage (con pausa de 2 segundos entre cada llamada para respetar el rate limit de 1 req/seg).

```powershell
$fh = (Select-String -Path .env -Pattern '^FINNHUB_API_KEY=(.+)$').Matches[0].Groups[1].Value.Trim()
$av = (Select-String -Path .env -Pattern '^ALPHAVANTAGE_API_KEY=(.+)$').Matches[0].Groups[1].Value.Trim()

$qOk = Invoke-RestMethod "https://finnhub.io/api/v1/quote?symbol=AAPL&token=$fh"
"Finnhub AAPL keys -> " + (($qOk | Get-Member -MemberType NoteProperty).Name -join ',') + " | c=" + $qOk.c + " | t=" + $qOk.t

$qBad = Invoke-RestMethod "https://finnhub.io/api/v1/quote?symbol=ZZZZZZ&token=$fh"
"Finnhub ZZZZZZ -> c=" + $qBad.c

foreach ($f in 'OVERVIEW','INCOME_STATEMENT','BALANCE_SHEET','CASH_FLOW','GLOBAL_QUOTE') {
  Start-Sleep -Seconds 2
  $r = Invoke-RestMethod "https://www.alphavantage.co/query?function=$f&symbol=AAPL&apikey=$av"
  $topKeys = ($r | Get-Member -MemberType NoteProperty).Name -join ','
  "$f top keys -> $topKeys"
  if ($r.quarterlyReports -and $r.quarterlyReports.Count -gt 0) {
    "$f Q0 keys -> " + (($r.quarterlyReports[0] | Get-Member -MemberType NoteProperty).Name -join ',')
  }
}

Start-Sleep -Seconds 2
$etf = Invoke-RestMethod "https://www.alphavantage.co/query?function=OVERVIEW&symbol=SPY&apikey=$av"
"SPY OVERVIEW keys -> " + (($etf | Get-Member -MemberType NoteProperty).Name -join ',')

Remove-Variable fh, av
```

### 3.3 Crear `docs/plan-cartera/C2_spike.md`
Documentar en `docs/plan-cartera/C2_spike.md` (sin valores sensibles ni keys):
1. ¿`/quote` de Finnhub trae `c` y `t`? ¿Qué devuelve para un ticker inexistente (`c: 0`)?
2. Para `AAPL`, ¿las 5 funciones de Alpha Vantage (`OVERVIEW`, `INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`, `GLOBAL_QUOTE`) devolvieron datos con la key gratuita, o alguna respondió `Information` indicando que es premium o límite?
3. ¿Existen todos los campos usados por `overviewToSnapshot` y `statementsToMetrics` (incluyendo los de valuación DCF: `EPS`, `SharesOutstanding`, `Beta`, `EVToEBITDA`, `shortLongTermDebtTotal`, `cashAndCashEquivalentsAtCarryingValue`, `operatingCashflow`, `capitalExpenditures`)?
4. ¿Qué devuelve `OVERVIEW` para `SPY` (vacío `{}`, datos parciales u otro)?
5. ¿El texto de `Information` cuando se alcanza el límite distingue límite diario/por segundo? (Si no se llegó al límite, anotar `"no observado"`).

### 3.4 Reglas de corte (detenerse y avisar antes de T2 si ocurre alguna)
- `OVERVIEW` o alguno de los 3 estados contables es exclusivo premium con la key gratuita.
- `/quote` de Finnhub no devuelve `c`.

---

## 4. Checks de verificación
```powershell
git status -sb
# Solo debe figurar docs/plan-cartera/C2_spike.md
```

---

## 5. Commit
```powershell
git add docs/plan-cartera/C2_spike.md
git commit -m "docs(cartera-c2): T1 resultado del spike de Alpha Vantage y quote"
```

---

## 6. Hand-off Prompt para T2
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T1 ya está finalizada y commiteada con `docs(cartera-c2): T1 resultado del spike de Alpha Vantage y quote`.

Ahora implementá la tarea T2 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T2_tablas_db_y_backup.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T3.
```

# C1 · Tarea T1: Spike de proveedores (Finnhub + OpenFIGI)

> **Fase:** C1 (Catálogo y Watchlists)  
> **Rama de trabajo:** `feat/cartera-c1-catalogo`  
> **Commit de la tarea:** `docs(cartera-c1): T1 resultado del spike de Finnhub y OpenFIGI`

---

## 1. Prerrequisitos
- [ ] Parado en la branch `feat/cartera-c1-catalogo` (creada desde `feat/cartera_de_inversiones_v2`).
- [ ] Fase C0 mergeada en `feat/cartera_de_inversiones_v2`.
- [ ] Clave `FINNHUB_API_KEY` configurada en `.env` por el usuario.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `docs/plan-cartera/C1_spike.md` | CREAR únicamente |

---

## 3. Instrucciones detalladas

El objetivo es validar las respuestas reales de las APIs gratuitas de Finnhub y OpenFIGI antes de codificar los clientes.

### Ejecución del Spike en PowerShell
Ejecutar los siguientes comandos en PowerShell (**¡ATENCIÓN!** Nunca imprimir ni guardar la API key en archivos ni en el reporte final):

```powershell
$key = (Select-String -Path .env -Pattern '^FINNHUB_API_KEY=(.+)$').Matches[0].Groups[1].Value
Invoke-RestMethod "https://finnhub.io/api/v1/search?q=apple&exchange=US&token=$key" | ConvertTo-Json -Depth 4
Invoke-RestMethod "https://finnhub.io/api/v1/search?q=US0378331005&token=$key" | ConvertTo-Json -Depth 4
Invoke-RestMethod "https://finnhub.io/api/v1/search?q=SPY&exchange=US&token=$key" | ConvertTo-Json -Depth 4
Invoke-RestMethod "https://finnhub.io/api/v1/stock/profile2?symbol=AAPL&token=$key" | ConvertTo-Json -Depth 4
Invoke-RestMethod "https://finnhub.io/api/v1/stock/profile2?symbol=SPY&token=$key" | ConvertTo-Json -Depth 4
$body = '[{"idType":"TICKER","idValue":"AAPL","exchCode":"US"},{"idType":"TICKER","idValue":"BRK.B","exchCode":"US"},{"idType":"TICKER","idValue":"ZZZZZZ","exchCode":"US"}]'
Invoke-RestMethod -Method Post -Uri "https://api.openfigi.com/v3/mapping" -ContentType "application/json" -Body $body | ConvertTo-Json -Depth 5
Remove-Variable key
```

### Crear `docs/plan-cartera/C1_spike.md`
Crear el archivo registrando los hallazgos en una tabla con **datos públicos exclusivamente** (tickers, tipos y confirmaciones sí/no):
1. ¿`/search` con `exchange=US` devuelve `description`, `displaySymbol`, `symbol` y `type`? ¿Qué `type` devuelve para AAPL (`Common Stock`) y SPY (`ETP`)?
2. ¿`/search` con el ISIN `US0378331005` devuelve AAPL?
3. ¿`/stock/profile2` de AAPL trae `name`, `country` y `finnhubIndustry`? ¿El de SPY viene vacío (`{}`)?
4. ¿OpenFIGI devuelve `figi` y `shareClassFIGI` para AAPL? ¿Qué devuelve para `BRK.B` y para el ticker inexistente?

> ⚠️ **Reglas de corte (Detenerse y avisar antes de T4):**
> - Si algún campo esperado no existe en la respuesta real.
> - Si el `type` de SPY no es `"ETP"`.
> - Si Finnhub responde 401/403.

---

## 4. Checks de verificación

```powershell
# Confirmar que C1_spike.md existe y no contiene tokens o urls con credenciales:
Select-String -Path docs/plan-cartera/C1_spike.md -Pattern 'token='
# No debe arrojar ningún resultado.
```

---

## 5. Commit
```bash
git add docs/plan-cartera/C1_spike.md
git commit -m "docs(cartera-c1): T1 resultado del spike de Finnhub y OpenFIGI"
```

---

## 6. Hand-off Prompt para T2
```text
Continuamos con la fase C1 de Cartera (Catálogo y Watchlists).
La tarea T1 ya está finalizada y commiteada con `docs(cartera-c1): T1 resultado del spike de Finnhub y OpenFIGI`.

Ahora implementá la tarea T2 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C1_catalogo_buscador/T2_tablas_db_y_backup.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T3.
```

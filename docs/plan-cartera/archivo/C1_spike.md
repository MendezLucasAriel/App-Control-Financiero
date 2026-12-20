# C1 · Spike de proveedores de datos de mercado (Finnhub y OpenFIGI)

> **Fecha de ejecución:** 2026-10-15  
> **Fase:** C1 (Catálogo y Watchlists) — Tarea T1  
> **Objetivo:** Validar los contratos de respuesta reales de las APIs gratuitas de Finnhub y OpenFIGI antes de codificar los clientes en `server/services/marketData/`.  
> **Seguridad:** Este documento registra únicamente datos de mercado públicos. No contiene tokens, claves API ni URLs con credenciales.

---

## 1. Resumen de hallazgos y validación de reglas de corte

| Regla / Pregunta | Esperado | Observado en el Spike | Estado |
|---|---|---|:---:|
| `/search` campos básicos | `description`, `displaySymbol`, `symbol`, `type` | Presentes en cada item del array `result` | ✅ Válido |
| `/search` tipo para AAPL | `Common Stock` | `type: "Common Stock"` | ✅ Válido |
| `/search` tipo para SPY | `ETP` | `type: "ETP"` | ✅ Válido |
| `/search` por ISIN (`US0378331005`) | Devuelve AAPL | Devuelve `count: 1` con AAPL (`Common Stock`) | ✅ Válido |
| `/stock/profile2` AAPL | `name`, `country`, `finnhubIndustry` | `name: "Apple Inc"`, `country: "US"`, `finnhubIndustry: "Technology"` | ✅ Válido |
| `/stock/profile2` SPY (ETF) | Objeto vacío `{}` | Devuelve `{}` | ✅ Válido |
| OpenFIGI AAPL | `figi` y `shareClassFIGI` | `figi: "BBG000B9XRY4"`, `shareClassFIGI: "BBG001S5N8V8"` | ✅ Válido |
| OpenFIGI `BRK.B` | Manejo de ticker con punto | Devuelve `{"warning": "No identifier found."}` (con `BRK/B` sí resuelve) | ⚠️ Nota técnica |
| OpenFIGI `ZZZZZZ` (inexistente) | Manejo de no encontrado | Devuelve `{"warning": "No identifier found."}` | ✅ Válido |
| Finnhub HTTP Status | HTTP 200 OK | HTTP 200 OK en todas las consultas (clave válida y activa) | ✅ Válido |

---

## 2. Detalle por consulta y endpoint

### 2.1 Finnhub `/api/v1/search?q=apple&exchange=US`
- **Campos devueltos por elemento:** `description`, `displaySymbol`, `symbol`, `type`.
- **Ejemplo AAPL:**
  - `description`: `"Apple Inc"`
  - `displaySymbol`: `"AAPL"`
  - `symbol`: `"AAPL"`
  - `type`: `"Common Stock"`
- **Conclusión:** Permite filtrar y normalizar búsquedas por nombre o ticker en el mercado estadounidense.

### 2.2 Finnhub `/api/v1/search?q=US0378331005` (Búsqueda por ISIN)
- **Resultado:** Devuelve `count: 1` con el elemento de AAPL (`symbol: "AAPL"`, `type: "Common Stock"`).
- **Conclusión:** El endpoint `/search` admite directamente ISINs internacionales como término de búsqueda, lo que facilitará la resolución en el importador IBKR (C4).

### 2.3 Finnhub `/api/v1/search?q=SPY&exchange=US` (Identificación de ETFs)
- **Resultado para SPY:**
  - `description`: `"SS SPDR S&P 500 ETF TRUST-US"`
  - `displaySymbol`: `"SPY"`
  - `symbol`: `"SPY"`
  - `type`: `"ETP"`
- **Conclusión:** Cumple la regla de corte obligatoria (`type === 'ETP'`). Permite clasificar de forma confiable ETFs vs acciones ordinarias.

### 2.4 Finnhub `/api/v1/stock/profile2?symbol=AAPL` y `symbol=SPY`
- **AAPL:** Devuelve perfil corporativo completo:
  - `ticker`: `"AAPL"`
  - `name`: `"Apple Inc"`
  - `country`: `"US"`
  - `finnhubIndustry`: `"Technology"`
  - `currency`: `"USD"`
  - `marketCapitalization`: ~5,046,594 M
- **SPY:** Devuelve cuerpo vacío `{}` sin error HTTP.
- **Conclusión:** `getCompanyProfile` debe tolerar respuestas vacías y retornar `null` cuando no exista nombre de compañía (caso habitual en ETFs/ETPs).

### 2.5 OpenFIGI `POST /v3/mapping`
- **Payload evaluado:**
  ```json
  [
    { "idType": "TICKER", "idValue": "AAPL", "exchCode": "US" },
    { "idType": "TICKER", "idValue": "BRK.B", "exchCode": "US" },
    { "idType": "TICKER", "idValue": "ZZZZZZ", "exchCode": "US" }
  ]
  ```
- **Resultados:**
  1. **AAPL:**
     - `figi`: `"BBG000B9XRY4"`
     - `shareClassFIGI`: `"BBG001S5N8V8"`
     - `compositeFIGI`: `"BBG000B9XRY4"`
     - `securityType`: `"Common Stock"`
  2. **`BRK.B`:**
     - Devuelve `{"warning": "No identifier found."}`.
     - *Hallazgo adicional del spike:* Probando con la convención Bloomberg `BRK/B`, OpenFIGI devuelve exitosamente `figi: "BBG000DWG505"` y `shareClassFIGI: "BBG001S90346"`. La función `pickFigi` de T4 maneja correctamente la ausencia retornando `null`, y se podrá considerar la sustitución `.` por `/` en el cliente si se requiere resolución para acciones multi-clase.
  3. **`ZZZZZZ`:**
     - Devuelve `{"warning": "No identifier found."}` sin arrojar error HTTP.
- **Conclusión:** La estructura de respuesta con array de jobs que contienen `data` o `warning` coincide exactamente con la especificación de `pickFigi()` definida para la tarea T4.

---

## 3. Dictamen para el avance a T2–T4

Las reglas de corte se superaron satisfactoriamente:
1. No se presentaron errores 401/403 en Finnhub.
2. SPY reporta tipo `"ETP"`.
3. Todos los campos requeridos (`description`, `symbol`, `displaySymbol`, `type`, `figi`, `shareClassFIGI`) están presentes en los proveedores.

Se autoriza continuar con la tarea **T2** (Creación de tablas SQLite y actualización del backup a v1.6).

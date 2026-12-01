# Borrador: Cartera con buscador de activos (v0)

> Estado: **borrador de ideas**. No es un plan listo para implementar.
> Próximo paso: profundizarlo con Opus hasta que cada fase tenga archivos permitidos, contrato técnico y verificación, siguiendo el formato de `docs/plan-inversiones/`.
> Referencia visual: dashboard "Cartera — Plantilla" (artifact https://claude.ai/artifact/4EuJMHUjvE8imugJmUMQoq).

---

## 1. Objetivo

Rehacer la pestaña **Patrimonio e Inversiones** como una vista de **Cartera** inspirada en el dashboard de referencia:

- Tarjetas de resumen: valor total, P&L no realizado, cash, cantidad de posiciones.
- Tabla de activos: peso, P&L, call propio, valuación (PE fwd, PEG), calidad (ROIC, márgenes, FCF yield), consenso de analistas, upside al precio objetivo y lectura propia.
- Watchlist: "Considerables" y "En el radar".
- Calendario de fechas importantes (earnings, reuniones de la Fed).
- **Buscador de activos** para registrarlos fácil, con ISIN y datos completos.

## 2. Decisiones ya tomadas

| Tema | Decisión |
|---|---|
| API externa | Se permite. Idealmente los fundamentales entran por API. |
| Proveedor | Uno principal más opciones secundarias de respaldo si el principal no cubre algo. Es indistinto cuál, se elige por la prueba real del plan gratuito. |
| Mercados | **Primero acciones y ETFs de EE.UU.** (uso principal: IBKR). Después, si es viable: crypto, CEDEARs y otros. |
| Actualización de datos | **Al abrir la pestaña.** Si no se puede (límites de la API), botón manual. |
| Módulo existente | Se deja funcionando mientras se implementa lo nuevo. Se trabaja aparte y **después se borra**. Se usa de referencia si sirve. |
| Importación | **Importar trades desde IBKR** (Flex Query / CSV) es deseado desde el inicio. |
| Historial de trades | **Se conserva** el de Patrimonio e Inversiones. Refactorizar o copiar se decide **después** de tener el catálogo de activos. |
| Diseño | Se rehace **de cero** una vez extraídas las cuentas. |
| Cuentas | Pasan a una **pestaña aparte** (bancos y billeteras virtuales), para quienes no usan inversiones. |

## 3. Prerrequisito: Cuentas independiente de Inversiones

**Estado:** la pestaña Cuentas ya fue extraída como hub propio (merge `ae085bf`), pero **todavía no es independiente**. Hay que revisarlo y desacoplarlo antes de borrar el módulo viejo ni empezar Cartera.

Dependencias detectadas en una revisión rápida (a confirmar con Opus):

**Frontend** — Cuentas importa desde `components/investments/`:
- `AccountsView.jsx`: `ui`, `AccountCard`, y los modales `AccountModal`, `AdjustmentModal`, `TransferModal`, `ConversionModal`, `PaymentMethodMappingModal`.
- `AccountsHistory.jsx`: `labels` (`MOVEMENT_KIND_LABELS`), `ui`, `UsdAveragePanel`.
- Otros que usan piezas de ese directorio: `DashboardView` (`NetWorthStrip`), `FixedExpensesView`, `SmartUploadModal` y `QuickExpenseModal` (`AccountSelect`).
- Hay que mover estas piezas a un lugar neutral (ej.: `components/accounts/` y `components/common/`) para que borrar `investments/` no rompa nada.

**Backend** — `server/routes/accounts.js`:
- Importa `services/portfolio.js` y `services/portfolioQueries.js` (cotizaciones, tasas, `loadPositions`).
- Los totales de cada cuenta suman el valor de **activos** (posiciones de inversión) vía `loadPositions`, y excluye de saldos las transacciones de `asset_yields`.
- Para quien no usa inversiones esto tiene que seguir andando sin tablas ni lógica de inversiones; y cuando se rehaga Cartera, el vínculo cuenta ↔ posiciones debe quedar definido en un solo lugar.
- Transferencias, conversiones FX, dólar promedio y saldos (`ledger.js`) tienen que vivir del lado de Cuentas.

**A definir con Opus:**
- Qué lógica compartida (tasas, `ledger`, `decimal`, dólar promedio) queda como servicio común y cuál es de Cuentas.
- Qué pasa con las cuentas tipo "broker": ¿Cartera referencia una cuenta de Cuentas, o tiene su propia noción de broker?
- Actualizar `PATRIMONIO_TABLES` en `settings.js` y la `version` del backup.
- Cómo verificar la independencia: probar la app con el módulo de inversiones desactivado/borrado (tests + build + uso manual de Cuentas, transacciones y gastos fijos).
- Esta revisión y desacople es **una fase propia** y va **antes** de la fase de Cartera y de la limpieza.

## 4. Alcance funcional

### 4.1 Catálogo de activos registrados (base central)

Una **lista de activos registrados**, similar a la de Cuentas. Es la base de todo lo demás: posiciones, trades, watchlists y fundamentales cuelgan de ella.

- Vista de lista con búsqueda y filtros por categoría.
- Cada activo tiene una **categoría** editable (ej.: acción, ETF, crypto, CEDEAR, o categorías propias).
- Alta, edición y baja desde esta lista.
- Un activo existe una sola vez en el catálogo; posiciones y watchlists solo lo referencian.

#### Buscador para registrar activos

- "Agregar activo" abre el buscador. Escribís "APPLE" y trae todas las coincidencias: ticker, nombre, bolsa, país, moneda, tipo.
- Las variantes de bolsa del mismo activo se agrupan o se vinculan por ISIN.
- Al seleccionar una, el backend trae ISIN, sector, industria, descripción e identificador estable (FIGI o similar) y la registra en el catálogo.

### 4.1b Watchlists

- **Varias watchlists** (ej.: "Considerables", "En el radar", y las que quieras crear).
- Se puede ver **cada una individualmente** o **todas juntas**.
- Para agregar un activo a una watchlist se elige **desde el catálogo de registrados** (no se registra desde ahí). Un activo puede estar en más de una.
- Mismas métricas que la tabla de activos, para comparar directo.

### 4.2 Fundamentales automáticos

- Servicio en el backend que trae por activo: PE forward, PEG, ROIC, márgenes, FCF yield, consenso, precio objetivo.
- Se guardan como snapshots con fecha (cache) para no gastar llamadas.
- Se refrescan al abrir la pestaña; si hay límite de API, botón "Actualizar" manual.
- Claves de API en `.env`. **Solo se envían tickers**, nunca montos ni posiciones.

### 4.3 Precios

- Hoy no hay cotizaciones de mercado. Sin ellas no existe valor de mercado ni P&L no realizado.
- El precio se busca con **cadena de fallback por activo**, en este orden:
  1. **El broker o exchange donde está la posición** (ej.: AAPL en IBKR, BTC en Binance).
  2. **El proveedor de fundamentales** elegido en 4.2.
  3. **Yahoo Finance** como última opción.
- Cada posición se vincula a un broker/exchange; ese vínculo define la primera fuente de precio.
- Guardar de qué fuente salió cada precio y cuándo, para mostrarlo en la UI (ej.: "IBKR, hace 2 min") y detectar precios viejos.
- **Decisión tomada:** si consultar al broker/exchange presenta complicaciones (ej.: IBKR requiere Client Portal Gateway o TWS corriendo), se descarta y se usa directamente el proveedor de fundamentales. No se invierte esfuerzo en integraciones complejas con brokers; el paso 1 se implementa solo donde sea simple (ej.: API pública de Binance).
- A definir con Opus: qué brokers/exchanges tienen consulta de precio simple, y credenciales (si hacen falta) en `.env`.
- Yahoo Finance no tiene API oficial: es frágil y puede cortarse; por eso va último.

### 4.4 Calendario

- Earnings de los activos (por API).
- Reuniones de la Fed (carga manual una vez al año, o API si existe).
- Horarios en hora de Buenos Aires.

### 4.4b Importación desde IBKR

- Importar trades (y posiblemente posiciones y cash) desde un reporte de IBKR: Flex Query o CSV de actividad. Evita la carga manual.
- A definir: formato exacto, mapeo de símbolos IBKR al catálogo (por ISIN/FIGI) y qué hacer con activos no registrados (¿alta automática?).
- Debe ser idempotente: reimportar el mismo archivo no duplica trades.

### 4.4c Historial de trades

- Se conserva el historial del módulo actual.
- **Decidir recién con el catálogo hecho** si se refactoriza el código existente o se reescribe sobre el nuevo modelo de activos.
- Las reglas de `AGENTS.md` sobre cantidades (strings, big.js) y PPP vía replay siguen valiendo.

### 4.5 Datos propios por activo

- Call: `BUY`, `HOLD`, `HOLD → ROTAR`, `SELL`.
- Lectura / tesis en texto libre.
- Pertenencia a watchlists (ver 4.1b).

### 4.5b Calls generados por LLM

- Una LLM propone el call (`BUY`, `HOLD`, `HOLD → ROTAR`, `SELL`) y una lectura corta por activo, a partir de sus fundamentales, precio y consenso.
- **Proveedor de LLM: sin definir.** No es necesariamente Gemini; se elige en detalle cuando llegue esta fase. Referencia de lo que ya existe en el repo: `server/services/geminiParser.js` usa Gemini (`@google/genai`) con la API key en `settings` o `.env`, y Whisper corre local (`whisperService.js`, whisper.cpp). Si conviene, se reusa esa configuración; si no, se evalúa otro modelo o proveedor.
- El call de la LLM es una **sugerencia**: se guarda aparte del call propio, con fecha y modelo usado, y vos podés aceptarla, editarla o ignorarla. Así queda claro qué es análisis propio y qué es de la LLM.
- Se guarda también la justificación breve y los datos que se le pasaron, para poder auditar y comparar contra cómo evoluciona el activo.
- Se dispara por activo (botón) o en lote, no automáticamente en cada apertura, para controlar costo y límites.
- **Privacidad:** a la LLM solo se le envían ticker y métricas públicas del activo. Nunca montos, cantidades ni posiciones del usuario, salvo que se decida explícitamente (ej.: peso en cartera para sugerir rotar).
- Mostrar siempre el aviso de que no es recomendación de inversión.
- A definir con Opus: prompt y marco de decisión (el artifact usa "capital-light, ROIC alto, UCITS cuando hay dividendos"), formato de salida estructurado y validado, ¿el marco es configurable por el usuario?, y qué hacer con "HOLD → ROTAR" (necesita comparar contra candidatas de la watchlist).
- Otras posibles ayudas de la LLM, a evaluar: resumen de earnings, y explicación de por qué cambió un call.
- Extensión posible: pedir o registrar un call por Telegram, como ya se hace con audios y comprobantes.

### 4.6 Vistas (React 19 + Tailwind, sin copiar el artifact)

1. Resumen (tarjetas).
2. Tabla de activos (posiciones).
3. Catálogo de activos registrados (lista con categorías).
4. Watchlists (individual o todas juntas).
5. Calendario.
6. Alta con buscador.
7. Importador IBKR.

## 5. Reglas del repo a actualizar

- `AGENTS.md`: permitir el/los proveedores de API elegidos (hoy solo `dolarapi.com`); aclarar que no se envían datos personales.
- `AGENTS.md`: relajar la regla de esquema para el módulo nuevo (es de cero), manteniendo las reglas de dinero y cantidades (cantidades como string, `big.js`, etc.).
- Escribir los planes por fase en `docs/plan-cartera/` y actualizar `PROJECT_INDEX.md`.

## 6. Fases tentativas

1. **Desacoplar Cuentas** de Inversiones (ya extraída como pestaña; falta moverle las dependencias y verificar que anda sola).
2. **Elegir proveedor de API**: probar planes gratuitos, medir campos disponibles y límite diario.
3. **Catálogo de activos + buscador**: lista, categorías, búsqueda, ISIN y datos de referencia.
4. **Precios y fundamentales**: servicio, cache, refresco al abrir la pestaña.
5. **Posiciones y trades**: historial de trades (refactor o copia, se decide acá), PPP y P&L (reusar `replayPositions()` si sirve).
6. **Importador IBKR**.
6b. **Calls con LLM**: servicio, prompt, sugerencias guardadas.
7. **Vistas**: resumen, tabla de activos, watchlists.
8. **Calendario**.
9. **Limpieza**: borrar el código viejo de Patrimonio e Inversiones (componentes, rutas y tablas obsoletas), **excepto lo del historial de trades que se conserve**. Con backup previo y confirmación explícita.

## 7. Decisiones abiertas (para Opus)

1. **Proveedor de API.** Candidatos: Financial Modeling Prep (el más completo a priori: búsqueda, perfil con ISIN, ratios, consenso, earnings; plan gratuito limitado), OpenFIGI (gratis, mapeo ticker/ISIN/bolsa), Finnhub, Twelve Data, Alpha Vantage. Verificar campos y límites reales antes de elegir.
2. **Importador IBKR.** Flex Query vs. CSV de actividad: cuál da más datos (ISIN, comisiones, moneda, fecha y hora) y cómo se deduplica al reimportar.
3. **Qué se conserva del módulo viejo.** El historial de trades sí. Falta decidir si PPP y P&L se reusan o se rediseñan, y si Estrategias y rebalanceo se descartan o se reubican.
4. **Qué hacer con los datos de `data/finanzas.db`.** El módulo está sin uso, pero el borrado de tablas debe confirmarse y requiere backup (regla de `AGENTS.md`).
5. **Monedas.** Solo USD al inicio, o también conversión a ARS con `dolarapi.com`.
6. **Precios desde el broker.** Cuáles brokers/exchanges tienen consulta simple (si no, fallback directo al proveedor de fundamentales) y modelo del vínculo posición ↔ broker/exchange.
6a. **LLM para calls.** Elegir proveedor y modelo (Gemini existente u otro; se ve en detalle en esa fase), marco de decisión y prompt, qué datos se le envían, y cómo se guardan sugerencia y call propio por separado.
6b. **Cotización en vivo vs. al abrir.** Si el plan gratuito no alcanza para refrescar todo al abrir, definir qué se refresca solo (precios) y qué es manual (fundamentales).
7. **Futuros mercados.** Cómo modelar CEDEARs (ratio de conversión contra el subyacente) y crypto sin rehacer el modelo de activo.

## 8. Ideas sueltas (para seguir agregando)

- _(vacío: sumar acá lo que vaya surgiendo)_

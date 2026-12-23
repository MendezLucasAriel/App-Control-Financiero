# Índice Jerárquico y Mapa de Arquitectura del Proyecto 🗺️📌

> **⚠️ PROTOCOLO OBLIGATORIO DE MANTENIMIENTO PARA LA IA (Antigravity):**
> Este documento es la fuente de verdad arquitectónica del proyecto. Cada vez que desarrollemos o modifiquemos una funcionalidad, agreguemos endpoints, creemos componentes o alteremos el esquema de base de datos, **la IA DEBE actualizar este archivo** para mantener sincronizado el mapa de navegación rápido y evitar inspecciones de carpetas innecesarias o pérdida de contexto entre sesiones.
>
> *Última actualización: 2026-12-22 (Plan 02b Cartera — Modelo de Riesgo por Activo: 3 columnas vía `addColumnIfMissing` en `server/db.js` (`cartera_assets.risk_level`, `cartera_categories.default_risk_level`, `cartera_strategy_profiles.risk_caps_json`); resolución en cascada `resolveEffectiveRiskLevel` y `concentrations.risk` con 4 niveles cerrados, Cash separado al pie y tope acumulado `Alto + Muy Alto` en `carteraStrategy.js`; exposición `effective_risk_level`/`risk_source` en `carteraQueries.js`, `carteraPortfolio.js` y `carteraStrategy.js`; Snapshot `.md` Real y Modelo con subsección Exposición por Nivel de Riesgo en `carteraSnapshot.js`; clonado preservando `risk_caps_json` y `default_risk_level`; y UI en `labels.js`, `CategoriesModal`, `AssetModal`, `StrategyProfileModal`, `CatalogView`, `PositionsView` y tarjeta Exposición por Nivel de Riesgo + alertas KPI en `StrategyView`)*

---

## 1. 📂 Estructura General de Directorios

```text
Control-Financiero-AntiGravity/
├── .gitignore                      # Reglas de exclusión de Git (protege data/*.db, uploads/*, .env, node_modules)
├── README.md                       # Documentación general para el usuario final
├── CHANGELOG.md                    # Registro cronológico de cambios (Keep a Changelog)
├── PROJECT_INDEX.md                # [ESTE ARCHIVO] Mapa jerárquico técnico y contexto de arquitectura para IA
├── AGENTS.md                       # Reglas obligatorias para agentes de IA (Antigravity y Claude Code)
├── CLAUDE.md                       # Configuración del Orquestador Puro para Claude Code y flujo /atomic
├── .MEMORY/                        # Memoria persistente y dashboard multiruta para aislamiento de contexto (/atomic v5)
│   ├── architecture.md             # Resumen ejecutivo de alta densidad del stack, módulos e invariantes (< 120 líneas)
│   ├── templates.md                # Catálogo canónico oficial de los 9 contratos canónicos (M1..M4 y U1..U3)
│   ├── telemetry.md                # Registro persistente de métricas (Tokens In/Cache/Out, tiempos, costos, Cache Hit %)
│   └── active_tasks.md             # Dashboard multiruta que indexa y resuelve planes en progreso y completados
├── .claude/                        # Configuración nativa de subagentes y skills para Claude Code
│   ├── agents/                     # Subagentes especializados (scout, designer_lead, designer_reviewer, implementer, auditor_intermediate, auditor_final)
│   └── skills/atomic/SKILL.md      # Skill /atomic v5 para ciclo de tareas atómicas en Claude Code
├── .agents/                        # Customizaciones de workspace para Google Antigravity (Gemini)
│   ├── subagents/                  # Plantillas de define_subagent (scout, designer_lead, designer_reviewer, implementer, auditor_intermediate, auditor_final)
│   └── skills/atomic/SKILL.md      # Skill /atomic v5 descubrible automáticamente en Antigravity
├── docs/                           # Especificaciones, planes y arquitectura de módulos
│   ├── atomic_(skill)/             # Infraestructura y documentación definitiva del framework /atomic v5
│   │   ├── v5_GUIA_ATOMIC.md       # Guía definitiva v5 completa, autocontenida y lista para turn-key en cualquier repositorio
│   │   ├── v5_PLAN_SISTEMA_MULTI_AGENTE_ATOMIC.md # Plan de arquitectura e ingeniería del framework v5
│   │   ├── v5_plan_tasks.md        # Cola de tareas de infraestructura v5 y bitácora de ejecución
│   │   ├── tasks_v5/               # Tareas atómicas de infraestructura T1..T7
│   │   ├── v2_SISTEMA_MULTI_AGENTE_ATOMIC.md # Documento histórico de arquitectura v2
│   │   └── tasks_v2/               # Tareas atómicas históricas v2 (T1..T6)
│   ├── plan-cartera/               # Plan de implementación modular del nuevo módulo Cartera de Inversiones
│   ├── plan-inversiones/           # Planes y especificaciones del módulo previo
│   ├── plan-objetivos/             # Plan modular de Objetivos de Ahorro (00_FLUJO_DE_TRABAJO y fases O1..O4)
│   ├── plan-pacing/                # Plan de Pacing de Gastos y Predicción Mensual
│   └── plan-runway/                # Plan de implementación del módulo de Runway de Emergencia y desendeudamiento
├── SECURITY_AUDIT.md               # Informe de auditoría de seguridad, vulnerabilidades y plan de mitigación
├── DEPENDENCIES.md                 # Catálogo detallado de librerías, versiones validadas y guía de instalación
├── GUIA_WHISPER.md                 # Guía paso a paso y comandos para instalar Whisper.cpp y modelos en cualquier ruta de Windows
├── instalar_todo.bat               # Script batch instalador automático 1-clic (Node.js 22 LTS, dependencias y build)
├── instalar_dependencias.bat       # Script batch de instalación y actualización de dependencias con compilación de frontend
├── iniciar_app.bat                 # Script batch de Windows para arranque rápido con compilación previa automática del frontend (npm run build) y apertura en navegador
├── detener_app.bat                 # Script batch de Windows 1-clic para detener y liberar los servidores en puertos 3001 y 5173
├── descargar_modelo_vision_llamacpp.bat # Script batch 1-clic para descargar Gemma 4 12B QAT (Q4_0 GGUF + mmproj BF16) listo para llama.cpp
├── package.json                    # Dependencias globales (concurrently para dev, pdfjs-dist para lectura de resúmenes PDF)
├── data/                           # Almacenamiento local de base de datos SQLite
│   ├── finanzas.db                 # Archivo de base de datos SQLite activa (ignorado en Git)
│   ├── market_fundamentals.db      # Data Lake SQLite secundario para respuestas raw de APIs y cola de mercado (ignorado en Git)
│   └── .gitkeep                    # Mantiene la carpeta en Git
├── uploads/                        # Almacenamiento local de comprobantes e imágenes subidas
│   └── .gitkeep                    # Mantiene la carpeta en Git
├── server/                         # Backend en Node.js (ES Modules, Express, SQLite nativo)
│   ├── index.js                    # Punto de entrada Express, middlewares, estáticos y health check
│   ├── db.js                       # Configuración de SQLite (node:sqlite DatabaseSync), esquemas, semillas base y creación inicial única de cuenta Efectivo + mapeo en clean install
│   ├── marketDb.js                 # Data Lake SQLite secundario: inicialización y acceso a raw_api_responses (con getCachedRawApiResponse), cartera_api_queue y caché histórico market_price_history (close + adj_close) con `getLatestHistoryMeta` (`min_date`/`max_date`) (C6-E6/E9, Plan 01)
│   ├── scripts/
│   │   ├── run-tests.js            # Runner de tests que ejecuta npm test sobre base SQLite temporal aislada
│   │   ├── seed_dummy_data.js      # Generador de datos simulados realistas (400+ transacciones, 9 meses de historial)
│   │   └── seed_dev_db.js          # Reseteo y siembra de datos de desarrollo realistas para Patrimonio, Inversiones y Estrategias
│   ├── routes/                     # Controladores y endpoints REST
│   │   ├── transactions.js         # CRUD de movimientos con soporte multi-moneda (ARS/USD), notas de crédito/reintegros vinculados o por categoría y exportación CSV
│   │   ├── transactions.test.js    # Tests unitarios de endpoints y cálculos de transacciones multi-moneda (ARS/USD)
│   │   ├── transactions.creditNotes.test.js # Tests integrales NC1: notas de crédito/reintegros, herencia, topes, saldos por cuenta, analytics, pacing y backup/restore
│   │   ├── categories.js           # CRUD de categorías y subdivisiones
│   │   ├── fixedExpenses.js        # Gastos fijos con versionado temporal de montos y medios de pago, y estado mensual
│   │   ├── fixedExpenses.test.js   # Tests unitarios de versionado temporal de medios de pago, estabilidad histórica y override mensual
│   │   ├── installments.js         # Compras en cuotas (tarjetas), progreso y vencimientos
│   │   ├── installments.test.js    # Tests unitarios de inicialización y categorización automática de cuotas
│   │   ├── analytics.js            # Resumen mensual, proyecciones y distribución jerárquica (saldo integrado con libro mayor de cuentas líquidas y blindaje de transacciones huérfanas)
│   │   ├── analytics.test.js       # Tests unitarios de invariancia de gastos variables, integración de saldo líquido con cuentas y FX, y aislamiento de transacciones huérfanas
│   │   ├── ai.js                   # Extracción de comprobantes mediante Google Gemini Vision
│   │   ├── settings.js             # Parámetros del sistema, exportación y restauración de backup JSON
│   │   ├── accounts.js             # CRUD de cuentas (con conteo de uso líquido usage_count), ordenamiento personalizado (display_order), movimientos (ledger), transferencias, FX y patrimonio
│   │   ├── accounts.test.js        # Tests unitarios de ordenamiento masivo (display_order), usage_count, clean install de Efectivo y API de cuentas
│   │   ├── investments.js          # Catálogo de activos, operaciones (trades), rentas (yields) y resumen de cartera
│   │   ├── strategies.js           # CRUD de estrategias, asignaciones, comparación cartera real vs modelo, overlap y rebalanceo
│   │   ├── creditCards.js          # CRUD de tarjetas de crédito, ciclos de facturación, consolidación de resúmenes y pagos
│   │   ├── creditCards.test.js     # Tests unitarios de cálculo de ciclos y vinculación retroactiva
│   │   ├── import.js               # Procesamiento de CSVs y resúmenes PDF de tarjetas ARS/USD, notas de crédito/reintegros vinculados (DB o lote), detección de duplicados, clasificación IA y confirmación batch en 2 pasadas
│   │   ├── import.test.js          # Tests de integración de importación CSV/PDF multimoneda, notas de crédito y rollbacks atómicos
│   │   ├── events.js               # Endpoint SSE (Server-Sent Events) para sincronización en vivo del frontend
│   │   ├── carteraCatalog.js       # Endpoints REST del catálogo de Cartera, buscador en 2 velocidades (`GET /search` Yahoo + fallback Finnhub y `POST /search/ai-assist` IA verificada), multi-listing (`attach_to_asset_id`), look-through ETF automático, reparación de metadata (`POST /assets/:id/repair-metadata` y `POST /assets/bulk-repair`), ratios CEDEAR (`GET/PUT /cedear-ratios`), acciones en lote (`bulk-update`/`bulk-delete`) y CRUD de categorías (C1/C6-E4/Plan 01)
│   │   ├── carteraWatchlists.js    # Endpoints REST de listas de seguimiento (watchlists), notas y `target_buy_price` por activo (C1/C6-E5)
│   │   ├── carteraMarket.js        # Endpoints REST de refresco de mercado, rotación en background, cotizaciones manuales, estado de cola y deep-dive de activos
│   │   ├── carteraMarket.test.js   # Tests de integración HTTP de refresco de mercado (incl. ruteo Yahoo, guardia GBp y persistencia `provider_symbol` de ETFs UCITS Irlanda), cotizaciones manuales, cola persistente y deep-dive (C3B/C6-E7)
│   │   ├── carteraTrades.js        # Endpoints REST de operaciones (trades), posiciones valuadas, `GET /trades/summary` (4 KPIs reales y 9 rangos) y `POST /trades/bulk-delete` atómico (C3/C6-E5)
│   │   ├── carteraTrades.test.js   # Tests de integración HTTP de operaciones, posiciones, `/trades/summary` y `/trades/bulk-delete` (C3/C6-E5)
│   │   ├── carteraPortfolio.js     # Endpoints REST consolidados de cartera valuada (`GET /api/cartera/portfolio` con `summary.capital_origin`), Snapshot `.md` (`/snapshot`), rendimiento histórico TWR + Drawdown (`/performance` con `peak_mode`, `min_dd_pct`, `asset_ids`/`set_id`/`watchlist_id` y `selection_info`, `/performance/sync` unificado con backfill) y Matriz de Correlación (`/correlations`, `/correlations/sync` y CRUD `/correlation-sets`) (C6-E1/E3/E5/E6/E8/E9/E10)
│   │   ├── carteraPortfolio.test.js # Tests de integración HTTP de `/api/cartera/portfolio`, cash_by_account, DCA y cotizaciones
│   │   ├── carteraCustody.js       # Endpoints REST CRUD de grupos de custodia de terceros y exclusiones por posición (`/api/cartera/custody`) (C6-E1)
│   │   ├── carteraCustody.test.js  # Tests de integración HTTP de custodia de terceros, exclusiones y doble línea en `/api/accounts/net-worth`
│   │   ├── carteraStrategy.js      # Endpoints REST de Estrategia Core-Satellite autocontenida por perfil (`/api/cartera/strategy`: overview con plantilla virtual en memoria sin seeds, `/templates`, CRUD `/roles` por `profile_id`, perfiles autocontenidos, `POST /profiles/from-template`, `POST /profiles/:id/clone`, `POST /profiles/:id/activate` con reconciliación de reservas de cash, `GET/PUT /profiles/:id/assets` con pesos modelo, `GET /profiles/:id/transition`, bandas, `init-template`, reservas virtuales de cash y Playbook por `profile_id`) (C6-E2/E3/E4/Plan 02)
│   │   ├── carteraStrategy.test.js # Tests de integración HTTP de categorías 2 niveles, perfiles, bandas, look-through ETF y reservas de cash (C6-E2)
│   │   ├── carteraImport.js        # Endpoints REST de importación de extractos (preview, confirmación atómica con auto-registro de activos y plataforma preferida, lotes y deshecho de IBKR Flex Query)
│   │   ├── carteraImport.test.js   # Tests de integración HTTP de importación de operaciones IBKR y auto-registro en catálogo
│   │   ├── carteraLlm.js           # Endpoints REST de auditoría IA de 3 pasadas (/analyze, /suggestions, /decision, /framework)
│   │   ├── carteraLlm.test.js      # Tests de integración HTTP de auditoría LLM de 3 pasadas y gobernanza
│   │   ├── runway.js               # Motor de cálculo y endpoint de Runway de Emergencia y supervivencia (meses de cobertura y desendeudamiento)
│   │   ├── runway.test.js          # Tests unitarios y de integración de Runway de Emergencia
│   │   ├── pacing.js               # Endpoints REST de ritmo de gasto mensual y proyección (pacing) consumiendo el servicio modular pacingService
│   │   ├── pacing.test.js          # Tests unitarios y de integración de Pacing y proyección de gasto
│   │   ├── savingsGoals.js         # Endpoints REST de Objetivos de Ahorro (/api/savings-goals: listado con pacing y resumen, detalle, reordenamiento masivo PUT /reorder, aportes directos/FX, retiros, gastos y cancelación)
│   │   ├── savingsGoals.test.js    # Tests de integración HTTP de endpoints de objetivos de ahorro, reordenamiento y blindaje de cuentas/transacciones ante invasión de reservas sin doble deducción y con reversión en borrados
│   │   └── cartera.test.js         # Tests de integración HTTP de catálogo, enriquecimiento externo, categorías y watchlists
│   ├── services/
│   │   ├── accountQueries.js       # Consultas de cuentas, cotizaciones y settings (desacopladas de cartera)
│   │   ├── accountQueries.test.js  # Tests unitarios de consultas de cuentas y cotizaciones
│   │   ├── assetValuation.js       # Registro del proveedor de valuación de inversiones para el patrimonio
│   │   ├── assetValuation.test.js  # Tests unitarios del registro y fallback del proveedor de valuación
│   │   ├── carteraCatalog.js       # Lógica pura del catálogo: monedas de catálogo vs operables (`CARTERA_CURRENCIES`/`LEDGER_TRADE_CURRENCIES`/`isTradeableCurrency`), normalización de tickers y bolsas IBKR (`normalizeIbkrExchange`), validación de ISIN, colores HEX y sugerencia de clases
│   │   ├── carteraCatalog.test.js  # Tests unitarios de validación y lógica pura del catálogo
│   │   ├── carteraCapital.js       # Motor puro y consultas de Aporte Neto Propio, Origen del Capital (Propio vs. Ganancias, 100% propio en pérdida) y resolución de los 15 rangos extendidos (`1s..1a, 2a..10a, DTD, Todo`) (C6-E5/E8)
│   │   ├── carteraCapital.test.js  # Tests unitarios de los 15 rangos extendidos, flujos externos y fórmula exacta Capital Propio vs. Ganancias (C6-E5/E8)
│   │   ├── carteraCorrelations.js  # Motor puro de Matriz de Correlación multi-mercado (C6-E9): retornos observados sin forward-fill (`daily|weekly|monthly`), auto-frecuencia por ventana (`3m..DTD`), bloqueo mensual `<1a`, modos `blocks` (índice ponderado días hábiles) y `assets` (sin tope de 10: cartera abierta, watchlists o `cartera_correlation_sets`), Top 3 Solapamiento/Diversificadores y backfill incremental hacia atrás on-demand (`syncCorrelationHistory`) reutilizando resolvedor UCITS E7
│   │   ├── carteraCorrelations.test.js # Tests unitarios de retornos sin forward-fill, Pearson exacto, matriz >10 activos, exclusión de benchmark en Top 3, serie ponderada de bloques y backfill incremental hacia atrás (C6-E9)
│   │   ├── carteraFundamentals.js  # Lógica pura de fundamentales y valuación: snapshots (`financial_currency`), conversión FX de estados contables (`convertStatementsCurrency`), WACC, DCF y múltiplos
│   │   ├── carteraFundamentals.test.js # Tests unitarios de cálculo de fundamentales, valuación DCF y múltiplos
│   │   ├── carteraPerformance.js   # Motor puro de rendimiento histórico y Drawdown: cálculo diario interno de Valor, TWR encadenado vs 9 benchmarks, filtro por `asset_ids`/`set_id`/`watchlist_id` con `selection_info` (omitiendo `brokerMovements`) y `computeDrawdowns` (`peak_mode=window|all_time`, `min_dd_pct`, episodios y KPIs), downsampling `Auto|Diario|Semanal|Mensual` con protección de pisos `Math.min` para `dd_pct`/`bench_dd_pct`, cobertura y sync unificado con backfill incremental hacia atrás en `market_price_history` con resolución UCITS/ISIN y persistencia de `provider_symbol` (C6-E6/E7/E8/E10)
│   │   ├── carteraPerformance.test.js # Tests unitarios de TWR diario con depósitos, `computeDrawdowns`, `peak_mode`, protección de pisos en downsampling, fallback sin flujos externos, granularidad y sync incremental aislado en `market_fundamentals.db` (C6-E6/E8)
│   │   ├── carteraPortfolio.js     # Lógica pura de agregación de cartera: consolidación propia vs custodia de terceros, `cash_by_account`, `avg_price_base`, pesos por broker y consolidados, métricas DCA, variación diaria (`day_change_base`/`day_change_pct`) y `realized_pnl_total` (C6-E1/E4)
│   │   ├── carteraPortfolio.test.js # Tests unitarios de agregación de cartera, `cash_by_account`, pesos por broker y custodia de terceros
│   │   ├── carteraStrategy.js      # Motor puro Core-Satellite: 5 plantillas puras virtuales (`STRATEGY_TEMPLATES`, 5 sub-factores exactos de Satélite), roles customizables (`DEFAULT_ROLE_GROUPS`, `role_summary`), evaluación de estados con margen ±m, tabla maestra, sub-distribución base 100%, Cash Libre/Reservado, doble tope individual, doble exposición sectorial, modelo de riesgo por activo (`RISK_LEVELS`, `resolveEffectiveRiskLevel`, `concentrations.risk` con 4 niveles, Cash separado y tope acumulado `Alto + Muy Alto`) y simulador puro de transición `computeProfileTransition` (C6-E2/E4/Plan 02/02b)
│   │   ├── carteraStrategy.test.js # Tests unitarios del motor Core-Satellite, estados ±m, tácticos/descartados, reservas, concentraciones, modelo de riesgo y simulador de transición (C6-E2/Plan 02/02b)
│   │   ├── carteraSnapshot.js      # Constructor puro de `publicPortfolioSnapshot` (soporte dual `sourceMode=real|model` con pesos modelo, múltiplos ponderados y `concentrations.risk_exposure`) y renderizador Markdown (`.md`) en Modo Privado (solo % y ratios) o Completo (C6-E3/Plan 02/02b)
│   │   ├── carteraSnapshot.test.js # Tests unitarios de privacidad estricta y pruebas de integración HTTP de convicción, Playbook y Snapshot `.md` (C6-E3)
│   │   ├── carteraImport.js        # Orquestador del importador de cartera: deduplicación, auto-registro automático de activos y cotizaciones desde IBKR Flex Query con vinculación de plataforma preferida (default_account_id), resolución de cuentas/listings y confirmación/deshecho transaccional de lotes
│   │   ├── carteraQueue.js         # Cola persistente de consultas a Alpha Vantage (budget diario, reintentos y procesamiento asíncrono)
│   │   ├── carteraQueries.js       # Consultas SQL optimizadas y lecturas de activos, listings, categorías y watchlists
│   │   ├── carteraRefresh.js       # Orquestador del refresco de precios (Finnhub, Binance, Yahoo con ruteo directo UCITS/ISIN, fallback inteligente y persistencia `provider_symbol`) y rotación de fundamentales (desbloqueada sin AV key, conversión FX de `financialCurrency` y subyacentes de CEDEARs) (C3B/C6-E4/E7/Plan 01)
│   │   ├── cedearValuation.js      # Lógica y fórmulas financieras para CEDEARs: ratios de conversión, paridad, precio teórico en ARS, dólar implícito y spread vs CCL
│   │   ├── eventBus.js             # Bus de eventos en memoria (EventEmitter nativo) para notificaciones en tiempo real
│   │   ├── eventBus.test.js        # Tests unitarios del bus de eventos
│   │   ├── llmAdapter.js           # Adaptador multi-proveedor (llama-server, Ollama, OpenRouter, Gemini), parseo <think>, gobernanza estricta y orquestador de 3 pasadas
│   │   ├── llmAdapter.test.js      # Tests unitarios de gobernanza, clamping, parseo y orquestación LLM
│   │   ├── llm/
│   │   │   └── llmAdapter.js       # Re-export canónico del adaptador LLM
│   │   ├── fx.js                   # Conversiones de moneda y dólar promedio (lógica pura desacoplada)
│   │   ├── fx.test.js              # Tests unitarios de conversiones FX y dólar promedio
│   │   ├── geminiParser.js         # Orquestador OCR de comprobantes (Gemini Vision API y LM Studio local con fallback bidireccional automático)
│   │   ├── geminiParser.test.js    # Tests unitarios de LM Studio Vision, guardia de VRAM, ruteo/fallback Gemini↔LM Studio y manejo de errores/moneda en Telegram
│   │   ├── lmStudioVision.js       # Cliente local de LM Studio Vision (/v1/chat/completions, /api/v0/models), guardia de VRAM (nvidia-smi/rocm-smi + lms --estimate-only) y auto-carga con --ttl
│   │   ├── ibkrFlex.js             # Parser y normalizador de extractos CSV de Interactive Brokers (Activity Flex Query)
│   │   ├── ibkrFlex.test.js        # Tests unitarios del parser de Flex Query de IBKR
│   │   ├── marketData/             # Clientes desacoplados para proveedores externos de datos de mercado
│   │   │   ├── providerError.js    # Error tipado ProviderError para control de fallos y rate limits
│   │   │   ├── finnhub.js          # Cliente de Finnhub para búsqueda de símbolos, cotizaciones (/quote) y perfil de empresa
│   │   │   ├── alphavantage.js     # Cliente de Alpha Vantage para fundamentales (OVERVIEW, estados contables) y cotización global
│   │   │   ├── binance.js          # Cliente de Binance para cotizaciones y variaciones 24h de pares cripto (/ticker/price, /ticker/24hr)
│   │   │   ├── yahooFinance.js     # Cliente de Yahoo Finance (yahoo-finance2) para búsqueda determinista (`searchYahooInstruments`), cotizaciones de ETFs/CEDEARs, resolución UCITS Irlanda/Europa (`IE...`/`LU...`, `LSEETF`, `SMART`), guardia de peniques `GBp`/`GBX` ÷ 100 → `GBP`, búsqueda por ISIN (`searchYahooSymbolByIsin`), look-through sectorial ETF (`normalizeYahooSectorWeights`/`getYahooEtfBreakdown`), FX con caché 12h (`getYahooFxRate`), perfil cualitativo (`financial_currency`) y cierres diarios históricos con `adj_close` (`getHistoricalCloses`) (C3B/C6-E6/E7/Plan 01)
│   │   │   ├── openfigi.js         # Cliente de OpenFIGI para mapeo de tickers US a FIGI y ShareClass FIGI
│   │   │   └── marketData.test.js  # Tests unitarios de los adaptadores de Finnhub, Alpha Vantage, Binance, Yahoo Finance y OpenFIGI
│   │   ├── pacingService.js        # Motor modular de cálculo de ritmo de gastos variables (pacing): acumulados, benchmark 3M, proyección a fin de mes, cálculo de hitos proactivos con salto inteligente anti-spam, diagnósticos objetivos contextuales y formateo de mensajes para Telegram
│   │   ├── pacingService.test.js   # Tests unitarios de lógica pura de pacing, cálculo de hitos con salto inteligente, cruce gasto vs tiempo y formateadores de mensajes
│   │   ├── portfolio.js            # [Módulo viejo Inversiones] Lógica financiera de cartera; re-exporta funciones migradas a fx.js y positions.js
│   │   ├── portfolio.test.js       # Tests unitarios de cálculos FX y conversiones
│   │   ├── portfolioQueries.js     # [Módulo viejo Inversiones] Posiciones valuadas (loadPositions); re-exporta funciones migradas a accountQueries.js
│   │   ├── positions.js            # Lógica pura de replay de posiciones on-the-fly con desempate por hora, valuación de mercado/costo y montos de trade
│   │   ├── positions.test.js       # Tests unitarios de replay de posiciones, valuación de cartera y re-exports
│   │   ├── savingsGoalsService.js  # Motor contable de bolsillos virtuales y reservas de ahorro vinculadas a cuentas reales: reservas y disponibles por cuenta/objetivo, pacing dual cronograma/real, aportes con conversión FX automática, retiros, imputación de gastos, cancelación y deducción en cascada por invasión de reservas
│   │   ├── savingsGoalsService.test.js # Tests unitarios de reservas, cálculo de ritmo de ahorro, pacing semáforos, cancelaciones y deducción en cascada
│   │   ├── statementParsers/       # Arquitectura extensible de parsers de resúmenes de tarjeta en PDF
│   │   │   ├── index.js            # Registro de formatos (auto-detección y selección explícita)
│   │   │   ├── pdfReader.js        # Extractor de texto y coordenadas X/Y por página mediante pdfjs-dist
│   │   │   ├── mercadoPagoCard.js  # Parser de resúmenes PDF de Tarjeta de Crédito Mercado Pago (ARS/USD, cuotas, impuestos y conciliación)
│   │   │   └── mercadoPagoCard.test.js # Tests unitarios del parser de Mercado Pago y registro de formatos
│   │   ├── reminderScheduler.js    # Programador y monitor de alertas de vencimiento de gastos fijos y cuotas por Telegram (umbrales de 7d, 3d, 24h y día de vencimiento, consolidación de mensajes, ventana horaria 09:00-21:00 ART y deduplicación persistente en SQLite) junto con notificaciones proactivas: resumen semanal dominical, alerta de presupuesto y monitor proactivo de hitos de pacing de variables (50%, 75%, 100%, 125%+) con salto inteligente anti-spam y diagnóstico formal
│   │   ├── reminderScheduler.test.js # Tests unitarios de cálculo de fechas, límites de mes, umbrales, ventana horaria, consolidación de avisos, resumen semanal dominical, alerta de ritmo de presupuesto y deduplicación
│   │   ├── telegramBot.js          # Servicio de bot de Telegram: copiloto financiero con consultas rápidas (/cuentas con saldos y liquidez multimoneda, /objetivos y /metas para estado, ritmo y avance de objetivos de ahorro, /tarjetas con ciclos, consumos y cierres, /ritmo y /pacing para consulta instantánea bajo demanda del estado exclusivo de gastos variables con 5 viñetas y diagnóstico objetivo, /hormiga con desglose de microgastos, /fijos con flujo interactivo en 2 toques para pagar con medio asignado u otra cuenta registrada y deshacer), long polling nativo con timeout de 15s, manejo seguro de 502/504, reconexión automática y reintento en texto plano ante rechazo de Markdown, parseo heurístico con aprendizaje histórico, carga de compras en cuotas (texto/audio) con detección diacrítica insensible a acentos de tarjetas y asignación closest-match, transferencias entre cuentas (/transferir, lenguaje natural e imagen con conversión), reintegros/notas de crédito por imagen con selector de gasto origen, deducción automática de reservas de ahorro en gastos/transferencias/cuotas con aviso en recibo, SSE y reversión íntegra al pulsar [Deshacer], OCR de comprobantes (fotos o PDF) vía LM Studio/Gemini con normalización de medios/tarjetas, notas de voz con Whisper, teclados inline interactivos, comandos (/resumen, /movimientos, /deshacer) y persistencia con timestamp original de Telegram
│   │   ├── telegramBot.test.js     # Tests unitarios de estado, test de token, parseo de texto, detección diacrítica y cálculo de cuotas/fechas de ciclo, selector interactivo de tarjetas, transferencias, comandos de consulta (/cuentas, /objetivos, /metas, /tarjetas, /hormiga, /fijos), invasión de reservas de objetivos con auto_deduct en recibos y reversión con [Deshacer], detección de documentos PDF/imágenes, lifecycle, teclados inline, recibos y callbacks
│   │   ├── whisperService.js       # Servicio modular de transcripción con Whisper.cpp (GPU Vulkan AMD/NVIDIA/Intel, fallback CPU con -ng, modelo medium.bin/small.bin, prompt de sesgo in-context dinámico, diagnóstico y ffmpeg)
│   │   └── whisperService.test.js  # Tests unitarios de configuración, parsing de dispositivos Vulkan, diagnósticos de hardware y prompt dinámico
│   └── utils/
│       ├── creditNotes.js          # Validación de notas de crédito/reintegros y borrado en cascada transaccional (gasto padre + reintegros hijos)
│       ├── csvParser.js            # Parser nativo RFC-4180 multimoneda (ARS/USD), flags booleanos y auto-detección de columnas CSV
│       ├── csvParser.test.js       # Tests unitarios del parser CSV nativo (montos, fechas, monedas y mapeo)
│       ├── dates.js                # Funciones auxiliares de cálculo y formateo de fechas locales (Argentina)
│       ├── decimal.js              # Aritmética decimal exacta con big.js (hasta 12 decimales)
│       ├── decimal.test.js         # Tests unitarios de utilidades decimales
│       ├── ledger.js               # Motor de ledger contable: inserción de movimientos, saldos, getLiquidBalance consolidado, mirrorIncomeExclusionSql() tolerante y alertas de liquidez
│       ├── ledger.test.js          # Tests unitarios de movimientos en ledger y exclusión condicional de rentas
│       ├── obligationsCategory.js  # Utilitario para garantizar y obtener la categoría "Pago de obligaciones" y subdivisiones dinámicas por tarjeta
│       ├── paymentMethods.js       # Clasificación y resolución de medios de pago hacia cuentas
│       ├── paymentMethods.test.js  # Tests unitarios de clasificación de medios de pago
│       └── validation.js           # Validadores comunes (monedas, fechas, montos)
└── client/                         # Frontend SPA en React 19 + Vite + Tailwind CSS
    ├── package.json                # Dependencias frontend (Lucide, Recharts, etc.)
    ├── vite.config.js              # Configuración de compilación Vite y proxy hacia el backend
    ├── tailwind.config.js          # Configuración de estilos y paleta de colores
    ├── public/                     # Recursos estáticos servidos directamente
    │   └── instructivo_bot_telegram.pdf # Guía paso a paso en PDF para configurar el bot de Telegram
    └── src/
        ├── main.jsx                # Punto de entrada ReactDOM
        ├── App.jsx                 # Estado global, barra de pestañas y orquestador de modales
        ├── index.css / App.css     # Estilos globales y temas oscuros
        ├── components/             # Componentes de vistas, tarjetas y modales
        │   ├── Header.jsx          # Barra de navegación superior, selector de mes y accesos rápidos
        │   ├── DashboardView.jsx   # Vista principal bimonetaria con KPIs (conmutador ARS/USD e indicador contraparte simultáneo en esquina), franja de patrimonio neto, ritmo de gasto (PacingCard), Runway de Emergencia (RunwayCard) y gráficos
        │   ├── TransactionsView.jsx# Vista de movimientos con filtros avanzados (incl. notas de crédito), sub-filas desplegables de reintegros, búsqueda, comprobantes y badge de cuenta
        │   ├── AccountsView.jsx    # Hub integral de Cuentas, liquidez multimoneda (ARS/USD/USDT), operaciones (crear, transferir, convertir FX, ajustar, vincular medios de pago), modo de ordenamiento interactivo (drag-and-drop / flechas con actualización optimista) e historial integrado
        │   ├── AccountsHistory.jsx # Historial operativo de Cuentas con 3 pestañas (Conversiones FX con Dólar Promedio, Transferencias y Movimientos) y filtro por cuenta
        │   ├── FixedExpensesView.jsx # Vista de gastos fijos bimonetaria (ARS/USD) con versionado temporal de montos y medios de pago, medio por defecto dinámico según uso/cuentas, pago a 1 clic sin pérdida de scroll y override mensual
        │   ├── InstallmentsView.jsx # Vista de compras en cuotas con filtro segmentado Activos/Finalizados/Todos, barras de progreso y cálculo de meses
        │   ├── CreditCardsView.jsx # Vista de tarjetas de crédito con tarjetero visual, ciclos y resúmenes
        │   ├── CategoryAnalyticsView.jsx # Vista dedicada de Distribución & Porcentajes con selector bimonetario ARS/USD y aislamiento estricto (Sunburst / Pie)
        │   ├── CategoriesManager.jsx # Gestión de categorías y creación de subdivisiones
        │   ├── AntExpenseRadar.jsx # Tarjeta de análisis y proyección de gastos hormiga
        │   ├── PacingCard.jsx          # Widget de ritmo de gasto mensual (termómetro visual de días vs variables, proyección y semáforo)
        │   ├── RunwayCard.jsx              # Tarjeta de Runway de Emergencia (supervivencia, semáforo de salud y desendeudamiento progresivo)
        │   ├── SmartUploadModal.jsx # Modal para subir/pegar imágenes y escanear comprobantes con IA (con selector opcional de cuenta)
        │   ├── QuickExpenseModal.jsx # Modal de carga manual rápida para gastos normales, ingresos, hormiga o reintegros/notas de crédito (con preselección automática de cuenta líquida más usada y sugerencias reales)
        │   ├── CreditCardModal.jsx # Modal de creación y edición de tarjetas de crédito
        │   ├── ImportModal.jsx     # Modal guiado paso a paso para importación de extractos bancarios CSV
        │   ├── SettingsView.jsx    # Vista completa de configuración con grupos temáticos en menú lateral y guardado global
        │   ├── common/             # Primitivas comunes y componentes reutilizables
        │   │   └── ui.jsx          # Primitivas comunes de UI (ModalShell, Field, WarningBox, ErrorBox, SegmentedControl, clases de botones e inputs)
        │   ├── accounts/           # Componentes desacoplados del módulo de Cuentas
        │   │   ├── labels.js       # Constantes, etiquetas de cuentas/tipos/cotizaciones/monedas y resolución dinámica de medio de pago por defecto y sugerencias
        │   │   ├── AccountCard.jsx # Tarjeta individual de cuenta con saldos multimoneda, desglose Total / Reservado / Disponible ante metas vinculadas, manija de arrastre y flechas de orden
        │   │   ├── AccountSelect.jsx # Selector opcional de cuenta para modales de carga de movimientos
        │   │   ├── NetWorthStrip.jsx # Franja resumen de patrimonio neto en el Dashboard
        │   │   ├── UsdAveragePanel.jsx # Panel y gráfico de costo y promedio ponderado del dólar
        │   │   └── modals/         # Modales de operaciones de cuentas
        │   │       ├── AccountModal.jsx # Crear/editar cuenta y saldos de apertura
        │   │       ├── AdjustmentModal.jsx # Ajustes de saldo manuales en el ledger
        │   │       ├── ConversionModal.jsx # Conversión/compra/venta de divisas (FX)
        │   │       ├── FxRateModal.jsx # Carga y consulta de cotizaciones de referencia
        │   │       ├── PaymentMethodMappingModal.jsx # Vinculación de medios de pago con cuentas (crear, vincular o ignorar)
        │   │       └── TransferModal.jsx # Transferencias entre cuentas con comisiones y confirmación interactiva de invasión de reservas (409)
        │   ├── savingsGoals/       # Módulo de Objetivos de Ahorro (O1–O4)
        │   │   ├── SavingsGoalsView.jsx # Vista principal de la pestaña Objetivos con KPIs consolidados por moneda, selector de estado, modo "Organizar Objetivos" (drag-and-drop / flechas con actualización optimista) y grilla reactiva
        │   │   ├── SavingsGoalCard.jsx  # Tarjeta individual con barra dual (reservado vs gastado), marcador vertical a hoy, termómetro de ritmo/pacing, cuentas respaldatorias y controles de reordenamiento en modo organizar
        │   │   └── modals/         # Modales de operaciones de objetivos
        │   │       ├── GoalFormModal.jsx       # Alta y edición de objetivos con aporte inicial opcional y paleta de colores
        │   │       ├── GoalContributeModal.jsx # Aporte directo o con conversión FX automática en vivo (CCL/MEP/Cripto/Manual)
        │   │       ├── GoalWithdrawModal.jsx   # Retiro parcial hacia cuenta de origen respaldatoria
        │   │       ├── GoalSpendModal.jsx      # Final Feliz: gasto real en transacciones imputado al objetivo liberando reservas sin reducir ahorro acumulado
        │   │       ├── GoalCancelModal.jsx     # Cancelación de objetivo con devolución automática de reservas y resolución de gastos (pérdida total / reembolso 100% / reembolso parcial)
        │   │       └── GoalHistoryModal.jsx    # Historial auditable de movimientos del objetivo con badges semánticos
        │   ├── cartera/            # Nuevo módulo integral de Cartera (C1–C6)
        │   │   ├── labels.js       # Constantes y etiquetas de clases de activos, monedas, calls, colores, proveedores, regímenes de DCF, lentes primarias, recomendaciones de IA y disclaimers
        │   │   ├── CarteraView.jsx # Vista contenedora con 6 sub-pestañas definitivas (Estrategia, Rendimiento, Posiciones, Catálogo, Watchlists y Operaciones), refresco con TTL 15m y barra de estado de rotación
        │   │   ├── StrategyView.jsx # Vista principal de Estrategia Core-Satellite (C6-E2/E3/E4/E5/Plan 02/02b): selector claro Perfil Activo vs Borrador en evaluación, banner de plantilla virtual (5 opciones + Adoptar y Personalizar), micro-barra Capital Propio vs. Ganancias en Hero, resumen dinámico por rol estratégico, perfiles autocontenidos, accesos a Activos/Modelo y Simulador de Transición, Tabla Maestra con margen ±m, sub-distribución interna base 100%, Cash Libre/Reservado, doble tope individual, doble exposición sectorial, tarjeta Exposición por Nivel de Riesgo (4 niveles + Cash separado + acumulado Alto+Muy Alto + alertas KPI), panel Playbook & Hoja de Ruta por perfil y exportador Snapshot `.md` dual
        │   │   ├── AssetSelectionDrawer.jsx # Panel desplegable reutilizable de personalización de activos (buscador en catálogo, checkboxes sin tope con badge `%` cartera vs Watchlist/Catálogo, atajos y guardado/actualización en `cartera_correlation_sets`) consumido por Barra Global y Correlación (C6-E10)
        │   │   ├── PerformanceView.jsx # 6ª sub-pestaña Rendimiento estilo IBKR (C6-E6/E8/E9/E10): Barra Global Única en 2 filas (`USD/ARS`, `Broker`, `Bloque`, `Universo/Selección + Personalizar`, `Benchmark`, 1 único botón `Sincronizar histórico`, 15 rangos `1s..1a | 2a..10a, DTD, Todo` y `Granularidad`), aviso transparente `selection_info`, fix `min-w-0` en `xl:col-span-9`, rail lateral compacto, gráfico triple Valor / TWR / Drawdown Underwater con referencia pico `Período|Histórico` y `<ReferenceArea>` interactivo, `<DrawdownPanel />`, `<CorrelationMatrixPanel />` y tarjeta Posiciones Principales (Top 5 filtrado)
        │   │   ├── DrawdownPanel.jsx # Panel de riesgo y drawdown ("Estómago de Cartera") en Rendimiento (C6-E8): 4 KPIs (DD Actual, Max DD vs Benchmark, Mayor tiempo bajo el agua, % días bajo el agua + recuperación promedio) y tabla interactiva de episodios (umbral `≥1%/2%/5%`, `Top 5/10`, clic para resaltar en gráfico Underwater)
        │   │   ├── CorrelationMatrixPanel.jsx # Panel interactivo de Matriz de Correlación en Rendimiento (C6-E9/E10): default `Por Activo` + `Por Bloque` (con aviso claro si `< 2` bloques clasificados), hereda `range`/`granularity`/`benchmark`/sync de la Barra Global (piso `3m`, `Todo → 10a`), desacople opcional de universo (`Seguir filtro global` vs `Todas las posiciones abiertas` / `Watchlists` / `Guardada` / `Personalizar solo matriz` con `AssetSelectionDrawer`), mapa de calor oscuro con headers sticky H+V y modo compacto `>10`, Inspector de Par y Top 3 Solapamiento / Diversificadores
        │   │   ├── MetricCells.jsx # Celdas compartidas de precio (con `DayChangeBadge`), call, barra de consenso y métricas fundamentales (`MarketMetricsHeader` / `MarketMetricsCells`) usadas en Posiciones y Watchlists (C6-E1/E4)
        │   │   ├── PositionsView.jsx # Vista de Posiciones (C6-E1/E2/E3/E4/Plan 02b): agrupación por Bloque Estratégico, Cuenta/Broker (con fila fija Cash al pie) o Clase, lente Financiera vs Fundamental, filtro por nivel de riesgo, toggle densidad Compacta/Cómoda, variación diaria en KPI y precio, pills de convicción (`T1/T2/T3`) y riesgo (heredado vs override), PPP unitario + Costo, subtítulo DCA y sección auditable de custodia de terceros
        │   │   ├── PositionDrawer.jsx # Panel lateral de detalle de posición consolidada: KPIs, convicción y regla de salida, desglose por broker, ciclo DCA actual, asignación de custodia e historial reciente de trades (C6-E1/E3)
        │   │   ├── CatalogView.jsx # Catálogo de activos (C1/C5/C6-E4/Plan 01/02b): filtro por nivel de riesgo, checkboxes + barra flotante en lote (bloque, convicción, riesgo/herencia, reparar fichas con Yahoo, eliminar con protección y desactivación de activos con trades), badges de estado (`En Cartera`/`En Watchlist`/`Sin seguimiento`) y riesgo, variación diaria `%`, botón `+ Operar`, toggle densidad Compacta/Cómoda, vista Operativa vs Análisis DCF/IA y botón Marco IA
        │   │   ├── WatchlistsView.jsx # Watchlists Radar Accionable (C1/C6-E5): `target_buy_price` inline con badge de proximidad (`En zona`), bloque estratégico destino destacando huecos (`Sin implementar`/`En construcción`), filtros rápidos de radar, métricas de mercado (`MetricCells`), notas inline y botón `+ Operar`
        │   │   ├── OperationsView.jsx # Vista de operaciones (C3/C6-E5/E8): 15 rangos extendidos (`1s..1a | 2a..10a, DTD, Todo`), selector de agrupación (`Plana|Semanal|Mensual|Trimestral`), 4 KPIs reales (Aporte Neto Propio, PyG Realizada Neta, Origen del Capital Propio vs. Ganancias, Comisiones & Actividad), filtros por tipo/origen/búsqueda y borrado en lote atómico
        │   │   └── modals/         # Modales de operaciones de cartera
        │   │       ├── AssetSearchModal.jsx # Buscador en 2 velocidades (Yahoo Finance determinista + Desambiguar con IA verificada), moneda/precio real con badges Operable vs Solo seguimiento/Backtest, vinculación multi-listing (`attach_to_asset_id`), ratio CEDEAR opcional y selector de plataforma preferida (Plan 01)
        │   │       ├── AssetModal.jsx       # Alta y edición integral: botón Reparar ficha (Yahoo), tesis, calls, convicción (`tier_1/2/3`), nivel de riesgo (heredar bloque vs override propio), regla de salida, bloque jerárquico, look-through sectorial ETF, editor de ratio CEDEAR + Fair Value USD/ARS, notas, pestaña Mercado con insignias de régimen y lente primaria, pestaña IA con DCF Base vs Estresado, Reverse DCF expectativas, tesis Bull/Bear, 3 riesgos de ruina, acordeón <think> y botones Adoptar/Descartar
        │   │       ├── CategoriesModal.jsx  # Gestión de bloques Nivel 1 (con riesgo default opcional) y sub-bloques Nivel 2 con color HEX + pestaña de Roles Estratégicos customizables por perfil (`profile_id`) (C6-E2/E4/Plan 02/02b)
        │   │       ├── StrategyProfileModal.jsx # Alta desde plantilla (permanente), clonado atómico de perfil, creación manual y edición de bandas objetivo, margen ±m, topes individuales, topes de riesgo opcionales (incl. acumulado Alto+Muy Alto) y banda de cash (C6-E2/Plan 02/02b)
        │   │       ├── ProfileAssetsModal.jsx # Asignación rápida de activos del catálogo a bloques de un perfil, pesos modelo (%), convicción, regla de salida y copia desde otro perfil (Plan 02)
        │   │       ├── ProfileTransitionModal.jsx # Simulador de transición/rebalanceo Cartera Real → Perfil evaluado (por bloque y por activo modelo, compras/ventas y rotación estimada) (Plan 02)
        │   │       ├── CashReservationModal.jsx # Alta/edición de reservas virtuales de cash por broker hacia un bloque o activo destino (C6-E2)
        │   │       ├── PlaybookModal.jsx # Editor de Principios Rectores, Reglas Operativas y Hoja de Ruta estratégica por perfil (`profile_id`) (C6-E3/Plan 02)
        │   │       ├── SnapshotExportModal.jsx # Exportador y vista previa de Snapshot Markdown `.md` dual (Cartera Real bajo este perfil vs Estrategia Modelo pura; Modo Privado solo % por defecto / Completo opcional) (C6-E3/Plan 02)
        │   │       ├── CustodyGroupsModal.jsx # Gestión CRUD de personas/grupos de custodia de terceros (ej. Juli, Luna) (C6-E1)
        │   │       ├── AddToWatchlistModal.jsx # Vinculación de activos a listas de seguimiento con notas
        │   │       ├── TradeModal.jsx       # Alta y edición de operaciones (compra/venta) con tenencia en tiempo real, preselección de plataforma y nombre limpio de plataforma (acc.name)
        │   │       ├── IbkrImportModal.jsx  # Modal guiado de importación de extractos de Interactive Brokers (upload CSV, preview clasificado con banner de auto-registro de activos, mapeo de cuentas/listings, botón dinámico de importación y confirmación/historial de lotes)
        │   │       ├── LlmFrameworkModal.jsx # Configuración de principios rectores de inversión (Munger, Buffett, Damodaran, Mauboussin) y selector de proveedor LLM primario
        │   │       └── WatchlistModal.jsx   # Creación y renombramiento de watchlists
        │   └── investments/        # [Módulo viejo] Patrimonio & Inversiones (se eliminará en Cartera C8)
        │       ├── labels.js       # Constantes de inversiones; re-exporta constantes de cuentas de accounts/labels.js para compatibilidad
        │       ├── ui.jsx          # Re-export de primitivas comunes desde common/ui.jsx para compatibilidad
        │       ├── InvestmentsView.jsx # Vista contenedora con sub-pestañas (Patrimonio / Portafolio / Estrategias / Historial)
        │       ├── NetWorthPanel.jsx # Panel de patrimonio consolidado, subtotales, botonera de operaciones y grilla de cuentas
        │       ├── PortfolioView.jsx # Vista de portafolio con KPIs consolidados, filtros y tabla de posiciones
        │       ├── PositionRow.jsx # Fila individual de posición valuada con acciones y sub-tabla expandible de trades
        │       ├── StrategyPlanner.jsx # Gestor de estrategias: lista, detalle y contenedor de comparación y rebalanceo
        │       ├── StrategyComparison.jsx # Comparador de estrategia contra cartera real (BarChart y tabla de desvíos) o contra otra estrategia (overlap y donuts)
        │       ├── RebalancePanel.jsx # Calculadora de rebalanceo hacia pesos objetivo con aportes nuevos y venta opcional
        │       ├── OperationsHistory.jsx # Historial de trades, rentas, transferencias, conversiones FX y movimientos
        │       └── modals/         # Modales de operaciones financieras de inversión
        │           ├── AssetModal.jsx  # Alta y edición de instrumentos financieros
        │           ├── PriceUpdateModal.jsx # Actualización manual de cotizaciones de activos
        │           ├── QueueModal.jsx  # Visualización de consultas de balances en cola y reintento manual
        │           ├── StrategyModal.jsx # Creación y edición de estrategias con editor interactivo de asignaciones y barra de suma
        │           ├── TradeModal.jsx  # Compra y venta de activos con preview de PPP y validación de liquidez
        │           └── YieldModal.jsx  # Registro de rentas/dividendos con retención e ingreso espejo
        ├── services/
        │   └── api.js              # Cliente HTTP centralizado con llamadas a todos los endpoints (incluye activos, trades, rentas, estrategias, vinculación de medios de pago, cola de mercado, deep-dive, runway, pacing y objetivos de ahorro)
        └── utils/
            ├── format.js           # Formateadores de moneda (formatCurrency, formatMoney), cantidades (formatQuantity), porcentajes (formatPct), normalización decimal (normalizeDecimalInput) y cálculo de ciclo de cuotas (calculateInstallmentStartMonth)
            └── viewModes.js        # Configuración de modos de vista (Simple, Estándar, Pro, Personalizado) y resolución de pestañas visibles en la barra superior (incluyendo pestaña Objetivos)
```

---

## 2. 🗄️ Esquema de Base de Datos (`server/db.js`)

Motor: **`node:sqlite` nativo (`DatabaseSync`)**. Llaves foráneas activadas con `PRAGMA foreign_keys = ON`.

| Tabla | Columnas Principales | Descripción / Relación |
| :--- | :--- | :--- |
| `categories` | `id`, `name`, `type` ('ingreso'\|'gasto'), `icon`, `color`, `is_default` | Categorías de primer nivel. |
| `subdivisions` | `id`, `category_id`, `name`, `is_default` | Subcategorías jerárquicas asociadas a una categoría padre (`FK: category_id -> categories.id ON DELETE CASCADE`). |
| `fixed_expenses` | `id`, `name`, `currency` ('ARS'\|'USD'), `category_id`, `subdivision_id`, `due_day`, `notes`, `is_active`, `created_at` | Registro maestro del gasto fijo recurrente mensual. Soporte multi-moneda (ARS/USD). |
| `fixed_expense_versions` | `id`, `fixed_expense_id`, `amount`, `currency` ('ARS'\|'USD'), `effective_from` (YYYY-MM), `effective_to` (YYYY-MM\|NULL), `payment_method`, `account_id` | **Histórico de importes, monedas y medios de pago**: Permite predeterminar la divisa, medio de pago/cuenta y versionar aumentos o cambios de condiciones a partir de un mes sin alterar meses pasados (`FK: account_id -> accounts.id ON DELETE SET NULL`). |
| `fixed_expense_payments` | `id`, `fixed_expense_id`, `month` (YYYY-MM), `status` ('pending'\|'paid'), `paid_at`, `transaction_id` | Control de estado de pago mes a mes por cada gasto fijo (`UNIQUE(fixed_expense_id, month)`). |
| `installments` | `id`, `description`, `total_amount`, `installment_amount`, `total_installments`, `start_month`, `end_month`, `due_day`, `card_or_entity`, `category_id`, `subdivision_id`, `is_active` | Planes de compras en cuotas (tarjetas o préstamos) categorizadas automáticamente en "Pago de obligaciones". |
| `installment_payments` | `id`, `installment_id`, `month`, `installment_number`, `status` ('pending'\|'paid'), `paid_at`, `transaction_id` | Seguimiento mensual de cada cuota individual (`UNIQUE(installment_id, month)`). |
| `due_reminders` | `id`, `reminder_type` ('fixed_expense'\|'installment'), `ref_id`, `month` (YYYY-MM), `threshold_days` (7\|3\|1\|0), `sent_at` | Registro y deduplicación persistente de avisos de vencimiento enviados por Telegram (`UNIQUE(reminder_type, ref_id, month, threshold_days)`). |
| `transactions` | `id`, `type` ('ingreso'\|'gasto'), `amount`, `currency` ('ARS'\|'USD'), `date` (YYYY-MM-DD), `time`, `category_id`, `subdivision_id`, `description`, `payment_method`, `is_microexpense`, `fixed_expense_id`, `receipt_url`, `extracted_data_json`, `account_id`, `is_credit_note` (0\|1), `parent_transaction_id` | Movimientos individuales multi-moneda (ARS/USD) vinculados opcionalmente a una cuenta (`FK: account_id -> accounts.id ON DELETE SET NULL`). Soporta notas de crédito / reintegros (`is_credit_note = 1`, `type = 'ingreso'`) asociados opcionalmente a un gasto padre (`FK: parent_transaction_id -> transactions.id ON DELETE SET NULL`, `INDEX: idx_tx_parent_id`). |
| `settings` | `key` (PRIMARY KEY), `value` | Pares clave-valor: `gemini_api_key`, `currency_symbol`, `currency_code`, `ant_expense_threshold`, `consolidation_rate_type`, `usdt_usd_rate`, `telegram_bot_token`, `telegram_chat_id`, `telegram_bot_enabled`, `whisper_exe_path`, `whisper_model_path`, `whisper_device_id`, `whisper_backend`, `whisper_threads`, `whisper_enabled`. |
| `accounts` | `id`, `name`, `type` ('bank'\|'wallet'\|'broker'\|'exchange'\|'cash'), `include_in_portfolio`, `color`, `is_active`, `notes`, `created_at` | Registro maestro de cuentas y entidades financieras. |
| `account_movements` | `id`, `account_id`, `currency` ('ARS'\|'USD'\|'USDT'), `amount`, `kind`, `ref_type`, `ref_id`, `date`, `notes` | **Ledger de movimientos contables**. Constraints CHECK cerrados: `currency` ∈ 'ARS'\|'USD'\|'USDT', `kind` ∈ ('opening', 'adjustment', 'transfer_in', 'transfer_out', 'transfer_fee', 'fx_in', 'fx_out', 'fx_fee', 'trade_buy', 'trade_sell', 'yield'), `ref_type` ∈ ('transfer', 'conversion', 'trade', 'yield') o NULL. Los saldos NO se guardan: se calculan como `SUM(account_movements.amount)` con `date <= hoy`. |
| `account_transfers` | `id`, `source_account_id`, `target_account_id`, `currency`, `amount_debited`, `amount_credited`, `date`, `notes` | Transferencias entre cuentas con soporte de comisiones. |
| `currency_conversions` | `id`, `account_id`, `from_currency`, `from_amount`, `to_currency`, `to_amount`, `fee`, `fee_currency`, `rate_ars_per_usd`, `date`, `notes` | Registro de compra/venta/swap de divisas y cálculo de dólar promedio. |
| `fx_rates` | `id`, `date`, `rate_type` ('ccl'\|'cripto'\|'mep'\|'oficial'\|'custom'), `ars_per_usd`, `source` | Cotizaciones históricas y de referencia del dólar. |
| `investment_assets` | `id`, `ticker`, `name`, `asset_type` ('stock'\|'cedear'\|'etf'\|'crypto'\|'bond'\|'fci'\|'plazo_fijo'\|'other'), `currency` ('ARS'\|'USD'\|'USDT'), `isin`, `exchange`, `price_source`, `price_divisor`, `current_price`, `last_price_date`, `maturity_date`, `rate_tna`, `is_active`, `notes`, `created_at` | Catálogo maestro de activos e instrumentos financieros (`UNIQUE(ticker, exchange)`). |
| `asset_trades` | `id`, `asset_id`, `account_id`, `trade_type` ('buy'\|'sell'), `quantity` (TEXT), `price`, `fee`, `date`, `notes`, `created_at` | Registro de compras y ventas de activos. **Posiciones, PPP y PnL NO se guardan: se calculan con `replayPositions()`**. |
| `asset_yields` | `id`, `asset_id`, `account_id`, `yield_type` ('dividend'\|'coupon'\|'interest'\|'amortization'\|'other'), `gross_amount`, `withholding_tax`, `currency`, `transaction_id`, `date`, `notes`, `created_at` | Cobro de dividendos, cupones y rentas con soporte opcional de ingreso espejo en `transactions`. |
| `investment_strategies` | `id`, `name` (UNIQUE NOCASE), `description`, `notes`, `created_at`, `updated_at` | Registro maestro de carteras modelo / estrategias de inversión. |
| `strategy_allocations` | `id`, `strategy_id`, `asset_id`, `asset_type`, `target_weight_pct`, `notes` | Asignaciones de activos o clases de activos con pesos objetivo (`CHECK((asset_id IS NULL) <> (asset_type IS NULL))`). |
| `payment_method_accounts` | `payment_method` (PRIMARY KEY COLLATE NOCASE), `account_id` (FK -> accounts.id ON DELETE SET NULL), `updated_at` | Mapeo de medio de pago de texto libre a cuenta (`account_id` NULL = ignorar / no vincular con cuenta). |
| `cartera_role_groups` | `id`, `slug` (UNIQUE NOCASE), `name`, `color`, `behavior` ('structural'\|'tactical'\|'discarded'), `sort_order`, `created_at` | Roles estratégicos customizables (sin seeds en `db.js`; fallback virtual a 4 roles base) que gobiernan bloques Nivel 1 y el switch *Simular sin tácticos* (C6-E4). |
| `cartera_categories` | `id`, `name` (UNIQUE NOCASE), `color`, `parent_id`, `role_group`, `sort_order`, `exit_rule`, `created_at` | Bloques estratégicos Nivel 1 y sub-bloques Nivel 2 para agrupación Core-Satellite (C1/C6-E2/E4). |
| `cartera_assets` | `id`, `name`, `asset_class` ('stock'\|'etf'\|'crypto'\|'cedear'\|'bond'\|'fund'\|'other'), `category_id` (FK -> cartera_categories.id ON DELETE SET NULL), `isin` (UNIQUE), `share_class_figi`, `country`, `sector`, `industry`, `description`, `my_call` ('BUY'\|'HOLD'\|'HOLD_ROTATE'\|'SELL'\|NULL), `my_call_updated_at`, `my_thesis`, `notes`, `is_active`, `created_at`, `updated_at` | Catálogo maestro de activos e instrumentos financieros del nuevo módulo de Cartera. |
| `cartera_listings` | `id`, `asset_id` (FK -> cartera_assets.id ON DELETE CASCADE), `ticker`, `exchange`, `currency`, `figi`, `provider_symbol`, `is_primary`, `default_account_id` (FK -> accounts.id ON DELETE SET NULL), `ibkr_conid`, `created_at` | Cotizaciones/listings del activo por mercado (`UNIQUE(ticker, exchange)`). **Decisión D5**: la columna `currency` se valida en código (`CARTERA_CURRENCIES`) y no lleva constraint `CHECK` estático en SQLite. Soporta plataforma preferida por defecto (C3.1) e índice único parcial para Contract ID de IBKR (`ibkr_conid`). |
| `cartera_watchlists` | `id`, `name` (UNIQUE NOCASE), `created_at` | Listas de seguimiento personalizadas de activos. |
| `cartera_watchlist_items` | `watchlist_id` (FK -> cartera_watchlists.id ON DELETE CASCADE), `asset_id` (FK -> cartera_assets.id ON DELETE CASCADE), `note`, `added_at` | Ítems asociados a una lista de seguimiento con notas individuales (`PRIMARY KEY(watchlist_id, asset_id)`). |
| `cartera_prices` | `listing_id` (FK -> cartera_listings.id ON DELETE CASCADE), `source` ('finnhub'\|'alphavantage'\|'manual'\|'binance'\|'yahoo'), `price` (REAL >= 0), `currency`, `as_of`, `prev_close`, `change_pct`, `fetched_at` | Historial, cotizaciones de mercado y variación diaria (`prev_close`, `change_pct`) de listings (`PRIMARY KEY(listing_id, source)`). TTL de 15 minutos para proveedores automáticos (C2/C3B/C6-E4). |
| `cartera_fundamentals` | `id`, `asset_id` (FK -> cartera_assets.id ON DELETE CASCADE), `kind` ('overview'\|'statements'), `source` ('alphavantage'\|'finnhub'), `fetched_at`, ratios de overview (`pe_trailing`, `pe_forward`, `peg`, `eps_ttm`, `shares_outstanding`, `beta`, `ev_to_ebitda`, `roe`, `gross_margin`, `operating_margin`, `net_margin`, `revenue_growth_yoy`, `earnings_growth_yoy`, `dividend_yield`, `week_52_high`, `week_52_low`, `market_cap`, `analyst_target`, `target_currency`, consensos de analistas, `latest_quarter`) y métricas contables (`roic`, `fcf_ttm`, `ebitda_ttm`, `total_cash`, `total_debt`, `interest_expense_ttm`, `effective_tax_rate`, `buyback_yield`, `statements_period`) | Snapshots periódicos de métricas fundamentales y estados contables para análisis y valuación DCF (`INDEX: asset_id, kind, fetched_at`). |
| `cartera_import_batches` | `id`, `source`, `file_name`, `rows_total`, `rows_new`, `rows_duplicate`, `rows_skipped`, `created_at` | Lotes de importación de extractos (source = 'ibkr_flex') con estadísticas y soporte de reversión/deshecho transaccional. |
| `cartera_trades` | `id`, `listing_id` (FK -> cartera_listings.id ON DELETE RESTRICT), `account_id` (FK -> accounts.id ON DELETE RESTRICT), `trade_type` ('buy'\|'sell'), `quantity` (TEXT), `price` (REAL >= 0), `fee` (REAL >= 0), `date` (YYYY-MM-DD), `time` (HH:MM), `notes`, `source` ('manual'\|'ibkr_flex'), `external_id`, `batch_id` (FK -> cartera_import_batches.id ON DELETE SET NULL), `created_at` | Operaciones de compra y venta de listings en cuentas broker/exchange. Posiciones, costo base y PnL NO se guardan: se calculan on-the-fly con `replayPositions()` (`INDEX: idx_cartera_trades_position` sobre `listing_id`, `account_id`, `date`, `time`, `id`). Deduplicación de importaciones vía índice único parcial compuesto sobre (`source`, `external_id`). |
| `cartera_api_calls` | `id`, `provider` ('finnhub'\|'alphavantage'), `endpoint`, `symbol`, `status`, `called_at` | Registro de auditoría y presupuesto de llamadas a APIs externas. **Queda fuera del backup**. (`INDEX: provider, called_at`). |
| `cartera_cedear_ratios` | `ticker` (PRIMARY KEY), `underlying_ticker`, `ratio_cedear`, `ratio_underlying`, `updated_at` | Tabla de ratios de conversión CEDEAR ↔ activo subyacente para cálculo de paridad, precio teórico en ARS, dólar implícito y spread vs CCL (sembrada con los tickers más representativos de BYMA). |
| `cartera_llm_suggestions` | `id`, `asset_id` (FK -> cartera_assets.id ON DELETE CASCADE), `provider`, `model`, `verdict` ('BUY'|'HOLD'|'WAIT'|'SELL'), `target_horizon`, `confidence`, `suggested_target_price`, `suggested_action`, `thesis_summary`, `bull_points_json`, `bear_points_json`, `raw_response_json`, `final_recommendation`, `bull_case`, `bear_case`, `riesgos_ruina_json`, `delta_g5y_bps`, `delta_wacc_bps`, `cap_years`, `adjustment_rationale`, `base_intrinsic_value`, `stressed_intrinsic_value`, `reasoning_audit`, `status` ('pending'|'accepted'|'edited'|'dismissed'), `decided_at`, `created_at` | Registro auditable de sugerencias y auditorías de 3 pasadas generadas por LLMs con gobernanza estricta, horizonte CAP estresado y tracking de adopción/descarte humano (`INDEX: idx_cartera_llm_suggestions_asset` sobre `asset_id, created_at DESC`). |
| `cartera_custody_groups` | `id`, `name` (UNIQUE NOCASE), `color`, `notes`, `created_at` | Personas o grupos de custodia de terceros (ej. Juli, Luna) para separar posiciones custodiadas sin borrar trades (C6-E1). |
| `cartera_position_exclusions` | `listing_id` (FK -> cartera_listings.id ON DELETE CASCADE), `account_id` (FK -> accounts.id ON DELETE CASCADE), `custody_group_id` (FK -> cartera_custody_groups.id ON DELETE CASCADE), `notes`, `created_at` | Asignación de posiciones `(listing_id, account_id)` a un grupo de custodia de terceros (`PRIMARY KEY(listing_id, account_id)`) (C6-E1). |

| `savings_goals` | `id`, `name`, `currency` ('ARS'|'USD'|'USDT'), `target_amount` (>0), `start_date` (YYYY-MM-DD), `target_date` (YYYY-MM-DD|NULL), `color`, `icon`, `status` ('active'|'completed'|'cancelled'), `notes`, `cancelled_at`, `cancel_resolution` ('total_loss'|'full_refund'|'partial_refund'|'no_spent'|NULL), `completed_at`, `display_order`, `created_at`, `updated_at` | Registro maestro de objetivos de ahorro y metas financieras. (`INDEX: idx_savings_goals_status` sobre `status`). |
| `savings_goal_movements` | `id`, `goal_id` (FK -> savings_goals.id ON DELETE CASCADE), `account_id` (FK -> accounts.id ON DELETE RESTRICT), `currency` ('ARS'|'USD'|'USDT'), `amount` (>0), `kind` ('contribute'|'withdraw'|'spend'|'auto_deduct'|'cancel_release'|'refund'), `is_initial` (0|1), `transaction_id` (FK -> transactions.id ON DELETE SET NULL), `conversion_id` (FK -> currency_conversions.id ON DELETE SET NULL), `transfer_id` (FK -> account_transfers.id ON DELETE SET NULL), `date` (YYYY-MM-DD), `notes`, `created_at` | Libro diario contable de reservas, liberaciones, gastos y deducciones automáticas por objetivo y cuenta. (`INDEX: idx_sg_movements_goal` sobre `goal_id`, `idx_sg_movements_account` sobre `account_id`). |

### 2.1 🏛️ Data Lake de Mercado y Cola Asíncrona (`server/marketDb.js` → `data/market_fundamentals.db`)

Base de datos SQLite secundaria e independiente (`data/market_fundamentals.db`), aislada de `finanzas.db` para almacenar respuestas HTTP/JSON crudas de APIs externas y gestionar la cola persistente de llamadas de Alpha Vantage sin engrosar el backup del usuario ni interferir con las transacciones financieras locales.

| Tabla | Columnas Principales | Descripción / Propósito |
| :--- | :--- | :--- |
| `raw_api_responses` | `id`, `provider`, `endpoint`, `symbol`, `status_code`, `fetched_at`, `payload_json` | Almacén Data Lake de respuestas raw crudas de proveedores de mercado (Finnhub, Alpha Vantage, Binance, Yahoo Finance) para auditoría, depuración e investigación offline (`INDEX: idx_raw_api_lookup` sobre `provider, symbol, fetched_at`). |
| `cartera_api_queue` | `id`, `provider`, `endpoint`, `symbol`, `priority`, `status` ('pending'\|'processing'\|'completed'\|'failed'), `attempts`, `error_message`, `created_at`, `executed_at` | Cola persistente de consultas para balancear el presupuesto diario de Alpha Vantage (25 calls/24h) con prioridades (Deep-Dive = 10, rotación estándar = 0), demoras automáticas (2.5s) y reintentos automáticos (`INDEX: idx_api_queue_status` sobre `status, priority DESC, id ASC`). |

> **Reglas de negocio y decisiones del módulo de Cartera (C1–C4):**
> - **Decisión D5 (Monedas en listings)**: La columna `currency` de `cartera_listings` no posee un constraint `CHECK` estático en la tabla; se valida exclusivamente en código mediante la lista `CARTERA_CURRENCIES` (`ARS`, `USD`, `USDT`).
> - **Agrupación multimerado y listings**: Un activo puede cotizar en más de un mercado o divisa (ej. Apple en NASDAQ como AAPL en USD y en BCBA como AAPL en ARS). Se vinculan bajo el mismo `cartera_assets` mediante ISIN o ShareClass FIGI.
> - **Calls de inversión**: Cada activo posee un call personal opcional (`BUY`, `HOLD`, `HOLD_ROTATE`, `SELL`) con su timestamp de actualización (`my_call_updated_at`) y tesis de inversión editable (`my_thesis`).
> - **Privacidad estricta en llamadas salientes**: Las llamadas hacia `finnhub.io`, `alphavantage.co`, `api.openfigi.com`, Binance y Yahoo Finance se originan **exclusivamente desde el backend** enviando únicamente el ticker o texto de búsqueda como parámetro. Nunca se transmiten saldos, transacciones, montos, cuentas ni información sensible del usuario.
> - **Cotizaciones y Conectores Multi-Mercado (C3B)**: Precios con TTL de 15 minutos en memoria de base de datos; botón de refresco manual con `force=1` para forzar actualización de mercado; soporte de precio manual (`source = 'manual'`) con prioridad sobre precios de proveedores externos cuando es el más reciente; borrado de precio manual que restituye el precio de proveedor. Conectores desacoplados según clase de activo: criptomonedas cotizadas vía Binance API pública (`server/services/marketData/binance.js`, pares USDT, sin API key), ETFs y CEDEARs cotizados y enriquecidos vía Yahoo Finance (`server/services/marketData/yahooFinance.js`), y acciones US vía Finnhub con fallback a Alpha Vantage.
> - **Ratios y Paridad de CEDEARs (C3B)**: Tabla `cartera_cedear_ratios` con el ratio oficial de conversión CEDEAR ↔ acción subyacente. El servicio `cedearValuation.js` calcula en vivo precio teórico en ARS, dólar implícito por arbitraje, paridad porcentual y spread vs dólar CCL de referencia.
> - **Data Lake y Cola Persistente (C3B)**: Respuestas completas de mercado persistidas en `data/market_fundamentals.db` (`server/marketDb.js`) para evitar consumos duplicados de APIs. Las consultas a estados contables de Alpha Vantage (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) se encolan en `cartera_api_queue` con delay de 2.5s y límite de 25 llamadas cada 24 horas; si se alcanza el cupo, las tareas quedan pendientes hasta el día siguiente sin perderse.
> - **Investigación exhaustiva (Deep-Dive, C3B)**: Disparada a demanda desde la UI para un activo. Obtiene la descripción cualitativa del negocio desde Yahoo Finance y encola los tres estados contables con alta prioridad (`priority=10`) en la cola persistente para alimentar la valuación DCF completa.
> - **Presupuesto y Rotación de Fundamentales (C2/C3B)**: Límite estricto de llamadas para Alpha Vantage (`ALPHAVANTAGE_API_KEY`) registrado en `cartera_api_calls`. Rotación en segundo plano cada 7 días para activos US (`stock`, `etf`). Si Alpha Vantage responde restricción premium en `OVERVIEW`, se activa fallback automático e indoloro a Finnhub (`/stock/metric?metric=all`, `/stock/profile2`, `/stock/recommendation`) mediante `finnhubMetricsToSnapshot`. Estados contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) solo se solicitan si hay nuevo trimestre fiscal (`needsStatements`).
> - **Motor de Valuación DCF y Múltiplos (C2)**: Ratios financieros almacenados como fracción decimal (`0.25 = 25%`). Valuación computada on-the-fly (`buildFundamentals`) combinando DCF por FCF proyectado a 5 años (con WACC vía CAPM, tasa libre de riesgo US10Y al 4.25%, ERP 5.0%, beta acotada 0.5-2.0, perpetual growth rate 2.5%, margen de seguridad 20%) y múltiplos comparables (EV/EBITDA, P/E, P/FCF), arrojando valor justo ponderado (`fair_value`), `upside` porcentual y señal de inversión.
> - **Operaciones y Posiciones (C3, D4 y D18)**: cada operación escribe un movimiento en `account_movements` con `ref_type = 'trade'`, `ref_id = cartera_trades.id` (D18). Las posiciones, PPP (costo promedio ponderado), costo base y PnL se calculan on-the-fly con `replayPositions()` ordenando cronológicamente con desempate por hora e id. Saldo líquido insuficiente no bloquea compras (emite warning, D4), pero sobreventa (`INSUFFICIENT_QUANTITY`) bloquea con 400. Se bloquea con 409 el borrado de activos o listings con operaciones registradas.
> - **Plataforma preferida por cotización (C3.1)**: cada cotización puede tener configurada una cuenta/plataforma habitual (`default_account_id`). En `TradeModal.jsx` se preselecciona automáticamente de forma no bloqueante (el usuario puede cambiar la cuenta libremente). Si se registra una operación en una cuenta distinta a la asignada, el sistema auto-desbloquea la cotización seteando `default_account_id = NULL` (Opción A).
> - **Importador IBKR Flex Query (C4)**: Importación desatendida y batch de operaciones desde reportes CSV Flex Query de Interactive Brokers. Deduplicación determinista por `external_id` (IBKR `IBExecID` o `TradeID`), mapeo jerárquico de activos por `ibkr_conid` (Contract ID persistido en `cartera_listings`), ISIN y ticker/símbolo. Carga atómica en `withTransaction`, generación de movimientos contables (`account_movements`) y deducción de comisiones (`IBKR IBCommission`), con registro de lote en `cartera_import_batches` que permite auditoría y deshecho transaccional seguro (con validación de sobreventa posterior).

> **Reglas de negocio del módulo de Estrategias:**
> - **Alcance de la cartera real**: solo las posiciones abiertas y la liquidez de cuentas con `include_in_portfolio = 1`.
> - Una asignación apunta a **un activo** (`asset_id`) **o** a **una clase** (`asset_type`, que incluye `'cash'` = Liquidez), nunca a los dos.
> - **Buckets**: cada posición va al bucket de su activo si la estrategia lo nombra; si no, al de su clase; si tampoco, a "Sin asignar". La liquidez va al bucket `cash` si existe; si no, a "Sin asignar".
> - Los pesos deben sumar 100 ± 0,01.
> - Todo se compara en la moneda `base` (ARS o USD) con la cotización `rate_type` (CCL o Cripto).
> - No hay métricas de riesgo (volatilidad, correlaciones).

> **Reglas de negocio de Integración Transacciones ↔ Cuentas:**
> - Soporte multi-moneda (ARS y USD): Una transacción con cuenta suma (`ingreso`) o resta (`gasto`) al saldo de la moneda correspondiente de esa cuenta (`balances.ARS` o `balances.USD`).
> - Las transacciones **no se copian al ledger**: `getBalances` y `getAllBalances` las agrupan por moneda y las suman directamente (`date <= hoy`).
> - Se excluyen del saldo los ingresos espejo de rentas mediante la cláusula SQL tolerante `mirrorIncomeExclusionSql()` (`server/utils/ledger.js`); si la tabla `asset_yields` no existe, no excluye nada.
> - Prioridad de resolución: `account_id` explícito gana; si no, se busca el mapeo en `payment_method_accounts`. Si no existe o es 'ignorar' (`account_id` NULL), la transacción queda sin cuenta.
> - Las transacciones vinculadas a cuentas de inversión (`include_in_portfolio = 1`) impactan en los aportes netos (`getNetContributions`) en su moneda respectiva (ARS o USD).

---

## 3. 🌐 Endpoints REST del Backend (`server/routes/`)

### A. Transacciones (`server/routes/transactions.js`)
- `GET /api/transactions`: Lista movimientos con filtros (`type` incluyendo `'nota_credito'`, `is_credit_note`, `parent_transaction_id`, `category_id`, `month`, `start_date`, `end_date`, `is_microexpense`, `search`, `account_id`). Devuelve `account_name` vía JOIN con `accounts`, enriquece los gastos padre con `credit_notes`, `reimbursed_amount` y `net_amount`, y las notas de crédito con `parent_description`, `parent_date` y `parent_amount`.
- `POST /api/transactions`: Crea un movimiento con resolución automática de cuenta (`account_id` o `payment_method`). Para notas de crédito/reintegros (`is_credit_note` / `parent_transaction_id`) fuerza `type = 'ingreso'`, valida padre (`gasto` no-NC) y tope reintegrable, hereda categoría/subdivisión/moneda/microgasto y valida categoría de `gasto` en reintegros sueltos.
- `GET /api/transactions/:id`: Detalle de una transacción.
- `PUT /api/transactions/:id`: Modifica una transacción existente (admite actualizar o desvincular `account_id` y protege consistencia de notas de crédito y gastos padre con reintegros).
- `DELETE /api/transactions/:id`: Elimina una transacción y borra en cascada sus notas de crédito/reintegros hijos vinculados dentro de `withTransaction`.
- `GET /api/transactions/export/csv`: Descarga transacciones en formato CSV delimitado.

### B. Categorías y Subdivisiones (`server/routes/categories.js`)
- `GET /api/categories`: Devuelve categorías (opcionalmente filtradas por `type=ingreso` o `type=gasto`) con sus respectivas subdivisiones anidadas.
- `POST /api/categories`: Crea una categoría de primer nivel.
- `DELETE /api/categories/:id`: Elimina una categoría y sus subdivisiones asociadas.
- `POST /api/categories/subdivisions`: Crea una subdivisión dentro de una categoría.
- `DELETE /api/categories/subdivisions/:id`: Elimina una subdivisión.

### C. Gastos Fijos (`server/routes/fixedExpenses.js`)
- `GET /api/fixed-expenses?month=YYYY-MM`: Obtiene los gastos fijos activos y calcula el monto exacto, divisa (`currency`) y medio de pago vigente para el mes indicado, junto con su estado de pago (`paid`, `pending` o `overdue` si superó su `due_day` sin abonar). **Principio de Doble Verdad Histórica**: Para meses pagados, devuelve el `payment_method` y `account_id` reales de la transacción contable vinculada; para meses pendientes, devuelve la versión temporal activa. Excluye automáticamente obligaciones si su vigencia de creación (`effective_from`) es posterior al mes consultado. Para cuotas activas, sincroniza el `due_day` con la tarjeta de crédito vinculada (`credit_cards`), preservando el `due_day` histórico en meses pasados.
- `POST /api/fixed-expenses`: Registra un nuevo gasto fijo, recibe `currency` ('ARS'|'USD', default 'ARS'), `payment_method` y `account_id` opcionales, y crea su primera versión histórica.
- `PUT /api/fixed-expenses/:id`: Actualiza datos generales del gasto fijo (`name`, `category_id`, `subdivision_id`, `due_day`, `notes`, `is_active`).
- `PUT /api/fixed-expenses/:id/update-amount`: Registra un cambio de condiciones con vigencia temporal (`new_amount`, `currency`, `payment_method`, `account_id`, `effective_from`), cerrando la versión anterior (`effective_to`) y preservando intactos los meses pasados.
- `POST /api/fixed-expenses/:id/payment`: Marca o desmarca un gasto fijo como pagado en un mes específico. Soporta override de medio de pago puntual para ese mes (`payment_method`, `account_id`) y fecha/hora personalizada (`date`, `time`, con fallback a fecha y hora local de Argentina), generando automáticamente la transacción contable imputada con la divisa (`currency`) correspondiente e impactando en el saldo de la cuenta vinculada en Patrimonio & Inversiones.
- `GET /api/fixed-expenses/:id/history`: Historial completo de aumentos, cambios de moneda, medios de pago y versiones del gasto fijo.
- `DELETE /api/fixed-expenses/:id`: Desactiva o borra el gasto fijo.

### D. Cuotas / Installments (`server/routes/installments.js`)
- `GET /api/installments?month=YYYY-MM`: Lista planes de cuotas activos en el mes, cuota actual y estado mensual (`paid`, `pending` o `overdue` con `days_overdue`). Sincroniza el vencimiento con la tarjeta de crédito vinculada para meses vigentes y preserva el `due_day` original en meses pasados. Excluye planes fuera del rango `[start_month, end_month]`.
- `GET /api/installments/summary?month=YYYY-MM`: Métricas acumuladas de cuotas (compromiso total del mes, abonado, pendientes y alertas de cuotas vencidas).
- `POST /api/installments`: Crea un nuevo plan de cuotas calculando `start_month` y `end_month`, autocompletando el vencimiento de la tarjeta si está registrada.
- `POST /api/installments/:id/payment`: Marca como abonada o pendiente una cuota del mes, soportando `date` y `time` locales para la transacción generada.
- `DELETE /api/installments/:id`: Elimina un plan de cuotas.

### E. Analítica e Inteligencia Financiera (`server/routes/analytics.js`)
- `GET /api/analytics/monthly?month=YYYY-MM&currency=ARS|USD`: Resumen integral bimonetario del mes filtrado estrictamente por `currency`: ingresos totales (excluyendo notas de crédito `is_credit_note = 1`), gastos variables neteados con notas de crédito en el mes efectivo del gasto padre (`COALESCE(pt.date, t.date)`), gastos fijos devengados, pagos de cuotas (ARS), tasa de ahorro, gastos hormiga neteados y balance neto. Los saldos actuales y proyectados (`current_balance`, `todayMonthEndBalance`, `projected_month_balance`) se calculan a través de `getLiquidBalance`, sumando las cuentas líquidas activas (`cash`, `bank`, `wallet`) del ledger más el blindaje de transacciones huérfanas sin cuenta (`account_id IS NULL`), con fallback automático a `initial_balance`. Devuelve además `counterpart_summary` con las métricas de la divisa contraparte en la misma respuesta para alimentar el indicador secundario del Dashboard.
- `GET /api/analytics/projection`: **Proyección de capital y ahorro**:
  - Parámetros: `month` (YYYY-MM), `currency` ('ARS' | 'USD'), `months_ahead` (1 a 24), `mode` ('runway' | 'with_salary' | 'realistic'), `base_income`, `variable_expense`.
  - Modos de simulación:
    1. `'runway'`: Dinero real restante restando compromisos futuros (fijos + cuotas).
    2. `'with_salary'`: Suma sueldo mensual y resta compromisos de fijos y cuotas.
    3. `'realistic'`: **Ahorro Real**: Suma sueldo mensual y resta compromisos + **Gastos Teóricos Variables** (calculados automáticamente como el promedio de los últimos 3 meses de gastos no fijos en la moneda activa).
  - Devuelve: `current_balance`, `base_income`, `theoretical_variable_expense`, `avg_variable_3m`, `avg_variable_6m`, `recent_variable_history` y array mensual `projections`.
- `GET /api/analytics/distribution`: **Distribución y porcentajes jerárquicos**:
  - Parámetros: `type` ('gasto'\|'ingreso'), `period` ('month'\|'3m'\|'6m'\|'12m'\|'all'), `month`, `currency` ('ARS' | 'USD').
  - Devuelve: Árbol de categorías con totales, `% global`, desglose de subcategorías con `% global` y `% padre` (cuánto representa dentro de su categoría), Ranking Top 10 de subcategorías y evolución histórica mensual calculados de forma 100% aislada sobre la divisa seleccionada.

### F. Escaneo con IA (`server/routes/ai.js`)
- `POST /api/ai/parse`: Procesa un archivo de imagen subido (`multipart/form-data`) con Gemini Vision.
- `POST /api/ai/parse-base64`: Procesa una imagen en base64 (capturas pegadas con <kbd>Ctrl</kbd> + <kbd>V</kbd>).

### G. Configuración y Copias de Seguridad (`server/routes/settings.js`)
- `GET /api/settings`: Obtiene configuración (con API key y token de Telegram enmascarados por seguridad, parámetros de Visión OCR `vision_provider`/`lmstudio_*`/`gemini_model`/`vision_fallback_enabled` y configuración de Whisper con defaults autodetectados y `whisper_custom_prompt`).
- `POST /api/settings`: Actualiza moneda, umbral de gasto hormiga, clave y modelo de Gemini, motor OCR (`vision_provider`, `lmstudio_url`, `lmstudio_model`, `lmstudio_auto_load`, `lmstudio_ttl_seconds`, `vision_fallback_enabled`), credenciales de Telegram (`telegram_bot_token`, `telegram_chat_id`, `telegram_bot_enabled`) y parámetros de Whisper (`whisper_exe_path`, `whisper_model_path`, `whisper_device_id`, `whisper_backend`, `whisper_threads`, `whisper_enabled`, `whisper_custom_prompt`), aplicando reinicio en caliente del bot en segundo plano.
- `GET /api/settings/lmstudio/diagnostics`: Consulta en vivo el servidor local de LM Studio (`/api/v0/models` y `lms ls --json`), lista modelos VLM disponibles/en VRAM y mide la VRAM libre de la GPU (`nvidia-smi` / `rocm-smi`).
- `GET /api/settings/telegram/status`: Devuelve el estado en tiempo real del servicio de bot de Telegram (`isRunning`, `isEnabled`, `hasToken`, `hasChatId`, `username`, `botName`, `lastError`).
- `POST /api/settings/telegram/test`: Valida un token contra la API oficial de Telegram (`getMe`) devolviendo el nombre y usuario del bot sin guardar cambios en la base de datos.
- `GET /api/settings/whisper/diagnostics`: Ejecuta diagnóstico en caliente de Whisper CLI y FFmpeg. Detecta binarios, valida el modelo .bin, detecta aceleradores GPU Vulkan disponibles (AMD/NVIDIA/Intel), devuelve `activePrompt` dinámico y dispositivos utilizables o capacidades de CPU.
- `GET /api/settings/backup`: **Exportación total JSON** (v1.9) de todas las tablas base (`categories`, `subdivisions`, `fixed_expenses`, `fixed_expense_versions`, `fixed_expense_payments`, `installments`, `installment_payments`, `transactions` con `account_id`, `settings`), tablas del módulo patrimonio, inversiones, estrategias y mapeos (`accounts`, `fx_rates`, `account_transfers`, `currency_conversions`, `account_movements`, `investment_assets`, `asset_trades`, `asset_yields`, `investment_strategies`, `strategy_allocations`, `payment_method_accounts`) y tablas del nuevo módulo de Cartera (`cartera_categories`, `cartera_assets`, `cartera_listings`, `cartera_watchlists`, `cartera_watchlist_items`, `cartera_prices`, `cartera_fundamentals`, `cartera_import_batches`, `cartera_trades`). La tabla `cartera_api_calls` se excluye del backup por ser de auditoría volátil.
- `POST /api/settings/restore`: **Restauración total JSON** atómica con transacción SQLite y validación de estructura. Soporta backups v1.9 y retrocompatibilidad con versiones anteriores (v1.0 a v1.8, preservando datos existentes si no están en el backup).

### H. Cuentas y Patrimonio (`server/routes/accounts.js`)
- `GET /api/accounts/payment-methods`: Lista medios de pago únicos de transacciones con contadores (`tx_count`, `linked_count`), estado (`mapped`, `ignored`, `pending`) y sugerencias de vinculación (`suggested_account_id`, `suggested_type`, `suggested_action`).
- `POST /api/accounts/payment-methods/map`: Guarda mapeos masivos (`map`, `create`, `ignore`), crea o reutiliza cuentas, y opcionalmente asocia transacciones históricas (`apply_to_existing`).
- `GET /api/accounts/movements`: Lista movimientos del ledger con filtros (`account_id`, `currency`, `kind`, `from`, `to`, `limit`, `offset`) y soporte de `include_transactions=1` para unificar movimientos de ledger y transacciones vinculadas en ARS y USD ordenadas cronológicamente.
- `DELETE /api/accounts/movements/:id`: Elimina un movimiento manual (rechaza con 400 si pertenece a una operación).
- `GET /api/accounts`: Lista cuentas activas (o todas con `include_inactive=1`) junto a sus saldos calculados por moneda.
- `POST /api/accounts`: Crea una cuenta con saldos iniciales opcionales generados en el ledger.
- `PUT /api/accounts/:id`: Modifica propiedades de una cuenta.
- `DELETE /api/accounts/:id`: Elimina una cuenta si no posee movimientos en el ledger ni transacciones asociadas (409 en caso contrario).
- `POST /api/accounts/:id/adjustments`: Registra un ajuste de saldo o apertura manual en el ledger.
- `GET /api/accounts/transfers`: Lista transferencias entre cuentas con comisiones calculadas.
- `POST /api/accounts/transfers`: Registra una transferencia generando movimientos de débito, crédito y comisión.
- `DELETE /api/accounts/transfers/:id`: Elimina una transferencia y revierte sus movimientos en el ledger.
- `GET /api/accounts/conversions`: Lista conversiones de divisa con dirección calculada (`buy_usd`, `sell_usd`, `swap`).
- `POST /api/accounts/conversions`: Registra un canje/compra/venta de moneda extranjera con tasa implícita.
- `DELETE /api/accounts/conversions/:id`: Elimina una conversión y revierte sus movimientos en el ledger.
- `GET /api/accounts/fx-rates/latest`: Devuelve las cotizaciones más recientes por cada tipo (`ccl`, `cripto`, `mep`, etc.).
- `GET /api/accounts/fx-rates`: Histórico de cotizaciones con filtro opcional por `rate_type`.
- `POST /api/accounts/fx-rates`: Carga o actualiza (upsert) una cotización para una fecha y tipo.
- `DELETE /api/accounts/fx-rates/:id`: Elimina una cotización.
- `GET /api/accounts/usd-stats`: Estadísticas del dólar: promedio ponderado de compra, costo total, resultado realizado y latente.
- `GET /api/accounts/net-worth`: Consolidación del patrimonio (liquidez multimoneda y activos valuados por cuenta en ARS o USD; el proveedor registrado de valuación de inversiones pasa a ser Cartera mediante `loadCarteraPositions` registrado en `server/services/assetValuation.js`).

### I. Inversiones (`server/routes/investments.js`)
- `GET /api/investments/assets`: Lista activos con filtros (`asset_type`, `q`, `include_inactive`) e indicador `has_trades`.
- `POST /api/investments/assets`: Registra un nuevo instrumento financiero con divisor de precio y cotización opcional.
- `PUT /api/investments/assets/:id`: Modifica propiedades de un activo (bloquea cambios de moneda o divisor si posee operaciones).
- `PUT /api/investments/assets/:id/price`: Actualiza cotización manual y fecha de precio de un activo.
- `DELETE /api/investments/assets/:id`: Elimina un activo si no posee trades ni rentas registradas.
- `GET /api/investments/positions`: Devuelve posiciones abiertas (o todas con `include_closed=1`) valuadas a mercado o costo.
- `POST /api/investments/trades`: Responde 409 Conflict (módulo viejo de inversiones en solo lectura desde C3, D18; usar `/api/cartera/trades`).
- `PUT /api/investments/trades/:id`: Responde 409 Conflict (módulo viejo de inversiones en solo lectura desde C3, D18; usar `/api/cartera/trades`).
- `DELETE /api/investments/trades/:id`: Responde 409 Conflict (módulo viejo de inversiones en solo lectura desde C3, D18; usar `/api/cartera/trades`).
- `GET /api/investments/trades`: Lista historial de operaciones con cálculo dinámico de `cash_amount` y `realized_pnl`.
- `POST /api/investments/yields`: Registra dividendos/cupones con retención impositiva, acreditación en ledger e ingreso espejo opcional.
- `GET /api/investments/yields`: Lista rentas cobradas por activo y cuenta con importe neto calculado.
- `DELETE /api/investments/yields/:id`: Elimina una renta, su movimiento en el ledger y su transacción espejo si existía.
- `GET /api/investments/summary`: Resumen global de cartera: métricas por moneda, cuentas de portfolio, aportes netos y consolidación bimonetaria.

### J. Estrategias (`server/routes/strategies.js`)
- `GET /api/strategies`: Lista todas las estrategias con sus asignaciones ordenadas por peso y suma de pesos (`total_weight`).
- `POST /api/strategies`: Crea una nueva estrategia con sus asignaciones (valida nombre 1..80, pesos mayores a 0 que sumen 100 ± 0.01 y exclusividad activo o clase).
- `GET /api/strategies/:id/compare`: Compara una estrategia contra la cartera real (`against=portfolio` o default) desglosando por buckets y sin asignar, o contra otra estrategia (`against=:otherId`) calculando porcentaje de solapamiento (`overlap_pct`) y distribución por tipo (`by_type`).
- `POST /api/strategies/:id/rebalance`: Calcula sugerencias de compra/venta para rebalancear hacia los pesos objetivo según un aporte de capital y la opción de permitir o no ventas.
- `GET /api/strategies/:id`: Detalle completo de una estrategia y sus asignaciones.
- `PUT /api/strategies/:id`: Modificación y reemplazo completo de una estrategia y sus asignaciones.
- `DELETE /api/strategies/:id`: Elimina una estrategia y sus asignaciones en cascada.

### K. Tarjetas de Crédito (`server/routes/creditCards.js`)
- `GET /api/credit-cards`: Lista tarjetas activas con resumen consolidado del mes.
- `POST /api/credit-cards`: Crea una nueva tarjeta de crédito con días de cierre y vencimiento.
- `PUT /api/credit-cards/:id`: Modifica propiedades de la tarjeta. Si cambia su `due_day` o nombre, sincroniza en cascada solo las cuotas activas o futuras (`end_month >= mes_actual`), preservando el histórico de cuotas finalizadas.
- `DELETE /api/credit-cards/:id`: Baja lógica (`is_active = 0`).
- `GET /api/credit-cards/:id/statement?month=YYYY-MM`: Detalle completo del resumen (cuotas del ciclo, consumos puntuales del período, consumos del próximo ciclo y totales).
- `POST /api/credit-cards/:id/pay-statement`: Marca las cuotas pendientes del resumen como pagadas.

### L. Importador Masivo CSV y Resúmenes PDF (`server/routes/import.js`)
- `GET /api/import/formats`: Lista los formatos de resumen PDF registrados en `server/services/statementParsers/`.
- `POST /api/import/preview`: Parsea archivo CSV o texto crudo, detecta delimitadores (`;`, `,`, `\t`), infiere columnas (fecha, concepto, monto, moneda `ARS`/`USD`, nota de crédito y `parent_transaction_id`), soporta `defaultCurrency` / `defaultType='nota_credito'`, vincula reintegros contra `availableParentExpenses` o gastos del mismo lote (`parent_batch_id`), previene duplicados por moneda y auto-asigna categorías mediante memoria histórica local (0 tokens).
- `POST /api/import/preview-pdf`: Parsea un resumen de tarjeta PDF usando auto-detección o formato explícito (`mercadopago_card`, extensible a otros bancos), extrae metadatos de cierre/vencimiento, consumos ARS/USD, cuotas e impuestos con conciliación, previene duplicados por moneda, expone `availableParentExpenses` y auto-asigna categorías por historial.
- `POST /api/import/classify-ai`: Auto-clasifica conceptos desconocidos con Gemini en un único lote estructurado (máx 50 ítems) respetando la privacidad del usuario (sin montos ni saldos).
- `POST /api/import/confirm`: Inserción atómica en 2 pasadas dentro de `withTransaction` en `transactions` (regulares/DB-linked en pasada 1 y reintegros vinculados intra-lote en pasada 2), con validación de moneda (`ARS`/`USD`), cuenta (`account_id`), categoría y tope reintegrable.

### M. Eventos en Tiempo Real SSE (`server/routes/events.js`)
- `GET /api/events`: Canal Server-Sent Events (SSE) nativo para emitir notificaciones en tiempo real al frontend (`transaction_change`) ante creaciones, modificaciones o bajas de transacciones (ej. desde el bot de Telegram o APIs), con heartbeat keep-alive automático cada 30 segundos y limpieza en desconexión.

### N. Cartera: Catálogo, Buscador y Watchlists (`server/routes/carteraCatalog.js`, `server/routes/carteraWatchlists.js`)
- `GET /api/cartera/categories`: Lista todas las categorías temáticas de cartera con conteo de activos asignados (`asset_count`).
- `POST /api/cartera/categories`: Crea una categoría de cartera con validación de nombre único y color HEX (`#RRGGBB`).
- `PUT /api/cartera/categories/:id`: Modifica el nombre y/o color de una categoría existente.
- `DELETE /api/cartera/categories/:id`: Elimina una categoría desvinculando activos huérfanos (`ON DELETE SET NULL`).
- `GET /api/cartera/search?q=`: Búsqueda en tiempo real de símbolos y activos en Finnhub/OpenFIGI; detecta si el ticker ya se encuentra registrado en el catálogo local (`registered_asset_id`).
- `GET /api/cartera/assets`: Lista activos del catálogo con filtros avanzados (`q`, `category_id`, `asset_class`, `watchlist_id`, `include_inactive`), devolviendo cotizaciones/listings anidados con `price` por listing, cotización primaria (`price`), cotización manual (`manual_price`) y fundamentales completos (`fundamentals`) con valuación DCF y múltiplos (`valuation`) calculada al vuelo.
- `POST /api/cartera/assets`: Registra un nuevo activo y su cotización primaria (soporta opcionalmente `default_account_id` o `initial_listing.default_account_id` para asignar la plataforma preferida [cuenta activa tipo broker o exchange] a la cotización inicial creada), con soporte de enriquecimiento externo automático (Finnhub / OpenFIGI) o reutilización de activo si ya existe por ISIN/FIGI.
- `GET /api/cartera/assets/:id`: Obtiene el detalle completo de un activo específico y sus cotizaciones asociadas, junto con `price`, `manual_price` y `fundamentals` (con `valuation` calculada por el motor DCF/Múltiplos).
- `PUT /api/cartera/assets/:id`: Actualiza datos del activo (nombre, clase, categoría, ISIN, país, sector, industria, descripción, notas, call de inversión `BUY`/`HOLD`/`HOLD_ROTATE`/`SELL` y tesis).
- `DELETE /api/cartera/assets/:id`: Elimina un activo del catálogo y sus cotizaciones asociadas en cascada.
- `DELETE /api/cartera/listings/:id`: Elimina una cotización específica (bloquea con 409 si es la única restante del activo; promueve otra a primaria si correspondía).
- `PUT /api/cartera/listings/:id`: Modifica atributos de una cotización (soporta `default_account_id` para asignar cuenta broker/exchange activa o `null` para desvincular).
- `GET /api/cartera/watchlists`: Lista todas las listas de seguimiento (watchlists) con conteo de activos asociados (`item_count`).
- `POST /api/cartera/watchlists`: Crea una nueva lista de seguimiento con nombre único.
- `GET /api/cartera/watchlists/items`: Lista los activos que pertenecen a listas de seguimiento (filtro opcional por `watchlist_id` o todos con `'any'`).
- `PUT /api/cartera/watchlists/:id`: Modifica el nombre de una lista de seguimiento.
- `DELETE /api/cartera/watchlists/:id`: Elimina una lista de seguimiento y sus asociaciones en cascada.
- `POST /api/cartera/watchlists/:id/items`: Agrega un activo a una lista de seguimiento con nota individual opcional.
- `PUT /api/cartera/watchlists/:id/items/:assetId`: Modifica la nota de un activo dentro de la lista de seguimiento.
- `DELETE /api/cartera/watchlists/:id/items/:assetId`: Desvincula un activo de una lista de seguimiento.

### O. Cartera: Mercado, Cotizaciones y Fundamentales (`server/routes/carteraMarket.js`)
- `POST /api/cartera/market/refresh`: Refresca cotizaciones de listings primarios según su clase de activo mediante proveedores desacoplados (Finnhub para acciones US, Binance para criptomonedas, Yahoo Finance para ETFs/CEDEARs; respetando TTL de 15 minutos y `force=1` para forzar refresco) y procesa la cola de fundamentales en segundo plano.
- `GET /api/cartera/market/refresh/status`: Consulta el estado en tiempo real del servicio de mercado (si la rotación está en ejecución, timestamp del último refresco, ítems pendientes/actualizados/fallidos, advertencias y llamadas consumidas a Alpha Vantage en las últimas 24 horas).
- `GET /api/cartera/market/queue/status`: Consulta el estado de la cola persistente de consultas de fundamentales (`cartera_api_queue`): tareas pendientes (`pendingCount`), en proceso (`processingCount`), completadas hoy (`completedToday`), lista detallada de tareas (`pendingTasks`), llamadas consumidas hoy desde 00:00 Eastern Time (`callsToday`), cupo diario (25) e indicador de pausa (`isPaused`).
- `POST /api/cartera/market/queue/retry`: Dispara el procesamiento manual en segundo plano de las tareas pendientes de la cola de Alpha Vantage y responde con el estado de la cola.
- `POST /api/cartera/market/backfill-profiles`: Dispara el backfill de descripciones cualitativas de Yahoo Finance para activos activos que aún no posean `description_yahoo`.
- `POST /api/cartera/market/assets/:id/deep-dive`: Dispara una investigación exhaustiva del activo: obtiene el perfil cualitativo automático de Yahoo Finance (`description_yahoo`), encola con alta prioridad (`priority=10`) los balances contables de Alpha Vantage (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`) respetando caché TTL de 7 días (`enqueued: 0` si ya fueron completados recientemente sin consumir cupo diario de 25 llamadas) y recalcula la valuación DCF a partir de los datos en caché.
- `PUT /api/cartera/market/listings/:id/price`: Carga o actualiza una cotización manual (`source='manual'`) para un listing con fecha opcional (`as_of`), redondeada según la divisa del listing.
- `DELETE /api/cartera/market/listings/:id/price`: Elimina la cotización manual de un listing, restituyendo la visibilidad de la última cotización provista por API externa si existiera.

### P. Cartera: Operaciones y Posiciones (`server/routes/carteraTrades.js`)
- `GET /api/cartera/positions`: Devuelve posiciones abiertas (o todas con `include_closed=1`) calculadas on-the-fly vía `replayPositions`, valuadas a mercado (precio Finnhub o manual) o costo base, desglosadas por activo/listing/cuenta.
- `GET /api/cartera/trades`: Lista historial de operaciones con cálculo dinámico de `cash_amount` y `realized_pnl`, filtros (`listing_id`, `asset_id`, `account_id`, `trade_type`, `from`, `to`), y datos enriquecidos de listing, activo y cuenta.
- `POST /api/cartera/trades`: Registra una compra o venta en un listing y cuenta broker/exchange (`withTransaction`), valida tenencia vía replay (`400 Bad Request` si vende de más), genera movimiento en ledger (`ref_type = 'trade'`, `ref_id = cartera_trades.id`) y emite warning si la liquidez queda negativa.
- `PUT /api/cartera/trades/:id`: Modifica una operación existente recalculando tenencia en tiempo real, validando replay en cadena y reemplazando atómicamente el movimiento en `account_movements`.
- `DELETE /api/cartera/trades/:id`: Elimina una operación y revierte su movimiento contable en el ledger (bloquea con 400 si la baja genera tenencia negativa en ventas posteriores).

### Q. Cartera: Importación de Operaciones (`server/routes/carteraImport.js`)
- `POST /api/cartera/import/ibkr/preview`: Clasificación preliminar y mapeo de operaciones a partir de un archivo CSV de Interactive Brokers (Activity Flex Query). Detecta duplicados por `external_id`, mapea activos existentes por `ibkr_conid`, `isin` o `ticker`, clasifica activos a auto-registrar (`assets_to_create`) con inferencia inteligente de clase (stock/etf por regex y metadata de Flex Query) e identifica operaciones pendientes de cuenta o activo.
- `POST /api/cartera/import/ibkr/confirm`: Confirmación atómica transaccional (`withTransaction`) de importación por lotes. Ejecuta auto-registro transparente de activos (`cartera_assets`) y cotizaciones (`cartera_listings`) faltantes asignando la cuenta broker de destino como plataforma preferida (`default_account_id`), registra el lote en `cartera_import_batches`, actualiza `ibkr_conid` en listings asociados, e inserta las operaciones con `source = 'ibkr'`, `batch_id` y sus movimientos en `account_movements` (bloquea con 400 si alguna venta genera saldo de tenencia negativo).
- `GET /api/cartera/import/batches`: Lista los últimos 20 lotes de importación registrados en `cartera_import_batches`, calculando dinámicamente `trades_left` (operaciones del lote que continúan activas en el sistema).
- `DELETE /api/cartera/import/batches/:id`: Deshacer transaccional de un lote de importación en `withTransaction`. Elimina todas las operaciones vinculadas al lote y sus respectivos movimientos en el ledger (bloquea con 400 si revertir alguna compra provocaría tenencia negativa en operaciones posteriores).

### R. Cartera: Auditoría LLM de 3 Pasadas (`server/routes/carteraLlm.js` y `server/services/llmAdapter.js`)
- `POST /api/cartera/llm/analyze/:assetId` y `POST /api/cartera/assets/:id/analyze-llm`: Ejecuta el flujo determinista + cualitativo de 3 pasadas. Pasada 1 (DCF Base por industria + Reverse DCF + 4 Lentes) -> Pasada 2 (Auditoría contextual LLM con extracción de `<think>` y gobernanza dura de parámetros: delta_g5y [-150, 150] bps, delta_wacc [-50, 50] bps, cap_years 5/10, exactamente 3 riesgos de ruina) -> Pasada 3 (Re-inyección en `runIndustryDCF` para DCF estresado y recomendación combinatoria `CONVICTION_BUY`, `VALUE_TRAP_WAIT`, `GROWTH_HOLD`, `STRONG_SELL`). Persiste en `cartera_llm_suggestions`.
- `GET /api/cartera/llm/suggestions/:assetId`: Historial paginado de auditorías del activo con veredicto, parámetros estresados, riesgos de ruina y razonamiento.
- `POST /api/cartera/llm/decision`: Confirma (`adopt_call` actualizando `my_call` del activo) o descarta (`dismiss`) una sugerencia IA.
- `GET /api/cartera/llm/framework`: Consulta el marco cualitativo rector y la configuración de proveedores (`llama-server`, `ollama`, `openrouter`, `gemini`).
- `PUT /api/cartera/llm/framework`: Actualiza el marco cualitativo de análisis personal en la base de datos.

### S. Runway de Emergencia (`server/routes/runway.js`)
- `GET /api/runway`: Motor de supervivencia y desendeudamiento futuro.
  - Parámetros: `mode` ('ars' [default] | 'consolidated'), `months_ahead` (1 a 60, default 24), `start_month` (YYYY-MM).
  - Devuelve: `liquid_capital` (desglose ARS, USD, USDT, CCL de referencia y total efectivo), `runway_months`, `break_date` (fecha estimada de quiebre o null), `status` ('danger' | 'warning' | 'healthy') y `monthly_commitments` proyectando mes a mes los gastos fijos vigentes y el vencimiento de cuotas de tarjeta de crédito (desendeudamiento visible).
  - Deducción de compromisos pagados y adelantados: En cada mes proyectado (mes actual y meses futuros), excluye de los compromisos pendientes aquellos gastos fijos y cuotas ya registrados como pagados en `fixed_expense_payments` e `installment_payments` (`status = 'paid'`), contabilizándolos en `paid_fixed_expenses` y `paid_installments` para evitar la doble deducción de liquidez y reflejar con fidelidad la supervivencia real.

### T. Ritmo de Gasto y Predicción Mensual (`server/routes/pacing.js`)
- `GET /api/pacing`: Motor de pacing y proyección mensual.
  - Parámetros: `month` (YYYY-MM), `currency` ('ARS' [default] | 'USD').
  - Devuelve: `days` (total, elapsed, remaining, progress_pct), `variable_expenses` (accumulated, projected, daily_average, benchmark_3m, expected_to_date), `fixed_commitments` (fixed_expenses, installments, total), `total_monthly` (current_spent, projected_total, benchmark_total), `pacing` (ratio_pct, delta_pct, status: 'under_control' | 'warning' | 'danger').
  - Lógica: Exclusión estricta de fijos y cuotas para aislar variables puros, benchmark móvil de 3 meses cerrados previos, y suavizado ponderado en los días 1 a 3 para mitigar volatilidad temprana.

---

## 4. 🖥️ Mapeo del Frontend (`client/src/`)

### A. Estructura de Pestañas (`activeTab` en `App.jsx`) y Sincronización en Vivo
`App.jsx` mantiene una conexión continua al canal SSE (`/api/events`) mediante `EventSource` nativo. Ante cualquier evento `transaction_change`:
- Incrementa `refreshKey`, disparando la recarga en vivo de `TransactionsView`, `CategoryAnalyticsView` e `InvestmentsView` (con sus sub-paneles de cuentas, portfolio e historial).
- Invoca `loadData()`, actualizando el estado global `analytics` que alimenta inmediatamente a `DashboardView`.
- Conserva el mes actualmente visualizado por el usuario para no interrumpir la navegación histórica.
1. `'dashboard'`: Renderiza `DashboardView.jsx` (resumen general, tarjetas métricas, franja de patrimonio neto `NetWorthStrip`, tarjeta de ritmo de gasto `PacingCard.jsx` [integrada con `fetchPacing` de `api.js` para termómetro de consumo vs días del mes, proyección y semáforo visual], tarjeta de Runway de Emergencia `RunwayCard.jsx` [integrada con `fetchRunway` de `api.js` para simulación de supervivencia y desendeudamiento en modo ARS o Consolidado], gráficos globales y radar hormiga; enlace de "Ver detalle" navega a Cuentas).
2. `'transactions'`: Renderiza `TransactionsView.jsx` (tabla de movimientos con badge de cuenta vinculada, filtro de notas de crédito, acción rápida de reintegro en gastos, borrado en cascada sincronizado en UI, sub-filas desplegables con bruto tachado y neto, filtros, paginación, comprobantes, exportación CSV completa con BOM UTF-8 hasta 5000 registros e importación CSV/PDF).
3. `'accounts'`: Renderiza `AccountsView.jsx` (hub de Cuentas con botonera, liquidez multimoneda ARS/USD/USDT, operaciones, botón "Cargar cotización", reordenamiento interactivo e historial integrado).
4. `'fixed-expenses'`: Renderiza `FixedExpensesView.jsx` (administración y versionador de gastos fijos, estados de pago).
5. `'installments'`: Renderiza `InstallmentsView.jsx` (gestión de compras financiadas en cuotas con selector de tarjetas registradas, auto-completado de vencimiento y cálculo automático de mes inicial de facturación según cierre y vencimiento con opción de override manual).
6. `'credit-cards'`: Renderiza `CreditCardsView.jsx` (tarjetero visual, ciclos de facturación, proyección de resúmenes e importador de resúmenes PDF).
7. `'distribution'`: Renderiza `CategoryAnalyticsView.jsx` (vista analítica con Sunburst concéntrico, Pie Drill-down y Top 10).
8. `'categories'`: Renderiza `CategoriesManager.jsx` (gestor de categorías y subdivisiones, permitiendo eliminar categorías por defecto con aviso y manejo de errores).
9. `'investments'`: Renderiza `investments/InvestmentsView.jsx` (sub-pestañas Patrimonio y Cuentas / Portafolio / Estrategias / Historial). Incluye botón para vincular medios de pago con cuentas (`PaymentMethodMappingModal.jsx`).
10. `'cartera'`: Renderiza `cartera/CarteraView.jsx` (nuevo módulo de Cartera C1–C4, disponible en perfil Pro; refresco automático al montar con TTL 15m, banner informativo y descartable de cola pausada ante cupo diario de Alpha Vantage [25/25], barra de estado y rotación en background; sub-pestañas Catálogo y Buscador `CatalogView.jsx` con columnas de mercado [Precio, Upside, PE fwd, ROIC, FCF yield] donde `AssetModal.jsx` permite configurar la plataforma preferida por cotización, Listas de seguimiento `WatchlistsView.jsx` y Operaciones `OperationsView.jsx` para registro y gestión de trades donde `TradeModal.jsx` la preselecciona automáticamente sin bloquear y botón para abrir `IbkrImportModal.jsx`).

### B. Modales Globales y de Vistas
- `SmartUploadModal.jsx`: Drag & drop, pegar comprobante (<kbd>Ctrl</kbd> + <kbd>V</kbd>), escaneo automático con badge de motor OCR (`LM Studio` / `Gemini`), normalización de medios/tarjetas registradas con aviso si no coincide, selector opcional de cuenta y verificación lado a lado.
- `QuickExpenseModal.jsx`: Registro exprés de gastos variables, ingresos, gastos hormiga y reintegros/notas de crédito (`nota_credito`, vinculados a un gasto padre o por categoría de gasto) con sugerencia de medios de pago, selector opcional de cuenta y botones predefinidos.
- `CreditCardModal.jsx`: Alta y edición de plásticos con selector de marcas y días de ciclo.
- `ImportModal.jsx`: Modal guiado paso a paso para carga de extractos CSV (ARS/USD y tipo de movimiento incluyendo reintegros, mapeo interactivo opcional `Moneda`, `Es Nota de Crédito`, `ID Gasto Origen`) y resúmenes PDF de tarjetas (auto-detección de formato, metadatos/conciliación, preview multimoneda ARS/USD, vínculo a gastos del lote o cuenta existente), detección de duplicados, asignación masiva/IA y confirmación en batch.
- `SettingsModal.jsx` / `SettingsView.jsx`: Configuración del sistema (API key y modelo de Gemini, motor OCR de comprobantes con LM Studio Vision, diagnóstico de VRAM y fallback bidireccional, moneda, backup JSON, restore, integración con Bot de Telegram para celular, test de conexión, transcripción local de notas de voz con Whisper en GPU Vulkan/CPU con autodiagnóstico de hardware y enlace al manual instructivo PDF).

### C. Modales del Módulo de Cartera (`client/src/components/cartera/modals/`)
- `AssetSearchModal.jsx`: Buscador en vivo de activos con autocompletado externo (Finnhub/OpenFIGI) o alta manual; incluye selector de plataforma preferida en el formulario de confirmación (Paso 2) para asociar la cuenta habitual en el alta del activo, con visualización limpia del nombre de la plataforma (`acc.name`) para cuentas multimoneda.
- `AssetModal.jsx`: Alta y edición integral: pestañas de Datos generales; Resumen cualitativo con botón de acción **"Investigación exhaustiva"** (descarga resumen desde Yahoo Finance y encola balances contables con prioridad en segundo plano) y edición manual de descripción; Mercado con datos de DCF/múltiplos, cotización manual y **panel de Paridad y Ratios de CEDEAR** (ratio de conversión, cotización ARS, precio teórico en ARS, dólar implícito y spread porcentual vs CCL); Cotizaciones con selector de plataforma preferida (`default_account_id`); y pestaña **IA** (auditoría contextual de 3 pasadas, tarjetas comparativas DCF Base vs Estresado, Reverse DCF con expectativas implícitas de crecimiento y años CAP, tesis Bull/Bear, 3 riesgos de ruina, acordeón de razonamiento `<think>` y flujo de adopción/descarte como "Mi Call").
- `TradeModal.jsx`: Alta y edición de operaciones (compra/venta) con tenencia calculada en tiempo real vía replay, preselección automática no bloqueante de la plataforma preferida configurada para el listing y visualización de cuentas multimoneda mostrando el nombre limpio de la plataforma (`acc.name`).
- `IbkrImportModal.jsx`: Modal guiado paso a paso para importar operaciones desde extractos CSV de Interactive Brokers (Activity Flex Query): subida o arrastre de archivo, preview clasificado (nuevas, duplicadas, omitidas), banner de activos a auto-registrar en el catálogo con badges de ticker y clase, vinculación directa a plataforma preferida sin advertencias bloqueantes, confirmación atómica con botón directo («Importar N operaciones (y registrar M activos)») y panel de historial de lotes con opción de deshacer en 1 clic.
- `CategoriesModal.jsx`: Gestión de categorías temáticas de cartera con selector de color HEX.
- `AddToWatchlistModal.jsx`: Vinculación rápida de activos a listas de seguimiento con notas.
- `WatchlistModal.jsx`: Creación y edición de listas de seguimiento.

---

## 5. 🛠️ Comandos de Entorno y Reglas de Ejecución

- **Entorno Windows / PowerShell**:
  Siempre asegurar Node en el PATH antes de comandos npm:
  ```powershell
  $env:Path = "C:\Program Files\nodejs;" + $env:Path;
  ```
- **Comandos de Construcción y Test**:
  - Compilar frontend Vite: `npm.cmd --prefix client run build`
  - Iniciar backend en desarrollo/daemon: `node server/index.js` (corre en puerto 3001).
  - Tests backend: `npm test` (`node:test` nativo sobre una base SQLite temporal aislada gestionada por `server/scripts/run-tests.js`; nunca modifica `data/finanzas.db`).
  - Reseteo y siembra de base para dev/testing: `npm run db:seed-dev` (resetea y puebla datos limpios y realistas para Patrimonio, Inversiones y Estrategias en `data/finanzas.db`).
  - La carpeta estática compilada se sirve automáticamente desde `client/dist` en el backend.

---

## 6. 🤖 Sistema Multi-Agente Híbrido (`/atomic` v5)

- **Guía Definitiva Autocontenida**: `docs/atomic_(skill)/v5_GUIA_ATOMIC.md`
- **Plan Maestro de Infraestructura**: `docs/atomic_(skill)/v5_PLAN_SISTEMA_MULTI_AGENTE_ATOMIC.md`
- **Seguimiento y Tareas de Infraestructura**: `docs/atomic_(skill)/v5_plan_tasks.md` y `docs/atomic_(skill)/tasks_v5/` (`T1` a `T7`)
- **Topología de Subagentes Especializados**:
  - `scout`: Scout Cuantitativo en Micro-Lotes $\le 2$ archivos (`flash` / `haiku`, solo lectura). Extrae firmas, esquemas y alertas en `SCOUT_BATCH_RECEIPT` (M1.1, < 40 líneas).
  - `designer_lead`: Diseñador Principal y Arquitecto (`pro` / `opus` o `sonnet`). Diseña arquitectura conceptual (U1), fragmenta `T1..Tn` (máx 1-2 archivos) y emite Prompt de Traspaso (U1.5).
  - `designer_reviewer`: Revisor Crítico de Arquitectura e Invariantes (`pro` / `sonnet`, solo lectura). Desafía casos borde en fases complejas antes del freno humano.
  - `implementer`: Implementador Quirúrgico Atómico (`flash` / `pro` según `Ti`, `sonnet`). Ejecuta una sola tarea en contexto virgen y emite obligatoriamente `HANDOVER_RECEIPT [Ti]`.
  - `auditor_intermediate`: Auditor Intermedio para tareas Media/Alta con protocolo Circuit Breaker (Fail-Fast ante 2 rechazos consecutivos).
  - `auditor_final`: Auditor de Cierre de Fase (`Tn`) con suite completa (`npm test`, `build`, `lint`), checklist de gobernanza y consolidación de telemetría en `telemetry.md`.

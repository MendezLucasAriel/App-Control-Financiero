# Changelog

Todos los cambios relevantes de **App Control Financiero** se documentan en este archivo.
El formato está basado en [Keep a Changelog](https://keepachangelog.com/es/1.1.0/).

## [Unreleased]

### Added
- **Módulo de Cartera de Inversiones**:
  - **Cuentas y libro mayor multimoneda**: Desacople de Cuentas en `ARS`, `USD` y `USDT` con saldos calculados sobre movimientos reales, transferencias, conversiones FX con dólar promedio y cálculo de patrimonio neto separado del módulo anterior.
  - **Catálogo, buscador y watchlists**: Alta y edición de activos multimercado (Finnhub, OpenFIGI y Yahoo Finance), agrupación automática por ISIN, edición y borrado en lote con protección de historial, variación diaria y watchlists tipo radar con precio objetivo de compra.
  - **Cotizaciones, fundamentales y mercados adicionales**: Refresco multi-proveedor (Finnhub, Binance para cripto, Yahoo Finance para ETFs/CEDEARs y ETFs UCITS de Irlanda con conversión automática de peniques británicos `GBp`/`GBX` a `GBP`, y Alpha Vantage con cola persistente y presupuesto diario), valuación teórica de CEDEARs y base de caché histórico de mercado separada de los datos personales.
  - **Operaciones, posiciones e importador de Interactive Brokers (IBKR)**: Cálculo en vivo de posiciones, precio promedio ponderado (PPP), ganancias/pérdidas y ciclos DCA con precisión decimal exacta; importación de extractos CSV de IBKR (Activity Flex Query) con auto-registro de activos y plataforma preferida; custodia de terceros separada por persona; indicadores reales de operaciones, origen del capital (*Propio vs. Ganancias*) y borrado atómico en lote.
  - **Valuación DCF y auditoría con IA**: Motor cuantitativo de flujo de fondos descontados (DCF) en 6 regímenes y auditoría asistida por IA en 3 pasadas compatible con modelos locales y en la nube.
  - **Estrategia Core-Satellite**: 5 plantillas iniciales editables, bloques jerárquicos de 2 niveles, roles estratégicos personalizables, perfiles comparables, bandas objetivo `±%` con barra visual, efectivo libre vs. reservado, doble tope de concentración (por bloque y cartera total), niveles de convicción, Playbook / Hoja de Ruta y exportación de resumen en Markdown (en modo privado solo porcentajes o completo).
  - **Rendimiento, Drawdown y Matriz de Correlación**:
    - Evolución diaria de la cartera y rendimiento ponderado por tiempo (TWR) comparado contra 9 benchmarks (`S&P 500`, `Nasdaq`, `Russell 2000`, `VWRA`, `Bitcoin`, `DAX`, `Nikkei 225`, `Hang Seng` o sin benchmark).
    - Gráfico triple (**Valor / Ganancia-Pérdida en dinero**, **Rendimiento TWR** y **Drawdown Underwater**), 15 rangos temporales (`1s` a `10a`, década hasta la fecha `DTD` y `Todo`), granularidad (`Auto`, `Diario`, `Semanal`, `Mensual`), panel de riesgo con 4 KPIs y tabla interactiva de episodios de caída.
    - Matriz de correlación multi-mercado (`Diario`, `Semanal`, `Mensual`) con selecciones personalizadas guardadas, barra de filtros unificada y controles independientes entre el gráfico principal y la matriz.
- **Objetivos de Ahorro**:
  - Bolsillos virtuales respaldados por cuentas reales con desglose **Total / Reservado / Disponible** en cada cuenta.
  - Pestaña dedicada con tarjetas de avance y ritmo de ahorro, aportes directos o con conversión FX en vivo, retiros parciales, imputación de gastos al objetivo, cancelación con reembolso e historial auditable.
  - Protección ante invasión de reservas (con confirmación explícita y reversión al deshacer), reordenamiento interactivo de objetivos y soporte desde Telegram (`/objetivos`, `/metas`).
- **Notas de Crédito y Reintegros**:
  - Carga de notas de crédito y reintegros vinculados al gasto original o por categoría, sub-filas desplegables en Movimientos, borrado en cascada, impacto correcto en saldos/analíticas/ritmo de gasto, importación CSV multimoneda (`ARS`/`USD`) y carga por imagen en Telegram.
- **Ritmo de Gasto (Pacing) y Runway de Emergencia**:
  - Tarjeta de ritmo de gasto mensual contra el promedio de los últimos 3 meses con proyección a fin de mes, alertas proactivas por hitos en Telegram (`50%`, `75%`, `100%`, `125%+`) y consultas rápidas `/ritmo` y `/pacing`.
  - Tarjeta de **Runway de Emergencia** con simulación de meses de cobertura descontando compromisos pendientes y cubiertos.
- **OCR local con LM Studio Vision y mejoras en Telegram**:
  - Soporte para escanear comprobantes de forma local con **LM Studio Vision** (control de VRAM y descarga automática por inactividad) con respaldo bidireccional en **Google Gemini**, normalización automática de medios de pago/tarjetas registradas y script 1-clic para descargar Gemma 4 Vision.
  - Registro de transferencias internas y reintegros mediante imagen en Telegram con selección de gasto origen y conversión de moneda.
- **Cuentas en instalación limpia**:
  - Creación automática inicial de la cuenta `Efectivo` en instalaciones nuevas y sugerencia del medio de pago predeterminado según el uso real.

### Changed
- **Dashboard y Patrimonio**: Reemplazo de la tarjeta anterior de proyección de capital por **Runway de Emergencia**, incorporación de la tarjeta de **Ritmo de Gasto** y visualización separada del patrimonio propio frente a la custodia de terceros.
- **Aislamiento de pruebas automatizadas**: Todos los tests corren ahora sobre bases SQLite temporales aisladas sin tocar nunca la base de datos personal.

### Fixed
- **Gastos fijos y cuotas**: Se mantiene la posición de scroll al pagar gastos fijos, se agregó filtro para ocultar cuotas finalizadas y se corrigió el cálculo del primer mes de cuota según la fecha de cierre de la tarjeta.
- **Bot de Telegram**: Mayor estabilidad de conexión (timeout de 15s, manejo seguro de errores `502/504` y reconexión automática), reintento en texto plano si falla el formato Markdown, corrección de deduplicación de alertas y asignación correcta de tarjetas en compras en cuotas.
- **Rendimiento y precios de Cartera**: Corrección del cálculo diario de TWR ante fondeos parciales, orden consistente de watchlists en correlaciones y resolución directa en Yahoo Finance para ETFs UCITS de Irlanda.
- **Scripts de inicio en Windows**: Mejora en la espera de arranque en `iniciar_app.bat`.
- **Estabilidad de pruebas**: Fechas dinámicas relativas al mes actual en los tests de cuotas y tarjetas para evitar fallos por cambio de mes.

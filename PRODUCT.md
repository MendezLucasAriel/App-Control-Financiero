# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Perfil:** Inversor individual y gestión patrimonial compartida en pareja.
- **Enfoque de inversión:** Mediano y largo plazo (Buy & Hold, Inversión en Valor y acumulación de calidad).
- **Frecuencia de uso:** Semanal o mensual, en momentos de evaluación estratégica, cobro de ingresos o rebalanceo.
- **Job to be Done principal:** Responder con certeza inmediata: *¿cuánto voy ganando o perdiendo en total y por cada posición (retorno en dólares/pesos frente al costo)?*, evaluar la solidez fundamental de los activos en cartera y conciliar operaciones multi-broker sin fricción.

## Product Purpose

Centralizar y gobernar la cartera de inversiones multi-activo y multi-moneda (ARS, USD, USDT) en un entorno local, privado y soberano. El éxito significa transformar un conjunto disperso de cuentas y extractos en un tablero de control con rentabilidad exacta en tiempo real, protección contra la devaluación mediante cotizaciones financieras (CCL / Cripto) y monitoreo fundamental sin sobrecarga cognitiva.

## Positioning

A diferencia de las plataformas de los brokers (que aíslan las tenencias y sesgan al trading activo) o las hojas de cálculo tradicionales (que se desactualizan, exigen mantenimiento manual y saturan con sábanas de datos ilegibles), Control Financiero Cartera ofrece un libro mayor integrado (ledger) multi-plataforma con cálculo dinámico de PPP y rentabilidad on-the-fly, importación por lotes de Interactive Brokers (IBKR) con deshecho reversible, y separación limpia entre la foto financiera y el análisis de calidad intrínseca.

## Operating Context

- **Revisión periódica:** El inversor abre la aplicación para conocer el valor actualizado de su patrimonio, su ganancia neta acumulada y la liquidez líquida disponible en brokers y exchanges.
- **Ingesta híbrida:** Importación periódica de extractos Flex Query de Interactive Brokers (IBKR) para posiciones internacionales (acciones, ETFs) combinada con carga manual esporádica para brokers locales argentinos (CEDEARs, bonos) y exchanges (cripto).
- **Toma de decisiones:** Comparación de rentabilidad individual frente al costo histórico, seguimiento de tesis en watchlists antes de entrar, y auditoría periódica de métricas de calidad (ROIC, PE forward, FCF Yield).

## Capabilities and Constraints

- **Stack:** Frontend React 19 + Vite + Tailwind CSS 4; Backend Node 22 (ES Modules) + Express + `node:sqlite` nativo (DatabaseSync síncrono). Base de datos local privada en `data/finanzas.db`.
- **Modo:** Operate (Dashboard analítico, precisión financiera, escaneabilidad visual y alta densidad controlada).
- **Monedas:** Cuentas y transacciones en ARS, USD y USDT. Consolidación patrimonial en USD o ARS vía tipo de cambio financiero (CCL / Cripto).
- **Rigor matemático:** Cantidades de activos tratadas estrictamente como `string` de hasta 12 decimales (`big.js`). PPP, PnL y costo no se guardan estáticos; se recalculan cronológicamente (`replayPositions`). Venta superior a tenencia bloquea la operación.
- **Límites de mercado:** Respeto estricto de cupos de APIs externas (Alpha Vantage: 25 llamadas/día con cola persistente en background; Finnhub; Binance público).

## Brand Commitments

- **Identidad visual:** Tema oscuro sobrio y profesional (`bg-slate-900 border-slate-800`), superficie enfocada en el dato financiero sin distracciones ni estridencias.
- **Semántica de color:** Esmeralda (`text-emerald-400`) para retornos positivos y compras; Rosa/Rojo (`text-rose-400`) para pérdidas y ventas; Ámbar (`text-amber-400`) para alertas de liquidez, precios desactualizados o cola pausada.
- **Tipografía y números:** Cifras monetarias, cantidades y porcentajes siempre en fuente monoespaciada (`font-mono`) alineadas a la derecha para comparación vertical inmediata.
- **Tono:** Español rioplatense claro, técnico y directo en la interfaz y mensajes de validación.

## Evidence on Hand

- Componentes visuales activos en `client/src/components/cartera/` (`CarteraView`, `SummaryView`, `CatalogView`, `WatchlistsView`, `OperationsView` y modales en `modals/`).
- Endpoints REST validados y con cobertura de tests en `server/routes/cartera*.js`.
- Arquitectura documental de fases en `docs/plan-cartera/`.

## Product Principles

1. **El Rendimiento lidera la escena:** La respuesta a *¿cuánto voy ganando o perdiendo frente a lo que puse?* debe ser inmediata, visible al primer golpe de vista tanto en el total general como en cada activo particular.
2. **Separación de Lentes (Operativa vs. Análisis):** Los ratios fundamentales (ROIC, PE, Margen, Upside) no deben entorpecer ni estirar horizontalmente la lectura del balance diario de tenencias; conviven como vistas o lentes especializadas a demanda.
3. **Ingesta visual y sin ansiedad:** El importador de IBKR y la carga de transacciones deben brindar confirmación gráfica de impacto (cuentas afectadas, totales netos, activos nuevos autodetectados y duplicados filtrados) con garantía de reversión.
4. **Claridad sobre volumen:** La pantalla debe priorizar qué activos mueven la aguja del patrimonio (por ponderación y retorno) en lugar de tratar a todos como filas idénticas de una planilla.

## Accessibility & Inclusion

- Contraste WCAG AA garantizado sobre fondos slate-900 y slate-950.
- Inputs numéricos con `inputMode="decimal"` y etiquetas de formulario claras.
- Datos numéricos tabulares tabulados monospaced para facilitar la lectura por columnas.

# Plan de Rediseño UX/UI de Cartera (V2 - 5 Vistas Especializadas)

> **Fecha:** Noviembre 2026  
> **Contexto:** Rediseño integral de la experiencia de usuario del módulo Cartera (`client/src/components/cartera/`) bajo los principios de la skill `impeccable`.  
> **Objetivo:** Eliminar la sobrecarga cognitiva de la pantalla inicial dividiendo el módulo en 5 vistas con responsabilidades claras y sin solapamiento.

---

## 1. Diagnóstico y Nueva Arquitectura

### Problema anterior
`SummaryView` intentaba actuar al mismo tiempo como dashboard ejecutivo macro (salud, cash, rendimiento) y como sábana analítica detallada de 15 columnas con todas las tenencias y cuentas. Esto generaba fricción cognitiva y visual.

### Solución acordada (5 Vistas Independientes)
La navegación de Cartera se estructura en 5 pestañas mediante un `SegmentedControl` en `CarteraView.jsx`:

1. **`Resumen` (`SummaryView.jsx`)**: Dashboard macro ejecutivo. Responde en 5 segundos a *¿cuánto gano/pierdo?* y *¿dónde está concentrado mi riesgo?*. Sin tabla detallada de activos.
2. **`Posiciones` (`PositionsView.jsx`)**: Sábana analítica de auditoría financiera de tenencias activas. Agrupada por tipo de inversión (Renta Variable, Cripto, Renta Fija) con brokers visibles en cada fila y panel lateral `PositionDrawer`.
3. **`Catálogo` (`CatalogView.jsx`)**: Directorio de activos con chips de clase, badges de estado ("En Cartera: X títulos", "En Watchlist") y acciones directas `[+ Operar]` y `[⭐ Watchlist]`.
4. **`Watchlists` (`WatchlistsView.jsx`)**: Radar de oportunidades con comparación Precio Actual vs Precio Objetivo de Entrada (Buy Target), bitácora de tesis y métricas de consenso.
5. **`Operaciones` (`OperationsView.jsx`)**: Timeline mensual cronológico, KPIs de flujo de fondos y asistente visual de importación IBKR en 3 pasos.

---

## 2. Especificación Detallada por Pantalla

### 2.1. `Resumen` (Dashboard Macro Puro)
- **Hero de Rendimiento & Liquidez:**
  - **Panel 1 (Métrica Reina):** Rendimiento Total (P&L No Realizado en monto $ y retorno en %) sobre capital invertido a costo histórico. Contador de posiciones activas y total valuado en mercado.
  - **Panel 2:** Valor Total Consolidado de la Cartera (USD o ARS) y Liquidez disponible (Cash), con desglose por moneda y barra de asignación Invertido vs Efectivo.
- **Gráficos de Asignación Patrimonial (Recharts):**
  - **Gráfico 1 (Donut Chart - Tipo de Inversión):** Distribución entre Renta Variable (Acciones & ETFs / CEDEARs), Criptoactivos, Renta Fija (Bonos & ONs) y Cash. Leyenda interactiva con porcentajes y montos.
  - **Gráfico 2 (Donut / Horizontal Bar - Brokers & Custodios):** Concentración por cuenta/broker (IBKR, Binance, bancos locales, brokers argentinos). Permite auditar el riesgo de contraparte de un vistazo.
- **Widget de Concentración (Top 5 Holdings):**
  - Ranking de los 5 activos con mayor peso relativo en el portafolio.
  - Muestra Ticker, Nombre, Valor en mercado, % de cartera y micro-barra de progreso visual.
- **Controles:**
  - Selector de moneda base (USD / ARS).

---

### 2.2. `Posiciones` (Auditoría Financiera de Tenencias)
- **Estructura y Agrupación:**
  - Filas agrupadas en bloques visuales con encabezados colapsables o secciones temáticas:
    - **Renta Variable** (Acciones, ETFs, CEDEARs)
    - **Criptoactivos** (Tokens, stablecoins en staking/custodia)
    - **Renta Fija** (Bonos soberanos, Obligaciones Negociables)
    - **Otros** (commodities, activos alternativos)
  - Subtotales por sección: Valor Total de Mercado, Costo Histórico, P&L No Realizado ($ y %).
- **Columnas de la Tabla:**
  1. **Activo:** Ticker en mono negrita, nombre de la empresa/activo, dot con el color de categoría.
  2. **Broker / Cuenta:** Badge visible directamente en la fila (ej. `IBKR`, `Binance`, `Galicia`, `Balanz`), o badge multicuentas si está fraccionado.
  3. **Tenencia & PPP:** Cantidad de títulos (`formatQuantity`) y Costo Promedio Ponderado por título.
  4. **Precio Mercado:** Cotización actual en moneda original (con tag "a costo" si falta cotización).
  5. **Valor Mercado:** Valuación en la moneda base seleccionada (USD o ARS).
  6. **P&L No Realizado:** Monto en $ y variación en % con colores semánticos (`text-emerald-400` / `text-rose-400`).
  7. **% Cartera:** Peso de la posición sobre el total invertido con micro-barra visual.
  8. **Detalle:** Chevron derecho para abrir el `PositionDrawer`.
- **Interacción:**
  - Clic en cualquier fila abre el `PositionDrawer` lateral para ver el desglose cuenta por cuenta, historial de operaciones vinculadas y métricas avanzadas.
- **Filtros y Búsqueda:**
  - Input de búsqueda instantánea por Ticker o Nombre.
  - Filtro por Clase de Activo.
  - Filtro por Categoría.
  - Toggle de Lentes: Financiera (P&L y Tenencia) vs Fundamental (Ratios y Tesis).
  - Selector de Moneda Base (USD / ARS).

---

### 2.3. `Catálogo`
- Buscador universal y filtros por clase.
- Chips de clase con colores distintivos.
- Indicador de estado de tenencia:
  - Si el activo está en cartera: Badge esmeralda con `En Cartera (X títulos)`.
  - Si está en watchlist: Badge ámbar `En Watchlist`.
  - Si no tiene seguimiento: Badge neutro `Sin seguimiento`.
- Acciones rápidas: botón `+ Operar` (abre modal de trade preseleccionando el activo) y botón de watchlist.

---

### 2.4. `Watchlists`
- Comparativa visual: Precio Actual vs Precio Objetivo de Entrada (Buy Target).
- Cálculo de descuento / prima vs objetivo (ej. "-4.2% del objetivo").
- Bitácora de tesis visible en la tarjeta o fila del activo.
- Métricas de consenso (analistas, upside).
- Botón directo `+ Operar` para ejecutar compra cuando toca el precio objetivo.

---

### 2.5. `Operaciones`
- Timeline cronológico mensual agrupado por mes/año.
- Header con KPIs de flujo: Total compras del mes, Total ventas, P&L realizado en ventas cerradas, Comisiones pagadas.
- Tag visual por tipo de operación (Compra, Venta, Dividendo/Renta, Split).
- Asistente de importación IBKR (`IbkrImportModal.jsx`) con Stepper visual en 3 pasos, dropzone y vista previa de transacciones a importar.

---

## 3. Plan de Ejecución Técnico

1. **Crear `client/src/components/cartera/PositionsView.jsx`**:
   - Extraer la lógica de la tabla de posiciones de `SummaryView.jsx`.
   - Incorporar visualmente el broker/cuenta en cada fila a partir de `row.positions`.
   - Agrupar por clase de activo con subtotales (Valor, Costo, P&L $ y %).
   - Integrar `PositionDrawer`.
2. **Actualizar `client/src/components/cartera/CarteraView.jsx`**:
   - Agregar la pestaña `positions` ("Posiciones") al `SegmentedControl`.
   - Conectar el renderizado de `<PositionsView reloadToken={reloadToken} />`.
3. **Reescribir `client/src/components/cartera/SummaryView.jsx`**:
   - Remover la tabla de posiciones.
   - Implementar los 2 gráficos Recharts (Donut de Asignación por Clase y Donut/Barras de Asignación por Broker).
   - Implementar el widget de Top 5 Holdings de mayor concentración.
   - Mantener el Hero de Rendimiento & Liquidez optimizado.
4. **Verificación y Calidad**:
   - `npm run build`
   - `npm --prefix client run lint`
   - Actualización de `PROJECT_INDEX.md`.

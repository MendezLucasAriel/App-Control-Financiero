# 🏦 Auditoría Funcional y Técnica de Producto FinTech: FinanzasApp (PFM & WealthTech)

> **Perfil del Auditor**: Principal FinTech Product Manager & Solutions Architect  
> **Especialidad**: Personal Financial Management (PFM), WealthTech, Contabilidad de Partida Doble, Finanzas Conductuales y Realidad Bimonetaria Argentina.  
> **Fecha de Evaluación**: Octubre 2026  
> **Alcance del Análisis**: Arquitectura funcional, modelo contable, experiencia de usuario (UX), reglas de negocio y cobertura frente a las mejores prácticas de la industria financiera digital.

---

## Resumen Ejecutivo

**FinanzasApp** no es un gestor de gastos convencional (como *Monefy*, *Wallet* o *Spendee*), sino una plataforma híbrida que fusiona **control presupuestario diario (PFM)** con **gestión patrimonial y de carteras de grado institucional (Wealth Management)**, diseñada a medida para la idiosincrasia económica argentina (bimonetarismo, tipos de cambio múltiples, compras en cuotas e inflación).

Su arquitectura de base (ledger sin saldos guardados, replay de posiciones, operaciones en coma flotante nula vía `big.js`, versionado temporal de obligaciones) es **superior al 90% de las aplicaciones comerciales del mercado**. Sin embargo, presenta oportunidades de mejora en el acompañamiento conductual del usuario (*behavioral nudges*), automatizaciones de presupuesto por objetivos y reducción de fricción en la entrada de datos.

---

## 1. 🔍 Inventario Funcional: ¿Qué TIENE actualmente?

### A. Módulo de Ingresos, Gastos y Flujo de Caja
- **CRUD Completo de Movimientos**: Registro de gastos e ingresos con fecha, hora, categoría, subdivisión, notas y medio de pago.
- **Doble Entrada con Inteligencia Artificial (Gemini Vision)**:
  - Escaneo de comprobantes por archivo o pegado directo con <kbd>Ctrl</kbd> + <kbd>V</kbd>.
  - Extracción OCR de monto, comercio/descripción, fecha y categorización inteligente.
- **Gestión de "Gastos Hormiga"**:
  - Detección visual y badge de gasto impulsivo/hormiga.
  - KPI de impacto acumulado proyectado a 12 meses (ej. un café diario proyectado a costo anual).
- **Importador de Extractos Bancarios**:
  - Procesamiento masivo de archivos CSV bajo estándar RFC-4180.
  - Mapeo configurable de columnas (fecha, concepto, importe, débito/crédito).
  - Deduplicación por hash SHA-256 e inferencia automática de categorías.

### B. Módulo de Gastos Fijos (Obligaciones Recurrentes)
- **Versionado Temporal Histórico**:
  - Motor de vigencia temporal (`effective_from`, `effective_to`).
  - Cuando un servicio aumenta de precio, no altera ni corrompe el historial de meses pasados.
- **Control de Pago Mensual**:
  - Estado de cumplimiento por mes (Pendiente vs. Pagado).
  - Generación automática de transacción espejo al pagar, evitando doble cómputo.
- **Predeterminación de Medio de Pago**:
  - Configuración de cuenta/billetera por defecto y capacidad de *override* al pagar.

### C. Módulo de Tarjetas de Crédito y Cuotas
- **Tarjetero Visual**: Ciclos de facturación parametrizables (día de cierre y día de vencimiento).
- **Gestión de Cuotas**:
  - Proyección cronológica de planes de pago (cuota actual, cuotas restantes, CFT implícito).
  - Subdivisión analítica automática para aislar el peso de cada plástico en el presupuesto.
  - Liquidación del resumen con generación de transacción de pago y conciliación.

### D. Módulo de Analítica y Proyecciones Conductuales
- **KPIs de Flujo de Fondos**: Tasa de ahorro mensual, ingresos vs. gastos, gastos fijos vs. variables.
- **Distribución de Gastos por Categoría**: Gráficos interactivos de torta y barras con drill-down a nivel de subdivisión.
- **Simulador de Runway (Supervivencia de Capital)**:
  - Proyección de caja a 24 meses considerando saldo líquido, ingresos esperados, gastos fijos y cuotas vivas.
  - **Modo "Ahorro Real"**: Calcula una media móvil de gastos variables de los últimos 3 meses para corregir el sesgo de optimismo del usuario.

### E. Módulo de Cuentas, Patrimonio e Inversiones
- **Ledger Inmutable sin Saldos Guardados**:
  - Los saldos de cuentas son calculados al vuelo (`SUM(account_movements)` con fecha $\le$ hoy).
  - Cero discrepancias contables por desfasaje de base de datos.
- **Multi-moneda Realista**: ARS, USD y USDT con seguimiento del Costo Promedio Ponderado del Dólar (PPP Dólar).
- **Portafolio de Activos**:
  - Acciones, CEDEARs, Bonos, Criptomonedas y Plazos Fijos.
  - Precisión decimal hasta 12 dígitos usando `big.js` (sin errores de punto flotante de JavaScript).
  - Verificación estricta de posiciones mediante replay para impedir ventas en corto no autorizadas.
  - Planificador de estrategias con pesos objetivo y calculadora de rebalanceo que prioriza nuevos aportes antes que ventas forzadas.

---

## 2. 🚫 Inventario de Carencias: ¿Qué NO TIENE actualmente?

1. **Presupuestos por Categoría (Sobres / Envelopes)**: No permite fijar límites previos por categoría para el mes con indicadores de consumo progresivo.
2. **Metas de Ahorro Segregadas (Pockets / Alcancías)**: Todo el saldo líquido está consolidado; falta la capacidad de "apartar" virtualmente dinero para objetivos específicos sin mover la cuenta bancaria.
3. **Safe-to-Spend (Dinero Libre de Culpa)**: Falta un indicador de liquidez disponible neta deducidas las obligaciones futuras inmediatas.
4. **Split de Transacciones**: Imposibilidad de dividir un ticket único de compra entre múltiples categorías.
5. **Deudas Personales P2P**: Ausencia de registro de préstamos informales entre particulares (dinero prestado o adeudado a amigos/familiares).

---

## 3. ⚖️ Evaluación Profesional y Recomendaciones

La aplicación tiene un núcleo de ingeniería financiera de nivel profesional. Sus mayores fortalezas radican en la **exactitud matemática**, la **inmutabilidad histórica** y la **cobertura del contexto bimonetario e inflacionario argentino**. Las oportunidades de evolución están orientadas a reducir la fricción de uso y añadir herramientas de finanzas conductuales (metas de ahorro visuales y presupuestos por sobres).

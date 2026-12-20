# Control Financiero Inteligente 💰 📊

Aplicación web local, privada y adaptable a dispositivos móviles para el control integral de finanzas personales: gastos e ingresos bimonetarios (ARS/USD), cuentas con libro mayor multimoneda (ARS/USD/USDT), objetivos de ahorro, gastos fijos versionados, tarjetas y cuotas, ritmo de gasto (*pacing*), *runway* de emergencia, bot de Telegram con voz/OCR (LM Studio local o Gemini) y un módulo completo de **Cartera de Inversiones Core-Satellite** con rendimiento TWR, drawdown, matriz de correlación y valuación DCF/IA.

---

## 🚀 Características Principales

### 1. 💼 Cuentas, Liquidez Multimoneda y Conversiones FX
- **Libro mayor auditable (`ARS | USD | USDT`)**: Saldos calculados en vivo sobre movimientos (sin saldos estáticos desincronizados), transferencias entre cuentas, ajustes y reordenamiento interactivo (*drag-and-drop* / flechas).
- **Conversiones FX y Dólar Promedio**: Registro de compras/ventas de divisas con historial de costo promedio ponderado y cotizaciones de referencia (`CCL`, `MEP`, `Cripto`).
- **Vinculación inteligente de medios de pago**: Mapeo automático de billeteras/bancos hacia cuentas, sugerencia según uso real y cuenta `Efectivo` inicial en instalaciones limpias.

### 2. 🎯 Objetivos de Ahorro (Bolsillos Virtuales)
- **Reservas respaldadas por cuentas reales**: Cada objetivo reserva saldo dentro de tus cuentas mostrando el desglose **Total / Reservado / Disponible** sin mover dinero real ni duplicar gastos.
- **Ciclo completo**: Aportes directos o con conversión FX en vivo, retiros parciales, imputación de gasto real (*Final Feliz*), cancelación con reembolso y termómetro de ritmo (*pacing*).
- **Blindaje contable**: Confirmación interactiva ante invasión de reservas desde gastos, transferencias o cuotas, con reversión automática al deshacer.

### 3. 📈 Cartera de Inversiones (Core-Satellite, Rendimiento, Riesgo & IA)
- **Estrategia Core-Satellite**: 5 plantillas virtuales editables, bloques jerárquicos de 2 niveles, roles customizables, perfiles comparables, bandas objetivo `±%` con barra visual, Cash Libre/Reservado, doble tope individual/sectorial, Playbook & Hoja de Ruta y exportador **Snapshot `.md`** (Modo Privado solo `%` o Completo).
- **Rendimiento estilo IBKR**: Gráfico triple (**Valor / PyG `$`**, **Rendimiento TWR diario** vs. 9 benchmarks y **Drawdown Underwater**), 15 rangos temporales (`1s..10a, DTD, Todo`), granularidad (`Auto | Diario | Semanal | Mensual`), panel de episodios de drawdown y **Matriz de Correlación** multi-mercado con selecciones guardadas.
- **Posiciones, Catálogo, Watchlists & Operaciones**: Precisión decimal exacta (`big.js`), cálculo on-the-fly de PPP/PnL/DCA, custodia de terceros por persona (excluida de tu estrategia y TWR), watchlists radar con precio objetivo, edición/borrado en lote, origen del capital (*Propio vs. Ganancias*) e importador de extractos **Interactive Brokers (IBKR Flex Query CSV)**.
- **Datos de mercado y Valuación DCF / IA**: Refresco multi-proveedor (Finnhub, Yahoo Finance con soporte ETFs UCITS/GBp, Binance, Alpha Vantage, OpenFIGI), caché histórico aislado en `data/market_fundamentals.db`, valuación cuantitativa DCF de 6 regímenes y auditoría LLM de 3 pasadas (local o cloud).

### 4. 📌 Gastos Fijos Versionados, Tarjetas, Cuotas y Notas de Crédito
- **Gastos Fijos con versionado histórico**: Los aumentos solo rigen desde el mes de vigencia sin alterar meses pasados; estados automáticos (`Pagado`, `Pendiente`, `Vencida`) y pago en 1 clic conservando la posición de scroll.
- **Tarjetas de crédito y Cuotas**: Ciclos de facturación (cierre/vencimiento), resúmenes consolidados, filtro de cuotas finalizadas y cálculo automático del primer mes de cuota según el cierre.
- **Notas de Crédito y Reintegros**: Registro vinculado al gasto origen o por categoría, sub-filas desplegables en Movimientos, borrado en cascada y soporte multimoneda en el importador CSV/PDF.

### 5. 📊 Dashboard, Distribución, Pacing, Runway y Gastos Hormiga
- **Dashboard bimonetario (ARS/USD)** con aislamiento estricto por moneda, indicador de contraparte simultáneo y franja de patrimonio neto.
- **Ritmo de gasto (*Pacing*) y *Runway* de Emergencia**: Termómetro mensual de variables contra el promedio 3M con proyección a fin de mes, y cálculo de meses de supervivencia descontando compromisos pendientes.
- **Distribución & Porcentajes**: Sunburst concéntrico, Pie Chart, Top 10 subcategorías y evolución histórica.
- **Radar de Gastos Hormiga**: Carga exprés y proyección mensual de micro-consumos.

### 6. 📸 OCR de Comprobantes (LM Studio Vision Local o Gemini)
- **Motor dual con fallback bidireccional**: Escaneo local y privado con **LM Studio Vision** (guardia de VRAM y auto-carga con `--ttl`) o en la nube con **Google Gemini Vision**.
- **Carga rápida (<kbd>Ctrl</kbd> + <kbd>V</kbd>)**: Detecta importe, fecha, comercio, medio de pago/tarjeta normalizada, categoría y gastos hormiga con validación lado a lado.

### 7. 🤖 Bot de Telegram & Voz Local (Whisper.cpp)
- **Copiloto financiero completo**: Carga de gastos, cuotas, transferencias y reintegros por texto, foto, PDF o nota de voz (Whisper.cpp con aceleración Vulkan GPU / CPU).
- **Consultas y alertas proactivas**: Comandos `/resumen`, `/movimientos`, `/cuentas`, `/objetivos`, `/tarjetas`, `/ritmo`, `/hormiga`, `/fijos` y `/deshacer`, más recordatorios de vencimientos y alertas de hitos de pacing (`50%`, `75%`, `100%`, `125%+`).
- **Sincronización en vivo**: Reflejo instantáneo en la web vía Server-Sent Events (SSE). Ver [GUIA_WHISPER.md](GUIA_WHISPER.md).

### 8. 💾 Copia de Seguridad y Restauración Integral (Backup JSON)
- **Exportación y restauración transaccional completa** (incluye cuentas, movimientos, transacciones, notas de crédito, fijos, cuotas, tarjetas, objetivos de ahorro y módulo Cartera) desde **Configuración > Copia de Seguridad**.

---

## ⚡ Instalación Inicial en 1 Clic (Nueva Máquina)

Si acabás de clonar o descargar este proyecto en una computadora nueva:

1. Hacé **doble clic** sobre `instalar_todo.bat` (o `instalar_dependencias.bat`).
2. El instalador se encarga automáticamente de:
   - Verificar/instalar **Node.js 22+**.
   - Instalar todas las dependencias del backend y frontend.
   - Compilar el frontend para producción (`client/dist`).
   - Inicializar la base de datos SQLite local al primer arranque.

---

## 💻 Cómo Ejecutar la Aplicación

### Opción A (Recomendada en Windows):
Doble clic en `iniciar_app.bat` (compila cambios recientes, levanta el servidor en `127.0.0.1:3001` y abre el navegador). Para detenerlo: `detener_app.bat`.

### Opción B (Desde terminal):
```powershell
npm start
```
Luego abrí [http://localhost:3001](http://localhost:3001).

### Opción C (Modo Desarrollo con Recarga en Vivo - HMR):
```powershell
npm run dev
```
Levanta Express (`127.0.0.1:3001`) y Vite (`localhost:5173`) en simultáneo.

### Tests y Verificación:
```powershell
npm test
npm run build
npm --prefix client run lint
```
*(Los tests corren siempre sobre bases SQLite temporales aisladas y nunca tocan `data/finanzas.db`).*

---

## ⚙️ Variables de Entorno y APIs Externas
- Configurá tus claves opcionales en `.env` o desde **Configuración** (`GEMINI_API_KEY`, `FINNHUB_API_KEY`, `ALPHAVANTAGE_API_KEY`, `OPENFIGI_API_KEY`, `TELEGRAM_BOT_TOKEN`).
- Si falta alguna clave externa, la app sigue funcionando con carga manual y fuentes públicas sin romperse.

---

## 🔒 Privacidad y Base de Datos Local
- Tus datos viven exclusivamente en **SQLite local** (`data/finanzas.db`, ignorado en Git). El caché de precios públicos de mercado vive aislado en `data/market_fundamentals.db`.
- El servidor escucha solo en `127.0.0.1` (acceso local). Nunca se envían montos, saldos ni tenencias privadas a APIs de mercado externas.

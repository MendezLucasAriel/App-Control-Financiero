# Control Financiero Inteligente 💰 📊

Una aplicación web completa, moderna y adaptable a dispositivos móviles para el seguimiento exhaustivo de gastos, ingresos, gastos fijos con versionado histórico mensual, control de compras en cuotas, radar de gastos hormiga, análisis jerárquico de distribución y extracción automática de comprobantes mediante Google Gemini Vision.

---

## 🚀 Características Principales

### 1. 📌 Gastos Fijos con Versionado Histórico y Estado de Vencimiento
- **Actualizaciones con vigencia mensual**: Si un servicio, alquiler o abono aumenta (ej: de $200.000 a $250.000 a partir de Octubre), el nuevo valor **solo rige a partir del mes seleccionado**.
- **Aislamiento de creación temporal**: Un gasto fijo **nunca aparece en meses anteriores a su fecha de creación o vigencia**, evitando generar obligaciones fantasma o deudas inexistentes en el pasado.
- **Preservación histórica**: Los meses anteriores conservan intacto su importe real, garantizando balances históricos 100% fidedignos.
- **Control de Pago Mensual y Estado "Vencida" Automático**: 
  - **Pagado**: Abonado con registro del movimiento asociado.
  - **Pendiente**: Para obligaciones del mes corriente que aún no alcanzaron su día de vencimiento, o meses futuros.
  - **Vencida**: Se asigna automáticamente cuando la fecha de vencimiento (`due_day`) del mes ha transcurrido y no fue marcado como pagado (o en meses anteriores que quedaron impagos). Muestra insignias en rojo, contador de días vencidos (`hace Xd`) y botón directo de acción rápida para abonar.

### 2. 💳 Control y Seguimiento de Cuotas (Tarjetas de Crédito)
- **Registro de planes de cuotas**: Carga compras financiadas (ej. electrodomésticos, indumentaria, viajes) especificando cantidad total de cuotas, monto por cuota o total y tarjeta/entidad.
- **Detección de Cuotas Vencidas**: Similar a los gastos fijos, si la cuota del mes supera su día de vencimiento sin ser cancelada, pasa automáticamente al estado de alerta **Vencida**.
- **Progreso automático**: Cálculo de cuotas abonadas, cuotas restantes, fecha exacta de finalización y compromiso financiero mes a mes.
- **Impacto integrado**: Visualización de cómo impactan las cuotas en el presupuesto mensual y en la proyección de capital.

### 3. 🎯 Distribución & Porcentajes (Análisis Jerárquico Avanzado)
- **Pestaña analítica dedicada**: Explora a fondo en qué se va tu dinero sin saturar el dashboard principal.
- **Doble modo de visualización**:
  - **Sunburst Concéntrico**: Anillo interior con las categorías principales y anillo exterior con las subcategorías asociadas, manteniendo una paleta armónica de color.
  - **Gráfico Circular (Pie Chart)**: Con selector de categoría individual para hacer *zoom* en los consumos internos de una categoría específica.
- **Cálculo de Porcentajes Cruzados**:
  - **% Global**: Proporción del gasto o ingreso sobre el total general del período.
  - **% de la Categoría Padre**: Proporción exacta que representa una subcategoría dentro del total de su categoría contenedora.
- **Filtro de Período Temporal**: Mes actual, últimos 3 meses, últimos 6 meses, últimos 12 meses o Todo el Historial.
- **Ranking Top 10 Subcategorías**: Lista jerárquica con las 10 subcategorías de mayor impacto financiero.
- **Evolución Histórica de Categorías**: Gráfico apilado para ver tendencias a lo largo del tiempo.

### 4. 🏷️ Categorías y Subdivisiones Flexibles
- **Estructura jerárquica de dos niveles**: Cada movimiento pertenece a una categoría principal y a una subdivisión específica.
- **Categorías por defecto completas**:
  - *Ingresos*: Sueldo Fijo, Ganancia Irregular, Inversiones / Rendimientos, Otros.
  - *Gastos*: Vivienda y Servicios, Alimentación, Transporte, Salud, Ocio, Gastos Hormiga, Educación, Finanzas e Impuestos.
- **Creación en tiempo real**: Crea nuevas categorías y subdivisiones desde el administrador o directamente al momento de registrar un comprobante.

### 5. 🐜 Radar y Carga Rápida de "Gastos Hormiga"
- **Registro Exprés**: Botones de un solo toque con importes típicos y accesos rápidos (☕ Café, 🍫 Kiosco, 🪙 Propina, 🥐 Panadería).
- **Métricas de impacto**:
  - Gasto acumulado en micro-compras en el mes.
  - Promedio diario en gastos menores.
  - Proyección de fuga estimada a fin de mes.
  - Porcentaje de los gastos totales que representan las micro-compras.

### 6. 📸 Extracción Inteligente con IA (Gemini Vision)
- **Sube o pega (<kbd>Ctrl</kbd> + <kbd>V</kbd>)**: Capturas de pantalla de billeteras virtuales (*Mercado Pago*, *Ualá*, *Lemon*, *Modo*, bancos) o facturas comerciales (*AFIP*, *Coto*, *Carrefour*, etc.).
- **Detección Automática**:
  - Importe exacto.
  - Fecha y hora.
  - Comercio, destinatario o concepto.
  - Billetera o medio de pago.
  - Categoría y subdivisión sugerida.
  - Clasificación automática como candidato a gasto hormiga.
- **Validación Lado a Lado**: Visualiza la imagen original al lado de los campos detectados para verificar y confirmar en un clic.

### 7. 📈 Proyección de Capital y Ritmo de Ahorro
- **3 Modos de Simulación Dinámica**:
  - **Dinero Real Restante (Runway)**: Calcula cuánto tiempo dura tu dinero actual descontando los compromisos futuros de gastos fijos y cuotas (sin considerar nuevos ingresos).
  - **+ Sumar Sueldo Mensual**: Simulación optimista sumando tus ingresos y restando únicamente fijos y cuotas.
  - **Ahorro Real (Con Gastos Teóricos)**: Simulación realista que suma tu sueldo, descuenta fijos y cuotas, y **descuenta la tendencia de tus gastos variables de vida** (calculada automáticamente como el promedio de los últimos 3 meses de gastos no fijos: supermercado, salidas, transporte, etc.).
- **Calculadora de Meta de Ahorro ("¿Cuánto tardaría en juntar X plata?")**:
  - Permite ingresar un monto objetivo (ej. \$3.000.000) y calcula al instante en cuántos meses alcanzarás la meta con tu ritmo de ahorro neto real y en qué mes exacto se logrará.

### 8. 💾 Copia de Seguridad y Restauración Integral (Backup JSON)
- **Exportación 100% completa**: Descarga en un archivo JSON seguro toda tu base de datos (categorías, subdivisiones, transacciones, gastos fijos, versiones, cuotas, pagos y configuraciones).
- **Restauración directa**: Sube tu backup JSON desde **Configuración > Copia de Seguridad y Restauración** para restablecer o migrar todos tus datos con validación de seguridad transaccional en SQLite.

### 9. 🤖 Bot de Telegram & Transcripción de Voz con Whisper.cpp
- **Carga remota de gastos desde el celular**: Envía mensajes de texto, fotos de comprobantes o notas de voz a tu bot de Telegram personal.
- **Transcripción de audio local y privada**: Motor Whisper.cpp con aceleración por GPU (Vulkan) y fallback automático a CPU.
- **Sincronización en vivo**: Los movimientos cargados por Telegram se reflejan al instante en la web mediante Server-Sent Events (SSE).
- **Guía de configuración de Whisper**: Ver [GUIA_WHISPER.md](GUIA_WHISPER.md) para instalar y configurar el motor en cualquier ruta de tu PC.

---

## ⚡ Instalación Inicial en 1 Clic (Nueva Máquina)

Si acabas de clonar o descargar este proyecto en una computadora nueva:

1. Haz **doble clic** sobre el archivo `instalar_todo.bat` (o `instalar_dependencias.bat`).
2. El instalador se encargará de todo en pantalla:
   - ✅ Detecta automáticamente si tienes **Node.js 22+**. (Si no lo tienes, te ayuda a instalarlo automáticamente con winget).
   - ✅ Descarga e instala todas las dependencias del backend y frontend.
   - ✅ Compila la aplicación web para producción (`client/dist`).
   - ✅ La base de datos local SQLite se inicializa automáticamente al arrancar.

---

## 💻 Cómo Ejecutar la Aplicación

### Opción A (Recomendada en Windows):
Haz doble clic en el archivo:
```bash
iniciar_app.bat
```
Esto compilará automáticamente los últimos cambios del frontend (`npm run build`), iniciará el servidor backend y abrirá tu navegador en [http://localhost:3001](http://localhost:3001).

### Opción B (Desde la terminal):
```powershell
npm start
```
Luego abre en tu navegador: [http://localhost:3001](http://localhost:3001).

### Opción C (Modo Desarrollo con Recarga en Vivo - HMR):
1. **Terminal 1 (Servidor API Express):**
   ```powershell
   npm run server
   ```
2. **Terminal 2 (Cliente Vite + React):**
   ```powershell
   npm run client
   ```
   Abre [http://localhost:5173](http://localhost:5173).

### Reinicio y datos de prueba para desarrollo:
Para reiniciar las tablas de Patrimonio, Inversiones y Estrategias con un escenario de prueba limpio y realista (cuentas, activos, cotizaciones FX y estrategias modelo):
```powershell
npm run db:seed-dev
```

---

## ⚙️ Configuración de Gemini Vision (IA)
1. Ve a la pestaña **Configuración** (ícono de tuerca en el encabezado).
2. Obtén una clave de API gratuita en [Google AI Studio](https://aistudio.google.com/app/apikey).
3. Pega tu API Key y haz clic en **Guardar Cambios**.
*(Si no dispones de una clave de inmediato, puedes usar la aplicación con carga manual y visualización completa de comprobantes sin límites).*

---

## 🔒 Privacidad y Base de Datos Local
- La base de datos es **SQLite local** (`data/finanzas.db`). Tus registros financieros **nunca** salen de tu computadora ni se alojan en servidores de terceros.
- Puedes generar y restaurar copias de seguridad en formato JSON en cualquier momento desde el panel de Configuración.

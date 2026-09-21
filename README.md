# Control Financiero Inteligente 💰📊

Una aplicación web completa, moderna y adaptable a dispositivos móviles para el seguimiento de gastos, ingresos, gastos fijos con versionado histórico por mes, control de gastos hormiga y extracción automática de comprobantes mediante Google Gemini Vision.

---

## Características Principales

### 1. 📌 Gastos Fijos con Versionado Histórico
- **Actualizaciones con vigencia mensual**: Si un servicio o alquiler aumenta (ej: de $200.000 a $250.000 a partir de Octubre), el nuevo valor **solo afecta a partir del mes seleccionado**.
- **Preservación histórica**: Los meses anteriores (Enero a Septiembre) conservan intacto su monto original, garantizando balances y estadísticas históricas 100% exactas.
- **Control de Pago Mensual**: Botón rápido para marcar como abonado o pendiente en el mes en curso.

### 2. 🏷️ Subdivisiones Flexibles de Ingresos y Gastos
- **Ingresos**: Subdivisiones por defecto como *Sueldo Neto*, *Ganancia Irregular (Freelance, Comisiones)*, *Inversiones (Rendimientos billeteras)* y *Otros*.
- **Gastos**: Categorías completas (*Vivienda*, *Alimentación*, *Transporte*, *Salud*, *Ocio*, *Gastos Hormiga*, etc.).
- **Creación en tiempo real**: Crea nuevas subdivisiones personalizadas (ej. *Clases particulares*, *Venta de usados*, *Monotributo*) desde la pantalla de categorías o directamente dentro del selector al cargar un movimiento.

### 3. 🐜 Radar y Carga Rápida de "Gastos Hormiga"
- **Registro Exprés**: Botones de un solo toque con montos típicos ($1.000, $2.000, $5.000) y etiquetas frecuentes (☕ Café, 🍫 Kiosco, 🪙 Propina, 🥐 Panadería).
- **Métricas de impacto**:
  - Gasto acumulado en micro-compras este mes.
  - Promedio diario en gastos al paso.
  - Proyección estimada a fin de mes.
  - Porcentaje del total de tus gastos que representa esta fuga silenciosa.

### 4. 📸 Extracción Inteligente con IA (Gemini Vision)
- **Sube o pega (<kbd>Ctrl</kbd> + <kbd>V</kbd>)**: Capturas de pantalla de billeteras virtuales (*Mercado Pago*, *Ualá*, *Lemon*, *Modo*, bancos) o facturas/tickets comerciales (*AFIP*, *Coto*, *Carrefour*, etc.).
- **Detección Automática**:
  - Monto exacto.
  - Fecha y hora.
  - Comercio, destinatario o concepto.
  - Billetera o medio de pago.
  - Categoría y subdivisión sugerida.
  - Clasificación automática si califica como gasto hormiga.
- **Validación Lado a Lado**: Visualiza la imagen original al lado de los campos detectados para verificar y confirmar con 1 solo clic.

### 5. 📊 Dashboard y Estadísticas
- Tarjetas de resumen: Ingresos totales, Gastos totales, Saldo neto, Tasa de ahorro (%) y Gastos fijos pendientes.
- Gráfico circular de distribución de gastos por categoría.
- Gráfico de barras de ingresos desglosados por subdivisión.
- Gráfico de área con la evolución histórica de los últimos 6 meses.
- Historial completo de transacciones con buscador en vivo, filtros y exportación a CSV.

---

## Cómo Ejecutar la Aplicación

### Opción A (La más rápida en Windows):
Haz doble clic en el archivo:
```bash
iniciar_app.bat
```
Esto abrirá automáticamente tu navegador en `http://localhost:3001` con el servidor listo.

### Opción B (Desde la terminal):
```powershell
npm start
```
Luego abre en tu navegador: [http://localhost:3001](http://localhost:3001)

### Opción C (Modo Desarrollo con Recarga en Vivo):
1. Terminal 1 (Servidor API):
   ```powershell
   npm run server
   ```
2. Terminal 2 (Cliente Vite):
   ```powershell
   npm run client
   ```
   Abre [http://localhost:5173](http://localhost:5173).

---

## Configuración de Gemini Vision (IA)
1. Ve a la pestaña **Configuración** en la app (o en el modal de escaneo).
2. Obtén una clave de API gratuita en [Google AI Studio](https://aistudio.google.com/app/apikey).
3. Pega la clave y haz clic en **Guardar Cambios**.
*(Si aún no configuras tu clave, puedes utilizar la app con carga manual y vista previa de comprobantes sin restricciones).*

---

## Base de Datos y Privacidad
- La base de datos es **SQLite local** (`data/finanzas.db`). Tus datos nunca salen de tu computadora.
- Puedes descargar una copia de seguridad completa en formato JSON en cualquier momento desde **Configuración > Exportar Base de Datos**.

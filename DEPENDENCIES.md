# 📦 Manifiesto de Dependencias y Guía de Entorno
**Proyecto:** Control Financiero Inteligente (AntiGravity)  
**Versión:** 1.0.0  
**Arquitectura:** Monorepo con npm Workspaces (Backend Node.js + Frontend React Vite)

---

## ⚡ Instalación en un Solo Paso

Gracias a la configuración de **npm Workspaces** y el hook automático `postinstall`:
1. Descarga e instala todas las dependencias del backend.
2. Descarga e instala todas las dependencias del frontend (`client/`).
3. **Compila automáticamente el frontend en producción (`client/dist`)**.

Basta con ejecutar un único comando en la raíz del proyecto:

```bash
npm install
```

> **Nota para Windows PowerShell:**  
> Si tu sistema tiene políticas restrictivas para scripts `.ps1`, ejecuta:
> ```powershell
> npm.cmd install
> ```

Al finalizar ese único comando, el proyecto ya está 100% listo para ejecutarse con `iniciar_app.bat` o `npm start`.

---

## ⚙️ Requisitos Previos del Sistema

| Requisito | Versión Mínima | Motivo / Justificación |
| :--- | :---: | :--- |
| **Node.js** | `>= 22.5.0` | **Crítico:** El backend utiliza el motor SQLite sincrónico nativo de Node (`import { DatabaseSync } from 'node:sqlite'`), el cual fue incorporado de forma nativa a partir de Node.js v22.5.0. No requiere compilar módulos en C++ como `node-gyp` o `better-sqlite3`. |
| **npm** | `>= 10.0.0` | Soporte nativo para npm workspaces y resolución atómica de dependencias. |

---

## 🖥️ Dependencias del Backend (`server/`)

Ubicadas en el `package.json` raíz:

| Paquete | Versión Validada | Tipo | Propósito en el Proyecto |
| :--- | :---: | :---: | :--- |
| **`express`** | `^4.21.2` | Producción | Framework de servidor HTTP y gestión de rutas de la API REST (`/api/*`). |
| **`cors`** | `^2.8.5` | Producción | Middleware para habilitar el intercambio de recursos de origen cruzado entre Vite y Express. |
| **`dotenv`** | `^16.4.7` | Producción | Carga automática de variables de entorno desde el archivo `.env`. |
| **`multer`** | `^1.4.5-lts.1` | Producción | Procesamiento y almacenamiento en disco de archivos de comprobantes subidos (`multipart/form-data`). |
| **`@google/genai`** | `^2.3.0` | Producción | SDK oficial de Google para comunicarse con la API de Gemini (modelos de visión para escaneo OCR de tickets y facturas). |
| **`big.js`** | `^7.0.1` | Producción | Aritmética decimal exacta para cantidades de activos, hasta 12 decimales. |
| **`node:sqlite`** | *Nativo* | Runtime | Base de datos SQLite embebida de alto rendimiento (`DatabaseSync`). |
| **`concurrently`** | `^9.1.2` | Desarrollo | Permite ejecutar simultáneamente el servidor backend y el servidor de desarrollo Vite con un solo comando. |

---

## 🎙️ Dependencias de Inteligencia Artificial Local (Audio & Notas de Voz)

Ubicadas en `C:\whisper`:

| Componente | Ruta por Defecto | Tipo | Propósito en el Proyecto |
| :--- | :---: | :---: | :--- |
| **`FFmpeg`** | `winget install Gyan.FFmpeg` | Herramienta CLI / Sistema | Decodificación y conversión de notas de voz de Telegram (`.oga`/`.ogg`/`.opus`) a formato WAV compatible con Whisper. |
| **`whisper.cpp`** | `C:\whisper\whisper-cli.exe` | Binario nativo (Vulkan x64 / CPU) | Motor de transcripción local acelerado por GPU para notas de voz de Telegram y audios. |
| **Modelo `ggml-small.bin`** | `C:\whisper\models\ggml-small.bin` | Modelo IA (~465 MB) | Modelo ligero optimizado para transcripción precisa en español sin conexión a internet. |

---

## 🎨 Dependencias del Frontend (`client/`)

Ubicadas en `client/package.json`:

| Paquete | Versión Validada | Tipo | Propósito en el Proyecto |
| :--- | :---: | :---: | :--- |
| **`react`** | `^19.2.8` | Producción | Biblioteca principal para construcción de interfaces basada en componentes (React 19). |
| **`react-dom`** | `^19.2.8` | Producción | Renderizador de React para el navegador. |
| **`lucide-react`** | `^1.47.0` | Producción | Colección completa de íconos vectoriales SVG limpios y consistentes. |
| **`recharts`** | `^3.10.1` | Producción | Biblioteca de gráficos interactivos (Sunburst concéntrico, Donut, Barras de ingresos y Flujo de caja). |
| **`tailwindcss`** | `^4.3.3` | Producción | Framework de CSS utilitario moderno (Tailwind CSS v4). |
| **`@tailwindcss/vite`** | `^4.3.3` | Producción | Plugin oficial de compilación de Tailwind v4 integrado directamente en Vite. |
| **`canvas-confetti`** | `^1.9.4` | Producción | Animaciones de partículas para celebración visual al alcanzar metas de ahorro o liquidar deudas. |
| **`vite`** | `^8.3.0` | Desarrollo | Entorno de desarrollo ultrarrápido con Hot Module Replacement (HMR) y empaquetador para producción. |
| **`@vitejs/plugin-react`** | `^6.1.1` | Desarrollo | Soporte para Fast Refresh y JSX en Vite. |
| **`oxlint`** | `^1.81.0` | Desarrollo | Linter de código JavaScript/React ultrarrápido basado en Rust. |
| **`@types/react`** | `^19.2.18` | Desarrollo | Definiciones de tipos para autocompletado y tipado de React. |
| **`@types/react-dom`** | `^19.2.7` | Desarrollo | Definiciones de tipos para el DOM de React. |

---

## 🚀 Comandos del Proyecto

Una vez ejecutado `npm install`, dispones de los siguientes scripts en la raíz del proyecto:

| Comando | Descripción |
| :--- | :--- |
| **`npm run dev`** | Inicia tanto el backend (`localhost:3001`) como el frontend (`localhost:5173`) en simultáneo con colores diferenciados. |
| **`npm run build`** | Compila la aplicación cliente en `client/dist` para ser servida directamente por Express. |
| **`npm run server`** | Inicia únicamente el servidor backend en `http://localhost:3001`. |
| **`npm run client`** | Inicia únicamente el servidor de desarrollo de Vite en `http://localhost:5173`. |
| **`npm start`** | Inicia el servidor Node.js en modo producción. |

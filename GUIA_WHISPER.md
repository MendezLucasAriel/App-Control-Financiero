# 🎙️ Guía de Instalación y Configuración de Whisper.cpp (Notas de Voz Locales)

Esta guía explica paso a paso cómo descargar, configurar y dejar 100% funcional el motor de transcripción local **Whisper.cpp** en cualquier computadora con Windows, **sin importar en qué carpeta o disco elijas guardarlo**.

---

## 💡 ¿Por qué es local?
- **100% Privado y Seguro:** Tus audios y notas de voz se transcriben en tu propia máquina. Nada sale a servidores externos ni a APIs de terceros.
- **Sin Costo ni Límites:** No requiere claves de pago ni suscripciones.
- **Ultra Rápido con GPU:** Si tenés tarjeta de video (AMD Radeon, NVIDIA GeForce o Intel Arc), transcribe notas de voz en menos de 1 segundo mediante **Vulkan**. Si no tenés placa de video, funciona fluidamente en CPU con multihilo.

---

## 📋 Requisitos Previos

### 1. Instalar FFmpeg (Obligatorio)
Telegram envía las notas de voz en formato de audio comprimido (`.oga` / Opus). Para convertirlas a audio entendible por Whisper, la PC necesita tener **FFmpeg** instalado.

Abrí una terminal de **PowerShell** y ejecutá:
```powershell
winget install Gyan.FFmpeg
```
*(Luego de instalarlo, cerrá y volvé a abrir la terminal para que reconozca el comando).*

Para verificar que esté instalado:
```powershell
ffmpeg -version
```

---

## 🚀 Método 1: Instalación Rápida con Comandos (Recomendado)

Podés instalar Whisper y el modelo en **la carpeta que vos quieras** (por ejemplo `C:\whisper`, `D:\Herramientas\whisper`, etc.).

Abrí **PowerShell** y copiá el siguiente bloque (podés cambiar el valor de `$CARPETA_DESTINO` si querés ponerlo en otro disco o ruta):

```powershell
# 1. Definí dónde querés guardarlo (podés cambiar esta ruta por la que gustes)
$CARPETA_DESTINO = "C:\whisper"

Write-Host "Creando directorio en $CARPETA_DESTINO..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "$CARPETA_DESTINO\models" | Out-Null

# 2. Descargar whisper.cpp con soporte Vulkan (GPU AMD / NVIDIA / Intel y fallback CPU)
Write-Host "Descargando binarios de Whisper.cpp (Vulkan x64)..." -ForegroundColor Cyan
$zipUrl = "https://github.com/ggerganov/whisper.cpp/releases/download/v1.7.4/whisper-bin-vulkan-x64.zip"
$zipPath = "$CARPETA_DESTINO\whisper.zip"
Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath

Write-Host "Descomprimiendo archivos..." -ForegroundColor Cyan
Expand-Archive -Path $zipPath -DestinationPath $CARPETA_DESTINO -Force
Remove-Item $zipPath -Force

# 3. Descargar el modelo ggml-medium.bin (~1.46 GB, óptimo para español y números)
Write-Host "Descargando modelo 'ggml-medium.bin' (~1.46 GB, puede demorar unos minutos)..." -ForegroundColor Cyan
$modelUrl = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin"
$modelPath = "$CARPETA_DESTINO\models\ggml-medium.bin"
Invoke-WebRequest -Uri $modelUrl -OutFile $modelPath

Write-Host "`n¡DESCARGA COMPLETADA CON ÉXITO!" -ForegroundColor Green
Write-Host "Tus rutas para la aplicación son:" -ForegroundColor Yellow
Write-Host "Ejecutable : $CARPETA_DESTINO\whisper-cli.exe" -ForegroundColor White
Write-Host "Modelo     : $CARPETA_DESTINO\models\ggml-medium.bin" -ForegroundColor White
```

---

## 🛠️ Método 2: Instalación Manual Paso a Paso

Si preferís descargar los archivos manualmente con tu navegador:

1. **Creá una carpeta** en tu computadora donde quieras alojar el motor. Por ejemplo:
   - `C:\whisper`
   - O en tu disco secundario: `D:\Programas\whisper`
2. **Descargá el ejecutable de Whisper:**
   - Entrá a los Releases oficiales de GitHub: [whisper.cpp Releases](https://github.com/ggerganov/whisper.cpp/releases)
   - Buscá el archivo `.zip` según tu computadora:
     - **Si tenés placa de video (Cualquiera: AMD Radeon, NVIDIA o Intel):** descargá `whisper-bin-vulkan-x64.zip` (Recomendado).
     - **Si tu PC no tiene placa de video:** descargá `whisper-bin-x64.zip`.
   - Descomprimí el contenido dentro de la carpeta que creaste (debe quedar el archivo `whisper-cli.exe`).
3. **Descargá el Modelo de Inteligencia Artificial:**
   - Dentro de tu carpeta creá una subcarpeta llamada `models`.
   - Descargá el archivo de modelo haciendo clic en el enlace:
     - 🌟 **Recomendado (Mejor precisión en español y modismos argentinos):**  
       [Descargar ggml-medium.bin (1.46 GB)](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin)
     - ⚡ **Opción liviana (Para computadoras más lentas o notebooks básicas):**  
       [Descargar ggml-small.bin (465 MB)](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin)
   - Guardá el archivo `.bin` descargado dentro de la subcarpeta `models`.

---

## ⚙️ Cómo Conectarlo con la Aplicación Web

Una vez que tengas los archivos en tu carpeta (sea cual sea el path que elegiste):

1. **Abrí la aplicación** en el navegador (`http://localhost:5173` o ejecutá `iniciar_app.bat`).
2. Hacé clic en el ícono de **Ajustes** (el engranaje arriba a la derecha).
3. Hacé scroll hasta la sección **"Notas de Voz & Whisper (GPU/CPU Local)"**.
4. Completá los campos con las rutas exactas donde guardaste los archivos:
   - **Ruta a whisper-cli.exe:**  
     Ejemplo: `C:\whisper\whisper-cli.exe` (o donde lo hayas descomprimido).
   - **Ruta al modelo (.bin):**  
     Ejemplo: `C:\whisper\models\ggml-medium.bin`.
   - **Modo de Aceleración:**  
     - `Auto (GPU preferida con fallback a CPU)`: El sistema detecta tu placa de video sola. Si falla, usa CPU sin trabarse.
     - `GPU dedicada (Vulkan)`: Fuerza el uso de tu placa de video.
     - `CPU únicamente`: Para computadoras sin GPU dedicada.
5. Hacé clic en el botón **"🔍 Diagnosticar Hardware y Detectar GPU"**:
   - Deberías ver:
     - `FFmpeg disponible: Sí` (en verde).
     - `whisper-cli encontrado: Sí`.
     - `Modelo encontrado: Sí (~1460 MB)`.
     - `Dispositivos GPU detectados`: El nombre de tu placa de video (ej. *AMD Radeon RX 470*, *NVIDIA GeForce RTX 3060*, etc.).
6. Hacé clic en **"Guardar Configuración"**.

---

## 📱 ¿Cómo se usa desde Telegram?

¡Listo! Ya no necesitás configurar nada más. Cuando le envíes cualquier nota de voz a tu bot de Telegram:
1. El bot descargará el audio.
2. Whisper lo transcribirá automáticamente en tu PC en ~1 segundo usando la ruta que configuraste.
3. El sistema reconocerá el gasto, categoría y medio de pago y te responderá con el recibo detallado y botones interactivos.

---

## ❓ Preguntas Frecuentes y Solución de Problemas

### 1. El diagnóstico dice "FFmpeg no disponible"
- Asegurate de haber corrido `winget install Gyan.FFmpeg`.
- Reiniciá la aplicación (`iniciar_app.bat`) para que tome las nuevas variables de entorno de Windows.

### 2. ¿Puedo mover la carpeta de Whisper en el futuro?
- Sí. Si la movés a otro disco o carpeta, simplemente volvé a entrar a **Ajustes** en la app, actualizá las dos rutas de texto con la nueva ubicación y guardá los cambios.

### 3. ¿Qué pasa si no tengo placa de video?
- En el selector de aceleración elegí **"CPU únicamente"**. Whisper funcionará perfectamente utilizando los núcleos de tu procesador (demora apenas unos segundos más).

### 4. ¿Qué modelo es mejor?
- **`ggml-medium.bin`:** Es el que recomendamos fuertemente. Reconoce perfectamente números hablados en castellano rioplatense (*"doce mil"*, *"veinticinco lucas"*, *"pago en efectivo"*).
- **`ggml-small.bin`:** Es útil si tenés poco espacio en disco o una PC muy antigua.

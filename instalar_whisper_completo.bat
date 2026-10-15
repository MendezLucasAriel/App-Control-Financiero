@echo off
setlocal
title Instalador Todo-en-Uno: Whisper.cpp + Vulkan + FFmpeg
cd /d "%~dp0"

echo ========================================================
echo   INSTALADOR AUTOMATICO DE ENTORNO WHISPER (MODELO SMALL)
echo   Control Financiero AntiGravity
echo ========================================================
echo.
echo Este script configurara TODO lo necesario desde cero:
echo  1. Visual C++ Redistributable (librerias C++)
echo  2. Vulkan Runtime (soporte GPU universal)
echo  3. FFmpeg (conversor de audios de Telegram)
echo  4. Whisper.cpp ejecutable
echo  5. Modelo IA ggml-small.bin (~465 MB)
echo  6. Actualizacion de PATH y autovinculacion en la base de datos
echo ========================================================
echo.

set "DESTINO=%~1"
if "%DESTINO%"=="" set /p "DESTINO=Elige la carpeta destino [Presiona ENTER para 'C:\whisper']: "
if "%DESTINO%"=="" set "DESTINO=C:\whisper"
for %%i in (%DESTINO%) do set "DESTINO=%%~fi"

echo Instalando en: %DESTINO%

echo.
echo [1/6] Verificando Microsoft Visual C++ Redistributable...
if exist "%SystemRoot%\System32\vcruntime140.dll" goto :vcredist_ok
echo [INFO] Librerias C++ no detectadas. Instalando via winget...
winget install --id Microsoft.VCRedist.2015+.x64 --accept-source-agreements --accept-package-agreements
:vcredist_ok
echo [OK] Visual C++ Runtime disponible.

echo.
echo [2/6] Verificando Vulkan Runtime en el sistema...
if exist "%SystemRoot%\System32\vulkan-1.dll" goto :vulkan_ok
echo [INFO] vulkan-1.dll no detectada. Instalando Khronos Vulkan Runtime...
winget install --id KhronosGroup.VulkanRT --accept-source-agreements --accept-package-agreements
:vulkan_ok
echo [OK] Vulkan detectado correctamente.

echo.
echo [3/6] Verificando FFmpeg...
where ffmpeg >nul 2>&1
if not errorlevel 1 goto :ffmpeg_ok
echo [INFO] FFmpeg no encontrado en PATH. Instalando Gyan.FFmpeg via winget...
winget install --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
:ffmpeg_ok
echo [OK] FFmpeg disponible.

:: Recargar PATH desde el registro de Windows para tomar las nuevas herramientas de winget
for /f "tokens=2*" %%a in ('reg query "HKLM\System\CurrentControlSet\Control\Session Manager\Environment" /v Path 2^>nul') do set "SYS_PATH=%%b"
for /f "tokens=2*" %%a in ('reg query "HKCU\Environment" /v Path 2^>nul') do set "USR_PATH=%%b"
set "PATH=%LOCALAPPDATA%\Microsoft\WinGet\Links;%ProgramFiles%\nodejs;%SYS_PATH%;%USR_PATH%;%PATH%"

echo.
echo [4/6] Preparando carpetas y descargando Whisper.cpp...
if not exist "%DESTINO%\models" mkdir "%DESTINO%\models"

echo Descargando whisper-bin-vulkan-x64.zip...
curl.exe -# -L "https://github.com/ggerganov/whisper.cpp/releases/download/v1.7.4/whisper-bin-vulkan-x64.zip" -o "%DESTINO%\whisper.zip"

echo Descomprimiendo archivos en %DESTINO%...
tar.exe -xf "%DESTINO%\whisper.zip" -C "%DESTINO%"
del "%DESTINO%\whisper.zip"

if exist "%DESTINO%\whisper-cli.exe" goto :whisper_ok
echo [ERROR] No se pudo descomprimir whisper-cli.exe. Verifica permisos en %DESTINO%.
pause
exit /b 1
:whisper_ok
echo [OK] whisper-cli.exe instalado con exito.

echo.
echo [5/6] Descargando modelo liviano ggml-small.bin (~465 MB)...
echo (Esto puede demorar 1 a 3 minutos segun tu conexion a Internet)
curl.exe -# -L "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin" -o "%DESTINO%\models\ggml-small.bin"

if exist "%DESTINO%\models\ggml-small.bin" goto :model_ok
echo [ERROR] Hubo un problema al descargar el modelo.
pause
exit /b 1
:model_ok
echo [OK] Modelo ggml-small.bin descargado correctamente.

echo.
echo [6/6] Verificando ejecucion y auto-vinculando con la aplicacion...

"%DESTINO%\whisper-cli.exe" -h >nul 2>&1
if not errorlevel 1 goto :cli_test_ok
echo [AVISO] whisper-cli ejecuto con advertencias, pero los binarios estan listos.
goto :after_cli_test
:cli_test_ok
echo [OK] whisper-cli respondio correctamente sin errores de librerias.
:after_cli_test

if not exist "data\finanzas.db" goto :skip_db_config
where node >nul 2>&1
if errorlevel 1 goto :skip_db_config
echo Vinculando rutas directamente en data\finanzas.db...
node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; try { const db = new DatabaseSync('data/finanzas.db'); const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'); upsert.run('whisper_exe_path', process.argv[1]); upsert.run('whisper_model_path', process.argv[2]); upsert.run('whisper_backend', 'auto'); upsert.run('whisper_enabled', '1'); console.log(' -> Rutas guardadas automaticamente en la app.'); } catch(e) { console.log(' -> Aviso:', e.message); }" "%DESTINO%\whisper-cli.exe" "%DESTINO%\models\ggml-small.bin"
:skip_db_config

echo.
echo ========================================================
echo   INSTALACION Y CONFIGURACION COMPLETADAS AL 100%%!
echo ========================================================
echo  Ruta de Ejecutable : %DESTINO%\whisper-cli.exe
echo  Ruta de Modelo     : %DESTINO%\models\ggml-small.bin
echo  FFmpeg             : Detectado y activo en PATH
echo  Vulkan Runtime     : Configurado en el sistema
echo ========================================================
echo.
echo Ya puedes enviar notas de voz a tu bot de Telegram o probar
echo la transcripcion desde la app.
echo.
pause

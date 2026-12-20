@echo off
setlocal
title Instalador - Control Financiero AntiGravity

cd /d "%~dp0"

echo ========================================================
echo   INSTALADOR - CONTROL FINANCIERO ANTIGRAVITY
echo ========================================================
echo.

set "PATH=%ProgramFiles%\nodejs;%ProgramFiles(x86)%\nodejs;%LOCALAPPDATA%\Programs\node;%APPDATA%\npm;C:\Program Files\nodejs;%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"

set "NODE_OK=0"
where node >nul 2>&1
if errorlevel 1 goto :check_node_done

for /f "tokens=1 delims=." %%a in ('node -v 2^>nul') do (
    set "NODE_VER=%%a"
)
set "NODE_VER=%NODE_VER:v=%"
if %NODE_VER% GEQ 22 set "NODE_OK=1"

:check_node_done
if "%NODE_OK%"=="1" goto :node_ready

echo [1/4] Node.js no detectado o su version es menor a 22.
echo       Se requiere Node.js 22 o superior para el soporte de SQLite nativo.
echo.
echo       Intentando instalar Node.js con winget...
echo.
winget install --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
if errorlevel 1 (
    winget install --id OpenJS.NodeJS --accept-source-agreements --accept-package-agreements
)

set "PATH=%ProgramFiles%\nodejs;%ProgramFiles(x86)%\nodejs;%LOCALAPPDATA%\Programs\node;%APPDATA%\npm;C:\Program Files\nodejs;%PATH%"

where node >nul 2>&1
if errorlevel 1 goto :node_fail

set "NODE_OK=0"
for /f "tokens=1 delims=." %%a in ('node -v 2^>nul') do (
    set "NODE_VER=%%a"
)
set "NODE_VER=%NODE_VER:v=%"
if %NODE_VER% GEQ 22 set "NODE_OK=1"
if not "%NODE_OK%"=="1" goto :node_fail
goto :node_ready

:node_fail
echo.
echo ========================================================
echo   [AVISO] No se pudo instalar Node.js 22+ automaticamente.
echo   Por favor instala Node.js 22 manualmente desde:
echo   https://nodejs.org
echo   Una vez instalado, vuelve a ejecutar este instalador.
echo ========================================================
echo.
pause
exit /b 1

:node_ready
echo [1/4] Node.js detectado correctamente:
node -v
echo.

:: Limpieza preventiva de modulos en client para asegurar workspaces limpio
if exist "client\node_modules" (
    echo Limpiando modulos residuales de client para evitar conflictos de workspaces...
    rmdir /s /q "client\node_modules" >nul 2>&1
)

echo ========================================================
echo   [2/4] Instalando dependencias del proyecto (npm install)...
echo ========================================================
echo       (Esto puede demorar unos momentos segun tu conexion)
echo.

call npm.cmd install
if errorlevel 1 goto :npm_install_fail

echo.
echo Verificando vulnerabilidades y aplicando correcciones (npm audit fix)...
call npm.cmd audit fix
powershell -NoProfile -Command "((Get-FileHash 'package.json', 'client/package.json' -Algorithm MD5 | Select-Object -ExpandProperty Hash) -join '') | Set-Content 'node_modules\.deps_hash'" >nul 2>&1

echo.
echo ========================================================
echo   [3/4] Verificando motor de voz Whisper.cpp y FFmpeg...
echo ========================================================
echo       (Requeridos para transcripcion de audios y notas de voz)
echo.

if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe" (
    set "PATH=%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"
)
where ffmpeg >nul 2>&1
if errorlevel 1 (
    for /f "delims=" %%i in ('powershell -NoProfile -Command "$f = Get-ChildItem -Path \"$env:LOCALAPPDATA\Microsoft\WinGet\" -Filter \"ffmpeg.exe\" -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1; if ($f) { $f.DirectoryName }"' ) do (
        set "PATH=%%i;%PATH%"
    )
)
where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo [FFmpeg] No detectado. Intentando instalar Gyan.FFmpeg con winget...
    winget install --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
    for /f "delims=" %%i in ('powershell -NoProfile -Command "$f = Get-ChildItem -Path \"$env:LOCALAPPDATA\Microsoft\WinGet\" -Filter \"ffmpeg.exe\" -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1; if ($f) { $f.DirectoryName }"' ) do (
        set "PATH=%%i;%PATH%"
    )
)

where ffmpeg >nul 2>&1
if not errorlevel 1 (
    echo [FFmpeg] Detectado correctamente.
) else (
    echo [AVISO] FFmpeg instalado. Reinicia la shell para refrescar el PATH del sistema.
)
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "$DESTINO = 'C:\whisper'; try { if (-not (Test-Path ($DESTINO + '\models'))) { New-Item -ItemType Directory -Force -Path ($DESTINO + '\models') | Out-Null }; if (-not (Test-Path ($DESTINO + '\whisper-cli.exe')) -and -not (Test-Path ($DESTINO + '\main.exe'))) { Write-Host 'Descargando Whisper.cpp (x64)...' -ForegroundColor Cyan; $zip = $DESTINO + '\whisper.zip'; Invoke-WebRequest -Uri 'https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip' -OutFile $zip; Write-Host 'Descomprimiendo archivos...' -ForegroundColor Cyan; Expand-Archive -Path $zip -DestinationPath $DESTINO -Force; Remove-Item $zip -Force; $cli = Get-ChildItem -Path $DESTINO -Filter 'whisper-cli.exe' -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1; if ($cli -and $cli.DirectoryName -ne $DESTINO) { Copy-Item $cli.FullName -Destination $DESTINO -Force }; $main = Get-ChildItem -Path $DESTINO -Filter 'main.exe' -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1; if ($main -and -not (Test-Path ($DESTINO + '\whisper-cli.exe'))) { Copy-Item $main.FullName -Destination ($DESTINO + '\whisper-cli.exe') -Force }; Get-ChildItem -Path $DESTINO -Filter '*.dll' -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { if ($_.DirectoryName -ne $DESTINO) { Copy-Item $_.FullName -Destination $DESTINO -Force } }; Write-Host 'Whisper.cpp instalado correctamente.' -ForegroundColor Green } else { Write-Host 'Whisper.cpp ya se encuentra instalado.' -ForegroundColor Green }; if (-not (Test-Path ($DESTINO + '\models\ggml-small.bin')) -and -not (Test-Path ($DESTINO + '\models\ggml-medium.bin'))) { Write-Host 'Descargando modelo ggml-small.bin (~465 MB)...' -ForegroundColor Cyan; Invoke-WebRequest -Uri 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin' -OutFile ($DESTINO + '\models\ggml-small.bin'); Write-Host 'Modelo ggml-small.bin descargado correctamente.' -ForegroundColor Green } else { Write-Host 'Modelo Whisper ya se encuentra descargado.' -ForegroundColor Green }; Write-Host 'Whisper y el modelo quedaron listos en C:\whisper' -ForegroundColor Green } catch { Write-Host '[AVISO] No se pudo completar la instalacion automatica de Whisper:' $_.Exception.Message -ForegroundColor Yellow; Write-Host 'Podes instalarlo luego manualmente siguiendo GUIA_WHISPER.md' -ForegroundColor Yellow }"

if exist "data\finanzas.db" (
    where node >nul 2>&1
    if not errorlevel 1 (
        node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; try { const db = new DatabaseSync('data/finanzas.db'); const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'); upsert.run('whisper_exe_path', 'C:\\whisper\\whisper-cli.exe'); upsert.run('whisper_model_path', 'C:\\whisper\\models\\ggml-small.bin'); upsert.run('whisper_backend', 'auto'); upsert.run('whisper_enabled', '1'); } catch(_) {}" >nul 2>&1
    )
)

echo.
echo ========================================================
echo   [4/4] Compilando aplicacion web para produccion...
echo ========================================================
echo.

call npm.cmd run build
if errorlevel 1 goto :build_fail

echo.
echo ========================================================
echo   INSTALACION COMPLETADA AL 100%% CON EXITO!
echo ========================================================
echo.
echo   Todo el entorno quedo listo para usarse.
echo   En el futuro, para abrir la aplicacion solo haz doble clic en:
echo   iniciar_app.bat
echo ========================================================
echo.

set /p launch="Deseas iniciar la aplicacion ahora mismo? (S/N) [S]: "
if "%launch%"=="" set "launch=S"
if /i "%launch%"=="S" (
    echo.
    echo ========================================================
    echo   Iniciando aplicacion...
    echo ========================================================
    echo.
    call "%~dp0iniciar_app.bat"
    exit /b 0
) else (
    echo.
    echo Presiona cualquier tecla para salir...
    pause >nul
    exit /b 0
)

:npm_install_fail
echo.
echo ========================================================
echo   [ERROR] Hubo un problema al instalar dependencias con npm.
echo ========================================================
echo Revisa el mensaje de error de arriba para mas detalles.
echo.
pause
exit /b 1

:build_fail
echo.
echo ========================================================
echo   [ERROR] Hubo un problema al compilar el frontend.
echo ========================================================
echo Revisa el mensaje de error de arriba para mas detalles.
echo.
pause
exit /b 1

@echo off
setlocal
title Instalador - Control Financiero AntiGravity

cd /d "%~dp0"

echo ========================================================
echo   INSTALADOR - CONTROL FINANCIERO ANTIGRAVITY
echo ========================================================
echo.

set "PATH=%ProgramFiles%\nodejs;%ProgramFiles(x86)%\nodejs;%LOCALAPPDATA%\Programs\node;%APPDATA%\npm;%PATH%"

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

echo [1/2] Node.js no detectado o su version es menor a 22.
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
goto :node_ready

:node_fail
echo.
echo ========================================================
echo   [AVISO] No se pudo instalar Node.js automaticamente.
echo   Por favor instala Node.js 22 manualmente desde:
echo   https://nodejs.org
echo   Una vez instalado, vuelve a ejecutar este instalador.
echo ========================================================
echo.
pause
exit /b 1

:node_ready
echo [1/2] Node.js detectado correctamente:
node -v
echo.

echo ========================================================
echo   [2/2] Instalando dependencias...
echo ========================================================
echo       (Esto puede demorar un momento segun tu conexion)
echo.

call npm.cmd install
if errorlevel 1 goto :npm_fail

echo.
echo Compilando frontend para produccion (npm run build)...
call npm.cmd run build
if errorlevel 1 goto :npm_fail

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

set /p launch="Deseas iniciar la aplicacion ahora mismo? (S/N): "
if /i "%launch%"=="S" (
    echo Iniciando aplicacion...
    start "" "%~dp0iniciar_app.bat"
) else (
    echo.
    echo Presiona cualquier tecla para salir...
    pause >nul
)
exit /b 0

:npm_fail
echo.
echo ========================================================
echo   [ERROR] Hubo un problema al ejecutar npm install.
echo ========================================================
echo Revisa el mensaje de error de arriba para mas detalles.
echo.
pause
exit /b 1

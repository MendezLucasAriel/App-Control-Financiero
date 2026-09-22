@echo off
setlocal enabledelayedexpansion
title Instalador Automatico - Control Financiero AntiGravity

:: Asegurar que siempre corra en el directorio donde esta este archivo .bat
cd /d "%~dp0"

echo ========================================================
echo   INSTALADOR AUTOMATICO - CONTROL FINANCIERO ANTIGRAVITY
echo ========================================================
echo.

:: 1. Comprobar permisos de Administrador y auto-elevar si es necesario
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [1/3] Solicitando permisos de administrador de Windows...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process cmd -ArgumentList '/c,cd /d,\"%~dp0\",&&,\"%~nx0\"' -Verb RunAs"
    exit /b
)

echo [1/3] Permisos de administrador verificados correctamente.
echo.

:: 2. Verificar si Node.js ya esta instalado
set "NODE_OK=0"
set "PATH=C:\Program Files\nodejs;%PATH%"

where node >nul 2>&1
if %errorlevel% equ 0 (
    for /f "tokens=1 delims=." %%a in ('node -v 2^>nul') do (
        set "NODE_VER_RAW=%%a"
        set "NODE_MAJOR=!NODE_VER_RAW:v=!"
        if !NODE_MAJOR! geq 22 (
            set "NODE_OK=1"
        )
    )
)

if "!NODE_OK!"=="1" (
    echo [2/3] Node.js ya se encuentra instalado y actualizado:
    node -v
) else (
    echo [2/3] Node.js no detectado o version menor a 22. Instalando Node.js 22...
    echo       Intentando instalar via Windows Package Manager (winget)...
    
    winget install --id OpenJS.NodeJS -v ">=22.0.0" --silent --accept-source-agreements --accept-package-agreements
    
    if !errorlevel! neq 0 (
        echo       Winget no disponible o con errores. Descargando instalador oficial directamente desde nodejs.org...
        powershell -NoProfile -ExecutionPolicy Bypass -Command "$msi = [System.IO.Path]::Combine($env:TEMP, 'node22_setup.msi'); Write-Host 'Descargando Node.js v22 (LTS/Current)...'; Invoke-WebRequest -Uri 'https://nodejs.org/dist/v22.14.0/node-v22.14.0-x64.msi' -OutFile $msi; Write-Host 'Instalando en segundo plano...'; Start-Process msiexec.exe -ArgumentList \"/i `\"$msi`\" /qn /norestart\" -Wait; Remove-Item $msi -ErrorAction SilentlyContinue"
    )
    
    set "PATH=C:\Program Files\nodejs;%PATH%"
    echo.
    echo Node.js instalado con exito:
    node -v
)

echo.
echo ========================================================
echo   [3/3] Instalando dependencias y compilando la aplicacion...
echo ========================================================
echo       (Esto descarga los paquetes y compila el frontend en client/dist)
echo.

call npm.cmd install

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Hubo un problema al ejecutar npm install.
    echo Por favor revisa tu conexion a internet o el mensaje anterior.
    pause
    exit /b %errorlevel%
)

echo.
echo ========================================================
echo   LISTO! LA INSTALACION SE COMPLETO AL 100%%
echo ========================================================
echo.
echo   El entorno, las librerias y la aplicacion web quedaron
echo   completamente listas para usarse.
echo.
echo   En el futuro, para abrir la aplicacion solo haz doble clic en:
echo   iniciar_app.bat
echo ========================================================
echo.

set /p launch="Deseas iniciar la aplicacion ahora mismo? (S/N): "
if /i "%launch%"=="S" (
    start "" "%~dp0iniciar_app.bat"
)

exit /b 0

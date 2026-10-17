@echo off
setlocal
title Control Financiero AntiGravity
cd /d "%~dp0"

echo ========================================================
echo         Control Financiero AntiGravity
echo ========================================================
echo.

set "PATH=%ProgramFiles%\nodejs;%ProgramFiles(x86)%\nodejs;%LOCALAPPDATA%\Programs\node;%APPDATA%\npm;C:\Program Files\nodejs;%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] No se encontro Node.js en el sistema.
    echo Por favor ejecuta primero: instalar_todo.bat
    echo.
    pause
    exit /b 1
)

:: 1. Verificacion automatica de dependencias (npm install si hace falta)
echo [1/2] Verificando dependencias...
powershell -NoProfile -Command "if (-not (Test-Path 'node_modules')) { exit 10 }; $curr = (Get-FileHash 'package.json', 'client/package.json' -Algorithm MD5 | Select-Object -ExpandProperty Hash) -join ''; if (-not (Test-Path 'node_modules\.deps_hash') -or ((Get-Content 'node_modules\.deps_hash' -Raw -ErrorAction SilentlyContinue).Trim() -ne $curr)) { exit 10 }; exit 0"
if errorlevel 10 (
    echo       [ACTUALIZACION] Se detectaron dependencias pendientes o cambios en package.json.
    echo       Instalando paquetes con npm...
    call npm.cmd install
    if errorlevel 1 (
        echo.
        echo [ERROR] Fallo la instalacion automatica de dependencias.
        pause
        exit /b 1
    )
    powershell -NoProfile -Command "((Get-FileHash 'package.json', 'client/package.json' -Algorithm MD5 | Select-Object -ExpandProperty Hash) -join '') | Set-Content 'node_modules\.deps_hash'" >nul 2>&1
) else (
    echo       Dependencias al dia.
)

:: 2. Verificacion automatica de compilacion (npm run build si hace falta)
echo [2/2] Verificando estado del frontend...
powershell -NoProfile -Command "if (-not (Test-Path 'client/dist/index.html')) { exit 10 }; $dt = (Get-Item 'client/dist/index.html').LastWriteTime; $max = (Get-ChildItem 'client/src', 'client/package.json', 'client/index.html' -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property LastWriteTime -Maximum).Maximum; if ($max -gt $dt) { exit 10 }; exit 0"
if errorlevel 10 (
    echo       [ACTUALIZACION] Se detectaron cambios en el codigo del frontend.
    echo       Compilando aplicacion web para produccion...
    call npm.cmd run build
    if errorlevel 1 (
        echo.
        echo [ERROR] Fallo la compilacion del frontend.
        pause
        exit /b 1
    )
) else (
    echo       Frontend al dia.
)

:: 3. Verificar si el servidor ya esta corriendo en el puerto 3001
netstat -ano 2>nul | findstr /R /C:":3001 .*LISTENING" >nul
if not errorlevel 1 (
    echo.
    echo [AVISO] La aplicacion ya se encuentra en ejecucion en el puerto 3001.
    echo Abriendo navegador directamente...
    start http://localhost:3001
    echo.
    echo Presiona cualquier tecla para cerrar esta ventana...
    pause >nul
    exit /b 0
)

echo.
echo ========================================================
echo   Todo al dia! Iniciando servidor en http://localhost:3001
echo ========================================================
echo Presiona Ctrl+C para detener el servidor.
echo.
start "" /B powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 120; $i++) { if ((Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue) -or (netstat -ano 2>$null | Select-String ':3001 .*LISTENING')) { Start-Process 'http://localhost:3001'; break }; Start-Sleep -Milliseconds 250 }"
node server/index.js
pause

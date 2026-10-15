@echo off
setlocal
title Control Financiero AntiGravity
cd /d "%~dp0"

echo ===================================================
echo     Iniciando Control Financiero AntiGravity
echo ===================================================
echo.

set "PATH=%ProgramFiles%\nodejs;%ProgramFiles(x86)%\nodejs;%LOCALAPPDATA%\Programs\node;%APPDATA%\npm;C:\Program Files\nodejs;%PATH%"

echo [1/2] Compilando frontend para produccion (npm run build)...
call npm.cmd run build
if errorlevel 1 (
    echo.
    echo [AVISO] Ocurrio un error al compilar el frontend.
    echo Se intentara iniciar el servidor con la ultima version compilada disponible...
    echo.
)

echo.
echo [2/2] Iniciando servidor backend...
echo Abriendo navegador en http://localhost:3001 ...
start http://localhost:3001

echo Servidor en ejecucion. Presiona Ctrl+C para detener.
echo.
node server/index.js
pause


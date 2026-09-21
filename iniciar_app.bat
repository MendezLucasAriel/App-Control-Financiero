@echo off
title Control Financiero AntiGravity
echo ===================================================
echo     Iniciando Control Financiero AntiGravity
echo ===================================================
echo.
set "PATH=C:\Program Files\nodejs;%PATH%"

echo Abriendo navegador en http://localhost:3001 ...
start http://localhost:3001

echo Servidor en ejecucion. Presiona Ctrl+C para detener.
node server/index.js
pause

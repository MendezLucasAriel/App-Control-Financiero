@echo off
setlocal
title Instalador de Dependencias - Control Financiero AntiGravity
cd /d "%~dp0"

echo ========================================================
echo   INSTALANDO DEPENDENCIAS Y ENTORNO
echo ========================================================
echo.

call "%~dp0instalar_todo.bat" %*

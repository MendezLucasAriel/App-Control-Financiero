@echo off
title Detener Control Financiero AntiGravity
cd /d "%~dp0"

echo ========================================================
echo       Deteniendo Control Financiero AntiGravity
echo ========================================================
echo.

powershell -NoProfile -Command "$ports = @(3001, 5173); $closed = 0; foreach ($port in $ports) { $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue; foreach ($c in $conns) { try { Stop-Process -Id $c.OwningProcess -Force -ErrorAction Stop; Write-Host ('[OK] Servidor en puerto ' + $port + ' (PID ' + $c.OwningProcess + ') detenido con exito.') -ForegroundColor Green; $closed++ } catch { Write-Host ('[AVISO] No se pudo detener PID ' + $c.OwningProcess + ': ' + $_.Exception.Message) -ForegroundColor Yellow } } }; if ($closed -eq 0) { Write-Host '[INFO] No habia ningun servidor activo en los puertos 3001 o 5173.' -ForegroundColor Cyan }"

echo.
echo ========================================================
echo Listo! La aplicacion fue detenida.
echo Presiona cualquier tecla para cerrar esta ventana...
pause >nul

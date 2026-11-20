@echo off
setlocal
title Descargador Gemma 4 12B QAT (GGUF + Vision mmproj) para llama.cpp
cd /d "%~dp0"

set "TARGET_DIR=%~dp0models\gemma-4-12b-qat"
set "MODEL_NAME=gemma-4-12B-it-QAT-Q4_0.gguf"
set "MMPROJ_NAME=mmproj-gemma-4-12B-it-QAT-BF16.gguf"
set "MODEL_URL=https://huggingface.co/lmstudio-community/gemma-4-12B-it-QAT-GGUF/resolve/main/gemma-4-12B-it-QAT-Q4_0.gguf"
set "MMPROJ_URL=https://huggingface.co/lmstudio-community/gemma-4-12B-it-QAT-GGUF/resolve/main/mmproj-gemma-4-12B-it-QAT-BF16.gguf"

set "MODEL_FILE=%TARGET_DIR%\%MODEL_NAME%"
set "MMPROJ_FILE=%TARGET_DIR%\%MMPROJ_NAME%"
set "MODEL_PART=%MODEL_FILE%.part"
set "MMPROJ_PART=%MMPROJ_FILE%.part"

echo ============================================================================
echo   Descargador de Modelo de Vision para llama.cpp
echo   Modelo : Gemma 4 12B QAT (Q4_0) + Proyector Vision (mmproj BF16)
echo   Destino: %TARGET_DIR%
echo   Tamano : ~7.15 GB totales (6.98 GB modelo + 175 MB mmproj)
echo ============================================================================
echo.

where curl.exe >nul 2>&1
if errorlevel 1 (
    echo [ERROR] No se encontro curl.exe en Windows.
    echo Descarga manualmente desde:
    echo   %MODEL_URL%
    echo   %MMPROJ_URL%
    echo.
    pause
    exit /b 1
)

if not exist "%TARGET_DIR%" (
    mkdir "%TARGET_DIR%"
    if errorlevel 1 (
        echo [ERROR] No se pudo crear la carpeta de destino: %TARGET_DIR%
        pause
        exit /b 1
    )
)

echo [1/2] Descargando proyector de vision (%MMPROJ_NAME%, ~175 MB)...
if exist "%MMPROJ_FILE%" (
    echo       [OK] %MMPROJ_NAME% ya existe en disco. Se omite.
) else (
    curl.exe --fail -L --progress-bar -C - -o "%MMPROJ_PART%" "%MMPROJ_URL%"
    if errorlevel 1 (
        echo.
        echo [ERROR] Fallo la descarga de %MMPROJ_NAME%.
        echo Podes volver a ejecutar este .bat para reanudar la descarga.
        pause
        exit /b 1
    )
    move /Y "%MMPROJ_PART%" "%MMPROJ_FILE%" >nul
)

echo.
echo [2/2] Descargando pesos principales (%MODEL_NAME%, ~6.98 GB)...
echo       (Si se corta internet, volve a abrir este .bat y reanuda donde quedo)
echo.
if exist "%MODEL_FILE%" (
    echo       [OK] %MODEL_NAME% ya existe en disco. Se omite.
) else (
    curl.exe --fail -L --progress-bar -C - -o "%MODEL_PART%" "%MODEL_URL%"
    if errorlevel 1 (
        echo.
        echo [ERROR] Fallo la descarga de %MODEL_NAME%.
        echo Podes volver a ejecutar este .bat para reanudar la descarga.
        pause
        exit /b 1
    )
    move /Y "%MODEL_PART%" "%MODEL_FILE%" >nul
)

echo.
echo ============================================================================
echo   [EXITO] Modelo listo para usar con llama.cpp!
echo ============================================================================
echo.
echo Archivos descargados:
echo   Modelo : %MODEL_FILE%
echo   Vision : %MMPROJ_FILE%
echo.
echo Para levantarlo compatible con la app (puerto 1234, como LM Studio):
echo.
echo llama-server.exe -m "%MODEL_FILE%" --mmproj "%MMPROJ_FILE%" --alias google/gemma-4-12b-qat --host 127.0.0.1 --port 1234 -c 6144 -np 1 -ngl 99 --flash-attn on -ctk q8_0 -ctv q8_0
echo.
echo (Luego en la app: Configuracion ^> Motor de Vision: LM Studio 100%% Local, URL http://127.0.0.1:1234/v1)
echo.
pause
exit /b 0

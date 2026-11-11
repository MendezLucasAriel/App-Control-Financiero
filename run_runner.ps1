<#
.SYNOPSIS
    Script de arranque portable para el Arnés Atomic Local en Windows.
.DESCRIPTION
    Configura variables de entorno para llama-server, sincroniza reglas humanas a JSON/MD,
    y lanza atomic_local_runner.py con las opciones indicadas.
.EXAMPLE
    .\run_runner.ps1 -PlanPath ".ai/tasks/fase_1/local_tasks.json" -AutoCommit
    .\run_runner.ps1 -PlanPath ".ai/tasks/fase_1/local_tasks.json" -Task "T1_servicio_ejemplo" -Dual
#>
param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$PlanPath,

    [Parameter(Mandatory=$false)]
    [string]$Task,

    [Parameter(Mandatory=$false)]
    [switch]$Dual,

    [Parameter(Mandatory=$false)]
    [switch]$AutoCommit,

    [Parameter(Mandatory=$false)]
    [int]$MaxAttempts = 3,

    [Parameter(Mandatory=$false)]
    [string]$ArchiveCandidates
)

$ErrorActionPreference = "Stop"

# 1. Configuración de Hardware y Rutas de Inferencia Local
# Modifica estas rutas según tu entorno o defínelas previamente en tus variables de usuario
if (-not $env:LLAMA_SERVER_EXE) {
    $env:LLAMA_SERVER_EXE = "C:\llama.cpp-win\llama-server.exe"
}
if (-not $env:LLM_MODELS_DIR) {
    $env:LLM_MODELS_DIR = "C:\LLM_Models"
}
if (-not $env:LLAMA_SERVER_PORT) {
    $env:LLAMA_SERVER_PORT = "8089"
}

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host " [ATOMIC LOCAL] Iniciando Orquestador Local (Régimen C, N*=$MaxAttempts)" -ForegroundColor Cyan
Write-Host " Servidor: $env:LLAMA_SERVER_EXE" -ForegroundColor DarkGray
Write-Host " Modelos:  $env:LLM_MODELS_DIR" -ForegroundColor DarkGray
Write-Host " Puerto:   $env:LLAMA_SERVER_PORT" -ForegroundColor DarkGray
Write-Host " Plan:     $PlanPath" -ForegroundColor DarkGray
Write-Host "==================================================================" -ForegroundColor Cyan

# 2. Sincronización Automática de Reglas
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$syncScript = Join-Path $scriptDir ".ai\runner\sync_rules.py"
if (Test-Path $syncScript) {
    python $syncScript
} else {
    Write-Host "[WARN] No se encontró sync_rules.py en $syncScript. Continuando sin compilar reglas." -ForegroundColor Yellow
}

# 3. Construcción de Parámetros para atomic_local_runner.py
$runnerScript = Join-Path $scriptDir ".ai\runner\atomic_local_runner.py"
$runnerArgs = @("--plan", $PlanPath, "--max-attempts", $MaxAttempts)

if ($Task) {
    $runnerArgs += @("--task", $Task)
}
if ($Dual) {
    $runnerArgs += "--dual"
}
if ($AutoCommit) {
    $runnerArgs += "--auto-commit"
}
if ($ArchiveCandidates) {
    $runnerArgs += @("--archive-candidates", $ArchiveCandidates)
}

# 4. Invocación del Runner Local
python $runnerScript @runnerArgs

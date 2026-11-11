#!/usr/bin/env bash
# run_runner.sh — Script de arranque portable para el Arnés Atomic Local en Linux/macOS
set -euo pipefail

PLAN_PATH="${1:-}"
if [[ -z "$PLAN_PATH" ]]; then
    echo "Uso: ./run_runner.sh <ruta_a_local_tasks.json> [opciones]"
    echo "Ejemplos:"
    echo "  ./run_runner.sh .ai/tasks/fase_1/local_tasks.json --auto-commit"
    echo "  ./run_runner.sh .ai/tasks/fase_1/local_tasks.json --task T1_servicio --dual"
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Variables de entorno por defecto
export LLAMA_SERVER_EXE="${LLAMA_SERVER_EXE:-/usr/local/bin/llama-server}"
export LLM_MODELS_DIR="${LLM_MODELS_DIR:-$HOME/models}"
export LLAMA_SERVER_PORT="${LLAMA_SERVER_PORT:-8089}"

echo "=================================================================="
echo " [ATOMIC LOCAL] Iniciando Orquestador Local (Régimen C)"
echo " Servidor: $LLAMA_SERVER_EXE"
echo " Modelos:  $LLM_MODELS_DIR"
echo " Puerto:   $LLAMA_SERVER_PORT"
echo " Plan:     $PLAN_PATH"
echo "=================================================================="

# Sincronizar reglas
if [[ -f "$SCRIPT_DIR/.ai/runner/sync_rules.py" ]]; then
    python3 "$SCRIPT_DIR/.ai/runner/sync_rules.py"
fi

# Invocación del Runner Local pasando el resto de argumentos
python3 "$SCRIPT_DIR/.ai/runner/atomic_local_runner.py" --plan "$PLAN_PATH" "${@:2}"

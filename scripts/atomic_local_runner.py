#!/usr/bin/env python3
"""
Wrapper de compatibilidad retroactiva.
El motor canonico de Atomic Local reside en: .ai/runner/atomic_local_runner.py
"""
import sys
import subprocess
from pathlib import Path

def main():
    root = Path(__file__).resolve().parent.parent
    canonical = root / ".ai" / "runner" / "atomic_local_runner.py"
    if not canonical.exists():
        print(f"[ERROR] No se encontro el runner canonico en {canonical}", file=sys.stderr)
        sys.exit(1)

    cmd = [sys.executable, str(canonical)] + sys.argv[1:]
    sys.exit(subprocess.call(cmd))

if __name__ == "__main__":
    main()

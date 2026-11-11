# Kit de Distribución y Portabilidad: Arnés Atomic Local (Régimen C)

Este paquete contiene la implementación completa, agnóstica y portable del sistema de desarrollo autónomo local con LLMs (**Régimen C: Single-Turn Reset & Inject con $N^*=3$**) utilizado en producción.

---

## Contenido del Kit

```text
atomic_local_kit/
├── MANUAL_IMPLEMENTACION_ATOMIC_LOCAL.md  # Manual completo de arquitectura e implementación
├── README.md                             # Este archivo (guía rápida de instalación)
├── run_runner.ps1                        # Script lanzador para Windows PowerShell
├── run_runner.sh                         # Script lanzador para Linux/macOS
├── .ai/
│   ├── runner/
│   │   ├── atomic_local_runner.py        # Motor de orquestación, inferencia y validación (1.400+ líneas)
│   │   └── sync_rules.py                 # Sincronizador determinista Markdown -> JSON/MD
│   ├── rules/
│   │   ├── human/                        # Fuente canónica en Markdown (humano-legible con YAML)
│   │   └── compiled/                     # Esquemas JSON compilados para inyección en prompts
│   ├── protocols/
│   │   └── PROTOCOLO_REVISION_HUMANA.md  # Estándar de entrega de 5 secciones y clasificación Tier 1/2
│   └── tasks/
│       └── template_fase/
│           └── local_tasks.json          # Plantilla lista de manifiesto de tareas atómicas
└── .agents/
    └── skills/                           # Skills para asistentes de IA (Antigravity, Claude Code, etc.)
        ├── atomic_local/SKILL.md
        └── skill-plan-atomic-tasks/SKILL.md
```

---

## Cómo Importar este Arnés en un Nuevo Proyecto

1. **Copiar los directorios a la raíz de tu nuevo proyecto:**
   - Copiar la carpeta `.ai/` a la raíz de tu repositorio (`<tu-proyecto>/.ai/`).
   - (Opcional) Si usás Antigravity o Claude Code, copiar `.agents/` a `<tu-proyecto>/.agents/`.
   - Copiar `run_runner.ps1` o `run_runner.sh` a la raíz.

2. **Personalizar las Reglas Humanas (`.ai/rules/human/`):**
   - `dependencias.md`: Listar las bibliotecas estándar y paquetes externos autorizados para tu proyecto.
   - `tipos_dominio.md`: Definir tus tipos canónicos de negocio, constructores y métodos.
   - `reglas_compilacion.md`: Escribir las directivas de arquitectura, performance y estilo.
   - `reglas_errores.md`: Especificar recetas quirúrgicas de solución ante errores conocidos de compilación o testing.
   - Compilarlas ejecutando: `python .ai/runner/sync_rules.py`.

3. **Definir tu Primer Manifiesto de Tareas:**
   - Crear una carpeta para el módulo o fase: `.ai/tasks/<nombre_fase>/local_tasks.json`.
   - Tomar como base `atomic_local_kit/.ai/tasks/template_fase/local_tasks.json`.
   - Asegurarse de que cada tarea tenga su `skeleton` con stubs neutros y su `test_cmd` específico.

4. **Ejecutar el Runner Autónomo:**
   ```powershell
   # En Windows PowerShell
   .\run_runner.ps1 -PlanPath ".ai/tasks/<nombre_fase>/local_tasks.json" -AutoCommit

   # O directamente con Python
   python .ai/runner/atomic_local_runner.py --plan ".ai/tasks/<nombre_fase>/local_tasks.json" --auto-commit
   ```

---

## Documentación Completa

Para conocer en profundidad la arquitectura, la mecánica del Prefix Caching, el modo Dual-Sample, la convivencia de hardware en background y la adaptación a Go, Python, TypeScript o Rust, consultá el archivo:
👉 **[`MANUAL_IMPLEMENTACION_ATOMIC_LOCAL.md`](MANUAL_IMPLEMENTACION_ATOMIC_LOCAL.md)**

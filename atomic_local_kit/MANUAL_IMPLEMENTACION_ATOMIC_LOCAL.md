# MANUAL DE PORTABILIDAD E IMPLEMENTACIÓN DEL ARNÉS ATOMIC LOCAL (RÉGIMEN C)

> **Documento Canónico de Arquitectura y Guía de Portabilidad**  
> **Versión:** 1.0 (Noviembre 2026)  
> **Ámbito:** Portable a cualquier lenguaje (Go, Python, TypeScript/Node.js, Rust, etc.) y ejecutable en background.

---

## 1. Fundamentos Arquitectónicos y Filosofía del Régimen C

```mermaid
flowchart TD
    subgraph Etapa1 ["Etapa 1: Co-Diseño en Nube (Antigravity / Claude)"]
        A["Diseño Funcional de Fase / Módulo"] --> B["Creación del Arnés de Tests Deterministas (Rojos)"]
        B --> C["Scaffolding de Skeletons con Stubs Neutros"]
        C --> D["Generación del Manifiesto local_tasks.json"]
    end

    subgraph Etapa2 ["Etapa 2: Motor Autónomo Local (atomic_local_runner.py)"]
        D --> E["sync_rules.py: Markdown Humano -> JSON/MD Compilado"]
        E --> F{"Clasificación y Lotes por Modelo"}
        F -->|fast| G["Qwen3-8B (GPU 100%, ~31 tok/s)"]
        F -->|heavy| H["Qwen3-Coder-30B MoE (GPU+CPU, ~12.5 tok/s)"]
        
        G --> I["Inferencia Single-Turn (Prefijo en KV Cache Slot 0)"]
        H --> I
        
        I --> J["Extracción de Código y Escritura Directa a Disco"]
        J --> K["Validación Determinista mediante test_cmd"]
        
        K -->|PASS| L["git commit automático y Avance de Tarea"]
        K -->|FAIL & k < 3| M["Auto-Sanitizador + Feedback Quirúrgico (Reset & Inject)"]
        M --> I
        K -->|FAIL & k = 3| N["Circuit Breaker: Restauración de Skeleton Limpio"]
    end

    subgraph Auditoria ["Etapa 3: Reporte y Auditoría"]
        L --> O["Reporte de Integridad de 5 Secciones"]
        N --> P["Rescate Quirúrgico por Agente Nube o Humano"]
    end

    style Etapa1 fill:#1e293b,stroke:#3b82f6,stroke-width:2px,color:#fff
    style Etapa2 fill:#0f172a,stroke:#10b981,stroke-width:2px,color:#fff
    style Auditoria fill:#1e1e38,stroke:#f59e0b,stroke-width:2px,color:#fff
```

### 1.1 El Problema de la "Memoria Conversacional" (Multi-Turn) en Programación
La mayoría de las herramientas de agentes de código intentan resolver errores de compilación manteniendo un historial de chat multi-turn: el asistente genera código, el entorno le responde con el error, el asistente intenta corregir sobre la marcha, y así sucesivamente. En tareas de ingeniería de software, este enfoque falla de forma predecible por cuatro motivos fundamentales:

1. **Contagio y Fijación de Alucinaciones:** Si en el intento $k=1$ el modelo introduce una función inexistente o una importación alucinada, en el intento $k=2$ leerá su propio código incorrecto en el historial. El modelo tiende a insistir en su error, inventando tipos de soporte o creando parches circulares que desvían la solución del contrato original.
2. **Degradación del Presupuesto de Contexto:** Cada turno acumula el archivo completo anterior y la traza de error. En dos intentos fallidos, el prompt se triplica, saturando la ventana de contexto y diluyendo la atención sobre las especificaciones iniciales.
3. **Pérdida de Invariantes Globales:** Al verse saturado por el mensaje de error inmediato, el modelo olvida las reglas de arquitectura y estilo acordadas en los primeros mensajes.
4. **Invalidación Continua del KV Cache:** Modificar dinámicamente el historial de conversación en cada intento destruye el *Prefix Caching*, obligando al motor de inferencia a recalcular todos los tokens previos en CPU o GPU, disparando el tiempo de espera (TTFT).

### 1.2 Protocolo Régimen C: Single-Turn Reset & Inject ($N^* = 3$)
El arnés opera bajo una máquina de estados determinista sin memoria acumulada:

* **Reset (Amnesia Controlada):** Cada intento $k \in \{1, 2, 3\}$ se ejecuta como una invocación **Single-Turn pura** (un único mensaje `user`). El modelo no tiene visibilidad de sus intentos fallidos anteriores como conversación previa.
* **Inject (Inyección Quirúrgica):** Si la validación falla contra el comando determinista (`test_cmd`), el runner captura el `stderr`/`stdout` del compilador o suite de tests y lo inyecta como un bloque de error estructurado al final del prompt del intento siguiente ($k+1$). Junto con el error se inyectan:
  - Procedimientos estándar de corrección (recetas reactivas) emparejados por patrones de error desde `reglas_errores.json`.
  - Las firmas y constructores de los tipos de dominio involucrados en el mensaje de error.
* **Presupuesto Fijo $N^* = 3$ e Invariante de Estancamiento:**
  - $k=1$: Inferencia con temperatura base baja ($T=0.20$ en modelos densos, $T=0.60$ en MoE).
  - $k=2$: Si el fallo fue sintáctico o de compilación, se mantiene temperatura fría ($0.20$). Si fue una aserción lógica o matemática de test, se permite una temperatura levemente mayor para explorar enfoques alternativos.
  - **Detección de Estancamiento:** Si el mensaje de error en $k$ es idéntico carácter por carácter al error de $k-1$, el runner detecta un bucle de fijación y eleva automáticamente la temperatura a $0.65$ para forzar una ruptura del camino fallido.
  - $k=3$: Último intento local. Si no aprueba, entra en juego el **Circuit Breaker**: el archivo modificado se revierte automáticamente a su *skeleton* limpio con stubs o al backup previo, se registra la traza en el log de estado, y el runner prosigue con la siguiente tarea del lote sin abortar la ejecución global.

---

### 1.3 Prefix Caching Dinámico y Partición de Prompts
Para permitir que modelos pesados de 30B parámetros generen respuestas en pocos segundos sobre hardware local, el prompt se particiona estrictamente en dos bloques:

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ BLOQUE A: PREFIJO ESTÁTICO DE PAQUETE / MÓDULO                          │
│ - Invariantes globales del proyecto.                                    │
│ - Reglas proactivas de compilación, diseño y estilo.                    │
│ - Diccionario de dependencias autorizadas (JSON).                       │
│ - Catálogo de tipos de dominio y constructores (JSON).                  │
│ - Símbolos y firmas ya declarados en el paquete (extract_sibling_sigs). │
├─────────────────────────────────────────────────────────────────────────┤  ◄── CORTE DE KV CACHE
│ BLOQUE B: CUERPO DINÁMICO DE LA TAREA                                   │      (Hit ~100% en slot 0)
│ - Archivo de destino y contrato de la tarea (spec).                     │
│ - Skeleton con firmas exactas y stubs neutros.                          │
│ - Código de referencia / interfaces de contexto.                        │
│ - [Sólo en k > 1]: Bloque de Stderr + Receta Reactiva de Corrección.    │
└─────────────────────────────────────────────────────────────────────────┘
```

#### Gestión del Slot 0 en `llama.cpp`:
1. El runner procesa las tareas agrupadas por módulo o subdirectorio.
2. Mientras las tareas pertenezcan al mismo módulo, el **Bloque A** es exactamente idéntico a nivel de bytes. Gracias a `--cache-reuse 256` y al árbol Radix de `llama-server`, el prefijo (que típicamente ronda entre 2.500 y 4.000 tokens) **no se re-evalúa**, logrando un Time To First Token (TTFT) inferior a 500 ms.
3. Cuando el runner cambia de módulo, llama al endpoint de purga dinámica:
   ```http
   POST /slots/0?action=erase HTTP/1.1
   Host: 127.0.0.1:8089
   Content-Type: application/json

   {}
   ```
   Esto resetea la memoria de atención del slot 0, garantizando limpieza absoluta sin necesidad de reiniciar el proceso de `llama-server`.

---

### 1.4 Jerarquía de Modelos y Lotes sin Hot-Swapping en VRAM
El runner implementa una planificación en dos fases para evitar recargar pesos en memoria de video (*Zero Hot-Swapping*):

| Nivel (`tier`) | Modelo Recomendado GGUF | Arquitectura / Offload | Velocidad | Propósito |
| :--- | :--- | :--- | :--- | :--- |
| **`fast`** | `Qwen3-8B-Q4_K_M` | 100% en GPU (`-ngl 99`, `/no_think`) | ~31 tok/s | Utilitarios, DTOs, interfaces, getters/setters, formateadores, regex, scripts simples. |
| **`heavy`** | `Qwen3-Coder-30B-A3B-Instruct-Q4_K_M` | MoE Híbrido GPU+RAM (`-ot "\.ffn_.*_exps\.=CPU"`) | ~12.5 tok/s | Algoritmos numéricos, transacciones, motores de estado, streaming, concurrencia. |
| **`cascade`** | Fast $\to$ Heavy | Adaptativo | Óptimo | Intenta $k=1$ en `fast`. Si falla, escala a `heavy` en la segunda fase. |

#### Secuencia de Lotes:
1. **Lote 1 (`fast`):** Se levanta `Qwen3-8B`. Se ejecutan todas las tareas nativas `fast` y el primer intento ($k=1$) de las tareas marcadas como `cascade`.
2. **Evaluación de Escalamiento:** Aquellas tareas `cascade` que no pasaron en $k=1$ acumulan el mensaje de error y se trasladan a la cola pesada.
3. **Transición:** Se detiene el servidor de 8B y se levanta `Qwen3-Coder-30B-A3B MoE`.
4. **Lote 2 (`heavy`):** Se ejecutan las tareas nativas `heavy` y las reintentadas desde `cascade` (recibiendo sus intentos completos $k=1..3$ con feedback). **Nunca se vuelve al modelo ligero en la misma ejecución.**

---

### 1.5 Modo Dual-Sample en Cascada (Strict vs Free con Diff Unificado)
Para componentes de alta criticidad donde se busca auditar si existe una implementación más concisa o elegante, el arnés implementa `dual_sample`:
* **Candidato A (Strict):** Temperatura baja ($T=0.20$), Top-P $0.90$, Repetition Penalty $1.05$. Sigue el camino canónico más estructurado.
* **Candidato B (Free):** Temperatura media ($T=0.60$), Top-P $0.95$, Repetition Penalty $1.10$. Explora variantes idiomáticas.
* **Beneficio de Prefijo:** El Candidato B corre inmediatamente después del Candidato A. Dado que comparten el mismo prefijo y tarea, el segundo candidato obtiene un **hit de KV Cache del 100% del prompt**, arrancando la generación en milisegundos.
* **Persistencia y Resolución:**
  - Ambos candidatos se almacenan en `.ai/candidates/<task_id>/` (`candidate_strict.*`, `candidate_free.*`, `diff.patch` y `comparison.json`).
  - Si ambos pasan el comando de test, el candidato `strict` se despliega en el workspace listo para producción, y el diff queda disponible para revisión humana.
  - Al cerrar la fase, el comando `--archive-candidates <fase>` traslada los candidatos a `.ai/tasks/<fase>/candidates/` para auditoría y trazabilidad en Git.

---

### 1.6 Convivencia de Hardware en Background
El runner garantiza que el equipo del desarrollador permanezca perfectamente responsivo durante inferencias de varios minutos:
* **Prioridad de Proceso:**
  - En Windows: `llama-server.exe` y los subprocesos de compilación se crean con `creationflags = 0x00004000` (`BELOW_NORMAL_PRIORITY_CLASS`).
  - En Linux/macOS: Se ejecutan con `nice -n 10`.
* **Asignación Controlada de Hilos de CPU:**
  - En procesadores de 12 hilos lógicos (ej. Ryzen 5600G / 6 núcleos, 12 hilos), se asignan exactamente `-t 9` y `-tb 9` a `llama-server`, y se limita el entorno de test (`GOMAXPROCS=9`, `RAYON_NUM_THREADS=9`, `OMP_NUM_THREADS=9`).
  - Esto reserva de forma incondicional **3 hilos de CPU libres** para el navegador, el editor de código y el entorno de ventanas.

---

## 2. Estructura Canónica de Directorios y Archivos

Al trasladar el arnés a cualquier proyecto nuevo, la estructura en la raíz debe ser la siguiente:

```text
<raíz-del-proyecto>/
├── .ai/
│   ├── runner/
│   │   ├── atomic_local_runner.py     # Motor de orquestación, inferencia y validación (1.400+ líneas)
│   │   └── sync_rules.py              # Compilador de reglas Markdown -> JSON/MD para LLMs
│   │
│   ├── rules/
│   │   ├── human/                     # FUENTE CANÓNICA (Editada y leída por humanos)
│   │   │   ├── dependencias.md        # Catálogo de bibliotecas permitidas (Append-Only)
│   │   │   ├── reglas_compilacion.md  # Directivas de arquitectura, rendimiento y linting
│   │   │   ├── reglas_errores.md      # Recetas reactivas ante fallos específicos
│   │   │   └── tipos_dominio.md       # Tipos centrales, constructores y contratos
│   │   │
│   │   └── compiled/                  # ARTEFACTOS GENERADOS (Inyectados dinámicamente en prompts)
│   │       ├── dependencias.json
│   │       ├── reglas_compilacion.md
│   │       ├── reglas_errores.json
│   │       └── tipos_dominio.json
│   │
│   ├── tasks/
│   │   └── <nombre_fase_o_modulo>/
│   │       ├── local_tasks.json       # Manifiesto de tareas de la fase
│   │       ├── local_run_status.json  # Estado de ejecución, métricas y tiempos
│   │       └── .local_logs/           # Logs de salida de llama-server
│   │
│   ├── candidates/                    # Buffer temporal de candidatos Dual-Sample
│   │   └── <task_id>/
│   │       ├── candidate_strict.*
│   │       ├── candidate_free.*
│   │       ├── diff.patch
│   │       └── comparison.json
│   │
│   └── protocols/
│       └── PROTOCOLO_REVISION_HUMANA.md # Estándar de entrega de 5 secciones y tiers 1/2
│
├── run_runner.ps1                     # Script de arranque en Windows PowerShell
├── run_runner.sh                      # Script de arranque en Linux/macOS
│
└── .agents/skills/                    # (Opcional) Skills para Antigravity / Claude Code
    ├── atomic_local/SKILL.md
    └── skill-plan-atomic-tasks/SKILL.md
```

---

## 3. Guía de Adaptación Multilenguaje

### 3.1 Comandos de Validación (`test_cmd`)
El comando definido en cada tarea debe ser determinista, rápido y retornar código de salida `0` únicamente cuando el test pase:

* **Go:** `go test -v ./pkg/domain -run "^TestCandleSeries$"`
* **Python:** `pytest tests/test_series.py -k test_candle_series -q`
* **TypeScript / Node.js:** `npx vitest run src/domain/series.test.ts -t "CandleSeries"`
* **Rust:** `cargo test --package domain --test series_tests test_series -- --exact`

---

### 3.2 Clasificador de Errores (`run_validation_command`)
En `atomic_local_runner.py`, la función `run_validation_command` determina si un fallo es sintáctico/compilación o lógico:

```python
# Cadenas para detección de fallos de compilación / tipado según lenguaje
COMPILE_ERROR_PATTERNS = {
    "go": [
        "[build failed]", "syntax error", "undefined:", "cannot use",
        "imported and not used", "declared and not used", "has no field or method"
    ],
    "typescript": [
        "TS[0-9]+:", "SyntaxError", "Cannot find name", "Type '.*' is not assignable",
        "Property '.*' does not exist"
    ],
    "python": [
        "SyntaxError:", "IndentationError:", "NameError:", "TypeError:", "ImportError:"
    ],
    "rust": [
        "error[E[0-9]+]:", "could not compile", "cannot find value", "mismatched types"
    ]
}
```

---

### 3.3 El Auto-Sanitizador Específico de Lenguaje
El auto-sanitizador ahorra turnos de inferencia corrigiendo mecánicamente fallos triviales:
* **Go:** Inyecta paquetes estándar (`fmt`, `errors`, `math`), remueve `imported and not used` e inserta `_ = var` para variables huérfanas.
* **TypeScript:** Si el linter falla por variables no utilizadas, inyecta el prefijo `_` (`_variable`), o añade imports faltantes de la biblioteca estándar de Node (`path`, `fs`, `crypto`).
* **Python:** Puede invocar `ruff check --fix <target_file>` o `autoflake --remove-all-unused-imports -i <target_file>`.
* **Rust:** Prefija variables no usadas con `_` o comenta imports huérfanos indicados por el compilador.

---

### 3.4 Creación de Reglas de Arquitectura en `.ai/rules/human/`
El arnés desacopla la lectura humana de la inyección para el LLM mediante `sync_rules.py`:
1. **`dependencias.md`:** Registra las bibliotecas permitidas y prohíbe explícitamente paquetes externos no autorizados.
2. **`tipos_dominio.md`:** Mapea tipos fuertes, campos, constructores y métodos autorizados.
3. **`reglas_compilacion.md`:** Define directivas de diseño, rendimiento (Zero-Alloc, I/O lineal, etc.) y guías de estilo.
4. **`reglas_errores.md`:** Define recetas reactivas asociadas a patrones de error mediante una tabla Markdown con clave `Patron`.

---

## 4. Plantilla Universal de `local_tasks.json`

```json
{
  "project_config": {
    "root_dir": ".",
    "protected_files": [
      "tests/**",
      "package.json",
      "go.mod",
      "go.sum",
      "Cargo.toml",
      "pyproject.toml",
      ".env*"
    ],
    "global_invariants": [
      "Invariante 1: Prohibido modificar o debilitar archivos de test o contratos de interfaces.",
      "Invariante 2: Cero dependencias externas que no figuren en dependencias.json.",
      "Invariante 3: Manejo estricto y explícito de errores; prohibido silenciar excepciones o usar panic/exit no controlado.",
      "Invariante 4: Nomenclatura auto-explicativa para variables de negocio; prohibido usar identificadores genéricos.",
      "Invariante 5: Resistencia a casos límite en tests: colecciones vacías (len=0), buffers con capacidad pero vacíos, valores nil y límites numéricos."
    ]
  },
  "tasks": [
    {
      "id": "T1_servicio_ejemplo",
      "tier": "cascade",
      "dual_sample": true,
      "target_file": "src/services/example_service.go",
      "context_files": [
        "src/domain/types.go",
        "src/interfaces/storage.go"
      ],
      "skeleton": "package services\n\nimport (\n\t\"context\"\n)\n\ntype ExampleService struct{}\n\nfunc NewExampleService() *ExampleService {\n\treturn &ExampleService{}\n}\n\nfunc (s *ExampleService) Execute(ctx context.Context, id string) error {\n\t// TODO: Stub neutro inicial\n\treturn nil\n}\n",
      "prefill": "package services\n\nimport (\n\t\"context\"\n\t\"errors\"\n\t\"fmt\"\n)\n\n",
      "spec": "Implementar en src/services/example_service.go la función Execute(ctx, id) validando que el ID no sea vacío, verificando cancelación de contexto (ctx.Err()) e interactuando con las interfaces del dominio sin introducir alucinaciones.",
      "test_cmd": "go test -v ./src/services -run \"^TestExampleService$\"",
      "commit_msg": "feat(services): T1 implementar ExampleService con validación de contexto",
      "status": "PENDING"
    }
  ],
  "version": "v1.0"
}
```

---

## 5. Checklist de Puesta en Marcha (De 0 a 1)

1. **Configurar el Motor de Inferencia:**
   - Instalar `llama-server` compilado con backend para tu GPU (CUDA, ROCm o Metal).
   - Colocar los modelos GGUF en `C:\LLM_Models` (o definir `$env:LLM_MODELS_DIR`):
     - `Qwen3-8B-Q4_K_M.gguf`
     - `Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf`
   - Instalar dependencias mínimas de Python: `pip install pyyaml requests`.

2. **Copiar la Carpeta `.ai/` a la Raíz del Nuevo Proyecto:**
   - Ubicar `.ai/runner/`, `.ai/rules/`, `.ai/tasks/` y `.ai/protocols/`.
   - Copiar el script lanzador `run_runner.ps1` o `run_runner.sh`.

3. **Adaptar y Sincronizar Reglas:**
   - Editar `.ai/rules/human/` con las reglas de tu lenguaje y proyecto.
   - Ejecutar: `python .ai/runner/sync_rules.py` (debe reportar la compilación a JSON/MD).

4. **Diseñar la Primera Tarea (Arnés Inmutable):**
   - Escribir el archivo de test con casos límite (debe fallar en aserciones rojas).
   - Crear el archivo `.ai/tasks/<fase>/local_tasks.json` con el `skeleton` y los stubs neutros.
   - **Dry-run de compilación:** Correr el test contra el skeleton; debe compilar perfectamente sin errores de sintaxis (`undefined`).

5. **Lanzar la Ejecución Autónoma:**
   ```powershell
   .\run_runner.ps1 -PlanPath ".ai/tasks/<fase>/local_tasks.json" -AutoCommit
   ```
   - El runner gestionará el modelo, el KV Cache en slot 0, la sanitización automática y el commit atómico en Git al pasar los tests.

# Especificación de Arquitectura: Automatización de Desarrollo con LLMs Locales (7B–14B)

**Objetivo para el Agente (Antigravity):** Adaptar e implementar en este repositorio la siguiente arquitectura de 3 capas para delegar la codificación de tareas atómicas a modelos locales vía Ollama (`qwen2.5-coder:7b-instruct-q5_K_M` y `14b-instruct-q4_K_M`), minimizando el consumo de tokens cloud y garantizando ejecución determinista en **Windows / PowerShell**.

**Restricciones del entorno:**
- Backend: Node 22 ESM (`"type": "module"`, `node:sqlite`, `node:test`, `fetch` nativo).
- Frontend: React 19 + Vite + Tailwind 4.
- Cero dependencias externas nuevas para la automatización (usar exclusivamente módulos nativos de Node: `node:fs`, `node:path`, `node:child_process`).
- Todo el herramental debe vivir en una carpeta `.automation/` en la raíz del proyecto.

---

## 1. Arquitectura General (3 Capas)

El sistema separa el **diseño estructural** (IA fuerte / humano) de la **implementación de funciones individuales** (LLM local 7B/14B), operando como un compilador-ejecutor:

```text
[Borrador de Fase (.md)] + [Mapa de Firmas del Repo (REPO_EXPORTS.txt)]
                 │
                 ▼
┌──────────────────────────────────────────────────────────┐
│ CAPA 1: "Compilador de Plan" (1 sola llamada a IA Fuerte)│
│ Transforma prosa en Esqueletos con TODOs + tasks.json    │
└──────────────────────────────────────────────────────────┘
                 │
                 ▼  (Archivo .automation/tasks.json estándar)
┌──────────────────────────────────────────────────────────┐
│ CAPA 2: Empaquetador Determinista (Script Node, 0 tokens)│
│ Lee los imports del esqueleto y extrae solo esas firmas  │
└──────────────────────────────────────────────────────────┘
                 │
                 ▼  (Prompt de <800 tokens por función)
┌──────────────────────────────────────────────────────────┐
│ CAPA 3: Runner Universal (Ollama 7B -> 14B + Pirámide QA)│
│ Rellena 1 función a la vez -> Valida -> Commit/Rollback  │
└──────────────────────────────────────────────────────────┘
```

---

## 2. Principio de Eficiencia: "Skeleton-Driven Development" + Micro-Asserts

Para evitar gastar tokens cloud escribiendo suites de tests completas antes de cada tarea y evitar que el modelo local de 7B colapse al manejar múltiples responsabilidades en un mismo archivo:

1. **La IA fuerte NO escribe la implementación completa ni tests extensos:** Su salida al refinar una fase es el **esqueleto del archivo** (con los `import` exactos, constantes, tipos/contratos y las firmas `export function ...` vacías con un marcador `// TODO_IMPL: <nombreFuncion>`) más un comando de verificación de una línea (`verifyCmd`).
2. **El LLM local NO diseña la arquitectura del archivo ni decide qué importar:** El Runner le pasa **una sola función `// TODO_IMPL` por vez**. El modelo de 7B solo escribe las 20–40 líneas del cuerpo de esa función.
3. **Ejecución secuencial sobre el mismo archivo:** Si un módulo tiene 4 funciones, el Runner ejecuta 4 tareas sucesivas sobre ese mismo archivo:
   - Paso 1: Crea el archivo con el esqueleto (`mode: "literal"`).
   - Paso 2: El 7B rellena la función 1 (`mode: "skeleton_fill"`). El Runner valida sintaxis y el micro-assert.
   - Paso 3: El 7B rellena la función 2 viendo la función 1 ya resuelta arriba en el mismo archivo (sirve como ejemplo *in-context* de estilo y manejo de errores).
4. **Concurrencia y algoritmos críticos resueltos en el esqueleto:** Las piezas con estado complejo (colas de concurrencia, schedulers, regex complejos de <35 líneas) vienen ya escritas dentro del esqueleto inicial (`mode: "literal"`) para que el 7B no las toque.

---

## 3. Las 4 Primitivas Universales (`tasks.json`)

Cualquier tarea (backend Node, frontend React o migración futura de Python a Go) se expresa mediante una de estas 4 primitivas:

| Modo (`mode`) | Acción del Runner | Caso de uso principal |
| :--- | :--- | :--- |
| **`literal`** | Escribe el campo `content` directo en `targetFile` **sin llamar a Ollama**. | Crear el esqueleto inicial con `TODO_IMPL`, archivos de constantes/contratos o algoritmos críticos ya resueltos en el plan. |
| **`skeleton_fill`** | Lee `targetFile`, le pide a Ollama que implemente **únicamente** la función `functionName` y reemplaza su bloque `// TODO_IMPL` en el archivo. | **75% del código nuevo:** adaptadores HTTP, servicios, queries SQLite, helpers y componentes React. |
| **`patch`** | Envía a Ollama el archivo (o ventana de líneas) y aplica un bloque `<<<<<<< SEARCH ... ======= ... >>>>>>> REPLACE`. | Modificaciones acotadas en archivos existentes: registrar routers en `server/index.js`, agregar tablas en `db.js`, sumar funciones en `api.js`. |
| **`port`** | Lee una función de un archivo origen (`sourceFile`, ej. Python) + un archivo de tipos (`typesFile`, ej. Go) y pide la traducción exacta a `targetFile`. | Migración de proyectos existentes (ej. bot de trading en Python hacia Go). |

---

## 4. La Pirámide de Verificación (0 tokens en tests intermedios)

Cada tarea ejecutada por el Runner debe pasar un embudo automático de validación antes de avanzar el puntero:

1. **Nivel 1 — Chequeo Estático y de Enlace (~200 ms, atrapa el 80% de errores del 7B):**
   - Para archivos `.js` de backend: `node --check <targetFile>`
   - Para archivos `.jsx` / frontend: `npx eslint <targetFile>` (verificando `no-undef` y `no-unused-vars`)
   - Para proyectos en Go: `gofmt -s -w <targetFile> && go vet ./...`
2. **Nivel 2 — Micro-Assert de 1 línea (`verifyCmd` en `tasks.json`):**
   - Comando `node -e "..."` (en PowerShell/Node) con timeout estricto de 5 segundos que importa el módulo, inyecta un mock simple por parámetro y verifica el contrato básico de entrada/salida de la función recién rellenada.
3. **Nivel 3 — Regresión / Build (al cierre del archivo o bloque):**
   - Backend: `npm test` (o `node --test --test-timeout=3000 <testFile>`)
   - Frontend: `npm run build`

**Política de Reintentos y Escalado en Cascada:**
- **Intento 1:** `qwen2.5-coder:7b-instruct-q5_K_M` con `temperature: 0.05`, `num_ctx: 4096`.
- **Intento 2 (si falla el Nivel 1 o 2):** Contexto limpio (sin historial de chat). Envía el prompt original + únicamente las primeras 15 líneas del error de consola. Sube a `temperature: 0.25`. (Si el error fue de sintaxis en Nivel 1, no incluye el código roto previo para evitar contaminar el contexto).
- **Intento 3 (Escalado):** Cambia automáticamente al modelo `qwen2.5-coder:14b-instruct-q4_K_M` con `temperature: 0.10`.
- **Freno y Rollback:** Si el Intento 3 falla, guarda el código fallido y el log en `.automation/failed/`, restaura el archivo anterior (desde un backup en memoria previo al intento o `git checkout -- <targetFile>`) y detiene la ejecución informando el error.

---

## 5. Los 3 Componentes que Antigravity debe implementar

### Componente A: Extractor de Firmas del Proyecto (`.automation/repo-map.js`)
Un script Node sin dependencias que escanea el repositorio (`server/` y `client/src/`, ignorando `node_modules`, `dist` y `.git`) y genera `.automation/REPO_EXPORTS.txt` (~1.500 tokens) listando por cada archivo:
- Todas las firmas exportadas (`export function ...`, `export async function ...`, `export const ...`, `export class ...`) sin el cuerpo de implementación.
- Además, exporta una función `getImportsContext(fileContent)` que lee las líneas `import ... from '...'` de un esqueleto, resuelve las rutas relativas y devuelve un string compacto con las firmas reales de esos módulos importados para inyectarlas en el prompt de Ollama.

### Componente B: Plantilla del "Prompt Compilador" (`.automation/COMPILER_PROMPT.md`)
Archivo de plantilla para usar con la IA fuerte al inicio de cada fase:

```markdown
Actuá como Compilador de Tareas para un ejecutor local Qwen-7B. No devuelvas explicaciones en prosa.
Usando el borrador de la fase y las firmas reales de `REPO_EXPORTS.txt`, generá un único bloque JSON válido para `.automation/tasks.json` siguiendo estas reglas estrictas:

1. Para cada archivo nuevo, creá primero una tarea `mode: "literal"` que escriba el esqueleto completo del módulo:
   - Todos los `import` exactos verificados contra `REPO_EXPORTS.txt`.
   - Constantes de error y helpers con estado complejo o concurrencia (menos de 35 líneas) YA implementados.
   - Todas las funciones a delegar declaradas con su firma exacta y cuerpo:
     `export async function nombre(args) {\n  // TODO_IMPL: nombre\n}`
2. Por cada función marcada con `// TODO_IMPL: <nombre>`, agregá una tarea sucesiva `mode: "skeleton_fill"` con:
   - `functionName`: nombre exacto de la función.
   - `instructions`: array de 3 a 6 reglas concretas en positivo (URLs, formato de retorno, mapeo de errores, API cheat-sheet inline).
   - `verifyCmd`: comando `node -e "..."` de una línea que verifique su comportamiento con un mock simple (o `npm run build` si es un componente React).
3. Para modificaciones en archivos existentes, usá `mode: "patch"` indicando en `instructions` qué buscar y qué agregar.
```

### Componente C: Esquema de `.automation/tasks.json` y Script Ejecutor (`.automation/runner.js`)

#### Ejemplo de `.automation/tasks.json`:
```json
{
  "phase": "C5-B2-llmAdapter",
  "currentIndex": 0,
  "config": {
    "ollamaUrl": "[http://127.0.0.1:11434/api/generate](http://127.0.0.1:11434/api/generate)",
    "numCtx": 4096,
    "attempts": [
      { "model": "qwen2.5-coder:7b-instruct-q5_K_M", "temp": 0.05 },
      { "model": "qwen2.5-coder:7b-instruct-q5_K_M", "temp": 0.25 },
      { "model": "qwen2.5-coder:14b-instruct-q4_K_M", "temp": 0.10 }
    ]
  },
  "tasks": [
    {
      "id": "01-skeleton",
      "mode": "literal",
      "targetFile": "server/services/llmAdapter.js",
      "content": "export const LLM_ERRORS = Object.freeze({ TIMEOUT: 'Tiempo agotado', RATE_LIMIT: 'Límite excedido', AUTH: 'Clave inválida', NETWORK: 'Error de red' });\n\nlet active = 0;\nconst queue = [];\nexport function withQueue(maxConcurrent, fn) {\n  return new Promise((resolve, reject) => {\n    const run = () => { active++; fn().then(resolve, reject).finally(() => { active--; if (queue.length) queue.shift()(); }); };\n    if (active < maxConcurrent) run(); else queue.push(run);\n  });\n}\n\nexport async function callGemini(prompt, cfg, fetchFn = globalThis.fetch) {\n  // TODO_IMPL: callGemini\n}\n\nexport async function callOllama(prompt, cfg, fetchFn = globalThis.fetch) {\n  // TODO_IMPL: callOllama\n}\n",
      "verifyCmd": "node --check server/services/llmAdapter.js",
      "status": "pending"
    },
    {
      "id": "02-fill-gemini",
      "mode": "skeleton_fill",
      "targetFile": "server/services/llmAdapter.js",
      "functionName": "callGemini",
      "instructions": [
        "Hacer POST usando `fetchFn` a `[https://generativelanguage.googleapis.com/v1beta/models/\$](https://generativelanguage.googleapis.com/v1beta/models/$){cfg.model}:generateContent?key=\${cfg.apiKey}`",
        "Enviar header `Content-Type: application/json`, `signal: AbortSignal.timeout(cfg.timeoutMs || 15000)` y body `JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })`",
        "Si `!cfg.apiKey` o status es 401/403 lanzar `new Error(LLM_ERRORS.AUTH)`. Si status es 429 lanzar `new Error(LLM_ERRORS.RATE_LIMIT)`.",
        "Si `fetchFn` lanza error con `name === 'TimeoutError'` o `'AbortError'`, lanzar `new Error(LLM_ERRORS.TIMEOUT)`.",
        "Extraer y retornar `data?.candidates?.[0]?.content?.parts?.[0]?.text`. Si está vacío, lanzar `new Error(LLM_ERRORS.NETWORK)`."
      ],
      "verifyCmd": "node -e \"import('./server/services/llmAdapter.js').then(async m => { const r = await m.callGemini('hola', {apiKey:'k',model:'m'}, async()=>({ok:true,status:200,json:async()=>({candidates:[{content:{parts:[{text:'OK'}]}}]})})); if(r!=='OK') process.exit(1); })\"",
      "status": "pending"
    },
    {
      "id": "03-fill-ollama",
      "mode": "skeleton_fill",
      "targetFile": "server/services/llmAdapter.js",
      "functionName": "callOllama",
      "instructions": [
        "Seguir exactamente el mismo patrón de manejo de errores y timeout que `callGemini` en este mismo archivo (no requiere apiKey).",
        "Hacer POST con `fetchFn` a `\${cfg.baseUrl}/api/generate` con body `JSON.stringify({ model: cfg.model, prompt, stream: false })`.",
        "Extraer y retornar `data?.response`. Si no existe, lanzar `new Error(LLM_ERRORS.NETWORK)`."
      ],
      "verifyCmd": "node -e \"import('./server/services/llmAdapter.js').then(async m => { const r = await m.callOllama('hola', {baseUrl:'http://x',model:'m'}, async()=>({ok:true,status:200,json:async()=>({response:'OK'})})); if(r!=='OK') process.exit(1); })\"",
      "status": "pending"
    }
  ]
}
```

#### Requisitos de implementación para `.automation/runner.js`:
1. **Compatibilidad con Windows:** Ejecutar `verifyCmd` mediante `spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 8000 })` para evitar problemas de escapado de comillas o rutas en `cmd.exe`.
2. **Reemplazo seguro en `skeleton_fill`:**
   - Leer el contenido actual de `targetFile`.
   - En el prompt a Ollama, enviar:
     1. Las firmas exportadas de los módulos importados por `targetFile` (usando `getImportsContext`).
     2. El contenido actual de `targetFile`.
     3. Las `instructions` de `functionName`.
   - Pedirle al modelo que devuelva el bloque de la función `functionName` implementada (o el archivo completo con esa única función rellenada, verificando que no haya borrado las demás firmas ni imports).
3. **Aplicación de `patch`:**
   - Soportar bloques `<<<<<<< SEARCH` / `=======` / `>>>>>>> REPLACE`, normalizando saltos de línea CRLF/LF (`\r\n` vs `\n`) para que nunca falle por diferencias de fin de línea en Windows.
4. **Persistencia de estado y Backups en memoria:**
   - Antes de iniciar los 3 intentos de una tarea, guardar en memoria el contenido previo de `targetFile` (`originalContent`).
   - Si un intento falla la validación, restaurar `originalContent` antes del siguiente intento.
   - Si una tarea pasa `verifyCmd`, actualizar `currentIndex` y `status: "done"` en `.automation/tasks.json`.
   - Agregar scripts en `package.json`: `"auto:map": "node .automation/repo-map.js"` y `"auto:run": "node .automation/runner.js"`.

---

## Tareas para Antigravity en este repositorio
1. Inspeccionar la estructura actual del repo (`package.json`, `server/`, `client/`, configuración de ESLint y scripts de test).
2. Crear `.automation/repo-map.js`, ejecutarlo y verificar que `.automation/REPO_EXPORTS.txt` capture correctamente los exports de backend y frontend.
3. Crear `.automation/runner.js` implementando los modos `literal`, `skeleton_fill`, `patch` y `port`, el manejo de CRLF en Windows, el runner con PowerShell + timeout, y el escalado 7B -> 14B.
4. Crear `.automation/COMPILER_PROMPT.md` y agregar `.automation/failed/` al `.gitignore`.
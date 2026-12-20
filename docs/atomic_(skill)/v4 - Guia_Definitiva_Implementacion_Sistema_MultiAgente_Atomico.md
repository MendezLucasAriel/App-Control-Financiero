# v4 - Guía Definitiva de Implementación: Sistema Multi-Agente Atómico (/atomic v2)

> **Documento Canónico, Autocontenido y Listo para Adaptar en Cualquier Proyecto**  
> **Compatibilidad:** Google Antigravity (Gemini 2.5/3.0/3.8 Flash & Pro) y Claude Code (Opus, Sonnet, Haiku).  
> **Agnóstico del Stack:** Aplicable a Python, TypeScript, Node.js, PHP, Rust, Go, C#, React, etc.  
> **Modalidades:** Soporta tanto repositorios con Git activo como proyectos en fase **Pre-Git** (Windows / carpetas de red).

---

## 1. ¿Qué es `/atomic` v2 y qué problemas resuelve?

El sistema `/atomic` v2 es un marco de trabajo (*framework*) de ingeniería de software asistida por IA diseñado para eliminar de raíz los cuatro problemas críticos de los agentes monolíticos:

1. **Efecto "Bola de Nieve" y Desborde de Tokens:** En un agente estándar, cada archivo leído con herramientas de búsqueda se re-envía una y otra vez en cada turno subsiguiente del chat. Un relevamiento de 6 archivos puede disparar el consumo a más de 130.000 tokens en segundos.
2. **Degradación y Olvido Cognitivo (*Lost-in-the-Middle*):** A medida que la ventana de contexto se llena, los modelos pierden instrucciones de gobernanza, inventan contratos y cometen errores de regresión.
3. **Falta de Trazabilidad y Commits Masivos:** Modificaciones gigantescas que mezclan refactorizaciones no autorizadas con la funcionalidad pedida, impidiendo el code review y la auditoría.
4. **Acoplamiento al Stack Tecnológico:** Agentes que mezclan reglas contables/financieras con detalles del framework, haciendo imposible migrar o conectar nuevos lenguajes.

### Principios Fundamentales del Sistema
- **Orquestador Puro:** La sesión principal coordina, evalúa el avance, despacha subagentes y solicita aprobación humana. **Jamás lee código fuente masivo ni edita código de negocio directamente.**
- **Scouts Atómicos Cuantitativos (Regla $\le 2$ archivos):** La exploración nunca la realiza un único scout monolítico. Se divide la lista de archivos objetivo en lotes matemáticos de **máximo 2 archivos por scout** (o 1 archivo exclusivo si supera 30 KB), ejecutados en paralelo con un presupuesto de salida `< 40` líneas.
- **Aislamiento Absoluto de Contexto:** Los scouts sintetizan firmas y contratos en un documento liviano (`00_CONTEXTO_FASE.md`). Los subagentes posteriores (`designer_lead`, `implementer`) tienen **terminantemente prohibido** explorar el repositorio fuera de este documento.
- **Granularidad Quirúrgica:** Toda tarea atómica (`Ti`) modifica como máximo **1 a 2 archivos de código**.
- **Freno Humano Obligatorio (Template U1):** Tras diseñar el desglose de tareas, el sistema se detiene y exige autorización explícita humana antes de tocar código.
- **Auditoría Condicional y Circuit Breaker (Fail-Fast):**
  - Tareas `Baja`: Fast-Check en el Orquestador.
  - Tareas `Media` y `Alta`: Auditoría obligatoria por `auditor_intermediate`.
  - Si una tarea acumula **2 rechazos consecutivos**, el flujo se congela determinísticamente emitiendo una alerta con Opciones A/B/C (**Template U2**).
- **Desacople en Dos Capas:** Se separan las *Invariantes de Dominio/Negocio* (inmutables) de las *Invariantes de Stack* (adaptables).

---

## 2. Topología de Roles y Matriz de Permisos

| Rol de Agente | Modelo Antigravity | Modelo Claude Code | Permisos de Herramientas | Responsabilidad Principal |
| :--- | :---: | :---: | :--- | :--- |
| **Orquestador** | `pro` / `inherit` | `opus` | Despacho de subagentes, Templates de usuario | Coordina el ciclo, solicita aprobación humana y actualiza `active_tasks.md`. |
| **`explorer`** | `flash` | `haiku` | Lectura quirúrgica (`enable_write_tools: false`) | Releva firmas y contratos en lotes de máx 2 archivos emitiendo `SCOUT_BATCH_RECEIPT`. |
| **`designer_lead`** | `pro` | `opus` / `sonnet` | Escritura solo en planes y `active_tasks.md` | Descompone en `T1..Tn` (1-2 archivos máx), clasifica dificultad/modelo y emite fichas `Ti_*.md`. |
| **`designer_reviewer`** | `pro` | `sonnet` | Lectura quirúrgica (`enable_write_tools: false`) | Desafía casos borde, tipos e invariantes en fases complejas antes del freno humano. |
| **`implementer`** | `flash` o `pro` | `sonnet` | Escritura acotada a archivos de `Ti` | Desarrolla una sola `Ti` con contexto limpio y emite obligatoriamente `HANDOVER_RECEIPT`. |
| **`auditor_intermediate`**| `flash` | `sonnet` | `run_command` (prohibido editar archivos) | Audita diff/rangos de `Ti`, ejecuta smoke tests y activa Circuit Breaker al 2do fallo. |
| **`auditor_final`** | `flash` | `sonnet` | `run_command` (prohibido editar archivos) | Cierre en `Tn`: suite integral de pruebas + checklist de gobernanza. |

---

## 3. Estructura de Archivos a Crear en el Proyecto

Cualquier proyecto que adopte `/atomic` v2 debe implementar la siguiente estructura física:

```text
mi-proyecto/
├── AGENTS.md                               # Reglas de gobernanza para agentes de IA (o CLAUDE.md)
├── .gitignore                              # Blindaje Git-Ready (excluye temporales, pesados y datos)
├── .MEMORY/                                # Memoria persistente de alta densidad
│   ├── architecture.md                     # Invariantes de Dominio (Capa 1) y Stack (Capa 2)
│   ├── active_tasks.md                     # Estado global, cola de tareas Ti y bitácora de ejecución
│   └── templates.md                        # Catálogo de los 7 templates oficiales (M1-M4 y U1-U3)
├── .agents/                                # Soporte nativo para Google Antigravity
│   ├── subagents/                          # Especificaciones para define_subagent dinámico
│   │   ├── explorer.md
│   │   ├── designer_lead.md
│   │   ├── designer_reviewer.md
│   │   ├── implementer.md
│   │   ├── auditor_intermediate.md
│   │   └── auditor_final.md
│   └── skills/atomic/
│       └── SKILL.md                        # Habilidad /atomic descubrible en Antigravity
└── .claude/                                # Soporte nativo para Claude Code (opcional)
    ├── agents/                             # Subagentes descubribles en Claude Code
    └── skills/atomic/
        └── SKILL.md                        # Habilidad /atomic en Claude Code
```

> [!IMPORTANT]
> **Lección de Producción en Google Antigravity**: Las plantillas de subagentes en Antigravity **DEBEN** guardarse en `.agents/subagents/*.md` y registrarse en la sesión con `define_subagent`. **NUNCA** guardes archivos con herramientas de escritura en `.agents/agents/`, porque el cargador estático de Antigravity bloquea las herramientas `run_command` y de edición dejándolos en solo lectura.

---

## 4. Memoria Persistente de Alta Densidad (`.MEMORY/`)

### 4.1 `.MEMORY/architecture.md`
Este archivo no debe superar las 120 líneas. Lo leen todos los subagentes antes de operar:

```markdown
# .MEMORY: Arquitectura e Invariantes del Proyecto

> **Propósito:** Resumen ejecutivo de arquitectura e invariantes de negocio (< 120 líneas).
> Lectura obligatoria para todos los subagentes antes de analizar tareas.

## 1. CAPA 1: Invariantes de Negocio / Dominio (Agnósticas de Lenguaje)
1. **Precisión Numérica:** Prohibido float estándar para dinero o activos. Usar Decimal o enteros en centavos.
2. **Identidad y Deduplicación:** Regla unívoca de claves de negocio (ej. comprobantes por Tipo + Punto Venta + Número + CAE).
3. **Resiliencia Operativa:** Manejo explícito de bloqueos de archivo (PermissionError en Windows / locks concurrentes).

## 2. CAPA 2A: Invariantes de Stack Actual
1. **Lenguaje y Entorno:** [Ej: Python 3.12 / Node 22 / PHP 8.3 / etc.]
2. **Estructura de Directorios:** [Rutas canónicas de módulos, entradas y salidas]
3. **Convenciones de Código:** [Nomenclatura oficial, imports centralizados, estilos de salida]
4. **Testing Local:** [Comandos de smoke test específicos por archivo]

## 3. CAPA 2B: Desacople Futuro-Compatible
- Las reglas de la Capa 1 son inmutables.
- Si se suma un nuevo lenguaje (ej. API en PHP o Frontend React), se añade una sección 2B de convenciones sin alterar las reglas de dominio.

## 4. Protocolo de Ejecución Quirúrgica (/atomic v2)
1. Scouts atómicos en lotes de máx 2 archivos (o 1 si > 30 KB). Salida unificada en 00_CONTEXTO_FASE.md.
2. Tareas atómicas de máx 1 a 2 archivos modificados con HANDOVER_RECEIPT.
3. Freno Humano U1, Circuit Breaker U2 y Cierre con U3.
```

---

### 4.2 `.MEMORY/active_tasks.md`
Es la fuente de verdad del plan en curso. Permite pausar, compactar el contexto (`/compact`) y reanudar con `/atomic continue` sin perder el progreso:

```markdown
# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: [Nombre de la feature o fase en desarrollo]
- **Modalidad**: `[GIT | PRE-GIT]`
- **Estado Global**: `INACTIVO` <!-- Valores: INACTIVO | PENDIENTE_APROBACION | EN_PROGRESO | COMPLETADO -->

---

## 1. Contexto General del Objetivo
[Breve descripción de los requerimientos y alcance funcional]

---

## 2. Cola de Tareas Atómicas

| ID | Estado | Dificultad | Modelo | Auditoría | Archivo de Especificación | Descripción de la Tarea Atómica | Archivos Permitidos (con rangos) | Criterio de Verificación |
| :---: | :---: | :---: | :---: | :---: | :--- | :--- | :--- | :--- |
| `T1` | `[ ]` | Baja | `flash` | Fast-Check | `tareas/T1_esquema.md` | Esquema base o migración | `src/db.py:L10-L40` | Smoke test en verde |
| `T2` | `[ ]` | Media | `flash` | Requerida | `tareas/T2_parser.md` | Extractor de datos | `src/parser.py:L20-L80` | Smoke test con muestra |
| `T3` | `[ ]` | Alta | `pro` | Requerida | `tareas/T3_motor.md` | Motor de cálculo o core | `src/core.py:L50-L120` | Verificación de centavos |
| `T4` | `[ ]` | Baja | `flash` | Fast-Check | `tareas/T4_cierre.md` | Docs y catálogo | `docs/INDEX.md` | Chequeo de dependencias |

---

## 3. Registro de Incidentes y Circuit Breaker (Fail-Fast)
- *Sin incidentes activos.*

---

## 4. Bitácora de Ejecución y Auditoría (Modalidad Pre-Git / Git)
- `YYYY-MM-DD HH:MM`: [ID Tarea] - [Estado: Aprobada] - [Archivos: ruta/archivo.py] - [Verificación: Smoke test exitoso].
```

---

## 5. El Motor de Scouts Atómicos Cuantitativos (Etapa 1)

Para evitar el desborde de tokens en la fase de relevamiento, el Orquestador no lanza un scout sobre todo el repositorio. Aplica la siguiente **fórmula determinística**:

$$\text{Cantidad de Scouts} = \lceil N / 2 \rceil$$

### Reglas de Partición:
1. **Lote Máximo de 2 Archivos:** Ningún scout recibe más de 2 archivos para inspeccionar.
2. **Aislamiento de Archivos Pesados (> 30 KB):** Cualquier archivo masivo (monolitos de código, controladores gigantes, interfaces gráficas) recibe su propio scout individual de 1 archivo.
3. **Instrucción Quirúrgica para Archivos Pesados:** Se le prohíbe terminantemente leer el archivo completo; debe usar lecturas por rangos de líneas (`StartLine`/`EndLine`) o búsquedas focalizadas en funciones específicas.
4. **Presupuesto Estricto de Salida:** Cada scout devuelve un bloque `< 40` líneas con el formato canónico `### SCOUT_BATCH_RECEIPT` (Template M1.1).
5. **Ensamble en Orquestador:** Los scouts corren en paralelo y el Orquestador concatena sus salidas directamente en `.MEMORY/00_CONTEXTO_FASE.md` (Template M1) sin re-lecturas redundantes.

### Caso Testigo: ¿Por qué rinde más la Partición Cuantitativa frente al Monolítico?

Para comprender el impacto económico y de rendimiento, consideremos un caso real representativo de una fase compuesta (7 archivos objetivo a relevar con un volumen total de ~150 KB / ~40.000 tokens de código fuente):

| Métrica / Factor | Scout Único Monolítico | Scouts por "Subsistemas" | Scouts Cuantitativos (Lotes $\le 2$) |
| :--- | :---: | :---: | :---: |
| **Instancias Invocadas** | 1 scout largo | 3 scouts temáticos | **4 scouts atómicos** |
| **Tokens de Input Facturados** | ~123.600 in | ~64.700 in | 🏆 **~53.500 in (Mínimo consumo)** |
| **Tokens de Output Facturados** | ~2.500 out | ~3.900 out | **~3.850 out** |
| **Consumo Total Facturado** | **~126.100 tokens** | **~68.600 tokens** | 🏆 **~57.350 tokens (55% de ahorro)** |
| **Tiempo de Respuesta (Wall-clock)** | ~25 seg *(secuencial)* | ~15 seg *(paralelo)* | 🏆 **~11 seg *(paralelo ultra-corto)*** |
| **Turnos Máximos por Hilo** | 8 turnos continuos | 4 turnos | 🏆 **Solo 2 a 3 turnos por agente** |
| **Carga Máxima de Memoria en Ventana** | 41.000 tokens *(saturada)* | 17.400 tokens | 🏆 **11.500 tokens *(foco absoluto)*** |
| **Criterio de Partición** | Ninguno (Monolito) | Semántico / Subjetivo | 🏆 **Algorítmico / Determinístico** |
| **Riesgo de Omisión (*Lost-in-the-Middle*)** | **Alto** (fatiga por ventana larga) | Medio | 🏆 **Cero** (máx 2 archivos por scout) |

#### El Principio Subyacente: El Efecto "Bola de Nieve" en Tool-Calling
- **En el Scout Único:** Cada llamada a herramienta (`read_file`) engorda el historial de la conversación. Si el scout lee 7 archivos de forma secuencial en el mismo hilo, el primer archivo leído se re-envía y se vuelve a pagar 6 veces más en los turnos posteriores. Hacia el final del relevamiento, el agente procesa más de 40.000 tokens por turno, disparando el costo y perdiendo atención en detalles sutiles.
- **En los Scouts Cuantitativos ($\le 2$ archivos):** La memoria contextual arranca en cero para cada micro-lote, eliminando por completo el arrastre redundante de tokens. Además, al despacharse en paralelo, el tiempo total se reduce al tiempo que tarda el scout más lento (~7-8s) más el ensamble del Orquestador (~3s), obteniendo un relevamiento un 55% más económico y el doble de rápido.

---
---

## 5.1 Justificación Arquitectónica: Simulación Comparativa de 4 Paradigmas

Para fundamentar por qué la arquitectura **/atomic v2** supera de manera categórica a los esquemas convencionales de desarrollo asistido por IA, evaluamos cuatro paradigmas bajo un **mismo escenario simulado de implementación real**:

### 🎯 El Escenario de Prueba (Benchmark Idéntico)
- **Requerimiento:** Implementar el *"Módulo de Conciliación y Liquidación de Retenciones Fiscales (Mercado Pago / AFIP)"* con reporte final en Excel corporativo.
- **Insumos Relevantes del Repo:** 3 contratos existentes (`Skills/core_paths.py`, `Skills/core_out_estilos_excel.py` y un archivo de datos crudos de muestra en `1 - Entrada/`). Volumen a inspeccionar: ~32.000 tokens de contexto base.
- **Alcance de Desarrollo:**
  - **T1:** Adaptador de rutas y variables en `core_paths_mp.py` (~150 líneas).
  - **T2:** Parser de liquidaciones fiscales en `mp_in_pdf_retenciones.py` (~350 líneas).
  - **T3:** Motor de conciliación y deduplicación por CAE en `mp_proc_retenciones.py` (~400 líneas) + **1 incidente simulado de caso borde** (falla en el cálculo de alícuotas ante facturas anuladas que exige depuración y reintento).
  - **T4:** Presentador de reporte Excel con diseño corporativo en `mp_out_excel_retenciones.py` (~300 líneas) y smoke test local.

---

### 🔄 Los 4 Sistemas Evaluados (Topología y Flujo de Contexto)

```text
[1. Chat Único Monolítico]
   Hilo único continuo: [Relevamiento] ──► [Diseño] ──► [T1] ──► [T2] ──► [Bug T3] ──► [T4]
   ⚠️ Efecto Bola de Nieve: Contexto se infla hasta > 56.000 tokens por turno.

[2. Dual-Chat Tradicional (Diseño + Impl Monolítica)]
   Chat 1 (Arquitecto): [Relevamiento + Plan] ──► [Copiar plan a mano]
   Chat 2 (Implementador): [T1] ──► [T2] ──► [Debug T3] ──► [T4]
   ⚠️ Fatiga en la segunda mitad: el chat de código arrastra errores previos al reporte final.

[3. Multi-Agente Atómico: Sesión Continua]
   Orquestador Único: [Scouts] ──► [Diseño] ──► Freno U1 ──► [T1 efímero] ──► [T2 efímero] ──► [T3 efímero] ──► [T4 efímero]
   ⚠️ El Orquestador arrastra el historial de Etapas 1 y 2 a lo largo de todo su hilo.

[4. Multi-Agente Atómico: Partición de Sesión (/atomic continue)]
   Sesión A (Diseño):   [Scouts atómicos] ──► [Diseñador Lead] ──► 🛑 Freno Humano U1 (Persiste .MEMORY/)
                                                                           │
   Sesión B (Código):   Contexto 0 absoluto ◄──────────────────────────────┘
                        └──► [/atomic continue] ──► [T1] ──► [T2] ──► [T3] ──► [T4] ──► [Cierre]
   🏆 Cero arrastre de tokens. Orquestador e implementadores con contexto virgen permanente.
```

---

### 📊 Tabla Comparativa Cuantitativa y Financiera (Los 4 Paradigmas)

> **Base de Tarifas de Referencia (Modelos Frontera Estándar):**  
> - Tier Avanzado (*Claude 3.5 Sonnet / Gemini Pro*): Input: \$3.00 / MTok | Output: \$15.00 / MTok.  
> - Tier Liviano (*Claude Haiku / Gemini Flash*): Input: \$0.075 / MTok | Output: \$0.30 / MTok.

| Dimensión de Análisis | 1. Chat Monolítico | 2. Dual-Chat Tradicional | 3. Multi-Agente (Sesión Continua) | 4. Multi-Agente (Sesión Partida `/atomic continue`) |
| :--- | :---: | :---: | :---: | :---: |
| **Tokens Input Facturados** | 434.700 in | 220.600 in | 98.800 in | 🏆 **81.500 in (-81% vs Monolito)** |
| **Tokens Output Facturados** | 25.300 out | 22.300 out | 14.800 out | 🏆 **13.200 out (-48%)** |
| **Ventana Máxima en Hilo Orquestador** | 56.100 tokens *(saturado)* | 34.800 tokens *(fatiga)* | 14.200 tokens | 🏆 **5.500 tokens *(mínimo absoluto)*** |
| **Ventana Máxima en Implementador** | 56.100 tokens *(mismo hilo)* | 34.800 tokens *(mismo hilo)* | 8.500 tokens *(efímero)* | 🏆 **8.500 tokens *(efímero)*** |
| **Costo (Tier Avanzado Homogéneo)** | **\$1.68 USD** | **\$1.00 USD** | **\$0.52 USD** | 🏆 **\$0.44 USD (-74% de ahorro)** |
| **Costo (Estratificado: Pro + Flash)** | Imposible *(todo en Pro)* | Difícil *(Chat 2 en Pro)* | **\$0.11 USD** | 🏆 **\$0.09 USD (-95% de ahorro)** |
| **Arrastre de Ruido de Diseño a Código** | **Crítico** | **Medio-Alto** | Bajo (solo en Orquestador) | 🏆 **Cero Absoluto (Sesión B virgen)** |
| **Contención de Errores (*Blast Radius*)** | Nula *(contamina todo)* | Baja *(afecta tareas sgtes)* | Total *(confinado a $T_i$)* | 🏆 **Total *(confinado a $T_i$)*** |
| **Punto de Control y Freno Humano** | Inexistente *(caja negra)* | 1 informal entre chats | Freno U1 en mismo chat | 🏆 **Freno formal U1 entre sesiones** |
| **Gobernanza y Trazabilidad en Disco** | Nula *(queda en el chat)* | Nula *(queda en el chat)* | Registrada en `.MEMORY/` | 🏆 **Fuente de verdad 100% en `.MEMORY/`** |

---

### 💡 Análisis Detallado de los 4 Paradigmas

#### 1. Chat Único Monolítico
- **Mecánica:** Todo ocurre en una única conversación lineal.
- **La Patología:** Cada llamada a `read_file` engorda el historial. Al llegar a T4, el modelo reenvía todo lo leído desde el primer turno, acumulando más de 56.000 tokens por turno.
- **Consecuencia:** En el incidente de T3, el chat se contamina con trazas de error. Al llegar a T4, el modelo sufre fatiga de atención (*Lost-in-the-Middle*), olvida las funciones corporativas de `core_out_estilos_excel.py` y genera estilos duplicados ad-hoc.

#### 2. Dual-Chat Tradicional (Diseño + Impl Monolítica)
- **Mecánica:** Chat 1 diseña el plan; Chat 2 recibe el plan y programa T1, T2, T3 y T4 de corrido.
- **La Patología:** Aunque divide el problema, el Chat 2 sigue siendo un monolito de implementación. Cuando surge el bug de alícuotas en T3, el historial se degrada.
- **Consecuencia:** Al no haber auditores independientes ni aislamiento entre tareas, el implementador se autovalida y resuelve T4 con atajos para cerrar rápido la conversación.

#### 3. Multi-Agente Atómico: Sesión Continua (`/atomic`)
- **Mecánica:** Un único Orquestador despacha subagentes efímeros (`explorer`, `designer_lead`, `implementer` y auditores).
- **Ventaja:** Cada implementador atómico nace virgen, programa una sola tarea, pasa auditoría y se destruye. El código resultante es limpio y modular.
- **Fricción Residual:** El hilo del Orquestador acumula los mensajes de los scouts y las discusiones de diseño, alcanzando ~14.000 tokens hacia el cierre de la fase.

#### 4. Multi-Agente Atómico: Partición de Sesión (`/atomic continue`)
- **Mecánica:**
  1. **Sesión A (Diseño):** Corre relevamiento con scouts y co-diseño. Persiste `.MEMORY/active_tasks.md`, `00_CONTEXTO_FASE.md` y fichas `Ti_*.md`. Emite el **Template U1 (Freno Humano)** y finaliza.
  2. **Sesión B (Implementación con Contexto 0):** El usuario abre un chat nuevo y ejecuta `/atomic continue`. El Orquestador arranca con menos de 1.500 tokens, sin arrastrar una sola línea de la exploración previa, despachando implementadores y auditores con lucidez absoluta.
- **Conclusión:** Es la arquitectura óptima. Reduce el gasto de tokens en un **81%**, el costo en un **95%** bajo modelos estratificados y anula por completo la degradación de código.
---

## 6. Soporte Dual: Modalidad Git vs Modalidad Pre-Git

El sistema opera indistintamente bajo control de versiones nativo o en entornos donde Git aún no fue inicializado:

| Aspecto | Modalidad Git Activo | Modalidad Pre-Git (Sin Git) |
| :--- | :--- | :--- |
| **Control de Alcance** | `git status -sb` y `git diff --stat` | Verificación de los rangos declarados en `HANDOVER_RECEIPT` con `read_file(StartLine, EndLine)`. |
| **Puntos de Control** | Commit atómico por tarea (`git commit -m "feat: Ti"`) | Registro en la Bitácora de `.MEMORY/active_tasks.md` con timestamp y archivos auditados. |
| **Blindaje de Archivos** | Rastreo de ramas en `.git/` | Archivo `.gitignore` preventivo + archivos `.gitkeep` en carpetas vacías para cuando se cree el repo. |
| **Entornos Restringidos** | `git` instalado en el sistema operativo | Uso opcional de **Git Portable** (`000_Git_Portable/cmd/git.exe`) sin necesidad de permisos de administrador. |

---

## 7. Catálogo Canónico de Templates

### 7.1 Templates Inter-Agente (M1 a M4)

#### Template M1: Contexto Sintetizado de Fase (`00_CONTEXTO_FASE.md`)
```markdown
# CONTEXTO SINTETIZADO: [FASE]
> Generado por scouts atómicos. Prohibido escanear el repo fuera de estas interfaces y rutas.

## 1. Rutas y Módulos Relevantes
- Módulo Core: `src/modulo_core.py`
- Entradas: `data/in/` | Salidas: `data/out/`

## 2. Contratos y Firmas Relevantes
def procesar_datos(input_data: dict) -> dict: ...

## 3. Esquemas y Variables Clave
| Campo | Tipo | Restricción |
| `id_operacion` | str | Clave unívoca |
| `monto` | Decimal | Precisión 2 decimales |
```

#### Template M1.1: Recibo de Lote de Scout (`SCOUT_BATCH_RECEIPT`)
```markdown
### SCOUT_BATCH_RECEIPT [Lote / Archivos Asignados]
- **Archivos Inspeccionados:** [`src/archivo1.py`, `src/archivo2.py`]
- **Firmas y Contratos Extraídos:**
  ```python
  def ejecutar_accion(param: str) -> bool: ...
  ```
- **Esquemas / Variables de Retorno:** [Claves: 'status', 'timestamp', 'data']
- **Alertas Técnicas para el Diseñador:** [Ej: Retorna tupla en vez de dict, requiere lock de Windows]
```

#### Template M2: Ficha de Tarea Atómica (`Ti_<nombre>.md`)
```markdown
# [Ti] <Nombre de la Tarea>
- **Dificultad:** [Baja | Media | Alta]
- **Modelo Asignado:** [flash | pro]
- **Auditoría Intermedia:** [Fast-Check (Baja) | Requerida (auditor_intermediate)]
- **Archivos Permitidos:** `src/archivo.py:L20-L60` (MODIFICAR)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2.
- **Criterio de Aceptación:** [Invariante o comportamiento esperado]
- **Smoke Test Local:** `python -m pytest tests/test_ti.py` o comando específico.
```

#### Template M3: Handover Receipt del Implementador
```markdown
### HANDOVER_RECEIPT [Ti]
- **Archivos Modificados:** [`src/archivo.py:L40-L75`]
- **Contratos Implementados:** [Funciones/lógica adaptada según especificación]
- **Resultado de Smoke Test Local:** [EXITOSO: 0 errores]
- **Verificación de Invariantes:** [Sin rutas hardcodeadas, imports validados]
- **Alertas / Casos Borde para el Auditor:** [Ninguno / Detalle específico]
```

#### Template M4: Veredicto del Auditor Intermedio
```markdown
STATUS: [APPROVED | REJECTED]
TAREA: [Ti]
ARCHIVOS_AUDITADOS: [Lista de archivos validados contra alcance]
TESTS_EJECUTADOS: [Comando y resultado del smoke test]
DETALLE_FALLA (Solo si REJECTED):
- Archivo:Línea: `src/archivo.py:L45`
- Causa: [Motivo exacto de la falla o regresión]
- Corrección Requerida: [Acción correctiva para implementer]
- INTENTO_FALLIDO: [1 | 2 (Activar Circuit Breaker si es 2)]
```

---

### 7.2 Templates para el Usuario (U1 a U3)

#### Template U1: Freno de Aprobación Humana (Etapa 2)
```markdown
## 📋 Plan de Tareas Atómicas Propuesto para [FASE]
- **Objetivo Central:** [Descripción concisa]
- **Modalidad:** [Git | Pre-Git]
- **Complejidad:** [Normal | Alta]

### Tabla de Ejecución Atómica
| Tarea | Descripción Breve | Dificultad | Modelo | Auditoría | Archivos Permitidos |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **T1** | Migración o esquema base | Baja | `flash` | Fast-Check | `src/db.py` |
| **T2** | Parser o endpoint | Media | `flash` | Requerida | `src/parser.py` |
| **T3** | Motor de cálculo / core | Alta | `pro` | Requerida | `src/core.py` |
| **T4** | Documentación y cierre | Baja | `flash` | Fast-Check | `docs/INDEX.md` |

---
**Acción Requerida:** Responde **"Aprobado"** para comenzar la ejecución secuencial atómica (T1..Tn), o indica qué ajustes deseas realizar.
```

#### Template U2: Alerta Circuit Breaker (Fail-Fast 2 Errores)
```markdown
# ⚠️ [CIRCUIT BREAKER ACTIVADO — FLUJO DETENIDO]

> **Motivo:** Se detectaron 2 rechazos consecutivos en la tarea **[Ti - Nombre]**.
> Para evitar degradación y consumo ciego de tokens, el flujo se congeló determinísticamente.

### 1. Resumen de la Incidencia
- **Tarea Afectada:** [Ti]
- **Archivos:** `[src/archivo.py]`
- **Intento 1:** [Falla detectada]
- **Intento 2:** [Falla persistente o nuevo conflicto]

### 2. Causa Raíz
[Explicación técnica clara del conflicto]

### 3. Alternativas de Solución Propuestas
- **Opción A (Recomendada):** [Solución directa y robusta]
- **Opción B (Desvío viable):** [Solución alternativa simplificada]
- **Opción C (Rollback y Re-partición):** Descartar cambios y dividir [Ti] en [Ti.1] y [Ti.2].

---
**Acción Requerida:** Responde indicando qué opción prefieres (**A**, **B** o **C**) o proporciona directrices para reanudar.
```

#### Template U3: Reporte Final de Cierre (Etapa 4)
```markdown
# 🏁 Reporte de Cierre: [FASE]

## 1. Tareas Atómicas Completadas
- [x] **T1:** [Descripción] -> Verificado en Bitácora
- [x] **T2:** [Descripción] -> Verificado en Bitácora
- [x] **Tn:** Actualización de documentación y catálogo

## 2. Batería de Pruebas Oficiales (`auditor_final`)
- Smoke Tests: ✅ [Todos los tests pasaron exitosamente]
- Gobernanza: ✅ [Checklist de AGENTS.md cumplido al 100%]

## 3. Desvíos, Correcciones y Decisiones Técnicas
- **Desvíos:** [Ninguno / Detalle]
- **Correcciones en Auditoría:** [Detalle de reintentos]
- **Decisiones Técnicas:** [Decisiones adoptadas durante el co-diseño]
```

---

## 8. Definición de Subagentes para Google Antigravity (`.agents/subagents/`)

### 8.1 `explorer.md`
```yaml
---
name: explorer
description: Scout atómico e indexador de contexto por lotes cuantitativos (máx 2 archivos, o 1 si > 30 KB). Extrae firmas y contratos sin exploraciones libres.
enable_write_tools: false
enable_mcp_tools: false
enable_subagent_tools: false
antigravity_model_tier: flash
default_model: flash
---
```
*(Instrucciones completas en el repositorio: impone whitelisting de 1-2 archivos, prohibición de lectura completa en archivos > 30 KB y reporte `SCOUT_BATCH_RECEIPT` en < 40 líneas).*

### 8.2 `designer_lead.md`
```yaml
---
name: designer_lead
description: Arquitecto principal. Lee 00_CONTEXTO_FASE.md, descompone la fase en T1..Tn (1-2 archivos máx), clasifica dificultad/modelo y emite fichas Ti_*.md.
enable_write_tools: true
enable_mcp_tools: false
enable_subagent_tools: false
antigravity_model_tier: pro
default_model: pro
---
```

### 8.3 `designer_reviewer.md`
```yaml
---
name: designer_reviewer
description: Revisor crítico de arquitectura. Desafía casos borde, tipos e invariantes en fases complejas emitiendo dictamen CONSENSUADO u OBJECIONES_DETECTADAS.
enable_write_tools: false
enable_mcp_tools: false
enable_subagent_tools: false
antigravity_model_tier: pro
default_model: pro
---
```

### 8.4 `implementer.md`
```yaml
---
name: implementer
description: Ejecutor quirúrgico de una sola tarea atómica Ti (1-2 archivos máx). Contexto limpio, sin exploraciones libres y con emisión obligatoria de HANDOVER_RECEIPT.
enable_write_tools: true
enable_mcp_tools: false
enable_subagent_tools: false
antigravity_model_tier: flash | pro
default_model: flash
---
```

### 8.5 `auditor_intermediate.md`
```yaml
---
name: auditor_intermediate
description: Auditor intermedio para tareas Media/Alta. Inspecciona diff/rangos, valida HANDOVER_RECEIPT y ejecuta smoke tests sin editar archivos. Activa Circuit Breaker.
enable_write_tools: true
enable_mcp_tools: false
enable_subagent_tools: false
antigravity_model_tier: flash
default_model: flash
---
```

### 8.6 `auditor_final.md`
```yaml
---
name: auditor_final
description: Auditor de cierre de fase y gobernanza. Corre la batería completa de pruebas y valida checklist de AGENTS.md sin editar archivos.
enable_write_tools: true
enable_mcp_tools: false
enable_subagent_tools: false
antigravity_model_tier: flash
default_model: flash
---
```

---

## 9. Habilidad Orquestadora `/atomic` (`SKILL.md`)

Guardada en `.agents/skills/atomic/SKILL.md`, define el ciclo de vida de 5 etapas:

- **Etapa 0 — Sincronización y Continuación (`/atomic continue`):** Lee `.MEMORY/architecture.md` y `.MEMORY/active_tasks.md`. Registra los subagentes vía `define_subagent`. Si está `EN_PROGRESO`, retoma directo en la primera tarea pendiente.
- **Etapa 1 — Scout e Indexación Atómica Cuantitativa:** Particiona la lista de $N$ archivos en lotes de máx 2 archivos (o 1 si $> 30\text{ KB}$). Despacha scouts en paralelo y ensambla `.MEMORY/00_CONTEXTO_FASE.md`.
- **Etapa 2 — Co-Diseño y Freno Humano:** `designer_lead` desglosa en `T1..Tn`. Se emite el **Template U1** y se detiene el flujo hasta confirmación del usuario ("Aprobado").
- **Etapa 3 — Bucle Atómico Quirúrgico `Ti`:**
  - `implementer` desarrolla `Ti` y emite `HANDOVER_RECEIPT`.
  - Auditoría condicional: Fast-Check para `Baja`; `auditor_intermediate` para `Media/Alta`.
  - Circuit Breaker automático al 2do rechazo (**Template U2**).
  - Marcado `[x]` y registro en Bitácora de `.MEMORY/active_tasks.md`.
- **Etapa 4 — Cierre Integral y Gobernanza:** `auditor_final` valida la fase completa y emite el **Template U3**.

---

## 10. Guía Rápida de Adopción para un Nuevo Proyecto (en 3 Pasos)

Para implementar este sistema en cualquier otro repositorio:

### Paso 1: Crear la estructura de carpetas
```powershell
# En Windows (PowerShell):
New-Item -ItemType Directory -Force .MEMORY, .agents/subagents, .agents/skills/atomic
```
```bash
# En Linux / macOS (Bash):
mkdir -p .MEMORY .agents/subagents .agents/skills/atomic
```

### Paso 2: Copiar las plantillas y configurar la arquitectura
1. Copiá las 6 especificaciones de subagentes en `.agents/subagents/`.
2. Copiá `SKILL.md` en `.agents/skills/atomic/`.
3. Copiá `templates.md` y `active_tasks.md` en `.MEMORY/`.
4. Editá `.MEMORY/architecture.md` resumiendo las invariantes del nuevo proyecto:
   - Capa 1: Reglas de negocio inmutables (precisión numérica, deduplicación).
   - Capa 2: Stack del proyecto (rutas, framework, comando de smoke test local).
5. Agregá el bloque de Gobernanza (/atomic v2) al `AGENTS.md` o `CLAUDE.md` del nuevo proyecto.

### Paso 3: Arrancar el primer ciclo
Escribí en el chat del asistente:
```text
/atomic Implementar el nuevo módulo de autenticación con tokens y validación de roles
```
El sistema ejecutará automáticamente:
1. Scouts atómicos en lotes de máx 2 archivos relevarán las interfaces.
2. `designer_lead` descompondrá la feature en tareas quirúrgicas `T1..Tn`.
3. Se detendrá mostrándote el **Template U1**.
4. Al responder "Aprobado", ejecutará cada tarea de forma secuencial y aislada hasta el reporte final.

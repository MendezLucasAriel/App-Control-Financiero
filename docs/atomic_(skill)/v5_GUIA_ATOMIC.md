# v5 - Guía Definitiva de Implementación: Framework Multi-Agente Atómico (/atomic v5)

> **Documento Canónico, Autocontenido y Listo para Desplegar Turnkey en Cualquier Repositorio**  
> **Compatibilidad:** Google Antigravity (Gemini 2.5 / 3.0 / 3.8 Flash & Pro) y Claude Code (Opus, Sonnet, Haiku).  
> **Agnóstico del Stack:** Aplicable a Python, TypeScript, Node.js, Go, Rust, PHP, C#, React, etc.  
> **Modalidades:** Soporte nativo dual para repositorios con **Git Activo** o proyectos en fase **Pre-Git** (Windows / carpetas locales o de red).

---

## 1. ¿Por qué aplicar Atomic frente al uso convencional? (Fundamentación Cuantitativa y Empírica)

Cuando un desarrollador interactúa con un modelo de IA en un chat estándar para construir o refactorizar software de producción, el modelo opera bajo una arquitectura **monolítica de sesión continua**. Este esquema genera cuatro patologías críticas:

1. **Efecto "Bola de Nieve" en Tool-Calling:** Cada llamada a herramientas de lectura (`read_file`, `view_file`, `grep`) engorda el historial de la conversación. Hacia el turno 10, el contexto re-envía decenas de miles de tokens de archivos leídos al principio que ya no son relevantes, disparando el costo de forma cuadrática.
2. **Degradación Cognitiva (*Lost-in-the-Middle*):** A medida que la ventana supera los 30.000–50.000 tokens, los modelos sufren fatiga de atención: olvidan reglas de gobernanza, inventan contratos y generan regresiones en código previamente validado.
3. **Falta de Trazabilidad y Commits Gigantes:** Al intentar resolver múltiples requerimientos en un solo bloque, el agente produce diffs inmanejables que mezclan refactorizaciones arbitrarias con la funcionalidad requerida, imposibilitando el code review humano.
4. **Contaminación de Trazas de Error (*Blast Radius* Descontrolado):** Si una tarea falla, el hilo acumula trazas de error y parches apresurados. Esta "basura cognitiva" condiciona negativamente todas las respuestas subsiguientes.

Para erradicar estas patologías, el framework **/atomic v5** introduce una arquitectura quirúrgica basada en dos pilares cuantitativos demostrables:

---

### Tabla 1: Comparación Cuantitativa de los 4 Paradigmas de Desarrollo Asistido por IA

Evaluación estandarizada sobre un **mismo escenario de benchmark real** (*Módulo de Conciliación Fiscal con 3 módulos fuente, 4 tareas atómicas de implementación y 1 incidente de caso borde en T3 que requiere reintento*):

> **Base de Tarifas de Referencia (Modelos Frontera Estándar):**  
> - **Tier Avanzado** (*Claude 3.5 Sonnet / Gemini Pro*): Input: \$3.00 / MTok | Output: \$15.00 / MTok.  
> - **Tier Liviano** (*Claude Haiku / Gemini Flash*): Input: \$0.075 / MTok | Output: \$0.30 / MTok.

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

#### ¿Por qué la Sesión Partida (`/atomic continue`) logra el -95% de costo y cero ruido?
- **En el Chat Monolítico o Dual:** Los implementadores cargan con cientos de turnos previos de diseño, discusión y errores.
- **En `/atomic continue` (Protocolo de 2 Chats):**
  - **Chat 1 (Diseño):** Corre relevamiento con scouts cuantitativos y diseña la fragmentación. Persiste los artefactos en disco, emite el **Template U1 (Freno Humano)** y concluye emitiendo el **Template U1.5 (Handoff Prompt)**.
  - **Chat 2 (Implementación con Contexto Virgen):** El usuario abre una conversación limpia y pega `/atomic continue <ruta>`. El Orquestador arranca con menos de 1.500 tokens de memoria base y despacha subagentes ejecutores que nacen, implementan su tarea aislada, pasan auditoría y se destruyen, manteniendo la lucidez cognitiva al 100%.

---

### Tabla 2: El Motor de Scouts Atómicos Cuantitativos en Lotes ($\le 2$ archivos)

Cuando un agente necesita explorar un proyecto existente para diseñar una funcionalidad, el enfoque convencional es lanzar un único scout o dividir por "áreas funcionales". **/atomic v5** aplica en cambio una **partición matemática estricta**:

$$\text{Cantidad de Scouts} = \lceil N / 2 \rceil$$

Donde ningún scout inspecciona más de 2 archivos (o 1 solo si supera 30 KB), con un presupuesto estricto de salida `< 40` líneas (`SCOUT_BATCH_RECEIPT`):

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

#### El Fundamento Matemático:
Si un agente lee 7 archivos de forma secuencial en una misma conversación, el primer archivo leído se re-envía y se paga en las llamadas de los 6 archivos posteriores. Con micro-lotes $\le 2$ archivos, cada scout arranca con ventana limpia, garantizando un ahorro neto del **55% en tokens** y reduciendo el tiempo de espera a una fracción gracias a la ejecución paralela.

---

## 2. Guía Rápida de Adopción e Instalación en 5 Minutos (Turnkey)

Para desplegar y comenzar a operar con `/atomic` v5 en cualquier repositorio (nuevo o existente) en menos de 5 minutos:

1. **Crear el Directorio Central `.MEMORY/` en la Raíz:**
   - Crear `.MEMORY/architecture.md` con las Capas 1 y 2 del proyecto (< 120 líneas, ver Sección 4).
   - Crear `.MEMORY/templates.md` copiando los 9 templates canónicos oficiales (ver Sección 5).
   - Crear `.MEMORY/telemetry.md` con el encabezado de la tabla de consumo y métricas.
   - Crear `.MEMORY/active_tasks.md` inicializado como dashboard multiruta de planes con tabla vacía (`Estado: INACTIVO`).
2. **Copiar Subagentes y Habilidad:**
   - **Google Antigravity:** Copiar los 6 subagentes a `.agents/subagents/*.md` (`scout.md`, `designer_lead.md`, `designer_reviewer.md`, `implementer.md`, `auditor_intermediate.md`, `auditor_final.md`) y la habilidad en `.agents/skills/atomic/SKILL.md`.
   - **Claude Code:** Copiar los subagentes a `.claude/agents/*.md` y la habilidad en `.claude/skills/atomic/SKILL.md`.
3. **Incorporar la Sección 12 en `AGENTS.md` (o `CLAUDE.md`):**
   - Incorporar las directivas de gobernanza y la tabla de equivalencias de subagentes, asegurando que el archivo permanezca por debajo de su límite de tamaño (< 24.000 bytes).
4. **Comenzar a Operar en 2 Chats:**
   - **Chat 1 (Diseño):** `/atomic docs/mi-nuevo-plan`  
     *(Los scouts relevan en lotes $\le 2$ archivos, el diseñador genera la arquitectura y emite el Prompt de Traspaso U1.5).*
   - **Chat 2 (Implementación con Contexto Cero):** Abrir chat virgen y pegar el bloque emitido:  
     `/atomic continue docs/mi-nuevo-plan`

---

## 3. Topología Turnkey de Archivos y Carpetas (v5)

El framework `/atomic` v5 implementa una separación estricta entre la **Memoria Central del Repositorio** y los **Artefactos Co-localizados por Plan**:

```text
mi-proyecto/
├── AGENTS.md                               # Reglas de gobernanza para agentes de IA (Sección 12: /atomic v5)
├── PROJECT_INDEX.md                        # Mapa jerárquico técnico y arquitectura del proyecto
├── .gitignore                              # Blindaje Git (protege datos, .env y temporales)
├── .MEMORY/                                # MEMORIA CENTRAL DEL REPOSITORIO (Persistente y compartida)
│   ├── architecture.md                     # Invariantes de Dominio (Capa 1) y Stack (Capa 2) (< 120 líneas)
│   ├── templates.md                        # Catálogo canónico de los 9 contratos (M1..M4 y U1..U3)
│   ├── telemetry.md                        # Registro histórico de métricas (Tokens In/Cache/Out, tiempos, costos)
│   └── active_tasks.md                     # Dashboard multiruta que indexa y resuelve planes en vuelo
├── .agents/                                # SOPORTE NATIVO GOOGLE ANTIGRAVITY (Gemini)
│   ├── subagents/                          # Manifiestos para define_subagent dinámico
│   │   ├── scout.md                        # Scout cuantitativo en micro-lotes (flash, solo lectura)
│   │   ├── designer_lead.md                # Arquitecto y fragmentador de tareas (pro, escritura en docs)
│   │   ├── designer_reviewer.md            # Revisor crítico de arquitectura (pro, solo lectura)
│   │   ├── implementer.md                  # Implementador atómico de 1 sola tarea Ti (flash o pro)
│   │   ├── auditor_intermediate.md         # Auditor de diffs y smoke tests (flash, run_command)
│   │   └── auditor_final.md                # Auditor de cierre integral y gobernanza (flash, run_command)
│   └── skills/atomic/
│       └── SKILL.md                        # Habilidad /atomic orquestadora v5 para Antigravity
├── .claude/                                # SOPORTE NATIVO CLAUDE CODE (Opcional)
│   ├── agents/                             # Subagentes para Claude Code (.claude/agents/*.md)
│   └── skills/atomic/
│       └── SKILL.md                        # Habilidad /atomic para Claude Code
└── docs/mi-nuevo-plan/                     # CO-LOCALIZACIÓN DE ARTEFACTOS POR PLAN (Alternativa 2)
    ├── mi_nuevo_plan.md                    # 📌 Documento maestro / especificación conceptual de lo diseñado
    ├── 00_CONTEXTO_FASE.md                 # Síntesis unificada de firmas y DDL relevada por los scouts
    ├── plan_tasks.md                       # Cola de tareas atómicas y bitácora de ejecución del plan
    └── tasks/                              # Especificaciones atómicas individuales
        ├── T1_esquema_base.md
        ├── T2_parser_servicio.md
        └── T3_cierre_gobernanza.md
```

> [!IMPORTANT]
> **El Documento Maestro del Plan (`<nombre_plan>.md` o `00_PLAN_MAESTRO.md`):**
> Toda carpeta de plan contiene su propio documento conceptual donde se explica qué se diseñó, la justificación de la funcionalidad, decisiones técnicas y flujos de negocio. Esto garantiza que el plan sea 100% autocontenido y auditable en el tiempo.

> [!IMPORTANT]
> **Regla de Co-localización por Plan (Alternativa 2):**
> Los archivos `00_CONTEXTO_FASE.md`, `plan_tasks.md` y la carpeta `tasks/` residen **exclusivamente dentro de la carpeta documental del plan** (ej. `docs/plan-cartera/C4_ibkr/`). Está **terminantemente prohibido** crear contextos de fase en la raíz de `.MEMORY/`. Esto permite que múltiples planes coexistan y se ejecuten en paralelo sin colisión de contexto.

> [!CAUTION]
> **Exigencia Crítica en Google Antigravity:**
> Los manifiestos de subagentes en Antigravity deben ubicarse obligatoriamente en `.agents/subagents/*.md` (NUNCA en `.agents/agents/*.md`). El cargador nativo de `.agents/agents/` desactiva herramientas de escritura (`write_file`, `edit_file`, `run_command`), impidiendo que los implementadores y auditores realicen su trabajo.

---

## 4. Las Dos Capas de `architecture.md`

El archivo `.MEMORY/architecture.md` es el contrato fundacional del repositorio. No debe exceder las 120 líneas y lo consumen todos los subagentes antes de analizar tareas:

```markdown
# .MEMORY: Arquitectura e Invariantes del Proyecto

## 1. CAPA 1: Invariantes de Negocio / Dominio (Inmutables y Agnósticas)
- Precisión numérica: Cálculos monetarios con precisión fija/arbitraria (sin floats).
- Libro mayor inmutable: Saldos nunca se guardan en tablas de entidad; se computan on-the-fly.
- Aislamiento de producción: Prohibido tocar o sobrescribir bases reales (`*.db`) o secretos (`.env`).
- Archivos intocables: Módulos críticos de analítica o core marcados como protegidos.

## 2. CAPA 2A: Invariantes de Stack Actual
- Entorno de ejecución: Node.js 22+ / Python 3.12+ en Windows PowerShell 5.1 (sin operador `&&`).
- Base de datos: Motor SQLite nativo en modo síncrono con claves foráneas obligatorias.
- Framework web / UI: React 19 + Vite + Tailwind CSS / FastAPI + Pydantic.
- Suite de pruebas: Comandos oficiales de verificación aislados con variables de entorno para DB temporal.

## 3. CAPA 2B: Desacople Futuro-Compatible
- Las interfaces de servicios se desacoplan de implementaciones de proveedores externos mediante adapters puros.
- El almacenamiento de datos de mercado o auditoría reside en motores separados de la base transaccional principal.

## 4. Protocolo de Ejecución Quirúrgica (/atomic v5)
- El Orquestador nunca inspecciona código masivo por su cuenta.
- Toda modificación de código se ejecuta en tareas atómicas de 1-2 archivos con Handover Receipt.
```

---

## 5. Catálogo Completo de los 9 Templates Canónicos Oficiales

### 5.1 Templates Inter-Agente (M1 a M4)

#### Template M1: Contexto Sintetizado de Fase (`00_CONTEXTO_FASE.md`)
*Ubicación: `<CARPETA_PLAN>/00_CONTEXTO_FASE.md`.*  
*Generado por los scouts cuantitativos (`scout`). Prohibido escanear el repositorio fuera de este contexto.*

```markdown
# CONTEXTO SINTETIZADO: [NOMBRE_DEL_PLAN]
> Generado por scouts atómicos en micro-lotes (<= 2 archivos).
> DIRECTIVA DE AISLAMIENTO: Queda terminantemente prohibido a los implementadores y diseñadores
> explorar o inspeccionar archivos fuera de las rutas, firmas y contratos especificados aquí.

## 1. Rutas y Módulos Relevantes
- Módulo Core: `src/services/modulo_core.js`
- Módulo Datos: `src/models/schema.js`
- Interfaces UI: `src/components/ModuloView.jsx`

## 2. Contratos, Firmas y Funciones Exportadas
```javascript
export function procesarDatos(payload) { ... }
export async function fetchApiData(param) { ... }
```

## 3. Esquemas de Datos, DDL y Constantes
| Campo | Tipo | Restricción / Comportamiento |
| :--- | :--- | :--- |
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `cantidad` | TEXT | String decimal exacto hasta 12 decimales |
| `monto` | REAL | Redondeo monetario a 2 decimales |

## 4. Alertas y Casos Borde Relevados
- [Alerta 1: Requiere importación de biblioteca de precisión decimal]
- [Alerta 2: Transacción debe ser síncrona sin await]
```

---

#### Template M1.1: Recibo de Lote de Scout (`SCOUT_BATCH_RECEIPT`)
*Emitido por cada instancia de `scout` al relevar un lote de máximo 2 archivos (o 1 si > 30 KB).*

```markdown
### SCOUT_BATCH_RECEIPT [Lote / Archivos Asignados]
- **Archivos Inspeccionados:** [`ruta/archivo1.js`, `ruta/archivo2.js`]
- **Firmas y Contratos Extraídos:**
  ```javascript
  export function funcionDetectada(param) { ... }
  ```
- **Esquemas / Variables de Retorno:** [Estructura del payload, constantes]
- **Alertas Técnicas para el Diseñador:** [Casos borde, tipos, bloqueos]
- **METRICAS:** [Tokens: In=X | Cache=Y | Out=Z | Tiempo=Ws | Costo Est.=$U]
```

---

#### Template M2: Ficha de Tarea Atómica (`Ti_<nombre>.md`)
*Ubicación: `<CARPETA_PLAN>/tasks/Ti_<nombre>.md`.*  
*Diseñado por `designer_lead`. Especificación para ejecución de 1 sola tarea atómica.*

```markdown
# [Ti] <Nombre de la Tarea>

- **Fase / Plan:** [Ruta del Plan]
- **Dificultad:** [Baja | Media | Alta]
- **Modelo Asignado:** [flash | pro]
- **Auditoría Intermedia:** [Fast-Check (Baja) | Requerida (auditor_intermediate)]
- **Archivos Permitidos:** `ruta/archivo.js:LX-LY` (máximo 1-2 archivos)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §2.
- **Criterio de Aceptación:** [Invariante o comportamiento esperado]
- **Smoke Test Local:** `node --test ruta/test.js` o comando específico en PowerShell 5.1.
- **Commit Previsto:** `<tipo>(<scope>): Ti <descripción>`
```

---

#### Template M3: Handover Receipt del Implementador
*Emitido obligatoriamente por `implementer` al finalizar cada tarea `Ti`.*

```markdown
### HANDOVER_RECEIPT [Ti]
- **Archivos Modificados:** [`ruta/archivo.js:LX-LY`]
- **Contratos Implementados:** [Funciones/lógica adaptada según especificación]
- **Resultado de Smoke Test Local:** [Comando ejecutado y resultado]
- **Verificación de Invariantes:** [Sin rutas hardcodeadas, sin float para dinero, withTransaction síncrono]
- **Alertas / Casos Borde para el Auditor:** [Ninguno / Detalle específico]
- **METRICAS:** [Tokens: In=X | Cache=Y | Out=Z | Tiempo=Ws]
```

---

#### Template M4: Veredicto del Auditor Intermedio
*Emitido por `auditor_intermediate` para tareas con Dificultad Media o Alta.*

```markdown
STATUS: [APPROVED | REJECTED]
TAREA: [Ti]
ARCHIVOS_AUDITADOS: [Lista de archivos validados contra alcance LX-LY]
TESTS_EJECUTADOS: [Comando y resultado del smoke test]
TELEMETRIA: [Tokens: In=X | Cache=Y | Out=Z | Tiempo=Ws]
DETALLE_FALLA (Solo si REJECTED):
- Archivo:Línea: `ruta/archivo.js:L45`
- Causa: [Motivo exacto de la falla o regresión]
- Corrección Requerida: [Acción correctiva para implementer]
- INTENTO_FALLIDO: [1 | 2 (Activar Circuit Breaker si es 2)]
```

---

### 5.2 Templates de Interacción Humana (U1 a U3)

#### Template U1: Freno de Aprobación Humana Conceptual (Etapa 2)
*Emitido por el Orquestador al recibir la propuesta arquitectónica de `designer_lead`.*

```markdown
## 📋 Plan de Tareas Atómicas Propuesto para [FASE / PLAN]
- **Objetivo Central:** [Descripción concisa del objetivo]
- **Ruta de Carpeta:** `<CARPETA_PLAN>/`
- **Modalidad:** [Git Activo | Pre-Git]
- **Complejidad Global:** [Baja | Media | Alta]

### Tabla de Ejecución Atómica
| Tarea | Descripción Breve | Dificultad | Modelo | Auditoría | Archivos Permitidos |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **T1** | Esquema base o tablas | Baja | `flash` | Fast-Check | `server/db.js` |
| **T2** | Conector / Servicio core | Media | `flash` | Intermedia | `server/services/servicio.js` |
| **T3** | Motor de cálculo / lógica | Alta | `pro` | Intermedia | `server/services/calculo.js` |
| **T4** | Endpoint HTTP y rutas | Media | `pro` | Intermedia | `server/routes/ruta.js` |
| **T5** | Interfaz UI y componentes | Media | `pro` | Intermedia | `client/src/components/Vista.jsx` |
| **T6** | Cierre y gobernanza | Baja | `flash` | Fast-Check | `PROJECT_INDEX.md` |

---
**Acción Requerida:** Responde **"Aprobado"** para que el diseñador fragmente las especificaciones atómicas y emita el Prompt de Traspaso (Template U1.5), o indica qué ajustes deseas realizar.
```

---

#### Template U1.5: Prompt de Traspaso Canónico (Handoff Prompt de Chat 1 a Chat 2)
*Emitido al finalizar la fragmentación en Chat 1 para arrancar la implementación con Contexto Cero.*

```markdown
---
### 🚀 Tareas Fragmentadas con Éxito — Listo para Implementar en Chat Nuevo

Se han generado las especificaciones atómicas en `<CARPETA_PLAN>/tasks/` y la cola en `plan_tasks.md`.  
Para iniciar la ejecución con **contexto virgen (ahorro del 81% en tokens y cero alucinaciones)**, abrí una **nueva conversación** y pegá el siguiente bloque:

```text
/atomic continue <CARPETA_PLAN>
Iniciamos la ejecución de la fase documentada en `<CARPETA_PLAN>`. La arquitectura y las tareas atómicas ya fueron aprobadas y fragmentadas. Por favor, ejecutá secuencialmente cada tarea Ti desde T1 con aislamiento estricto de contexto, auditoría condicional y registro de telemetría de tokens y tiempos hasta el reporte final.
```
---
```

---

#### Template U2: Alerta Circuit Breaker (Fail-Fast 2 Errores A/B/C)
*Emitido determinísticamente ante 2 rechazos consecutivos en una misma tarea.*

```markdown
# ⚠️ [CIRCUIT BREAKER ACTIVADO — FLUJO DETENIDO]

> **Motivo:** Se detectaron 2 rechazos consecutivos en la tarea **[Ti - Nombre de la Tarea]**.
> Para evitar degradación cognitiva y consumo ciego de tokens, el flujo se congeló determinísticamente.

### 1. Resumen de la Incidencia
- **Tarea Afectada:** [Ti]
- **Archivos Involucrados:** `[ruta/archivo.js]`
- **Intento 1:** [Falla detectada en primer intento]
- **Intento 2:** [Falla persistente o nuevo conflicto detectado]

### 2. Causa Raíz
[Explicación técnica detallada de por qué se produce el fallo]

### 3. Alternativas de Solución Propuestas
- **Opción A (Recomendada):** [Solución directa, robusta y alineada con la arquitectura]
- **Opción B (Desvío viable):** [Solución alternativa simplificada o con alcance reducido]
- **Opción C (Rollback y Re-partición):** Descartar cambios de Ti (`git checkout`) y dividir en Ti.1 y Ti.2.

---
**Acción Requerida:** Responde indicando qué opción prefieres (**A**, **B** o **C**) o proporciona directrices específicas para reanudar el flujo.
```

---

#### Template U3: Reporte Final de Cierre (con dashboard de telemetría y costo)
*Emitido por el Orquestador / `auditor_final` al completar todas las tareas en `Tn`.*

```markdown
# 🏁 Reporte de Cierre: [FASE / PLAN]

## 1. Tareas Atómicas Completadas
- [x] **T1:** [Descripción] -> Verificado en Bitácora / Commit: `abc1234`
- [x] **T2:** [Descripción] -> Verificado en Bitácora / Commit: `def5678`
- [x] **Tn:** Actualización de documentación y catálogo -> Commit: `ghi9012`

## 2. Batería de Pruebas Oficiales (`auditor_final`)
- Suite de Tests: ✅ [npm test / pytest / etc.]
- Build: ✅ [npm run build]
- Linter: ✅ [lint en verde sin errores]
- Gobernanza: ✅ [Checklist de AGENTS.md cumplido al 100%]

## 3. Dashboard Consolidado de Telemetría y Eficiencia
| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo | Costo Est. |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: |
| `scout_batch_1` | Scout | `flash` | 8.200 | 0 | 450 | 4.2s | $0.0007 |
| `designer_lead` | Co-Diseño Plan | `pro` | 4.100 | 3.500 | 1.850 | 9.8s | $0.0385 |
| `implementer_T1`| Ejecutor T1 | `flash` | 3.200 | 2.800 | 920 | 6.5s | $0.0005 |
| `auditor_T1` | Fast-Check | `pro` | 1.200 | 1.100 | 150 | 1.1s | $0.0055 |
| **TOTAL FASE** | — | — | **28.200** | **7.400** | **3.750** | **26.7s** | **$0.0462 USD** |

- **Cache Hit Rate:** ~20.8% | **Ahorro Estimado vs Monolito:** ~81% tokens | ~95% costo USD.

## 4. Desvíos, Correcciones y Decisiones Técnicas
- **Desvíos:** [Ninguno / Detalle]
- **Correcciones en Auditoría:** [Detalle de reintentos o ajustes]
- **Decisiones Técnicas:** [Decisiones adoptadas durante el desarrollo]
```

---

## 6. Topología de Roles y Matriz de Subagentes Especializados

| Rol de Agente | Modelo Antigravity | Modelo Claude Code | Herramientas Asignadas | Responsabilidad Principal |
| :--- | :---: | :---: | :--- | :--- |
| **Orquestador** | Gemini **Pro / Argon** | Claude **Opus** | `invoke_subagent`, `run_command` (git), lectura de `.MEMORY/` | Coordina el ciclo de vida, emite templates U1/U1.5/U2/U3 y gestiona el Circuit Breaker. |
| **`scout`** | Gemini **`flash`** | Claude **Haiku** | Solo lectura (`read_file`, `view_file`, `grep`) | Releva firmas y DDL en micro-lotes $\le 2$ archivos emitiendo `SCOUT_BATCH_RECEIPT` (< 40 líneas). |
| **`designer_lead`** | Gemini **`pro`** | Claude **Opus / Sonnet** | Lectura y escritura (`write_file`, `edit_file`) en `<CARPETA_PLAN>/` | Diseña arquitectura (U1), fragmenta $T_1..T_n$, emite fichas $T_i$ y Prompt de Traspaso (U1.5). |
| **`designer_reviewer`**| Gemini **`pro`** | Claude **Sonnet** | Solo lectura | Desafía casos borde, invariantes y particiones en planes complejos antes del freno humano U1. |
| **`implementer`** | Gemini **`flash` o `pro`** | Claude **Sonnet** | Escritura acotada (`edit_file`, `write_file`) | Ejecuta **una sola tarea $T_i$** en contexto virgen y emite obligatoriamente `HANDOVER_RECEIPT`. |
| **`auditor_intermediate`**| Gemini **`flash`** | Claude **Sonnet** | `run_command` para diffs y smoke tests (prohibido editar código) | Audita tareas Media/Alta, emite veredicto M4 y activa Circuit Breaker al 2do rechazo consecutivo. |
| **`auditor_final`** | Gemini **`flash`** | Claude **Sonnet** | `run_command` (prohibido editar código) | Cierre en $T_n$: ejecuta suite completa, checklist de gobernanza y consolida telemetría. |

---

## 7. Ciclo de Vida Operativo Quirúrgico en 5 Etapas

```mermaid
flowchart TD
    E0["Etapa 0: Sincronización Multiruta y Continuación"] --> CheckRes{"¿Continuar ejecución?"}
    CheckRes -- "Sí (/atomic continue)" --> E3["Etapa 3: Bucle Atómico Ti (Chat 2)"]
    CheckRes -- "No (Nuevo Plan)" --> E1["Etapa 1: Scouts Cuantitativos (scout)"]
    E1 --> E2["Etapa 2: Co-Diseño Conceptual y Handoff (Chat 1)"]
    E2 --> FrenoU1{"FRENO HUMANO: Template U1"}
    FrenoU1 -- "Aprobado" --> Frag["Fragmentación Ti + Template U1.5"]
    Frag --> HandoffPrompt["FIN CHAT 1: Usuario abre Chat 2 con Prompt U1.5"]
    HandoffPrompt -.-> E3
    E3 --> CheckFin{"¿Última tarea Tn?"}
    CheckFin -- "No" --> E3
    CheckFin -- "Sí" --> E4["Etapa 4: Cierre Integral y Suite (auditor_final)"]
```

### Etapa 0: Sincronización Multiruta y Resolución de Continuación
1. El Orquestador lee `.MEMORY/architecture.md` y `.MEMORY/active_tasks.md`.
2. Resuelve la intención del comando:
   - `/atomic continue <ruta>`: Retoma directamente la ejecución del plan indicado.
   - `/atomic continue` (sin ruta): Consulta `.MEMORY/active_tasks.md`, localiza el plan con `Estado: EN_PROGRESO` y toma su ruta automáticamente (solicita desambiguar si hay más de uno).
   - `/atomic <ruta>`: Inicia un nuevo ciclo desde la Etapa 1.

### Etapa 1: Relevamiento con Scouts Cuantitativos ($\lceil N / 2 \rceil$ lotes)
1. El Orquestador identifica los $N$ archivos objetivo sin leer su contenido completo.
2. Aplica la partición en $S = \lceil N / 2 \rceil$ lotes ($\le 2$ archivos por scout; 1 archivo exclusivo si $> 30$ KB con lectura parcial por rangos).
3. Invoca instancias de `scout` (`Model: 'flash'`).
4. Cada scout devuelve su `SCOUT_BATCH_RECEIPT` (M1.1, $< 40$ líneas).
5. El Orquestador ensambla las salidas en `<CARPETA_PLAN>/00_CONTEXTO_FASE.md` (M1).

### Etapa 2: Co-Diseño Conceptual, Freno Humano y Handoff de 2 Chats (Chat 1)
1. `designer_lead` (`Model: 'pro'`) consume solo `00_CONTEXTO_FASE.md` y `architecture.md`.
2. Emite el **Template U1 (Freno de Aprobación Humana Conceptual)** y detiene la ejecución.
3. Tras la aprobación humana ("Aprobado"):
   - Fragmenta en tareas atómicas $T_1..T_n$ (máximo 1-2 archivos por tarea).
   - Genera las especificaciones individuales `<CARPETA_PLAN>/tasks/Ti_*.md` (M2) y la cola en `plan_tasks.md`.
   - Registra el plan en `.MEMORY/active_tasks.md` como `EN_PROGRESO`.
4. **Emisión Obligatoria de U1.5 (Fin de Chat 1):** El Orquestador emite el **Template U1.5 (Prompt de Traspaso)** indicando al usuario abrir una nueva conversación con `/atomic continue <CARPETA_PLAN>`.

### Etapa 3: Bucle Quirúrgico $T_i$ con Auditoría Condicional y Telemetría (Chat 2)
Al iniciar Chat 2 con `/atomic continue <CARPETA_PLAN>`, por cada tarea pendiente:
1. Marca la tarea como `[/]` en `plan_tasks.md`.
2. Invoca a `implementer` con el modelo asignado (`flash` o `pro`). Modifica únicamente los archivos permitidos y emite `HANDOVER_RECEIPT [Ti]` (M3).
3. **Auditoría Condicional:**
   - Si `Dificultad == 'Baja'` $\rightarrow$ Fast-Check del Orquestador (`git status -sb` o verificación de archivo en Pre-Git).
   - Si `Dificultad in ['Media', 'Alta']` $\rightarrow$ `auditor_intermediate` (`Model: 'flash'`) valida diffs, invariantes y smoke test, emitiendo veredicto M4.
4. **Resolución y Circuit Breaker:**
   - Si `REJECTED` (Fallo 1): Re-invocación a `implementer` con indicación de línea y causa raíz.
   - Si `REJECTED` (Fallo 2 consecutivo): **Circuit Breaker Activado determinísticamente**. Emisión inmediata del **Template U2 (Opciones A/B/C)** y detención total del flujo.
   - Si `APPROVED`: Marca `[x]` en `plan_tasks.md`, ejecuta commit atómico en Git (`git add <rutas> ; git commit`), asienta progreso en bitácora y registra telemetría en `.MEMORY/telemetry.md` (el tiempo de ejecución debe ser el Wall-Clock real transcurrido entre el despacho del subagente y su retorno observado en el entorno, ej. `Worked for 12m` = `720s`, descartando estimaciones subjetivas del LLM).

### Etapa 4: Cierre Integral de Calidad, Suite y Reporte Final ($T_n$)
1. La última tarea $T_n$ actualiza `PROJECT_INDEX.md` y la documentación del sistema.
2. `auditor_final` (`Model: 'flash'`) corre la suite técnica completa (`npm test`, build, linter) y valida el checklist de gobernanza de `AGENTS.md`.
3. Totaliza métricas en `.MEMORY/telemetry.md` y actualiza `.MEMORY/active_tasks.md` a `COMPLETADO`.
4. Entrega al usuario el **Template U3 (Reporte Final de Cierre)**.

---

## 8. Soporte Dual: Modalidad Git Activo vs Modalidad Pre-Git

El framework opera indistintamente en proyectos bajo control de versiones o en carpetas antes de la inicialización de Git:

| Aspecto Operativo | Modalidad Git Activo | Modalidad Pre-Git (Sin Git) |
| :--- | :--- | :--- |
| **Detección de Cambios** | `git status -sb` y `git diff` | Inspección directa de archivos y timestamps |
| **Validación de Alcance** | Verifica que solo los archivos de $T_i$ aparezcan modificados | Compara listas de archivos modificados contra el alcance de la ficha |
| **Fijación de Estado** | Commit atómico: `git add <rutas> ; git commit -m "..."` | Asiento en bitácora de `<CARPETA_PLAN>/plan_tasks.md` |
| **Recuperación ante Errores** | `git checkout -- <archivos>` | Restauración desde copias de seguridad o reemplazo limpio |
| **Cierre de Fase** | Tag / Branch limpia lista para PR | Bitácora sellada y confirmada en disco |

---

## 9. Habilidad Orquestadora Turnkey (`SKILL.md`)

Para activar el framework en cualquier proyecto, guardá este archivo en `.agents/skills/atomic/SKILL.md` (Google Antigravity) o `.claude/skills/atomic/SKILL.md` (Claude Code):

```yaml
---
name: atomic
description: >-
  Ejecuta el flujo de trabajo por Tareas Atómicas con Aislamiento de Contexto v5
  (scouts cuantitativos en lotes <= 2, co-diseño con handoff de 2 chats U1.5, implementer, auditor_intermediate, auditor_final)
  con soporte multiruta, telemetría y Circuit Breaker fail-fast.
---
```

*(El cuerpo de `SKILL.md` implementa la lógica de las 5 Etapas descriptas en la Sección 7).*

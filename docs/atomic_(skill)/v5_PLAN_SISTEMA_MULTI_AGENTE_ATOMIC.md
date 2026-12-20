# Plan Maestro de Implementación: Sistema Multi-Agente Atómico v5
### *Scouts Cuantitativos $\le 2$ Archivos + Telemetría Granular + Paralelismo Multi-Plan + Flujo Fluido de 2 Chats (Handoff Prompt)*

> **Documento de Diseño Arquitectónico y Plan de Trabajo para v5**  
> **Ubicación:** `docs/atomic_(skill)/v5_PLAN_SISTEMA_MULTI_AGENTE_ATOMIC.md`  
> **Estado:** Listo para Revisión y Aprobación Humana  
> **Compatibilidad:** Google Antigravity (Gemini 2.5/3.0/3.8 Flash & Pro) y Claude Code (Opus, Sonnet, Haiku).

---

## 1. Resumen Ejecutivo y Diagnóstico

La evolución de `/atomic` v2 a **v5** consolida las lecciones operativas obtenidas en producción en múltiples repositorios (proyectos personales y corporativos). Resuelve de raíz cinco desafíos críticos:

1. **Fin del Desborde en Exploración (Scouts Cuantitativos):** Sustitución del scout monolítico por micro-scouts determinísticos en lotes de **máximo 2 archivos** (o 1 archivo exclusivo si supera 30 KB), ejecutados en paralelo con emisión de `SCOUT_BATCH_RECEIPT` (Template M1.1).
2. **Telemetría y Contabilidad de Tokens y Tiempo (v4.1):** Medición sistemática y transparente del consumo por agente y por tarea:
   - Tokens de entrada directos ($T_{\text{in}}$).
   - Tokens leídos de caché ($T_{\text{cache}}$ — *Prompt Caching Hit*).
   - Tokens generados de salida ($T_{\text{out}}$).
   - Tiempo de ejecución real (*Wall-clock time* en segundos).
   - Costo financiero proyectado en USD.
3. **Resolución del Cuello de Botella Multi-Plan (Alternativa 2 — Paralelismo de Fases):** Eliminación del singleton global `.MEMORY/00_CONTEXTO_FASE.md` que impedía trabajar en el *Plan B* mientras se ejecutaba el *Plan A*. El contexto sintetizado y las fichas de tareas se co-localizan dentro de la carpeta documental de cada plan (`docs/<fase>/` o `Planes_de_implementacion/<plan>/`).
4. **Flujo Fluido de 2 Chats con Prompt de Traspaso (Template U1.5):** Separación explícita entre el **Chat 1 (Diseño, Aprobación Conceptual y Fragmentación de Tareas)** y el **Chat 2 (Implementación Atómica con Contexto Cero)**, cerrando el Chat 1 con un bloque listo para copiar y pegar que arranca el nuevo chat sin fricción.
5. **Estandarización y Blindaje de `.MEMORY/`:** Renombrado formal a `.MEMORY/` (con punto) para distinguirse visualmente en la raíz, con catálogo centralizado `templates.md`, desacople de arquitectura en dos capas (Dominio vs Stack) y soporte dual Git / Pre-Git.

---

## 2. Análisis del Problema Multi-Plan y Adopción de la Alternativa 2

### 2.1 La Problemática en Producción
En un flujo real de ingeniería asistida por IA, un equipo o desarrollador suele trabajar en múltiples planes simultáneamente:
- En este proyecto: `docs/plan-cartera/C4_ibkr/` y `docs/atomic_(skill)/` (o la futura fase `C5_llamadas_llm/`).
- En proyectos corporativos: `Planes_de_implementacion/1. Plan_A/` y `Planes_de_implementacion/2. Plan_B/`.

Si `.MEMORY/` almacena un archivo plano y global llamado `00_CONTEXTO_FASE.md` o un único `active_tasks.md` monolítico, ocurre una **colisión destructiva**:
- Al lanzar los scouts para diseñar el **Plan B**, se sobreescribe el `00_CONTEXTO_FASE.md` que el implementador del **Plan A** estaba usando como contrato de referencia en su sesión.
- Si ambos planes tocan el mismo `active_tasks.md`, se mezclan las colas de tareas y los estados de ejecución (`[/]`, `[x]`).

---

### 2.2 Las 3 Alternativas Arquitectónicas Evaluadas

| Opción | Arquitectura | Pros | Contras | Dictamen |
| :--- | :--- | :--- | :--- | :---: |
| **Alternativa 1** | **Subcarpetas dentro de `.MEMORY/`**<br>`.MEMORY/plans/<plan_id>/` | Mantiene todo lo efímero agrupado en `.MEMORY/`. | **Duplica la jerarquía**: obliga a sincronizar dos árboles de carpetas idénticos (`docs/plan_a` y `.MEMORY/plans/plan_a`). | ❌ Descartada |
| **Alternativa 2** | **Co-localización en Carpeta Documental del Plan**<br>`<CARPETA_PLANES>/<PLAN>/` | • **Aislamiento 100% hermético.**<br>• Cero colisión entre planes.<br>• Cada commit de rama solo toca su carpeta de plan.<br>• Auto-contenido para auditoría histórica. | Requiere que el comando reciba la ruta del plan (resuelto limpiamente por parámetro). | 🏆 **SELECCIONADA (v5)** |
| **Alternativa 3** | **Prefijado Plano en Raíz de `.MEMORY/`**<br>`.MEMORY/CTX_<plan>.md` | Fácil de implementar sin subcarpetas. | Contamina la raíz de `.MEMORY/` con decenas de archivos planos con el paso del tiempo. | ❌ Descartada |

---

### 2.3 Detalle Operativo de la Alternativa 2 (Co-localización en Carpeta del Plan)

Se establece una frontera estricta entre lo **Global del Repositorio** y lo **Específico de cada Plan**:

```text
mi-proyecto/
├── .MEMORY/                                # 🌐 ÁMBITO GLOBAL DEL REPOSITORIO (Agnóstico de planes)
│   ├── architecture.md                     # Invariantes Capa 1 (Dominio) + Capa 2 (Stack actual)
│   ├── templates.md                        # Catálogo canónico de los 9 templates oficiales (M1-M4, U1-U3, U1.5)
│   ├── telemetry.md                        # Bitácora acumulativa histórica de tokens y tiempos de todo el repo
│   └── active_tasks.md                     # Dashboard / Índice de planes en vuelo en el repositorio
│
└── [CARPETA_DE_PLANES]/                    # 📂 ÁMBITO ESPECÍFICO DE CADA PLAN (Totalmente aislado)
    │
    ├── 1. Plan_A/                          # (ej. docs/plan-cartera/C4_ibkr/ o Planes_de_implementacion/Plan_A/)
    │   ├── Plan_A.md                       # Documento maestro / objetivos del Plan A
    │   ├── 00_CONTEXTO_FASE.md             # 🔒 Contexto sintetizado EXCLUSIVO del Plan A (Scouts)
    │   ├── plan_tasks.md                   # 🔒 Cola y estado de tareas exclusivo del Plan A
    │   └── tareas_plan_a/                  # Fichas Ti_*.md individuales de especificación
    │
    └── 2. Plan_B/                          # (ej. docs/plan-cartera/C5_llm/ o Planes_de_implementacion/Plan_B/)
        ├── Plan_B.md                       # Documento maestro del Plan B
        ├── 00_CONTEXTO_FASE.md             # 🔒 Contexto sintetizado EXCLUSIVO del Plan B (Cero interferencia)
        ├── plan_tasks.md                   # 🔒 Cola y estado del Plan B
        └── tareas_plan_b/                  # Fichas Ti_*.md del Plan B
```

---

### 2.4 Matriz de Responsabilidades de Archivos (Alternativa 2)

#### En `.MEMORY/` (Transversal al Repositorio):
1. **`.MEMORY/architecture.md` (Solo Lectura):** Invariantes de Dominio (Capa 1) e Invariantes de Stack (Capa 2). Lo leen todos los agentes de todos los planes. Nunca se modifica durante la ejecución de una fase.
2. **`.MEMORY/templates.md` (Solo Lectura):** Repositorio canónico de contratos (M1, M1.1, M2, M3, M4, U1, U1.5, U2, U3).
3. **`.MEMORY/telemetry.md` (Append-Only):** Bitácora histórica donde el Orquestador anexa las métricas consolidadas al finalizar cada tarea o fase, identificadas con `[PLAN_ID]`.
4. **`.MEMORY/active_tasks.md` (Dashboard Global de Planes en Vuelo):**
   ```markdown
   # Índice de Planes Activos en el Repositorio

   | Plan / Fase | Ruta de Carpeta | Estado | Tarea Actual | Modelo | Responsable |
   | :--- | :--- | :---: | :---: | :---: | :---: |
   | Plan_A | Planes_de_implementacion/1. Plan_A | EN_PROGRESO | T3 (Motor) | `pro` | implementer |
   | Plan_B | Planes_de_implementacion/2. Plan_B | PENDIENTE_APROBACION | — | `pro` | designer_lead |
   ```

#### En `<CARPETA_PLAN>/` (Exclusivo y Aislado para cada Plan):
1. **`00_CONTEXTO_FASE.md`:** Generado por los scouts cuantitativos exclusivamente para este plan. No pisa a ningún otro plan.
2. **`plan_tasks.md`:** Cola de tareas `T1..Tn` con sus estados (`[ ]`, `[/]`, `[x]`), dificultad, modelo y criterios.
3. **`tasks/` o `tareas_plan_*/`:** Especificaciones `Ti_*.md` individuales con whitelisting de 1-2 archivos.

---

### 2.5 El Flujo Fluido de 2 Chats y el Prompt de Traspaso (Template U1.5)

Para maximizar la fluidez operativa y garantizar que el implementador arranque con **Contexto 0 absoluto**, el ciclo de vida se estructura en dos conversaciones separadas:

```text
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                               CHAT 1: SESIÓN DE DISEÑO Y FRAGMENTACIÓN                                 │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 1. Usuario solicita: /atomic <ruta_carpeta_plan>                                                       │
│ 2. Scouts cuantitativos relevan en lotes <= 2 archivos -> Escriben <CARPETA_PLAN>/00_CONTEXTO_FASE.md │
│ 3. designer_lead diseña arquitectura y emite Template U1 (Freno de Aprobación Conceptual)             │
│ 4. Usuario responde: "Aprobado el diseño"                                                              │
│ 5. designer_lead fragmenta tareas atómicas T1..Tn, genera fichas Ti_*.md y plan_tasks.md               │
│ 6. Agente concluye emitiendo el TEMPLATE U1.5 (Prompt de Traspaso listo para copiar)                  │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
                                                    │
                                     (1 clic copiar Template U1.5)
                                                    ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              CHAT 2: SESIÓN DE IMPLEMENTACIÓN (CONTEXTO CERO)                          │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 1. Usuario abre chat nuevo y pega el Template U1.5:                                                    │
│    /atomic continue <ruta_carpeta_plan>                                                                │
│ 2. Orquestador arranca con CERO tokens residuales de discusión previa de diseño                        │
│ 3. Ejecuta secuencialmente T1..Tn (implementer -> auditoría condicional -> commit atómico)             │
│ 4. Cierre de fase con auditor_final, telemetría consolidada y Template U3                              │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Template U1.5: Prompt de Traspaso Canónico (Handoff Prompt)
*Emitido por el Chat 1 al finalizar la fragmentación de tareas:*
```markdown
---
### 🚀 Tareas Fragmentadas con Éxito — Listo para Implementar en Chat Nuevo

Se han generado las especificaciones atómicas en `<ruta_carpeta_plan>/tasks/` y la cola en `plan_tasks.md`.  
Para iniciar la ejecución con **contexto virgen (ahorro del 80% en tokens y cero alucinaciones)**, abrí una **nueva conversación** y pegá el siguiente bloque:

```text
/atomic continue <ruta_carpeta_plan>
Iniciamos la ejecución de la fase documentada en `<ruta_carpeta_plan>`. La arquitectura y las tareas atómicas ya fueron aprobadas y fragmentadas. Por favor, ejecutá secuencialmente cada tarea Ti desde T1 con aislamiento estricto de contexto, auditoría condicional y registro de telemetría de tokens y tiempos hasta el reporte final.
```
---
```

---

## 3. El Motor de Telemetría v5 (Tokens In / Cache / Out y Tiempos)

### 3.1 Métricas Granulares Capturadas
Para cada invocación de agente:
- **$T_{\text{in}}$ (Input Tokens directos):** Tokens no cacheados del prompt.
- **$T_{\text{cache}}$ (Cache Read Tokens):** Tokens leídos desde el prompt cache de Gemini / Claude.
- **$T_{\text{out}}$ (Output Tokens):** Tokens de respuesta generados.
- **$T_{\text{total}} = T_{\text{in}} + T_{\text{cache}} + T_{\text{out}}$:** Tokens totales involucrados.
- **$\Delta t$ (Wall-Clock Seconds):** Tiempo de respuesta transcurrido.
- **$\text{Costo USD Proyectado}$:** Calculado según las tarifas de los modelos (`flash`/`haiku` vs `pro`/`sonnet`/`opus`).

### 3.2 Formato de Persistencia en `.MEMORY/telemetry.md`
```markdown
# Bitácora Histórica de Telemetría y Consumo (/atomic v5)

## [PLAN: Planes_de_implementacion/1. Plan_A] — Fecha: 2026-10-21
| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo | Costo Est. |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `scout_batch_1` | Scout (Archivos 1-2) | `flash` | 8.200 | 0 | 450 | 4.2s | $0.0007 |
| `scout_batch_2` | Scout (Archivo 3 >30KB)| `flash` | 11.500 | 0 | 380 | 5.1s | $0.0010 |
| `designer_lead` | Co-Diseño Plan | `pro` | 4.100 | 3.500 | 1.850 | 9.8s | $0.0385 |
| `implementer_T1`| Ejecutor T1 | `flash` | 3.200 | 2.800 | 920 | 6.5s | $0.0005 |
| `auditor_T1` | Fast-Check Orquestador | `pro` | 1.200 | 1.100 | 150 | 1.1s | $0.0055 |
| **TOTAL FASE** | — | — | **28.200** | **7.400** | **3.750** | **26.7s** | **$0.0462 USD** |
```

---

## 4. Estructura de Tareas Atómicas del Plan de Implementación v5

El plan de trabajo para aplicar esta infraestructura se divide en **7 tareas atómicas**:

```mermaid
flowchart TD
    T1["T1: Migración a .MEMORY/<br>templates.md (con U1.5)"] --> T2["T2: Aislamiento Multi-Plan (Alt. 2)<br>y Protocolo de 2 Chats"]
    T2 --> T3["T3: Motor de Scouts Cuantitativos<br>(<= 2 arch / > 30 KB)"]
    T3 --> T4["T4: Motor de Telemetría<br>(Tokens In/Cache/Out/Tiempo)"]
    T4 --> T5["T5: Especialización Implementer/Auditores<br>(Telemetría y Pre-Git)"]
    T5 --> T6["T6: Habilidad /atomic v5<br>(Multi-Plan + Handoff Prompt)"]
    T6 --> T7["T7: Gobernanza AGENTS.md<br>y Guía Definitiva v5"]
```

### [T1] Migración a `.MEMORY/`, Catálogo de Templates y Arquitectura Desacoplada
- **Dificultad:** Baja | **Modelo:** `flash` | **Auditoría:** Fast-Check
- **Archivos Permitidos:** `.MEMORY/templates.md`, `.MEMORY/architecture.md`, `.MEMORY/active_tasks.md` (y retiro de `MEMORY/`).
- **Objetivo:**
  1. Renombrar la carpeta raíz `MEMORY/` a `.MEMORY/`.
  2. Crear `.MEMORY/templates.md` centralizando los 9 templates canónicos: M1, M1.1, M2, M3, M4, U1, **U1.5 (Handoff Prompt)**, U2 y U3.
  3. Reestructurar `architecture.md` en dos capas explícitas (< 120 líneas):
     - **Capa 1:** Invariantes de Negocio / Dominio inmutables.
     - **Capa 2:** Invariantes de Stack tecnológico actual.
- **Commit:** `docs(atomic-v5): T1 migrar a .MEMORY con catalogo de templates y arquitectura desacoplada`

---

### [T2] Motor de Aislamiento Multi-Plan (Alternativa 2) y Protocolo de 2 Chats
- **Dificultad:** Baja | **Modelo:** `flash` | **Auditoría:** Fast-Check
- **Archivos Permitidos:** `.MEMORY/active_tasks.md`, `docs/plan-cartera/`, `docs/atomic_(skill)/`.
- **Objetivo:**
  1. Establecer el estándar donde `00_CONTEXTO_FASE.md` y `plan_tasks.md` se guardan **siempre** dentro del directorio del plan respectivo (`<CARPETA_PLAN>/00_CONTEXTO_FASE.md`), eliminándolo de la raíz de `.MEMORY/`.
  2. Configurar `.MEMORY/active_tasks.md` como índice multiruta de planes activos en el repositorio.
  3. Formalizar el protocolo de traspaso inter-sesión: Chat 1 emite el bloque canónico U1.5 para iniciar Chat 2.
- **Commit:** `feat(atomic-v5): T2 implementar aislamiento multi-plan co-localizando contexto y handoff prompt`

---

### [T3] Motor de Scouts Cuantitativos ($\le 2$ archivos) y Recibo M1.1
- **Dificultad:** Baja | **Modelo:** `flash` | **Auditoría:** Fast-Check
- **Archivos Permitidos:** `.agents/subagents/explorer.md`, `.claude/agents/explorer.md`.
- **Objetivo:**
  1. Redefinir `explorer` bajo la **Regla Cuantitativa de Lotes:** máximo 2 archivos por instancia (o 1 exclusivo si supera 30 KB).
  2. Imponer instrucción quirúrgica de rangos (`StartLine`/`EndLine`) para archivos pesados.
  3. Establecer formato obligatorio de salida mediante `### SCOUT_BATCH_RECEIPT` (Template M1.1) en $< 40$ líneas.
- **Commit:** `feat(atomic-v5): T3 configurar scouts cuantitativos en lotes y recibo M1.1`

---

### [T4] Especificación del Motor de Telemetría (Tokens In/Cache/Out y Tiempos)
- **Dificultad:** Media | **Modelo:** `flash` | **Auditoría:** Requerida
- **Archivos Permitidos:** `.MEMORY/telemetry.md`, `.MEMORY/templates.md`.
- **Objetivo:**
  1. Crear `.MEMORY/telemetry.md` con formato tabular y persistencia acumulativa por plan.
  2. Actualizar los templates en `.MEMORY/templates.md` para incluir campos de telemetría:
     - M1.1 (Scout): línea `METRICAS: [Tokens: In=X | Cache=Y | Out=Z | Tiempo=Ws]`.
     - M3 (Implementer): métricas de ejecución en `HANDOVER_RECEIPT`.
     - M4 (Auditor): métricas de verificación.
     - U3 (Cierre): dashboard consolidado de eficiencia y costo.
- **Commit:** `feat(atomic-v5): T4 disenar motor de telemetria y actualizar templates canonicos`

---

### [T5] Adaptación de Implementador y Auditores con Telemetría y Soporte Pre-Git
- **Dificultad:** Media | **Modelo:** `flash` | **Auditoría:** Requerida
- **Archivos Permitidos:**
  - `.agents/subagents/implementer.md`, `.claude/agents/implementer.md`
  - `.agents/subagents/auditor_intermediate.md`, `.claude/agents/auditor_intermediate.md`
  - `.agents/subagents/auditor_final.md`, `.claude/agents/auditor_final.md`
- **Objetivo:**
  1. **`implementer`**: Obligatoriedad de emitir métricas en `HANDOVER_RECEIPT` y soporte de verificación de rangos para entornos Pre-Git.
  2. **`auditor_intermediate`**: Auditoría dual (Git diff o rangos leídos en Pre-Git) y reporte de métricas en M4.
  3. **`auditor_final`**: Consolidación del dashboard de telemetría para el Template U3.
- **Commit:** `feat(atomic-v5): T5 adaptar implementer y auditores con telemetria y soporte pre-git`

---

### [T6] Habilidad Orquestadora `/atomic` v5 (Multi-Plan, Handoff Prompt y Scouts Paralelos)
- **Dificultad:** Alta | **Modelo:** `pro` | **Auditoría:** Requerida
- **Archivos Permitidos:** `.agents/skills/atomic/SKILL.md`, `.claude/skills/atomic/SKILL.md`.
- **Objetivo:**
  1. Actualizar el flujo para operar con rutas dinámicas de planes (`/atomic <ruta_plan>`).
  2. Despacho cuantitativo $\lceil N/2 \rceil$ de scouts en paralelo y ensamble en `<CARPETA_PLAN>/00_CONTEXTO_FASE.md`.
  3. Al completar la fragmentación en Chat 1, emitir automáticamente el **Template U1.5 (Handoff Prompt)** y detenerse.
  4. En Chat 2 (`/atomic continue <ruta_plan>`), ejecutar secuencialmente las tareas de `<CARPETA_PLAN>/plan_tasks.md` con contexto cero.
  5. Recolección de telemetría en cada turno y anexo a `.MEMORY/telemetry.md`.
- **Commit:** `feat(atomic-v5): T6 orquestador atomic v5 con soporte multi-plan scouts paralelos y telemetria`

---

### [T7] Gobernanza, Sincronización y Redacción de la Guía v5 (con Freno Humano)
- **Dificultad:** Baja | **Modelo:** `flash` | **Auditoría:** Freno Humano (Revisión antes de commit)
- **Archivos Permitidos:** `AGENTS.md`, `PROJECT_INDEX.md`, `docs/atomic_(skill)/v5_GUIA_ATOMIC.md`.
- **Objetivo:**
  1. Sincronizar la Sección 12 de `AGENTS.md` con las nuevas capacidades (manteniendo el archivo $< 24.000$ bytes).
  2. Actualizar `PROJECT_INDEX.md` con la nueva topología `.MEMORY/` y `docs/atomic_(skill)/`.
  3. Redactar el documento canónico **`docs/atomic_(skill)/v5_GUIA_ATOMIC.md`**: guía 100% autocontenida y lista para copiar/pegar en cualquier otro repositorio. **Apertura obligatoria:** Incluir como primera sección la fundamentación cuantitativa de por qué conviene aplicar Atomic, encabezando con la tabla comparativa de los 4 Paradigmas (Sección 5.1 de v4) y la de Scouts Cuantitativos (Sección 5.0 de v4).
  4. Detenerse y esperar la revisión y aprobación humana antes de realizar el commit atómico de cierre.
- **Commit:** `docs(atomic-v5): T7 actualizar gobernanza PROJECT_INDEX y redactar guia v5` (tras aprobación humana)

---

## 5. Próximo Paso

El documento ya se encuentra actualizado y listo para tu revisión. Cuando lo leas y me des el **"Aprobado el plan v5"**, comenzaré la ejecución secuencial atómica desde **T1 hasta T7**.

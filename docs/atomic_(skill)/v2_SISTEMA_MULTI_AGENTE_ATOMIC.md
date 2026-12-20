# Sistema Multi-Agente Híbrido por Tareas Atómicas (`/atomic` v2)

> **Documento Maestro de Arquitectura, Protocolos y Gobernanza**  
> **Proyecto:** App de Control Financiero Personal (Full-Stack Node 22 + React 19 + SQLite)  
> **Plataformas Soportadas:** Antigravity (Gemini Pro/Flash) y Claude Code (Opus/Sonnet/Haiku)

---

## 1. Resumen Ejecutivo y Diagnóstico

Este documento formaliza la versión 2 del sistema de desarrollo multi-agente (`/atomic`), incorporando lecciones de producción y patrones de alta eficiencia probados en entornos operativos corporativos:

1. **Aislamiento Absoluto de Contexto y Cero Deriva:** Se sustituye la exploración libre por un subagente **Scout / Indexador Liviano** (`explorer` en `flash`/`haiku`) que releva firmas, esquemas DDL y contratos, condensándolos en un único archivo `00_CONTEXTO_FASE.md`. Los agentes de diseño e implementación operan con contexto limpio y tienen terminantemente prohibido explorar el repositorio.
2. **Co-Diseño Dual Especializado:** Formalización de roles para etapas de planificación: **`designer_lead`** (diseño del plan atómico y partición quirúrgica) y **`designer_reviewer`** (desafío crítico de contratos y casos borde en fases complejas).
3. **Auditoría Intermedia Condicional por Dificultad:** Clasificación explícita de tareas en `Baja`, `Media` y `Alta`. Las tareas triviales (`Baja`) hacen un fast-check sintético de `git diff` sin invocar subagentes, reduciendo el 50% de las llamadas a auditores.
4. **Resiliencia Operativa mediante Circuit Breaker (Fail-Fast A/B/C):** Ante 2 rechazos consecutivos de auditoría sobre la misma tarea, el flujo se detiene de forma determinística y emite una alerta estructurada proponiendo 3 alternativas (A recomendada, B desvío viable, C rollback/re-partición) para decisión humana.
5. **Doble Cierre de Calidad y Gobernanza `AGENTS.md`:** La última tarea (`Tn`) es auditada por **`auditor_final`**, quien no solo valida la suite de pruebas (`npm test`, `build`, `lint`) sino que audita el checklist de invariantes de negocio de `AGENTS.md`.

---

## 2. Benchmark de Eficiencia (Simulación Fase C4: Importador IBKR)

| Métrica | Enfoque Monolítico (Sin sub-agentes) | `/atomic` v1 (Sistema Anterior) | `/atomic` v2 (Este Sistema) | Impacto v2 vs Monolítico |
| :--- | :---: | :---: | :---: | :---: |
| **Tokens Modelo Pesado (Pro / Opus)** | ~1.750.000 | ~162.000 | **~112.000** | **-93,6%** 📉 |
| **Tokens Modelo Liviano (Flash / Haiku)** | 0 | ~162.000 | **~113.000** | — |
| **Tokens Totales de Entrada (Prompt)** | ~1.750.000 | ~324.000 | **~225.000** | **-87,1%** 📉 |
| **Llamadas a Subagentes Auditores** | 0 (Manual humano) | 8 (100% de tareas) | **4 intermedias + 1 final** | **-37,5%** |
| **Costo Relativo Proyectado** | Base 100% (~$3.50 - $12.00) | ~14% (~$0.45 - $1.60) | **~9% (~$0.30 - $1.10)** | **~11x más económico** |
| **Riesgo de Violación de Invariantes** | Crítico (pérdida de contexto) | Bajo | **Prácticamente Nulo** | Verificación dual |
| **Trazabilidad en Git** | Commits gigantes desordenados | 8 commits atómicos | **8 commits atómicos** | Bisect y rollback quirúrgico |

---

## 3. Matriz de Roles y Modelos

| Rol de Agente | Antigravity (Gemini) | Claude Code | Permisos | Acceso Web | Responsabilidad Principal |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **Orquestador** | Gemini **Pro / Argon** | Claude **Opus** | State Manager + Git | ❌ Prohibido | Gestiona el ciclo de vida, solicita aprobación humana, ejecuta commits atómicos y procesa alertas Circuit Breaker. |
| **Scout / Indexador (`explorer`)** | Gemini **`flash` / `flash_lite`** | Claude **Haiku** | Solo lectura | ❌ Prohibido | Extrae firmas, interfaces, DDL y componentes clave generando `00_CONTEXTO_FASE.md`. |
| **Diseñador Principal (`designer_lead`)** | Gemini **`pro`** | Claude **Opus / Sonnet** | Escritura en planes/memoria | ⚠️ Solo con autorización | Diseña `T1..Tn`, clasifica dificultad (`Baja`/`Media`/`Alta`) y asigna modelo del implementador. |
| **Diseñador Crítico (`designer_reviewer`)** | Gemini **`pro`** | Claude **Sonnet** | Solo lectura | ❌ Prohibido | Desafía la arquitectura y dependencias antes de someter el plan a aprobación humana en fases complejas. |
| **Implementador Atómico (`implementer`)** | Gemini **`flash` o `pro`** (según `Ti`) | Claude **Sonnet** | Escritura en `Archivos Permitidos` de `Ti` | ❌ Prohibido | Desarrolla una única tarea `Ti` con contexto limpio y emite una Ficha de Entrega Estructurada. |
| **Auditor Intermedio (`auditor_intermediate`)** | Gemini **`flash`** | Claude **Sonnet** | Ejecución de comandos (tests, lint). Sin edición. | ❌ Prohibido | Audita tareas `Media/Alta`. Valida scope, tests y entrega. Dispara Circuit Breaker al 2do rechazo. |
| **Auditor Final (`auditor_final`)** | Gemini **`flash`** | Claude **Sonnet** | Verificación global | ❌ Prohibido | Cierre de fase en `Tn`. Batería completa (`npm test`, `build`, `lint`) + Checklist de Gobernanza `AGENTS.md`. |

---

## 4. Diagrama del Ciclo de Vida Operativo

```mermaid
flowchart TD
    Req["Requerimiento o Nueva Fase"] --> E0["ETAPA 0: Sincronización (/atomic continue)"]
    E0 --> CheckResume{"¿Continuación de tarea pendiente?"}
    CheckResume -- "Sí (EN_PROGRESO)" --> E3["ETAPA 3: Bucle Atómico Ti"]
    CheckResume -- "No (Nuevo ciclo)" --> E1["ETAPA 1: Indexación y Scout (explorer)"]

    subgraph S1 ["Etapa 1: Aislamiento de Contexto"]
        Idx["explorer (Model: flash / haiku)"]
        Idx --> ReadRepo["Lee solo archivos afectados en server/ y client/"]
        ReadRepo --> GenCtx["Genera 00_CONTEXTO_FASE.md en docs/plan-*/FASE/"]
    end
    
    E1 --> E2["ETAPA 2: Co-Diseño Atómico y Freno Humano"]
    
    subgraph S2 ["Etapa 2: Planificación y Desafío"]
        DLead["designer_lead (Model: pro)"]
        GenCtx --> DLead
        CheckComp{"¿Fase de Alta Complejidad?"}
        DLead --> CheckComp
        CheckComp -- "Sí" --> DRev["designer_reviewer (Desafía arquitectura)"] --> Consenso["Plan Consensuado"]
        CheckComp -- "No" --> Consenso
        Consenso --> GenTasks["Desglose T1..Tn con Dificultad y Modelo"]
        GenTasks --> WriteActive["Escribe en MEMORY/active_tasks.md + Ti_*.md"]
    end

    E2 --> HumanApproval{"FRENO HUMANO: Aprobación del Plan"}
    HumanApproval -- "Ajustes Solicitados" --> E2
    HumanApproval -- "Aprobado" --> E3

    subgraph S3 ["Etapa 3: Bucle Quirúrgico Ti"]
        PickTask["Tomar siguiente Ti"]
        ExecImpl["implementer (Contexto limpio + Handover Receipt)"]
        CheckDiff{"¿Dificultad de Ti?"}
        
        PickTask --> ExecImpl --> CheckDiff
        CheckDiff -- "Baja" --> FastAudit["Fast-Check Orquestador (git diff acotado)"] --> TaskOK["Aprobado"]
        CheckDiff -- "Media / Alta" --> RunAuditor["auditor_intermediate (git diff, tests/lint Ti)"]
        
        RunAuditor --> EvalAuditor{"Dictamen"}
        EvalAuditor -- "REJECTED (Intento 1)" --> Reentry["Feedback exacto a implementer"] --> ExecImpl
        EvalAuditor -- "REJECTED (Intento 2)" --> CB["CIRCUIT BREAKER: Alerta Formal A/B/C al Usuario"]
        EvalAuditor -- "APPROVED" --> TaskOK
        
        TaskOK --> CommitTi["Commit atómico: git add + git commit Ti"]
        CommitTi --> HasMore{"¿Quedan tareas?"}
        HasMore -- "Sí" --> PickTask
    end

    S3 --> HasMore
    HasMore -- "No (Última Tarea Tn)" --> E4["ETAPA 4: Cierre Integral de Calidad y Gobernanza"]

    subgraph S4 ["Etapa 4: Auditoría Final Tn"]
        AuditorFinal["auditor_final"]
        FullSuite["Suite Completa: npm test ; npm run build ; npm --prefix client run lint"]
        GovCheck["Checklist Estricto de Gobernanza AGENTS.md"]
        UpdateDocs["Actualizar PROJECT_INDEX.md y reset active_tasks.md"]
        AuditorFinal --> FullSuite & GovCheck
        FullSuite & GovCheck --> UpdateDocs --> FinalReport["Reporte Final de Fase al Usuario"]
    end
```

---

## 5. Catálogo Canónico de Templates

### 5.1 Templates Inter-Agente (Machine-to-Machine — Optimizados para Tokens y Determinismo)

#### Template M1: Contexto Mínimo de Fase (`00_CONTEXTO_FASE.md`)
*Generado por `explorer` (Scout) en `docs/plan-<modulo>/<FASE>/00_CONTEXTO_FASE.md`.*
```markdown
# CONTEXTO SINTETIZADO: [FASE]
> Generado por scout (explorer). Prohibido escanear el repo fuera de estas interfaces.

## 1. Contratos y Firmas Relevantes
```javascript
// server/services/positions.js
export function replayPositions(trades: Trade[]): Map<number, Position>;

// server/utils/ledger.js
export function createAccountMovement(db: DatabaseSync, data: MovementInput): void;
```

## 2. Esquemas de Datos y DDL Involucrado
```sql
-- server/db.js
CREATE TABLE IF NOT EXISTS cartera_trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL,
  quantity TEXT NOT NULL,
  price REAL NOT NULL
);
```

## 3. Primitivas UI Reutilizables
- Modal: `ModalShell`, `Field`, `WarningBox` desde `client/src/components/common/ui.jsx`
- Format: `formatMoney`, `formatQuantity` desde `client/src/utils/format.js`
```

---

#### Template M2: Ficha de Tarea Atómica (`Ti_<nombre>.md`)
*Generada por `designer_lead` en `docs/plan-<modulo>/<FASE>/Ti_<nombre>.md`.*
```markdown
# [Ti] <Nombre de la Tarea>
- **Dificultad:** [Baja | Media | Alta]
- **Modelo Asignado:** [flash | pro]
- **Auditoría Intermedia:** [Omitida (Baja) | Requerida (auditor_intermediate)]
- **Archivos Permitidos:**
  - `server/services/modulo.js:L40-L110` (MODIFICAR)
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1.
- **Criterio de Aceptación:**
  1. [Invariante o comportamiento esperado 1]
  2. [Invariante o comportamiento esperado 2]
- **Smoke Test Local:**
  `node --test server/services/modulo.test.js`
- **Commit Previsto:** `feat(<modulo>): Ti <descripcion>`
```

---

#### Template M3: Ficha de Entrega del Implementador (`Handover Receipt`)
*Emitida por `implementer` al finalizar `Ti` para consumo de `auditor_intermediate`.*
```markdown
### HANDOVER_RECEIPT [Ti]
- **Archivos Modificados:** [`server/services/modulo.js`]
- **Contratos Implementados:** [Funciones/endpoints agregados según especificación]
- **Resultado de Smoke Test Local:** [EXITOSO: 4 tests pasados en 120ms]
- **Alertas / Casos Borde para el Auditor:** [Ninguno / Manejo explícito de null]
```

---

#### Template M4: Veredicto del Auditor Intermedio
*Emitido por `auditor_intermediate` hacia el Orquestador.*
```markdown
STATUS: [APPROVED | REJECTED]
TAREA: [Ti]
ARCHIVOS_AUDITADOS: [Lista de archivos modificados validados contra alcance]
TESTS_EJECUTADOS: [Comandos corridos y resultado]
DETALLE_FALLA (Solo si REJECTED):
- Archivo:Línea: `server/services/modulo.js:L54`
- Causa: Se detectó uso de `parseFloat()` en cantidad en lugar de `decimal.js`.
- Corrección Requerida: Reemplazar por `dec(qty)` de `server/utils/decimal.js`.
```

---

### 5.2 Templates Dirigidos al Usuario (Human-in-the-Loop — Para Revisión y Decisión)

#### Template U1: Freno de Aprobación Humana del Plan de Fase (Etapa 2)
*El Orquestador detiene la ejecución y presenta este bloque al usuario antes de tocar código, incluyendo tabla resumen y descripción detallada por tarea:*
```markdown
## 📋 Plan de Tareas Atómicas Propuesto para Fase [NOMBRE_FASE]
- **Objetivo Central:** [Descripción concisa del requerimiento o fase]
- **Rama Git:** `feat/<nombre-rama>`
- **Complejidad:** [Normal | Alta (Consensuado entre designer_lead y designer_reviewer)]

### Tabla de Ejecución Atómica

| Tarea | Descripción Breve | Dificultad | Modelo | Auditoría | Archivos Permitidos | Commit Previsto |
| :---: | :--- | :---: | :---: | :---: | :--- | :--- |
| **T1** | Migración DDL y columnas de lotes | Baja | `flash` | Fast-Check | `server/db.js` | `feat(cartera): T1 esquema DB` |
| **T2** | Parser puro de Flex CSV con alias | Alta | `pro` | Requerida | `server/services/parser.js` | `feat(cartera): T2 parser puro` |
| **T3** | Endpoint HTTP de preview y confirmación | Media | `flash` | Requerida | `server/routes/api.js` | `feat(cartera): T3 endpoint HTTP` |
| **T4** | Actualización de PROJECT_INDEX y docs | Baja | `flash` | Fast-Check | `PROJECT_INDEX.md` | `docs(cartera): T4 documentacion` |

### Detalle de Alcance por Tarea
- **T1 · Migración DDL y columnas:** Crea tabla `cartera_import_batches` y agrega columnas mediante `addColumnIfMissing` sin tocar `CREATE TABLE` existentes.
- **T2 · Parser puro:** Implementa la lectura de CSV reconociendo columnas por alias oficiales, parseando fechas/horas y validando números con `decimal.js`.
- **T3 · Endpoint HTTP:** Expone `/api/cartera/import` en Express con validación de payload y llamadas seguras al ledger.
- **T4 · Documentación:** Registra los nuevos endpoints y tablas en `PROJECT_INDEX.md` manteniendo el mapa de arquitectura al día.

---
**Acción Requerida:** Responde **"Aprobado"** para comenzar la ejecución secuencial atómica (T1..Tn), o indica qué modificaciones deseas realizar.
```

---

#### Template U2: Alerta de Parada de Emergencia — Circuit Breaker (Fail-Fast 2 Errores)
*El Orquestador detiene el bucle ante 2 rechazos consecutivos y solicita intervención humana.*
```markdown
# ⚠️ [CIRCUIT BREAKER ACTIVADO — FLUJO DETENIDO]

> **Motivo:** Se detectaron 2 rechazos consecutivos en la tarea **[Ti - Nombre Tarea]**.
> Para evitar degradación de código y consumo ciego de tokens, el flujo se congeló.

### 1. Resumen de la Incidencia
- **Tarea Afectada:** [Ti - Nombre Tarea]
- **Archivos Involucrados:** `[ruta/archivo.js]`
- **Intento 1:** [Falla detectada y corrección aplicada]
- **Intento 2:** [Falla persistente o nuevo conflicto detectado]

### 2. Diagnóstico de Causa Raíz
[Explicación técnica clara del conflicto: ej. inconsistencia de tipos, dependencia circular, contrato de API ambiguo o limitación de librería]

### 3. Alternativas de Solución Propuestas

#### Opción A (Recomendada):
- **Enfoque:** [Descripción de la solución directa recomendada]
- **Pros:** [Ventajas de estabilidad o arquitectura]
- **Contras:** [Impacto o esfuerzo]

#### Opción B (Desvío viable o simplificación):
- **Enfoque:** [Descripción de enfoque alternativo o simplificado]
- **Pros:** [Menor complejidad]
- **Contras:** [Limitación de alcance]

#### Opción C (Rollback y Re-partición):
- **Enfoque:** Descartar cambios actuales (`git checkout`) y dividir la tarea [Ti] en 2 subtareas quirúrgicas más simples ([Ti.1] y [Ti.2]).

---
**Acción Requerida:** Por favor, responde indicando qué opción prefieres (**A**, **B** o **C**) o proporciona directrices específicas para reanudar.
```

---

#### Template U3: Reporte Final de Cierre de Fase (Etapa 4)
*Emitido por el Orquestador al completar la última tarea `Tn`, incluyendo desvíos, correcciones y decisiones del agente:*
```markdown
# 🏁 Reporte de Cierre: Fase [NOMBRE_FASE]

## 1. Tareas Atómicas Completadas
- [x] **T1:** [Descripción concisa] -> Commit: `<hash>`
- [x] **T2:** [Descripción concisa] -> Commit: `<hash>`
...
- [x] **Tn:** Actualización de `PROJECT_INDEX.md` -> Commit: `<hash>`

## 2. Batería de Pruebas Oficiales (`auditor_final`)
- `npm test`: ✅ [XX tests pasados, 0 fallos]
- `npm run build`: ✅ [Compilación Vite exitosa sin errores]
- `npm --prefix client run lint`: ✅ [0 errores de linter]

## 3. Checklist de Gobernanza AGENTS.md
- [x] `server/routes/analytics.js` **intacto** (sin modificaciones).
- [x] `data/finanzas.db` y `.env` **intactos** (no rastreados en Git).
- [x] Cantidades operadas exclusivamente como `string` con `decimal.js`.
- [x] `withTransaction` 100% síncrono (sin `async`/`await`).
- [x] Sin inserción de seeds automáticos en `db.js`.
- [x] Textos visibles en castellano rioplatense e íconos Lucide autorizados.
- [x] `AGENTS.md` dentro del límite de tamaño (< 24.000 bytes).

## 4. Registro de Desvíos, Correcciones y Decisiones
- **Desvíos del Plan Original:** [Ninguno / Se agregó alias 'DateTime' en el parser por discrepancia del spike].
- **Correcciones Durante la Auditoría:** [T2 falló en intento 1 por falta de índice parcial; corregido en intento 2].
- **Decisiones Técnicas / Incertidumbres Resueltas:** [Se definió que comisiones de IBKR en monedas no soportadas marquen la fila como inválida en lugar de convertir al vuelo].

---
**Estado de la Rama:** Lista para merge / PR según indicación del usuario.
```

---

## 6. Plan de Implementación de la Infraestructura (`T1` a `T6`)

Las especificaciones detalladas de cada tarea se encuentran modularizadas en `docs/atomic_v2/tasks/`:

| Tarea | Archivo de Especificación | Archivos Permitidos | Objetivo de Implementación | Modelo Asignado |
| :---: | :--- | :--- | :--- | :---: |
| **T1** | [`tasks/T1_scout_indexer.md`](./tasks/T1_scout_indexer.md) | `.agents/subagents/explorer.md`<br>`.claude/agents/explorer.md` | Configurar subagente **Scout / Indexador Liviano** (extracción de `00_CONTEXTO_FASE.md` y restricción de búsquedas masivas). | `flash` |
| **T2** | [`tasks/T2_designer_dual.md`](./tasks/T2_designer_dual.md) | `.agents/subagents/designer_lead.md`<br>`.agents/subagents/designer_reviewer.md`<br>`.claude/agents/designer_lead.md`<br>`.claude/agents/designer_reviewer.md` | Configurar roles de **Co-Diseño Dual**, matriz de dificultad (`Baja`/`Media`/`Alta`) y asignación de modelo para el implementador. | `pro` |
| **T3** | [`tasks/T3_implementer_handover.md`](./tasks/T3_implementer_handover.md) | `.agents/subagents/implementer.md`<br>`.claude/agents/implementer.md` | Configurar aislamiento de contexto (solo lee contratos) y obligatoriedad de emitir el **Handover Receipt**. | `flash` |
| **T4** | [`tasks/T4_auditors_specialized.md`](./tasks/T4_auditors_specialized.md) | `.agents/subagents/auditor_intermediate.md`<br>`.agents/subagents/auditor_final.md`<br>`.claude/agents/auditor_intermediate.md`<br>`.claude/agents/auditor_final.md` | Implementar **Especialización de Auditores**: `auditor_intermediate` (Circuit Breaker A/B/C) y `auditor_final` (tests + Gobernanza `AGENTS.md`). | `flash` |
| **T5** | [`tasks/T5_orchestrator_skill_v2.md`](./tasks/T5_orchestrator_skill_v2.md) | `.agents/skills/atomic/SKILL.md`<br>`.claude/skills/atomic/SKILL.md` | Actualizar el flujo orquestador `/atomic` v2 con las 4 etapas, fast-check para dificultad Baja y nuevos nombres de subagentes. | `pro` |
| **T6** | [`tasks/T6_governance_memory_sync.md`](./tasks/T6_governance_memory_sync.md) | `MEMORY/active_tasks.md`<br>`AGENTS.md` | Actualizar la plantilla de `active_tasks.md` (columnas Dificultad y Auditoría) y sincronizar la Sección 12 de `AGENTS.md`. | `flash` |

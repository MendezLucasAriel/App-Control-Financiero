---
name: atomic
description: >-
  Flujo Lean de 2 Sesiones (v6): Co-Diseño interactivo en Chat 1 (con Plan por Bloques Cohesivos y Handoff)
  y Ejecución Continua en Chat 2 (1 solo ejecutor con Prompt Cache caliente y validación determinista por consola).
---

# Flujo Lean de 2 Sesiones (`/atomic` v6 — Co-Diseño + Ejecución Continua por Bloques)

> **Principio Rector (Eficiencia de Caché y Cero Burocracia):**
> En lugar de lanzar decenas de micro-subagentes efímeros (que destruyen el *Prompt Cache* y multiplican por $\times 20$ el costo de *cold-start*), el trabajo se divide únicamente en **2 sesiones humanas limpias**:
> 1. **Chat 1 (Co-Diseño):** Exploración directa puntual, acuerdo de diseño con el usuario y escritura de un único plan con **2 a 4 Bloques Cohesivos (`B1..Bn`)**.
> 2. **Chat 2 (Ejecución Continua):** **Un único agente ejecutor** implementa todos los bloques en secuencia, manteniendo los archivos en el *Prompt Cache* (80%+ descuento), validando cada bloque con comandos deterministas (`npm test`, `npm run build`, `lint`) y realizando un commit por bloque.

---

## 1. Configuración Óptima de Modelos y Exigencia (*Thinking / Effort*)

| Etapa / Sesión | Agente que ejecuta | Modelo Recomendado | Nivel de Exigencia (*Effort*) | Justificación |
| :--- | :--- | :--- | :---: | :--- |
| **Etapa 1: Co-Diseño** (`/atomic <ruta_plan>` en Chat 1) | Agente Principal (directo con el usuario) | **Gemini Pro / Argon** o **Claude Opus / Sonnet** | **Alto (`High`)** | Define contratos SQL/API, invariantes (`decimal.js`, `withTransaction`) y casos borde. Evita errores estructurales. |
| **Etapa 2: Ejecución Continua** (`/atomic continue <ruta_plan>` en Chat 2) | Agente Principal de Chat 2 *(o 1 único subagente `implementer` si se delega desde Chat 1)* | **Claude Sonnet** o **Gemini Pro** | **Medio (`Medium`)** | Con el plan ya cerrado, traduce especificaciones a código en secuencia, reutiliza el *Prompt Cache* y verifica con tests reales. |
| **Búsqueda Masiva Opcional** | Subagente nativo `research` (solo si se desconoce dónde vive una lógica en > 20 archivos) | **Gemini Flash** o **Claude Haiku** | **Bajo (`Low`)** | Evita ensuciar el contexto del Chat 1 con lecturas exploratorias descartables. |

---

## 2. Estructura de Memoria Ligera (`.MEMORY/`)

- `.MEMORY/architecture.md`: Invariantes de Dominio y Stack (< 60 líneas). Lectura obligatoria al iniciar Chat 1 o Chat 2.
- `.MEMORY/active_tasks.md`: Índice ligero de planes activos y su estado (`DISEÑO`, `EN_PROGRESO`, `COMPLETADO`).
- `.MEMORY/templates.md`: Contiene únicamente **2 plantillas**:
  1. **Template U1:** Plan de Ejecución por Bloques + Prompt de Handoff (cierre de Chat 1).
  2. **Template U2:** Reporte Final de Cierre de Fase (cierre de Chat 2).
- **Cero Burocracia Intermedia:** **PROHIBIDO** crear carpetas `tasks/T1..Tn.md`, archivos `00_CONTEXTO_FASE.md`, `plan_tasks.md` separados o recibos `M1..M4`. El plan de bloques vive directamente dentro del documento maestro de la fase (o en `<CARPETA_PLAN>/PLAN_BLOQUES.md` si la carpeta no tiene documento maestro).

---

## 3. Ciclo Operativo en 2 Etapas

```mermaid
flowchart LR
    subgraph Chat1["Chat 1: Co-Diseño (Exigencia Alta)"]
        A1["1. Lee architecture.md + PROJECT_INDEX + 3-6 archivos clave"] --> A2["2. Co-diseña con el usuario y resuelve dudas"]
        A2 --> A3["3. Guarda Bloques B1..Bn en el doc del plan + Emite Handoff (Template U1)"]
    end
    subgraph Chat2["Chat 2: Ejecución Continua (Exigencia Media, 1 Agente)"]
        B1["1. Lee architecture.md + Plan aprobado"] --> B2["2. Ejecuta Bloque Bi -> Corre test/lint en consola -> Commit Bi"]
        B2 -->|Siguiente bloque| B2
        B2 -->|Último bloque Bn| B3["3. Suite oficial completa + Actualiza PROJECT_INDEX + Template U2"]
    end
    Chat1 -. "Corte limpio de contexto" .-> Chat2
```

---

### Etapa 1 — Co-Diseño y Plan por Bloques (`/atomic <ruta_plan>` en Chat 1)

1. **Lectura Focalizada (Sin Scouts):**
   - Leer `.MEMORY/architecture.md`, `PROJECT_INDEX.md` y el documento de la fase en `<ruta_plan>`.
   - Inspeccionar directamente con `read_file` / `grep` solo los **3 a 6 archivos de código** directamente involucrados.
2. **Co-Diseño y Desambiguación:**
   - Si hay decisiones abiertas o casos borde, consultarlas de forma concisa al usuario antes de fijar el plan.
3. **Partición en Bloques Cohesivos (`B1..Bn`, máximo 2 a 4 bloques por fase):**
   - Agrupar por capas que compartan contexto para maximizar el *Prompt Cache*:
     - **Bloque 1 (Backend Core / Datos):** Migraciones `db.js` + servicios + rutas + tests unitarios/integración del bloque.
     - **Bloque 2 (Frontend / Integración):** Cliente `api.js` + componentes/modales React + verificación de build y lint.
     - **Bloque 3 (Cierre y Documentación):** Suite completa (`npm test`, `npm run build`, `lint`) + actualización de `PROJECT_INDEX.md` y `.MEMORY/active_tasks.md`.
4. **Persistencia y Handoff (Template U1):**
   - Guardar la tabla de bloques y criterios de aceptación al final del documento del plan y registrar el plan como `EN_PROGRESO` en `.MEMORY/active_tasks.md`.
   - Emitir el **Template U1** con el bloque de texto listo para copiar y pegar en el **Chat 2**.

---

### Etapa 2 — Ejecución Continua con Validación Determinista (`/atomic continue [ruta_plan]` en Chat 2)

1. **Inicialización Única:**
   - Leer `.MEMORY/architecture.md` y el plan en `<ruta_plan>` (si no se pasó ruta, resolver el plan `EN_PROGRESO` en `.MEMORY/active_tasks.md`).
   - Verificar rama actual con `git status ; git branch --show-current` (nunca trabajar directo sobre `main`).
2. **Bucle Continuo por Bloques (`B1..Bn`) en el Mismo Agente:**
   - Para cada bloque pendiente `Bi`:
     1. Leer los archivos del bloque (solo si aún no están en el contexto de la sesión) y aplicar los cambios respetando los invariantes de `.MEMORY/architecture.md`.
     2. **Auditoría Determinista por Consola (0 tokens de subagentes auditores):**
        - Si es bloque Backend: correr `npm test` (o el test focalizado con variables de entorno de test).
        - Si es bloque Frontend: correr `npm run build ; npm --prefix client run lint`.
     3. **Circuit Breaker Local:** Si un test o comando falla, corregir sobre el mismo contexto caliente. Si tras **2 intentos de corrección** persiste un bloqueo no previsto en el plan, **detenerse y preguntar al usuario** exponiendo el error exacto.
     4. **Commit del Bloque:** Una vez en verde, hacer `git add <archivos_explicitos>` y `git commit -m "feat(<scope>): Bi <descripción>"`.
3. **Cierre de Fase (`Bn`):**
   - Ejecutar la verificación oficial obligatoria:
     `npm test ; npm run build ; npm --prefix client run lint`
   - Actualizar `PROJECT_INDEX.md` (con su commit `docs(<scope>): actualizar PROJECT_INDEX`) y marcar `COMPLETADO` en `.MEMORY/active_tasks.md`.
   - Entregar al usuario el **Template U2 (Reporte Final de Cierre)**.

---

## 4. Delegación Opcional en Background (Subagente `implementer`)

Si el usuario no desea abrir un Chat 2 y pide explícitamente *"delegá la implementación de toda la fase desde acá"*, invocar **1 única instancia** del subagente `implementer` (`Model: 'pro'`) pasándole el plan completo para que ejecute todos los bloques `B1..Bn` en una sola corrida continua. **Nunca invocar un subagente por archivo.**

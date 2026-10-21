# Catálogo Canónico de Templates Oficiales (/atomic v5)

> Repositorio centralizado de los 9 contratos canónicos del flujo atómico con aislamiento de contexto v5.
> Modelos compatibles: Google Antigravity (Gemini Flash & Pro) y Claude Code (Haiku, Sonnet, Opus).

---

## 1. Templates Inter-Agente (M1 a M4)

### Template M1: Contexto Sintetizado de Fase (`00_CONTEXTO_FASE.md`)
*Ubicación: `<CARPETA_PLAN>/00_CONTEXTO_FASE.md` (Co-localizado en la carpeta del plan).*  
*Generado por los scouts cuantitativos (`scout`). Prohibido escanear el repositorio fuera de este contexto.*

```markdown
# CONTEXTO SINTETIZADO: [FASE / PLAN]
> Generado por scouts atómicos cuantitativos (<= 2 archivos por lote).
> Prohibido a los implementadores y diseñadores escanear el repositorio fuera de este documento.

## 1. Rutas y Módulos Relevantes
- Archivo A: `ruta/archivo_a.js:L10-L60`
- Archivo B: `ruta/archivo_b.js:L100-L150`

## 2. Contratos, Firmas y Funciones Exportadas
```javascript
export function funcionEjemplo(paramA, paramB) { ... }
```

## 3. Esquemas de Datos, DDL y Constantes
```sql
CREATE TABLE IF NOT EXISTS ejemplo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker TEXT NOT NULL
);
```

## 4. Alertas y Casos Borde Relevados
- Alerta 1: [Descripción de restricción técnica o caso borde detectado por los scouts]
```

---

### Template M1.1: Recibo de Lote de Scout (`SCOUT_BATCH_RECEIPT`)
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
- **METRICAS:** [Tokens: In=... | Cache=... | Out=... | Tiempo=...s | Costo Est.=$...]
```

---

### Template M2: Ficha de Tarea Atómica (`Ti_<nombre>.md`)
*Ubicación: `<CARPETA_PLAN>/tasks/Ti_<nombre>.md` o `<CARPETA_PLAN>/tareas/Ti_<nombre>.md`.*  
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

### Template M3: Handover Receipt del Implementador
*Emitido obligatoriamente por `implementer` al finalizar cada tarea `Ti`.*
*(Nota de Telemetría: El campo de tiempo real Wall-Clock es medido y consolidado por el Orquestador al registrar en `.MEMORY/telemetry.md`, descartando estimaciones subjetivas del subagente).*

```markdown
### HANDOVER_RECEIPT [Ti]
- **Archivos Modificados:** [`ruta/archivo.js:LX-LY`]
- **Contratos Implementados:** [Funciones/lógica adaptada según especificación]
- **Resultado de Smoke Test Local:** [Comando ejecutado y resultado]
- **Verificación de Invariantes:** [Sin rutas hardcodeadas, sin float para dinero, withTransaction síncrono]
- **Alertas / Casos Borde para el Auditor:** [Ninguno / Detalle específico]
- **METRICAS:** [Tokens: In=... | Cache=... | Out=... | Tiempo: medido por Orquestador]
```

---

### Template M4: Veredicto del Auditor Intermedio
*Emitido por `auditor_intermediate` para tareas con Dificultad Media o Alta.*

```markdown
STATUS: [APPROVED | REJECTED]
TAREA: [Ti]
ARCHIVOS_AUDITADOS: [Lista de archivos validados contra alcance LX-LY]
TESTS_EJECUTADOS: [Comando y resultado del smoke test]
TELEMETRIA: [Tokens: In=... | Cache=... | Out=... | Tiempo=...s]
DETALLE_FALLA (Solo si REJECTED):
- Archivo:Línea: `ruta/archivo.js:L45`
- Causa: [Motivo exacto de la falla o regresión]
- Corrección Requerida: [Acción correctiva para implementer]
- INTENTO_FALLIDO: [1 | 2 (Activar Circuit Breaker si es 2)]
```

---

## 2. Templates para el Usuario y Control de Flujo (U1 a U3)

### Template U1: Freno de Aprobación Humana Conceptual (Etapa 2)
*Emitido en Chat 1 por `designer_lead` / Orquestador tras la fragmentación.*

```markdown
## 📋 Plan de Tareas Atómicas Propuesto para [FASE / PLAN]
- **Objetivo Central:** [Descripción concisa]
- **Ruta del Plan:** `<CARPETA_PLAN>/`
- **Modalidad:** [Git | Pre-Git]
- **Complejidad Global:** [Baja | Media | Alta]

### Tabla de Ejecución Atómica
| Tarea | Descripción Breve | Dificultad | Modelo | Auditoría | Archivos Permitidos |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **T1** | Migración o esquema base | Baja | `flash` | Fast-Check | `ruta/db.js` |
| **T2** | Endpoint o parser | Media | `flash` | Requerida | `ruta/service.js` |
| **T3** | Motor de cálculo / core | Alta | `pro` | Requerida | `ruta/motor.js` |
| **T4** | UI o presentación | Media | `pro` | Requerida | `ruta/View.jsx` |
| **T5** | Documentación y cierre | Baja | `flash` | Fast-Check | `PROJECT_INDEX.md` |

---
**Acción Requerida:** Responde **"Aprobado"** para que el diseñador genere las fichas atómicas y emita el Prompt de Traspaso (Template U1.5), o indicá qué ajustes deseas realizar.
```

---

### Template U1.5: Prompt de Traspaso Canónico (Handoff Prompt de Chat 1 a Chat 2)
*Emitido al final de Chat 1 para traspasar la ejecución a Chat 2 con contexto cero.*

```markdown
---
### 🚀 Tareas Fragmentadas con Éxito — Listo para Implementar en Chat Nuevo

Se han generado las especificaciones atómicas en `<ruta_carpeta_plan>/tasks/` (o `<ruta_carpeta_plan>/tareas/`) y la cola en `plan_tasks.md`.  
Para iniciar la ejecución con **contexto virgen (ahorro del 80% en tokens y cero alucinaciones)**, abrí una **nueva conversación** y pegá el siguiente bloque:

```text
/atomic continue <ruta_carpeta_plan>
Iniciamos la ejecución de la fase documentada en `<ruta_carpeta_plan>`. La arquitectura y las tareas atómicas ya fueron aprobadas y fragmentadas. Por favor, ejecutá secuencialmente cada tarea Ti desde T1 con aislamiento estricto de contexto, auditoría condicional y registro de telemetría de tokens y tiempos hasta el reporte final.
```
---
```

---

### Template U2: Alerta Circuit Breaker (Fail-Fast 2 Errores A/B/C)
*Emitido inmediatamente por el Orquestador si una tarea acumula 2 rechazos consecutivos.*

```markdown
# ⚠️ [CIRCUIT BREAKER ACTIVADO — FLUJO DETENIDO]

> **Motivo:** Se detectaron 2 rechazos consecutivos en la tarea **[Ti - Nombre]**.
> Para evitar degradación cognitiva y consumo ciego de tokens, el flujo se congeló determinísticamente.

### 1. Resumen de la Incidencia
- **Tarea Afectada:** [Ti]
- **Archivos:** `[ruta/archivo.js]`
- **Intento 1:** [Falla detectada por el auditor]
- **Intento 2:** [Falla persistente o nueva regresión]

### 2. Causa Raíz
[Explicación técnica clara del conflicto, invariante violada o discrepancia de contrato]

### 3. Alternativas de Solución Propuestas
- **Opción A (Recomendada):** [Solución directa y robusta abordando la causa raíz]
- **Opción B (Desvío viable):** [Solución alternativa simplificada o de menor alcance]
- **Opción C (Rollback y Re-partición):** Descartar cambios de Ti y re-particionar en [Ti.1] y [Ti.2].

---
**Acción Requerida:** Indicá qué opción preferís (**A**, **B** o **C**) o proporcioná directrices técnicas para reanudar el flujo.
```

---

### Template U3: Reporte Final de Cierre (con dashboard de telemetría y costo)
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

- **Eficiencia de Prompt Caching (Cache Hit %):** ~20.8%
- **Costo Total Proyectado:** $0.0462 USD
- **Ahorro Estimado vs Monolito:** ~81% en tokens | ~95% en costo USD.

## 4. Desvíos, Correcciones y Decisiones Técnicas
- **Desvíos:** [Ninguno / Detalle]
- **Correcciones en Auditoría:** [Detalle de reintentos o ajustes]
- **Decisiones Técnicas:** [Decisiones adoptadas durante el desarrollo]
```

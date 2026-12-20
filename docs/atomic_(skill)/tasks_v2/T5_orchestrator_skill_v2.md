# [T5] Orquestación del Flujo `/atomic` v2

- **Fase:** Infraestructura de Agentes `atomic_v2`
- **Dificultad:** Alta
- **Modelo Asignado:** `pro` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Requerida
- **Archivos Permitidos:**
  - `.agents/skills/atomic/SKILL.md` (MODIFICAR)
  - `.claude/skills/atomic/SKILL.md` (MODIFICAR)

---

## 1. Objetivo y Responsabilidad
Actualizar las directrices del Orquestador de Estado en ambas habilidades (`/atomic` de Antigravity y Claude Code) para coordinar el nuevo ciclo de vida:

1. **Registro de Subagentes Actualizados:**
   - Registrar `explorer`, `designer_lead`, `designer_reviewer`, `implementer`, `auditor_intermediate` y `auditor_final`.
2. **Etapa 1 — Scout / Indexación:**
   - Invocar a `explorer` (`Model: 'flash'`) para generar `00_CONTEXTO_FASE.md`.
3. **Etapa 2 — Co-Diseño y Freno Humano:**
   - Invocar a `designer_lead` (`Model: 'pro'`) y opcionalmente a `designer_reviewer` para fases complejas.
   - Presentar al usuario el **Template U1 (Freno de Aprobación Humana)** con tabla resumen y detalle de cada tarea. Detener ejecución hasta recibir confirmación explícita.
4. **Etapa 3 — Bucle Quirúrgico `Ti` con Auditoría Condicional:**
   - Si `Dificultad == 'Baja'`: Fast-Check en el Orquestador (revisar que `git status` solo modificó los archivos permitidos). Omitir `auditor_intermediate`.
   - Si `Dificultad in ['Media', 'Alta']`: Invocar `auditor_intermediate` (`Model: 'flash'`).
   - Manejo de reintentos: Si `REJECTED` intento 1, re-invocar `implementer`. Si `REJECTED` intento 2 consecutivo, disparar inmediatamente el **Template U2 (Circuit Breaker con Opciones A/B/C)** y frenar.
   - Si `APPROVED`: Ejecutar commit atómico de `Ti`.
5. **Etapa 4 — Cierre con `auditor_final`:**
   - Invocar a `auditor_final` para suite completa y checklist de gobernanza.
   - Emitir al usuario el **Template U3 (Reporte Final de Cierre con Desvíos y Decisiones)**.

---

## 2. Instrucciones Específicas de Edición
- Actualizar `.agents/skills/atomic/SKILL.md` con las 4 etapas completas, la tabla de modelos y el protocolo Fast-Check.
- Replicar exactamente la lógica en `.claude/skills/atomic/SKILL.md`.

---

## 3. Criterio de Verificación
- Las habilidades reflejan la nomenclatura exacta y las 4 etapas con auditoría condicional y Circuit Breaker.

---

## 4. Commit Previsto
`feat(atomic-v2): T5 actualizar habilidad orquestadora atomic v2 con auditoria condicional y circuit breaker`

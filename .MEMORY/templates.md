# Catálogo Canónico de Plantillas (`/atomic` v6 Lean)

> Repositorio de las **2 únicas plantillas** del flujo Lean de 2 sesiones (Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2).
> Sin recibos intermedios `M1..M4` ni creación de fichas individuales por archivo.

---

## 1. Template U1: Plan de Ejecución por Bloques + Prompt de Handoff (Fin de Chat 1)

*Se guarda al final del documento de la fase y se presenta al usuario al cerrar el co-diseño en el Chat 1.*

```markdown
## 📋 Plan de Ejecución por Bloques: [FASE / PLAN]

- **Objetivo:** [Resumen de 1-2 líneas]
- **Documento del Plan:** `<ruta_archivo_plan>`
- **Archivos Involucrados:** `[lista de archivos a crear/editar]`

### Bloques Cohesivos de Implementación (1 solo Ejecutor con Prompt Cache)
| Bloque | Capa / Alcance | Archivos a Modificar | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | Backend / DB / Servicios + Tests | `server/...`, `server/tests/...` | `npm test` | `feat(<scope>): B1 ...` |
| **B2** | Frontend / API / Componentes | `client/src/...` | `npm run build ; npm --prefix client run lint` | `feat(<scope>): B2 ...` |
| **B3** | Cierre y Documentación | `PROJECT_INDEX.md`, `.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `docs(<scope>): actualizar PROJECT_INDEX` |

### Decisiones y Casos Borde Acordados
- [Punto 1: contratos, validaciones o reglas específicas acordadas en el co-diseño]
- [Punto 2: ...]

---
### 🚀 Listo para Ejecutar en Chat 2 (Contexto Limpio + Caché Continua)

Abrí un **nuevo chat** (con **Claude Sonnet** o **Gemini Pro** en exigencia **Media**) y pegá:

```text
/atomic continue <ruta_archivo_plan>
Implementá de forma continua los bloques B1..Bn definidos en <ruta_archivo_plan>, validando cada bloque por consola y haciendo un commit por bloque hasta el cierre de la fase.
```
```

---

## 2. Template U2: Reporte Final de Cierre de Fase (Fin de Chat 2)

*Emitido por el agente ejecutor al completar todos los bloques y las validaciones oficiales.*

```markdown
# 🏁 Reporte de Cierre: [FASE / PLAN]

## 1. Bloques Completados y Commits
- [x] **B1:** [Descripción] — Commit: `<hash>`
- [x] **B2:** [Descripción] — Commit: `<hash>`
- [x] **B3:** Actualización de `PROJECT_INDEX.md` — Commit: `<hash>`

## 2. Verificación Determinista Oficial
- `npm test`: ✅ [Resultado / cantidad de tests en verde]
- `npm run build`: ✅ [Sin errores]
- `npm --prefix client run lint`: ✅ [Sin errores nuevos]
- Invariantes (`AGENTS.md` / `.MEMORY/architecture.md`): ✅ Cumplidos

## 3. Notas o Decisiones de Implementación
- [Sin desvíos respecto al plan / Detalle conciso si hubo algún ajuste menor]
```

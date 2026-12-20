# [T3] Motor de Scouts Cuantitativos ($\le 2$ archivos) y Recibo M1.1

- **Fase:** Infraestructura `/atomic` v5
- **Dificultad:** Baja
- **Modelo Asignado:** `flash` (Antigravity) / `haiku` (Claude Code)
- **Auditoría Intermedia:** Fast-Check
- **Archivos Permitidos:**
  - `.agents/subagents/explorer.md` (MODIFICAR)
  - `.claude/agents/explorer.md` (MODIFICAR)

---

## 1. Objetivo y Responsabilidad
Redefinir las instrucciones operativas del subagente `explorer` para transformarlo en un **Scout Atómico Cuantitativo**:

1. **Regla de Lotes de Máximo 2 Archivos:**
   - La partición es determinística: $\lceil N / 2 \rceil$ scouts. Ningún scout recibe más de 2 archivos.
2. **Aislamiento Estricto de Archivos Pesados (> 30 KB):**
   - Cualquier archivo de más de 30 KB recibe un scout exclusivo de 1 solo archivo.
   - Se le **prohíbe terminantemente** leer el archivo completo; debe usar lecturas por rangos de líneas (`StartLine`/`EndLine`) o búsquedas focalizadas en funciones específicas.
3. **Presupuesto Estricto de Salida:**
   - Cada scout debe emitir su reporte en un bloque de $< 40$ líneas con el formato canónico **`### SCOUT_BATCH_RECEIPT` (Template M1.1)**.
4. **Telemetría de Turno:**
   - Cada scout debe incluir al pie de su recibo el reporte de métricas estimadas del turno (`Tokens In, Cache In, Tokens Out, Tiempo`).
5. **Destino de Salida:**
   - La síntesis de los lotes se vuelca directamente en `<CARPETA_PLAN>/00_CONTEXTO_FASE.md` (aislado por plan).

---

## 2. Criterios de Aceptación
1. `.agents/subagents/explorer.md` y `.claude/agents/explorer.md` contienen la regla $\le 2$ archivos, la prohibición de lectura completa en archivos $> 30\text{ KB}$ y el formato `### SCOUT_BATCH_RECEIPT`.
2. Se incluye la directriz de telemetría de turno.

---

## 3. Commit Previsto
`feat(atomic-v5): T3 configurar scouts cuantitativos en lotes y recibo M1.1`

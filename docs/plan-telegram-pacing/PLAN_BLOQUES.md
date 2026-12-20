# Plan de Ejecución por Bloques: Pacing en Telegram (`docs/plan-telegram-pacing`)

> **Módulo:** Integración de Ritmo de Gasto (Pacing) en Telegram: Comando `/ritmo` / `/pacing` y Monitor de Alertas Proactivas por Hitos con Salto Inteligente y Diagnóstico Formal.  
> **Flujo:** `/atomic` v6 Lean (Co-Diseño en Chat 1 $\rightarrow$ Ejecución Continua por Bloques en Chat 2).  
> **Estado:** `DISEÑO`

---

## 1. Alcance y Especificación Funcional

### A. Comando `/ritmo` o `/pacing` (Interactivo, Ultra-Legible)
- **Propósito:** Consulta instantánea bajo demanda del estado exclusivo de **gastos variables**, eliminando distracciones de fijos y cuotas.
- **Campos del mensaje (5 viñetas + 1 diagnóstico):**
  1. **Gastado:** Monto actual de variables acumulados vs Benchmark 3M y porcentaje consumido.
  2. **Margen restante:** Monto disponible antes de alcanzar el 100% del límite histórico (o **Sobregiro actual** si ya superó el 100%).
  3. **Mes restante:** Días que quedan en el mes y porcentaje de tiempo restante.
  4. **Promedio diario:** Gasto promedio por día transcurrido.
  5. **Proyección al ritmo actual:** Estimación matemática a fin de mes y porcentaje de desvío vs histórico.
  6. **Diagnóstico objetivo:** Evaluación concisa y formal de la situación.

### B. Monitor de Alertas Proactivas por Hitos
- **Hitos base:** `50%`, `75%`, `100%` del benchmark histórico mensual de variables ($B_{3m}$).
- **Hitos de sobregiro:** A partir del 100%, cada escalón de $25\%$ adicional:
  $$H_k = 100 + (k \times 25) \implies 125\%, 150\%, 175\%, 200\%, \dots$$
- **Salto Inteligente Anti-Spam (Ejemplo $102\% \to 156\%$):**
  - Si un gasto produce un salto abrupto (ej. de 102% a 156%), se calcula el hito alcanzado más alto ($150\%$) y **se omite el aviso intermedio del 125%**.
  - Se emite un único mensaje con el hito consolidado actual, actualizando la clave de persistencia `pacing_milestone_sent_YYYY-MM` a 150.
- **Diagnóstico Formal Contextual (Cruce Gasto vs. Tiempo):**
  - El mensaje no es estático: evalúa la velocidad relativa entre el porcentaje gastado y el avance del calendario:
    - *50% a día 5:* Consumo acelerado / riesgo de sobregiro temprano.
    - *50% a día 26:* Ritmo favorable / consumo estrictamente controlado sobre el cierre.
    - *100% a día 7:* Límite mensual agotado tempranamente / alerta crítica.
    - *100% a día 30:* Límite mensual alcanzado en fecha prevista / alineado con histórico.
- **Ventana de cortesía:** Evaluado periódicamente en `reminderScheduler.js` dentro del horario 09:00 a 21:00 ART para evitar interrupciones nocturnas.

---

## 2. Bloques Cohesivos de Implementación (`B1..B3`)

| Bloque | Capa / Alcance | Archivos a Modificar / Crear | Validación Determinista (Consola) | Commit Previsto |
| :---: | :--- | :--- | :--- | :--- |
| **B1** | Core Service Pacing Modular | `server/services/pacingService.js` (nuevo)<br>`server/routes/pacing.js`<br>`server/services/pacingService.test.js` (nuevo) | `npm test` | `feat(pacing): B1 modularizar motor de calculo en pacingService y tests unitarios` |
| **B2** | Monitor de Hitos y Alertas Proactivas | `server/services/reminderScheduler.js`<br>`server/services/reminderScheduler.test.js` | `npm test` | `feat(telegram): B2 implementar monitor de hitos proactivo con salto inteligente y diagnostico formal` |
| **B3** | Comando `/ritmo` / `/pacing` + Cierre | `server/services/telegramBot.js`<br>`server/services/telegramBot.test.js`<br>`PROJECT_INDEX.md`<br>`.MEMORY/active_tasks.md` | `npm test ; npm run build ; npm --prefix client run lint` | `feat(telegram): B3 agregar comando /ritmo y /pacing y actualizar documentacion` |

---

## 3. Decisiones Técnicas y Reglas de Dominio

1. **Modularización limpia sin breaking changes:**
   - La función `calculatePacing(dbInstance, { month, currency, todayStr })` se extrae a `server/services/pacingService.js`.
   - `server/routes/pacing.js` simplemente consume `calculatePacing`, manteniendo idéntico contrato HTTP JSON para el frontend.
2. **Persistencia Ligera en SQLite:**
   - Seguimiento del último hito notificado vía tabla `settings` (clave `pacing_milestone_sent_${month}`, valor entero `50`, `75`, `100`, `125`, etc.).
   - Cero migraciones de esquema requeridas.
3. **Manejo de Casos Borde:**
   - Sin histórico previo ($B_{3m} = \text{null}$ o 0): No dispara alertas proactivas y en `/ritmo` indica claramente que se requiere al menos un mes con registros para establecer el benchmark.
   - Retrocesos por edición/borrado: Si un gasto se elimina y el porcentaje desciende, `pacing_milestone_sent_${month}` no retrocede para evitar repetir alertas ya notificadas al usuario.
4. **Respeto de Invariantes (`AGENTS.md`):**
   - Redondeo con `roundMoney(val, currency)`.
   - `server/routes/analytics.js` y `data/finanzas.db` permanecen 100% intocados.
   - En consola de PowerShell 5.1 no se usa `&&`.

---

## 4. Prompt de Handoff (Template U1)

Para ejecutar este plan en un nuevo chat con contexto fresco y caché optimizada, utilizá:

```text
/atomic continue docs/plan-telegram-pacing
Implementá de forma continua los bloques B1 a B3 definidos en docs/plan-telegram-pacing/PLAN_BLOQUES.md, validando cada bloque por consola y realizando un commit por bloque hasta el cierre de la fase.
```

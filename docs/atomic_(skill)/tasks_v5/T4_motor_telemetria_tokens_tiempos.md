# [T4] Especificación del Motor de Telemetría (Tokens In/Cache/Out y Tiempos)

- **Fase:** Infraestructura `/atomic` v5
- **Dificultad:** Media
- **Modelo Asignado:** `flash` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Requerida
- **Archivos Permitidos:**
  - `.MEMORY/telemetry.md` (CREAR)
  - `.MEMORY/templates.md` (MODIFICAR)

---

## 1. Objetivo y Responsabilidad
Implementar la infraestructura y contratos para la contabilidad operativa de consumo de tokens y tiempos por agente y por fase:

1. **Creación de `.MEMORY/telemetry.md`:**
   - Crear el archivo de persistencia acumulativa con formato tabular por fase/plan:
     `| Agente / Instancia | Rol | Modelo | Tokens In | Cache In | Tokens Out | Tiempo (s) | Costo Est. USD |`
   - Incorporar fórmulas de cálculo de eficiencia de Prompt Caching:
     $$\text{Cache Hit \%} = \frac{T_{\text{cache}}}{T_{\text{in}} + T_{\text{cache}}} \times 100$$
2. **Actualización de Templates Canónicos en `.MEMORY/templates.md`:**
   - **Template M1.1 (`SCOUT_BATCH_RECEIPT`):** Incluir línea de telemetría de turno.
   - **Template M3 (`HANDOVER_RECEIPT`):** Incluir bloque de telemetría del implementador (`Tokens: In=X | Cache=Y | Out=Z | Tiempo=Ws`).
   - **Template M4 (Veredicto Auditor):** Incluir métricas de la verificación.
   - **Template U3 (Reporte Final):** Incluir la sección consolidada **"4. Telemetría y Rendimiento Operativo de la Fase"** con desglose por agente, totales, ahorro por caché y costo estimado.
3. **Valores Tarifarios de Referencia:**
   - Fijar en `telemetry.md` los costos estándar por millón de tokens para Gemini 2.5/3.0 Pro & Flash y Claude Sonnet/Haiku.

---

## 2. Criterios de Aceptación
1. `.MEMORY/telemetry.md` existe y tiene el formato canónico listo para recibir registros.
2. `.MEMORY/templates.md` tiene reflejada la telemetría en los templates M1.1, M3, M4 y U3.

---

## 3. Commit Previsto
`feat(atomic-v5): T4 disenar motor de telemetria y actualizar templates canonicos`

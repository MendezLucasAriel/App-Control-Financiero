# [T7] Gobernanza, Sincronización y Redacción de la Guía v5 (con Freno Humano)

- **Fase:** Infraestructura `/atomic` v5
- **Dificultad:** Baja
- **Modelo Asignado:** `flash` (Antigravity) / `sonnet` (Claude Code)
- **Auditoría Intermedia:** Freno Humano Obligatorio (Revisión de Guía antes del Commit)
- **Archivos Permitidos:**
  - `AGENTS.md` (MODIFICAR Sección 12)
  - `PROJECT_INDEX.md` (MODIFICAR)
  - `docs/atomic_(skill)/v5_GUIA_ATOMIC.md` (CREAR)

---

## 1. Objetivo y Responsabilidad
Cierre de infraestructura, actualización de índices de gobernanza y generación del entregable final para exportar, con **pausa obligatoria previa al commit**:

1. **Sincronizar `AGENTS.md` (Sección 12):**
   - Incorporar las reglas de v5: scouts cuantitativos $\le 2$ archivos, aislamiento multi-plan en carpeta documental, protocolo de 2 chats con Template U1.5, soporte Pre-Git y registro de telemetría.
   - **Invariante Crítico:** Asegurar que `(Get-Item AGENTS.md).Length` permanezca estrictamente por debajo de los 24.000 bytes.
2. **Actualizar `PROJECT_INDEX.md`:**
   - Registrar la migración a `.MEMORY/`, la infraestructura v5 y la nueva documentación en `docs/atomic_(skill)/`.
3. **Redactar `docs/atomic_(skill)/v5_GUIA_ATOMIC.md`:**
   - Documento canónico, 100% autocontenido y listo para copiar/pegar en cualquier otro repositorio.
   - **Estructura de Apertura Obligatoria (¿Por qué aplicar Atomic?):**
     Lo primero que debe visualizar el usuario al abrir la guía es la fundamentación empírica de **por qué es recomendable aplicar Atomic frente al uso convencional**, encabezado por las dos tablas comparativas cuantitativas:
     - **Tabla 1 (Los 4 Paradigmas - Sección 5.1 de v4):** Comparación rigurosa entre Chat Monolítico, Dual-Chat Tradicional, Multi-Agente Sesión Continua y Multi-Agente Sesión Partida (`/atomic continue`), evidenciando el -81% en tokens de input, -95% de costo en modelos estratificados ($0.09 vs $1.68 USD) y cero arrastre de ruido.
     - **Tabla 2 (Scouts Cuantitativos en Lotes - Sección 5.0 de v4):** Caso testigo con partición $\lceil N / 2 \rceil$ (lotes $\le 2$ archivos) vs Scout Monolítico vs Scouts por Subsistemas, demostrando el 55% de ahorro de tokens y reducción de wall-clock a 11s.
   - **Cuerpo Completo del Sistema:** Topología Turnkey de carpetas y archivos, las 2 capas de `architecture.md`, el catálogo completo de los 9 templates canónicos (M1-M4, U1, U1.5, U2, U3), las especificaciones de los 6 subagentes y la habilidad `SKILL.md` v5 lista para exportar.
4. **Freno de Aprobación Humana (NO auto-commitear):**
   - Al terminar de redactar `v5_GUIA_ATOMIC.md` y verificar que la suite técnica esté en verde (`npm test`, build y lint), el agente **NO DEBE realizar el commit automáticamente**.
   - Debe detenerse, presentar la guía para revisión humana y esperar la aprobación explícita del usuario antes de ejecutar el commit de cierre.

---

## 2. Criterios de Aceptación
1. `AGENTS.md` sincronizado con tamaño $< 24.000$ bytes.
2. `PROJECT_INDEX.md` actualizado.
3. `docs/atomic_(skill)/v5_GUIA_ATOMIC.md` creado conteniendo en su inicio inmediato ambas tablas comparativas (4 Paradigmas y Scouts Cuantitativos).
4. Suite oficial en verde (`npm test ; npm run build ; npm --prefix client run lint`).
5. El agente se detiene y espera la confirmación humana antes de commitear T7.

---

## 3. Commit Previsto
*(A ejecutar ÚNICAMENTE tras la aprobación explícita del usuario)*:  
`docs(atomic-v5): T7 actualizar gobernanza PROJECT_INDEX y redactar guia v5`

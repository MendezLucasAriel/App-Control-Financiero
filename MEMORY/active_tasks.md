# Cola de Tareas Atómicas y Estado de Ejecución (`active_tasks.md`)

- **Objetivo Activo**: *(Sin objetivo activo)*
- **Rama Activa**: `main`
- **Estado Global**: `INACTIVO`

> **Instrucciones de Uso (`/atomic` y `/atomic continue`)**:
> - Invoque `/atomic <objetivo>` para iniciar un nuevo ciclo: el Orquestador delegará en `explorer` la recolección de coordenadas, luego en `planner` la partición en tareas atómicas `T1..Tn`, y ejecutará secuencialmente cada `Ti` (`implementer` → `auditor` → commit atómico).
> - Invoque `/atomic continue` para retomar la primera tarea pendiente (`[ ]` o `[/]`) en la cola sin re-explorar todo el repositorio.
> - Al finalizar todas las tareas (`[x]`), restablezca este archivo a `Estado Global: INACTIVO`.

---

## 1. Contexto General del Objetivo

*(Pendiente de definición al iniciar `/atomic <objetivo>`)*

---

## 2. Mapa de Coordenadas Recolectado (Output de `explorer`)

*(Sin coordenadas activas — `explorer` registrará aquí las rutas y rangos exactos `LX-LY` de los archivos relevantes)*

---

## 3. Cola de Tareas Atómicas (`T1..Tn`)

| ID | Estado | Descripción de la Tarea Atómica | Archivos Permitidos (`LX-LY`) | Criterio de Verificación | Commit Previsto |
| :--- | :---: | :--- | :--- | :--- | :--- |
| *(Vacío)* | `-` | *(Sin tareas en cola)* | `-` | `-` | `-` |

---

## 4. Bitácora de Ejecución y Auditoría

*(Sin registros en el ciclo actual)*

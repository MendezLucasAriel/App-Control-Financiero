# C3B · Tarea T6.2: Banner Informativo de Cola en `CarteraView.jsx` (`client/src/components/cartera/CarteraView.jsx`)

> **Fase:** C3B (Mercados adicionales, Data Lake y Cola de Consultas)  
> **Rama de trabajo:** `feat/cartera-c3b-mercados`  
> **Commit de la tarea:** `feat(cartera-c3b): T6.2 banner informativo de cola de mercado en cartera view`

---

## 1. Prerrequisitos

- [x] Cliente API `fetchCarteraQueueStatus` disponible (T6.1).
- [x] Estilos y primitivas UI de Tailwind en el proyecto.

---

## 2. Archivos permitidos

| Archivo | Acción | Descripción |
|---|---|---|
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR | Banner informativo condicional cuando la cola de Alpha Vantage esté pausada por cupo diario |

---

## 3. Instrucciones detalladas

1. **Consulta de Estado**:
   - En la carga de `CarteraView`, invocar `fetchCarteraQueueStatus()`.
2. **Renderizado del Banner**:
   - Si `queueStatus?.isPaused && queueStatus?.pendingCount > 0`:
     - Mostrar un banner sutil con borde ámbar (`border-amber-500/30 bg-amber-500/10 text-amber-200`):
       > *"Consultas de estados contables pausadas (cupo diario de Alpha Vantage alcanzado: 25/25). Hay {queueStatus.pendingCount} consultas en cola que se procesarán automáticamente al renovarse el cupo."*
3. **Comportamiento**:
   - No intrusivo, posicionado en la cabecera del módulo Cartera por encima de las pestañas o métricas globales.

---

## 4. Verificación

- `npm run build` sin errores.
- `npm --prefix client run lint` sin advertencias nuevas.

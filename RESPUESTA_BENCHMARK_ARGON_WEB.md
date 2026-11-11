# Especificación Técnica: Diseño del Benchmark v2 (Directivas para Agente Local)

Este documento resume las conclusiones arquitectónicas del Benchmark v1 y define los parámetros experimentales, modelos, estrategias de orquestación, tareas y fórmulas de puntuación para construir el **Harness del Benchmark v2**.

---

## 1. Contexto de Hardware y Configuración Base del Motor

* **Cuello de botella físico detectado:** El Ryzen 5 5600G limita el enlace con la RX 6600 (8 GB VRAM) a **PCIe 3.0 x8** (~7.8 GB/s) y la memoria del sistema a **DDR4 Dual-Channel** (~40–45 GB/s). Los modelos densos mayores a 9B que desbordan VRAM sufren colapso de velocidad (ej. `qwen2.5-coder-14b` a 3.5 t/s).
* **Regla para modelos MoE en Benchmark v2:** Reemplazar `--n-cpu-moe` por delegación selectiva de tensores para mantener el 100% de la atención (MLA/GQA) y la caché KV en los 8 GB de VRAM (Vulkan), enviando a la CPU únicamente las capas FFN de expertos condicionales:
```bash
llama-server.exe -m <modelo.gguf> -ngl 99 -ot "\.ffn_.*_exps\.=CPU" -fa -ctk q8_0 -ctv q8_0 --cache-reuse 256

```


* **Mitigación de *Grammar/Markdown Collapse*:** Para evitar el 0% de compilación por texto explicativo infiltrado en el código, todas las corridas de generación de código deben usar **Assistant Prefill** (iniciar la respuesta con `package ...` o `import ...`) y secuencia de parada `stop: ["```"]`.

---

## 2. Modelos Candidatos a Evaluar y Justificación

| Modelo | Rol en el Benchmark | Parámetros (Total / Activos) | Justificación Técnica para este Hardware |
| --- | --- | --- | --- |
| **`deepseek-coder-v2-lite-moe`** | Baseline MoE (Campeón v1) | 16B / 2.4B | Ganador actual (68.3 pts). Punto de referencia para medir si los nuevos MoE y el flag `-ot` mejoran su 23.8% de Zero-Shot y 14.7 t/s. |
| **`yi-coder-9b`** | Baseline Velocidad (Tier 1) | 9B / 9B | Campeón en velocidad (30.7 t/s) y Zero-Shot en modelos rápidos (34.3%). Supera estrictamente a `qwen2.5-coder-7b` en Go y Node. |
| **`qwen3-8b` (`think` / `nothink`)** | Baseline Planner / Dual | 8B / 8B | Permite evaluar el costo/beneficio del razonamiento explícito en tareas matemáticas complejas sin cambiar de pesos en VRAM. |
| **`Qwen3-Coder-30B-A3B-Instruct`** | **Nuevo Candidato #1 (MoE)** | 30.5B / 3.3B | En `Q4_K_M` (~18 GB) entra cómodo en los 32 GB de RAM. Solo activa 3.3B por token (velocidad estimada de 10–14 t/s en el 5600G), pero aporta el conocimiento de un modelo de 30B. |
| **`Qwen3-30B-A3B` (Base Dual)** | **Nuevo Candidato #2 (Híbrido Unificado)** | 30.5B / 3.3B | Permite hacer el Pase 1 (Planner con `/think`) y el Pase 2 (Coder con `/no_think`) usando el **mismo modelo en memoria**, eliminando el tiempo muerto de *model swapping* y reutilizando el 100% del KV cache. |
| **`Moonlight-16B-A3B-Instruct`** | **Nuevo Candidato #3 (MoE)** | 16B / 3.0B | Misma arquitectura (MLA + MoE) y huella de memoria (~9.5 GB) que DeepSeek-V2-Lite, pero entrenado con el optimizador Muon sobre 5.7T tokens. Debería corregir la baja precisión en el Intento 1 (Zero-Shot). |
| **`Ling-Lite-1.5` / `Ring-Lite**` | **Nuevo Candidato #4 (MoE Ligero)** | 16.8B / 2.75B | Activa solo 2.75B por token. `Ring-Lite` aplica RL conciso que evita el desborde de ventana de contexto observado en `qwen3-8b-think`. |

*(Nota: Descartar del Benchmark v2 a `qwen2.5-coder-7b`, `deepseek-r1-distill-qwen-7b` y `glm-z1-9b` por inferioridad demostrada en v1).*

---

## 3. Experimento del $N$ Óptimo de Repeticiones (Curva de Convergencia vs. Degradación)

El objetivo es encontrar empíricamente el **punto de inflexión ($N^*$)** evaluando $k \in \{1, 2, 3, 4, 5, 6\}$ bajo tres regímenes de repetición para verificar en qué iteración la ganancia marginal se vuelve nula o empieza a degradar el código:

1. **Régimen A — Sampling Estocástico a Ciegas (`Blind pass@k`):**
* Hasta 6 corridas independientes a `temp = 0.6` con el mismo prompt base.
* *Qué mide:* El techo de exploración estocástica de los expertos del MoE sin ayuda externa.


2. **Régimen B — Loop Conversacional Acumulativo (`Multi-Turn Feedback`):**
* En cada fallo $k$, se agrega al historial el código fallido y el `stderr` del compilador/test (`Intento 1 -> Error 1 -> Intento 2 -> Error 2...`).
* *Qué mide:* En qué iteración $N$ aparece la **degradación por contagio contextual (*Context Poisoning*)**, donde el modelo empieza a ciclar sobre el mismo error o rompe tests que antes pasaban.


3. **Régimen C — *Single-Turn Reset & Inject* (Recomendado):**
* En cada reintento $k$, se descarta el historial previo. Se envía únicamente: `[Prompt Original Inmutable (Cacheado)] + [Último Código Generado en k-1] + [Primeras 15 líneas del stderr / test diff]`.
* Temperatura dinámica: `temp = 0.2` si el error en $k-1$ fue de compilación/sintaxis; `temp = 0.65` si compiló pero falló la aserción matemática.
* *Qué mide:* Si el reseteo de contexto evita la degradación después de la 3ra o 4ta pasada y mantiene el TTFT por debajo de 250 ms gracias a `--cache-reuse`.



---

## 4. Estrategias de Orquestación a Probar y Estimaciones Esperadas

| Estrategia | Flujo de Ejecución | Éxito Esperado (Go / Node) | Latencia Media Estimada | Punto de Inflexión Esperado ($N^*$) |
| --- | --- | --- | --- | --- |
| **E1: Monolítico Blind Sampling** | `MoE` en Régimen A ($k = 1 \dots 6$) | ~75% / ~93% | 77s ($k=1$) hasta 420s ($k=6$) | **$N^* = 3$ o $4$**. En $k \ge 5$ la ganancia marginal caerá por debajo del 3% por minuto invertido. |
| **E2: Monolítico Reset & Inject** | `MoE` en Régimen C con `go test` / `node --test` ($k = 1 \dots 5$) | ~84% / ~96% | ~115s promedio ponderado | **$N^* = 3$** (1 base + 2 correcciones). Si en la 2da corrección con `stderr` no sale, el fallo es de capacidad del modelo y en $k \ge 4$ ciclará. |
| **E3: Cascada Tier 1 $\rightarrow$ Tier 2** | Intento 1 en `yi-coder-9b` (`temp=0.2`). Si falla el test, pasa código + error a `MoE` (Régimen C, hasta 2 pasadas) | ~82% / **~97%** | **~48s en Node** / ~85s en Go | **$N^* = 1$ (Tier 1) + $2$ (Tier 2)**. Óptimo de Pareto en velocidad para el repositorio Node.js 22. |
| **E4: Híbrido Planner $\rightarrow$ Coder (Batch Phasing)** | **Fase 1 (Lote):** `qwen3-8b-think` (o `Qwen3-30B-A3B /think`) genera contrato *Spec-as-Skeleton* (firma + invariantes en comentarios, filtrando el bloque `<think>`). **Fase 2:** `MoE` implementa el esqueleto (hasta $k=3$ con Régimen C). | **~90%** / ~96% | ~110s (sin swap en caliente) | **$N^* = 2$ en el Coder**. Al recibir los edge cases (`NaN`s, inicialización Wilder) resueltos en el esqueleto, el Coder debería acertar en $k=1$ o $k=2$. |

---

## 5. Sugerencias para el Diseño del Benchmark v2 (Tareas, Métricas y Scoring)

### A. Diseño de Tareas (Ampliación y Estrés)

1. **Dominio Go (Series Temporales y Estado):**
* Mantener los 4 Tiers actuales, pero estandarizar el output del Planner hacia el formato **Spec-as-Skeleton** (código Go con la firma exacta y comentarios `// INVARIANT 1..N:` especificando cómo tratar `len < period`, `NaN`s al inicio, semilla SMA y `NaN`s intermedios).
* Agregar un **Tier 5 (Concurrencia y Streaming):** Actualización incremental de un indicador ($O(1)$ por tick usando un buffer circular o struct de estado) frente a recálculo de slice completo, para medir si el modelo entiende mutación de punteros en Go.


2. **Dominio Node.js 22 (Repositorio Financiero):**
* Dividir las tareas en dos etiquetas para entrenar un **Router Estático**:
* *Tag `FAST_NODE`:* Regex bancarias argentinas (CBU/CVU/Alias/CUIT), manejo de fechas UTC-3, consultas SQLite parametrizadas.
* *Tag `STRICT_FINANCE`:* Formateo contable `Intl.NumberFormat` (`es-AR`), aritmética de punto fijo/centavos (evitar drift de `IEEE 754`), y *monkey-patching* de módulos ESM nativos.





### B. Métricas que el Harness debe registrar en cada corrida (JSON Log)

Para poder graficar la curva de convergencia y degradación en cada intento $k \in \{1 \dots 6\}$, el harness debe guardar por cada `(modelo, estrategia, tarea, intento_k)`:

* `status`: `PASS` | `FAIL_ASSERTION` | `FAIL_COMPILE` | `FAIL_TIMEOUT_TRUNCATED`.
* `passed_assertions_ratio`: Fracción de tests unitarios superados (ej. `4/5 = 0.80`). Esto es vital para detectar **degradación** (si en $k=2$ pasaba `4/5` y en $k=3$ pasa `2/5` o deja de compilar).
* `ttft_ms`: Tiempo hasta el primer token (para verificar que el KV Cache Reuse funcione en $k \ge 2$).
* `decode_time_ms` y `tokens_generated`: Para penalizar modelos verborrágicos.
* `model_swap_overhead_ms`: Tiempo muerto de carga en VRAM si la estrategia cambia de modelo.

### C. Nueva Fórmula de Scoring v2 (Ajustada por $N$ y Eficiencia Temporal)

El Score v1 premiaba calidad bruta y TPS, pero no castigaba el tiempo acumulado de necesitar $N$ pasadas ni premiaba encontrar la solución temprano con ayuda del compilador. Para el Benchmark v2, el agente local debe calcular dos puntajes:

1. **Tasa de Degradación por Iteración ($D_k$):**

$$D_k = \frac{\text{Tareas donde } \text{Score}(k) < \text{Score}(k-1)}{\text{Total de tareas reintentadas en } k}$$



*Regla de corte automático:* El $N$ óptimo ($N^*$) de una estrategia se alcanza en el último intento donde la ganancia de resolución neta ($\Delta \text{Pass}_k$) supera el **4%** y $D_k$ es menor al **15%**.
2. **Score de Ingeniería v2 ($S_{\text{v2}}$ de 0 a 100):**

$$S_{\text{v2}}(k) = 0.35 \cdot \text{GoPass}(k) + 0.35 \cdot \text{NodePass}(k) + 0.15 \cdot \text{Pass@1} + 0.15 \cdot \text{EficienciaTemporal}(k)$$



Donde la **Eficiencia Temporal** penaliza logarítmicamente el tiempo esperado acumulado ($\mathbb{E}[T_k]$ en segundos) respecto a un presupuesto objetivo de $T_{\text{target}} = 30\text{ s}$:

$$\text{EficienciaTemporal}(k) = 100 \times \max\left(0, \; 1 - \frac{\ln(\max(1, \mathbb{E}[T_k] / 30))}{\ln(300 / 30)}\right)$$



*(Si una estrategia resuelve el problema en $\le 30\text{ s}$ promedio obtiene 100 pts de eficiencia; si tarda $90\text{ s}$ obtiene ~52 pts; si alcanza o supera los $300\text{ s}$ acumulados obtiene 0 pts en ese 15%).*
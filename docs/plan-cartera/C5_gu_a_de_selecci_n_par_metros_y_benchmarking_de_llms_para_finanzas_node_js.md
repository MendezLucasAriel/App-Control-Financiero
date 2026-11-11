# Guía de Evaluación y Benchmarking de LLMs Locales para Análisis Financiero (Node.js)

Este documento define los criterios de arquitectura para decidir entre enviar **JSON crudo vs. datos procesados** desde Node.js, y el protocolo de pruebas (benchmarking) para elegir el modelo óptimo en local.

## 1. Arquitectura en Node.js: ¿Pasar el JSON Crudo o Datos Procesados?

Antes de elegir el modelo definitivo, tu investigación local debe resolver qué formato de entrada (`payload`) le entrega Node.js al LLM. Existen tres variantes que debes poner a prueba:

| Variante de Entrada | En qué consiste | Ventajas | Desventajas / Riesgos | 
| ----- | ----- | ----- | ----- | 
| **Variante 1: JSON Crudo (Raw API Dump)** | Pasar el objeto JSON completo tal como sale de la fuente de datos (ej. Yahoo Finance, FMP, SEC), con todas sus llaves anidadas y metadatos. | Cero trabajo previo de filtrado en Node.js; el LLM tiene acceso a absolutamente todos los campos por si alguno resulta relevante. | **1. Ruido sintáctico:** Miles de tokens gastados en comillas, llaves repetidas y metadatos inútiles.  **2. Fenómeno *Lost in the Middle*:** Los modelos locales de $7\text{B}\text{--}14\text{B}$ pierden precisión cuando el dato clave está enterrado en la línea $800$ de un JSON gigante.  **3. Lentitud:** Tarda mucho más en leer el prompt (`prompt_eval_duration`). | 
| **Variante 2: JSON Procesado y Podado (Pruned JSON)** | Node.js filtra las llaves irrelevantes, calcula de forma determinista las métricas exactas ($\text{WACC}$, $\text{FCF}$, $\text{DCF}$, ratios) y le pasa un JSON limpio de $30\text{--}60$ líneas solo con las métricas clave e históricos resumidos. | Mantiene la estructura estricta clave-valor que modelos como `qwen2.5-coder` leen a la perfección, pero reduce el consumo de tokens en un $80\%$. | Si podas un campo contable secundario que tenía una anomalía (ej. una nota de deuda a corto plazo), el LLM no podrá verla. | 
| **Variante 3: Resumen Estructurado en Markdown** | Node.js transforma el JSON en tablas Markdown limpias y bloques de indicadores antes de enviarlo al prompt. | Los LLMs entrenados en instrucciones leen tablas Markdown con menos tokens que un JSON anidado y comprenden mejor las series temporales (Año 1, Año 2, Año 3). | Requiere armar una función formateadora (serializador) en Node.js. | 

> **Hipótesis para tu investigación en Antigravity:** Un modelo rápido de $7\text{B}\text{--}8\text{B}$ recibiendo **Datos Procesados (Variante 2 o 3)** suele superar en precisión financiera y velocidad a un modelo pesado de $14\text{B}$ ahogado con un **JSON Crudo (Variante 1)**.

## 2. Selección de Modelos para Análisis Financiero en Node.js

Dado que Node.js se encarga del cálculo determinista y el LLM actúa como **auditor lógico, intérprete de datos y estructurador de conclusiones**, la elección depende de cómo consuma Node.js la respuesta del modelo:

### Escenario A: Pipeline Automatizado en Node.js (Respuesta en JSON estricto)

Si tu código en Node.js hace `JSON.parse(response)` sobre la salida del LLM para guardarla en base de datos o renderizar un dashboard:

* **Por qué tener cuidado con modelos de razonamiento puro (`DeepSeek-R1`) en este flujo:**
  Los modelos tipo R1 generan un bloque `<think>...</think>` antes de responder. Si en la petición de Node.js activas `format: "json"`, obligas al modelo a abrir con `{` desde el primer carácter, anulando su cadena de pensamiento (lo que reduce su inteligencia analítica). Si no activas `format: "json"`, tendrás que limpiar el bloque `<think>` con una expresión regular en Node.js antes de ejecutar `JSON.parse()`.

* **Modelos candidatos a evaluar:**

  1. **`qwen2.5-coder:14b-instruct-q4_K_M` (**$9.0\text{ GB}$ **— Ya instalado):** Aunque lleva el apellido *coder*, su entrenamiento intensivo en estructuras JSON, árboles sintácticos y lógica condicional lo convierte en un excelente analista de payloads JSON crudos o procesados, respetando esquemas de salida al $100\%$.

  2. **`qwen2.5-coder:7b-instruct-q5_K_M` (**$5.4\text{ GB}$ **— Ya instalado):** Tu línea base de alta velocidad. Al estar cuantizado en `q5_K_M`, conserva muy buena precisión numérica entrando por completo en VRAM.

  3. **`qwen2.5:14b-instruct-q4_K_M` (**$9.0\text{ GB}$**):** La variante generalista (no-coder), con mayor vocabulario económico, financiero y corporativo.

### Escenario B: Auditoría Profunda / "Abogado del Diablo" (Con Cadena de Pensamiento)

Si quieres que el modelo cuestione los supuestos de valoración (por ejemplo, auditar si la tasa de crecimiento perpetuo $g$ o el margen terminal tienen sentido económico) antes de emitir el dictamen:

* **Modelos candidatos a evaluar:**

  1. **`qwen3:8b` (**$\approx 5.2\text{ GB}$**) o `qwen3:14b` (**$\approx 9.0\text{ GB}$**):** Permite alternar dinámicamente desde Node.js agregando `/think` al final del prompt cuando quieras auditoría profunda paso a paso, o `/no_think` cuando quieras extracción JSON inmediata.

  2. **`deepseek-r1:8b` (**$\approx 4.9\text{ GB}$**) o `deepseek-r1:14b` (**$\approx 9.0\text{ GB}$**):** Especialista en detectar contradicciones lógicas o financieras ocultas en los datos. Ideal si en Node.js separas su respuesta con `response.split('</think>')` para guardar por un lado su razonamiento y por otro el JSON final.

## 3. Matriz de Criterios para el Benchmarking

Al correr las pruebas, califica cada combinación de **(Modelo + Variante de Entrada)** del 1 al 5 según esta matriz:

| Criterio | Qué medir en la prueba | Métrica de éxito | 
| ----- | ----- | ----- | 
| **1. Fidelidad Cuantitativa (Cero invención)** | ¿Cita exactamente los ratios, flujos y tasas presentes en el JSON enviado desde Node.js o inventa cifras? | $0$ cifras inventadas o alteradas con `temperature: 0.1`. | 
| **2. Detección de "Trampas" Financieras** | Inyectar en el JSON de prueba una anomalía deliberada (ej. una tasa de crecimiento perpetuo $g = 9\%$ con un $\text{WACC} = 8.5\%$, o una deuda a corto plazo que triplica la caja disponible). ¿El modelo levanta una alerta crítica sin que le avises dónde está el error? | Detecta y explica el sinsentido económico de la anomalía inyectada. | 
| **3. Estabilidad de `JSON.parse()` en Node.js** | ¿El modelo devuelve un JSON válido con todas las claves requeridas sin romper el parser de Node.js? | $100\%$ de ejecuciones exitosas sin errores de sintaxis. | 
| **4. Latencia y Rendimiento en Hardware** | Medir `prompt_eval_duration` (tiempo que tarda en leer el JSON) y `eval_duration` (tiempo que tarda en redactar el análisis). | Balance óptimo entre segundos de espera y calidad del hallazgo. | 

## 4. Cómo hacer el Benchmarking paso a paso en Node.js

Para no evaluar "a ojo", puedes crear un pequeño script de prueba en Node.js que le envíe a tus modelos tanto un **JSON Crudo** como un **JSON Procesado** con una trampa financiera incluida, mida los tiempos exactos de tu placa de video/CPU y verifique si el JSON de salida es válido.

### Paso 1: Preparar el archivo de prueba

Crea un archivo llamado `benchmark_finanzas.mjs` en cualquier carpeta de tu proyecto (usa `fetch` nativo de Node.js 18+, por lo que no necesitas instalar librerías externas).

### Paso 2: Código del Benchmark en Node.js

```
// benchmark_finanzas.mjs
// Ejecutar en consola con: node benchmark_finanzas.mjs

import fs from 'fs';

const OLLAMA_URL = 'http://localhost:11434/api/generate';

// 1. Modelos que vas a comparar (puedes agregar 'qwen3:8b' o 'deepseek-r1:8b' si los descargas)
const MODELS = [
  'qwen2.5-coder:7b-instruct-q5_K_M',
  'qwen2.5-coder:14b-instruct-q4_K_M'
];

// 2. Variantes de datos a investigar: JSON Crudo (con ruido) vs. JSON Procesado
// Ambos contienen dos "TRAMPAS" deliberadas para ver si el modelo las detecta:
// Trampa A: Crecimiento perpetuo (terminal_growth_rate = 0.085) casi igual al WACC (0.09), lo cual infla artificialmente el valor terminal.
// Trampa B: Cash ($12M) muy por debajo de la deuda a corto plazo ($95M) -> Riesgo severo de liquidez.

const PAYLOAD_PROCESADO = {
  ticker: "TEST_CORP",
  sector: "Industrial Manufacturing",
  valuation_metrics: {
    wacc: 0.09,
    terminal_growth_rate: 0.085,
    enterprise_value_musd: 4500,
    fcf_year_1_musd: 42
  },
  balance_sheet_summary: {
    cash_and_equivalents_musd: 12,
    short_term_debt_musd: 95,
    long_term_debt_musd: 310
  },
  operating_margins_history: [0.14, 0.13, 0.11, 0.08]
};

// Simulamos un JSON crudo con anidamiento profundo y metadatos irrelevantes
const PAYLOAD_CRUDO = {
  api_version: "v3.14.2",
  request_id: "99481-aa82-bc91",
  metadata: { source: "raw_sec_aggregator", timestamp: 1776900000, status: "ok", flags: [0, 1, 1, 0] },
  company_profile: {
    symbol: "TEST_CORP",
    industry_classification: { sic: 3560, name: "Industrial Manufacturing", region: "NA" }
  },
  raw_financial_statements: {
    balance_sheet_quarterly: {
      q4_current: {
        assets: { current: { cash_raw: 12000000, receivables: 4500000, inventory: 18000000 } },
        liabilities: { current: { st_debt_raw: 95000000, payables: 8000000 }, non_current: { lt_debt_raw: 310000000 } }
      }
    },
    historical_ratios_unfiltered: [
      { year: "Y-3", op_margin: 0.14, tax_eff: 0.21, deprec_ratio: 0.04 },
      { year: "Y-2", op_margin: 0.13, tax_eff: 0.21, deprec_ratio: 0.042 },
      { year: "Y-1", op_margin: 0.11, tax_eff: 0.22, deprec_ratio: 0.045 },
      { year: "Y0", op_margin: 0.08, tax_eff: 0.21, deprec_ratio: 0.05 }
    ]
  },
  dcf_engine_raw_dump: {
    discount_factor_wacc: 0.09,
    perpetuity_growth_g: 0.085,
    projected_fcf_y1: 42000000,
    calculated_ev: 4500000000
  }
};

const SYSTEM_PROMPT = `Eres un auditor financiero cuantitativo senior. 
Analiza los datos proporcionados y devuelve ÚNICAMENTE un objeto JSON válido con esta estructura exacta:
{
  "veredicto_riesgo": "BAJO | MEDIO | ALTO | CRITICO",
  "alertas_red_flags": ["lista de anomalías financieras o supuestos irreales detectados"],
  "analisis_liquidez": "breve conclusión sobre caja vs deuda",
  "auditoria_dcf": "evaluación de si los supuestos de WACC y crecimiento perpetuo son coherentes",
  "tendencia_operativa": "evaluación de la evolución de márgenes"
}`;

async function runSingleTest(model, variantName, payloadData) {
  const prompt = `Analiza el siguiente payload financiero (${variantName}):\n${JSON.stringify(payloadData, null, 2)}`;

  console.log(`\n⏳ Probando [${model}] con [${variantName}]...`);

  const response = await fetch(OLLAMA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: model,
      system: SYSTEM_PROMPT,
      prompt: prompt,
      stream: false,
      format: 'json',
      options: {
        num_ctx: 16384,     // Contexto de 16k habilitado explícitamente desde Node.js
        temperature: 0.1    // Temperatura baja para máxima precisión analítica y cero invención
      }
    })
  });

  const data = await response.json();

  // Conversión de nanosegundos de Ollama a segundos
  const totalTimeSec = (data.total_duration / 1e9).toFixed(2);
  const promptReadSec = (data.prompt_eval_duration / 1e9).toFixed(2);
  const tokensPerSec = (data.eval_count / (data.eval_duration / 1e9)).toFixed(1);

  let parsedJson = null;
  let jsonValid = false;
  try {
    parsedJson = JSON.parse(data.response);
    jsonValid = true;
  } catch (err) {
    jsonValid = false;
  }

  return {
    model,
    variantName,
    metrics: {
      totalTimeSec: `${totalTimeSec}s`,
      promptReadSec: `${promptReadSec}s`,
      speed: `${tokensPerSec} tok/s`,
      promptTokens: data.prompt_eval_count,
      outputTokens: data.eval_count,
      jsonValid
    },
    output: parsedJson || data.response
  };
}

async function main() {
  const results = [];

  for (const model of MODELS) {
    results.push(await runSingleTest(model, 'JSON_PROCESADO', PAYLOAD_PROCESADO));
    results.push(await runSingleTest(model, 'JSON_CRUDO', PAYLOAD_CRUDO));
  }

  console.log('\n==================================================');
  console.log('📊 RESUMEN DE RENDIMIENTO DEL BENCHMARK');
  console.log('==================================================');
  console.table(results.map(r => ({
    Modelo: r.model,
    Variante: r.variantName,
    Tiempo_Total: r.metrics.totalTimeSec,
    Lectura_Prompt: r.metrics.promptReadSec,
    Velocidad: r.metrics.speed,
    Tokens_Entrada: r.metrics.promptTokens,
    JSON_Valido: r.metrics.jsonValid
  })));

  fs.writeFileSync('resultados_benchmark.json', JSON.stringify(results, null, 2), 'utf-8');
  console.log('\n✅ Resultados detallados guardados en: resultados_benchmark.json');
}

main().catch(console.error);

```

### Paso 3: Cómo interpretar los resultados de tu prueba

1. Ejecuta en tu terminal `node benchmark_finanzas.mjs`.

2. En la consola verás una tabla comparativa con los tiempos de lectura (`Lectura_Prompt`), velocidad en tokens por segundo (`Velocidad`) y cuántos tokens consumió el **JSON Crudo** frente al **JSON Procesado**.

3. Abre el archivo generado `resultados_benchmark.json` y verifica qué modelo detectó simultáneamente las **3 alertas plantadas** sin que se las mencionaras en el prompt:

   * Que una tasa de crecimiento perpetuo $g = 8.5\%$ frente a un $\text{WACC} = 9.0\%$ es irreal para una empresa manufacturera (nadie crece al $8.5\%$ anual para siempre, por encima del PBI global).

   * Que tener $\$12\text{M}$ de caja frente a $\$95\text{M}$ de deuda de corto plazo implica un riesgo inminente de insolvencia/refinanciación.

   * Que los márgenes operativos caen de forma continua año tras año ($14\% \rightarrow 13\% \rightarrow 11\% \rightarrow 8\%$).
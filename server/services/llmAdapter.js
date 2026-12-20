import 'dotenv/config';
import { runIndustryDCF } from './valuation/dcfEngine.js';
import { db } from '../db.js';

export const DEFAULT_CONFIG = {
  primaryProvider: process.env.LLM_PROVIDER || 'llama-server', // 'llama-server' | 'ollama' | 'openrouter' | 'gemini'
  enableGeminiFallback: process.env.LLM_GEMINI_FALLBACK !== 'false',
  timeoutMs: Number(process.env.LLM_TIMEOUT_MS) || 45000,
  endpoints: {
    'llama-server': process.env.LLAMA_SERVER_URL || 'http://127.0.0.1:8080/v1/chat/completions',
    'ollama': process.env.OLLAMA_URL || 'http://127.0.0.1:11434/v1/chat/completions',
    'openrouter': 'https://openrouter.ai/api/v1/chat/completions',
    'gemini': 'https://generativelanguage.googleapis.com/v1beta/models'
  },
  models: {
    'llama-server': process.env.LLAMA_MODEL || 'local-model',
    'ollama': process.env.OLLAMA_MODEL || 'qwen2.5:7b',
    'openrouter': process.env.OPENROUTER_MODEL || 'deepseek/deepseek-r1',
    'gemini': process.env.GEMINI_MODEL || 'gemini-3.5-flash'
  }
};

let testLlmMock = null;

export function setLlmAdapterForTests(mockFn) {
  testLlmMock = mockFn;
}

export function resetLlmAdapter() {
  testLlmMock = null;
}

/**
 * Limita un valor numérico dentro de un rango [min, max]
 */
export function clamp(val, min, max) {
  const num = Number(val);
  if (Number.isNaN(num)) return min;
  return Math.min(Math.max(num, min), max);
}

/**
 * Extrae el bloque <think>...</think> y limpia el JSON de salida
 */
export function parseReasoningAndJson(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Respuesta vacía del proveedor LLM');
  }

  let reasoningAudit = null;
  let cleaned = rawText.trim();

  // 1. Interceptar bloque <think>...</think> (cerrado o truncado)
  const thinkRegex = /<think>([\s\S]*?)<\/think>/i;
  const match = cleaned.match(thinkRegex);
  if (match) {
    reasoningAudit = match[1].trim();
    cleaned = cleaned.replace(thinkRegex, '').trim();
  } else if (cleaned.toLowerCase().includes('<think>')) {
    const parts = cleaned.split(/<\/think>/i);
    if (parts.length > 1) {
      reasoningAudit = parts[0].replace(/<think>/i, '').trim();
      cleaned = parts.slice(1).join('').trim();
    }
  }

  // 2. Limpiar bloques Markdown ```json ... ```
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // 3. Aislar el primer objeto JSON válido { ... }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('No se encontró una estructura JSON válida en la respuesta del LLM');
  }

  const jsonCandidate = cleaned.slice(firstBrace, lastBrace + 1);
  const parsed = JSON.parse(jsonCandidate);

  return { parsed, reasoningAudit };
}

/**
 * Driver 1: OpenAI-Compatible (/v1/chat/completions)
 * Soporta llama-server, Ollama y OpenRouter
 */
export async function callOpenAICompatible(provider, systemPrompt, userPayload, options = {}) {
  const url = options.endpoint || DEFAULT_CONFIG.endpoints[provider] || DEFAULT_CONFIG.endpoints['llama-server'];
  const model = options.model || DEFAULT_CONFIG.models[provider] || DEFAULT_CONFIG.models['llama-server'];
  const timeoutMs = options.timeoutMs || DEFAULT_CONFIG.timeoutMs;

  const headers = { 'Content-Type': 'application/json' };
  const apiKey = options.apiKey || process.env.OPENROUTER_API_KEY;
  if (provider === 'openrouter' && apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const body = {
    model,
    temperature: 0.2,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify(userPayload, null, 2) }
    ]
  };

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`[${provider}] HTTP ${response.status}: ${errText}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content || '';
  const nativeReasoning = data?.choices?.[0]?.message?.reasoning_content || null;

  return { rawText: content, nativeReasoning, providerUsed: provider, modelUsed: model };
}


export function getEffectiveGeminiApiKey(options = {}) {
  if (options.apiKey) return options.apiKey;
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) return process.env.GEMINI_API_KEY.trim();
  if (process.env.GOOGLE_API_KEY && process.env.GOOGLE_API_KEY.trim()) return process.env.GOOGLE_API_KEY.trim();
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'gemini_api_key'").get();
    if (row?.value?.trim()) return row.value.trim();
  } catch {}
  return null;
}

export function getEffectiveGeminiModel(options = {}) {
  if (options.geminiModel) return options.geminiModel;
  if (options.model && typeof options.model === 'string' && options.model.startsWith('gemini-')) {
    return options.model;
  }
  if (process.env.GEMINI_MODEL && process.env.GEMINI_MODEL.trim()) return process.env.GEMINI_MODEL.trim();
  if (process.env.LLM_MODEL && process.env.LLM_MODEL.startsWith('gemini-')) return process.env.LLM_MODEL.trim();
  return DEFAULT_CONFIG.models.gemini || 'gemini-3.5-flash';
}

/**
 * Driver 2: Google Gemini REST (generateContent)
 */
export async function callGeminiRest(systemPrompt, userPayload, options = {}) {
  const apiKey = getEffectiveGeminiApiKey(options);
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no configurada. Agregala en .env o en Configuración.');
  }

  const primaryModel = getEffectiveGeminiModel(options);
  const candidateModels = [primaryModel, 'gemini-3.5-flash-lite', 'gemini-3.6-flash'].filter(
    (m, i, arr) => m && arr.indexOf(m) === i
  );

  const timeoutMs = options.timeoutMs || DEFAULT_CONFIG.timeoutMs;
  let lastError = null;

  for (const model of candidateModels) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const url = `${DEFAULT_CONFIG.endpoints.gemini}/${model}:generateContent?key=${apiKey}`;
        const body = {
          systemInstruction: {
            parts: [{ text: systemPrompt }]
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: JSON.stringify(userPayload, null, 2) }]
            }
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json'
          }
        };

        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs)
        });

        if (response.status === 503 || response.status === 429) {
          const errText = await response.text().catch(() => '');
          lastError = new Error(`[gemini] HTTP ${response.status} en ${model}: ${errText}`);
          console.warn(`[llmAdapter:gemini] Modelo ${model} en alta demanda (HTTP ${response.status}). Intento ${attempt}/2. Reintentando en 1.5s...`);
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }

        if (!response.ok) {
          const errText = await response.text().catch(() => '');
          throw new Error(`[gemini] HTTP ${response.status}: ${errText}`);
        }

        const data = await response.json();
        const content = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('\n') || '';

        return { rawText: content, nativeReasoning: null, providerUsed: 'gemini', modelUsed: model };
      } catch (err) {
        lastError = err;
        if (err.name === 'AbortError' || err.message?.includes('timeout')) {
          break;
        }
      }
    }
  }

  throw lastError || new Error('[gemini] Servicio temporalmente saturado en Google. Por favor reintentá en unos instantes.');
}

export function getStoredFrameworkPrinciples() {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'cartera_llm_framework'").get();
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed.principles) && parsed.principles.length > 0) {
        return parsed.principles;
      }
    }
  } catch {}
  return [
    'Enfocarse en ventajas competitivas duraderas (moats) y ROIC sostenido sobre WACC.',
    'Evaluar el impacto de la intensidad de capital y vida útil de activos en el FCF futuro.',
    'Contrastar las tasas de crecimiento implícitas del mercado (Reverse DCF) con catalizadores observables.',
    'Priorizar preservación de capital: detectar riesgos de ruina estructurales antes de proyectar retornos.'
  ];
}

/**
 * Construye el System Prompt con gobernanza estricta de parámetros e inyección de principios rectores
 */
export function buildSystemPrompt(customPrinciples = null) {
  const principles = customPrinciples || getStoredFrameworkPrinciples();
  const principlesBlock = principles && principles.length > 0
    ? `\nPRINCIPIOS RECTORES DE INVERSIÓN A RESPETAR:\n${principles.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n`
    : '';

  return `Eres un Analista Cuantitativo y Fundamental Senior (estilo Mauboussin/Damodaran/Buffett).
Recibirás un JSON compacto con las métricas fundamentales de un activo, su DCF Base determinista, Reverse DCF y Lentes de Inversión.
${principlesBlock}
Tu tarea es auditar el contexto y devolver ÚNICAMENTE un objeto JSON válido con la siguiente estructura exacta:
{
  "verdict": "BUY" | "HOLD" | "WAIT" | "SELL",
  "bull_case": "Tesis alcista concisa basada en ventajas competitivas y catalizadores",
  "bear_case": "Antítesis bajista concisa basada en riesgos competitivos o compresión de múltiplos",
  "riesgos_ruina": [
    "Riesgo estructural o de balance 1",
    "Riesgo regulatorio o de disrupción 2",
    "Riesgo de asignación de capital o gobernanza 3"
  ],
  "parameter_adjustments": {
    "delta_g5y_bps": número entero entre -150 y +150 (ajuste al crecimiento anual a 5 años en puntos básicos),
    "delta_wacc_bps": número entero entre -50 y +50 (ajuste al WACC en puntos básicos),
    "cap_years": 5 | 10 (horizonte de ventaja competitiva CAP justificado por el foso o moat),
    "rationale": "Justificación técnica de por qué ajustas estos parámetros frente al DCF histórico"
  }
}

REGLAS DE GOBERNANZA:
1. "riesgos_ruina" DEBE tener exactamente 3 elementos concretos.
2. "delta_g5y_bps" no puede superar [-150, 150].
3. "delta_wacc_bps" no puede superar [-50, 50].
4. "cap_years" solo puede ser 5 o 10.
5. No agregues texto fuera del JSON (salvo tu bloque <think> si eres un modelo de razonamiento).`;
}

/**
 * Sanitiza y aplica Hard-Clamping a la salida del LLM (Pasada 2)
 */
export function sanitizeLlmOutput(parsed) {
  const validVerdicts = ['BUY', 'HOLD', 'WAIT', 'SELL'];
  const verdict = validVerdicts.includes(parsed?.verdict) ? parsed.verdict : 'WAIT';

  const adj = parsed?.parameter_adjustments || {};
  const deltaG5yBps = Math.round(clamp(adj.delta_g5y_bps ?? 0, -150, 150));
  const deltaWaccBps = Math.round(clamp(adj.delta_wacc_bps ?? 0, -50, 50));
  const capYears = Number(adj.cap_years) === 10 ? 10 : 5;

  const riesgos = Array.isArray(parsed?.riesgos_ruina)
    ? parsed.riesgos_ruina.slice(0, 3).map(String)
    : ['Riesgo no especificado 1', 'Riesgo no especificado 2', 'Riesgo no especificado 3'];
  while (riesgos.length < 3) {
    riesgos.push(`Riesgo adicional de seguimiento ${riesgos.length + 1}`);
  }

  return {
    verdict,
    bull_case: String(parsed?.bull_case || 'Sin tesis alcista detallada.'),
    bear_case: String(parsed?.bear_case || 'Sin antítesis bajista detallada.'),
    riesgos_ruina: riesgos,
    parameter_adjustments: {
      delta_g5y_bps: deltaG5yBps,
      delta_wacc_bps: deltaWaccBps,
      cap_years: capYears,
      rationale: String(adj?.rationale || 'Ajuste estándar dentro de bandas de gobernanza.')
    }
  };
}

/**
 * Matriz Determinista (Pasada 3): Cruza DCF Base, DCF Estresado y Veredicto IA
 */
export function resolveFinalRecommendation(baseDcf, stressedDcf, llmVerdict, currentPrice) {
  const baseValue = Number(baseDcf?.blended_fair_value ?? baseDcf?.intrinsicValue ?? 0);
  const stressedValue = Number(stressedDcf?.blended_fair_value ?? stressedDcf?.intrinsicValue ?? 0);
  const price = Number(currentPrice || 0);

  const baseUndervalued = price > 0 && baseValue > price * 1.10; // >10% margen
  const stressedUndervalued = price > 0 && stressedValue > price * 1.05; // >5% margen bajo estrés

  // 1. Ambos DCF convalidan compra y la IA no ve deterioro grave
  if (baseUndervalued && stressedUndervalued && (llmVerdict === 'BUY' || llmVerdict === 'HOLD')) {
    return 'CONVICTION_BUY';
  }

  // 2. Barata según el pasado (DCF Base), pero cara al estresarla con el contexto IA
  if (baseUndervalued && !stressedUndervalued) {
    return 'VALUE_TRAP_WAIT';
  }

  // 3. Cara por números históricos, pero con foso defensivo / catalizador que justifica mantener
  if (!baseUndervalued && (llmVerdict === 'BUY' || llmVerdict === 'HOLD' || stressedUndervalued)) {
    return 'GROWTH_HOLD';
  }

  // 4. Cara en ambos escenarios y perdiendo calidad fundamental
  return 'STRONG_SELL';
}

/**
 * Construye el payload podado (30-50 líneas) para no saturar la ventana de contexto local
 */
export function buildPrunedLlmPayload(rawAssetData, baseDcf) {
  const assumptions = baseDcf?.deterministic_dcf_base?.assumptions_used || {};
  const reverseDcf = baseDcf?.deterministic_dcf_base?.reverse_dcf || {};
  const lenses = baseDcf?.deterministic_dcf_base?.lenses || {};

  const cleanRoic = assumptions.clean_roic_pct ?? null;
  const waccBase = assumptions.wacc_pct ?? null;
  const roicWaccSpread = cleanRoic !== null && waccBase !== null ? +(cleanRoic - waccBase).toFixed(2) : null;
  const rev = Number(rawAssetData.revenue_ttm || 0);
  const fcf = Number(rawAssetData.fcf_ttm || 0);
  const fcfMargin = rev > 0 ? +(fcf / rev).toFixed(4) : null;
  const ebitda = Number(rawAssetData.ebitda_ttm || 0);
  const netDebt = (Number(rawAssetData.total_debt || 0)) - (Number(rawAssetData.total_cash || 0));
  const netDebtToEbitda = ebitda > 0 ? +(netDebt / ebitda).toFixed(2) : null;

  return {
    ticker: rawAssetData.ticker || null,
    name: rawAssetData.name || null,
    industry: rawAssetData.industry || rawAssetData.sector || null,
    current_price: Number(rawAssetData.current_price || 0),
    key_ratios: {
      roic_ttm: cleanRoic,
      wacc_base: waccBase,
      roic_wacc_spread: roicWaccSpread,
      fcf_margin: fcfMargin,
      net_debt_to_ebitda: netDebtToEbitda,
      revenue_growth_yoy: Number(rawAssetData.revenue_growth_yoy) || null
    },
    base_dcf_params: {
      wacc_pct: assumptions.wacc_pct,
      growth_rate_5y_pct: assumptions.growth_rate_5y_pct,
      terminal_growth_pct: assumptions.terminal_growth_pct,
      cap_horizon_years: assumptions.cap_horizon_years,
      is_wide_moat: assumptions.is_wide_moat
    },
    base_dcf_result: {
      intrinsic_value: baseDcf.blended_fair_value,
      margin_of_safety_pct: baseDcf.margin_of_safety_pct,
      upside_pct: baseDcf.upside_pct,
      math_verdict: baseDcf.signal
    },
    reverse_dcf: {
      implied_growth_rate_pct: reverseDcf.implied_growth_rate_pct,
      expectations_gap_pct: reverseDcf.expectations_gap_pct,
      implied_cap_years: reverseDcf.implied_cap_years,
      steady_state_value_per_share: reverseDcf.steady_state_value_per_share,
      pvgo_pct_of_price: reverseDcf.pvgo_pct_of_price
    },
    lenses_summary: {
      primary_lens: lenses.primary_lens,
      matched_lenses: lenses.matched_lenses,
      peg_effective: lenses.peg_effective,
      total_shareholder_yield_pct: lenses.total_shareholder_yield_pct
    }
  };
}

/**
 * Ejecuta la Pasada 1 (Base), Pasada 2 (Auditoría IA con Fallback) y Pasada 3 (DCF Estresado Determinista)
 * @param {Object} rawAssetData - Datos completos del activo
 * @param {Object} options - Proveedor, modelo, timeout, mock overrides
 */
export async function orchestrateThreePassAnalysis(rawAssetData, options = {}) {
  // Pasada 1: DCF Base determinista
  const baseDcf = runIndustryDCF(rawAssetData);
  if (!baseDcf || !baseDcf.dcf_applicable) {
    throw new Error(`El activo ${rawAssetData?.ticker || ''} no es aplicable para valuación DCF`);
  }

  const prunedPayload = buildPrunedLlmPayload(rawAssetData, baseDcf);
  const systemPrompt = buildSystemPrompt();
  const provider = options.provider || DEFAULT_CONFIG.primaryProvider;

  let rawResponse;

  if (testLlmMock) {
    rawResponse = await testLlmMock(systemPrompt, prunedPayload, { provider, ...options });
  } else {
    try {
      if (provider === 'gemini') {
        rawResponse = await callGeminiRest(systemPrompt, prunedPayload, options);
      } else {
        rawResponse = await callOpenAICompatible(provider, systemPrompt, prunedPayload, options);
      }
    } catch (primaryError) {
      const geminiKey = getEffectiveGeminiApiKey(options);
      if (provider !== 'gemini' && DEFAULT_CONFIG.enableGeminiFallback && geminiKey) {
        console.warn(`[llmAdapter] Falló proveedor primario (${provider}): ${primaryError.message}. Activando fallback a Gemini...`);
        try {
          const fallbackOptions = {
            ...options,
            apiKey: geminiKey,
            model: getEffectiveGeminiModel(options)
          };
          rawResponse = await callGeminiRest(systemPrompt, prunedPayload, fallbackOptions);
        } catch (fallbackError) {
          console.error(`[llmAdapter] Falló también el fallback a Gemini: ${fallbackError.message}`);
          throw fallbackError;
        }
      } else {
        throw primaryError;
      }
    }
  }

  const { parsed, reasoningAudit } = parseReasoningAndJson(rawResponse.rawText);
  const finalReasoning = reasoningAudit || rawResponse.nativeReasoning || null;
  const audit = sanitizeLlmOutput(parsed);

  // Pasada 3: Re-inyección determinista en runIndustryDCF (< 0.1 ms)
  const customAssumptions = {
    apply_stress_test: true,
    delta_g5y_bps: audit.parameter_adjustments.delta_g5y_bps,
    delta_wacc_bps: audit.parameter_adjustments.delta_wacc_bps,
    cap_years: audit.parameter_adjustments.cap_years,
    rationale: audit.parameter_adjustments.rationale
  };

  const stressedDcf = runIndustryDCF(rawAssetData, customAssumptions);
  const finalRecommendation = resolveFinalRecommendation(
    baseDcf,
    stressedDcf,
    audit.verdict,
    rawAssetData.current_price
  );

  return {
    provider: rawResponse.providerUsed,
    model: rawResponse.modelUsed,
    reasoning_audit: finalReasoning,
    llm_audit: audit,
    base_dcf: baseDcf,
    stressed_dcf: stressedDcf,
    final_recommendation: finalRecommendation,
    pruned_payload: prunedPayload
  };
}

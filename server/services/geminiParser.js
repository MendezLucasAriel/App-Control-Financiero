import { GoogleGenAI } from '@google/genai';
import { db } from '../db.js';
import {
  DEFAULT_LMSTUDIO_URL,
  DEFAULT_LMSTUDIO_TTL_SECONDS,
  ensureLmStudioVisionModelLoaded,
  callLmStudioVision
} from './lmStudioVision.js';

export const DEFAULT_GEMINI_VISION_MODEL = 'gemini-3.8-flash';

function getSettingValue(key, defaultValue = null) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (row && row.value !== undefined && row.value !== null && String(row.value).trim() !== '') {
      return String(row.value).trim();
    }
  } catch {
    // Ignore DB read issues in isolated unit tests
  }
  return defaultValue;
}

function buildReceiptPrompt(categoriesContext) {
  return `Eres un asistente experto en contabilidad y análisis de comprobantes, facturas, tickets de compra, documentos PDF y capturas de pantalla de billeteras virtuales (Mercado Pago, Ualá, Lemon Cash, Modo, Naranja X, Personal Pay, Brubank, Home Banking Galicia, Santander, BBVA, etc.) de Argentina y Latinoamérica.

Tu tarea es analizar el comprobante provisto (imagen o archivo PDF) y extraer de forma exacta y estructurada la siguiente información en formato JSON:
1. type: "gasto" si el usuario pagó, transfirió dinero a un tercero, o compró algo. "ingreso" si recibió una transferencia, cobró un sueldo o le enviaron dinero (por ejemplo, en Mercado Pago "Te transfirieron", "Cobro recibido", "Ingreso de dinero").
2. amount: El monto total como número flotante (ej: 14500.50). Quita símbolos de moneda ($), comas de miles y convierte comas decimales a puntos.
3. currency: Moneda detectada ("ARS", "USD", etc. Por defecto "ARS").
4. date: Fecha de la transacción en formato YYYY-MM-DD. Si solo ves "Hoy" o "Ayer", calcula la fecha correspondiente considerando el año 2026. Si no hay fecha legible, usa la fecha actual.
5. time: Hora en formato HH:MM si está visible en el comprobante, o null.
6. description: Nombre del comercio, persona a la que se transfirió, o concepto (ej: "Farmacity", "Coto", "Transferencia a Juan Pérez", "Pago de servicio Edesur").
7. payment_method: Billetera o banco detectado (ej: "Mercado Pago", "Ualá", "Lemon", "Banco Galicia", "Efectivo", "Tarjeta de Crédito", etc.).
8. is_microexpense: true si es un "Gasto Hormiga" (compras chicas e impulsivas como café al paso, kiosco, golosinas, taxi corto, propina, snack, cigarrillos, montos menores a ~5000 ARS en rubros menores). false si es un gasto significativo, servicio, alquiler o supermercado grande.
9. category_id y subdivision_id: Elige la categoría y subdivisión que MEJOR coincida de la siguiente lista disponible en el sistema del usuario:
${categoriesContext}

Devuelve ÚNICAMENTE el objeto JSON sin bloques de markdown extra si es posible, cumpliendo este esquema:
{
  "type": "gasto" | "ingreso",
  "amount": number,
  "currency": string,
  "date": "YYYY-MM-DD",
  "time": "HH:MM" | null,
  "description": string,
  "payment_method": string,
  "category_id": number | null,
  "subdivision_id": number | null,
  "suggested_category": string,
  "suggested_subdivision": string,
  "is_microexpense": boolean,
  "notes": string
}`;
}

export function normalizeExtractedReceipt(parsed = {}) {
  return {
    type: parsed.type === 'ingreso' ? 'ingreso' : 'gasto',
    amount: Number(parsed.amount) || 0,
    currency: parsed.currency || 'ARS',
    date: parsed.date || new Date().toISOString().split('T')[0],
    time: parsed.time || null,
    description: parsed.description || 'Gasto registrado',
    payment_method: parsed.payment_method || 'Mercado Pago',
    category_id: parsed.category_id || null,
    subdivision_id: parsed.subdivision_id || null,
    suggested_category: parsed.suggested_category || '',
    suggested_subdivision: parsed.suggested_subdivision || '',
    is_microexpense: Boolean(parsed.is_microexpense),
    notes: parsed.notes || ''
  };
}

function buildMissingKeyMockResponse() {
  return {
    success: false,
    needsApiKey: true,
    message: 'No se ha configurado una Gemini API Key. Puedes ingresarla en Configuración o en este modal para activar la extracción automática con IA.',
    extracted: {
      type: 'gasto',
      amount: 0,
      date: new Date().toISOString().split('T')[0],
      time: new Date().toTimeString().slice(0, 5),
      description: 'Comprobante escaneado',
      payment_method: 'Mercado Pago',
      category_id: null,
      subdivision_id: null,
      suggested_category: 'Alimentación',
      suggested_subdivision: 'Supermercado',
      is_microexpense: false
    }
  };
}

async function runGeminiVision({ apiKey, base64Data, mimeType, systemPrompt, configuredModel }) {
  const ai = new GoogleGenAI({ apiKey });
  const primaryModel = configuredModel || DEFAULT_GEMINI_VISION_MODEL;
  let rawText = '';
  let lastError = null;
  let modelUsed = primaryModel;

  // 1. Primary: Interactions API
  try {
    console.log(`Analyzing receipt with Gemini Interactions API (${primaryModel})...`);
    const isPdf = mimeType === 'application/pdf';
    const inputContent = isPdf
      ? { type: 'document', data: base64Data, mime_type: 'application/pdf' }
      : { type: 'image', data: base64Data, mime_type: mimeType || 'image/jpeg' };

    const response = await ai.interactions.create({
      model: primaryModel,
      input: [
        { type: 'text', text: systemPrompt },
        inputContent
      ]
    });
    rawText = response.output_text || (Array.isArray(response.outputs) ? response.outputs.map((o) => o.text || '').join('\n') : '');
  } catch (interactionErr) {
    console.warn('ai.interactions.create failed:', interactionErr.message);
    lastError = interactionErr;
  }

  // 2. Fallback: generateContent with active Flash models (avoid restricted 2.5 models)
  if (!rawText) {
    const fallbackModels = [
      primaryModel,
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash-lite',
      'gemini-flash-latest'
    ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);
    for (const fallback of fallbackModels) {
      try {
        console.log(`Attempting fallback generateContent with model: ${fallback}...`);
        const response = await ai.models.generateContent({
          model: fallback,
          contents: [
            {
              role: 'user',
              parts: [
                { text: systemPrompt },
                { inlineData: { data: base64Data, mimeType: mimeType || 'image/jpeg' } }
              ]
            }
          ]
        });
        rawText = response.text || '';
        if (rawText) {
          modelUsed = fallback;
          console.log(`Successfully generated content using model: ${fallback}`);
          break;
        }
      } catch (genErr) {
        console.warn(`generateContent failed with ${fallback}:`, genErr.message);
        lastError = genErr;
      }
    }
  }

  if (!rawText) {
    throw new Error(lastError ? lastError.message : 'No se pudo procesar el comprobante con Gemini.');
  }

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('No se pudo extraer una estructura JSON válida de la respuesta del modelo: ' + rawText);
  }

  return {
    parsed: JSON.parse(jsonMatch[0]),
    modelUsed
  };
}

async function runLmStudioVision({
  base64Data,
  mimeType,
  systemPrompt,
  lmConfig,
  deps = {}
}) {
  if (mimeType === 'application/pdf') {
    throw new Error('LM Studio solo analiza imágenes (JPG, PNG, WEBP) y no acepta archivos PDF directos.');
  }

  const ensureFn = deps.ensureLmStudioVisionModelLoaded || ensureLmStudioVisionModelLoaded;
  const callFn = deps.callLmStudioVision || callLmStudioVision;

  const ready = await ensureFn({
    baseUrl: lmConfig.url,
    preferredModel: lmConfig.model,
    autoLoad: lmConfig.autoLoad,
    ttlSeconds: lmConfig.ttlSeconds,
    fetchImpl: deps.fetchImpl,
    execRunner: deps.execRunner
  });

  if (!ready.ok) {
    throw new Error(ready.reason || 'LM Studio no tiene un modelo de visión disponible.');
  }

  // Extend timeout on cold-start after loading the model into VRAM
  const timeoutMs = ready.wasLoadedNow ? 90000 : 45000;
  const parsed = await callFn({
    baseUrl: ready.baseUrl || lmConfig.url,
    model: ready.model,
    systemPrompt,
    base64Data,
    mimeType,
    timeoutMs,
    fetchImpl: deps.fetchImpl
  });

  return {
    parsed,
    modelUsed: ready.model,
    wasAutoLoaded: Boolean(ready.wasLoadedNow)
  };
}

/**
 * Analyzes a receipt image or PDF using the configured Vision provider (Gemini or LM Studio)
 * with optional automatic fallback between providers.
 */
export async function parseReceiptWithGemini({ imageBuffer, mimeType, customApiKey = null, deps = {} }) {
  const visionProvider = deps.visionProvider || getSettingValue('vision_provider', 'gemini');
  const fallbackEnabled = deps.fallbackEnabled !== undefined
    ? Boolean(deps.fallbackEnabled)
    : getSettingValue('vision_fallback_enabled', '1') !== '0';

  const lmConfig = {
    url: deps.lmStudioUrl || getSettingValue('lmstudio_url', DEFAULT_LMSTUDIO_URL),
    model: deps.lmStudioModel !== undefined ? deps.lmStudioModel : getSettingValue('lmstudio_model', ''),
    autoLoad: deps.lmStudioAutoLoad !== undefined
      ? Boolean(deps.lmStudioAutoLoad)
      : getSettingValue('lmstudio_auto_load', '1') !== '0',
    ttlSeconds: Number(deps.lmStudioTtlSeconds || getSettingValue('lmstudio_ttl_seconds', String(DEFAULT_LMSTUDIO_TTL_SECONDS))) || DEFAULT_LMSTUDIO_TTL_SECONDS
  };

  let apiKey = customApiKey;
  if (!apiKey) {
    apiKey = getSettingValue('gemini_api_key', null);
  }
  if (!apiKey) {
    apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || null;
  }

  const configuredGeminiModel = deps.geminiModel || getSettingValue('gemini_model', DEFAULT_GEMINI_VISION_MODEL);

  // Fetch categories and subdivisions from DB to provide context to the vision model
  let categoriesContext = '';
  try {
    const subdivisions = db.prepare(
      'SELECT s.*, c.name as category_name, c.type as category_type FROM subdivisions s JOIN categories c ON s.category_id = c.id'
    ).all();
    categoriesContext = subdivisions
      .map((s) => `[${s.category_type.toUpperCase()}] Categoría: "${s.category_name}" -> Subdivisión: "${s.name}" (subdivision_id: ${s.id}, category_id: ${s.category_id})`)
      .join('\n');
  } catch {
    categoriesContext = '';
  }

  const systemPrompt = buildReceiptPrompt(categoriesContext);
  const base64Data = imageBuffer.toString('base64');
  const isPdf = mimeType === 'application/pdf';

  const geminiRunner = deps.runGeminiVision || runGeminiVision;

  // Primary route: LM Studio local
  if (visionProvider === 'lmstudio') {
    let lmError = null;
    if (!isPdf) {
      try {
        const res = await runLmStudioVision({ base64Data, mimeType, systemPrompt, lmConfig, deps });
        return {
          success: true,
          needsApiKey: false,
          provider_used: 'lmstudio',
          model_used: res.modelUsed,
          fallback_used: false,
          auto_loaded: res.wasAutoLoaded,
          extracted: normalizeExtractedReceipt(res.parsed)
        };
      } catch (err) {
        lmError = err;
        console.warn('LM Studio vision failed:', err.message);
      }
    } else {
      lmError = new Error('LM Studio no soporta archivos PDF directos.');
    }

    // Fallback to Gemini if allowed and key exists
    if (fallbackEnabled && apiKey) {
      try {
        const gemRes = await geminiRunner({
          apiKey,
          base64Data,
          mimeType,
          systemPrompt,
          configuredModel: configuredGeminiModel
        });
        return {
          success: true,
          needsApiKey: false,
          provider_used: 'gemini',
          model_used: gemRes.modelUsed,
          fallback_used: true,
          fallback_reason: lmError.message,
          extracted: normalizeExtractedReceipt(gemRes.parsed)
        };
      } catch (gemErr) {
        return {
          success: false,
          error: `${lmError.message} | Respaldo Gemini también falló: ${gemErr.message}`,
          message: `Error en LM Studio (${lmError.message}) y en respaldo Gemini (${gemErr.message}).`
        };
      }
    }

    return {
      success: false,
      error: lmError.message,
      message: isPdf && !apiKey
        ? 'LM Studio solo analiza imágenes (JPG, PNG, WEBP). Configurá una Gemini API Key en Configuración para habilitar respaldo automático en PDFs.'
        : `No se pudo analizar con LM Studio: ${lmError.message}`
    };
  }

  // Primary route: Gemini API
  if (!apiKey) {
    // If Gemini has no key, allow fallback to LM Studio for images when enabled
    if (fallbackEnabled && !isPdf) {
      try {
        const lmRes = await runLmStudioVision({ base64Data, mimeType, systemPrompt, lmConfig, deps });
        return {
          success: true,
          needsApiKey: false,
          provider_used: 'lmstudio',
          model_used: lmRes.modelUsed,
          fallback_used: true,
          fallback_reason: 'Gemini API Key no configurada',
          auto_loaded: lmRes.wasAutoLoaded,
          extracted: normalizeExtractedReceipt(lmRes.parsed)
        };
      } catch {
        // Fall through to guided API key prompt
      }
    }
    return buildMissingKeyMockResponse();
  }

  try {
    const gemRes = await geminiRunner({
      apiKey,
      base64Data,
      mimeType,
      systemPrompt,
      configuredModel: configuredGeminiModel
    });
    return {
      success: true,
      needsApiKey: false,
      provider_used: 'gemini',
      model_used: gemRes.modelUsed,
      fallback_used: false,
      extracted: normalizeExtractedReceipt(gemRes.parsed)
    };
  } catch (gemErr) {
    console.warn('Gemini vision failed:', gemErr.message);

    // Fallback to LM Studio for images if enabled
    if (fallbackEnabled && !isPdf) {
      try {
        const lmRes = await runLmStudioVision({ base64Data, mimeType, systemPrompt, lmConfig, deps });
        return {
          success: true,
          needsApiKey: false,
          provider_used: 'lmstudio',
          model_used: lmRes.modelUsed,
          fallback_used: true,
          fallback_reason: gemErr.message,
          auto_loaded: lmRes.wasAutoLoaded,
          extracted: normalizeExtractedReceipt(lmRes.parsed)
        };
      } catch (lmErr) {
        return {
          success: false,
          error: `Gemini falló (${gemErr.message}) y respaldo LM Studio también (${lmErr.message})`,
          message: `Error al comunicarse con Gemini (${gemErr.message}) y respaldo LM Studio (${lmErr.message}).`
        };
      }
    }

    return {
      success: false,
      error: gemErr.message,
      message: 'Error al comunicarse con Gemini: ' + gemErr.message
    };
  }
}

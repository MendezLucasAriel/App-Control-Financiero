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

const KNOWN_PAYMENT_ALIASES = [
  { pattern: /\b(?:mp|mercado\s*pago)\b/i, candidates: ['mercado pago'] },
  { pattern: /\b(?:uala)\b/i, candidates: ['uala'] },
  { pattern: /\b(?:efectivo|cash)\b/i, candidates: ['efectivo', 'cash'] },
  { pattern: /\b(?:lemon|lemon\s*cash)\b/i, candidates: ['lemon', 'lemon cash'] },
  { pattern: /\b(?:galicia|banco\s*galicia)\b/i, candidates: ['banco galicia', 'galicia'] },
  { pattern: /\b(?:santander|banco\s*santander)\b/i, candidates: ['banco santander', 'santander'] },
  { pattern: /\b(?:bbva|banco\s*bbva|frances)\b/i, candidates: ['banco bbva', 'bbva'] },
  { pattern: /\b(?:supervielle|banco\s*supervielle|superville)\b/i, candidates: ['supervielle', 'banco supervielle'] },
  { pattern: /\b(?:macro|banco\s*macro)\b/i, candidates: ['banco macro', 'macro'] },
  { pattern: /\b(?:nacion|banco\s*nacion)\b/i, candidates: ['banco nacion', 'nacion'] },
  { pattern: /\b(?:provincia|banco\s*provincia)\b/i, candidates: ['banco provincia', 'provincia'] },
  { pattern: /\b(?:brubank)\b/i, candidates: ['brubank'] },
  { pattern: /\b(?:naranja\s*x|naranja)\b/i, candidates: ['naranja x', 'naranja'] },
  { pattern: /\b(?:cuenta\s*dni)\b/i, candidates: ['cuenta dni'] },
  { pattern: /\b(?:modo)\b/i, candidates: ['modo'] },
  { pattern: /\b(?:personal\s*pay)\b/i, candidates: ['personal pay'] },
  { pattern: /\b(?:prex)\b/i, candidates: ['prex'] },
  { pattern: /\b(?:belo)\b/i, candidates: ['belo'] }
];

const CARD_BRAND_PATTERNS = [
  { brand: 'visa', pattern: /\bvisa\b/i },
  { brand: 'mastercard', pattern: /\b(?:mastercard|master)\b/i },
  { brand: 'amex', pattern: /\b(?:amex|american\s*express)\b/i },
  { brand: 'cabal', pattern: /\bcabal\b/i },
  { brand: 'naranja', pattern: /\bnaranja\b/i }
];

function normalizePaymentLabel(str) {
  return String(str || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function escapeRegExpStr(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function loadRegisteredPaymentCatalog(dbInstance = db) {
  let accounts = [];
  let creditCards = [];
  let mappings = [];
  if (!dbInstance) return { accounts, creditCards, mappings };

  try {
    accounts = dbInstance.prepare('SELECT id, name, type FROM accounts WHERE is_active = 1 ORDER BY id ASC').all();
  } catch {
    accounts = [];
  }
  try {
    creditCards = dbInstance.prepare('SELECT id, name, brand FROM credit_cards WHERE is_active = 1 ORDER BY id ASC').all();
  } catch {
    creditCards = [];
  }
  try {
    mappings = dbInstance.prepare('SELECT payment_method, account_id FROM payment_method_accounts WHERE account_id IS NOT NULL').all();
  } catch {
    mappings = [];
  }

  return { accounts, creditCards, mappings };
}

export function buildPaymentMethodsPromptContext(dbInstance = db) {
  const { accounts, creditCards, mappings } = loadRegisteredPaymentCatalog(dbInstance);
  const lines = [];
  for (const acc of accounts) {
    lines.push(`- [CUENTA] "${acc.name}" (${acc.type || 'cuenta'})`);
  }
  for (const card of creditCards) {
    lines.push(`- [TARJETA] "${card.name}"${card.brand ? ` (marca: ${card.brand})` : ''}`);
  }
  for (const m of mappings) {
    const alreadyListed = accounts.some((a) => normalizePaymentLabel(a.name) === normalizePaymentLabel(m.payment_method)) ||
      creditCards.some((c) => normalizePaymentLabel(c.name) === normalizePaymentLabel(m.payment_method));
    if (!alreadyListed && m.payment_method) {
      lines.push(`- [MEDIO] "${m.payment_method}"`);
    }
  }
  return lines.join('\n');
}

/**
 * Matches an AI-extracted payment method strictly against existing accounts, credit cards,
 * or payment_method_accounts mappings. Never invents new/generic card names.
 */
export function resolveKnownPaymentMethod(rawMethod, dbInstance = db) {
  const cleanRaw = rawMethod !== undefined && rawMethod !== null ? String(rawMethod).trim() : '';
  const normRaw = normalizePaymentLabel(cleanRaw);
  if (!normRaw || ['null', 'undefined', 'n/a', 'ninguno', 'desconocido'].includes(normRaw)) {
    return {
      identified: false,
      kind: null,
      payment_method: null,
      raw_payment_method: null,
      account_id: null,
      card_id: null
    };
  }

  const { accounts, creditCards, mappings } = loadRegisteredPaymentCatalog(dbInstance);

  // 1. Exact normalized match against accounts, credit cards, and mappings
  for (const acc of accounts) {
    if (normalizePaymentLabel(acc.name) === normRaw) {
      return {
        identified: true,
        kind: 'account',
        payment_method: acc.name,
        raw_payment_method: cleanRaw,
        account_id: acc.id,
        card_id: null
      };
    }
  }

  for (const card of creditCards) {
    if (normalizePaymentLabel(card.name) === normRaw) {
      return {
        identified: true,
        kind: 'card',
        payment_method: card.name,
        raw_payment_method: cleanRaw,
        account_id: null,
        card_id: card.id
      };
    }
  }

  for (const m of mappings) {
    if (normalizePaymentLabel(m.payment_method) === normRaw) {
      return {
        identified: true,
        kind: 'mapped',
        payment_method: m.payment_method,
        raw_payment_method: cleanRaw,
        account_id: m.account_id,
        card_id: null
      };
    }
  }

  // 2. Contained full name match (preferring longest unambiguous entity name)
  const candidates = [
    ...accounts.map((a) => ({ kind: 'account', name: a.name, norm: normalizePaymentLabel(a.name), account_id: a.id, card_id: null })),
    ...creditCards.map((c) => ({ kind: 'card', name: c.name, norm: normalizePaymentLabel(c.name), account_id: null, card_id: c.id })),
    ...mappings.map((m) => ({ kind: 'mapped', name: m.payment_method, norm: normalizePaymentLabel(m.payment_method), account_id: m.account_id, card_id: null }))
  ]
    .filter((item) => item.norm.length >= 2)
    .sort((a, b) => b.norm.length - a.norm.length);

  for (const item of candidates) {
    const rx = new RegExp(`(?<![a-z0-9])${escapeRegExpStr(item.norm)}(?![a-z0-9])`, 'i');
    if (rx.test(normRaw)) {
      return {
        identified: true,
        kind: item.kind,
        payment_method: item.name,
        raw_payment_method: cleanRaw,
        account_id: item.account_id,
        card_id: item.card_id
      };
    }
  }

  // 3. Known Argentine aliases mapped ONLY to existing accounts/cards/mappings
  for (const alias of KNOWN_PAYMENT_ALIASES) {
    if (alias.pattern.test(normRaw)) {
      const matched = candidates.find((item) =>
        alias.candidates.includes(item.norm) || alias.pattern.test(item.norm)
      );
      if (matched) {
        return {
          identified: true,
          kind: matched.kind,
          payment_method: matched.name,
          raw_payment_method: cleanRaw,
          account_id: matched.account_id,
          card_id: matched.card_id
        };
      }
    }
  }

  // 4. Unambiguous single-brand match against registered credit cards
  for (const bp of CARD_BRAND_PATTERNS) {
    if (bp.pattern.test(normRaw)) {
      const brandMatches = creditCards.filter((c) => {
        const cb = normalizePaymentLabel(c.brand);
        const cn = normalizePaymentLabel(c.name);
        return cb === bp.brand || (bp.brand === 'amex' && cb.includes('american')) || bp.pattern.test(cn);
      });
      if (brandMatches.length === 1) {
        return {
          identified: true,
          kind: 'card',
          payment_method: brandMatches[0].name,
          raw_payment_method: cleanRaw,
          account_id: null,
          card_id: brandMatches[0].id
        };
      }
    }
  }

  return {
    identified: false,
    kind: null,
    payment_method: null,
    raw_payment_method: cleanRaw,
    account_id: null,
    card_id: null
  };
}

function buildReceiptPrompt(categoriesContext, paymentMethodsContext = '') {
  const paymentMethodsSection = paymentMethodsContext
    ? `Medios de pago, cuentas y tarjetas REGISTRADOS en el sistema del usuario:\n${paymentMethodsContext}`
    : 'No hay cuentas ni tarjetas registradas todavía.';

  return `Eres un asistente experto en contabilidad y análisis de comprobantes, facturas, tickets de compra, documentos PDF y capturas de pantalla de billeteras virtuales (Mercado Pago, Ualá, Lemon Cash, Modo, Naranja X, Personal Pay, Brubank, Home Banking Galicia, Santander, BBVA, etc.) de Argentina y Latinoamérica.

Tu tarea es analizar el comprobante provisto (imagen o archivo PDF) y extraer de forma exacta y estructurada la siguiente información en formato JSON:
1. type: "gasto" si el usuario pagó, transfirió dinero a un tercero, o compró algo. "ingreso" si recibió una transferencia, cobró un sueldo o le enviaron dinero (por ejemplo, en Mercado Pago "Te transfirieron", "Cobro recibido", "Ingreso de dinero").
2. amount: El monto total como número flotante (ej: 14500.50). Quita símbolos de moneda ($), comas de miles y convierte comas decimales a puntos.
3. currency: Moneda detectada ("ARS", "USD", etc. Por defecto "ARS").
4. date: Fecha de la transacción en formato YYYY-MM-DD. Si solo ves "Hoy" o "Ayer", calcula la fecha correspondiente considerando el año 2026. Si no hay fecha legible, usa la fecha actual.
5. time: Hora en formato HH:MM si está visible en el comprobante, o null.
6. description: Nombre del comercio, persona a la que se transfirió, o concepto (ej: "Farmacity", "Coto", "Transferencia a Juan Pérez", "Pago de servicio Edesur").
7. payment_method: Elige EXCLUSIVAMENTE uno de los medios, cuentas o tarjetas REGISTRADOS abajo si logras identificarlo con certeza en el comprobante. PROHIBIDO inventar nombres nuevos o genéricos como "Tarjeta prepaga", "Tarjeta de débito", "Tarjeta de crédito", etc. que no existan en la lista registrada. Si el comprobante no permite identificar con certeza cuál de los medios registrados se usó, devuelve null.
${paymentMethodsSection}
8. is_microexpense: true si es un "Gasto Hormiga" (compras chicas e impulsivas como café al paso, kiosco, golosinas, taxi corto, propina, snack, cigarrillos, montos menores a ~5000 ARS en rubros menores). false si es un gasto significativo, servicio, alquiler o supermercado grande.
9. category_id y subdivision_id: Elige la categoría y subdivisión que MEJOR coincida de la siguiente lista disponible en el sistema del usuario:
${categoriesContext}
10. source_account y target_account: ÚNICAMENTE si el comprobante corresponde claramente a una transferencia entre cuentas registradas del usuario (listadas arriba como [CUENTA]), indica los nombres exactos de la cuenta origen y cuenta destino. Si es un pago a comercio/tercero o no puedes identificar ambas cuentas registradas con certeza, devuelve null en esos campos.

Devuelve ÚNICAMENTE el objeto JSON sin bloques de markdown extra si es posible, cumpliendo este esquema:
{
  "type": "gasto" | "ingreso",
  "amount": number,
  "currency": string,
  "date": "YYYY-MM-DD",
  "time": "HH:MM" | null,
  "description": string,
  "payment_method": string | null,
  "source_account": string | null,
  "target_account": string | null,
  "category_id": number | null,
  "subdivision_id": number | null,
  "suggested_category": string,
  "suggested_subdivision": string,
  "is_microexpense": boolean,
  "notes": string
}`;
}

export function normalizeExtractedReceipt(parsed = {}, { dbInstance = db } = {}) {
  const resolvedPm = resolveKnownPaymentMethod(parsed.payment_method, dbInstance);
  const resolvedSource = parsed.source_account ? resolveKnownPaymentMethod(parsed.source_account, dbInstance) : null;
  const resolvedTarget = parsed.target_account ? resolveKnownPaymentMethod(parsed.target_account, dbInstance) : null;

  const sourceAccountId = resolvedSource?.identified && resolvedSource?.account_id ? resolvedSource.account_id : null;
  const targetAccountId = resolvedTarget?.identified && resolvedTarget?.account_id ? resolvedTarget.account_id : null;
  const isInternalTransfer = Boolean(sourceAccountId && targetAccountId && sourceAccountId !== targetAccountId);

  return {
    type: parsed.type === 'ingreso' ? 'ingreso' : 'gasto',
    amount: Number(parsed.amount) || 0,
    currency: parsed.currency || 'ARS',
    date: parsed.date || new Date().toISOString().split('T')[0],
    time: parsed.time || null,
    description: parsed.description || 'Gasto registrado',
    payment_method: resolvedPm.identified ? resolvedPm.payment_method : null,
    payment_method_identified: resolvedPm.identified,
    raw_payment_method: resolvedPm.raw_payment_method,
    account_id: resolvedPm.account_id,
    card_id: resolvedPm.card_id,
    is_internal_transfer: isInternalTransfer,
    source_account_id: sourceAccountId,
    source_account_name: sourceAccountId ? resolvedSource.payment_method : null,
    target_account_id: targetAccountId,
    target_account_name: targetAccountId ? resolvedTarget.payment_method : null,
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
  const dbInstance = deps.dbInstance !== undefined ? deps.dbInstance : db;
  let categoriesContext = '';
  try {
    const subdivisions = dbInstance.prepare(
      'SELECT s.*, c.name as category_name, c.type as category_type FROM subdivisions s JOIN categories c ON s.category_id = c.id'
    ).all();
    categoriesContext = subdivisions
      .map((s) => `[${s.category_type.toUpperCase()}] Categoría: "${s.category_name}" -> Subdivisión: "${s.name}" (subdivision_id: ${s.id}, category_id: ${s.category_id})`)
      .join('\n');
  } catch {
    categoriesContext = '';
  }

  const paymentMethodsContext = buildPaymentMethodsPromptContext(dbInstance);
  const systemPrompt = buildReceiptPrompt(categoriesContext, paymentMethodsContext);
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
          extracted: normalizeExtractedReceipt(res.parsed, { dbInstance })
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
          extracted: normalizeExtractedReceipt(gemRes.parsed, { dbInstance })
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
          extracted: normalizeExtractedReceipt(lmRes.parsed, { dbInstance })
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
      extracted: normalizeExtractedReceipt(gemRes.parsed, { dbInstance })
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
          extracted: normalizeExtractedReceipt(lmRes.parsed, { dbInstance })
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

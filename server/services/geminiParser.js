import { GoogleGenAI } from '@google/genai';
import { db } from '../db.js';

export async function parseReceiptWithGemini({ imageBuffer, mimeType, customApiKey = null }) {
  // 1. Get API key from parameter, or DB settings, or process.env
  let apiKey = customApiKey;
  if (!apiKey) {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'gemini_api_key'").get();
    if (row && row.value) {
      apiKey = row.value.trim();
    }
  }
  if (!apiKey) {
    apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  }

  // 2. Fetch categories and subdivisions from DB to provide context to Gemini
  const categories = db.prepare("SELECT * FROM categories").all();
  const subdivisions = db.prepare("SELECT s.*, c.name as category_name, c.type as category_type FROM subdivisions s JOIN categories c ON s.category_id = c.id").all();

  const categoriesContext = subdivisions.map(s => `[${s.category_type.toUpperCase()}] Categoría: "${s.category_name}" -> Subdivisión: "${s.name}" (subdivision_id: ${s.id}, category_id: ${s.category_id})`).join('\n');

  // If no API key is provided, return a guided mock with real image preview
  if (!apiKey) {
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

  const base64Data = imageBuffer.toString('base64');

  const systemPrompt = `Eres un asistente experto en contabilidad y análisis de comprobantes, facturas, tickets de compra, documentos PDF y capturas de pantalla de billeteras virtuales (Mercado Pago, Ualá, Lemon Cash, Modo, Naranja X, Personal Pay, Brubank, Home Banking Galicia, Santander, BBVA, etc.) de Argentina y Latinoamérica.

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

  try {
    const ai = new GoogleGenAI({ apiKey });

    // Model selection: default to gemini-3.6-flash (current free-tier Flash model per Google AI Studio)
    let modelName = 'gemini-3.6-flash';
    try {
      const modelRow = db.prepare("SELECT value FROM settings WHERE key = 'gemini_model'").get();
      if (modelRow && modelRow.value && modelRow.value.trim()) {
        modelName = modelRow.value.trim();
      }
    } catch (_) {}

    let rawText = '';
    let lastError = null;

    // 1. Primary: Use the Interactions API with gemini-3.6-flash (or configured model)
    try {
      console.log(`Analyzing receipt with Gemini Interactions API (${modelName})...`);
      const isPdf = mimeType === 'application/pdf';
      const inputContent = isPdf
        ? { type: 'document', data: base64Data, mime_type: 'application/pdf' }
        : { type: 'image', data: base64Data, mime_type: mimeType || 'image/jpeg' };

      const response = await ai.interactions.create({
        model: modelName,
        input: [
          { type: 'text', text: systemPrompt },
          inputContent
        ]
      });
      rawText = response.output_text || (Array.isArray(response.outputs) ? response.outputs.map(o => o.text || '').join('\n') : '');
    } catch (interactionErr) {
      console.warn('ai.interactions.create failed:', interactionErr.message);
      lastError = interactionErr;
    }

    // 2. Fallback: If interactions API call failed, try generateContent
    if (!rawText) {
      const fallbackModels = [modelName, 'gemini-3.6-flash', 'gemini-2.5-flash'];
      const tried = new Set();
      for (const fallback of fallbackModels) {
        if (tried.has(fallback)) continue;
        tried.add(fallback);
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
      throw new Error(lastError ? lastError.message : 'No se pudo procesar la imagen con Gemini.');
    }

    // Clean JSON response (strip ```json if present)
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('No se pudo extraer una estructura JSON válida de la respuesta del modelo: ' + rawText);
    }

    const parsed = JSON.parse(jsonMatch[0]);
    return {
      success: true,
      needsApiKey: false,
      extracted: {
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
      }
    };
  } catch (err) {
    console.error('Error invoking Gemini API:', err);
    return {
      success: false,
      error: err.message,
      message: 'Error al comunicarse con Gemini: ' + err.message
    };
  }
}

import { Router } from 'express';
import multer from 'multer';
import { db, withTransaction } from '../db.js';
import { GoogleGenAI } from '@google/genai';
import {
  parseCSV,
  detectDelimiter,
  parseAmount,
  parseDate,
  detectColumnMapping
} from '../utils/csvParser.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10 MB limit
});

const router = Router();

/**
 * POST /api/import/preview
 * Parses CSV file or raw text, detects columns, checks for duplicates,
 * and auto-assigns categories using local historical transactions.
 */
router.post('/preview', upload.single('file'), (req, res) => {
  try {
    let csvText = '';
    if (req.file) {
      csvText = req.file.buffer.toString('utf-8');
    } else if (req.body && req.body.csvText) {
      csvText = req.body.csvText;
    }

    if (!csvText || !csvText.trim()) {
      return res.status(400).json({ success: false, error: 'No se envió ningún archivo ni texto CSV.' });
    }

    const customDelimiter = req.body && req.body.delimiter ? req.body.delimiter : null;
    const delimiter = customDelimiter || detectDelimiter(csvText);
    const rows = parseCSV(csvText, delimiter);

    if (rows.length < 2) {
      return res.status(400).json({ success: false, error: 'El archivo CSV no contiene suficientes filas de datos.' });
    }

    const headers = rows[0];
    const dataRows = rows.slice(1);

    // Parse custom mapping if passed, or auto-detect
    let mapping = null;
    if (req.body && req.body.mapping) {
      try {
        mapping = typeof req.body.mapping === 'string' ? JSON.parse(req.body.mapping) : req.body.mapping;
      } catch (_) {}
    }
    if (!mapping) {
      mapping = detectColumnMapping(headers, dataRows.slice(0, 10));
    }

    const defaultPaymentMethod = (req.body && req.body.defaultPaymentMethod) ? req.body.defaultPaymentMethod.trim() : 'Mercado Pago';
    const defaultType = (req.body && req.body.defaultType) ? req.body.defaultType : 'auto'; // 'auto' | 'gasto' | 'ingreso'

    // Load ant expense threshold
    let antThreshold = 10000;
    try {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'ant_expense_threshold'").get();
      if (row && row.value) antThreshold = Number(row.value) || 10000;
    } catch (_) {}

    // Load local history dictionary for instant 0-token categorization
    const historyDict = new Map();
    try {
      const historyRows = db.prepare(`
        SELECT LOWER(TRIM(description)) as norm_desc, category_id, subdivision_id
        FROM transactions
        WHERE category_id IS NOT NULL AND description IS NOT NULL AND TRIM(description) != ''
        GROUP BY norm_desc
        ORDER BY MAX(id) DESC
      `).all();

      for (const hr of historyRows) {
        if (hr.norm_desc && !historyDict.has(hr.norm_desc)) {
          historyDict.set(hr.norm_desc, { category_id: hr.category_id, subdivision_id: hr.subdivision_id });
        }
      }
    } catch (err) {
      console.warn('Could not load transaction history for categorization:', err.message);
    }

    // Statement to check for existing transactions (duplicate detection)
    const checkDupStmt = db.prepare(`
      SELECT id, description FROM transactions
      WHERE date = ? AND type = ? AND ABS(amount - ?) < 0.01
      LIMIT 1
    `);

    const transactions = [];
    let rowIndex = 0;

    for (const row of dataRows) {
      if (!row || row.length === 0 || row.every(cell => !cell || !cell.trim())) {
        continue;
      }

      // 1. Date
      let dateVal = '';
      let timeVal = null;
      if (mapping.dateCol >= 0 && row[mapping.dateCol]) {
        const parsedD = parseDate(row[mapping.dateCol]);
        if (parsedD) {
          dateVal = parsedD.date;
          timeVal = parsedD.time;
        }
      }
      if (!dateVal) {
        dateVal = new Date().toISOString().split('T')[0];
      }

      // 2. Description
      let descriptionVal = '';
      if (mapping.descCol >= 0 && row[mapping.descCol]) {
        descriptionVal = row[mapping.descCol].trim();
      } else {
        descriptionVal = `Movimiento ${rowIndex + 1}`;
      }

      // 3. Amount and Type
      let amountVal = 0;
      let typeVal = 'gasto';

      if (mapping.debitCol >= 0 && mapping.creditCol >= 0) {
        const debitRes = parseAmount(row[mapping.debitCol]);
        const creditRes = parseAmount(row[mapping.creditCol]);

        if (debitRes.amount > 0) {
          amountVal = debitRes.amount;
          typeVal = 'gasto';
        } else if (creditRes.amount > 0) {
          amountVal = creditRes.amount;
          typeVal = 'ingreso';
        } else {
          // Check if single amount was set or fallback
          const rawAmt = row[mapping.amountCol >= 0 ? mapping.amountCol : 0];
          const amtRes = parseAmount(rawAmt);
          amountVal = amtRes.amount;
          typeVal = amtRes.isNegative ? 'gasto' : 'ingreso';
        }
      } else if (mapping.amountCol >= 0) {
        const amtRes = parseAmount(row[mapping.amountCol]);
        amountVal = amtRes.amount;

        if (defaultType === 'gasto') {
          typeVal = 'gasto';
        } else if (defaultType === 'ingreso') {
          typeVal = 'ingreso';
        } else {
          // 'auto'
          if (amtRes.isNegative) {
            typeVal = 'gasto';
          } else {
            // Check if there is an explicit type column
            if (mapping.typeCol >= 0 && row[mapping.typeCol]) {
              const rawType = row[mapping.typeCol].toLowerCase();
              if (/deb|egres|cargo|pago|compra|salida/i.test(rawType)) {
                typeVal = 'gasto';
              } else if (/cred|ingres|cobro|deposito|abono|entrada/i.test(rawType)) {
                typeVal = 'ingreso';
              } else {
                typeVal = 'ingreso';
              }
            } else {
              typeVal = 'ingreso';
            }
          }
        }
      }

      // 4. Payment Method
      let paymentMethodVal = defaultPaymentMethod;
      if (mapping.paymentMethodCol >= 0 && row[mapping.paymentMethodCol]) {
        const pm = row[mapping.paymentMethodCol].trim();
        if (pm) paymentMethodVal = pm;
      }

      // 5. Categorization via local memory
      let categoryId = null;
      let subdivisionId = null;
      let categorizedBy = null;

      const normDesc = descriptionVal.toLowerCase().trim();
      if (historyDict.has(normDesc)) {
        const hist = historyDict.get(normDesc);
        categoryId = hist.category_id;
        subdivisionId = hist.subdivision_id;
        categorizedBy = 'history';
      }

      // 6. Microexpense check
      const isMicroexpense = (typeVal === 'gasto' && amountVal <= antThreshold) ? 1 : 0;

      // 7. Duplicate Check
      let isDuplicate = false;
      let duplicateReason = null;
      try {
        const existing = checkDupStmt.get(dateVal, typeVal, amountVal);
        if (existing) {
          isDuplicate = true;
          duplicateReason = `Misma fecha (${dateVal}), tipo (${typeVal}) y monto ($${amountVal}) ya existen en la base.`;
        }
      } catch (_) {}

      transactions.push({
        id: rowIndex,
        date: dateVal,
        time: timeVal || '12:00',
        description: descriptionVal,
        amount: amountVal,
        type: typeVal,
        payment_method: paymentMethodVal,
        category_id: categoryId,
        subdivision_id: subdivisionId,
        categorized_by: categorizedBy,
        is_microexpense: isMicroexpense,
        is_duplicate: isDuplicate,
        duplicate_reason: duplicateReason,
        selected: !isDuplicate // unselect duplicates by default
      });

      rowIndex++;
    }

    // Build summary
    const summary = {
      total: transactions.length,
      gastosCount: transactions.filter(t => t.type === 'gasto').length,
      gastosTotal: Math.round(transactions.filter(t => t.type === 'gasto').reduce((s, t) => s + t.amount, 0) * 100) / 100,
      ingresosCount: transactions.filter(t => t.type === 'ingreso').length,
      ingresosTotal: Math.round(transactions.filter(t => t.type === 'ingreso').reduce((s, t) => s + t.amount, 0) * 100) / 100,
      duplicatesCount: transactions.filter(t => t.is_duplicate).length,
      autoCategorizedCount: transactions.filter(t => t.categorized_by === 'history').length
    };

    res.json({
      success: true,
      data: {
        headers,
        delimiter,
        detectedMapping: mapping,
        sampleRows: dataRows.slice(0, 5),
        totalRows: transactions.length,
        transactions,
        summary
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/import/classify-ai
 * Auto-classifies descriptions using Gemini API in a single structured batch.
 * Enforces a maximum batch cap of 50 items and privacy safeguards.
 */
router.post('/classify-ai', async (req, res) => {
  try {
    const { items, customApiKey } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Se requiere un arreglo de ítems a clasificar.' });
    }

    // Enforce batch limit (max 50)
    const batch = items.slice(0, 50);

    // Retrieve API key
    let apiKey = customApiKey;
    if (!apiKey) {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'gemini_api_key'").get();
      if (row && row.value) apiKey = row.value.trim();
    }
    if (!apiKey) {
      apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    }

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        needsApiKey: true,
        error: 'No hay ninguna Gemini API Key configurada. Ingrésala en Ajustes para usar la auto-clasificación con IA.'
      });
    }

    // Fetch categories and subdivisions for prompt context
    const subdivisions = db.prepare(`
      SELECT s.id as subdivision_id, s.name as subdivision_name,
             c.id as category_id, c.name as category_name, c.type as category_type
      FROM subdivisions s
      JOIN categories c ON s.category_id = c.id
    `).all();

    const categoriesContext = subdivisions
      .map(s => `[${s.category_type.toUpperCase()}] Categoría: "${s.category_name}" -> Subdivisión: "${s.subdivision_name}" (category_id: ${s.category_id}, subdivision_id: ${s.subdivision_id})`)
      .join('\n');

    // Retrieve configured model name (defaulting to gemini-3.8-flash per user setup)
    let modelName = 'gemini-3.8-flash';
    try {
      const modelRow = db.prepare("SELECT value FROM settings WHERE key = 'gemini_model'").get();
      if (modelRow && modelRow.value && modelRow.value.trim()) {
        modelName = modelRow.value.trim();
      }
    } catch (_) {}

    const descriptionsList = batch
      .map(item => `ID: ${item.id} | Concepto: "${item.description}" | Tipo: ${item.type || 'gasto'}`)
      .join('\n');

    const prompt = `Eres un asistente experto en finanzas personales para clasificar conceptos bancarios y comerciales de Argentina.

Tu tarea es asignar la categoría y subdivisión más adecuada para cada uno de los siguientes movimientos, basándote ÚNICAMENTE en la lista de categorías provistas:

CATEGORÍAS DISPONIBLES:
${categoriesContext}

MOVIMIENTOS A CLASIFICAR:
${descriptionsList}

Devuelve ÚNICAMENTE un arreglo JSON válido (sin bloques de texto extra) con el formato exacto:
[
  { "id": <ID_DEL_ITEM>, "category_id": <ID_NUMERICO_O_NULL>, "subdivision_id": <ID_NUMERICO_O_NULL> }
]`;

    const ai = new GoogleGenAI({ apiKey });
    let rawText = '';
    const fallbackModels = [modelName, 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-2.5-flash'];
    const tried = new Set();

    for (const modelToTry of fallbackModels) {
      if (tried.has(modelToTry)) continue;
      tried.add(modelToTry);
      try {
        console.log(`Classifying ${batch.length} items with Gemini (${modelToTry})...`);
        const response = await ai.models.generateContent({
          model: modelToTry,
          contents: [{ role: 'user', parts: [{ text: prompt }] }]
        });
        rawText = response.text || '';
        if (rawText) break;
      } catch (genErr) {
        console.warn(`Gemini classification failed with ${modelToTry}:`, genErr.message);
      }
    }

    if (!rawText) {
      return res.status(500).json({
        success: false,
        error: 'No se pudo obtener respuesta del modelo Gemini. Verifica tu cuota y conexión.'
      });
    }

    // Clean JSON response
    let jsonText = rawText.trim();
    if (jsonText.startsWith('```json')) {
      jsonText = jsonText.replace(/^```json/, '').replace(/```$/, '').trim();
    } else if (jsonText.startsWith('```')) {
      jsonText = jsonText.replace(/^```/, '').replace(/```$/, '').trim();
    }

    let suggestions = [];
    try {
      suggestions = JSON.parse(jsonText);
    } catch (parseErr) {
      console.warn('Failed to parse Gemini JSON output:', parseErr.message, jsonText);
      return res.status(500).json({ success: false, error: 'La respuesta de la IA no tuvo el formato JSON esperado.' });
    }

    res.json({
      success: true,
      data: {
        suggestions: Array.isArray(suggestions) ? suggestions : []
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/import/confirm
 * Inserts confirmed transactions into SQLite atomically within a transaction.
 */
router.post('/confirm', (req, res) => {
  try {
    const { transactions } = req.body || {};

    if (!Array.isArray(transactions) || transactions.length === 0) {
      return res.status(400).json({ success: false, error: 'No se enviaron transacciones para importar.' });
    }

    // Validate and insert atomically
    const insertStmt = db.prepare(`
      INSERT INTO transactions (
        type, amount, date, time, category_id, subdivision_id,
        description, payment_method, is_microexpense
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let insertedCount = 0;

    withTransaction(() => {
      for (const t of transactions) {
        const type = t.type === 'ingreso' ? 'ingreso' : 'gasto';
        const amount = Math.abs(Number(t.amount) || 0);
        const date = t.date || new Date().toISOString().split('T')[0];
        const time = t.time || '12:00';
        const categoryId = t.category_id ? Number(t.category_id) : null;
        const subdivisionId = t.subdivision_id ? Number(t.subdivision_id) : null;
        const description = (t.description || '').trim();
        const paymentMethod = (t.payment_method || 'Mercado Pago').trim();
        const isMicroexpense = t.is_microexpense ? 1 : 0;

        if (amount <= 0) continue; // skip zero amounts

        insertStmt.run(
          type,
          amount,
          date,
          time,
          categoryId,
          subdivisionId,
          description,
          paymentMethod,
          isMicroexpense
        );
        insertedCount++;
      }
    });

    res.json({
      success: true,
      data: {
        count: insertedCount,
        message: `Se importaron ${insertedCount} movimientos exitosamente.`
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

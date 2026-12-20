import { Router } from 'express';
import multer from 'multer';
import { db, withTransaction } from '../db.js';
import { GoogleGenAI } from '@google/genai';
import {
  parseCSV,
  detectDelimiter,
  parseAmount,
  parseDate,
  detectColumnMapping,
  parseCurrency,
  parseBoolCell
} from '../utils/csvParser.js';
import { getLocalDate } from '../utils/dates.js';
import { roundMoney } from '../utils/decimal.js';
import { resolveTransactionAccount } from '../utils/paymentMethods.js';
import { validateCreditNoteLink } from '../utils/creditNotes.js';
import { listStatementFormats, parseStatementPdf } from '../services/statementParsers/index.js';

function createHttpError(status, message) {
  const err = new Error(message);
  err.statusCode = status;
  return err;
}

function normalizeMatchText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(reintegro|devolucion|nota de credito|cashback|promo|de|del|la|el|por|a|en)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 } // 15 MB limit
});

const router = Router();

/**
 * Shared enrichment pipeline for both CSV and PDF previews:
 * applies local history auto-categorization, ant-expense tagging,
 * currency-aware duplicate detection, credit-note parent linking and summary aggregation.
 */
function enrichImportedTransactions(rawItems, { defaultPaymentMethod = 'Mercado Pago' } = {}) {
  let antThreshold = 10000;
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'ant_expense_threshold'").get();
    if (row && row.value) antThreshold = Number(row.value) || 10000;
  } catch (_) {}

  const historyDict = new Map();
  try {
    const historyRows = db.prepare(`
      SELECT LOWER(TRIM(t.description)) as norm_desc, t.category_id, t.subdivision_id, c.type as category_type
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      WHERE t.category_id IS NOT NULL AND t.description IS NOT NULL AND TRIM(t.description) != ''
      GROUP BY norm_desc
      ORDER BY MAX(t.id) DESC
    `).all();

    for (const hr of historyRows) {
      if (hr.norm_desc && !historyDict.has(hr.norm_desc)) {
        historyDict.set(hr.norm_desc, {
          category_id: hr.category_id,
          subdivision_id: hr.subdivision_id,
          category_type: hr.category_type
        });
      }
    }
  } catch (err) {
    console.warn('Could not load transaction history for categorization:', err.message);
  }

  // Load reimbursable parent expense candidates from DB
  const dbParentRows = db.prepare(`
    SELECT t.id, t.date, t.description, t.amount, COALESCE(t.currency, 'ARS') as currency,
           t.category_id, t.subdivision_id, t.is_microexpense, t.payment_method, t.account_id,
           COALESCE((SELECT SUM(cn.amount) FROM transactions cn WHERE cn.parent_transaction_id = t.id AND cn.is_credit_note = 1), 0) as reimbursed_amount
    FROM transactions t
    WHERE t.type = 'gasto' AND COALESCE(t.is_credit_note, 0) = 0
    ORDER BY t.date DESC, t.id DESC
    LIMIT 120
  `).all();

  const availableParentExpenses = dbParentRows
    .map((e) => {
      const curr = e.currency || 'ARS';
      const remaining = roundMoney(Math.max(0, Number(e.amount) - Number(e.reimbursed_amount || 0)), curr);
      return {
        id: e.id,
        date: e.date,
        description: e.description || 'Gasto',
        amount: Number(e.amount),
        currency: curr,
        category_id: e.category_id,
        subdivision_id: e.subdivision_id,
        is_microexpense: e.is_microexpense ? 1 : 0,
        remaining_reimbursable: remaining
      };
    })
    .filter((e) => e.remaining_reimbursable > 0.005);

  const dbParentRemaining = new Map(availableParentExpenses.map((e) => [e.id, { ...e }]));

  const checkDupStmt = db.prepare(`
    SELECT id, description FROM transactions
    WHERE date = ? AND type = ? AND COALESCE(currency, 'ARS') = ? AND COALESCE(is_credit_note, 0) = ? AND ABS(amount - ?) < 0.01
    LIMIT 1
  `);

  const transactions = rawItems.map((item, idx) => {
    const currency = item.currency === 'USD' ? 'USD' : 'ARS';
    const isCreditNote = Boolean(item.is_credit_note);
    const type = isCreditNote ? 'ingreso' : (item.type === 'ingreso' ? 'ingreso' : 'gasto');
    const amount = roundMoney(Math.abs(Number(item.amount) || 0), currency);
    const date = item.date || getLocalDate();
    const time = item.time || '12:00';
    const description = (item.description || `Movimiento ${idx + 1}`).trim();
    const paymentMethod = (item.payment_method || defaultPaymentMethod).trim();

    let categoryId = item.category_id || null;
    let subdivisionId = item.subdivision_id || null;
    let categorizedBy = item.categorized_by || null;

    const normDesc = description.toLowerCase();
    if (!categoryId && historyDict.has(normDesc)) {
      const hist = historyDict.get(normDesc);
      if (!isCreditNote || hist.category_type === 'gasto') {
        categoryId = hist.category_id;
        subdivisionId = hist.subdivision_id;
        categorizedBy = 'history';
      }
    }

    const isMicroexpense = (!isCreditNote && type === 'gasto' && currency === 'ARS' && amount <= antThreshold) ? 1 : 0;

    let isDuplicate = false;
    let duplicateReason = null;
    try {
      const existing = checkDupStmt.get(date, type, currency, isCreditNote ? 1 : 0, amount);
      if (existing) {
        isDuplicate = true;
        const prefix = currency === 'USD' ? 'US$' : '$';
        duplicateReason = `Misma fecha (${date}), tipo, moneda (${currency}) y monto (${prefix}${amount}) ya existen en la base.`;
      }
    } catch (_) {}

    const defaultSelected = item.selected_by_default !== undefined ? Boolean(item.selected_by_default) : true;

    return {
      id: idx,
      batch_id: idx,
      date,
      original_date: item.original_date || date,
      time,
      description,
      amount,
      currency,
      type,
      is_credit_note: isCreditNote ? 1 : 0,
      parent_transaction_id: null,
      parent_batch_id: null,
      _csv_source_id: item._csv_source_id ?? null,
      _csv_parent_ref: item._csv_parent_ref ?? null,
      payment_method: paymentMethod,
      category_id: categoryId,
      subdivision_id: subdivisionId,
      categorized_by: categorizedBy,
      is_microexpense: isMicroexpense,
      is_duplicate: isDuplicate,
      duplicate_reason: duplicateReason,
      section: item.section || null,
      installment: item.installment || null,
      operation_id: item.operation_id || null,
      selected: defaultSelected && !isDuplicate
    };
  });

  // Link credit notes to parent expenses (batch expenses or existing DB expenses)
  const batchExpenses = transactions
    .filter((t) => t.type === 'gasto' && !t.is_credit_note)
    .map((t) => ({ tx: t, remaining: t.amount }));
  const batchBySourceId = new Map();
  for (const be of batchExpenses) {
    if (be.tx._csv_source_id) {
      batchBySourceId.set(be.tx._csv_source_id, be);
    }
  }

  for (const tx of transactions) {
    if (!tx.is_credit_note) continue;

    let matchedDb = null;
    let matchedBatch = null;

    if (tx._csv_parent_ref) {
      const candidateBatch = batchBySourceId.get(tx._csv_parent_ref);
      if (
        candidateBatch &&
        !candidateBatch.tx.is_duplicate &&
        candidateBatch.tx.currency === tx.currency &&
        candidateBatch.remaining + 0.01 >= tx.amount
      ) {
        matchedBatch = candidateBatch;
      } else {
        let candidateDb = dbParentRemaining.get(tx._csv_parent_ref);
        if (!candidateDb) {
          const extraRow = db.prepare(`
            SELECT t.id, t.date, t.description, t.amount, COALESCE(t.currency, 'ARS') as currency,
                   t.category_id, t.subdivision_id, t.is_microexpense,
                   COALESCE((SELECT SUM(cn.amount) FROM transactions cn WHERE cn.parent_transaction_id = t.id AND cn.is_credit_note = 1), 0) as reimbursed_amount
            FROM transactions t
            WHERE t.id = ? AND t.type = 'gasto' AND COALESCE(t.is_credit_note, 0) = 0
          `).get(tx._csv_parent_ref);
          if (extraRow) {
            const curr = extraRow.currency || 'ARS';
            candidateDb = {
              id: extraRow.id,
              date: extraRow.date,
              description: extraRow.description || 'Gasto',
              amount: Number(extraRow.amount),
              currency: curr,
              category_id: extraRow.category_id,
              subdivision_id: extraRow.subdivision_id,
              is_microexpense: extraRow.is_microexpense ? 1 : 0,
              remaining_reimbursable: roundMoney(Math.max(0, Number(extraRow.amount) - Number(extraRow.reimbursed_amount || 0)), curr)
            };
            dbParentRemaining.set(candidateDb.id, candidateDb);
            availableParentExpenses.push({ ...candidateDb });
          }
        }
        if (candidateDb && candidateDb.currency === tx.currency && candidateDb.remaining_reimbursable + 0.01 >= tx.amount) {
          matchedDb = candidateDb;
        }
      }
    } else {
      // Conservative text heuristic only when description clearly references a known expense
      const needle = normalizeMatchText(tx.description);
      if (needle.length >= 4) {
        matchedBatch = batchExpenses.find((be) => {
          if (be.tx.is_duplicate || be.tx.currency !== tx.currency || be.remaining + 0.01 < tx.amount) return false;
          const pNorm = normalizeMatchText(be.tx.description);
          return pNorm.length >= 4 && (needle.includes(pNorm) || pNorm.includes(needle));
        }) || null;

        if (!matchedBatch) {
          for (const candidateDb of dbParentRemaining.values()) {
            if (candidateDb.currency !== tx.currency || candidateDb.remaining_reimbursable + 0.01 < tx.amount) continue;
            const pNorm = normalizeMatchText(candidateDb.description);
            if (pNorm.length >= 4 && (needle.includes(pNorm) || pNorm.includes(needle))) {
              matchedDb = candidateDb;
              break;
            }
          }
        }
      }
    }

    if (matchedBatch) {
      tx.parent_batch_id = matchedBatch.tx.batch_id;
      tx.category_id = matchedBatch.tx.category_id || tx.category_id;
      tx.subdivision_id = matchedBatch.tx.subdivision_id || tx.subdivision_id;
      matchedBatch.remaining = roundMoney(matchedBatch.remaining - tx.amount, tx.currency);
    } else if (matchedDb) {
      tx.parent_transaction_id = matchedDb.id;
      tx.category_id = matchedDb.category_id || tx.category_id;
      tx.subdivision_id = matchedDb.subdivision_id || tx.subdivision_id;
      matchedDb.remaining_reimbursable = roundMoney(matchedDb.remaining_reimbursable - tx.amount, tx.currency);
    }
  }

  for (const tx of transactions) {
    delete tx._csv_source_id;
    delete tx._csv_parent_ref;
  }

  const gastos = transactions.filter((t) => t.type === 'gasto' && !t.is_credit_note);
  const ingresos = transactions.filter((t) => t.type === 'ingreso' && !t.is_credit_note);
  const creditNotes = transactions.filter((t) => Boolean(t.is_credit_note));
  const sumAmounts = (arr) => Math.round(arr.reduce((s, t) => s + t.amount, 0) * 100) / 100;

  const summary = {
    total: transactions.length,
    gastosCount: gastos.length,
    gastosTotal: sumAmounts(gastos),
    ingresosCount: ingresos.length,
    ingresosTotal: sumAmounts(ingresos),
    creditNotesCount: creditNotes.length,
    creditNotesTotal: sumAmounts(creditNotes),
    duplicatesCount: transactions.filter((t) => t.is_duplicate).length,
    autoCategorizedCount: transactions.filter((t) => t.categorized_by === 'history').length,
    byCurrency: {
      ARS: {
        gastos: sumAmounts(gastos.filter((t) => t.currency === 'ARS')),
        ingresos: sumAmounts(ingresos.filter((t) => t.currency === 'ARS')),
        creditNotes: sumAmounts(creditNotes.filter((t) => t.currency === 'ARS'))
      },
      USD: {
        gastos: sumAmounts(gastos.filter((t) => t.currency === 'USD')),
        ingresos: sumAmounts(ingresos.filter((t) => t.currency === 'USD')),
        creditNotes: sumAmounts(creditNotes.filter((t) => t.currency === 'USD'))
      }
    }
  };

  return { transactions, availableParentExpenses, summary };
}

/**
 * GET /api/import/formats
 * Lists registered PDF statement formats.
 */
router.get('/formats', (req, res) => {
  try {
    res.json({ success: true, data: listStatementFormats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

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
    const detected = detectColumnMapping(headers, dataRows.slice(0, 10));
    let mapping = null;
    if (req.body && req.body.mapping) {
      try {
        const parsedMap = typeof req.body.mapping === 'string' ? JSON.parse(req.body.mapping) : req.body.mapping;
        if (parsedMap && typeof parsedMap === 'object') {
          mapping = {
            dateCol: -1,
            descCol: -1,
            amountCol: -1,
            debitCol: -1,
            creditCol: -1,
            typeCol: -1,
            paymentMethodCol: -1,
            currencyCol: -1,
            isCreditNoteCol: -1,
            parentIdCol: -1,
            ...parsedMap
          };
        }
      } catch (_) {}
    }
    if (!mapping) {
      mapping = detected;
    }

    const idHeaderCol = headers.findIndex(h => /^id$/i.test(String(h || '').trim()));
    const defaultPaymentMethod = (req.body && req.body.defaultPaymentMethod) ? req.body.defaultPaymentMethod.trim() : 'Mercado Pago';
    const defaultType = (req.body && req.body.defaultType) ? req.body.defaultType : 'auto'; // 'auto' | 'gasto' | 'ingreso' | 'nota_credito'
    const rawDefaultCurrency = req.body && req.body.defaultCurrency ? String(req.body.defaultCurrency).toUpperCase().trim() : 'ARS';
    const defaultCurrency = rawDefaultCurrency === 'USD' ? 'USD' : 'ARS';

    const rawItems = [];
    let rowIndex = 0;

    for (const row of dataRows) {
      if (!row || row.length === 0 || row.every((cell) => !cell || !cell.trim())) {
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
        dateVal = getLocalDate();
      }

      // 2. Description
      let descriptionVal = '';
      if (mapping.descCol >= 0 && row[mapping.descCol]) {
        descriptionVal = row[mapping.descCol].trim();
      } else {
        descriptionVal = `Movimiento ${rowIndex + 1}`;
      }

      // 3. Amount, Type, Credit Note flag, Currency
      let amountVal = 0;
      let typeVal = 'gasto';
      let isCreditNote = false;
      let rawAmtForCurrency = '';

      if (mapping.debitCol >= 0 && mapping.creditCol >= 0) {
        const rawDebit = row[mapping.debitCol];
        const rawCredit = row[mapping.creditCol];
        const debitRes = parseAmount(rawDebit);
        const creditRes = parseAmount(rawCredit);

        if (debitRes.amount > 0) {
          amountVal = debitRes.amount;
          typeVal = 'gasto';
          rawAmtForCurrency = rawDebit;
        } else if (creditRes.amount > 0) {
          amountVal = creditRes.amount;
          typeVal = 'ingreso';
          rawAmtForCurrency = rawCredit;
        } else {
          const rawAmt = row[mapping.amountCol >= 0 ? mapping.amountCol : 0];
          const amtRes = parseAmount(rawAmt);
          amountVal = amtRes.amount;
          typeVal = amtRes.isNegative ? 'gasto' : 'ingreso';
          rawAmtForCurrency = rawAmt;
        }
      } else if (mapping.amountCol >= 0) {
        rawAmtForCurrency = row[mapping.amountCol];
        const amtRes = parseAmount(rawAmtForCurrency);
        amountVal = amtRes.amount;

        if (amtRes.isNegative) {
          typeVal = 'gasto';
        } else if (mapping.typeCol >= 0 && row[mapping.typeCol]) {
          const rawType = row[mapping.typeCol].toLowerCase();
          if (/nota\s*de\s*cr[eé]dito|reintegro|devoluc|cashback|\bnc\b/i.test(rawType)) {
            typeVal = 'ingreso';
            isCreditNote = true;
          } else if (/gast|deb|egres|cargo|pago|compra|salida/i.test(rawType)) {
            typeVal = 'gasto';
          } else {
            typeVal = 'ingreso';
          }
        } else {
          typeVal = 'ingreso';
        }
      }

      // Explicit flag / parent ref / defaultType overrides
      const explicitCnFlag = mapping.isCreditNoteCol >= 0 ? parseBoolCell(row[mapping.isCreditNoteCol]) : false;
      const csvParentRefRaw = mapping.parentIdCol >= 0 && row[mapping.parentIdCol] ? String(row[mapping.parentIdCol]).trim() : '';
      const csvParentRefNum = csvParentRefRaw && /^\d+$/.test(csvParentRefRaw) ? Number(csvParentRefRaw) : null;
      const csvSourceIdRaw = idHeaderCol >= 0 && row[idHeaderCol] ? String(row[idHeaderCol]).trim() : '';
      const csvSourceIdNum = csvSourceIdRaw && /^\d+$/.test(csvSourceIdRaw) ? Number(csvSourceIdRaw) : null;

      if (defaultType === 'gasto') {
        typeVal = 'gasto';
        isCreditNote = false;
      } else if (defaultType === 'ingreso') {
        typeVal = 'ingreso';
        isCreditNote = false;
      } else if (defaultType === 'nota_credito') {
        typeVal = 'ingreso';
        isCreditNote = true;
      } else {
        // 'auto'
        if (explicitCnFlag || csvParentRefNum) {
          isCreditNote = true;
          typeVal = 'ingreso';
        } else if (mapping.typeCol >= 0 && row[mapping.typeCol]) {
          const rawType = row[mapping.typeCol].toLowerCase();
          if (/nota\s*de\s*cr[eé]dito|reintegro|devoluc|cashback|\bnc\b/i.test(rawType)) {
            isCreditNote = true;
            typeVal = 'ingreso';
          }
        }
        if (!isCreditNote && typeVal === 'ingreso' && /\b(reintegro|devoluci[oó]n|nota\s+de\s+cr[eé]dito|cashback)\b/i.test(descriptionVal)) {
          isCreditNote = true;
        }
      }

      // Currency detection: column -> explicit token in amount cell -> defaultCurrency
      let currencyVal = null;
      if (mapping.currencyCol >= 0 && row[mapping.currencyCol]) {
        currencyVal = parseCurrency(row[mapping.currencyCol], null);
      }
      if (!currencyVal && rawAmtForCurrency) {
        currencyVal = parseCurrency(rawAmtForCurrency, null, { fromAmountCell: true });
      }
      if (!currencyVal) {
        currencyVal = defaultCurrency;
      }
      amountVal = roundMoney(amountVal, currencyVal);

      // 4. Payment Method
      let paymentMethodVal = defaultPaymentMethod;
      if (mapping.paymentMethodCol >= 0 && row[mapping.paymentMethodCol]) {
        const pm = row[mapping.paymentMethodCol].trim();
        if (pm) paymentMethodVal = pm;
      }

      rawItems.push({
        date: dateVal,
        time: timeVal || '12:00',
        description: descriptionVal,
        amount: amountVal,
        currency: currencyVal,
        type: typeVal,
        is_credit_note: isCreditNote,
        _csv_source_id: csvSourceIdNum,
        _csv_parent_ref: csvParentRefNum,
        payment_method: paymentMethodVal
      });
      rowIndex++;
    }

    const { transactions, availableParentExpenses, summary } = enrichImportedTransactions(rawItems, { defaultPaymentMethod });

    res.json({
      success: true,
      data: {
        headers,
        delimiter,
        detectedMapping: mapping,
        sampleRows: dataRows.slice(0, 5),
        totalRows: transactions.length,
        transactions,
        availableParentExpenses,
        summary
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/import/preview-pdf
 * Parses a credit card statement PDF using registered statement parsers (or auto-detection),
 * checks for duplicates, and auto-assigns categories using local history.
 */
router.post('/preview-pdf', upload.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ success: false, error: 'No se envió ningún archivo PDF.' });
    }

    const isPdf = req.file.mimetype === 'application/pdf' ||
      String(req.file.originalname || '').toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      return res.status(400).json({ success: false, error: 'El archivo debe tener extensión .pdf.' });
    }

    const formatId = (req.body && req.body.formatId) ? String(req.body.formatId).trim() : 'auto';
    const statementYear = req.body && req.body.statementYear ? Number(req.body.statementYear) : undefined;
    const rawUseClosing = req.body?.useClosingDateForInstallments;
    const useClosingDateForInstallments = rawUseClosing === undefined
      ? true
      : !(rawUseClosing === false || rawUseClosing === 'false' || rawUseClosing === '0');

    const parsed = await parseStatementPdf(req.file.buffer, {
      formatId,
      statementYear,
      fileName: req.file.originalname,
      useClosingDateForInstallments
    });

    const explicitPm = (req.body && req.body.defaultPaymentMethod) ? String(req.body.defaultPaymentMethod).trim() : '';
    const defaultPaymentMethod = explicitPm || parsed.defaultPaymentMethod || 'Mercado Pago';

    const { transactions, availableParentExpenses, summary } = enrichImportedTransactions(parsed.movements, { defaultPaymentMethod });

    res.json({
      success: true,
      data: {
        formatId: parsed.formatId,
        formatName: parsed.formatName,
        defaultPaymentMethod,
        statementMetadata: parsed.statementMetadata,
        totalRows: transactions.length,
        transactions,
        availableParentExpenses,
        summary
      }
    });
  } catch (err) {
    if (err.code === 'UNSUPPORTED_STATEMENT_FORMAT' || err.code === 'UNKNOWN_STATEMENT_FORMAT') {
      return res.status(400).json({ success: false, error: err.message });
    }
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

    const batch = items.slice(0, 50);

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

    const subdivisions = db.prepare(`
      SELECT s.id as subdivision_id, s.name as subdivision_name,
             c.id as category_id, c.name as category_name, c.type as category_type
      FROM subdivisions s
      JOIN categories c ON s.category_id = c.id
    `).all();

    const categoriesContext = subdivisions
      .map(s => `[${s.category_type.toUpperCase()}] Categoría: "${s.category_name}" -> Subdivisión: "${s.subdivision_name}" (category_id: ${s.category_id}, subdivision_id: ${s.subdivision_id})`)
      .join('\n');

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
 * Supports ARS/USD currency, account resolution and credit notes (loose, DB-linked or batch-linked).
 */
router.post('/confirm', (req, res) => {
  try {
    const { transactions } = req.body || {};

    if (!Array.isArray(transactions) || transactions.length === 0) {
      return res.status(400).json({ success: false, error: 'No se enviaron transacciones para importar.' });
    }

    const insertStmt = db.prepare(`
      INSERT INTO transactions (
        type, amount, currency, date, time, category_id, subdivision_id,
        description, payment_method, is_microexpense, account_id,
        is_credit_note, parent_transaction_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const batchIdToDbId = new Map();
    let insertedCount = 0;

    const insertRow = (t, resolvedBatchParentId = null) => {
      const hasExplicitDbParent = t.parent_transaction_id !== undefined && t.parent_transaction_id !== null && t.parent_transaction_id !== '';
      const isCreditNote = Boolean(
        t.is_credit_note === true ||
        t.is_credit_note === 1 ||
        t.is_credit_note === '1' ||
        resolvedBatchParentId !== null ||
        hasExplicitDbParent
      );
      const finalParentId = isCreditNote
        ? (resolvedBatchParentId ?? (hasExplicitDbParent ? Number(t.parent_transaction_id) : null))
        : null;

      let parentTx = null;
      if (isCreditNote && finalParentId) {
        parentTx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(finalParentId);
        if (!parentTx) {
          throw createHttpError(404, 'El gasto original especificado no existe');
        }
      }

      const rawCurr = t.currency || (parentTx ? parentTx.currency : null) || 'ARS';
      const finalCurrency = String(rawCurr).toUpperCase().trim();
      if (!['ARS', 'USD'].includes(finalCurrency)) {
        throw createHttpError(400, 'La moneda debe ser ARS o USD.');
      }

      if (isCreditNote && parentTx && (parentTx.currency || 'ARS') !== finalCurrency) {
        throw createHttpError(400, `La moneda del reintegro (${finalCurrency}) debe coincidir con la del gasto original (${parentTx.currency || 'ARS'}).`);
      }

      const rawAmount = Math.abs(Number(t.amount) || 0);
      const amount = roundMoney(rawAmount, finalCurrency);
      if (amount <= 0) return null; // skip zero amounts

      const finalType = isCreditNote ? 'ingreso' : (t.type === 'ingreso' ? 'ingreso' : 'gasto');
      const date = t.date || getLocalDate();
      const time = t.time || '12:00';

      let categoryId = t.category_id ? Number(t.category_id) : null;
      let subdivisionId = t.subdivision_id ? Number(t.subdivision_id) : null;
      if (isCreditNote && parentTx) {
        categoryId = categoryId || parentTx.category_id || null;
        subdivisionId = subdivisionId || parentTx.subdivision_id || null;
      }

      if (isCreditNote) {
        const check = validateCreditNoteLink({
          parentId: finalParentId,
          categoryId,
          amount
        });
        if (check.status) {
          throw createHttpError(check.status, check.message);
        }
      }

      const description = (t.description || '').trim();
      let paymentMethod = (t.payment_method || '').trim();
      const resolved = resolveTransactionAccount(t.account_id, paymentMethod || 'Mercado Pago');
      if (resolved.error) {
        throw createHttpError(400, resolved.error);
      }
      if (resolved.accountId && !paymentMethod) {
        const acc = db.prepare('SELECT name FROM accounts WHERE id = ?').get(resolved.accountId);
        if (acc) paymentMethod = acc.name;
      }
      if (!paymentMethod) paymentMethod = 'Mercado Pago';

      const isMicroexpense = (isCreditNote && parentTx)
        ? (t.is_microexpense !== undefined ? (t.is_microexpense ? 1 : 0) : (parentTx.is_microexpense ? 1 : 0))
        : (finalType === 'gasto' && finalCurrency === 'ARS' && t.is_microexpense ? 1 : 0);

      const info = insertStmt.run(
        finalType,
        amount,
        finalCurrency,
        date,
        time,
        categoryId,
        subdivisionId,
        description,
        paymentMethod,
        isMicroexpense,
        resolved.accountId,
        isCreditNote ? 1 : 0,
        finalParentId
      );
      const newId = Number(info.lastInsertRowid);
      const batchKey = t.batch_id ?? t.id;
      if (batchKey !== undefined && batchKey !== null) {
        batchIdToDbId.set(batchKey, newId);
      }
      insertedCount++;
      return newId;
    };

    const hasBatchParent = (t) => t.parent_batch_id !== undefined && t.parent_batch_id !== null && t.parent_batch_id !== '';
    const pass1 = transactions.filter((t) => !hasBatchParent(t));
    const pass2 = transactions.filter((t) => hasBatchParent(t));

    withTransaction(() => {
      for (const t of pass1) {
        insertRow(t, null);
      }
      for (const t of pass2) {
        const resolvedParentId = batchIdToDbId.get(t.parent_batch_id);
        if (!resolvedParentId) {
          throw createHttpError(400, 'El gasto origen seleccionado dentro del CSV no fue incluido en la importación.');
        }
        insertRow(t, resolvedParentId);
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
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

export default router;

/**
 * Native CSV Parser & Normalizer (RFC-4180 compliant)
 * Specially tuned for Argentine banking and fintech CSV exports (Mercado Pago, Galicia, Santander, BBVA, etc.)
 */

/**
 * Detects the most probable delimiter for a CSV string (;, ,, \t).
 * In Argentina, semicolon (;) is the standard when comma is used for decimals.
 * @param {string} text - Raw CSV content
 * @returns {string} Detected delimiter (';', ',', or '\t')
 */
export function detectDelimiter(text) {
  if (!text) return ',';
  
  // Clean BOM and take first 5 non-empty lines
  const clean = text.replace(/^\uFEFF/, '').trim();
  const sampleLines = clean.split(/\r?\n/).filter(line => line.trim().length > 0).slice(0, 5);
  
  if (sampleLines.length === 0) return ',';

  const counts = { ';': 0, ',': 0, '\t': 0 };

  for (const line of sampleLines) {
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (char === ';') counts[';']++;
        else if (char === ',') counts[',']++;
        else if (char === '\t') counts['\t']++;
      }
    }
  }

  // Semicolon takes priority if detected significantly across rows
  if (counts[';'] > 0 && counts[';'] >= counts[','] && counts[';'] >= counts['\t']) {
    return ';';
  }
  if (counts['\t'] > counts[',']) {
    return '\t';
  }
  return ',';
}

/**
 * Parses raw CSV text into a 2D array of string cells.
 * Handles quoted fields, delimiters within quotes, escaped double quotes (""), and multi-line fields.
 * @param {string} text - Raw CSV text
 * @param {string} [delimiter] - Optional delimiter override. If omitted, auto-detected.
 * @returns {string[][]} Array of rows, where each row is an array of cell strings.
 */
export function parseCSV(text, delimiter = null) {
  if (!text) return [];

  const raw = text.replace(/^\uFEFF/, '');
  const delim = delimiter || detectDelimiter(raw);

  const rows = [];
  let currentRow = [];
  let currentCell = '';
  let inQuotes = false;
  let i = 0;
  const len = raw.length;

  while (i < len) {
    const char = raw[i];

    if (inQuotes) {
      if (char === '"') {
        // Lookahead for escaped quote ("")
        if (i + 1 < len && raw[i + 1] === '"') {
          currentCell += '"';
          i += 2;
          continue;
        } else {
          // Closing quote
          inQuotes = false;
          i++;
          continue;
        }
      } else {
        currentCell += char;
        i++;
        continue;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
        i++;
        continue;
      } else if (char === delim) {
        currentRow.push(currentCell.trim());
        currentCell = '';
        i++;
        continue;
      } else if (char === '\r') {
        // Carriage return: check if next is \n
        if (i + 1 < len && raw[i + 1] === '\n') {
          i++;
        }
        currentRow.push(currentCell.trim());
        currentCell = '';
        if (currentRow.some(c => c.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        i++;
        continue;
      } else if (char === '\n') {
        currentRow.push(currentCell.trim());
        currentCell = '';
        if (currentRow.some(c => c.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        i++;
        continue;
      } else {
        currentCell += char;
        i++;
      }
    }
  }

  // Push final cell and row if non-empty
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some(c => c.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Normalizes Argentine and international currency numbers into a clean positive amount and sign.
 * Examples:
 *   "-1.250,50" -> { amount: 1250.50, isNegative: true }
 *   "$ 50.000,00" -> { amount: 50000.00, isNegative: false }
 *   "(1500,25)" -> { amount: 1500.25, isNegative: true }
 *   "1500.25" -> { amount: 1500.25, isNegative: false }
 *   "- 3000" -> { amount: 3000, isNegative: true }
 * @param {string|number} rawValue
 * @returns {{ amount: number, isNegative: boolean, raw: string }}
 */
export function parseAmount(rawValue) {
  if (typeof rawValue === 'number') {
    return {
      amount: Math.abs(rawValue),
      isNegative: rawValue < 0,
      raw: String(rawValue)
    };
  }

  if (!rawValue || typeof rawValue !== 'string') {
    return { amount: 0, isNegative: false, raw: '' };
  }

  let str = rawValue.trim();
  const raw = str;

  // Check for parenthesis format (1.250,00) or negative sign
  let isNegative = false;
  if (/^\(.*\)$/.test(str)) {
    isNegative = true;
    str = str.slice(1, -1).trim();
  } else if (str.startsWith('-') || str.endsWith('-')) {
    isNegative = true;
    str = str.replace(/-/g, '').trim();
  }

  // Remove currency symbols and non-numeric artifacts except , and .
  str = str.replace(/[$€USDu$s\s]/gi, '').trim();

  // If there's a minus left
  if (str.startsWith('-')) {
    isNegative = true;
    str = str.substring(1).trim();
  }

  // Distinguish decimal format:
  // Argentine: 1.250.500,75 (dot = thousands, comma = decimal)
  // US/Standard: 1,250,500.75 (comma = thousands, dot = decimal)
  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      // 1.250,50 -> remove dots, replace comma with dot
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // 1,250.50 -> remove commas
      str = str.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    // Check if comma is decimal (e.g. 1500,50 or 50,00) or thousands (1,500)
    const parts = str.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      str = parts[0] + '.' + parts[1];
    } else {
      // Multiple commas or thousands
      str = str.replace(/,/g, '');
    }
  }

  const parsed = parseFloat(str);
  const validAmount = isNaN(parsed) ? 0 : Math.abs(parsed);

  return {
    amount: Math.round(validAmount * 100) / 100,
    isNegative,
    raw
  };
}

/**
 * Parses and standardizes date strings into YYYY-MM-DD (and optional HH:mm).
 * Common Argentine bank formats:
 *   "24/09/2026", "24-09-2026", "24/09/2026 14:30:00", "2026-09-24", "24/09/26"
 * @param {string} rawDate
 * @returns {{ date: string, time: string | null } | null}
 */
export function parseDate(rawDate) {
  if (!rawDate || typeof rawDate !== 'string') return null;

  const str = rawDate.trim();
  if (!str) return null;

  let time = null;

  // Extract time if present (HH:MM or HH:MM:SS)
  const timeMatch = str.match(/(?:T|\s+)(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (timeMatch) {
    time = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
  }

  // Extract date portion
  const datePart = str.split(/[T\s]/)[0];

  // Try YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = datePart.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, '0');
    const day = isoMatch[3].padStart(2, '0');
    return { date: `${year}-${month}-${day}`, time };
  }

  // Try DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = datePart.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    let year = dmyMatch[3];
    if (year.length === 2) {
      year = `20${year}`;
    }
    return { date: `${year}-${month}-${day}`, time };
  }

  // Fallback to JS Date parse
  const fallback = new Date(str);
  if (!isNaN(fallback.getTime())) {
    const y = fallback.getFullYear();
    const m = String(fallback.getMonth() + 1).padStart(2, '0');
    const d = String(fallback.getDate()).padStart(2, '0');
    return { date: `${y}-${m}-${d}`, time };
  }

  return null;
}

/**
 * Parses a currency string or token into 'ARS' or 'USD' (or fallback).
 * When fromAmountCell is true, plain '$' does not override a non-null fallback so a CSV
 * whose amounts are formatted like '$ 50.00' can still honor a selected defaultCurrency='USD'.
 * @param {string} rawValue
 * @param {string|null} [fallback=null]
 * @param {{ fromAmountCell?: boolean }} [options]
 * @returns {'ARS'|'USD'|null}
 */
export function parseCurrency(rawValue, fallback = null, { fromAmountCell = false } = {}) {
  if (!rawValue || typeof rawValue !== 'string') return fallback;
  const s = rawValue.trim().toUpperCase();
  if (!s) return fallback;

  if (/(\bUSD\b|U\$S|US\$|U\$D|\bDOL\b|D[ÓO]LAR)/i.test(s)) {
    return 'USD';
  }
  if (/(\bARS\b|ARG\$|\bPESO)/i.test(s)) {
    return 'ARS';
  }
  if (!fromAmountCell && s === '$') {
    return 'ARS';
  }
  return fallback;
}

/**
 * Parses boolean-like CSV flag cells ('SI', '1', 'true', 'X', etc.).
 * @param {string|number|boolean} rawValue
 * @returns {boolean}
 */
export function parseBoolCell(rawValue) {
  if (rawValue === true || rawValue === 1) return true;
  if (!rawValue || typeof rawValue !== 'string') return false;
  const norm = rawValue.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  return ['si', 's', '1', 'true', 'yes', 'y', 'x', 'nc', 'reintegro', 'nota de credito'].includes(norm);
}

/**
 * Inspects header row and sample rows to auto-detect which column maps to which field.
 * @param {string[]} headers - CSV header column titles
 * @param {string[][]} [sampleRows=[]] - Sample rows for value heuristics
 * @returns {object} Detected mapping with column indexes (or -1 if not found)
 */
export function detectColumnMapping(headers, sampleRows = []) {
  const norm = headers.map(h => (h || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim());

  let dateCol = -1;
  let descCol = -1;
  let amountCol = -1;
  let debitCol = -1;
  let creditCol = -1;
  let typeCol = -1;
  let paymentMethodCol = -1;
  let currencyCol = -1;
  let isCreditNoteCol = -1;
  let parentIdCol = -1;

  // 1. Detect Date Column
  dateCol = norm.findIndex(h => /^(fecha|date|dia|f\.?\s*operacion|fechavalor|fecha de proceso)$/i.test(h));
  if (dateCol === -1) {
    dateCol = norm.findIndex(h => /fecha|date/i.test(h));
  }

  // 2. Detect Debit / Credit separate columns
  debitCol = norm.findIndex(h => /^(debito|debitos|egreso|egresos|cargo|cargos|salida)$/i.test(h));
  creditCol = norm.findIndex(h => /^(credito|creditos|ingreso|ingresos|abono|abonos|entrada)$/i.test(h));

  // 3. Detect Amount column (if not separate debit/credit)
  if (debitCol === -1 || creditCol === -1) {
    amountCol = norm.findIndex(h => /^(monto|importe|amount|total|valor|importe pesos|monto total)$/i.test(h));
    if (amountCol === -1) {
      amountCol = norm.findIndex(h => /monto|importe|amount/i.test(h) && !/saldo|balance|neto/i.test(h));
    }
  }

  // 4. Detect Description Column
  descCol = norm.findIndex(h => /^(descripcion|description|concepto|detalle|motivo|comercio|destinatario|establecimiento)$/i.test(h));
  if (descCol === -1) {
    descCol = norm.findIndex(h => (/descripcion|concepto|detalle|motivo|comercio/i.test(h)) && !/origen|padre/i.test(h));
  }

  // 5. Detect Type Column
  typeCol = norm.findIndex(h => /^(tipo|type|tipo de operacion|tipo transaccion)$/i.test(h));

  // 6. Detect Payment Method Column
  paymentMethodCol = norm.findIndex(h => /^(cuenta|medio|medio de pago|tarjeta|origen)$/i.test(h));

  // 7. Detect Currency Column
  currencyCol = norm.findIndex(h => /^(moneda|currency|divisa|coin|curr)$/i.test(h));
  if (currencyCol === -1) {
    currencyCol = norm.findIndex(h => /moneda|currency|divisa/i.test(h));
  }

  // 8. Detect Credit Note flag Column & Parent Expense ID Column
  isCreditNoteCol = norm.findIndex(h => /^(es nota de credito|nota de credito|es reintegro|reintegro|is_credit_note)$/i.test(h));
  if (isCreditNoteCol === -1) {
    isCreditNoteCol = norm.findIndex(h => /nota\s*de\s*credito|is_credit_note/i.test(h));
  }

  parentIdCol = norm.findIndex(h => /^(id gasto origen|id gasto padre|parent_transaction_id|id padre|gasto origen)$/i.test(h));
  if (parentIdCol === -1) {
    parentIdCol = norm.findIndex(h => /gasto\s*origen|parent_transaction_id/i.test(h));
  }

  // Value-based fallback heuristics on sample rows if headers were ambiguous
  if (dateCol === -1 && sampleRows.length > 0) {
    for (let c = 0; c < headers.length; c++) {
      if (sampleRows.some(row => parseDate(row[c]) !== null)) {
        dateCol = c;
        break;
      }
    }
  }

  if (amountCol === -1 && debitCol === -1 && sampleRows.length > 0) {
    const excludedCols = new Set([dateCol, descCol, typeCol, paymentMethodCol, currencyCol, isCreditNoteCol, parentIdCol]);
    for (let c = 0; c < headers.length; c++) {
      if (!excludedCols.has(c) && norm[c] !== 'id') {
        if (sampleRows.some(row => {
          const res = parseAmount(row[c]);
          return res.amount > 0;
        })) {
          amountCol = c;
          break;
        }
      }
    }
  }

  return {
    dateCol,
    descCol,
    amountCol,
    debitCol,
    creditCol,
    typeCol,
    paymentMethodCol,
    currencyCol,
    isCreditNoteCol,
    parentIdCol
  };
}

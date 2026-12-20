import { extractPdfDocument } from './pdfReader.js';
import { mercadoPagoCardParser } from './mercadoPagoCard.js';

/**
 * Registry of supported PDF statement parsers.
 * To add a new bank or credit card statement format, implement `{ id, name, description, defaultPaymentMethod, detect(doc), parse(doc, options) }`
 * and register it in this array.
 */
export const STATEMENT_PARSERS = [
  mercadoPagoCardParser
];

export function listStatementFormats() {
  return STATEMENT_PARSERS.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    defaultPaymentMethod: p.defaultPaymentMethod || null
  }));
}

export function getStatementParser(formatId) {
  if (!formatId || formatId === 'auto') return null;
  return STATEMENT_PARSERS.find((p) => p.id === formatId) || null;
}

/**
 * Detects the best matching parser for a parsed PDF document.
 * @param {object} doc
 * @returns {{ parser: object, confidence: number } | null}
 */
export function detectStatementParser(doc) {
  let best = null;
  for (const parser of STATEMENT_PARSERS) {
    const score = typeof parser.detect === 'function' ? parser.detect(doc) : 0;
    if (score >= 0.5 && (!best || score > best.confidence)) {
      best = { parser, confidence: score };
    }
  }
  return best;
}

/**
 * Parses a PDF statement buffer using an explicit formatId or auto-detection.
 * @param {Buffer|Uint8Array} pdfBuffer
 * @param {object} [options]
 */
export async function parseStatementPdf(pdfBuffer, options = {}) {
  const { formatId = 'auto' } = options;
  const doc = await extractPdfDocument(pdfBuffer);

  let parser = null;
  if (!formatId || formatId === 'auto') {
    const detected = detectStatementParser(doc);
    if (!detected) {
      const supported = STATEMENT_PARSERS.map((p) => p.name).join(', ');
      const err = new Error(`No se pudo reconocer automáticamente el formato del PDF. Formatos disponibles: ${supported}.`);
      err.code = 'UNSUPPORTED_STATEMENT_FORMAT';
      throw err;
    }
    parser = detected.parser;
  } else {
    parser = getStatementParser(formatId);
    if (!parser) {
      const err = new Error(`Formato de resumen "${formatId}" no soportado.`);
      err.code = 'UNKNOWN_STATEMENT_FORMAT';
      throw err;
    }
  }

  return parser.parse(doc, options);
}

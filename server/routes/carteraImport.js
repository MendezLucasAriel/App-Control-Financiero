import { Router } from 'express';
import { cleanText } from '../utils/validation.js';
import { legacyTradesExist } from '../services/carteraQueries.js';
import {
  classifyIbkrFile,
  confirmIbkrImport,
  listImportBatches,
  undoImportBatch
} from '../services/carteraImport.js';
import { InsufficientQuantityError } from '../services/positions.js';

const router = Router();
const MAX_CSV_SIZE = 10 * 1024 * 1024; // 10 MB

const LEGACY_TRADES_ERROR = 'Existen operaciones previas sin migrar a Cartera';

/**
 * POST /api/cartera/import/ibkr/preview
 * Analyzes and classifies an IBKR CSV export into new, duplicate, unmapped, and invalid rows.
 */
router.post('/ibkr/preview', (req, res) => {
  try {
    const { csv_text, account_map } = req.body || {};

    if (typeof csv_text !== 'string' || !csv_text.trim() || csv_text.length > MAX_CSV_SIZE) {
      return res.status(400).json({
        success: false,
        error: 'El texto CSV es obligatorio, debe ser una cadena de texto no vacía y de máximo 10 MB.'
      });
    }

    if (account_map != null && (typeof account_map !== 'object' || Array.isArray(account_map))) {
      return res.status(400).json({
        success: false,
        error: 'El mapeo de cuentas debe ser un objeto.'
      });
    }

    const result = classifyIbkrFile(csv_text, account_map || {});
    if (!result.success) {
      return res.status(400).json({
        success: false,
        error: result.error || 'Error al procesar el archivo CSV de IBKR'
      });
    }

    return res.status(200).json({
      success: true,
      data: result
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/cartera/import/ibkr/confirm
 * Commits the import batch and inserts trades and ledger movements atomically.
 */
router.post('/ibkr/confirm', (req, res) => {
  try {
    if (legacyTradesExist()) {
      return res.status(409).json({
        success: false,
        error: LEGACY_TRADES_ERROR
      });
    }

    const { csv_text, file_name, account_map, asset_overrides } = req.body || {};

    if (typeof csv_text !== 'string' || !csv_text.trim() || csv_text.length > MAX_CSV_SIZE) {
      return res.status(400).json({
        success: false,
        error: 'El texto CSV es obligatorio, debe ser una cadena de texto no vacía y de máximo 10 MB.'
      });
    }

    if (!account_map || typeof account_map !== 'object' || Array.isArray(account_map)) {
      return res.status(400).json({
        success: false,
        error: 'El mapeo de cuentas es obligatorio y debe ser un objeto.'
      });
    }

    const cleanedFileName = cleanText(file_name) || 'ibkr_import.csv';

    try {
      const result = confirmIbkrImport(csv_text, cleanedFileName, account_map, {
        assetOverrides: asset_overrides && typeof asset_overrides === 'object' && !Array.isArray(asset_overrides)
          ? asset_overrides
          : null
      });
      return res.status(201).json({
        success: true,
        data: result
      });
    } catch (err) {
      if (err instanceof InsufficientQuantityError || err.code === 'INSUFFICIENT_QUANTITY') {
        return res.status(400).json({
          success: false,
          error: err.message,
          code: 'INSUFFICIENT_QUANTITY'
        });
      }
      if (['MISSING_ACCOUNT_MAPPING', 'INVALID_ACCOUNT', 'INVALID_FILE', 'NO_NEW_TRADES', 'INVALID_ID'].includes(err.code)) {
        return res.status(400).json({
          success: false,
          error: err.message
        });
      }
      throw err;
    }
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/cartera/import/batches
 * Returns the 20 most recent import batches.
 */
router.get('/batches', (req, res) => {
  try {
    const batches = listImportBatches();
    return res.status(200).json({
      success: true,
      data: batches
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/cartera/import/batches/:id
 * Reverts an import batch, deleting its trades, ledger movements, and validating positions.
 */
router.delete('/batches/:id', (req, res) => {
  try {
    if (legacyTradesExist()) {
      return res.status(409).json({
        success: false,
        error: LEGACY_TRADES_ERROR
      });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        error: 'ID de lote inválido'
      });
    }

    try {
      const result = undoImportBatch(id);
      return res.status(200).json({
        success: true,
        data: result
      });
    } catch (err) {
      if (err.code === 'NOT_FOUND') {
        return res.status(404).json({
          success: false,
          error: 'Lote de importación no encontrado'
        });
      }
      if (err instanceof InsufficientQuantityError || err.code === 'INSUFFICIENT_QUANTITY') {
        return res.status(400).json({
          success: false,
          error: err.message || 'No se puede deshacer el lote porque dejaría posiciones en descubierto.',
          code: 'INSUFFICIENT_QUANTITY'
        });
      }
      if (err.code === 'INVALID_ID') {
        return res.status(400).json({
          success: false,
          error: err.message
        });
      }
      throw err;
    }
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

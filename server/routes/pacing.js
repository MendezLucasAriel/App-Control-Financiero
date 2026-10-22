import { Router } from 'express';
import { db } from '../db.js';
import { calculatePacing } from '../services/pacingService.js';

const router = Router();

/**
 * GET /
 * Expense pacing and month-end projection engine.
 */
router.get('/', (req, res) => {
  try {
    const currency = req.query.currency ? String(req.query.currency).trim().toUpperCase() : 'ARS';
    if (currency !== 'ARS' && currency !== 'USD') {
      return res.status(400).json({ success: false, error: 'Moneda no soportada' });
    }

    const data = calculatePacing(db, {
      month: req.query.month,
      currency
    });

    res.json({
      success: true,
      data
    });
  } catch (err) {
    if (err.message === 'Moneda no soportada') {
      return res.status(400).json({ success: false, error: err.message });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

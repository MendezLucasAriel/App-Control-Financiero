import { Router } from 'express';
import { db } from '../db.js';

const router = Router();

// GET /api/settings
router.get('/', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM settings').all();
    const settings = {};
    for (const r of rows) {
      settings[r.key] = r.value;
    }
    // Mask API key for security if present
    const hasApiKey = Boolean(settings.gemini_api_key && settings.gemini_api_key.trim().length > 5);
    res.json({
      success: true,
      data: {
        ...settings,
        has_gemini_api_key: hasApiKey,
        gemini_api_key: hasApiKey ? '••••••••••••' + settings.gemini_api_key.slice(-4) : ''
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/settings
router.post('/', (req, res) => {
  try {
    const updates = req.body;
    const stmt = db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);

    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined) {
        // If user submitted masked key, don't overwrite real key
        if (key === 'gemini_api_key' && value.startsWith('••••••••••••')) {
          continue;
        }
        stmt.run(key, String(value));
      }
    }

    res.json({ success: true, message: 'Configuración guardada exitosamente.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/settings/backup (Export full database as JSON)
router.get('/backup', (req, res) => {
  try {
    const categories = db.prepare('SELECT * FROM categories').all();
    const subdivisions = db.prepare('SELECT * FROM subdivisions').all();
    const fixed_expenses = db.prepare('SELECT * FROM fixed_expenses').all();
    const fixed_expense_versions = db.prepare('SELECT * FROM fixed_expense_versions').all();
    const fixed_expense_payments = db.prepare('SELECT * FROM fixed_expense_payments').all();
    const transactions = db.prepare('SELECT * FROM transactions').all();
    const settings = db.prepare('SELECT * FROM settings').all();

    const backupData = {
      version: '1.0',
      exported_at: new Date().toISOString(),
      categories,
      subdivisions,
      fixed_expenses,
      fixed_expense_versions,
      fixed_expense_payments,
      transactions,
      settings
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="finanzas_backup_${new Date().toISOString().slice(0,10)}.json"`);
    res.send(JSON.stringify(backupData, null, 2));
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

import { Router } from 'express';
import { db } from '../db.js';

const router = Router();

// GET /api/transactions with filtering
router.get('/', (req, res) => {
  try {
    const { month, type, category_id, subdivision_id, is_microexpense, search, limit = 200, offset = 0 } = req.query;

    let query = `
      SELECT t.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      WHERE 1=1
    `;
    const params = [];

    if (month) {
      query += ` AND strftime('%Y-%m', t.date) = ?`;
      params.push(month);
    }
    if (type) {
      query += ` AND t.type = ?`;
      params.push(type);
    }
    if (category_id) {
      query += ` AND t.category_id = ?`;
      params.push(Number(category_id));
    }
    if (subdivision_id) {
      query += ` AND t.subdivision_id = ?`;
      params.push(Number(subdivision_id));
    }
    if (is_microexpense !== undefined) {
      query += ` AND t.is_microexpense = ?`;
      params.push(is_microexpense === 'true' || is_microexpense === '1' ? 1 : 0);
    }
    if (search) {
      query += ` AND (t.description LIKE ? OR t.payment_method LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`);
    }

    query += ` ORDER BY t.date DESC, t.id DESC LIMIT ? OFFSET ?`;
    params.push(Number(limit), Number(offset));

    const rows = db.prepare(query).all(...params);
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/transactions
router.post('/', (req, res) => {
  try {
    const {
      type,
      amount,
      date,
      time,
      category_id,
      subdivision_id,
      description,
      payment_method,
      is_microexpense,
      fixed_expense_id,
      receipt_url,
      extracted_data_json
    } = req.body;

    if (!type || amount === undefined || !date) {
      return res.status(400).json({ success: false, message: 'type, amount y date son requeridos.' });
    }

    const stmt = db.prepare(`
      INSERT INTO transactions (
        type, amount, date, time, category_id, subdivision_id,
        description, payment_method, is_microexpense, fixed_expense_id,
        receipt_url, extracted_data_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const info = stmt.run(
      type,
      Number(amount),
      date,
      time || null,
      category_id || null,
      subdivision_id || null,
      description ? description.trim() : '',
      payment_method || 'Mercado Pago',
      is_microexpense ? 1 : 0,
      fixed_expense_id || null,
      receipt_url || null,
      extracted_data_json ? (typeof extracted_data_json === 'string' ? extracted_data_json : JSON.stringify(extracted_data_json)) : null
    );

    const created = db.prepare(`
      SELECT t.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      WHERE t.id = ?
    `).get(info.lastInsertRowid);

    res.json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/transactions/:id
router.put('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const {
      type,
      amount,
      date,
      time,
      category_id,
      subdivision_id,
      description,
      payment_method,
      is_microexpense,
      receipt_url
    } = req.body;

    db.prepare(`
      UPDATE transactions
      SET type = COALESCE(?, type),
          amount = COALESCE(?, amount),
          date = COALESCE(?, date),
          time = COALESCE(?, time),
          category_id = COALESCE(?, category_id),
          subdivision_id = COALESCE(?, subdivision_id),
          description = COALESCE(?, description),
          payment_method = COALESCE(?, payment_method),
          is_microexpense = COALESCE(?, is_microexpense),
          receipt_url = COALESCE(?, receipt_url)
      WHERE id = ?
    `).run(
      type,
      amount !== undefined ? Number(amount) : null,
      date,
      time,
      category_id,
      subdivision_id,
      description,
      payment_method,
      is_microexpense !== undefined ? (is_microexpense ? 1 : 0) : null,
      receipt_url,
      id
    );

    const updated = db.prepare(`
      SELECT t.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      WHERE t.id = ?
    `).get(id);

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/transactions/:id
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;

    // Check if this transaction was linked to fixed_expense_payments
    db.prepare(`
      UPDATE fixed_expense_payments
      SET status = 'pending', paid_at = NULL, transaction_id = NULL
      WHERE transaction_id = ?
    `).run(id);

    db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
    res.json({ success: true, message: 'Transacción eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

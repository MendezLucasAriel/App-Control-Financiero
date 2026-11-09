import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { checkAndApplyReserveInvasion } from '../services/savingsGoalsService.js';
import { resolveTransactionAccount } from '../utils/paymentMethods.js';
import { roundMoney } from '../utils/decimal.js';

const router = Router();

// GET /api/transactions with filtering
router.get('/', (req, res) => {
  try {
    const { month, type, category_id, subdivision_id, is_microexpense, search, account_id, currency, limit = 200, offset = 0 } = req.query;

    let query = `
      SELECT t.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name,
             a.name as account_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      LEFT JOIN accounts a ON t.account_id = a.id
      WHERE 1=1
    `;
    const params = [];

    if (currency) {
      query += ` AND COALESCE(t.currency, 'ARS') = ?`;
      params.push(currency.toUpperCase().trim());
    }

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
    if (account_id) {
      query += ` AND t.account_id = ?`;
      params.push(Number(account_id));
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
      currency,
      date,
      time,
      category_id,
      subdivision_id,
      description,
      payment_method,
      is_microexpense,
      fixed_expense_id,
      receipt_url,
      extracted_data_json,
      account_id,
      allow_goal_deduction,
      goal_deductions
    } = req.body;

    if (!type || amount === undefined || !date) {
      return res.status(400).json({ success: false, message: 'type, amount y date son requeridos.' });
    }

    const finalCurrency = currency ? String(currency).toUpperCase().trim() : 'ARS';
    if (!['ARS', 'USD'].includes(finalCurrency)) {
      return res.status(400).json({ success: false, message: 'La moneda debe ser ARS o USD.' });
    }

    const resolved = resolveTransactionAccount(account_id, payment_method);
    if (resolved.error) {
      return res.status(400).json({ success: false, message: resolved.error });
    }

    let finalPaymentMethod = payment_method ? String(payment_method).trim() : '';
    if (resolved.accountId && !finalPaymentMethod) {
      const acc = db.prepare('SELECT name FROM accounts WHERE id = ?').get(resolved.accountId);
      if (acc) finalPaymentMethod = acc.name;
    }
    if (!finalPaymentMethod) {
      finalPaymentMethod = 'Mercado Pago';
    }

    const finalAmount = roundMoney(Number(amount), finalCurrency);

    let invasionCheck = { invaded: false, warnings: [] };
    if (type === 'gasto' && resolved.accountId) {
      invasionCheck = checkAndApplyReserveInvasion({
        account_id: resolved.accountId,
        currency: finalCurrency,
        amount_needed: finalAmount,
        allow_goal_deduction: false,
        date
      });

      if (invasionCheck.requires_confirmation && !allow_goal_deduction) {
        return res.status(409).json({
          success: false,
          code: 'GOAL_RESERVE_INVASION',
          message: `El gasto de ${finalAmount} ${finalCurrency} invade ${invasionCheck.invasion_amount} ${finalCurrency} reservados en objetivos de ahorro. Confirmá para deducir automáticamente de tus metas o ajustá el monto.`,
          error: `El gasto de ${finalAmount} ${finalCurrency} invade ${invasionCheck.invasion_amount} ${finalCurrency} reservados en objetivos de ahorro.`,
          ...invasionCheck
        });
      }
    }

    let invasionResult = { invaded: false, warnings: [] };
    const txId = withTransaction(() => {
      const stmt = db.prepare(`
        INSERT INTO transactions (
          type, amount, currency, date, time, category_id, subdivision_id,
          description, payment_method, is_microexpense, fixed_expense_id,
          receipt_url, extracted_data_json, account_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const info = stmt.run(
        type,
        finalAmount,
        finalCurrency,
        date,
        time || null,
        category_id || null,
        subdivision_id || null,
        description ? description.trim() : '',
        finalPaymentMethod,
        is_microexpense ? 1 : 0,
        fixed_expense_id || null,
        receipt_url || null,
        extracted_data_json ? (typeof extracted_data_json === 'string' ? extracted_data_json : JSON.stringify(extracted_data_json)) : null,
        resolved.accountId
      );
      const id = Number(info.lastInsertRowid);

      if (type === 'gasto' && resolved.accountId && allow_goal_deduction && invasionCheck.invaded) {
        invasionResult = checkAndApplyReserveInvasion({
          account_id: resolved.accountId,
          currency: finalCurrency,
          amount_needed: finalAmount,
          allow_goal_deduction: true,
          goal_deductions,
          date,
          invasion_amount: invasionCheck.invasion_amount,
          ref_info: { transaction_id: id, notes: `Deducción por gasto: ${description ? description.trim() : 'transacción'}` }
        });
      }

      return id;
    });

    const created = db.prepare(`
      SELECT t.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name,
             a.name as account_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      LEFT JOIN accounts a ON t.account_id = a.id
      WHERE t.id = ?
    `).get(txId);

    const response = { success: true, data: created };
    if (invasionResult.warnings && invasionResult.warnings.length > 0) {
      response.warnings = invasionResult.warnings;
    }
    if (invasionResult.deductions) {
      response.goal_deductions = invasionResult.deductions;
    }

    res.json(response);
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
      currency,
      date,
      time,
      category_id,
      subdivision_id,
      description,
      payment_method,
      is_microexpense,
      receipt_url
    } = req.body;

    let finalCurrency = undefined;
    if (currency !== undefined) {
      finalCurrency = String(currency).toUpperCase().trim();
      if (!['ARS', 'USD'].includes(finalCurrency)) {
        return res.status(400).json({ success: false, message: 'La moneda debe ser ARS o USD.' });
      }
    }

    const existingTx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    if (!existingTx) {
      return res.status(404).json({ success: false, message: 'Transacción no encontrada.' });
    }

    const currForAmount = finalCurrency || existingTx.currency || 'ARS';
    const roundedAmount = amount !== undefined ? roundMoney(Number(amount), currForAmount) : null;

    db.prepare(`
      UPDATE transactions
      SET type = COALESCE(?, type),
          amount = COALESCE(?, amount),
          currency = COALESCE(?, currency),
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
      type ?? null,
      roundedAmount,
      finalCurrency ?? null,
      date ?? null,
      time ?? null,
      category_id ?? null,
      subdivision_id ?? null,
      description ?? null,
      payment_method ?? null,
      is_microexpense !== undefined ? (is_microexpense ? 1 : 0) : null,
      receipt_url ?? null,
      id
    );

    if (Object.prototype.hasOwnProperty.call(req.body, 'account_id')) {
      const accIdInput = req.body.account_id;
      if (accIdInput === null || accIdInput === '') {
        db.prepare('UPDATE transactions SET account_id = NULL WHERE id = ?').run(id);
      } else {
        const resolved = resolveTransactionAccount(accIdInput);
        if (resolved.error) {
          return res.status(400).json({ success: false, message: resolved.error });
        }
        db.prepare('UPDATE transactions SET account_id = ? WHERE id = ?').run(resolved.accountId, id);
      }
    }

    const updated = db.prepare(`
      SELECT t.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name,
             a.name as account_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      LEFT JOIN accounts a ON t.account_id = a.id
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

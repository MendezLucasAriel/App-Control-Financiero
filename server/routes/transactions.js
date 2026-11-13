import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { checkAndApplyReserveInvasion } from '../services/savingsGoalsService.js';
import { resolveTransactionAccount } from '../utils/paymentMethods.js';
import { roundMoney } from '../utils/decimal.js';

const router = Router();

const TX_SELECT_SQL = `
  SELECT t.*,
         c.name as category_name, c.color as category_color, c.icon as category_icon,
         s.name as subdivision_name,
         a.name as account_name,
         pt.description as parent_description,
         pt.date as parent_date,
         pt.amount as parent_amount
  FROM transactions t
  LEFT JOIN categories c ON t.category_id = c.id
  LEFT JOIN subdivisions s ON t.subdivision_id = s.id
  LEFT JOIN accounts a ON t.account_id = a.id
  LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
`;

function parseBoolFlag(val) {
  return val === true || val === 1 || val === '1' || val === 'true';
}

function validateCreditNoteLink({ parentId, categoryId, amount, excludeTxId = null }) {
  if (parentId) {
    if (excludeTxId && Number(parentId) === Number(excludeTxId)) {
      return { status: 400, message: 'Solo se puede asociar una nota de crédito a un gasto original' };
    }
    const parentTx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(parentId));
    if (!parentTx) {
      return { status: 404, message: 'El gasto original especificado no existe' };
    }
    if (parentTx.type !== 'gasto' || parentTx.is_credit_note) {
      return { status: 400, message: 'Solo se puede asociar una nota de crédito a un gasto original' };
    }
    const existingSumRow = excludeTxId
      ? db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE parent_transaction_id = ? AND is_credit_note = 1 AND id <> ?').get(parentTx.id, Number(excludeTxId))
      : db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE parent_transaction_id = ? AND is_credit_note = 1').get(parentTx.id);
    const alreadyReimbursed = Number(existingSumRow?.total || 0);
    if (alreadyReimbursed + Number(amount) > Number(parentTx.amount) + 0.01) {
      return { status: 400, message: 'El total de reintegros supera el monto del gasto original' };
    }
    return { parentTx };
  }

  if (!categoryId) {
    return { status: 400, message: 'Una nota de crédito debe asociarse a un gasto o a una categoría de gasto' };
  }
  const catRow = db.prepare('SELECT id, type FROM categories WHERE id = ?').get(Number(categoryId));
  if (!catRow || catRow.type !== 'gasto') {
    return { status: 400, message: 'Una nota de crédito debe asociarse a un gasto o a una categoría de gasto' };
  }
  return { parentTx: null };
}

// GET /api/transactions with filtering
router.get('/', (req, res) => {
  try {
    const {
      month, type, category_id, subdivision_id, is_microexpense,
      search, account_id, currency, is_credit_note, parent_transaction_id,
      limit = 200, offset = 0
    } = req.query;

    let query = `${TX_SELECT_SQL} WHERE 1=1`;
    const params = [];

    if (currency) {
      query += ` AND COALESCE(t.currency, 'ARS') = ?`;
      params.push(currency.toUpperCase().trim());
    }

    if (month) {
      query += ` AND strftime('%Y-%m', t.date) = ?`;
      params.push(month);
    }
    if (type === 'nota_credito') {
      query += ` AND COALESCE(t.is_credit_note, 0) = 1`;
    } else if (type) {
      query += ` AND t.type = ?`;
      params.push(type);
    }
    if (is_credit_note !== undefined && is_credit_note !== '') {
      query += ` AND COALESCE(t.is_credit_note, 0) = ?`;
      params.push(is_credit_note === 'true' || is_credit_note === '1' ? 1 : 0);
    }
    if (parent_transaction_id) {
      query += ` AND t.parent_transaction_id = ?`;
      params.push(Number(parent_transaction_id));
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

    // Enrich expense rows with their child credit notes (across all months)
    const expenseIds = rows
      .filter((r) => r.type === 'gasto' && !r.is_credit_note)
      .map((r) => r.id);

    if (expenseIds.length > 0) {
      const placeholders = expenseIds.map(() => '?').join(', ');
      const childNotes = db.prepare(`
        SELECT cn.id, cn.date, cn.time, cn.amount, COALESCE(cn.currency, 'ARS') as currency,
               cn.description, cn.payment_method, cn.account_id, a.name as account_name,
               cn.parent_transaction_id
        FROM transactions cn
        LEFT JOIN accounts a ON cn.account_id = a.id
        WHERE cn.is_credit_note = 1 AND cn.parent_transaction_id IN (${placeholders})
        ORDER BY cn.date ASC, cn.id ASC
      `).all(...expenseIds);

      const notesByParent = new Map();
      for (const note of childNotes) {
        if (!notesByParent.has(note.parent_transaction_id)) {
          notesByParent.set(note.parent_transaction_id, []);
        }
        notesByParent.get(note.parent_transaction_id).push(note);
      }

      for (const row of rows) {
        if (row.type === 'gasto' && !row.is_credit_note) {
          const notes = notesByParent.get(row.id) || [];
          const rawSum = notes.reduce((acc, n) => acc + (Number(n.amount) || 0), 0);
          const curr = row.currency || 'ARS';
          const reimbursedAmount = roundMoney(rawSum, curr);
          const netAmount = Math.max(0, roundMoney(Number(row.amount) - reimbursedAmount, curr));
          row.credit_notes = notes;
          row.reimbursed_amount = reimbursedAmount;
          row.net_amount = netAmount;
        }
      }
    }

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
      goal_deductions,
      is_credit_note,
      parent_transaction_id
    } = req.body;

    const hasParentId = parent_transaction_id !== undefined && parent_transaction_id !== null && parent_transaction_id !== '';
    const isCreditNote = parseBoolFlag(is_credit_note) || hasParentId;

    if ((!type && !isCreditNote) || amount === undefined || !date) {
      return res.status(400).json({ success: false, message: 'type, amount y date son requeridos.' });
    }

    const finalType = isCreditNote ? 'ingreso' : type;
    const finalIsCreditNote = isCreditNote ? 1 : 0;
    const finalParentId = isCreditNote && hasParentId ? Number(parent_transaction_id) : null;

    // Fetch parent first if needed to inherit currency/category/subdivision/microexpense
    let parentTx = null;
    if (isCreditNote && finalParentId) {
      parentTx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(finalParentId);
      if (!parentTx) {
        return res.status(404).json({
          success: false,
          message: 'El gasto original especificado no existe',
          error: 'El gasto original especificado no existe'
        });
      }
    }

    const rawCurrency = currency || (parentTx ? parentTx.currency : null);
    const finalCurrency = rawCurrency ? String(rawCurrency).toUpperCase().trim() : 'ARS';
    if (!['ARS', 'USD'].includes(finalCurrency)) {
      return res.status(400).json({ success: false, message: 'La moneda debe ser ARS o USD.' });
    }

    const finalAmount = roundMoney(Number(amount), finalCurrency);
    if (!Number.isFinite(finalAmount) || (isCreditNote && finalAmount <= 0)) {
      return res.status(400).json({
        success: false,
        message: 'El monto debe ser mayor a 0.',
        error: 'El monto debe ser mayor a 0.'
      });
    }

    let finalCategoryId = category_id || (parentTx ? parentTx.category_id : null);
    let finalSubdivisionId = subdivision_id || (parentTx && !category_id ? parentTx.subdivision_id : (subdivision_id ?? (parentTx ? parentTx.subdivision_id : null)));
    if (isCreditNote && parentTx) {
      finalCategoryId = category_id || parentTx.category_id;
      finalSubdivisionId = subdivision_id || parentTx.subdivision_id;
    }
    const finalIsMicroexpense = isCreditNote && parentTx
      ? (is_microexpense !== undefined ? (is_microexpense ? 1 : 0) : (parentTx.is_microexpense ? 1 : 0))
      : (is_microexpense ? 1 : 0);

    if (isCreditNote) {
      const check = validateCreditNoteLink({
        parentId: finalParentId,
        categoryId: finalCategoryId,
        amount: finalAmount
      });
      if (check.status) {
        return res.status(check.status).json({
          success: false,
          message: check.message,
          error: check.message
        });
      }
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

    let invasionCheck = { invaded: false, warnings: [] };
    if (finalType === 'gasto' && resolved.accountId) {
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
          receipt_url, extracted_data_json, account_id,
          is_credit_note, parent_transaction_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const info = stmt.run(
        finalType,
        finalAmount,
        finalCurrency,
        date,
        time || null,
        finalCategoryId || null,
        finalSubdivisionId || null,
        description ? description.trim() : '',
        finalPaymentMethod,
        finalIsMicroexpense,
        fixed_expense_id || null,
        receipt_url || null,
        extracted_data_json ? (typeof extracted_data_json === 'string' ? extracted_data_json : JSON.stringify(extracted_data_json)) : null,
        resolved.accountId,
        finalIsCreditNote,
        finalParentId
      );
      const id = Number(info.lastInsertRowid);

      if (finalType === 'gasto' && resolved.accountId && allow_goal_deduction && invasionCheck.invaded) {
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

    const created = db.prepare(`${TX_SELECT_SQL} WHERE t.id = ?`).get(txId);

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
      receipt_url,
      is_credit_note,
      parent_transaction_id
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

    const hasExplicitParent = Object.prototype.hasOwnProperty.call(req.body, 'parent_transaction_id');
    const hasExplicitCreditNote = Object.prototype.hasOwnProperty.call(req.body, 'is_credit_note');

    let effectiveIsCreditNote = Boolean(existingTx.is_credit_note);
    if (hasExplicitCreditNote) {
      effectiveIsCreditNote = parseBoolFlag(is_credit_note);
    } else if (hasExplicitParent && parent_transaction_id !== null && parent_transaction_id !== '') {
      effectiveIsCreditNote = true;
    }

    let effectiveParentId = existingTx.parent_transaction_id;
    if (!effectiveIsCreditNote) {
      effectiveParentId = null;
    } else if (hasExplicitParent) {
      effectiveParentId = (parent_transaction_id !== null && parent_transaction_id !== '') ? Number(parent_transaction_id) : null;
    }

    let nextType = type ?? null;
    let nextCategoryId = category_id ?? null;
    let nextSubdivisionId = subdivision_id ?? null;
    let nextIsMicroexpense = is_microexpense !== undefined ? (is_microexpense ? 1 : 0) : null;

    // Guard parent expenses that already have linked credit notes
    const childStats = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as reimbursed, COUNT(*) as cnt
      FROM transactions
      WHERE parent_transaction_id = ? AND is_credit_note = 1
    `).get(id);
    if (childStats && childStats.cnt > 0) {
      if (effectiveIsCreditNote || (nextType && nextType !== 'gasto')) {
        return res.status(400).json({
          success: false,
          message: 'No se puede cambiar el tipo de un gasto que tiene reintegros asociados.',
          error: 'No se puede cambiar el tipo de un gasto que tiene reintegros asociados.'
        });
      }
      if (roundedAmount !== null && roundedAmount + 0.01 < Number(childStats.reimbursed || 0)) {
        return res.status(400).json({
          success: false,
          message: 'El monto del gasto no puede ser menor al total ya reintegrado.',
          error: 'El monto del gasto no puede ser menor al total ya reintegrado.'
        });
      }
    }

    if (effectiveIsCreditNote) {
      nextType = 'ingreso';
      const effectiveAmount = roundedAmount !== null ? roundedAmount : Number(existingTx.amount);
      if (!Number.isFinite(effectiveAmount) || effectiveAmount <= 0) {
        return res.status(400).json({ success: false, message: 'El monto debe ser mayor a 0.', error: 'El monto debe ser mayor a 0.' });
      }

      let checkCategoryId = category_id !== undefined ? (category_id || null) : existingTx.category_id;
      const check = validateCreditNoteLink({
        parentId: effectiveParentId,
        categoryId: checkCategoryId,
        amount: effectiveAmount,
        excludeTxId: id
      });
      if (check.status) {
        return res.status(check.status).json({
          success: false,
          message: check.message,
          error: check.message
        });
      }
      if (check.parentTx) {
        if (!category_id && !existingTx.category_id) nextCategoryId = check.parentTx.category_id;
        if (!subdivision_id && !existingTx.subdivision_id) nextSubdivisionId = check.parentTx.subdivision_id;
      }
    }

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
          receipt_url = COALESCE(?, receipt_url),
          is_credit_note = ?,
          parent_transaction_id = ?
      WHERE id = ?
    `).run(
      nextType,
      roundedAmount,
      finalCurrency ?? null,
      date ?? null,
      time ?? null,
      nextCategoryId,
      nextSubdivisionId,
      description ?? null,
      payment_method ?? null,
      nextIsMicroexpense,
      receipt_url ?? null,
      effectiveIsCreditNote ? 1 : 0,
      effectiveParentId,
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

    const updated = db.prepare(`${TX_SELECT_SQL} WHERE t.id = ?`).get(id);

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

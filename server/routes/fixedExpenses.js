import { Router } from 'express';
import { db } from '../db.js';
import { getPreviousMonth, getMonthDifference, getLocalDate, getLocalTime } from '../utils/dates.js';
import { resolveTransactionAccount } from '../utils/paymentMethods.js';

const router = Router();

// GET /api/fixed-expenses?month=YYYY-MM
router.get('/', (req, res) => {
  try {
    const currentMonth = req.query.month || new Date().toISOString().slice(0, 7);

    const todayDate = new Date().toISOString().slice(0, 10);
    const todayMonth = todayDate.slice(0, 7);
    const todayDay = parseInt(todayDate.slice(8, 10), 10);

    // 1. Get all active regular fixed expenses
    const fixedExpenses = db.prepare(`
      SELECT fe.*, 
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name
      FROM fixed_expenses fe
      LEFT JOIN categories c ON fe.category_id = c.id
      LEFT JOIN subdivisions s ON fe.subdivision_id = s.id
      WHERE fe.is_active = 1
      ORDER BY fe.due_day ASC, fe.name ASC
    `).all();

    // Attach current version for this month and payment status
    // EXCLUDE any fixed expense that did not exist yet in this month (no active version)
    const regularResult = [];
    for (const item of fixedExpenses) {
      // Find the version applicable to the queried month
      const version = db.prepare(`
        SELECT * FROM fixed_expense_versions
        WHERE fixed_expense_id = ?
          AND effective_from <= ?
          AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC
        LIMIT 1
      `).get(item.id, currentMonth, currentMonth);

      // If no version exists for this month, this fixed expense did not exist yet!
      if (!version || Number(version.amount) <= 0) {
        continue;
      }

      // Payment status for this specific month
      const payment = db.prepare(`
        SELECT * FROM fixed_expense_payments
        WHERE fixed_expense_id = ? AND month = ?
      `).get(item.id, currentMonth);

      const isPaid = Boolean(payment && payment.status === 'paid');
      let paymentStatus = isPaid ? 'paid' : 'pending';
      let isOverdue = false;
      let daysOverdue = 0;

      if (!isPaid) {
        if (currentMonth < todayMonth) {
          isOverdue = true;
          paymentStatus = 'overdue';
        } else if (currentMonth === todayMonth) {
          if (todayDay > item.due_day) {
            isOverdue = true;
            paymentStatus = 'overdue';
            daysOverdue = todayDay - item.due_day;
          }
        }
      }

      let effectivePaymentMethod = version.payment_method || 'Mercado Pago';
      let effectiveAccountId = version.account_id || null;
      if (isPaid && payment.transaction_id) {
        const tx = db.prepare('SELECT payment_method, account_id FROM transactions WHERE id = ?').get(payment.transaction_id);
        if (tx) {
          if (tx.payment_method) effectivePaymentMethod = tx.payment_method;
          if (tx.account_id !== undefined && tx.account_id !== null) effectiveAccountId = tx.account_id;
        }
      }

      const effectiveCurrency = version.currency || item.currency || 'ARS';
      regularResult.push({
        ...item,
        currency: effectiveCurrency,
        is_installment: false,
        current_amount: version.amount,
        payment_method: effectivePaymentMethod,
        account_id: effectiveAccountId,
        default_payment_method: version.payment_method || 'Mercado Pago',
        default_account_id: version.account_id || null,
        version_effective_from: version.effective_from,
        version_effective_to: version.effective_to,
        payment_status: paymentStatus,
        is_paid: isPaid,
        is_overdue: isOverdue,
        days_overdue: daysOverdue,
        paid_at: payment ? payment.paid_at : null,
        payment_transaction_id: payment ? payment.transaction_id : null
      });
    }

    // 2. Query installments that are active during this specific month
    // For historical months (currentMonth < todayMonth), we strictly preserve the historical i.due_day.
    // For current or future months, if the installment is linked to an active credit card,
    // we use the card's official due day (COALESCE(cc.due_day, i.due_day)) to guarantee synchronization.
    const isPastMonth = currentMonth < todayMonth;
    const activeInstallments = db.prepare(`
      SELECT i.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name,
             ${isPastMonth ? 'i.due_day' : 'COALESCE(cc.due_day, i.due_day)'} as effective_due_day
      FROM installments i
      LEFT JOIN categories c ON i.category_id = c.id
      LEFT JOIN subdivisions s ON i.subdivision_id = s.id
      LEFT JOIN credit_cards cc ON LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(cc.name)) AND cc.is_active = 1
      WHERE i.is_active = 1
        AND i.start_month <= ?
        AND i.end_month >= ?
      ORDER BY effective_due_day ASC, i.description ASC
    `).all(currentMonth, currentMonth);

    const installmentItems = activeInstallments.map(inst => {
      const monthDiff = getMonthDifference(inst.start_month, currentMonth);
      const installmentNumber = monthDiff + 1;
      const payment = db.prepare(`
        SELECT * FROM installment_payments
        WHERE installment_id = ? AND month = ?
      `).get(inst.id, currentMonth);

      const isPaid = Boolean(payment && payment.status === 'paid');
      let paymentStatus = isPaid ? 'paid' : 'pending';
      let isOverdue = false;
      let daysOverdue = 0;
      const effectiveDueDay = inst.effective_due_day;

      if (!isPaid) {
        if (currentMonth < todayMonth) {
          isOverdue = true;
          paymentStatus = 'overdue';
        } else if (currentMonth === todayMonth) {
          if (todayDay > effectiveDueDay) {
            isOverdue = true;
            paymentStatus = 'overdue';
            daysOverdue = todayDay - effectiveDueDay;
          }
        }
      }

      return {
        id: `inst-${inst.id}`,
        real_installment_id: inst.id,
        is_installment: true,
        name: inst.description,
        installment_info: `Cuota ${installmentNumber} de ${inst.total_installments}`,
        installment_number: installmentNumber,
        total_installments: inst.total_installments,
        card_or_entity: inst.card_or_entity,
        category_name: inst.category_name || 'Finanzas e Impuestos',
        category_color: inst.category_color || '#8b5cf6',
        subdivision_name: inst.subdivision_name || 'Cuotas de Tarjeta de Crédito',
        due_day: effectiveDueDay,
        current_amount: inst.installment_amount,
        total_amount: inst.total_amount,
        payment_status: paymentStatus,
        is_paid: isPaid,
        is_overdue: isOverdue,
        days_overdue: daysOverdue,
        paid_at: payment ? payment.paid_at : null,
        payment_transaction_id: payment ? payment.transaction_id : null,
        currency: 'ARS'
      };
    });

    res.json({
      success: true,
      data: [...regularResult, ...installmentItems],
      regular_expenses: regularResult,
      installments: installmentItems,
      month: currentMonth
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/fixed-expenses/:id/history (list all versions)
router.get('/:id/history', (req, res) => {
  try {
    const { id } = req.params;
    const versions = db.prepare(`
      SELECT * FROM fixed_expense_versions
      WHERE fixed_expense_id = ?
      ORDER BY effective_from DESC
    `).all(id);

    res.json({ success: true, data: versions });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/fixed-expenses (create new)
router.post('/', (req, res) => {
  try {
    const { name, category_id, subdivision_id, amount, effective_from, due_day, notes, payment_method, account_id, currency } = req.body;
    if (!name || amount === undefined) {
      return res.status(400).json({ success: false, message: 'Nombre y monto son requeridos.' });
    }

    const curr = currency === 'USD' ? 'USD' : 'ARS';
    const startMonth = effective_from || new Date().toISOString().slice(0, 7);

    const stmt = db.prepare(`
      INSERT INTO fixed_expenses (name, category_id, subdivision_id, due_day, notes, is_active, currency)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `);
    const info = stmt.run(name.trim(), category_id || null, subdivision_id || null, due_day || 10, notes || null, curr);
    const fixedExpenseId = info.lastInsertRowid;

    const pm = payment_method ? String(payment_method).trim() : 'Mercado Pago';
    const resolved = resolveTransactionAccount(account_id, pm);
    const targetAccId = resolved.error ? null : resolved.accountId;

    // Create initial version
    db.prepare(`
      INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from, effective_to, payment_method, account_id, currency)
      VALUES (?, ?, ?, NULL, ?, ?, ?)
    `).run(fixedExpenseId, Number(amount), startMonth, pm, targetAccId, curr);

    const created = db.prepare('SELECT * FROM fixed_expenses WHERE id = ?').get(fixedExpenseId);
    res.json({ success: true, data: { ...created, initial_amount: Number(amount), payment_method: pm, account_id: targetAccId, currency: curr } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/fixed-expenses/:id/update-amount (VERSIONING: only affects selected month onwards)
router.put('/:id/update-amount', (req, res) => {
  try {
    const { id } = req.params;
    const { new_amount, effective_from, payment_method, account_id, currency } = req.body;

    if (!effective_from) {
      return res.status(400).json({
        success: false,
        message: 'effective_from (formato YYYY-MM) es requerido.'
      });
    }

    if (new_amount === undefined && payment_method === undefined && currency === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Debe ingresar al menos un nuevo monto, medio de pago o moneda.'
      });
    }

    // Find latest version prior or equal to effective_from
    const currentVersion = db.prepare(`
      SELECT * FROM fixed_expense_versions
      WHERE fixed_expense_id = ?
        AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC
      LIMIT 1
    `).get(id, effective_from, effective_from) || db.prepare(`
      SELECT * FROM fixed_expense_versions
      WHERE fixed_expense_id = ?
      ORDER BY effective_from DESC
      LIMIT 1
    `).get(id);

    const finalAmount = (new_amount !== undefined && new_amount !== null && new_amount !== '')
      ? Number(new_amount)
      : (currentVersion ? Number(currentVersion.amount) : 0);

    const finalPm = (payment_method !== undefined && payment_method !== null && String(payment_method).trim() !== '')
      ? String(payment_method).trim()
      : (currentVersion?.payment_method || 'Mercado Pago');

    const finalCurrency = currency === 'USD' ? 'USD' : (currency === 'ARS' ? 'ARS' : (currentVersion?.currency || 'ARS'));

    const resolved = resolveTransactionAccount(account_id !== undefined ? account_id : currentVersion?.account_id, finalPm);
    const finalAccId = resolved.error ? (currentVersion?.account_id || null) : resolved.accountId;

    const prevMonth = getPreviousMonth(effective_from);

    // 1. Close any existing version that was active up to or overlapping this new month
    db.prepare(`
      UPDATE fixed_expense_versions
      SET effective_to = ?
      WHERE fixed_expense_id = ?
        AND effective_from < ?
        AND (effective_to IS NULL OR effective_to >= ?)
    `).run(prevMonth, id, effective_from, effective_from);

    // 2. If an existing version started EXACTLY at effective_from, we update it directly
    const exactMatch = db.prepare(`
      SELECT id FROM fixed_expense_versions
      WHERE fixed_expense_id = ? AND effective_from = ?
    `).get(id, effective_from);

    if (exactMatch) {
      db.prepare(`
        UPDATE fixed_expense_versions
        SET amount = ?, payment_method = ?, account_id = ?, currency = ?
        WHERE id = ?
      `).run(finalAmount, finalPm, finalAccId, finalCurrency, exactMatch.id);
    } else {
      // Find if there is a next version starting after effective_from
      const nextVersion = db.prepare(`
        SELECT effective_from FROM fixed_expense_versions
        WHERE fixed_expense_id = ? AND effective_from > ?
        ORDER BY effective_from ASC
        LIMIT 1
      `).get(id, effective_from);
      const effectiveTo = nextVersion ? getPreviousMonth(nextVersion.effective_from) : null;

      // Insert new version
      db.prepare(`
        INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from, effective_to, payment_method, account_id, currency)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, finalAmount, effective_from, effectiveTo, finalPm, finalAccId, finalCurrency);
    }

    db.prepare('UPDATE fixed_expenses SET currency = ? WHERE id = ?').run(finalCurrency, id);

    res.json({
      success: true,
      message: `Gasto fijo actualizado a ${finalCurrency === 'USD' ? 'US$' : '$'}${finalAmount} (${finalPm}) con vigencia a partir de ${effective_from}. Los meses anteriores se conservan sin modificaciones.`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/fixed-expenses/:id (update general info)
router.put('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM fixed_expenses WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Gasto fijo no encontrado.' });
    }

    const { name, category_id, subdivision_id, due_day, notes, is_active, currency } = req.body;

    const updates = [];
    const params = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(String(name).trim());
    }
    if (category_id !== undefined) {
      updates.push('category_id = ?');
      params.push(category_id || null);
    }
    if (subdivision_id !== undefined) {
      updates.push('subdivision_id = ?');
      params.push(subdivision_id || null);
    }
    if (due_day !== undefined) {
      updates.push('due_day = ?');
      params.push(Number(due_day));
    }
    if (notes !== undefined) {
      updates.push('notes = ?');
      params.push(notes ? String(notes).trim() : null);
    }
    if (is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(is_active ? 1 : 0);
    }
    if (currency !== undefined) {
      const c = currency === 'USD' ? 'USD' : 'ARS';
      updates.push('currency = ?');
      params.push(c);
      db.prepare(`UPDATE fixed_expense_versions SET currency = ? WHERE fixed_expense_id = ? AND effective_to IS NULL`).run(c, id);
    }

    if (updates.length > 0) {
      params.push(id);
      db.prepare(`UPDATE fixed_expenses SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    const updated = db.prepare('SELECT * FROM fixed_expenses WHERE id = ?').get(id);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/fixed-expenses/:id/payment (mark as paid/pending for a month)
router.post('/:id/payment', (req, res) => {
  try {
    const { id } = req.params;
    const {
      month,
      status,
      create_transaction,
      payment_method,
      account_id,
      date: customDate,
      time: customTime
    } = req.body;

    if (!month || !status) {
      return res.status(400).json({ success: false, message: 'month y status son requeridos.' });
    }

    const fixedExp = db.prepare('SELECT * FROM fixed_expenses WHERE id = ?').get(id);
    if (!fixedExp) {
      return res.status(404).json({ success: false, message: 'Gasto fijo no encontrado.' });
    }

    // Get amount for that month
    const version = db.prepare(`
      SELECT * FROM fixed_expense_versions
      WHERE fixed_expense_id = ?
        AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC
      LIMIT 1
    `).get(id, month, month);

    const amount = version ? version.amount : 0;
    let transactionId = null;

    // Check existing payment record
    const existing = db.prepare(`
      SELECT * FROM fixed_expense_payments
      WHERE fixed_expense_id = ? AND month = ?
    `).get(id, month);

    if (status === 'paid') {
      const nowIso = new Date().toISOString();
      const todayDate = customDate || getLocalDate();
      const todayTime = customTime || getLocalTime();

      if (create_transaction && (!existing || !existing.transaction_id)) {
        const pm = (payment_method && String(payment_method).trim()) || (version && version.payment_method) || 'Mercado Pago';
        const targetAccountId = account_id !== undefined ? account_id : (version ? version.account_id : null);
        const resolved = resolveTransactionAccount(targetAccountId, pm);
        if (resolved.error) {
          return res.status(400).json({ success: false, message: resolved.error });
        }

        const expenseCurrency = version?.currency || fixedExp.currency || 'ARS';

        // Automatically create transaction in transactions table
        const txInfo = db.prepare(`
          INSERT INTO transactions (
            type, amount, date, time, category_id, subdivision_id,
            description, payment_method, is_microexpense, fixed_expense_id,
            account_id, currency
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
        `).run(
          'gasto',
          amount,
          todayDate,
          todayTime,
          fixedExp.category_id,
          fixedExp.subdivision_id,
          `Pago de gasto fijo: ${fixedExp.name} (${month})`,
          pm,
          id,
          resolved.accountId,
          expenseCurrency
        );
        transactionId = txInfo.lastInsertRowid;
      } else if (existing) {
        transactionId = existing.transaction_id;
      }

      if (existing) {
        db.prepare(`
          UPDATE fixed_expense_payments
          SET status = 'paid', paid_at = ?, transaction_id = COALESCE(?, transaction_id)
          WHERE id = ?
        `).run(nowIso, transactionId, existing.id);
      } else {
        db.prepare(`
          INSERT INTO fixed_expense_payments (fixed_expense_id, month, status, paid_at, transaction_id)
          VALUES (?, ?, 'paid', ?, ?)
        `).run(id, month, nowIso, transactionId);
      }
    } else {
      // Mark as pending
      if (existing) {
        // If there was an auto-created transaction, remove it to prevent double counting
        if (existing.transaction_id) {
          db.prepare('DELETE FROM transactions WHERE id = ?').run(existing.transaction_id);
        }
        db.prepare(`
          UPDATE fixed_expense_payments
          SET status = 'pending', paid_at = NULL, transaction_id = NULL
          WHERE id = ?
        `).run(existing.id);
      } else {
        db.prepare(`
          INSERT INTO fixed_expense_payments (fixed_expense_id, month, status, paid_at, transaction_id)
          VALUES (?, ?, 'pending', NULL, NULL)
        `).run(id, month);
      }
    }

    res.json({ success: true, message: `Estado actualizado a ${status}.`, transaction_id: transactionId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/fixed-expenses/:id
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(id);
    res.json({ success: true, message: 'Gasto fijo eliminado.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

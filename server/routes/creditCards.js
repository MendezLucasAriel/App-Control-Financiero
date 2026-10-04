import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { getMonthDifference } from '../utils/dates.js';
import { getOrCreateObligationsCategory, syncRenameCardSubdivision } from '../utils/obligationsCategory.js';
import { resolveTransactionAccount } from '../utils/paymentMethods.js';

const router = Router();

/**
 * Calculates the billing period dates for a credit card statement for a given month YYYY-MM.
 *
 * In Argentina:
 * - If due_day < closing_day (most common, e.g. closes on 24th, due on 5th of next month):
 *   The statement due in month M (e.g. Sep 05) closed on closing_day of M-1 (Aug 24).
 *   The period covers purchases made between the day after M-2's close (Jul 25) and M-1's close (Aug 24).
 *
 * - If due_day >= closing_day (closes on 10th, due on 25th of the same month):
 *   The statement due in month M (e.g. Sep 25) closed on closing_day of M (Sep 10).
 *   The period covers purchases made between the day after M-1's close (Aug 11) and M's close (Sep 10).
 *
 * Clamps days to the maximum days of the respective month (e.g., Feb 28/29).
 */
export function getCardBillingPeriod(monthStr, closingDay, dueDay) {
  const [year, month] = monthStr.split('-').map(Number);

  const clampDay = (y, m, d) => {
    const maxDay = new Date(y, m, 0).getDate();
    return Math.min(Math.max(1, d), maxDay);
  };

  const formatDateStr = (y, m, d) => {
    const validD = clampDay(y, m, d);
    return `${y}-${String(m).padStart(2, '0')}-${String(validD).padStart(2, '0')}`;
  };

  let closingYear, closingMonth;
  let prevClosingYear, prevClosingMonth;

  if (dueDay < closingDay) {
    const closeDate = new Date(year, month - 2, 1);
    closingYear = closeDate.getFullYear();
    closingMonth = closeDate.getMonth() + 1;

    const prevCloseDate = new Date(year, month - 3, 1);
    prevClosingYear = prevCloseDate.getFullYear();
    prevClosingMonth = prevCloseDate.getMonth() + 1;
  } else {
    closingYear = year;
    closingMonth = month;

    const prevCloseDate = new Date(year, month - 2, 1);
    prevClosingYear = prevCloseDate.getFullYear();
    prevClosingMonth = prevCloseDate.getMonth() + 1;
  }

  const prevClosingDate = formatDateStr(prevClosingYear, prevClosingMonth, closingDay);
  const closingDate = formatDateStr(closingYear, closingMonth, closingDay);
  const dueDate = formatDateStr(year, month, dueDay);

  // Period starts on the day after previous closing date
  const [pY, pM, pD] = prevClosingDate.split('-').map(Number);
  const nextDayObj = new Date(pY, pM - 1, pD + 1);
  const periodFrom = formatDateStr(nextDayObj.getFullYear(), nextDayObj.getMonth() + 1, nextDayObj.getDate());
  const periodTo = closingDate;

  return {
    periodFrom,
    periodTo,
    closingDate,
    dueDate,
    prevClosingDate
  };
}

/**
 * Helper to compute days difference between two YYYY-MM-DD dates (target - current).
 */
function getDaysDiff(targetDateStr, fromDateStr) {
  const target = new Date(targetDateStr + 'T00:00:00Z').getTime();
  const from = new Date(fromDateStr + 'T00:00:00Z').getTime();
  return Math.round((target - from) / (1000 * 60 * 60 * 24));
}

/**
 * Helper to determine card status based on cycle dates and installments.
 * - 'overdue': Due date has passed and there are unpaid installments.
 * - 'paid': All installments are paid, or due date has passed with 0 unpaid installments (assumed settled).
 * - 'closed': Statement closing date has passed and due date has not arrived yet.
 * - 'open': Inside active spending period before closing date.
 */
export function getCardStatus({ isClosed, isPastDue, installmentsCount, installmentsPendingTotal }) {
  if (isPastDue && installmentsPendingTotal > 0) {
    return 'overdue';
  }
  if (installmentsCount > 0 && installmentsPendingTotal === 0) {
    return 'paid';
  }
  if (isPastDue && installmentsPendingTotal === 0) {
    return 'paid';
  }
  if (isClosed) {
    return 'closed';
  }
  return 'open';
}

// GET /api/credit-cards?month=YYYY-MM
router.get('/', (req, res) => {
  try {
    const currentMonth = req.query.month || new Date().toISOString().slice(0, 7);
    const todayDate = new Date().toISOString().slice(0, 10);

    const cards = db.prepare(`
      SELECT * FROM credit_cards
      WHERE is_active = 1
      ORDER BY name ASC
    `).all();

    const result = cards.map((card) => {
      const cycle = getCardBillingPeriod(currentMonth, card.closing_day, card.due_day);

      // 1. Cuotas vigentes en este mes (matching retroactivo por nombre)
      const installments = db.prepare(`
        SELECT i.*, 
               p.status as payment_status,
               p.paid_at,
               p.transaction_id
        FROM installments i
        LEFT JOIN installment_payments p ON p.installment_id = i.id AND p.month = ?
        WHERE i.is_active = 1
          AND LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(?))
          AND i.start_month <= ?
          AND i.end_month >= ?
      `).all(currentMonth, card.name, currentMonth, currentMonth);

      let installmentsTotal = 0;
      let installmentsPaidTotal = 0;
      let installmentsPendingTotal = 0;

      for (const inst of installments) {
        installmentsTotal += inst.installment_amount;
        if (inst.payment_status === 'paid') {
          installmentsPaidTotal += inst.installment_amount;
        } else {
          installmentsPendingTotal += inst.installment_amount;
        }
      }

      // 2. Consumos puntuales dentro del período de facturación (excluyendo transacciones de pago de cuotas)
      const oneTimeRow = db.prepare(`
        SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as total
        FROM transactions
        WHERE type = 'gasto'
          AND LOWER(TRIM(payment_method)) = LOWER(TRIM(?))
          AND date >= ? AND date <= ?
          AND id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
          AND id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
      `).get(card.name, cycle.periodFrom, cycle.periodTo);

      const oneTimeTotal = oneTimeRow?.total || 0;
      const oneTimeCount = oneTimeRow?.count || 0;
      const statementTotal = installmentsTotal + oneTimeTotal;

      const daysUntilClosing = getDaysDiff(cycle.closingDate, todayDate);
      const daysUntilDue = getDaysDiff(cycle.dueDate, todayDate);
      const isClosed = todayDate > cycle.closingDate;
      const isPastDue = todayDate > cycle.dueDate;
      const isOverdue = isPastDue && installmentsPendingTotal > 0;

      const status = getCardStatus({
        isClosed,
        isPastDue,
        installmentsCount: installments.length,
        installmentsPendingTotal
      });

      return {
        ...card,
        billing_period: {
          from: cycle.periodFrom,
          to: cycle.periodTo,
          closing_date: cycle.closingDate,
          due_date: cycle.dueDate
        },
        summary: {
          installments_count: installments.length,
          installments_total: installmentsTotal,
          installments_paid_total: installmentsPaidTotal,
          installments_pending_total: installmentsPendingTotal,
          one_time_count: oneTimeCount,
          one_time_total: oneTimeTotal,
          statement_total: statementTotal,
          days_until_closing: Math.max(0, daysUntilClosing),
          days_until_due: Math.max(0, daysUntilDue),
          is_closed: isClosed,
          is_past_due: isPastDue,
          is_overdue: isOverdue,
          status
        }
      };
    });

    res.json({ success: true, data: result, month: currentMonth });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/credit-cards/:id/statement?month=YYYY-MM
router.get('/:id/statement', (req, res) => {
  try {
    const cardId = req.params.id;
    const card = db.prepare('SELECT * FROM credit_cards WHERE id = ? AND is_active = 1').get(cardId);
    if (!card) {
      return res.status(404).json({ success: false, error: 'Tarjeta de crédito no encontrada.' });
    }

    const currentMonth = req.query.month || new Date().toISOString().slice(0, 7);
    const todayDate = new Date().toISOString().slice(0, 10);

    const cycle = getCardBillingPeriod(currentMonth, card.closing_day, card.due_day);

    // Calculate next month's cycle for the preview
    const [cYear, cMonth] = currentMonth.split('-').map(Number);
    const nextDateObj = new Date(cYear, cMonth, 1);
    const nextMonthStr = `${nextDateObj.getFullYear()}-${String(nextDateObj.getMonth() + 1).padStart(2, '0')}`;
    const nextCycle = getCardBillingPeriod(nextMonthStr, card.closing_day, card.due_day);

    // 1. Installments due in current statement
    const rawInstallments = db.prepare(`
      SELECT i.*, 
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name,
             p.status as payment_status,
             p.paid_at,
             p.transaction_id
      FROM installments i
      LEFT JOIN categories c ON i.category_id = c.id
      LEFT JOIN subdivisions s ON i.subdivision_id = s.id
      LEFT JOIN installment_payments p ON p.installment_id = i.id AND p.month = ?
      WHERE i.is_active = 1
        AND LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(?))
        AND i.start_month <= ?
        AND i.end_month >= ?
      ORDER BY i.description ASC
    `).all(currentMonth, card.name, currentMonth, currentMonth);

    let installmentsTotal = 0;
    let installmentsPaidTotal = 0;
    let installmentsPendingTotal = 0;

    const installments = rawInstallments.map((inst) => {
      const monthDiff = getMonthDifference(inst.start_month, currentMonth);
      const currentNumber = monthDiff + 1;
      const isPaid = inst.payment_status === 'paid';

      installmentsTotal += inst.installment_amount;
      if (isPaid) {
        installmentsPaidTotal += inst.installment_amount;
      } else {
        installmentsPendingTotal += inst.installment_amount;
      }

      return {
        ...inst,
        current_installment_number: currentNumber,
        is_paid: isPaid
      };
    });

    // 2. One-time purchases in current billing period
    const oneTimeCharges = db.prepare(`
      SELECT t.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      WHERE t.type = 'gasto'
        AND LOWER(TRIM(t.payment_method)) = LOWER(TRIM(?))
        AND t.date >= ? AND t.date <= ?
        AND t.id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
        AND t.id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
      ORDER BY t.date DESC, t.id DESC
    `).all(card.name, cycle.periodFrom, cycle.periodTo);

    const oneTimeTotal = oneTimeCharges.reduce((acc, curr) => acc + curr.amount, 0);
    const statementTotal = installmentsTotal + oneTimeTotal;

    // 3. Next statement preview (charges made AFTER cycle.periodTo up to nextCycle.periodTo)
    const nextOneTimeCharges = db.prepare(`
      SELECT t.*,
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      WHERE t.type = 'gasto'
        AND LOWER(TRIM(t.payment_method)) = LOWER(TRIM(?))
        AND t.date > ? AND t.date <= ?
        AND t.id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
        AND t.id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
      ORDER BY t.date DESC, t.id DESC
    `).all(card.name, cycle.periodTo, nextCycle.periodTo);

    const nextInstallments = db.prepare(`
      SELECT COALESCE(SUM(installment_amount), 0) as total, COUNT(*) as count
      FROM installments
      WHERE is_active = 1
        AND LOWER(TRIM(card_or_entity)) = LOWER(TRIM(?))
        AND start_month <= ?
        AND end_month >= ?
    `).get(card.name, nextMonthStr, nextMonthStr);

    const nextOneTimeTotal = nextOneTimeCharges.reduce((acc, curr) => acc + curr.amount, 0);
    const nextInstallmentsTotal = nextInstallments?.total || 0;

    const daysUntilClosing = getDaysDiff(cycle.closingDate, todayDate);
    const daysUntilDue = getDaysDiff(cycle.dueDate, todayDate);
    const isClosed = todayDate > cycle.closingDate;
    const isPastDue = todayDate > cycle.dueDate;
    const isFullyPaid = installments.length > 0
      ? installmentsPendingTotal === 0
      : (isPastDue || statementTotal === 0);

    const status = getCardStatus({
      isClosed,
      isPastDue,
      installmentsCount: installments.length,
      installmentsPendingTotal
    });

    res.json({
      success: true,
      data: {
        card,
        month: currentMonth,
        billing_period: {
          from: cycle.periodFrom,
          to: cycle.periodTo,
          closing_date: cycle.closingDate,
          due_date: cycle.dueDate,
          days_until_closing: Math.max(0, daysUntilClosing),
          days_until_due: Math.max(0, daysUntilDue),
          is_closed: isClosed,
          is_past_due: isPastDue,
          status
        },
        installments,
        one_time_charges: oneTimeCharges,
        totals: {
          installments_total: installmentsTotal,
          installments_paid_total: installmentsPaidTotal,
          installments_pending_total: installmentsPendingTotal,
          one_time_total: oneTimeTotal,
          statement_total: statementTotal,
          is_fully_paid: isFullyPaid
        },
        next_statement_preview: {
          month: nextMonthStr,
          closing_date: nextCycle.closingDate,
          due_date: nextCycle.dueDate,
          one_time_charges: nextOneTimeCharges,
          one_time_total: nextOneTimeTotal,
          installments_count: nextInstallments?.count || 0,
          installments_total: nextInstallmentsTotal,
          estimated_total: nextOneTimeTotal + nextInstallmentsTotal
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/credit-cards
router.post('/', (req, res) => {
  try {
    const { name, brand = 'visa', closing_day, due_day, color = '#6366f1', notes = '' } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, error: 'El nombre de la tarjeta es obligatorio.' });
    }

    const cleanName = name.trim();
    const cDay = parseInt(closing_day, 10);
    const dDay = parseInt(due_day, 10);

    if (isNaN(cDay) || cDay < 1 || cDay > 31) {
      return res.status(400).json({ success: false, error: 'El día de cierre debe ser un número entre 1 y 31.' });
    }

    if (isNaN(dDay) || dDay < 1 || dDay > 31) {
      return res.status(400).json({ success: false, error: 'El día de vencimiento debe ser un número entre 1 y 31.' });
    }

    // Check if card with same name exists
    const existing = db.prepare('SELECT * FROM credit_cards WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))').get(cleanName);

    let cardId;
    if (existing) {
      if (existing.is_active === 1) {
        return res.status(409).json({ success: false, error: `Ya existe una tarjeta con el nombre "${cleanName}".` });
      }
      // Reactivate inactive card
      db.prepare(`
        UPDATE credit_cards
        SET is_active = 1, brand = ?, closing_day = ?, due_day = ?, color = ?, notes = ?
        WHERE id = ?
      `).run(brand, cDay, dDay, color, notes, existing.id);
      cardId = existing.id;
    } else {
      const stmt = db.prepare(`
        INSERT INTO credit_cards (name, brand, closing_day, due_day, color, notes)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const info = stmt.run(cleanName, brand, cDay, dDay, color, notes);
      cardId = Number(info.lastInsertRowid);
    }

    const created = db.prepare('SELECT * FROM credit_cards WHERE id = ?').get(cardId);
    
    // Ensure corresponding subdivision under "Pago de obligaciones" exists
    getOrCreateObligationsCategory(db, cleanName);

    res.status(201).json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/credit-cards/:id
router.put('/:id', (req, res) => {
  try {
    const cardId = req.params.id;
    const existing = db.prepare('SELECT * FROM credit_cards WHERE id = ? AND is_active = 1').get(cardId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Tarjeta no encontrada.' });
    }

    const { name, brand, closing_day, due_day, color, notes } = req.body;
    const cleanName = name ? name.trim() : existing.name;

    if (!cleanName) {
      return res.status(400).json({ success: false, error: 'El nombre de la tarjeta no puede estar vacío.' });
    }

    const cDay = closing_day !== undefined ? parseInt(closing_day, 10) : existing.closing_day;
    const dDay = due_day !== undefined ? parseInt(due_day, 10) : existing.due_day;

    if (isNaN(cDay) || cDay < 1 || cDay > 31) {
      return res.status(400).json({ success: false, error: 'El día de cierre debe ser entre 1 y 31.' });
    }
    if (isNaN(dDay) || dDay < 1 || dDay > 31) {
      return res.status(400).json({ success: false, error: 'El día de vencimiento debe ser entre 1 y 31.' });
    }

    // Check conflict if name changed
    if (cleanName.toLowerCase() !== existing.name.toLowerCase()) {
      const nameConflict = db.prepare('SELECT id FROM credit_cards WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND id != ? AND is_active = 1').get(cleanName, cardId);
      if (nameConflict) {
        return res.status(409).json({ success: false, error: `Ya existe otra tarjeta activa con el nombre "${cleanName}".` });
      }
    }

    db.prepare(`
      UPDATE credit_cards
      SET name = ?, brand = ?, closing_day = ?, due_day = ?, color = ?, notes = ?
      WHERE id = ?
    `).run(
      cleanName,
      brand || existing.brand,
      cDay,
      dDay,
      color || existing.color,
      notes !== undefined ? notes : existing.notes,
      cardId
    );

    const currentMonthStr = new Date().toISOString().slice(0, 7);

    // If card name changed, synchronize card_or_entity in installments and subdivision
    if (cleanName.toLowerCase() !== existing.name.toLowerCase()) {
      db.prepare(`
        UPDATE installments
        SET card_or_entity = ?
        WHERE LOWER(TRIM(card_or_entity)) = LOWER(TRIM(?))
      `).run(cleanName, existing.name);

      syncRenameCardSubdivision(db, existing.name, cleanName);
    }

    // If due_day changed, update ONLY ongoing/future installments (preserving historical ones where end_month < currentMonth)
    if (dDay !== existing.due_day) {
      db.prepare(`
        UPDATE installments
        SET due_day = ?
        WHERE LOWER(TRIM(card_or_entity)) = LOWER(TRIM(?))
          AND end_month >= ?
      `).run(dDay, cleanName, currentMonthStr);
    }

    const updated = db.prepare('SELECT * FROM credit_cards WHERE id = ?').get(cardId);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/credit-cards/:id (Soft delete)
router.delete('/:id', (req, res) => {
  try {
    const cardId = req.params.id;
    const existing = db.prepare('SELECT * FROM credit_cards WHERE id = ? AND is_active = 1').get(cardId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Tarjeta no encontrada.' });
    }

    db.prepare('UPDATE credit_cards SET is_active = 0 WHERE id = ?').run(cardId);
    res.json({ success: true, message: 'Tarjeta eliminada correctamente.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/credit-cards/:id/pay-statement
// Marks all unpaid installments for this card in month YYYY-MM as paid and generates transactions
router.post('/:id/pay-statement', (req, res) => {
  try {
    const cardId = req.params.id;
    const card = db.prepare('SELECT * FROM credit_cards WHERE id = ? AND is_active = 1').get(cardId);
    if (!card) {
      return res.status(404).json({ success: false, error: 'Tarjeta no encontrada.' });
    }

    const { month, payment_method } = req.body;
    const targetMonth = month || new Date().toISOString().slice(0, 7);
    const todayDate = new Date().toISOString().slice(0, 10);
    const effectivePaymentMethod = payment_method || card.name;

    // Find all active installments for this card due in targetMonth that are pending
    const installments = db.prepare(`
      SELECT i.*, 
             p.status as payment_status,
             p.id as payment_id,
             p.transaction_id
      FROM installments i
      LEFT JOIN installment_payments p ON p.installment_id = i.id AND p.month = ?
      WHERE i.is_active = 1
        AND LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(?))
        AND i.start_month <= ?
        AND i.end_month >= ?
    `).all(targetMonth, card.name, targetMonth, targetMonth);

    let updatedCount = 0;
    const defs = getOrCreateObligationsCategory(db, card.name);
    const resolvedAccount = resolveTransactionAccount(null, effectivePaymentMethod);
    const targetAccountId = resolvedAccount.error ? null : resolvedAccount.accountId;

    withTransaction(() => {
      for (const inst of installments) {
        if (inst.payment_status === 'paid') continue;

        const monthDiff = getMonthDifference(inst.start_month, targetMonth);
        const installmentNumber = monthDiff + 1;
        const catId = inst.category_id || defs.categoryId;
        const subId = inst.subdivision_id || defs.subdivisionId;

        // 1. Create transaction
        const desc = `Cuota ${installmentNumber}/${inst.total_installments}: ${inst.description} (${card.name})`;
        const txStmt = db.prepare(`
          INSERT INTO transactions (type, amount, date, category_id, subdivision_id, description, payment_method, account_id)
          VALUES ('gasto', ?, ?, ?, ?, ?, ?, ?)
        `);
        const txInfo = txStmt.run(
          inst.installment_amount,
          todayDate,
          catId,
          subId,
          desc,
          effectivePaymentMethod,
          targetAccountId
        );
        const newTxId = Number(txInfo.lastInsertRowid);

        // 2. Insert or update installment_payments
        if (inst.payment_id) {
          db.prepare(`
            UPDATE installment_payments
            SET status = 'paid', paid_at = ?, transaction_id = ?
            WHERE id = ?
          `).run(new Date().toISOString(), newTxId, inst.payment_id);
        } else {
          db.prepare(`
            INSERT INTO installment_payments (installment_id, month, installment_number, status, paid_at, transaction_id)
            VALUES (?, ?, ?, 'paid', ?, ?)
          `).run(inst.id, targetMonth, installmentNumber, new Date().toISOString(), newTxId);
        }

        updatedCount++;
      }
    });

    res.json({
      success: true,
      message: `Se registraron ${updatedCount} cuotas como pagadas.`,
      updated_count: updatedCount
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

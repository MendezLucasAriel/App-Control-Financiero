import { Router } from 'express';
import { db } from '../db.js';
import { addMonths, getMonthDifference, getLocalDate, getLocalTime } from '../utils/dates.js';
import { resolveTransactionAccount } from '../utils/paymentMethods.js';
import { getOrCreateObligationsCategory } from '../utils/obligationsCategory.js';

const router = Router();

// GET /api/installments?month=YYYY-MM
router.get('/', (req, res) => {
  try {
    const currentMonth = req.query.month || new Date().toISOString().slice(0, 7);
    const todayDate = new Date().toISOString().slice(0, 10);
    const todayMonth = todayDate.slice(0, 7);
    const todayDay = parseInt(todayDate.slice(8, 10), 10);
    const isPastMonth = currentMonth < todayMonth;

    const items = db.prepare(`
      SELECT i.*, 
             c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.name as subdivision_name,
             ${isPastMonth ? 'i.due_day' : 'COALESCE(cc.due_day, i.due_day)'} as effective_due_day
      FROM installments i
      LEFT JOIN categories c ON i.category_id = c.id
      LEFT JOIN subdivisions s ON i.subdivision_id = s.id
      LEFT JOIN credit_cards cc ON LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(cc.name)) AND cc.is_active = 1
      WHERE i.is_active = 1
      ORDER BY i.end_month DESC, i.description ASC
    `).all();

    const result = items.map(item => {
      const monthDiff = getMonthDifference(item.start_month, currentMonth);
      const isDueThisMonth = item.start_month <= currentMonth && item.end_month >= currentMonth;
      const installmentNumber = isDueThisMonth ? monthDiff + 1 : (currentMonth < item.start_month ? 0 : item.total_installments);

      // Payment record for this specific month
      const payment = db.prepare(`
        SELECT * FROM installment_payments
        WHERE installment_id = ? AND month = ?
      `).get(item.id, currentMonth);

      const isPaid = Boolean(payment && payment.status === 'paid');
      let statusForMonth = 'pending';
      let isOverdue = false;
      let daysOverdue = 0;
      const effectiveDueDay = item.effective_due_day;

      if (isDueThisMonth) {
        if (isPaid) {
          statusForMonth = 'paid';
        } else {
          if (currentMonth < todayMonth) {
            isOverdue = true;
            statusForMonth = 'overdue';
          } else if (currentMonth === todayMonth) {
            if (todayDay > effectiveDueDay) {
              isOverdue = true;
              statusForMonth = 'overdue';
              daysOverdue = todayDay - effectiveDueDay;
            } else {
              statusForMonth = 'pending';
            }
          } else {
            statusForMonth = 'pending';
          }
        }
      } else {
        statusForMonth = currentMonth > item.end_month ? 'completed' : 'upcoming';
      }

      // Calculate how many months have elapsed / how many cuotas were paid
      const paidPaymentsCount = db.prepare(`
        SELECT COUNT(*) as count FROM installment_payments
        WHERE installment_id = ? AND status = 'paid'
      `).get(item.id)?.count || 0;

      // Completed cuotas calculation relative to current month:
      const paidAmount = Math.min(item.total_amount, paidPaymentsCount * item.installment_amount);
      const remainingDebt = Math.max(0, item.total_amount - paidAmount);
      const progressPercent = Math.min(100, Math.round((paidAmount / item.total_amount) * 100));

      return {
        ...item,
        due_day: effectiveDueDay,
        is_due_this_month: isDueThisMonth,
        current_installment_number: isDueThisMonth ? installmentNumber : null,
        status_for_month: statusForMonth,
        is_paid: isPaid,
        is_overdue: isOverdue,
        days_overdue: daysOverdue,
        paid_at: payment ? payment.paid_at : null,
        transaction_id: payment ? payment.transaction_id : null,
        paid_installments_count: paidPaymentsCount,
        paid_amount: paidAmount,
        remaining_debt: remainingDebt,
        progress_percent: progressPercent
      };
    });

    res.json({ success: true, data: result, month: currentMonth });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/installments/summary?month=YYYY-MM
router.get('/summary', (req, res) => {
  try {
    const currentMonth = req.query.month || new Date().toISOString().slice(0, 7);
    const todayDate = new Date().toISOString().slice(0, 10);
    const todayMonth = todayDate.slice(0, 7);
    const todayDay = parseInt(todayDate.slice(8, 10), 10);

    const items = db.prepare(`
      SELECT * FROM installments WHERE is_active = 1
    `).all();

    let totalFinanced = 0;
    let totalRemainingDebt = 0;
    let totalPaid = 0;
    let thisMonthCommitment = 0;
    let thisMonthPaid = 0;
    let thisMonthOverdueCount = 0;
    let thisMonthOverdueAmount = 0;
    let latestEndMonth = currentMonth;

    for (const item of items) {
      totalFinanced += Number(item.total_amount);

      // Payments made
      const paidCount = db.prepare(`
        SELECT COUNT(*) as count FROM installment_payments
        WHERE installment_id = ? AND status = 'paid'
      `).get(item.id)?.count || 0;

      const paidForThisItem = Math.min(Number(item.total_amount), paidCount * Number(item.installment_amount));
      totalPaid += paidForThisItem;
      totalRemainingDebt += Math.max(0, Number(item.total_amount) - paidForThisItem);

      // Active this month?
      if (item.start_month <= currentMonth && item.end_month >= currentMonth) {
        thisMonthCommitment += Number(item.installment_amount);
        const pThisMonth = db.prepare('SELECT status FROM installment_payments WHERE installment_id = ? AND month = ?').get(item.id, currentMonth);
        if (pThisMonth && pThisMonth.status === 'paid') {
          thisMonthPaid += Number(item.installment_amount);
        } else {
          if (currentMonth < todayMonth || (currentMonth === todayMonth && todayDay > item.due_day)) {
            thisMonthOverdueCount++;
            thisMonthOverdueAmount += Number(item.installment_amount);
          }
        }
      }

      if (item.end_month > latestEndMonth) {
        latestEndMonth = item.end_month;
      }
    }

    // Timeline projection for the next 18 months
    const timeline = [];
    for (let i = 0; i < 18; i++) {
      const targetMonth = addMonths(currentMonth, i);
      let monthlyTotal = 0;
      let activeCount = 0;

      for (const item of items) {
        if (item.start_month <= targetMonth && item.end_month >= targetMonth) {
          monthlyTotal += Number(item.installment_amount);
          activeCount++;
        }
      }

      timeline.push({
        month: targetMonth,
        amount: monthlyTotal,
        plans_count: activeCount
      });
    }

    res.json({
      success: true,
      data: {
        total_financed: totalFinanced,
        total_paid: totalPaid,
        total_remaining_debt: totalRemainingDebt,
        this_month_commitment: thisMonthCommitment,
        this_month_paid: thisMonthPaid,
        this_month_pending: Math.max(0, thisMonthCommitment - thisMonthPaid),
        this_month_overdue_count: thisMonthOverdueCount,
        this_month_overdue_amount: thisMonthOverdueAmount,
        debt_free_month: latestEndMonth,
        active_plans_count: items.filter(i => i.end_month >= currentMonth).length,
        timeline
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/installments
// User sends: description, total_amount, total_installments, start_month, card_or_entity, due_day, etc.
// Backend computes installment_amount = total_amount / total_installments and end_month
router.post('/', (req, res) => {
  try {
    const {
      description,
      total_amount,
      total_installments,
      start_month,
      due_day,
      card_or_entity,
      category_id,
      subdivision_id,
      notes
    } = req.body;

    if (!description || !total_amount || !total_installments) {
      return res.status(400).json({
        success: false,
        message: 'Descripción, valor total y cantidad de cuotas son requeridos.'
      });
    }

    const numInstallments = Math.max(1, parseInt(total_installments, 10));
    const totalAmountVal = Number(total_amount);
    // Automatic calculation of per-month installment amount
    const installmentAmountVal = Math.round((totalAmountVal / numInstallments) * 100) / 100;
    
    const startM = start_month || new Date().toISOString().slice(0, 7);
    const endM = addMonths(startM, numInstallments - 1);

    const trimmedCard = card_or_entity ? card_or_entity.trim() : 'Tarjeta de Crédito';
    let finalDueDay = due_day ? Number(due_day) : null;
    if (!finalDueDay) {
      const cardRecord = db.prepare('SELECT due_day FROM credit_cards WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND is_active = 1').get(trimmedCard);
      finalDueDay = cardRecord ? cardRecord.due_day : 10;
    }

    let finalCatId = category_id ? Number(category_id) : null;
    let finalSubId = subdivision_id ? Number(subdivision_id) : null;
    if (!finalCatId || !finalSubId) {
      const defs = getOrCreateObligationsCategory(db, trimmedCard);
      finalCatId = finalCatId || defs.categoryId;
      finalSubId = finalSubId || defs.subdivisionId;
    }

    const stmt = db.prepare(`
      INSERT INTO installments (
        description, total_amount, installment_amount, total_installments,
        start_month, end_month, due_day, card_or_entity,
        category_id, subdivision_id, notes, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const info = stmt.run(
      description.trim(),
      totalAmountVal,
      installmentAmountVal,
      numInstallments,
      startM,
      endM,
      finalDueDay,
      trimmedCard,
      finalCatId,
      finalSubId,
      notes ? notes.trim() : null
    );

    const created = db.prepare('SELECT * FROM installments WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/installments/:id/payment (mark payment for a specific month)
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

    const inst = db.prepare('SELECT * FROM installments WHERE id = ?').get(id);
    if (!inst) {
      return res.status(404).json({ success: false, message: 'Plan en cuotas no encontrado.' });
    }

    const monthDiff = getMonthDifference(inst.start_month, month);
    const installmentNumber = monthDiff + 1;

    const existing = db.prepare(`
      SELECT * FROM installment_payments
      WHERE installment_id = ? AND month = ?
    `).get(id, month);

    let transactionId = null;

    if (status === 'paid') {
      const nowIso = new Date().toISOString();
      const todayDate = customDate || getLocalDate();
      const todayTime = customTime || getLocalTime();

      if (create_transaction && (!existing || !existing.transaction_id)) {
        const pm = payment_method || inst.card_or_entity || 'Tarjeta de Crédito';
        const resolved = resolveTransactionAccount(account_id, pm);
        if (resolved.error) {
          return res.status(400).json({ success: false, message: resolved.error });
        }

        let txCatId = inst.category_id;
        let txSubId = inst.subdivision_id;
        if (!txCatId || !txSubId) {
          const defs = getOrCreateObligationsCategory(db, inst.card_or_entity || pm);
          txCatId = txCatId || defs.categoryId;
          txSubId = txSubId || defs.subdivisionId;
        }

        const txInfo = db.prepare(`
          INSERT INTO transactions (
            type, amount, date, time, category_id, subdivision_id,
            description, payment_method, is_microexpense, account_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        `).run(
          'gasto',
          inst.installment_amount,
          todayDate,
          todayTime,
          txCatId,
          txSubId,
          `Cuota ${installmentNumber}/${inst.total_installments}: ${inst.description} (${inst.card_or_entity})`,
          pm,
          resolved.accountId
        );
        transactionId = txInfo.lastInsertRowid;
      } else if (existing) {
        transactionId = existing.transaction_id;
      }

      if (existing) {
        db.prepare(`
          UPDATE installment_payments
          SET status = 'paid', paid_at = ?, transaction_id = COALESCE(?, transaction_id)
          WHERE id = ?
        `).run(nowIso, transactionId, existing.id);
      } else {
        db.prepare(`
          INSERT INTO installment_payments (
            installment_id, month, installment_number, status, paid_at, transaction_id
          ) VALUES (?, ?, ?, 'paid', ?, ?)
        `).run(id, month, installmentNumber, nowIso, transactionId);
      }
    } else {
      // Pending
      if (existing) {
        if (existing.transaction_id) {
          db.prepare('DELETE FROM transactions WHERE id = ?').run(existing.transaction_id);
        }
        db.prepare(`
          UPDATE installment_payments
          SET status = 'pending', paid_at = NULL, transaction_id = NULL
          WHERE id = ?
        `).run(existing.id);
      } else {
        db.prepare(`
          INSERT INTO installment_payments (
            installment_id, month, installment_number, status, paid_at, transaction_id
          ) VALUES (?, ?, ?, 'pending', NULL, NULL)
        `).run(id, month, installmentNumber);
      }
    }

    res.json({ success: true, message: `Cuota marcada como ${status}.`, transaction_id: transactionId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/installments/:id
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM installments WHERE id = ?').run(id);
    res.json({ success: true, message: 'Plan en cuotas eliminado.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

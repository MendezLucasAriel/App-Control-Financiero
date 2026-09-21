import { Router } from 'express';
import { db } from '../db.js';
import { addMonths } from '../utils/dates.js';

const router = Router();

// GET /api/analytics/monthly?month=YYYY-MM
router.get('/monthly', (req, res) => {
  try {
    const month = req.query.month || new Date().toISOString().slice(0, 7);

    // 1. Transactions of the month
    const transactions = db.prepare(`
      SELECT t.*, c.name as category_name, c.color as category_color, s.name as subdivision_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      WHERE strftime('%Y-%m', t.date) = ?
    `).all(month);

    let totalIncome = 0;
    let totalVariableExpenses = 0;
    let totalMicroExpenses = 0;
    let microExpensesCount = 0;

    const incomeByCategoryMap = {};
    const incomeBySubdivisionMap = {};
    const expensesByCategoryMap = {};
    const expensesBySubdivisionMap = {};
    const microExpensesBySubdivisionMap = {};

    for (const tx of transactions) {
      const amount = Number(tx.amount);
      if (tx.type === 'ingreso') {
        totalIncome += amount;
        const catName = tx.category_name || 'Otros Ingresos';
        incomeByCategoryMap[catName] = (incomeByCategoryMap[catName] || 0) + amount;

        const subName = tx.subdivision_name || 'Sin subdivisión';
        incomeBySubdivisionMap[subName] = (incomeBySubdivisionMap[subName] || 0) + amount;
      } else {
        // Expense
        if (tx.is_microexpense) {
          totalMicroExpenses += amount;
          microExpensesCount++;
          const subName = tx.subdivision_name || tx.description || 'Gasto Hormiga';
          microExpensesBySubdivisionMap[subName] = (microExpensesBySubdivisionMap[subName] || 0) + amount;
        } else if (!tx.fixed_expense_id) {
          totalVariableExpenses += amount;
        }

        const catName = tx.category_name || 'Otros Gastos';
        expensesByCategoryMap[catName] = (expensesByCategoryMap[catName] || 0) + amount;

        const subName = tx.subdivision_name || 'Sin subdivisión';
        expensesBySubdivisionMap[subName] = (expensesBySubdivisionMap[subName] || 0) + amount;
      }
    }

    // 2. Fixed Expenses for this month based on historical versions
    const activeFixedExpenses = db.prepare(`
      SELECT fe.id, fe.name, fe.category_id, fe.subdivision_id
      FROM fixed_expenses fe
      WHERE fe.is_active = 1
    `).all();

    let regularFixedTotal = 0;
    let paidFixedExpenses = 0;
    const fixedExpensesList = [];

    for (const fe of activeFixedExpenses) {
      const version = db.prepare(`
        SELECT amount FROM fixed_expense_versions
        WHERE fixed_expense_id = ?
          AND effective_from <= ?
          AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC
        LIMIT 1
      `).get(fe.id, month, month);

      const amount = version ? Number(version.amount) : 0;
      regularFixedTotal += amount;

      const payment = db.prepare(`
        SELECT status, paid_at FROM fixed_expense_payments
        WHERE fixed_expense_id = ? AND month = ?
      `).get(fe.id, month);

      const isPaid = payment && payment.status === 'paid';
      if (isPaid) {
        paidFixedExpenses += amount;
      }

      fixedExpensesList.push({
        id: fe.id,
        name: fe.name,
        amount,
        is_paid: isPaid,
        paid_at: payment ? payment.paid_at : null
      });
    }

    // Active installments for this month
    const activeInstallments = db.prepare(`
      SELECT * FROM installments
      WHERE is_active = 1
        AND start_month <= ?
        AND end_month >= ?
    `).all(month, month);

    let installmentFixedTotal = 0;
    for (const inst of activeInstallments) {
      const instAmount = Number(inst.installment_amount);
      installmentFixedTotal += instAmount;

      const instPayment = db.prepare(`
        SELECT status, paid_at FROM installment_payments
        WHERE installment_id = ? AND month = ?
      `).get(inst.id, month);

      const isPaid = instPayment && instPayment.status === 'paid';
      if (isPaid) {
        paidFixedExpenses += instAmount;
      }

      fixedExpensesList.push({
        id: `inst-${inst.id}`,
        name: `${inst.description} (${inst.card_or_entity})`,
        amount: instAmount,
        is_paid: isPaid,
        paid_at: instPayment ? instPayment.paid_at : null,
        is_installment: true
      });
    }

    const totalFixedExpenses = regularFixedTotal + installmentFixedTotal;
    const pendingFixedExpenses = Math.max(0, totalFixedExpenses - paidFixedExpenses);
    const totalExpenses = totalFixedExpenses + totalVariableExpenses + totalMicroExpenses;
    const netBalance = totalIncome - totalExpenses;

    // Days in current month for daily average
    const [year, m] = month.split('-').map(Number);
    const daysInMonth = new Date(year, m, 0).getDate();
    const currentDay = month === new Date().toISOString().slice(0, 7) ? new Date().getDate() : daysInMonth;
    const daysElapsed = Math.max(1, currentDay);
    const dailyAverageMicro = totalMicroExpenses / daysElapsed;
    const projectedMicro = dailyAverageMicro * daysInMonth;

    // 3. Historical trend (last 6 months)
    const historyMonths = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(year, m - 1 - i, 1);
      const hMonth = d.toISOString().slice(0, 7);
      
      const incRow = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) as total FROM transactions
        WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ?
      `).get(hMonth);

      const varExpRow = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) as total FROM transactions
        WHERE type = 'gasto' AND fixed_expense_id IS NULL AND strftime('%Y-%m', date) = ?
      `).get(hMonth);

      // Compute regular fixed expenses for that past month using versions
      let fixedTotalH = 0;
      for (const fe of activeFixedExpenses) {
        const v = db.prepare(`
          SELECT amount FROM fixed_expense_versions
          WHERE fixed_expense_id = ?
            AND effective_from <= ?
            AND (effective_to IS NULL OR effective_to >= ?)
          ORDER BY effective_from DESC
          LIMIT 1
        `).get(fe.id, hMonth, hMonth);
        if (v) fixedTotalH += Number(v.amount);
      }

      // Add installments that were active in that past month
      const pastInstallments = db.prepare(`
        SELECT COALESCE(SUM(installment_amount), 0) as total
        FROM installments
        WHERE is_active = 1 AND start_month <= ? AND end_month >= ?
      `).get(hMonth, hMonth);
      if (pastInstallments) {
        fixedTotalH += Number(pastInstallments.total);
      }

      const hTotalExpenses = Number(varExpRow.total) + fixedTotalH;
      historyMonths.push({
        month: hMonth,
        label: d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }),
        income: Number(incRow.total),
        expenses: hTotalExpenses,
        net: Number(incRow.total) - hTotalExpenses
      });
    }

      const todayMonth = new Date().toISOString().slice(0, 7);
      const allTimeIncRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso'").get();
      const allTimeExpRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto'").get();
      const initialBalanceRow = db.prepare("SELECT value FROM settings WHERE key = 'initial_balance'").get();
      const initialBalance = initialBalanceRow ? parseFloat(initialBalanceRow.value) || 0 : 0;
      const currentBalance = initialBalance + Number(allTimeIncRow.total) - Number(allTimeExpRow.total);

      // Helper function to get commitments for any month
      const getMonthCommitments = (targetMonth) => {
        const activeFEs = db.prepare('SELECT id FROM fixed_expenses WHERE is_active = 1').all();
        let fTotal = 0;
        for (const fe of activeFEs) {
          const v = db.prepare(`
            SELECT amount FROM fixed_expense_versions
            WHERE fixed_expense_id = ? AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
            ORDER BY effective_from DESC LIMIT 1
          `).get(fe.id, targetMonth, targetMonth);
          if (v && Number(v.amount) > 0) fTotal += Number(v.amount);
        }
        const inst = db.prepare(`
          SELECT COALESCE(SUM(installment_amount), 0) as total
          FROM installments WHERE is_active = 1 AND start_month <= ? AND end_month >= ?
        `).get(targetMonth, targetMonth);
        return fTotal + (inst ? Number(inst.total) : 0);
      };

      // Pending commitments for today's month
      let pendingTodayMonth = 0;
      if (month === todayMonth) {
        pendingTodayMonth = pendingFixedExpenses;
      } else {
        const todayFEs = db.prepare('SELECT id FROM fixed_expenses WHERE is_active = 1').all();
        for (const fe of todayFEs) {
          const v = db.prepare(`
            SELECT amount FROM fixed_expense_versions
            WHERE fixed_expense_id = ? AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
            ORDER BY effective_from DESC LIMIT 1
          `).get(fe.id, todayMonth, todayMonth);
          if (v && Number(v.amount) > 0) {
            const p = db.prepare('SELECT status FROM fixed_expense_payments WHERE fixed_expense_id = ? AND month = ?').get(fe.id, todayMonth);
            if (!p || p.status !== 'paid') pendingTodayMonth += Number(v.amount);
          }
        }
        const todayInsts = db.prepare('SELECT id, installment_amount FROM installments WHERE is_active = 1 AND start_month <= ? AND end_month >= ?').all(todayMonth, todayMonth);
        for (const inst of todayInsts) {
          const ip = db.prepare('SELECT status FROM installment_payments WHERE installment_id = ? AND month = ?').get(inst.id, todayMonth);
          if (!ip || ip.status !== 'paid') pendingTodayMonth += Number(inst.installment_amount);
        }
      }

      // Money user should have for this month:
      // - If todayMonth: money at the end of the month / for next month (currentBalance - pendingTodayMonth, e.g. 900k - 100k = 800k)
      // - If future month: 800k - commitments of each intermediate month up to this month
      // - If past month: real historical balance up to the end of that month
      let projectedMonthBalance = currentBalance;
      if (month === todayMonth) {
        projectedMonthBalance = currentBalance - pendingTodayMonth;
      } else if (month < todayMonth) {
        const incPast = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) <= ?").get(month);
        const expPast = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND strftime('%Y-%m', date) <= ?").get(month);
        projectedMonthBalance = initialBalance + Number(incPast.total) - Number(expPast.total);
      } else {
        let running = currentBalance - pendingTodayMonth;
        let curr = addMonths(todayMonth, 1);
        while (curr <= month) {
          const comm = getMonthCommitments(curr);
          const booked = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ?").get(curr);
          running = running - comm + Number(booked.total);
          curr = addMonths(curr, 1);
        }
        projectedMonthBalance = running;
      }

      // Next month balance for reference
      const nextMonthStr = addMonths(todayMonth, 1);
      const nextMonthCommitments = getMonthCommitments(nextMonthStr);
      const projectedNextMonthBalance = (currentBalance - pendingTodayMonth) - nextMonthCommitments;

      res.json({
        success: true,
        data: {
          month,
          summary: {
            current_balance: currentBalance,
            projected_month_balance: projectedMonthBalance,
            projected_next_month_balance: projectedNextMonthBalance,
            today_balance: currentBalance,
            pending_today_commitments: pendingTodayMonth,
            is_current_month: month === todayMonth,
            is_future_month: month > todayMonth,
            is_past_month: month < todayMonth,
            all_time_income: Number(allTimeIncRow.total),
            all_time_expenses: Number(allTimeExpRow.total),
            total_income: totalIncome,
            total_expenses: totalExpenses,
            net_balance: netBalance,
            total_fixed_expenses: totalFixedExpenses,
            regular_fixed_expenses: regularFixedTotal,
            installment_fixed_expenses: installmentFixedTotal,
            paid_fixed_expenses: paidFixedExpenses,
            pending_fixed_expenses: pendingFixedExpenses,
            total_variable_expenses: totalVariableExpenses,
            total_micro_expenses: totalMicroExpenses,
            savings_rate: totalIncome > 0 ? ((netBalance / totalIncome) * 100).toFixed(1) : 0
          },
        ant_metrics: {
          total: totalMicroExpenses,
          count: microExpensesCount,
          daily_average: Math.round(dailyAverageMicro),
          projected_monthly: Math.round(projectedMicro),
          percentage_of_expenses: totalExpenses > 0 ? ((totalMicroExpenses / totalExpenses) * 100).toFixed(1) : 0,
          breakdown: Object.entries(microExpensesBySubdivisionMap).map(([name, value]) => ({ name, value }))
        },
        breakdowns: {
          income_by_category: Object.entries(incomeByCategoryMap).map(([name, value]) => ({ name, value })),
          income_by_subdivision: Object.entries(incomeBySubdivisionMap).map(([name, value]) => ({ name, value })),
          expenses_by_category: Object.entries(expensesByCategoryMap).map(([name, value]) => ({ name, value })),
          expenses_by_subdivision: Object.entries(expensesBySubdivisionMap).map(([name, value]) => ({ name, value }))
        },
        fixed_expenses_status: fixedExpensesList,
        history: historyMonths
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/analytics/projection?month=YYYY-MM&months_ahead=6&base_income=500000&include_salary=false
router.get('/projection', (req, res) => {
  try {
    const startMonth = req.query.month || new Date().toISOString().slice(0, 7);
    const monthsAhead = Math.min(Math.max(parseInt(req.query.months_ahead, 10) || 6, 1), 24);
    const includeSalary = req.query.include_salary === 'true' || req.query.mode === 'with_salary';

    // 1. Calculate real current balance (all-time income - all-time expenses + initial_balance)
    const incomeRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso'").get();
    const expenseRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto'").get();
    const initialBalanceRow = db.prepare("SELECT value FROM settings WHERE key = 'initial_balance'").get();
    const savedBaseIncomeRow = db.prepare("SELECT value FROM settings WHERE key = 'projected_base_income'").get();

    const initialBalance = initialBalanceRow ? parseFloat(initialBalanceRow.value) || 0 : 0;
    const totalIncomeAllTime = Number(incomeRow.total);
    const totalExpensesAllTime = Number(expenseRow.total);
    const currentBalance = initialBalance + totalIncomeAllTime - totalExpensesAllTime;

    // 2. Determine base income (for simulation mode with salary)
    let baseIncome = req.query.base_income ? parseFloat(req.query.base_income) : null;
    if (baseIncome === null || isNaN(baseIncome)) {
      if (savedBaseIncomeRow && parseFloat(savedBaseIncomeRow.value)) {
        baseIncome = parseFloat(savedBaseIncomeRow.value);
      } else {
        const salaryTx = db.prepare(`
          SELECT COALESCE(SUM(t.amount), 0) as total
          FROM transactions t
          LEFT JOIN categories c ON t.category_id = c.id
          WHERE t.type = 'ingreso' AND strftime('%Y-%m', t.date) = ?
            AND (c.name LIKE '%Sueldo%' OR t.description LIKE '%Sueldo%')
        `).get(startMonth);

        if (salaryTx && Number(salaryTx.total) > 0) {
          baseIncome = Number(salaryTx.total);
        } else {
          const curMonthInc = db.prepare(`
            SELECT COALESCE(SUM(amount), 0) as total
            FROM transactions
            WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ?
          `).get(startMonth);
          baseIncome = Number(curMonthInc.total) > 0 ? Number(curMonthInc.total) : 500000;
        }
      }
    }

    // 3. Pending commitments for current/start month
    const activeFixedExpenses = db.prepare(`
      SELECT fe.id, fe.name, fe.category_id, fe.subdivision_id
      FROM fixed_expenses fe
      WHERE fe.is_active = 1
    `).all();

    let pendingStartMonth = 0;
    for (const fe of activeFixedExpenses) {
      const version = db.prepare(`
        SELECT amount FROM fixed_expense_versions
        WHERE fixed_expense_id = ? AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC LIMIT 1
      `).get(fe.id, startMonth, startMonth);
      if (version && Number(version.amount) > 0) {
        const payment = db.prepare(`SELECT status FROM fixed_expense_payments WHERE fixed_expense_id = ? AND month = ?`).get(fe.id, startMonth);
        if (!payment || payment.status !== 'paid') {
          pendingStartMonth += Number(version.amount);
        }
      }
    }
    const startInst = db.prepare(`
      SELECT id, installment_amount FROM installments WHERE is_active = 1 AND start_month <= ? AND end_month >= ?
    `).all(startMonth, startMonth);
    for (const inst of startInst) {
      const ip = db.prepare(`SELECT status FROM installment_payments WHERE installment_id = ? AND month = ?`).get(inst.id, startMonth);
      if (!ip || ip.status !== 'paid') {
        pendingStartMonth += Number(inst.installment_amount);
      }
    }

    const projections = [];
    // If NOT including salary:
    // Month 0 (current month): today you have currentBalance (900k). After pending fijos (100k), you will have 800k for next month.
    // Month 1 (next month): starts with 800k, pays 100k -> 700k.
    // Month 2: starts with 700k, pays 100k -> 600k.
    let runningAccumulated = currentBalance - pendingStartMonth;

    for (let i = 0; i <= monthsAhead; i++) {
      const targetMonth = addMonths(startMonth, i);
      const [year, monthNum] = targetMonth.split('-').map(Number);
      const dateObj = new Date(year, monthNum - 1, 1);
      const label = dateObj.toLocaleDateString('es-ES', { month: 'short', year: 'numeric' });

      // Fixed expenses for targetMonth
      let fixedTotal = 0;
      const fixedItems = [];
      for (const fe of activeFixedExpenses) {
        const version = db.prepare(`
          SELECT amount FROM fixed_expense_versions
          WHERE fixed_expense_id = ?
            AND effective_from <= ?
            AND (effective_to IS NULL OR effective_to >= ?)
          ORDER BY effective_from DESC
          LIMIT 1
        `).get(fe.id, targetMonth, targetMonth);

        if (version && Number(version.amount) > 0) {
          const amt = Number(version.amount);
          fixedTotal += amt;
          fixedItems.push({ id: fe.id, name: fe.name, amount: amt });
        }
      }

      // Installments active for targetMonth
      const activeInstallments = db.prepare(`
        SELECT * FROM installments
        WHERE is_active = 1
          AND start_month <= ?
          AND end_month >= ?
      `).all(targetMonth, targetMonth);

      let installmentsTotal = 0;
      const installmentItems = [];
      for (const inst of activeInstallments) {
        const instAmt = Number(inst.installment_amount);
        installmentsTotal += instAmt;

        const [startY, startM] = inst.start_month.split('-').map(Number);
        const installmentNumber = (year - startY) * 12 + (monthNum - startM) + 1;

        installmentItems.push({
          id: inst.id,
          description: inst.description,
          card: inst.card_or_entity,
          amount: instAmt,
          current_number: installmentNumber,
          total_installments: inst.total_installments
        });
      }

      const totalCommitments = fixedTotal + installmentsTotal;

      if (i > 0) {
        if (includeSalary) {
          runningAccumulated += (baseIncome - totalCommitments);
        } else {
          // Pure runway (900k -> 800k -> 700k -> 600k)
          const booked = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ?").get(targetMonth);
          runningAccumulated = runningAccumulated - totalCommitments + Number(booked.total);
        }
      }

      const monthlyDelta = includeSalary ? (baseIncome - totalCommitments) : -totalCommitments;

      projections.push({
        month: targetMonth,
        label,
        is_current_month: i === 0,
        month_index: i,
        base_income: includeSalary ? baseIncome : 0,
        fixed_expenses_total: fixedTotal,
        fixed_expenses_items: fixedItems,
        installments_total: installmentsTotal,
        installments_items: installmentItems,
        total_commitments: totalCommitments,
        monthly_delta: monthlyDelta,
        monthly_surplus: monthlyDelta,
        accumulated_balance: runningAccumulated,
        today_balance: currentBalance,
        pending_commitments_current_month: pendingStartMonth
      });
    }

    res.json({
      success: true,
      data: {
        current_balance: currentBalance,
        total_income_all_time: totalIncomeAllTime,
        total_expenses_all_time: totalExpensesAllTime,
        initial_balance: initialBalance,
        base_income: baseIncome,
        include_salary: includeSalary,
        start_month: startMonth,
        pending_current_month: pendingStartMonth,
        end_of_current_month_balance: currentBalance - pendingStartMonth,
        projections
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

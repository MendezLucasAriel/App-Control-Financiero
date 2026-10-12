import { Router } from 'express';
import { db } from '../db.js';
import { addMonths } from '../utils/dates.js';

const router = Router();

// SQL filter to exclude transactions created as payment of fixed expenses or installments
const NON_VARIABLE_EXPENSE_FILTER = `
  fixed_expense_id IS NULL
  AND id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
  AND id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
`;

// GET /api/analytics/monthly?month=YYYY-MM
router.get('/monthly', (req, res) => {
  try {
    const month = req.query.month || new Date().toISOString().slice(0, 7);

    // 1. Transactions of the month
    const transactions = db.prepare(`
      SELECT t.*, c.name as category_name, c.color as category_color, s.name as subdivision_name,
             (SELECT ip.id FROM installment_payments ip WHERE ip.transaction_id = t.id LIMIT 1) as installment_payment_id,
             (SELECT fep.id FROM fixed_expense_payments fep WHERE fep.transaction_id = t.id LIMIT 1) as fixed_expense_payment_id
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
        } else if (!tx.fixed_expense_id && !tx.installment_payment_id && !tx.fixed_expense_payment_id) {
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
      SELECT fe.id, fe.name, fe.category_id, fe.subdivision_id, fe.due_day
      FROM fixed_expenses fe
      WHERE fe.is_active = 1
    `).all();

    const todayDate = new Date().toISOString().slice(0, 10);
    const todayMonth = todayDate.slice(0, 7);
    const todayDay = parseInt(todayDate.slice(8, 10), 10);

    let regularFixedTotal = 0;
    let paidFixedExpenses = 0;
    let overdueFixedExpensesCount = 0;
    let overdueFixedExpensesAmount = 0;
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

      // If no active version for this month, this expense did NOT exist yet in this month!
      if (!version || Number(version.amount) <= 0) {
        continue;
      }

      const amount = Number(version.amount);
      regularFixedTotal += amount;

      const payment = db.prepare(`
        SELECT status, paid_at FROM fixed_expense_payments
        WHERE fixed_expense_id = ? AND month = ?
      `).get(fe.id, month);

      const isPaid = Boolean(payment && payment.status === 'paid');
      let isOverdue = false;
      let daysOverdue = 0;

      if (isPaid) {
        paidFixedExpenses += amount;
      } else {
        if (month < todayMonth) {
          isOverdue = true;
          overdueFixedExpensesCount++;
          overdueFixedExpensesAmount += amount;
        } else if (month === todayMonth) {
          if (todayDay > (fe.due_day || 10)) {
            isOverdue = true;
            daysOverdue = todayDay - (fe.due_day || 10);
            overdueFixedExpensesCount++;
            overdueFixedExpensesAmount += amount;
          }
        }
      }

      fixedExpensesList.push({
        id: fe.id,
        name: fe.name,
        amount,
        due_day: fe.due_day || 10,
        is_paid: isPaid,
        is_overdue: isOverdue,
        days_overdue: daysOverdue,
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

      const isPaid = Boolean(instPayment && instPayment.status === 'paid');
      let isOverdue = false;
      let daysOverdue = 0;

      if (isPaid) {
        paidFixedExpenses += instAmount;
      } else {
        if (month < todayMonth) {
          isOverdue = true;
          overdueFixedExpensesCount++;
          overdueFixedExpensesAmount += instAmount;
        } else if (month === todayMonth) {
          if (todayDay > (inst.due_day || 10)) {
            isOverdue = true;
            daysOverdue = todayDay - (inst.due_day || 10);
            overdueFixedExpensesCount++;
            overdueFixedExpensesAmount += instAmount;
          }
        }
      }

      fixedExpensesList.push({
        id: `inst-${inst.id}`,
        name: `${inst.description} (${inst.card_or_entity})`,
        amount: instAmount,
        due_day: inst.due_day || 10,
        is_paid: isPaid,
        is_overdue: isOverdue,
        days_overdue: daysOverdue,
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
        WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ?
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

      // Real balance as of today (only transactions up to todayDate, ignoring future scheduled transactions)
      const incUpToToday = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date <= ?").get(todayDate);
      const expUpToToday = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND date <= ?").get(todayDate);
      const initialBalanceRow = db.prepare("SELECT value FROM settings WHERE key = 'initial_balance'").get();
      const initialBalance = initialBalanceRow ? parseFloat(initialBalanceRow.value) || 0 : 0;
      const currentBalance = initialBalance + Number(incUpToToday.total) - Number(expUpToToday.total);

      // Booked transactions remaining in the current month (after todayDate, but within todayMonth)
      const bookedRemainingIncTodayMonth = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date > ? AND strftime('%Y-%m', date) = ?").get(todayDate, todayMonth);
      const bookedRemainingExpTodayMonth = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND date > ? AND strftime('%Y-%m', date) = ?`).get(todayDate, todayMonth);
      const todayMonthEndBalance = currentBalance - pendingTodayMonth + Number(bookedRemainingIncTodayMonth.total) - Number(bookedRemainingExpTodayMonth.total);

      // Money user should have for this month:
      // - If todayMonth: money at the end of the month (todayMonthEndBalance)
      // - If future month: start from todayMonthEndBalance and progress month by month (deducting commitments, adding booked incomes, deducting booked variable expenses)
      // - If past month: real historical balance up to the end of that month
      let projectedMonthBalance = currentBalance;
      if (month === todayMonth) {
        projectedMonthBalance = todayMonthEndBalance;
      } else if (month < todayMonth) {
        const incPast = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) <= ?").get(month);
        const expPast = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND strftime('%Y-%m', date) <= ?").get(month);
        projectedMonthBalance = initialBalance + Number(incPast.total) - Number(expPast.total);
      } else {
        let running = todayMonthEndBalance;
        let curr = addMonths(todayMonth, 1);
        while (curr <= month) {
          const comm = getMonthCommitments(curr);
          const bookedInc = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ?").get(curr);
          const bookedExp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ?`).get(curr);
          running = running - comm + Number(bookedInc.total) - Number(bookedExp.total);
          curr = addMonths(curr, 1);
        }
        projectedMonthBalance = running;
      }

      // Next month balance for reference
      const nextMonthStr = addMonths(todayMonth, 1);
      const nextMonthCommitments = getMonthCommitments(nextMonthStr);
      const nextMonthBookedInc = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ?").get(nextMonthStr);
      const nextMonthBookedExp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ?`).get(nextMonthStr);
      const projectedNextMonthBalance = todayMonthEndBalance - nextMonthCommitments + Number(nextMonthBookedInc.total) - Number(nextMonthBookedExp.total);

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
            all_time_income: Number(incUpToToday.total),
            all_time_expenses: Number(expUpToToday.total),
            total_income: totalIncome,
            total_expenses: totalExpenses,
            net_balance: netBalance,
            total_fixed_expenses: totalFixedExpenses,
            regular_fixed_expenses: regularFixedTotal,
            installment_fixed_expenses: installmentFixedTotal,
            paid_fixed_expenses: paidFixedExpenses,
            pending_fixed_expenses: pendingFixedExpenses,
            overdue_fixed_expenses: overdueFixedExpensesCount,
            overdue_fixed_expenses_amount: overdueFixedExpensesAmount,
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

// GET /api/analytics/projection?month=YYYY-MM&months_ahead=6&base_income=500000&mode=realistic&variable_expense=400000
router.get('/projection', (req, res) => {
  try {
    const startMonth = req.query.month || new Date().toISOString().slice(0, 7);
    const monthsAhead = Math.min(Math.max(parseInt(req.query.months_ahead, 10) || 6, 1), 24);

    // Determine projection mode: 'runway', 'with_salary', or 'realistic'
    let mode = req.query.mode;
    if (!mode) {
      if (req.query.include_variable === 'true') {
        mode = 'realistic';
      } else if (req.query.include_salary === 'true') {
        mode = 'with_salary';
      } else {
        mode = 'runway';
      }
    }
    const includeSalary = mode === 'with_salary' || mode === 'realistic';

    const todayDate = new Date().toISOString().slice(0, 10);
    const todayMonth = todayDate.slice(0, 7);

    // 1. Calculate real current balance (income up to today - expenses up to today + initial_balance)
    const incomeRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date <= ?").get(todayDate);
    const expenseRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND date <= ?").get(todayDate);
    const initialBalanceRow = db.prepare("SELECT value FROM settings WHERE key = 'initial_balance'").get();
    const savedBaseIncomeRow = db.prepare("SELECT value FROM settings WHERE key = 'projected_base_income'").get();
    const savedVariableExpenseRow = db.prepare("SELECT value FROM settings WHERE key = 'projected_variable_expense'").get();

    const initialBalance = initialBalanceRow ? parseFloat(initialBalanceRow.value) || 0 : 0;
    const totalIncomeAllTime = Number(incomeRow.total);
    const totalExpensesAllTime = Number(expenseRow.total);
    const currentBalance = initialBalance + totalIncomeAllTime - totalExpensesAllTime;

    // 2. Determine base income (for simulation modes)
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

    // 3. Calculate historical variable (non-fixed) expenses average for last 3 and 6 months
    const recentVariableHistory = [];
    let sumVar3m = 0;
    let countVar3m = 0;

    for (let k = 1; k <= 3; k++) {
      const hM = addMonths(startMonth, -k);
      const varExp = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) as total FROM transactions
        WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ?
      `).get(hM);
      const val = Number(varExp.total);
      if (val > 0) {
        countVar3m++;
        sumVar3m += val;
      }
      const [y, mn] = hM.split('-').map(Number);
      const label = new Date(y, mn - 1, 1).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' });
      recentVariableHistory.push({ month: hM, label, amount: val });
    }

    let sumVar6m = sumVar3m;
    let countVar6m = countVar3m;
    for (let k = 4; k <= 6; k++) {
      const hM = addMonths(startMonth, -k);
      const varExp = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) as total FROM transactions
        WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ?
      `).get(hM);
      const val = Number(varExp.total);
      if (val > 0) {
        countVar6m++;
        sumVar6m += val;
      }
    }

    const avgVariable3m = countVar3m > 0 ? Math.round(sumVar3m / countVar3m) : 0;
    const avgVariable6m = countVar6m > 0 ? Math.round(sumVar6m / countVar6m) : 0;

    let theoreticalVariableExpense = null;
    if (req.query.variable_expense !== undefined && req.query.variable_expense !== null && req.query.variable_expense !== '') {
      theoreticalVariableExpense = parseFloat(req.query.variable_expense);
    } else if (savedVariableExpenseRow && parseFloat(savedVariableExpenseRow.value)) {
      theoreticalVariableExpense = parseFloat(savedVariableExpenseRow.value);
    } else {
      theoreticalVariableExpense = avgVariable3m;
    }

    // 4. Pending commitments for current/start month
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

    let endOfStartMonthBalance = currentBalance - pendingStartMonth;
    if (startMonth === todayMonth) {
      const bookedRemainingInc = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date > ? AND strftime('%Y-%m', date) = ?").get(todayDate, startMonth);
      const bookedRemainingExp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND date > ? AND strftime('%Y-%m', date) = ?`).get(todayDate, startMonth);
      endOfStartMonthBalance = currentBalance - pendingStartMonth + Number(bookedRemainingInc.total) - Number(bookedRemainingExp.total);
    } else if (startMonth < todayMonth) {
      const incPast = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) <= ?").get(startMonth);
      const expPast = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND strftime('%Y-%m', date) <= ?").get(startMonth);
      endOfStartMonthBalance = initialBalance + Number(incPast.total) - Number(expPast.total);
    }

    const projections = [];
    let runningAccumulated = endOfStartMonthBalance;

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

      let monthlyDelta = -totalCommitments;
      if (mode === 'realistic') {
        monthlyDelta = baseIncome - totalCommitments - theoreticalVariableExpense;
      } else if (includeSalary) {
        monthlyDelta = baseIncome - totalCommitments;
      }

      if (i > 0) {
        if (mode === 'realistic') {
          runningAccumulated += monthlyDelta;
        } else if (includeSalary) {
          runningAccumulated += monthlyDelta;
        } else {
          // Pure runway (no salary, counting any booked income and deducting booked variable expenses)
          const booked = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ?").get(targetMonth);
          const bookedExp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ?`).get(targetMonth);
          monthlyDelta = -totalCommitments + Number(booked.total) - Number(bookedExp.total);
          runningAccumulated += monthlyDelta;
        }
      }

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
        theoretical_variable_expense: mode === 'realistic' ? theoreticalVariableExpense : 0,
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
        mode,
        current_balance: currentBalance,
        total_income_all_time: totalIncomeAllTime,
        total_expenses_all_time: totalExpensesAllTime,
        initial_balance: initialBalance,
        base_income: baseIncome,
        include_salary: includeSalary,
        theoretical_variable_expense: theoreticalVariableExpense,
        avg_variable_3m: avgVariable3m,
        avg_variable_6m: avgVariable6m,
        recent_variable_history: recentVariableHistory,
        start_month: startMonth,
        pending_current_month: pendingStartMonth,
        end_of_current_month_balance: endOfStartMonthBalance,
        projections
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/analytics/distribution?type=gasto&period=3m&from=YYYY-MM&to=YYYY-MM&month=YYYY-MM
router.get('/distribution', (req, res) => {
  try {
    const type = req.query.type === 'ingreso' ? 'ingreso' : 'gasto';
    const period = req.query.period || '3m';
    const baseMonth = req.query.month || new Date().toISOString().slice(0, 7);

    let startMonth = null;
    let endMonth = null;
    let periodLabel = 'Todo el Histórico';

    if (period === 'current') {
      startMonth = baseMonth;
      endMonth = baseMonth;
      periodLabel = 'Mes Actual';
    } else if (period === '3m') {
      endMonth = baseMonth;
      startMonth = addMonths(baseMonth, -2);
      periodLabel = 'Últimos 3 meses';
    } else if (period === '6m') {
      endMonth = baseMonth;
      startMonth = addMonths(baseMonth, -5);
      periodLabel = 'Últimos 6 meses';
    } else if (period === '12m') {
      endMonth = baseMonth;
      startMonth = addMonths(baseMonth, -11);
      periodLabel = 'Últimos 12 meses';
    } else if (period === 'custom' && req.query.from && req.query.to) {
      startMonth = req.query.from;
      endMonth = req.query.to;
      periodLabel = `De ${startMonth} a ${endMonth}`;
    } else if (period === 'all') {
      periodLabel = 'Histórico Completo';
    }

    // 1. Fetch transactions within range
    let sql = `
      SELECT t.*, 
             c.id as cat_id, c.name as category_name, c.color as category_color, c.icon as category_icon,
             s.id as sub_id, s.name as subdivision_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      WHERE t.type = ?
    `;
    const params = [type];

    if (startMonth && endMonth) {
      sql += ` AND strftime('%Y-%m', t.date) >= ? AND strftime('%Y-%m', t.date) <= ?`;
      params.push(startMonth, endMonth);
    }
    sql += ` ORDER BY t.date DESC`;

    const transactions = db.prepare(sql).all(...params);

    let totalPeriod = 0;
    const categoryMap = new Map();
    const subdivisionMap = new Map();
    const monthlyCategoryTrend = {};
    const monthlyTotalTrend = {};

    for (const tx of transactions) {
      const amount = Number(tx.amount) || 0;
      totalPeriod += amount;

      const txMonth = tx.date.slice(0, 7);
      if (!monthlyCategoryTrend[txMonth]) monthlyCategoryTrend[txMonth] = {};
      if (!monthlyTotalTrend[txMonth]) monthlyTotalTrend[txMonth] = 0;
      monthlyTotalTrend[txMonth] += amount;

      // Category key & details
      const catId = tx.cat_id || 0;
      const catName = tx.category_name || (type === 'ingreso' ? 'Otros Ingresos' : 'Otros Gastos');
      const catColor = tx.category_color || '#94a3b8';
      const catIcon = tx.category_icon || 'Tag';

      monthlyCategoryTrend[txMonth][catName] = (monthlyCategoryTrend[txMonth][catName] || 0) + amount;

      if (!categoryMap.has(catName)) {
        categoryMap.set(catName, {
          id: catId,
          name: catName,
          color: catColor,
          icon: catIcon,
          total: 0,
          subdivisions: new Map()
        });
      }
      const catEntry = categoryMap.get(catName);
      catEntry.total += amount;

      // Subdivision key & details
      const subId = tx.sub_id || 0;
      const subName = tx.subdivision_name || (tx.is_microexpense ? (tx.description || 'Gasto Hormiga') : 'Sin subdivisión');

      if (!catEntry.subdivisions.has(subName)) {
        catEntry.subdivisions.set(subName, {
          id: subId,
          name: subName,
          category_name: catName,
          category_color: catColor,
          total: 0
        });
      }
      const subEntry = catEntry.subdivisions.get(subName);
      subEntry.total += amount;

      // Global subdivision map for Top 10 Ranking
      const globalSubKey = `${catName}:::${subName}`;
      if (!subdivisionMap.has(globalSubKey)) {
        subdivisionMap.set(globalSubKey, {
          id: subId,
          name: subName,
          category_name: catName,
          category_color: catColor,
          total: 0
        });
      }
      subdivisionMap.get(globalSubKey).total += amount;
    }

    // Convert categoryMap and calculate percentages
    const categories = [];

    for (const [catName, catData] of categoryMap.entries()) {
      const percentageOfTotal = totalPeriod > 0 ? Number(((catData.total / totalPeriod) * 100).toFixed(2)) : 0;
      const subs = [];

      const sortedSubs = Array.from(catData.subdivisions.values()).sort((a, b) => b.total - a.total);

      for (const s of sortedSubs) {
        const percentageOfParent = catData.total > 0 ? Number(((s.total / catData.total) * 100).toFixed(2)) : 0;
        const percentageOfGlobal = totalPeriod > 0 ? Number(((s.total / totalPeriod) * 100).toFixed(2)) : 0;
        
        subs.push({
          id: s.id,
          name: s.name,
          category_name: catName,
          category_color: catData.color,
          total: s.total,
          percentage_of_parent: percentageOfParent,
          percentage_of_global: percentageOfGlobal
        });
      }

      categories.push({
        id: catData.id,
        name: catData.name,
        color: catData.color,
        icon: catData.icon,
        total: catData.total,
        percentage_of_total: percentageOfTotal,
        subdivisions: subs
      });
    }

    // Sort categories descending by total
    categories.sort((a, b) => b.total - a.total);

    // NOW build sunburstOuterSlices strictly in the same sequence as sorted categories for 100% radial alignment
    const sunburstOuterSlices = [];
    for (const cat of categories) {
      let subSum = 0;
      if (cat.subdivisions && cat.subdivisions.length > 0) {
        cat.subdivisions.forEach((s, subIndex) => {
          subSum += s.total;
          sunburstOuterSlices.push({
            name: s.name,
            parent_name: cat.name,
            total: s.total,
            color: cat.color,
            sub_index: subIndex,
            percentage_of_parent: s.percentage_of_parent,
            percentage_of_global: s.percentage_of_global
          });
        });
      }

      // If there is any remainder not assigned to a subdivision, complete the arc
      const diff = cat.total - subSum;
      if (diff > 0.01) {
        sunburstOuterSlices.push({
          name: `${cat.name} (General)`,
          parent_name: cat.name,
          total: diff,
          color: cat.color,
          sub_index: 99,
          percentage_of_parent: Number(((diff / cat.total) * 100).toFixed(2)),
          percentage_of_global: totalPeriod > 0 ? Number(((diff / totalPeriod) * 100).toFixed(2)) : 0
        });
      }
    }

    // Global Top Subdivisions (Ranking)
    const topSubdivisions = Array.from(subdivisionMap.values())
      .map(s => ({
        id: s.id,
        name: s.name,
        category_name: s.category_name,
        category_color: s.category_color,
        total: s.total,
        percentage_of_global: totalPeriod > 0 ? Number(((s.total / totalPeriod) * 100).toFixed(2)) : 0
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);

    // Monthly Trend formatted for charts
    const allMonths = Object.keys(monthlyTotalTrend).sort();
    const trend = allMonths.map(m => {
      const [y, mn] = m.split('-').map(Number);
      const label = new Date(y, mn - 1, 1).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });
      const row = { month: m, label, total: monthlyTotalTrend[m] || 0 };
      for (const cat of categories) {
        row[cat.name] = (monthlyCategoryTrend[m] && monthlyCategoryTrend[m][cat.name]) || 0;
      }
      return row;
    });

    res.json({
      success: true,
      data: {
        type,
        period,
        period_label: periodLabel,
        start_month: startMonth,
        end_month: endMonth,
        total_amount: totalPeriod,
        categories_count: categories.length,
        transactions_count: transactions.length,
        categories,
        sunburst_outer_slices: sunburstOuterSlices,
        top_subdivisions: topSubdivisions,
        monthly_trend: trend
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

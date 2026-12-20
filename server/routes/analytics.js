import { Router } from 'express';
import { db } from '../db.js';
import { addMonths } from '../utils/dates.js';
import { getLiquidBalance } from '../utils/ledger.js';

const router = Router();

// SQL filter to exclude transactions created as payment of fixed expenses or installments
const NON_VARIABLE_EXPENSE_FILTER = `
  fixed_expense_id IS NULL
  AND id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
  AND id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
`;

const NON_VARIABLE_EXPENSE_FILTER_T = `
  t.fixed_expense_id IS NULL
  AND t.id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
  AND t.id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
`;

// Helper function to get commitments for any month and currency
function getMonthCommitments(targetMonth, targetCurrency) {
  const activeFEs = db.prepare('SELECT id, currency FROM fixed_expenses WHERE is_active = 1').all();
  let fTotal = 0;
  for (const fe of activeFEs) {
    const v = db.prepare(`
      SELECT amount, currency FROM fixed_expense_versions
      WHERE fixed_expense_id = ? AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC LIMIT 1
    `).get(fe.id, targetMonth, targetMonth);
    if (v && Number(v.amount) > 0) {
      const expCurrency = v.currency || fe.currency || 'ARS';
      if (expCurrency === targetCurrency) {
        fTotal += Number(v.amount);
      }
    }
  }
  let instTotal = 0;
  if (targetCurrency === 'ARS') {
    const inst = db.prepare(`
      SELECT COALESCE(SUM(installment_amount), 0) as total
      FROM installments WHERE is_active = 1 AND start_month <= ? AND end_month >= ?
    `).get(targetMonth, targetMonth);
    instTotal = inst ? Number(inst.total) : 0;
  }
  return fTotal + instTotal;
}

// Computes monthly analytics data for a specific currency
function computeMonthlyData(month, targetCurrency, includeDetails = true) {
  const todayDate = new Date().toISOString().slice(0, 10);
  const todayMonth = todayDate.slice(0, 7);
  const todayDay = parseInt(todayDate.slice(8, 10), 10);

  // 1. Transactions of the month for targetCurrency (credit notes impact parent expense month)
  const transactions = db.prepare(`
    SELECT t.*, c.name as category_name, c.color as category_color, c.type as category_type,
           s.name as subdivision_name,
           pt.date as parent_date, pt.is_microexpense as parent_is_microexpense,
           pt.description as parent_description,
           (SELECT ip.id FROM installment_payments ip WHERE ip.transaction_id = t.id LIMIT 1) as installment_payment_id,
           (SELECT fep.id FROM fixed_expense_payments fep WHERE fep.transaction_id = t.id LIMIT 1) as fixed_expense_payment_id
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN subdivisions s ON t.subdivision_id = s.id
    LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
    WHERE COALESCE(t.currency, 'ARS') = ?
      AND (
        (COALESCE(t.is_credit_note, 0) = 0 AND strftime('%Y-%m', t.date) = ?)
        OR
        (t.is_credit_note = 1 AND strftime('%Y-%m', COALESCE(pt.date, t.date)) = ?)
      )
  `).all(targetCurrency, month, month);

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
    if (tx.is_credit_note) {
      const isMicroCreditNote = Boolean(tx.is_microexpense || tx.parent_is_microexpense);
      if (isMicroCreditNote) {
        totalMicroExpenses -= amount;
        if (includeDetails) {
          const subName = tx.subdivision_name || tx.parent_description || tx.description || 'Gasto Hormiga';
          microExpensesBySubdivisionMap[subName] = (microExpensesBySubdivisionMap[subName] || 0) - amount;
        }
      } else {
        totalVariableExpenses -= amount;
      }

      if (includeDetails) {
        const catName = tx.category_name || 'Otros Gastos';
        expensesByCategoryMap[catName] = (expensesByCategoryMap[catName] || 0) - amount;
        const subName = tx.subdivision_name || 'Sin subdivisión';
        expensesBySubdivisionMap[subName] = (expensesBySubdivisionMap[subName] || 0) - amount;
      }
    } else if (tx.type === 'ingreso') {
      totalIncome += amount;
      if (includeDetails) {
        const catName = tx.category_name || 'Otros Ingresos';
        incomeByCategoryMap[catName] = (incomeByCategoryMap[catName] || 0) + amount;
        const subName = tx.subdivision_name || 'Sin subdivisión';
        incomeBySubdivisionMap[subName] = (incomeBySubdivisionMap[subName] || 0) + amount;
      }
    } else {
      // Expense
      if (tx.is_microexpense) {
        totalMicroExpenses += amount;
        microExpensesCount++;
        if (includeDetails) {
          const subName = tx.subdivision_name || tx.description || 'Gasto Hormiga';
          microExpensesBySubdivisionMap[subName] = (microExpensesBySubdivisionMap[subName] || 0) + amount;
        }
      } else if (!tx.fixed_expense_id && !tx.installment_payment_id && !tx.fixed_expense_payment_id) {
        totalVariableExpenses += amount;
      }

      if (includeDetails) {
        const catName = tx.category_name || 'Otros Gastos';
        expensesByCategoryMap[catName] = (expensesByCategoryMap[catName] || 0) + amount;
        const subName = tx.subdivision_name || 'Sin subdivisión';
        expensesBySubdivisionMap[subName] = (expensesBySubdivisionMap[subName] || 0) + amount;
      }
    }
  }

  totalVariableExpenses = Math.max(0, totalVariableExpenses);
  totalMicroExpenses = Math.max(0, totalMicroExpenses);

  // 2. Fixed Expenses for this month based on historical versions matching targetCurrency
  const activeFixedExpenses = db.prepare(`
    SELECT fe.id, fe.name, fe.category_id, fe.subdivision_id, fe.due_day, fe.currency
    FROM fixed_expenses fe
    WHERE fe.is_active = 1
  `).all();

  let regularFixedTotal = 0;
  let paidFixedExpenses = 0;
  let overdueFixedExpensesCount = 0;
  let overdueFixedExpensesAmount = 0;
  const fixedExpensesList = [];

  for (const fe of activeFixedExpenses) {
    const version = db.prepare(`
      SELECT amount, currency FROM fixed_expense_versions
      WHERE fixed_expense_id = ?
        AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC
      LIMIT 1
    `).get(fe.id, month, month);

    if (!version || Number(version.amount) <= 0) {
      continue;
    }

    const expCurrency = version.currency || fe.currency || 'ARS';
    if (expCurrency !== targetCurrency) {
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

    if (includeDetails) {
      fixedExpensesList.push({
        id: fe.id,
        name: fe.name,
        amount,
        currency: expCurrency,
        due_day: fe.due_day || 10,
        is_paid: isPaid,
        is_overdue: isOverdue,
        days_overdue: daysOverdue,
        paid_at: payment ? payment.paid_at : null
      });
    }
  }

  // Active installments for this month (only in ARS)
  let installmentFixedTotal = 0;
  if (targetCurrency === 'ARS') {
    const activeInstallments = db.prepare(`
      SELECT * FROM installments
      WHERE is_active = 1
        AND start_month <= ?
        AND end_month >= ?
    `).all(month, month);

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

      if (includeDetails) {
        fixedExpensesList.push({
          id: `inst-${inst.id}`,
          name: `${inst.description} (${inst.card_or_entity})`,
          amount: instAmount,
          currency: 'ARS',
          due_day: inst.due_day || 10,
          is_paid: isPaid,
          is_overdue: isOverdue,
          days_overdue: daysOverdue,
          paid_at: instPayment ? instPayment.paid_at : null,
          is_installment: true
        });
      }
    }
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

  // Pending commitments for today's month
  let pendingTodayMonth = 0;
  if (month === todayMonth) {
    pendingTodayMonth = pendingFixedExpenses;
  } else {
    for (const fe of activeFixedExpenses) {
      const v = db.prepare(`
        SELECT amount, currency FROM fixed_expense_versions
        WHERE fixed_expense_id = ? AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC LIMIT 1
      `).get(fe.id, todayMonth, todayMonth);
      if (v && Number(v.amount) > 0) {
        const expCurrency = v.currency || fe.currency || 'ARS';
        if (expCurrency === targetCurrency) {
          const p = db.prepare('SELECT status FROM fixed_expense_payments WHERE fixed_expense_id = ? AND month = ?').get(fe.id, todayMonth);
          if (!p || p.status !== 'paid') pendingTodayMonth += Number(v.amount);
        }
      }
    }
    if (targetCurrency === 'ARS') {
      const todayInsts = db.prepare('SELECT id, installment_amount FROM installments WHERE is_active = 1 AND start_month <= ? AND end_month >= ?').all(todayMonth, todayMonth);
      for (const inst of todayInsts) {
        const ip = db.prepare('SELECT status FROM installment_payments WHERE installment_id = ? AND month = ?').get(inst.id, todayMonth);
        if (!ip || ip.status !== 'paid') pendingTodayMonth += Number(inst.installment_amount);
      }
    }
  }

  // Real balance as of today for targetCurrency
  const incUpToToday = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date <= ? AND COALESCE(currency, 'ARS') = ?").get(todayDate, targetCurrency);
  const expUpToToday = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND date <= ? AND COALESCE(currency, 'ARS') = ?").get(todayDate, targetCurrency);
  const initKey = targetCurrency === 'USD' ? 'initial_balance_usd' : 'initial_balance';
  const initialBalanceRow = db.prepare("SELECT value FROM settings WHERE key = ?").get(initKey);
  const initialBalance = initialBalanceRow ? parseFloat(initialBalanceRow.value) || 0 : 0;
  const currentBalance = getLiquidBalance(targetCurrency, todayDate);

  // Booked transactions remaining in the current month
  const bookedRemainingIncTodayMonth = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date > ? AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?").get(todayDate, todayMonth, targetCurrency);
  const bookedRemainingExpTodayMonth = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND date > ? AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?`).get(todayDate, todayMonth, targetCurrency);
  const todayMonthEndBalance = currentBalance - pendingTodayMonth + Number(bookedRemainingIncTodayMonth.total) - Number(bookedRemainingExpTodayMonth.total);

  let projectedMonthBalance = currentBalance;
  if (month === todayMonth) {
    projectedMonthBalance = todayMonthEndBalance;
  } else if (month < todayMonth) {
    const [pYear, pM] = month.split('-').map(Number);
    const lastDay = new Date(pYear, pM, 0).getDate();
    const lastDateOfPastMonth = `${month}-${String(lastDay).padStart(2, '0')}`;
    projectedMonthBalance = getLiquidBalance(targetCurrency, lastDateOfPastMonth);
  } else {
    let running = todayMonthEndBalance;
    let curr = addMonths(todayMonth, 1);
    while (curr <= month) {
      const comm = getMonthCommitments(curr, targetCurrency);
      const bookedInc = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?").get(curr, targetCurrency);
      const bookedExp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?`).get(curr, targetCurrency);
      running = running - comm + Number(bookedInc.total) - Number(bookedExp.total);
      curr = addMonths(curr, 1);
    }
    projectedMonthBalance = running;
  }

  // Next month balance for reference
  const nextMonthStr = addMonths(todayMonth, 1);
  const nextMonthCommitments = getMonthCommitments(nextMonthStr, targetCurrency);
  const nextMonthBookedInc = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?").get(nextMonthStr, targetCurrency);
  const nextMonthBookedExp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?`).get(nextMonthStr, targetCurrency);
  const projectedNextMonthBalance = todayMonthEndBalance - nextMonthCommitments + Number(nextMonthBookedInc.total) - Number(nextMonthBookedExp.total);

  const summary = {
    currency: targetCurrency,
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
  };

  if (!includeDetails) {
    return { summary };
  }

  // 3. Historical trend (last 6 months) for targetCurrency
  const historyMonths = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(year, m - 1 - i, 1);
    const hMonth = d.toISOString().slice(0, 7);

    const incRow = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as total FROM transactions
      WHERE type = 'ingreso' AND COALESCE(is_credit_note, 0) = 0 AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?
    `).get(hMonth, targetCurrency);

    const varExpRow = db.prepare(`
      SELECT COALESCE(SUM(
        CASE WHEN COALESCE(t.is_credit_note, 0) = 1 THEN -t.amount ELSE t.amount END
      ), 0) as total
      FROM transactions t
      LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
      WHERE COALESCE(t.currency, 'ARS') = ?
        AND (
          (t.type = 'gasto' AND COALESCE(t.is_credit_note, 0) = 0 AND ${NON_VARIABLE_EXPENSE_FILTER_T} AND strftime('%Y-%m', t.date) = ?)
          OR
          (t.is_credit_note = 1 AND strftime('%Y-%m', COALESCE(pt.date, t.date)) = ?)
        )
    `).get(targetCurrency, hMonth, hMonth);

    let fixedTotalH = 0;
    for (const fe of activeFixedExpenses) {
      const v = db.prepare(`
        SELECT amount, currency FROM fixed_expense_versions
        WHERE fixed_expense_id = ?
          AND effective_from <= ?
          AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC
        LIMIT 1
      `).get(fe.id, hMonth, hMonth);
      if (v && Number(v.amount) > 0) {
        const expCurrency = v.currency || fe.currency || 'ARS';
        if (expCurrency === targetCurrency) {
          fixedTotalH += Number(v.amount);
        }
      }
    }

    if (targetCurrency === 'ARS') {
      const pastInstallments = db.prepare(`
        SELECT COALESCE(SUM(installment_amount), 0) as total
        FROM installments
        WHERE is_active = 1 AND start_month <= ? AND end_month >= ?
      `).get(hMonth, hMonth);
      if (pastInstallments) {
        fixedTotalH += Number(pastInstallments.total);
      }
    }

    const hTotalExpenses = Math.max(0, Number(varExpRow.total)) + fixedTotalH;
    historyMonths.push({
      month: hMonth,
      label: d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }),
      income: Number(incRow.total),
      expenses: hTotalExpenses,
      net: Number(incRow.total) - hTotalExpenses
    });
  }

  return {
    summary,
    ant_metrics: {
      total: totalMicroExpenses,
      count: microExpensesCount,
      daily_average: Math.round(dailyAverageMicro),
      projected_monthly: Math.round(projectedMicro),
      percentage_of_expenses: totalExpenses > 0 ? ((totalMicroExpenses / totalExpenses) * 100).toFixed(1) : 0,
      breakdown: Object.entries(microExpensesBySubdivisionMap).filter(([, value]) => value > 0).map(([name, value]) => ({ name, value }))
    },
    breakdowns: {
      income_by_category: Object.entries(incomeByCategoryMap).filter(([, value]) => value > 0).map(([name, value]) => ({ name, value })),
      income_by_subdivision: Object.entries(incomeBySubdivisionMap).filter(([, value]) => value > 0).map(([name, value]) => ({ name, value })),
      expenses_by_category: Object.entries(expensesByCategoryMap).filter(([, value]) => value > 0).map(([name, value]) => ({ name, value })),
      expenses_by_subdivision: Object.entries(expensesBySubdivisionMap).filter(([, value]) => value > 0).map(([name, value]) => ({ name, value }))
    },
    fixed_expenses_status: fixedExpensesList,
    history: historyMonths
  };
}

// GET /api/analytics/monthly?month=YYYY-MM&currency=ARS|USD
router.get('/monthly', (req, res) => {
  try {
    const month = req.query.month || new Date().toISOString().slice(0, 7);
    const currency = req.query.currency === 'USD' ? 'USD' : 'ARS';
    const counterpartCurrency = currency === 'USD' ? 'ARS' : 'USD';

    const mainData = computeMonthlyData(month, currency, true);
    const counterpartData = computeMonthlyData(month, counterpartCurrency, false);

    res.json({
      success: true,
      data: {
        month,
        currency,
        summary: mainData.summary,
        counterpart_summary: counterpartData.summary,
        ant_metrics: mainData.ant_metrics,
        breakdowns: mainData.breakdowns,
        fixed_expenses_status: mainData.fixed_expenses_status,
        history: mainData.history
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/analytics/projection?month=YYYY-MM&months_ahead=6&base_income=500000&mode=realistic&variable_expense=400000&currency=ARS|USD
router.get('/projection', (req, res) => {
  try {
    const startMonth = req.query.month || new Date().toISOString().slice(0, 7);
    const monthsAhead = Math.min(Math.max(parseInt(req.query.months_ahead, 10) || 6, 1), 24);
    const currency = req.query.currency === 'USD' ? 'USD' : 'ARS';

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
    const incomeRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date <= ? AND COALESCE(currency, 'ARS') = ?").get(todayDate, currency);
    const expenseRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND date <= ? AND COALESCE(currency, 'ARS') = ?").get(todayDate, currency);
    const initKey = currency === 'USD' ? 'initial_balance_usd' : 'initial_balance';
    const initialBalanceRow = db.prepare("SELECT value FROM settings WHERE key = ?").get(initKey);
    const savedBaseIncomeRow = db.prepare("SELECT value FROM settings WHERE key = ?").get(currency === 'USD' ? 'projected_base_income_usd' : 'projected_base_income');
    const savedVariableExpenseRow = db.prepare("SELECT value FROM settings WHERE key = ?").get(currency === 'USD' ? 'projected_variable_expense_usd' : 'projected_variable_expense');

    const initialBalance = initialBalanceRow ? parseFloat(initialBalanceRow.value) || 0 : 0;
    const totalIncomeAllTime = Number(incomeRow.total);
    const totalExpensesAllTime = Number(expenseRow.total);
    const currentBalance = getLiquidBalance(currency, todayDate);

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
          WHERE t.type = 'ingreso' AND COALESCE(t.is_credit_note, 0) = 0 AND strftime('%Y-%m', t.date) = ?
            AND (c.name LIKE '%Sueldo%' OR t.description LIKE '%Sueldo%')
            AND COALESCE(t.currency, 'ARS') = ?
        `).get(startMonth, currency);

        if (salaryTx && Number(salaryTx.total) > 0) {
          baseIncome = Number(salaryTx.total);
        } else {
          const curMonthInc = db.prepare(`
            SELECT COALESCE(SUM(amount), 0) as total
            FROM transactions
            WHERE type = 'ingreso' AND COALESCE(is_credit_note, 0) = 0 AND strftime('%Y-%m', date) = ?
              AND COALESCE(currency, 'ARS') = ?
          `).get(startMonth, currency);
          baseIncome = Number(curMonthInc.total) > 0 ? Number(curMonthInc.total) : (currency === 'USD' ? 500 : 500000);
        }
      }
    }

    // 3. Calculate historical variable (non-fixed) expenses average for last 3 and 6 months (netting credit notes by effective month)
    const varHistoryStmt = db.prepare(`
      SELECT COALESCE(SUM(
        CASE WHEN COALESCE(t.is_credit_note, 0) = 1 THEN -t.amount ELSE t.amount END
      ), 0) as total
      FROM transactions t
      LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
      WHERE COALESCE(t.currency, 'ARS') = ?
        AND (
          (t.type = 'gasto' AND COALESCE(t.is_credit_note, 0) = 0 AND ${NON_VARIABLE_EXPENSE_FILTER_T} AND strftime('%Y-%m', t.date) = ?)
          OR
          (t.is_credit_note = 1 AND strftime('%Y-%m', COALESCE(pt.date, t.date)) = ?)
        )
    `);

    const recentVariableHistory = [];
    let sumVar3m = 0;
    let countVar3m = 0;

    for (let k = 1; k <= 3; k++) {
      const hM = addMonths(startMonth, -k);
      const varExp = varHistoryStmt.get(currency, hM, hM);
      const val = Math.max(0, Number(varExp.total));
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
      const varExp = varHistoryStmt.get(currency, hM, hM);
      const val = Math.max(0, Number(varExp.total));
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
      SELECT fe.id, fe.name, fe.category_id, fe.subdivision_id, fe.currency
      FROM fixed_expenses fe
      WHERE fe.is_active = 1
    `).all();

    let pendingStartMonth = 0;
    for (const fe of activeFixedExpenses) {
      const version = db.prepare(`
        SELECT amount, currency FROM fixed_expense_versions
        WHERE fixed_expense_id = ? AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC LIMIT 1
      `).get(fe.id, startMonth, startMonth);
      if (version && Number(version.amount) > 0) {
        const expCurrency = version.currency || fe.currency || 'ARS';
        if (expCurrency !== currency) continue;
        const payment = db.prepare(`SELECT status FROM fixed_expense_payments WHERE fixed_expense_id = ? AND month = ?`).get(fe.id, startMonth);
        if (!payment || payment.status !== 'paid') {
          pendingStartMonth += Number(version.amount);
        }
      }
    }
    const startInst = currency === 'ARS' ? db.prepare(`
      SELECT id, installment_amount FROM installments WHERE is_active = 1 AND start_month <= ? AND end_month >= ?
    `).all(startMonth, startMonth) : [];
    for (const inst of startInst) {
      const ip = db.prepare(`SELECT status FROM installment_payments WHERE installment_id = ? AND month = ?`).get(inst.id, startMonth);
      if (!ip || ip.status !== 'paid') {
        pendingStartMonth += Number(inst.installment_amount);
      }
    }

    let endOfStartMonthBalance = currentBalance - pendingStartMonth;
    if (startMonth === todayMonth) {
      const bookedRemainingInc = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date > ? AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?").get(todayDate, startMonth, currency);
      const bookedRemainingExp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND date > ? AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?`).get(todayDate, startMonth, currency);
      endOfStartMonthBalance = currentBalance - pendingStartMonth + Number(bookedRemainingInc.total) - Number(bookedRemainingExp.total);
    } else if (startMonth < todayMonth) {
      const [sYear, sM] = startMonth.split('-').map(Number);
      const sLastDay = new Date(sYear, sM, 0).getDate();
      const lastDateOfStartMonth = `${startMonth}-${String(sLastDay).padStart(2, '0')}`;
      endOfStartMonthBalance = getLiquidBalance(currency, lastDateOfStartMonth);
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
          SELECT amount, currency FROM fixed_expense_versions
          WHERE fixed_expense_id = ?
            AND effective_from <= ?
            AND (effective_to IS NULL OR effective_to >= ?)
          ORDER BY effective_from DESC
          LIMIT 1
        `).get(fe.id, targetMonth, targetMonth);

        if (version && Number(version.amount) > 0) {
          const expCurrency = version.currency || fe.currency || 'ARS';
          if (expCurrency !== currency) continue;
          const amt = Number(version.amount);
          fixedTotal += amt;
          fixedItems.push({ id: fe.id, name: fe.name, amount: amt, currency: expCurrency });
        }
      }

      // Installments active for targetMonth (only ARS)
      const activeInstallments = currency === 'ARS' ? db.prepare(`
        SELECT * FROM installments
        WHERE is_active = 1
          AND start_month <= ?
          AND end_month >= ?
      `).all(targetMonth, targetMonth) : [];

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
          const booked = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?").get(targetMonth, currency);
          const bookedExp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND ${NON_VARIABLE_EXPENSE_FILTER} AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = ?`).get(targetMonth, currency);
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
        currency,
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

// GET /api/analytics/distribution?type=gasto&period=3m&from=YYYY-MM&to=YYYY-MM&month=YYYY-MM&currency=ARS|USD
router.get('/distribution', (req, res) => {
  try {
    const type = req.query.type === 'ingreso' ? 'ingreso' : 'gasto';
    const period = req.query.period || '3m';
    const baseMonth = req.query.month || new Date().toISOString().slice(0, 7);
    const currency = req.query.currency === 'USD' ? 'USD' : 'ARS';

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

    // 1. Fetch transactions within range for currency (credit notes never count as income; they net expenses in effective month)
    let sql = '';
    const params = [];

    if (type === 'ingreso') {
      sql = `
        SELECT t.*,
               t.date AS effective_date,
               NULL AS parent_description,
               0 AS parent_is_microexpense,
               c.id as cat_id, c.name as category_name, c.color as category_color, c.icon as category_icon,
               s.id as sub_id, s.name as subdivision_name
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.id
        LEFT JOIN subdivisions s ON t.subdivision_id = s.id
        WHERE t.type = 'ingreso' AND COALESCE(t.is_credit_note, 0) = 0 AND COALESCE(t.currency, 'ARS') = ?
      `;
      params.push(currency);
      if (startMonth && endMonth) {
        sql += ` AND strftime('%Y-%m', t.date) >= ? AND strftime('%Y-%m', t.date) <= ?`;
        params.push(startMonth, endMonth);
      }
      sql += ` ORDER BY t.date DESC`;
    } else {
      sql = `
        SELECT t.*,
               COALESCE(pt.date, t.date) AS effective_date,
               pt.description AS parent_description,
               pt.is_microexpense AS parent_is_microexpense,
               c.id as cat_id, c.name as category_name, c.color as category_color, c.icon as category_icon,
               s.id as sub_id, s.name as subdivision_name
        FROM transactions t
        LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
        LEFT JOIN categories c ON t.category_id = c.id
        LEFT JOIN subdivisions s ON t.subdivision_id = s.id
        WHERE COALESCE(t.currency, 'ARS') = ?
          AND (
            (t.type = 'gasto' AND COALESCE(t.is_credit_note, 0) = 0)
            OR
            (t.is_credit_note = 1)
          )
      `;
      params.push(currency);
      if (startMonth && endMonth) {
        sql += ` AND strftime('%Y-%m', COALESCE(pt.date, t.date)) >= ? AND strftime('%Y-%m', COALESCE(pt.date, t.date)) <= ?`;
        params.push(startMonth, endMonth);
      }
      sql += ` ORDER BY effective_date DESC, t.id DESC`;
    }

    const transactions = db.prepare(sql).all(...params);

    const categoryMap = new Map();
    const subdivisionMap = new Map();
    const monthlyCategoryTrend = {};
    const monthlyTotalTrend = {};

    for (const tx of transactions) {
      const rawAmount = Number(tx.amount) || 0;
      const signedAmount = (type === 'gasto' && tx.is_credit_note) ? -rawAmount : rawAmount;

      const txMonth = (tx.effective_date || tx.date).slice(0, 7);
      if (!monthlyCategoryTrend[txMonth]) monthlyCategoryTrend[txMonth] = {};
      if (!monthlyTotalTrend[txMonth]) monthlyTotalTrend[txMonth] = 0;
      monthlyTotalTrend[txMonth] += signedAmount;

      // Category key & details
      const catId = tx.cat_id || 0;
      const catName = tx.category_name || (type === 'ingreso' ? 'Otros Ingresos' : 'Otros Gastos');
      const catColor = tx.category_color || '#94a3b8';
      const catIcon = tx.category_icon || 'Tag';

      monthlyCategoryTrend[txMonth][catName] = (monthlyCategoryTrend[txMonth][catName] || 0) + signedAmount;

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
      catEntry.total += signedAmount;

      // Subdivision key & details
      const subId = tx.sub_id || 0;
      const isMicro = Boolean(tx.is_microexpense || tx.parent_is_microexpense);
      const subName = tx.subdivision_name || (isMicro ? (tx.parent_description || tx.description || 'Gasto Hormiga') : 'Sin subdivisión');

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
      subEntry.total += signedAmount;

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
      subdivisionMap.get(globalSubKey).total += signedAmount;
    }

    // Filter out categories whose net total is <= 0 and recompute totalPeriod cleanly
    const positiveCategoriesRaw = Array.from(categoryMap.entries()).filter(([, catData]) => catData.total > 0);
    const totalPeriod = positiveCategoriesRaw.reduce((acc, [, catData]) => acc + catData.total, 0);

    // Convert categoryMap and calculate percentages
    const categories = [];

    for (const [catName, catData] of positiveCategoriesRaw) {
      const percentageOfTotal = totalPeriod > 0 ? Number(((catData.total / totalPeriod) * 100).toFixed(2)) : 0;
      const subs = [];

      const sortedSubs = Array.from(catData.subdivisions.values())
        .filter((s) => s.total > 0)
        .sort((a, b) => b.total - a.total);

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
      .filter(s => s.total > 0)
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
      const row = { month: m, label, total: Math.max(0, monthlyTotalTrend[m] || 0) };
      for (const cat of categories) {
        row[cat.name] = Math.max(0, (monthlyCategoryTrend[m] && monthlyCategoryTrend[m][cat.name]) || 0);
      }
      return row;
    });

    res.json({
      success: true,
      data: {
        currency,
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

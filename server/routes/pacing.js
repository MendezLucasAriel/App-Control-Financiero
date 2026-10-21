import { Router } from 'express';
import { db } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { todayISO } from '../utils/validation.js';

const router = Router();

/**
 * Returns previous calendar month in YYYY-MM format.
 * @param {string} monthStr - 'YYYY-MM'
 * @returns {string} 'YYYY-MM'
 */
function getPreviousMonth(monthStr) {
  const [yStr, mStr] = monthStr.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

/**
 * Returns total days count for a given YYYY-MM month.
 * @param {string} monthStr - 'YYYY-MM'
 * @returns {number}
 */
function getDaysInMonth(monthStr) {
  const [yStr, mStr] = monthStr.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  return new Date(y, m, 0).getDate();
}

/**
 * GET /
 * Expense pacing and month-end projection engine.
 */
router.get('/', (req, res) => {
  try {
    const today = todayISO();
    const curMonth = today.slice(0, 7);

    // 1. Validate & resolve query params
    let month = req.query.month;
    if (!month || typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      month = curMonth;
    }

    const currency = req.query.currency ? String(req.query.currency).trim().toUpperCase() : 'ARS';
    if (currency !== 'ARS' && currency !== 'USD') {
      return res.status(400).json({ success: false, error: 'Moneda no soportada' });
    }

    // 2. Days and time progress
    const D = getDaysInMonth(month);
    let d;
    if (month === curMonth) {
      d = parseInt(today.slice(8, 10), 10);
    } else if (month < curMonth) {
      d = D;
    } else {
      d = 0;
    }

    const remaining = D - d;
    const progress_pct = d === 0 ? 0 : Math.min(100, roundMoney((d / D) * 100, 'ARS'));

    // 3. Pure variable expenses accumulated (V_t)
    const startDate = `${month}-01`;
    const endDate = month === curMonth ? today : (month < curMonth ? `${month}-${String(D).padStart(2, '0')}` : startDate);

    let V_t = 0;
    if (d > 0) {
      const varTxRow = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) as total
        FROM transactions
        WHERE type = 'gasto'
          AND currency = ?
          AND date >= ? AND date <= ?
          AND fixed_expense_id IS NULL
          AND id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
          AND id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
      `).get(currency, startDate, endDate);

      V_t = roundMoney(varTxRow ? varTxRow.total : 0, currency);
    }

    // 4. Historical 3-month benchmark (B_3m)
    const prev1 = getPreviousMonth(month);
    const prev2 = getPreviousMonth(prev1);
    const prev3 = getPreviousMonth(prev2);
    const previousMonths = [prev3, prev2, prev1];

    const varExpStmt = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as total
      FROM transactions
      WHERE type = 'gasto'
        AND currency = ?
        AND date >= ? AND date <= ?
        AND fixed_expense_id IS NULL
        AND id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
        AND id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
    `);

    let sumBenchmark = 0;
    let mesesConDatos = 0;

    for (const pm of previousMonths) {
      const pDays = getDaysInMonth(pm);
      const pStart = `${pm}-01`;
      const pEnd = `${pm}-${String(pDays).padStart(2, '0')}`;
      const pRow = varExpStmt.get(currency, pStart, pEnd);
      const mTotal = pRow ? Number(pRow.total) : 0;
      if (mTotal > 0) {
        sumBenchmark += mTotal;
        mesesConDatos++;
      }
    }

    const B_3m = mesesConDatos > 0 ? roundMoney(sumBenchmark / mesesConDatos, currency) : null;

    // 5. Fixed commitments (C_m)
    const fixedRow = db.prepare(`
      SELECT COALESCE(SUM(fev.amount), 0) as total
      FROM fixed_expense_versions fev
      JOIN fixed_expenses fe ON fe.id = fev.fixed_expense_id
      WHERE fe.is_active = 1
        AND fev.currency = ?
        AND fev.effective_from <= ?
        AND (fev.effective_to IS NULL OR fev.effective_to >= ?)
    `).get(currency, month, month);
    const fixedExpensesTotal = fixedRow ? Number(fixedRow.total) : 0;

    let installmentsTotal = 0;
    if (currency === 'ARS') {
      const instRow = db.prepare(`
        SELECT COALESCE(SUM(installment_amount), 0) as total
        FROM installments
        WHERE is_active = 1
          AND start_month <= ?
          AND end_month >= ?
      `).get(month, month);
      installmentsTotal = instRow ? Number(instRow.total) : 0;
    }

    const C_m = roundMoney(fixedExpensesTotal + installmentsTotal, currency);

    // 6. Variable projection at month end (V_proy)
    let V_proy;
    if (d === D) {
      V_proy = V_t;
    } else if (d === 0) {
      V_proy = (B_3m !== null && B_3m > 0) ? B_3m : 0;
    } else {
      const V_lin = (V_t / d) * D;
      if (B_3m !== null && B_3m > 0) {
        if (d === 1) {
          V_proy = (0.2 * V_lin) + (0.8 * B_3m);
        } else if (d === 2) {
          V_proy = (0.5 * V_lin) + (0.5 * B_3m);
        } else if (d === 3) {
          V_proy = (0.7 * V_lin) + (0.3 * B_3m);
        } else {
          V_proy = V_lin;
        }
      } else {
        V_proy = V_lin;
      }
    }
    V_proy = roundMoney(V_proy, currency);

    // 7. Totals & pacing traffic light
    const G_act = roundMoney(C_m + V_t, currency);
    const G_proy = roundMoney(C_m + V_proy, currency);
    const benchmark_total = B_3m !== null ? roundMoney(C_m + B_3m, currency) : null;
    const V_esp = (B_3m !== null && B_3m > 0) ? roundMoney((B_3m / D) * d, currency) : null;
    const daily_average = d > 0 ? roundMoney(V_t / d, currency) : 0;

    let ratio_pct = null;
    let delta_pct = null;
    let status = 'under_control';

    if (B_3m !== null && B_3m > 0) {
      ratio_pct = Math.round((V_proy / B_3m) * 1000) / 10;
      delta_pct = Math.round(((V_proy - B_3m) / B_3m) * 1000) / 10;
      if (ratio_pct > 115) {
        status = 'danger';
      } else if (ratio_pct > 100) {
        status = 'warning';
      } else {
        status = 'under_control';
      }
    }

    // 8. Return payload
    res.json({
      success: true,
      data: {
        month,
        currency,
        days: {
          total: D,
          elapsed: d,
          remaining,
          progress_pct
        },
        variable_expenses: {
          accumulated: V_t,
          projected: V_proy,
          daily_average,
          benchmark_3m: B_3m,
          expected_to_date: V_esp
        },
        fixed_commitments: {
          fixed_expenses: roundMoney(fixedExpensesTotal, currency),
          installments: roundMoney(installmentsTotal, currency),
          total: C_m
        },
        total_monthly: {
          current_spent: G_act,
          projected_total: G_proy,
          benchmark_total
        },
        pacing: {
          ratio_pct,
          delta_pct,
          status
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

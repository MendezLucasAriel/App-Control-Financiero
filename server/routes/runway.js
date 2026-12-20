import { Router } from 'express';
import { db } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { todayISO } from '../utils/validation.js';
import { getAllBalances } from '../utils/ledger.js';
import { getLatestRate, getUsdtUsdRate } from '../services/accountQueries.js';

const router = Router();

// Prepared statements for monthly commitments
const fixedStmt = db.prepare(`
  SELECT fev.amount, fev.currency, fe.id as fixed_expense_id, fep.status as payment_status
  FROM fixed_expense_versions fev
  JOIN fixed_expenses fe ON fe.id = fev.fixed_expense_id
  LEFT JOIN fixed_expense_payments fep
    ON fep.fixed_expense_id = fe.id AND fep.month = ?
  WHERE fe.is_active = 1
    AND fev.effective_from <= ?
    AND (fev.effective_to IS NULL OR fev.effective_to >= ?)
`);

const installmentsStmt = db.prepare(`
  SELECT i.installment_amount, i.total_installments, i.start_month, i.end_month, ip.status as payment_status
  FROM installments i
  LEFT JOIN installment_payments ip
    ON ip.installment_id = i.id AND ip.month = ?
  WHERE i.is_active = 1
    AND i.start_month <= ?
    AND i.end_month >= ?
`);

/**
 * Generate a sequence of months in YYYY-MM format starting from startMonthStr.
 */
function getProjectionMonths(startMonthStr, count) {
  const [yearStr, monthStr] = startMonthStr.split('-');
  let year = parseInt(yearStr, 10);
  let month = parseInt(monthStr, 10);
  const months = [];
  for (let i = 0; i < count; i++) {
    const formatted = `${year}-${String(month).padStart(2, '0')}`;
    months.push(formatted);
    month++;
    if (month > 12) {
      month = 1;
      year++;
    }
  }
  return months;
}

/**
 * Determine runway status semaphore based on available months.
 */
function getRunwayStatus(months) {
  if (months < 3) return 'danger';
  if (months <= 6) return 'warning';
  return 'healthy';
}

/**
 * GET /api/runway
 * Query params:
 * - mode: 'ars' (default) | 'consolidated'
 * - months_ahead: integer (default 24, min 1, max 60)
 * - start_month / month: optional YYYY-MM override
 */
router.get('/', (req, res) => {
  try {
    const mode = req.query.mode === 'consolidated' ? 'consolidated' : 'ars';

    let monthsAhead = parseInt(req.query.months_ahead, 10);
    if (isNaN(monthsAhead) || monthsAhead < 1) {
      monthsAhead = 24;
    } else if (monthsAhead > 60) {
      monthsAhead = 60;
    }

    let startMonth = req.query.start_month || req.query.month;
    if (!startMonth || !/^\d{4}-\d{2}$/.test(startMonth)) {
      startMonth = todayISO().slice(0, 7);
    }

    // 1. Current liquid capital
    const activeAccounts = db.prepare(`
      SELECT id, name, type
      FROM accounts
      WHERE is_active = 1
    `).all();

    const liquidTypes = new Set(['cash', 'bank', 'wallet', 'broker']);
    const liquidAccounts = activeAccounts.filter(acc => liquidTypes.has(acc.type));

    const allBalances = getAllBalances(todayISO());

    let rawArs = 0;
    let rawUsd = 0;
    let rawUsdt = 0;

    for (const acc of liquidAccounts) {
      const b = allBalances[acc.id] || {};
      rawArs += Number(b.ARS || 0);
      rawUsd += Number(b.USD || 0);
      rawUsdt += Number(b.USDT || 0);
    }

    const ars = roundMoney(rawArs, 'ARS');
    const usd = roundMoney(rawUsd, 'USD');
    const usdt = roundMoney(rawUsdt, 'USDT');

    const latestCcl = getLatestRate('ccl');
    const cclRate = (latestCcl && Number(latestCcl.ars_per_usd) > 0)
      ? Number(latestCcl.ars_per_usd)
      : 1200;
    const usdtUsdRate = Number(getUsdtUsdRate() || 1);

    let total_effective = 0;
    if (mode === 'consolidated') {
      total_effective = roundMoney(ars + ((usd + (usdt * usdtUsdRate)) * cclRate), 'ARS');
    } else {
      total_effective = roundMoney(ars, 'ARS');
    }

    const liquid_capital = {
      ars,
      usd,
      usdt,
      ccl_rate: cclRate,
      total_effective
    };

    // 2. Projected monthly commitments & runway simulation
    const projectionMonths = getProjectionMonths(startMonth, monthsAhead);
    const monthly_commitments = [];

    let currentLiquidity = total_effective;
    let hasBroken = false;
    let runway_months = monthsAhead;
    let break_date = null;

    if (currentLiquidity <= 0) {
      hasBroken = true;
      runway_months = 0;
      break_date = todayISO();
    }

    for (let i = 0; i < projectionMonths.length; i++) {
      const m = projectionMonths[i];

      // Fixed expenses (excludes commitments already paid for month m)
      const fixedRows = fixedStmt.all(m, m, m);
      let fixedSum = 0;
      let paidFixedSum = 0;
      for (const fev of fixedRows) {
        let amountInArs = 0;
        if (fev.currency === 'ARS') {
          amountInArs = Number(fev.amount || 0);
        } else if (mode === 'consolidated') {
          if (fev.currency === 'USD') {
            amountInArs = Number(fev.amount || 0) * cclRate;
          } else if (fev.currency === 'USDT') {
            amountInArs = Number(fev.amount || 0) * usdtUsdRate * cclRate;
          }
        }

        if (fev.payment_status === 'paid') {
          paidFixedSum += amountInArs;
        } else {
          fixedSum += amountInArs;
        }
      }
      const fixed_expenses = roundMoney(fixedSum, 'ARS');
      const paid_fixed_expenses = roundMoney(paidFixedSum, 'ARS');

      // Installments (excludes installments already paid for month m)
      const installmentRows = installmentsStmt.all(m, m, m);
      let installmentSum = 0;
      let paidInstallmentSum = 0;
      for (const inst of installmentRows) {
        const amount = Number(inst.installment_amount || 0);
        if (inst.payment_status === 'paid') {
          paidInstallmentSum += amount;
        } else {
          installmentSum += amount;
        }
      }
      const installments = roundMoney(installmentSum, 'ARS');
      const paid_installments = roundMoney(paidInstallmentSum, 'ARS');

      const total = roundMoney(fixed_expenses + installments, 'ARS');
      const remaining_liquidity = roundMoney(currentLiquidity - total, 'ARS');

      monthly_commitments.push({
        month: m,
        fixed_expenses,
        paid_fixed_expenses,
        installments,
        paid_installments,
        total,
        total_commitments: total,
        remaining_liquidity
      });

      if (!hasBroken && remaining_liquidity <= 0) {
        hasBroken = true;
        const fraction = total > 0 ? Math.max(0, currentLiquidity / total) : 0;
        runway_months = Number((i + fraction).toFixed(1));
        const day = Math.max(1, Math.min(28, Math.floor(fraction * 30) || 1));
        break_date = `${m}-${String(day).padStart(2, '0')}`;
      }

      currentLiquidity = remaining_liquidity;
    }

    const status = getRunwayStatus(runway_months);

    res.json({
      success: true,
      data: {
        mode,
        liquid_capital,
        runway_months,
        break_date,
        status,
        monthly_commitments
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

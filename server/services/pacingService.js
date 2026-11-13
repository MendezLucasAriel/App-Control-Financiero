import { db } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { todayISO } from '../utils/validation.js';

/**
 * Returns previous calendar month in YYYY-MM format.
 * @param {string} monthStr - 'YYYY-MM'
 * @returns {string} 'YYYY-MM'
 */
export function getPreviousMonth(monthStr) {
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
export function getDaysInMonth(monthStr) {
  const [yStr, mStr] = monthStr.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  return new Date(y, m, 0).getDate();
}

/**
 * Formats a numeric currency amount for display in messages.
 * @param {number} amount
 * @param {string} currency - 'ARS' | 'USD'
 * @returns {string}
 */
export function formatMoney(amount, currency = 'ARS') {
  try {
    if (currency === 'USD') {
      const formatted = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount || 0);
      return `US$ ${formatted}`;
    }
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(amount || 0);
  } catch {
    return currency === 'USD' ? `US$ ${Number(amount || 0).toLocaleString('es-AR')}` : `$${Number(amount || 0).toLocaleString('es-AR')}`;
  }
}

/**
 * Core Pacing and month-end projection engine for variable expenses.
 * 
 * @param {object} dbInstance - SQLite database instance (defaults to db)
 * @param {object} [options]
 * @param {string} [options.month] - 'YYYY-MM'
 * @param {string} [options.currency='ARS'] - 'ARS' | 'USD'
 * @param {string} [options.todayStr] - 'YYYY-MM-DD'
 * @returns {object} Pacing calculation result
 */
export function calculatePacing(dbInstance = db, options = {}) {
  const today = options.todayStr || todayISO();
  const curMonth = today.slice(0, 7);

  // 1. Validate & resolve month
  let month = options.month;
  if (!month || typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    month = curMonth;
  }

  // 2. Validate currency
  const currency = options.currency ? String(options.currency).trim().toUpperCase() : 'ARS';
  if (currency !== 'ARS' && currency !== 'USD') {
    throw new Error('Moneda no soportada');
  }

  // 3. Days and time progress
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

  // 4. Pure variable expenses accumulated (V_t), netting credit notes in effective month
  const startDate = `${month}-01`;
  const endDate = month === curMonth ? today : (month < curMonth ? `${month}-${String(D).padStart(2, '0')}` : startDate);

  let V_t = 0;
  if (d > 0) {
    const varTxRow = dbInstance.prepare(`
      SELECT COALESCE(SUM(
        CASE WHEN COALESCE(t.is_credit_note, 0) = 1 THEN -t.amount ELSE t.amount END
      ), 0) as total
      FROM transactions t
      LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
      WHERE COALESCE(t.currency, 'ARS') = ?
        AND (
          (t.type = 'gasto' AND COALESCE(t.is_credit_note, 0) = 0
           AND t.date >= ? AND t.date <= ?
           AND t.fixed_expense_id IS NULL
           AND t.id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
           AND t.id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL))
          OR
          (t.is_credit_note = 1
           AND (
             CASE
               WHEN t.parent_transaction_id IS NOT NULL AND strftime('%Y-%m', pt.date) <> strftime('%Y-%m', t.date)
               THEN pt.date
               ELSE t.date
             END
           ) >= ?
           AND (
             CASE
               WHEN t.parent_transaction_id IS NOT NULL AND strftime('%Y-%m', pt.date) <> strftime('%Y-%m', t.date)
               THEN pt.date
               ELSE t.date
             END
           ) <= ?)
        )
    `).get(currency, startDate, endDate, startDate, endDate);

    V_t = Math.max(0, roundMoney(varTxRow ? varTxRow.total : 0, currency));
  }

  // 5. Historical 3-month benchmark (B_3m), netting credit notes in effective month
  const prev1 = getPreviousMonth(month);
  const prev2 = getPreviousMonth(prev1);
  const prev3 = getPreviousMonth(prev2);
  const previousMonths = [prev3, prev2, prev1];

  const varExpStmt = dbInstance.prepare(`
    SELECT COALESCE(SUM(
      CASE WHEN COALESCE(t.is_credit_note, 0) = 1 THEN -t.amount ELSE t.amount END
    ), 0) as total
    FROM transactions t
    LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
    WHERE COALESCE(t.currency, 'ARS') = ?
      AND (
        (t.type = 'gasto' AND COALESCE(t.is_credit_note, 0) = 0
         AND t.date >= ? AND t.date <= ?
         AND t.fixed_expense_id IS NULL
         AND t.id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
         AND t.id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL))
        OR
        (t.is_credit_note = 1 AND COALESCE(pt.date, t.date) >= ? AND COALESCE(pt.date, t.date) <= ?)
      )
  `);

  let sumBenchmark = 0;
  let mesesConDatos = 0;

  for (const pm of previousMonths) {
    const pDays = getDaysInMonth(pm);
    const pStart = `${pm}-01`;
    const pEnd = `${pm}-${String(pDays).padStart(2, '0')}`;
    const pRow = varExpStmt.get(currency, pStart, pEnd, pStart, pEnd);
    const mTotal = Math.max(0, pRow ? Number(pRow.total) : 0);
    if (mTotal > 0) {
      sumBenchmark += mTotal;
      mesesConDatos++;
    }
  }

  const B_3m = mesesConDatos > 0 ? roundMoney(sumBenchmark / mesesConDatos, currency) : null;

  // 6. Fixed commitments (C_m)
  const fixedRow = dbInstance.prepare(`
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
    const instRow = dbInstance.prepare(`
      SELECT COALESCE(SUM(installment_amount), 0) as total
      FROM installments
      WHERE is_active = 1
        AND start_month <= ?
        AND end_month >= ?
    `).get(month, month);
    installmentsTotal = instRow ? Number(instRow.total) : 0;
  }

  const C_m = roundMoney(fixedExpensesTotal + installmentsTotal, currency);

  // 7. Variable projection at month end (V_proy)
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

  // 8. Totals & pacing traffic light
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

  return {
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
  };
}

/**
 * Computes the highest reached milestone threshold for variable spending ratio.
 * Base milestones: 50%, 75%, 100%.
 * Overdraft milestones: 125%, 150%, 175%, 200%, etc.
 * 
 * @param {number|null} spentRatioPct - (V_t / B_3m) * 100
 * @returns {number|null} Milestone integer (e.g. 50, 75, 100, 125, 150) or null if < 50
 */
export function computeReachedMilestone(spentRatioPct) {
  if (spentRatioPct === null || spentRatioPct === undefined || isNaN(spentRatioPct) || spentRatioPct < 50) {
    return null;
  }
  if (spentRatioPct < 75) {
    return 50;
  }
  if (spentRatioPct < 100) {
    return 75;
  }
  // From 100% onwards: 100, 125, 150, 175, 200...
  const overSteps = Math.floor((spentRatioPct - 100) / 25);
  return 100 + (overSteps * 25);
}

/**
 * Evaluates contextual diagnosis comparing spending velocity against elapsed calendar time.
 * 
 * @param {object} pacingData - Result from calculatePacing()
 * @returns {string} Concised formal diagnosis
 */
export function getPacingDiagnosis(pacingData) {
  const { variable_expenses, days, pacing } = pacingData;
  const B_3m = variable_expenses.benchmark_3m;
  const V_t = variable_expenses.accumulated;

  if (B_3m === null || B_3m <= 0) {
    return 'Sin histórico suficiente para comparar el ritmo de gasto.';
  }

  const spentPct = (V_t / B_3m) * 100;
  const timePct = days.progress_pct;

  if (spentPct >= 100) {
    if (timePct < 50) {
      return 'Límite mensual agotado tempranamente en la primera mitad del mes. Alerta crítica de sobregiro.';
    }
    if (timePct < 85) {
      return 'Límite mensual agotado antes de la fecha prevista. Se recomienda frenar consumos variables.';
    }
    return 'Límite mensual alcanzado sobre el cierre del mes, alineado con el histórico.';
  }

  if (pacing.status === 'danger' || (pacing.delta_pct !== null && pacing.delta_pct > 15)) {
    if (spentPct - timePct > 20) {
      return 'Consumo acelerado respecto al calendario. Riesgo alto de sobregiro temprano.';
    }
    return 'Ritmo de gasto elevado frente al promedio histórico. Proyección con desvío alcista.';
  }

  if (pacing.status === 'warning' || (pacing.delta_pct !== null && pacing.delta_pct > 0)) {
    return 'Ritmo moderadamente superior a lo esperado. Consumo ajustado con margen estrecho.';
  }

  if (timePct >= 80 && spentPct <= 80) {
    return 'Ritmo favorable. Consumo estrictamente controlado sobre el cierre del mes.';
  }

  return 'Ritmo bajo control y dentro de los parámetros esperados para la fecha.';
}

/**
 * Formats an ultra-readable Telegram Markdown message for /ritmo and /pacing commands.
 * 
 * @param {object} pacingData - Result from calculatePacing()
 * @returns {string} Formatted Telegram Markdown text
 */
export function formatPacingTelegramMessage(pacingData) {
  const { month, currency, days, variable_expenses, pacing } = pacingData;
  const V_t = variable_expenses.accumulated;
  const B_3m = variable_expenses.benchmark_3m;
  const V_proy = variable_expenses.projected;
  const dailyAvg = variable_expenses.daily_average;
  const diagnosis = getPacingDiagnosis(pacingData);

  const D = days.total;
  const remainingDays = days.remaining;
  const timeRemainingPct = D > 0 ? Math.round((remainingDays / D) * 100) : 0;

  let msg = `🎯 *Ritmo de Gasto de Variables* (${month})\n\n`;

  // 1. Gastado
  if (B_3m !== null && B_3m > 0) {
    const spentPct = Math.round((V_t / B_3m) * 1000) / 10;
    msg += `• 💸 *Gastado:* *${formatMoney(V_t, currency)}* de ${formatMoney(B_3m, currency)} (*${spentPct.toFixed(1)}%*)\n`;
  } else {
    msg += `• 💸 *Gastado:* *${formatMoney(V_t, currency)}* (sin referencia previa)\n`;
  }

  // 2. Margen restante o Sobregiro
  if (B_3m !== null && B_3m > 0) {
    if (V_t <= B_3m) {
      const margin = B_3m - V_t;
      msg += `• 🛡️ *Margen restante:* *${formatMoney(margin, currency)}* disponibles\n`;
    } else {
      const overspend = V_t - B_3m;
      msg += `• ⚠️ *Sobregiro actual:* *${formatMoney(overspend, currency)}* por encima del límite\n`;
    }
  } else {
    msg += `• 🛡️ *Margen restante:* Sin límite histórico definido\n`;
  }

  // 3. Mes restante
  msg += `• ⏳ *Mes restante:* *${remainingDays} ${remainingDays === 1 ? 'día' : 'días'}* (${timeRemainingPct}% del mes)\n`;

  // 4. Promedio diario
  msg += `• 📅 *Promedio diario:* *${formatMoney(dailyAvg, currency)}* / día\n`;

  // 5. Proyección
  if (B_3m !== null && B_3m > 0 && pacing.delta_pct !== null) {
    const sign = pacing.delta_pct > 0 ? `+${pacing.delta_pct.toFixed(1)}%` : `${pacing.delta_pct.toFixed(1)}%`;
    msg += `• 📈 *Proyección a fin de mes:* *${formatMoney(V_proy, currency)}* (${sign} vs histórico)\n`;
  } else {
    msg += `• 📈 *Proyección a fin de mes:* *${formatMoney(V_proy, currency)}*\n`;
  }

  // 6. Diagnóstico
  msg += `• 🎯 *Diagnóstico:* ${diagnosis}\n\n`;
  msg += `💡 _Solo incluye gastos variables puramente discrecionales (excluye gastos fijos y cuotas)._`;

  return msg.trim();
}

/**
 * Formats a proactive milestone notification Telegram Markdown message.
 * 
 * @param {object} pacingData - Result from calculatePacing()
 * @param {number} milestone - Reached milestone (50, 75, 100, 125, etc.)
 * @returns {string} Formatted Telegram Markdown text
 */
export function formatPacingMilestoneAlertMessage(pacingData, milestone) {
  const { month, currency, days, variable_expenses, pacing } = pacingData;
  const V_t = variable_expenses.accumulated;
  const B_3m = variable_expenses.benchmark_3m;
  const V_proy = variable_expenses.projected;
  const diagnosis = getPacingDiagnosis(pacingData);

  let icon = '🟡';
  let title = `Alerta de Ritmo: ${milestone}% del Presupuesto Variable`;

  if (milestone === 75) {
    icon = '🟠';
  } else if (milestone === 100) {
    icon = '🔴';
    title = 'Alerta de Ritmo: 100% del Presupuesto Variable Alcanzado';
  } else if (milestone > 100) {
    icon = '🚨';
    title = `Alerta Crítica: Sobregiro del ${milestone}% en Variables`;
  }

  const spentPct = B_3m && B_3m > 0 ? ((V_t / B_3m) * 100).toFixed(1) : milestone;
  const remainingDays = days.remaining;

  let msg = `${icon} *${title}* (${month})\n\n`;
  msg += `A día *${days.elapsed}* de ${days.total}, tus gastos variables alcanzaron el *${spentPct}%* del benchmark mensual.\n\n`;
  msg += `• 💸 *Gastado:* *${formatMoney(V_t, currency)}* de ${formatMoney(B_3m || 0, currency)}\n`;

  if (B_3m && V_t > B_3m) {
    msg += `• ⚠️ *Sobregiro:* *${formatMoney(V_t - B_3m, currency)}* excedidos\n`;
  } else if (B_3m) {
    msg += `• 🛡️ *Margen restante:* *${formatMoney(B_3m - V_t, currency)}*\n`;
  }

  msg += `• ⏳ *Días restantes:* *${remainingDays} ${remainingDays === 1 ? 'día' : 'días'}*\n`;
  if (B_3m && pacing.delta_pct !== null) {
    const sign = pacing.delta_pct > 0 ? `+${pacing.delta_pct.toFixed(1)}%` : `${pacing.delta_pct.toFixed(1)}%`;
    msg += `• 📈 *Proyección fin de mes:* *${formatMoney(V_proy, currency)}* (${sign})\n`;
  } else {
    msg += `• 📈 *Proyección fin de mes:* *${formatMoney(V_proy, currency)}*\n`;
  }
  msg += `• 🎯 *Diagnóstico:* ${diagnosis}\n\n`;
  msg += `💡 _Enviá /ritmo para ver el informe detallado o /hormiga para revisar consumos menores._`;

  return msg.trim();
}

import { db, withTransaction } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { todayISO, isValidDate, cleanText, isValidCurrency } from '../utils/validation.js';
import { insertMovement, getBalances, negativeBalanceWarnings } from '../utils/ledger.js';
import { conversionRate } from './fx.js';
import { getUsdtUsdRate } from './accountQueries.js';

// Whole calendar days difference from date1 to date2 (UTC based).
export function diffDays(date1, date2) {
  if (!date1 || !date2) return 0;
  const d1 = new Date(date1 + 'T00:00:00Z');
  const d2 = new Date(date2 + 'T00:00:00Z');
  return Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
}

// Add N whole calendar days to date string YYYY-MM-DD.
export function addDaysISO(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function clamp(val, min, max) {
  return Math.min(Math.max(val, min), max);
}

/**
 * Returns breakdown of contributions, withdrawals, spends, auto-deductions,
 * cancel releases and active reserved balance per account for a given goal.
 */
export function getGoalAccountBreakdown(goalId) {
  const goal = db.prepare('SELECT id, currency, status FROM savings_goals WHERE id = ?').get(goalId);
  if (!goal) return [];

  const rows = db.prepare(`
    SELECT
      m.account_id,
      a.name AS account_name,
      a.type AS account_type,
      a.color AS account_color,
      a.is_active,
      COALESCE(SUM(CASE WHEN m.kind = 'contribute' THEN m.amount ELSE 0 END), 0) AS contributed_amount,
      COALESCE(SUM(CASE WHEN m.kind = 'withdraw' THEN m.amount ELSE 0 END), 0) AS withdrawn_amount,
      COALESCE(SUM(CASE WHEN m.kind = 'spend' THEN m.amount ELSE 0 END), 0) AS spent_amount,
      COALESCE(SUM(CASE WHEN m.kind = 'auto_deduct' THEN m.amount ELSE 0 END), 0) AS auto_deducted_amount,
      COALESCE(SUM(CASE WHEN m.kind = 'cancel_release' THEN m.amount ELSE 0 END), 0) AS cancel_released_amount,
      COALESCE(SUM(CASE WHEN m.kind = 'refund' THEN m.amount ELSE 0 END), 0) AS refunded_amount
    FROM savings_goal_movements m
    JOIN accounts a ON a.id = m.account_id
    WHERE m.goal_id = ?
    GROUP BY m.account_id
  `).all(goalId);

  return rows.map((r) => {
    const contributed = roundMoney(r.contributed_amount, goal.currency);
    const withdrawn = roundMoney(r.withdrawn_amount, goal.currency);
    const spent = roundMoney(r.spent_amount, goal.currency);
    const auto_deducted = roundMoney(r.auto_deducted_amount, goal.currency);
    const cancel_released = roundMoney(r.cancel_released_amount, goal.currency);
    const refunded = roundMoney(r.refunded_amount, goal.currency);

    const reserved = goal.status === 'cancelled'
      ? 0
      : roundMoney(Math.max(0, contributed - withdrawn - spent - auto_deducted - cancel_released), goal.currency);

    return {
      account_id: r.account_id,
      account_name: r.account_name,
      account_type: r.account_type,
      account_color: r.account_color,
      is_active: r.is_active,
      contributed_amount: contributed,
      withdrawn_amount: withdrawn,
      spent_amount: spent,
      auto_deducted_amount: auto_deducted,
      cancel_released_amount: cancel_released,
      refunded_amount: refunded,
      reserved_amount: reserved
    };
  });
}

/**
 * Returns a map of reserved funds across all active and completed goals:
 * { [accountId]: { ARS: number, USD: number, USDT: number } }
 */
export function getAccountReservedMap() {
  const accounts = db.prepare('SELECT id FROM accounts').all();
  const map = {};
  for (const a of accounts) {
    map[a.id] = { ARS: 0, USD: 0, USDT: 0 };
  }

  const goals = db.prepare(`
    SELECT id, currency, status
    FROM savings_goals
    WHERE status IN ('active', 'completed')
  `).all();

  for (const goal of goals) {
    const breakdown = getGoalAccountBreakdown(goal.id);
    for (const b of breakdown) {
      if (!map[b.account_id]) {
        map[b.account_id] = { ARS: 0, USD: 0, USDT: 0 };
      }
      if (b.reserved_amount > 0 && map[b.account_id][goal.currency] !== undefined) {
        map[b.account_id][goal.currency] = roundMoney(
          map[b.account_id][goal.currency] + b.reserved_amount,
          goal.currency
        );
      }
    }
  }

  return map;
}

/**
 * Returns which active/completed goals have reserved funds in this account,
 * ordered by farthest target_date first (COALESCE(target_date, '9999-12-31') DESC, id DESC).
 */
export function getAccountReservedDetails(accountId, currency = null) {
  let query = `
    SELECT id, name, currency, target_amount, start_date, target_date, color, icon, status
    FROM savings_goals
    WHERE status IN ('active', 'completed')
  `;
  const params = [];
  if (currency) {
    query += ' AND currency = ?';
    params.push(currency);
  }
  query += " ORDER BY COALESCE(target_date, '9999-12-31') DESC, id DESC";

  const goals = db.prepare(query).all(...params);
  const details = [];

  for (const g of goals) {
    const breakdown = getGoalAccountBreakdown(g.id);
    const item = breakdown.find((b) => b.account_id === Number(accountId));
    if (item && item.reserved_amount > 0) {
      details.push({
        id: g.id,
        goal_id: g.id,
        goal_name: g.name,
        name: g.name,
        currency: g.currency,
        target_amount: g.target_amount,
        target_date: g.target_date,
        status: g.status,
        color: g.color,
        icon: g.icon,
        reserved_amount: item.reserved_amount
      });
    }
  }

  return details;
}

/**
 * Dual Pacing Engine:
 * - Schedule Pacing: expected linear accumulation vs actual saved total.
 * - Run-rate Pacing: real monthly speed isolating day 0 lump sum.
 * - Visual semaphore and diagnosis text in rioplatense Spanish.
 */
export function computeGoalPacing(goal, metrics, movements = [], todayStr = todayISO()) {
  const currency = goal.currency || 'ARS';
  const targetAmount = roundMoney(goal.target_amount, currency);
  const reservedCurrent = roundMoney(metrics?.reserved_current || 0, currency);
  const spentTotal = roundMoney(metrics?.spent_total || 0, currency);
  const savedTotal = roundMoney(reservedCurrent + spentTotal, currency);
  const remainingAmount = roundMoney(Math.max(0, targetAmount - savedTotal), currency);
  const progressPct = targetAmount > 0
    ? Number(Math.min(100, (savedTotal / targetAmount) * 100).toFixed(1))
    : 0;

  if (goal.status === 'cancelled') {
    return {
      saved_total: savedTotal,
      remaining_amount: remainingAmount,
      progress_pct: progressPct,
      total_days: null,
      elapsed_days: null,
      remaining_days: null,
      expected_by_today: null,
      schedule_diff: null,
      required_monthly_rate: null,
      actual_monthly_rate: 0,
      estimated_completion_date: null,
      pacing_status: 'cancelled',
      pacing_diagnosis: 'Objetivo cancelado.'
    };
  }

  const hasTargetDate = Boolean(goal.target_date && isValidDate(goal.target_date));
  let totalDays = null;
  let elapsedDays = Math.max(0, diffDays(goal.start_date, todayStr));
  let remainingDays = null;
  let expectedByToday = null;
  let scheduleDiff = null;
  let requiredMonthlyRate = null;

  if (hasTargetDate && goal.target_date > goal.start_date) {
    totalDays = Math.max(1, diffDays(goal.start_date, goal.target_date));
    elapsedDays = clamp(diffDays(goal.start_date, todayStr), 0, totalDays);
    remainingDays = Math.max(0, diffDays(todayStr, goal.target_date));
    expectedByToday = roundMoney(targetAmount * (elapsedDays / totalDays), currency);
    scheduleDiff = roundMoney(savedTotal - expectedByToday, currency);
    requiredMonthlyRate = remainingDays > 0
      ? roundMoney(remainingAmount / Math.max(remainingDays / 30.4375, 1), currency)
      : remainingAmount;
  }

  // Real monthly speed isolating day 0 lump sum
  let actualMonthlyRate = 0;
  let estimatedCompletionDate = null;

  if (elapsedDays >= 15) {
    const postInitialMovements = movements.filter(
      (m) => m.is_initial === 0 && m.date > goal.start_date
    );
    const hasPostInitialContrib = postInitialMovements.some((m) => m.kind === 'contribute');

    let netPostInitial = 0;
    if (hasPostInitialContrib) {
      const contributed = postInitialMovements
        .filter((m) => m.kind === 'contribute')
        .reduce((sum, m) => sum + m.amount, 0);
      const deducted = postInitialMovements
        .filter((m) => m.kind === 'withdraw' || m.kind === 'auto_deduct')
        .reduce((sum, m) => sum + m.amount, 0);
      netPostInitial = contributed - deducted;
      actualMonthlyRate = roundMoney(
        Math.max(0, netPostInitial) / Math.max(elapsedDays / 30.4375, 1),
        currency
      );
    } else {
      actualMonthlyRate = roundMoney(
        Math.max(0, savedTotal) / Math.max(elapsedDays / 30.4375, 1),
        currency
      );
    }

    if (actualMonthlyRate > 0 && remainingAmount > 0) {
      const monthsToFinish = remainingAmount / actualMonthlyRate;
      estimatedCompletionDate = addDaysISO(todayStr, Math.ceil(monthsToFinish * 30.4375));
    }
  } else {
    actualMonthlyRate = roundMoney(savedTotal, currency);
    estimatedCompletionDate = null;
  }

  // Pacing status & diagnosis text
  let pacingStatus = 'on_track';
  let pacingDiagnosis = 'Venís ahorrando a buen ritmo, alineado con el tiempo acordado.';

  if (goal.status === 'completed' || savedTotal >= targetAmount) {
    pacingStatus = 'completed';
    pacingDiagnosis = '¡Objetivo alcanzado! Ya reuniste el 100% de la meta.';
    estimatedCompletionDate = null;
  } else if (hasTargetDate && todayStr > goal.target_date && savedTotal < targetAmount) {
    pacingStatus = 'overdue';
    pacingDiagnosis = 'Plazo cumplido con saldo pendiente para alcanzar la meta.';
  } else if (scheduleDiff !== null && scheduleDiff > targetAmount * 0.05) {
    pacingStatus = 'ahead';
    pacingDiagnosis = 'Venís ahorrando por encima del ritmo necesario (adelantado respecto a la meta).';
  } else if (scheduleDiff !== null && scheduleDiff < -(targetAmount * 0.05)) {
    pacingStatus = 'behind';
    pacingDiagnosis = 'Ritmo insuficiente: venís por debajo del ahorro esperado al día de hoy.';
  }

  return {
    saved_total: savedTotal,
    remaining_amount: remainingAmount,
    progress_pct: progressPct,
    total_days: totalDays,
    elapsed_days: elapsedDays,
    remaining_days: remainingDays,
    expected_by_today: expectedByToday,
    schedule_diff: scheduleDiff,
    required_monthly_rate: requiredMonthlyRate,
    actual_monthly_rate: actualMonthlyRate,
    estimated_completion_date: estimatedCompletionDate,
    pacing_status: pacingStatus,
    pacing_diagnosis: pacingDiagnosis
  };
}

/**
 * Returns movements of a goal joined with accounts.
 */
export function getMovementsForGoal(goalId) {
  return db.prepare(`
    SELECT
      m.*,
      a.name AS account_name,
      a.type AS account_type,
      a.color AS account_color
    FROM savings_goal_movements m
    JOIN accounts a ON a.id = m.account_id
    WHERE m.goal_id = ?
    ORDER BY m.date DESC, m.id DESC
  `).all(goalId);
}

/**
 * Returns metrics and pacing for a goal.
 */
export function getGoalMetrics(goalId, todayStr = todayISO()) {
  const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(goalId);
  if (!goal) return null;

  const breakdown = getGoalAccountBreakdown(goalId);
  const reservedCurrent = roundMoney(
    breakdown.reduce((sum, b) => sum + b.reserved_amount, 0),
    goal.currency
  );
  const spentTotal = roundMoney(
    breakdown.reduce((sum, b) => sum + b.spent_amount, 0),
    goal.currency
  );
  const savedTotal = roundMoney(reservedCurrent + spentTotal, goal.currency);
  const remainingAmount = roundMoney(Math.max(0, goal.target_amount - savedTotal), goal.currency);
  const progressPct = goal.target_amount > 0
    ? Number(Math.min(100, (savedTotal / goal.target_amount) * 100).toFixed(1))
    : 0;

  const movements = getMovementsForGoal(goalId);
  const pacing = computeGoalPacing(
    goal,
    { reserved_current: reservedCurrent, spent_total: spentTotal },
    movements,
    todayStr
  );

  return {
    by_account: breakdown,
    reserved_current: reservedCurrent,
    spent_total: spentTotal,
    saved_total: savedTotal,
    remaining_amount: remainingAmount,
    progress_pct: progressPct,
    pacing,
    movements
  };
}

/**
 * Returns full goal detail including by_account breakdown, pacing, and movements.
 */
export function getSavingsGoalById(id, todayStr = todayISO()) {
  const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(id);
  if (!goal) return null;

  const metrics = getGoalMetrics(id, todayStr);
  return {
    ...goal,
    ...metrics
  };
}

/**
 * Returns list of goals optionally filtered by status, enriched with metrics and summary.
 */
export function getSavingsGoals(filters = {}, todayStr = todayISO()) {
  let query = 'SELECT * FROM savings_goals WHERE 1=1';
  const params = [];

  if (filters.status && filters.status !== 'all') {
    query += ' AND status = ?';
    params.push(filters.status);
  }

  query += ' ORDER BY display_order ASC, id DESC';
  const goals = db.prepare(query).all(...params);

  const enrichedGoals = goals.map((goal) => {
    const metrics = getGoalMetrics(goal.id, todayStr);
    return {
      ...goal,
      ...metrics
    };
  });

  const allGoals = db.prepare('SELECT * FROM savings_goals').all();
  const summary = {
    total_goals: allGoals.length,
    active_goals: allGoals.filter((g) => g.status === 'active').length,
    completed_goals: allGoals.filter((g) => g.status === 'completed').length,
    cancelled_goals: allGoals.filter((g) => g.status === 'cancelled').length,
    totals_by_currency: {
      ARS: { target: 0, saved: 0, reserved: 0, spent: 0 },
      USD: { target: 0, saved: 0, reserved: 0, spent: 0 },
      USDT: { target: 0, saved: 0, reserved: 0, spent: 0 }
    }
  };

  for (const g of enrichedGoals) {
    if (g.status === 'active' || g.status === 'completed') {
      const c = g.currency;
      if (summary.totals_by_currency[c]) {
        summary.totals_by_currency[c].target = roundMoney(
          summary.totals_by_currency[c].target + g.target_amount,
          c
        );
        summary.totals_by_currency[c].saved = roundMoney(
          summary.totals_by_currency[c].saved + g.saved_total,
          c
        );
        summary.totals_by_currency[c].reserved = roundMoney(
          summary.totals_by_currency[c].reserved + g.reserved_current,
          c
        );
        summary.totals_by_currency[c].spent = roundMoney(
          summary.totals_by_currency[c].spent + g.spent_total,
          c
        );
      }
    }
  }

  return {
    goals: enrichedGoals,
    summary
  };
}

/**
 * Creates a new savings goal with optional initial contribution within the same transaction.
 */
export function createSavingsGoal(data) {
  const {
    name,
    currency,
    target_amount,
    start_date,
    target_date,
    color = '#6366f1',
    icon = 'target',
    notes = null,
    display_order = 0,
    initial_contribution = null
  } = data;

  if (!name || typeof name !== 'string' || name.trim() === '') {
    throw new Error('El nombre del objetivo es obligatorio.');
  }
  if (!isValidCurrency(currency)) {
    throw new Error('Moneda inválida (ARS, USD o USDT).');
  }
  const target = roundMoney(target_amount, currency);
  if (!target || target <= 0) {
    throw new Error('El monto objetivo debe ser mayor a cero.');
  }
  const effectiveStartDate = start_date ? start_date : todayISO();
  if (!isValidDate(effectiveStartDate)) {
    throw new Error('Fecha de inicio inválida (YYYY-MM-DD).');
  }
  if (target_date && !isValidDate(target_date)) {
    throw new Error('Fecha objetivo inválida (YYYY-MM-DD).');
  }

  const parsedDisplayOrder = Number(display_order);
  const effectiveDisplayOrder = parsedDisplayOrder > 0
    ? parsedDisplayOrder
    : Number(db.prepare('SELECT COALESCE(MAX(display_order), 0) AS max_order FROM savings_goals').get()?.max_order || 0) + 1;

  const info = db.prepare(`
    INSERT INTO savings_goals (name, currency, target_amount, start_date, target_date, color, icon, notes, display_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    name.trim(),
    currency,
    target,
    effectiveStartDate,
    target_date || null,
    color || '#6366f1',
    icon || 'target',
    cleanText(notes),
    effectiveDisplayOrder
  );
  const createdId = Number(info.lastInsertRowid);
  let contribResult = null;

  if (
    initial_contribution &&
    (initial_contribution.amount > 0 || initial_contribution.source_amount > 0)
  ) {
    try {
      contribResult = contributeToGoal(createdId, {
        ...initial_contribution,
        is_initial: 1,
        date: initial_contribution.date || start_date
      });
    } catch (err) {
      db.prepare('DELETE FROM savings_goals WHERE id = ?').run(createdId);
      throw err;
    }
  }

  const fullGoal = getSavingsGoalById(createdId);
  return {
    goal: fullGoal,
    initial_contribution: contribResult
  };
}

/**
 * Updates editable fields of a savings goal.
 */
export function updateSavingsGoal(id, data) {
  const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(id);
  if (!goal) throw new Error('Objetivo no encontrado.');

  const updates = [];
  const params = [];

  if (data.name !== undefined) {
    if (!data.name || typeof data.name !== 'string' || data.name.trim() === '') {
      throw new Error('El nombre no puede estar vacío.');
    }
    updates.push('name = ?');
    params.push(data.name.trim());
  }

  if (data.target_amount !== undefined) {
    const amt = roundMoney(data.target_amount, goal.currency);
    if (amt <= 0) throw new Error('El monto objetivo debe ser mayor a cero.');
    updates.push('target_amount = ?');
    params.push(amt);
  }

  if (data.start_date !== undefined) {
    if (!isValidDate(data.start_date)) throw new Error('Fecha de inicio inválida (YYYY-MM-DD).');
    updates.push('start_date = ?');
    params.push(data.start_date);
  }

  if (data.target_date !== undefined) {
    if (data.target_date !== null && !isValidDate(data.target_date)) {
      throw new Error('Fecha objetivo inválida (YYYY-MM-DD).');
    }
    updates.push('target_date = ?');
    params.push(data.target_date || null);
  }

  if (data.color !== undefined) {
    updates.push('color = ?');
    params.push(data.color);
  }

  if (data.icon !== undefined) {
    updates.push('icon = ?');
    params.push(data.icon);
  }

  if (data.notes !== undefined) {
    updates.push('notes = ?');
    params.push(cleanText(data.notes));
  }

  if (data.display_order !== undefined) {
    updates.push('display_order = ?');
    params.push(Number(data.display_order) || 0);
  }

  if (data.status !== undefined) {
    if (!['active', 'completed'].includes(data.status)) {
      throw new Error('Para cancelar un objetivo use la función específica de cancelación.');
    }
    updates.push('status = ?');
    params.push(data.status);
    if (data.status === 'completed' && !goal.completed_at) {
      updates.push("completed_at = datetime('now')");
    }
  }

  if (updates.length > 0) {
    updates.push("updated_at = datetime('now')");
    params.push(id);
    db.prepare(`UPDATE savings_goals SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }

  return getSavingsGoalById(id);
}

/**
 * Deletes a goal if it has no active reserves.
 */
export function deleteSavingsGoal(id) {
  const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(id);
  if (!goal) throw new Error('Objetivo no encontrado.');

  if (goal.status !== 'cancelled') {
    const breakdown = getGoalAccountBreakdown(id);
    const reservedTotal = breakdown.reduce((sum, b) => sum + b.reserved_amount, 0);
    if (reservedTotal > 0) {
      throw new Error('No podés eliminar un objetivo que aún tiene fondos reservados activos. Cancelalo o liberá sus fondos primero.');
    }
  }

  withTransaction(() => {
    db.prepare('DELETE FROM savings_goals WHERE id = ?').run(id);
  });

  return { success: true };
}

/**
 * Contributes funds to a savings goal from an account.
 * Supports direct contribution or automatic FX conversion.
 */
export function contributeToGoal(goalId, {
  account_id,
  amount,
  source_currency,
  source_amount,
  exchange_rate,
  date = todayISO(),
  notes = null,
  is_initial = 0
}) {
  const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(goalId);
  if (!goal) throw new Error('Objetivo no encontrado.');
  if (goal.status !== 'active') throw new Error('No podés aportar a un objetivo inactivo o cancelado.');

  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(account_id);
  if (!account) throw new Error('Cuenta no encontrada.');
  if (!account.is_active) throw new Error('No se puede aportar desde una cuenta inactiva.');

  const effectiveSourceCurrency = source_currency || goal.currency;
  const isDirect = effectiveSourceCurrency === goal.currency;

  if (isDirect) {
    const contributeAmount = roundMoney(amount, goal.currency);
    if (contributeAmount <= 0) throw new Error('El monto a aportar debe ser mayor a cero.');

    const balances = getBalances(account.id);
    const totalBalance = balances[goal.currency] || 0;
    if (contributeAmount > totalBalance) {
      throw new Error('No podés reservar más dinero del saldo total existente en la cuenta.');
    }

    const reservedMap = getAccountReservedMap();
    const reservedInAccount = reservedMap[account.id]?.[goal.currency] || 0;
    const available = roundMoney(totalBalance - reservedInAccount, goal.currency);
    const warnings = [];
    if (contributeAmount > available) {
      warnings.push(`El aporte (${contributeAmount} ${goal.currency}) supera el saldo disponible actual (${available} ${goal.currency}) de la cuenta.`);
    }

    return withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, is_initial, date, notes)
        VALUES (?, ?, ?, ?, 'contribute', ?, ?, ?)
      `).run(
        goalId,
        account.id,
        goal.currency,
        contributeAmount,
        is_initial ? 1 : 0,
        date,
        cleanText(notes)
      );

      return {
        movement_id: Number(info.lastInsertRowid),
        contributed_amount: contributeAmount,
        currency: goal.currency,
        warnings
      };
    });
  } else {
    // Conversion FX required
    const srcAmt = roundMoney(source_amount, effectiveSourceCurrency);
    if (srcAmt <= 0) throw new Error('El monto origen de la conversión debe ser mayor a cero.');

    let targetAmtCredited;
    if (amount) {
      targetAmtCredited = roundMoney(amount, goal.currency);
    } else if (exchange_rate && exchange_rate > 0) {
      if (effectiveSourceCurrency === 'ARS' && goal.currency === 'USD') {
        targetAmtCredited = roundMoney(srcAmt / exchange_rate, goal.currency);
      } else if (effectiveSourceCurrency === 'USD' && goal.currency === 'ARS') {
        targetAmtCredited = roundMoney(srcAmt * exchange_rate, goal.currency);
      } else {
        targetAmtCredited = roundMoney(srcAmt * exchange_rate, goal.currency);
      }
    } else {
      throw new Error('Debe especificar exchange_rate o el monto de destino en la moneda del objetivo.');
    }

    if (targetAmtCredited <= 0) throw new Error('El monto resultante en la moneda del objetivo debe ser mayor a cero.');

    const balances = getBalances(account.id);
    const totalSourceBalance = balances[effectiveSourceCurrency] || 0;
    if (srcAmt > totalSourceBalance) {
      throw new Error(`Saldo insuficiente en ${account.name} en ${effectiveSourceCurrency} para realizar la conversión.`);
    }

    const rawRate = conversionRate({
      from_currency: effectiveSourceCurrency,
      from_amount: srcAmt,
      to_currency: goal.currency,
      to_amount: targetAmtCredited
    }, getUsdtUsdRate());
    const rateArsPerUsd = rawRate !== null ? Math.round(rawRate * 10000) / 10000 : null;

    return withTransaction(() => {
      // 1. Insert currency conversion
      const convInfo = db.prepare(`
        INSERT INTO currency_conversions (account_id, from_currency, from_amount, to_currency, to_amount, fee, fee_currency, rate_ars_per_usd, date, notes)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      `).run(
        account.id,
        effectiveSourceCurrency,
        srcAmt,
        goal.currency,
        targetAmtCredited,
        effectiveSourceCurrency,
        rateArsPerUsd,
        date,
        cleanText(notes) || `Aporte con conversión a objetivo: ${goal.name}`
      );
      const convId = Number(convInfo.lastInsertRowid);

      // 2. Insert fx_out and fx_in in account_movements
      insertMovement({
        account_id: account.id,
        currency: effectiveSourceCurrency,
        amount: -srcAmt,
        kind: 'fx_out',
        ref_type: 'conversion',
        ref_id: convId,
        date,
        notes: `Conversión ${effectiveSourceCurrency} → ${goal.currency} para objetivo ${goal.name}`
      });

      insertMovement({
        account_id: account.id,
        currency: goal.currency,
        amount: targetAmtCredited,
        kind: 'fx_in',
        ref_type: 'conversion',
        ref_id: convId,
        date,
        notes: `Conversión ${effectiveSourceCurrency} → ${goal.currency} para objetivo ${goal.name}`
      });

      // 3. Insert contribute in savings_goal_movements
      const mInfo = db.prepare(`
        INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, is_initial, conversion_id, date, notes)
        VALUES (?, ?, ?, ?, 'contribute', ?, ?, ?, ?)
      `).run(
        goalId,
        account.id,
        goal.currency,
        targetAmtCredited,
        is_initial ? 1 : 0,
        convId,
        date,
        cleanText(notes)
      );

      return {
        movement_id: Number(mInfo.lastInsertRowid),
        conversion_id: convId,
        contributed_amount: targetAmtCredited,
        source_amount: srcAmt,
        source_currency: effectiveSourceCurrency,
        currency: goal.currency,
        warnings: negativeBalanceWarnings(account, [effectiveSourceCurrency])
      };
    });
  }
}

/**
 * Withdraws funds from an active goal back to an account.
 */
export function withdrawFromGoal(goalId, {
  account_id,
  amount,
  date = todayISO(),
  notes = null
}) {
  const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(goalId);
  if (!goal) throw new Error('Objetivo no encontrado.');
  if (goal.status !== 'active') throw new Error('Solo se puede retirar de un objetivo activo.');

  const breakdown = getGoalAccountBreakdown(goalId);
  const accountBreakdown = breakdown.find((b) => b.account_id === Number(account_id));
  const availableInAccount = accountBreakdown ? accountBreakdown.reserved_amount : 0;

  const withdrawAmount = roundMoney(amount, goal.currency);
  if (withdrawAmount <= 0) throw new Error('El monto a retirar debe ser mayor a cero.');
  if (withdrawAmount > availableInAccount) {
    throw new Error(`La cuenta seleccionada solo tiene ${availableInAccount.toLocaleString('es-AR')} ${goal.currency} reservados en este objetivo.`);
  }

  return withTransaction(() => {
    const info = db.prepare(`
      INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, date, notes)
      VALUES (?, ?, ?, ?, 'withdraw', ?, ?)
    `).run(
      goalId,
      Number(account_id),
      goal.currency,
      withdrawAmount,
      date,
      cleanText(notes)
    );

    return {
      movement_id: Number(info.lastInsertRowid),
      withdrawn_amount: withdrawAmount
    };
  });
}

/**
 * Spends from an active goal:
 * - Inserts a real expense in transactions.
 * - Inserts a spend movement in savings_goal_movements (releases reserve, preserves saved_total).
 * - If saved_total >= target_amount and reserved_current === 0, marks status = 'completed'.
 */
export function spendFromGoal(goalId, {
  account_id,
  amount,
  date = todayISO(),
  category_id = null,
  subdivision_id = null,
  description = null,
  notes = null
}) {
  const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(goalId);
  if (!goal) throw new Error('Objetivo no encontrado.');
  if (goal.status !== 'active') throw new Error('Solo se puede gastar desde un objetivo activo.');

  const breakdown = getGoalAccountBreakdown(goalId);
  const accountBreakdown = breakdown.find((b) => b.account_id === Number(account_id));
  const availableInAccount = accountBreakdown ? accountBreakdown.reserved_amount : 0;

  const spendAmount = roundMoney(amount, goal.currency);
  if (spendAmount <= 0) throw new Error('El monto a gastar debe ser mayor a cero.');
  if (spendAmount > availableInAccount) {
    throw new Error(`La cuenta seleccionada solo tiene ${availableInAccount.toLocaleString('es-AR')} ${goal.currency} reservados en este objetivo.`);
  }

  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(account_id);
  if (!account) throw new Error('Cuenta no encontrada.');

  return withTransaction(() => {
    // 1. Insert transaction
    const desc = cleanText(description) || `Gasto de objetivo: ${goal.name}`;
    const txInfo = db.prepare(`
      INSERT INTO transactions (type, amount, date, category_id, subdivision_id, description, payment_method, account_id, currency)
      VALUES ('gasto', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      spendAmount,
      date,
      category_id || null,
      subdivision_id || null,
      desc,
      account.name,
      account.id,
      goal.currency
    );
    const txId = Number(txInfo.lastInsertRowid);

    // 2. Insert spend movement
    const mInfo = db.prepare(`
      INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, transaction_id, date, notes)
      VALUES (?, ?, ?, ?, 'spend', ?, ?, ?)
    `).run(
      goalId,
      account.id,
      goal.currency,
      spendAmount,
      txId,
      date,
      cleanText(notes)
    );
    const movementId = Number(mInfo.lastInsertRowid);

    // 3. Check if all target achieved and reserved is 0
    const updatedBreakdown = getGoalAccountBreakdown(goalId);
    const reservedCurrent = roundMoney(updatedBreakdown.reduce((sum, b) => sum + b.reserved_amount, 0), goal.currency);
    const spentTotal = roundMoney(updatedBreakdown.reduce((sum, b) => sum + b.spent_amount, 0), goal.currency);
    const savedTotal = roundMoney(reservedCurrent + spentTotal, goal.currency);

    if (savedTotal >= goal.target_amount && reservedCurrent === 0) {
      db.prepare(`
        UPDATE savings_goals
        SET status = 'completed',
            completed_at = datetime('now'),
            updated_at = datetime('now')
        WHERE id = ?
      `).run(goalId);
    }

    return {
      transaction_id: txId,
      movement_id: movementId,
      spent_amount: spendAmount,
      saved_total: savedTotal,
      reserved_current: reservedCurrent,
      is_completed: savedTotal >= goal.target_amount && reservedCurrent === 0
    };
  });
}

/**
 * Cancels a goal:
 * - Releases all remaining active reserves back to origin accounts (cancel_release).
 * - Handles resolution of spent money: total_loss | full_refund | partial_refund.
 */
export function cancelGoal(goalId, {
  spent_resolution = 'total_loss',
  partial_refunds = [],
  date = todayISO(),
  notes = null
} = {}) {
  const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(goalId);
  if (!goal) throw new Error('Objetivo no encontrado.');
  if (goal.status === 'cancelled') throw new Error('El objetivo ya se encuentra cancelado.');

  const breakdown = getGoalAccountBreakdown(goalId);
  const spentTotal = roundMoney(breakdown.reduce((sum, b) => sum + b.spent_amount, 0), goal.currency);

  let finalResolution = null;

  withTransaction(() => {
    // 1. Release active reserves
    for (const b of breakdown) {
      if (b.reserved_amount > 0) {
        db.prepare(`
          INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, date, notes)
          VALUES (?, ?, ?, ?, 'cancel_release', ?, ?)
        `).run(
          goalId,
          b.account_id,
          goal.currency,
          b.reserved_amount,
          date,
          notes || `Liberación de reservas por cancelación de objetivo: ${goal.name}`
        );
      }
    }

    // 2. Resolve spent money
    if (spentTotal > 0) {
      if (!['total_loss', 'full_refund', 'partial_refund'].includes(spent_resolution)) {
        throw new Error('Resolución de gastos inválida (total_loss, full_refund o partial_refund).');
      }
      finalResolution = spent_resolution;

      if (spent_resolution === 'full_refund') {
        for (const b of breakdown) {
          if (b.spent_amount > 0) {
            const txInfo = db.prepare(`
              INSERT INTO transactions (type, amount, date, description, payment_method, account_id, currency)
              VALUES ('ingreso', ?, ?, ?, ?, ?, ?)
            `).run(
              b.spent_amount,
              date,
              `Reembolso cancelación objetivo: ${goal.name}`,
              b.account_name,
              b.account_id,
              goal.currency
            );
            const txId = Number(txInfo.lastInsertRowid);

            db.prepare(`
              INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, transaction_id, date, notes)
              VALUES (?, ?, ?, ?, 'refund', ?, ?, ?)
            `).run(
              goalId,
              b.account_id,
              goal.currency,
              b.spent_amount,
              txId,
              date,
              notes || `Reembolso total de gastos por cancelación de objetivo: ${goal.name}`
            );
          }
        }
      } else if (spent_resolution === 'partial_refund') {
        if (!Array.isArray(partial_refunds) || partial_refunds.length === 0) {
          throw new Error('Debe especificar al menos un reembolso parcial válido.');
        }
        for (const pr of partial_refunds) {
          const b = breakdown.find((item) => item.account_id === Number(pr.account_id));
          if (!b) throw new Error(`La cuenta ${pr.account_id} no tiene gastos registrados en este objetivo.`);
          const refAmt = roundMoney(Number(pr.amount) || 0, goal.currency);
          if (refAmt <= 0) continue;
          if (refAmt > b.spent_amount) {
            throw new Error(`El reembolso (${refAmt}) no puede superar los gastos registrados en la cuenta (${b.spent_amount}).`);
          }

          const txInfo = db.prepare(`
            INSERT INTO transactions (type, amount, date, description, payment_method, account_id, currency)
            VALUES ('ingreso', ?, ?, ?, ?, ?, ?)
          `).run(
            refAmt,
            date,
            `Reembolso parcial cancelación objetivo: ${goal.name}`,
            b.account_name,
            b.account_id,
            goal.currency
          );
          const txId = Number(txInfo.lastInsertRowid);

          db.prepare(`
            INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, transaction_id, date, notes)
            VALUES (?, ?, ?, ?, 'refund', ?, ?, ?)
          `).run(
            goalId,
            b.account_id,
            goal.currency,
            refAmt,
            txId,
            date,
            notes || `Reembolso parcial por cancelación de objetivo: ${goal.name}`
          );
        }
      }
    } else {
      finalResolution = 'no_spent';
    }

    db.prepare(`
      UPDATE savings_goals
      SET status = 'cancelled',
          cancelled_at = datetime('now'),
          cancel_resolution = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(finalResolution, goalId);
  });

  return db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(goalId);
}

/**
 * Checks for savings reserve invasion and applies deductions if authorized:
 * - If amount_needed <= available or reserved <= 0: invaded = false.
 * - If amount_needed > available and reserved > 0:
 *   - If !allow_goal_deduction: returns invasion info requiring confirmation (for 409 Conflict).
 *   - If allow_goal_deduction === true: creates auto_deduct movements (custom or cascade) and returns warnings.
 */
export function checkAndApplyReserveInvasion({
  account_id,
  currency,
  amount_needed,
  allow_goal_deduction = false,
  goal_deductions = null,
  date = todayISO(),
  ref_info = {},
  invasion_amount: explicitInvasionAmount = null
}) {
  const accountBalances = getBalances(account_id);
  const total = accountBalances[currency] || 0;
  const reservedMap = getAccountReservedMap();
  const reserved = reservedMap[account_id]?.[currency] || 0;
  const available = roundMoney(total - reserved, currency);

  if (explicitInvasionAmount === null && (amount_needed <= available || reserved <= 0)) {
    return {
      invaded: false,
      requires_confirmation: false,
      warnings: []
    };
  }

  const invasion_amount = explicitInvasionAmount !== null
    ? roundMoney(explicitInvasionAmount, currency)
    : roundMoney(Math.min(reserved, amount_needed - Math.max(0, available)), currency);

  if (invasion_amount <= 0) {
    return {
      invaded: false,
      requires_confirmation: false,
      warnings: []
    };
  }
  const affected_goals = getAccountReservedDetails(account_id, currency);

  if (!allow_goal_deduction) {
    return {
      invaded: true,
      requires_confirmation: true,
      invasion_amount,
      available_balance: Math.max(0, available),
      total_balance: total,
      reserved_balance: reserved,
      affected_goals
    };
  }

  // Deduct from goals
  const deductions = [];
  let remainingToDeduct = invasion_amount;

  if (Array.isArray(goal_deductions) && goal_deductions.length > 0) {
    for (const gd of goal_deductions) {
      if (remainingToDeduct <= 0) break;
      const g = affected_goals.find((ag) => ag.id === gd.goal_id);
      if (!g) continue;
      const amount = Math.min(Number(gd.amount) || 0, g.reserved_amount, remainingToDeduct);
      if (amount <= 0) continue;
      const roundedAmt = roundMoney(amount, currency);

      db.prepare(`
        INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, transaction_id, conversion_id, transfer_id, date, notes)
        VALUES (?, ?, ?, ?, 'auto_deduct', ?, ?, ?, ?, ?)
      `).run(
        g.id,
        account_id,
        currency,
        roundedAmt,
        ref_info.transaction_id || null,
        ref_info.conversion_id || null,
        ref_info.transfer_id || null,
        date,
        ref_info.notes || 'Deducción automática por invasión de reserva'
      );

      deductions.push({
        goal_id: g.id,
        goal_name: g.name,
        amount: roundedAmt
      });
      remainingToDeduct = roundMoney(remainingToDeduct - roundedAmt, currency);
    }
  }

  if (remainingToDeduct > 0) {
    for (const g of affected_goals) {
      if (remainingToDeduct <= 0) break;
      const alreadyDeducted = deductions.find((d) => d.goal_id === g.id)?.amount || 0;
      const currentAvailableInGoal = roundMoney(g.reserved_amount - alreadyDeducted, currency);
      if (currentAvailableInGoal <= 0) continue;

      const toDeduct = Math.min(remainingToDeduct, currentAvailableInGoal);
      const roundedAmt = roundMoney(toDeduct, currency);

      db.prepare(`
        INSERT INTO savings_goal_movements (goal_id, account_id, currency, amount, kind, transaction_id, conversion_id, transfer_id, date, notes)
        VALUES (?, ?, ?, ?, 'auto_deduct', ?, ?, ?, ?, ?)
      `).run(
        g.id,
        account_id,
        currency,
        roundedAmt,
        ref_info.transaction_id || null,
        ref_info.conversion_id || null,
        ref_info.transfer_id || null,
        date,
        ref_info.notes || 'Deducción automática por invasión de reserva'
      );

      deductions.push({
        goal_id: g.id,
        goal_name: g.name,
        amount: roundedAmt
      });
      remainingToDeduct = roundMoney(remainingToDeduct - roundedAmt, currency);
    }
  }

  const deductionsSummary = deductions.map((d) => `${d.goal_name}: ${d.amount.toLocaleString('es-AR')} ${currency}`).join(', ');
  const warnings = [
    `Se dedujeron ${invasion_amount.toLocaleString('es-AR')} ${currency} de las reservas de objetivos de ahorro (${deductionsSummary}) para cubrir la operación.`
  ];

  return {
    invaded: true,
    requires_confirmation: false,
    invasion_amount,
    deductions,
    warnings
  };
}

/**
 * Persists custom display_order for savings goals (1..N) in a single transaction.
 */
export function reorderSavingsGoals(orderedIds) {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new Error('ordered_ids debe ser un array no vacío.');
  }

  const ids = orderedIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length !== orderedIds.length) {
    throw new Error('Todos los IDs deben ser números enteros válidos.');
  }

  withTransaction(() => {
    const updateStmt = db.prepare('UPDATE savings_goals SET display_order = ? WHERE id = ?');
    ids.forEach((id, index) => {
      updateStmt.run(index + 1, id);
    });
  });

  return true;
}

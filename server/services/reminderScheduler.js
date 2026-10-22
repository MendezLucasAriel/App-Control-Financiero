import { db, withTransaction } from '../db.js';
import { getLocalDate, getLocalTime, addMonths, getMonthDifference } from '../utils/dates.js';
import { getTelegramSettings, sendTelegramMessage } from './telegramBot.js';
import { calculatePacing, computeReachedMilestone, formatPacingMilestoneAlertMessage } from './pacingService.js';

export const REMINDER_THRESHOLDS = [7, 3, 1, 0];

// Format Argentine Peso or US Dollar currency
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

// Compute exact 'YYYY-MM-DD' due date for a given month, clamping day to month limits
export function getDueDateForMonth(monthStr, dueDay) {
  const [y, m] = monthStr.split('-').map(Number);
  const maxDays = new Date(y, m, 0).getDate();
  const clampedDay = Math.min(Math.max(1, dueDay || 10), maxDays);
  return `${monthStr}-${String(clampedDay).padStart(2, '0')}`;
}

// Calculate difference in whole days between today and target date
export function getDaysDifference(todayStr, targetDateStr) {
  const [y1, m1, d1] = todayStr.split('-').map(Number);
  const [y2, m2, d2] = targetDateStr.split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc2 - utc1) / (24 * 60 * 60 * 1000));
}

// Determine which milestone threshold applies to a given diffDays
export function getApplicableThreshold(diffDays) {
  if (diffDays === 0) return 0;
  if (diffDays === 1) return 1;
  if (diffDays <= 3 && diffDays >= 2) return 3;
  if (diffDays <= 7 && diffDays >= 4) return 7;
  return null;
}

// Check if current Argentine local time is within courtesy notification window (09:00 - 21:00 ART)
export function isWithinNotificationHours(referenceDate = new Date()) {
  const timeStr = referenceDate.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    hour12: false,
    timeZone: 'America/Argentina/Buenos_Aires'
  });
  const hour = parseInt(timeStr, 10);
  return hour >= 9 && hour < 21;
}

// Query pending reminders for a single target month
export function getPendingRemindersForMonth(dbInstance, targetMonth, referenceDate = new Date()) {
  const todayStr = getLocalDate(referenceDate);
  const pendingItems = [];

  // 1. Fixed Expenses active for targetMonth
  const fixedExpenses = dbInstance.prepare(`
    SELECT fe.id, fe.name, fe.due_day, fe.currency
    FROM fixed_expenses fe
    WHERE fe.is_active = 1
  `).all();

  for (const item of fixedExpenses) {
    // Check version applicable to targetMonth
    const version = dbInstance.prepare(`
      SELECT amount, payment_method, currency
      FROM fixed_expense_versions
      WHERE fixed_expense_id = ?
        AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC
      LIMIT 1
    `).get(item.id, targetMonth, targetMonth);

    if (!version || Number(version.amount) <= 0) continue;

    // Check payment status for targetMonth
    const payment = dbInstance.prepare(`
      SELECT status FROM fixed_expense_payments
      WHERE fixed_expense_id = ? AND month = ?
    `).get(item.id, targetMonth);

    if (payment && payment.status === 'paid') continue;

    const dueDate = getDueDateForMonth(targetMonth, item.due_day);
    const diffDays = getDaysDifference(todayStr, dueDate);
    const threshold = getApplicableThreshold(diffDays);

    if (threshold !== null) {
      // Check if this threshold notification was already sent
      const alreadySent = dbInstance.prepare(`
        SELECT id FROM due_reminders
        WHERE reminder_type = 'fixed_expense'
          AND ref_id = ?
          AND month = ?
          AND threshold_days = ?
      `).get(item.id, targetMonth, threshold);

      if (!alreadySent) {
        pendingItems.push({
          reminder_type: 'fixed_expense',
          ref_id: item.id,
          month: targetMonth,
          name: item.name,
          amount: Number(version.amount),
          currency: version.currency || item.currency || 'ARS',
          payment_method: version.payment_method || 'Mercado Pago',
          due_date: dueDate,
          diff_days: diffDays,
          threshold
        });
      }
    }
  }

  // 2. Installments active for targetMonth
  const installments = dbInstance.prepare(`
    SELECT i.id, i.description, i.installment_amount, i.total_installments,
           i.start_month, i.end_month, i.card_or_entity,
           COALESCE(cc.due_day, i.due_day) as effective_due_day
    FROM installments i
    LEFT JOIN credit_cards cc ON LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(cc.name)) AND cc.is_active = 1
    WHERE i.is_active = 1
      AND ? >= i.start_month AND ? <= i.end_month
  `).all(targetMonth, targetMonth);

  for (const item of installments) {
    if (Number(item.installment_amount) <= 0) continue;

    const payment = dbInstance.prepare(`
      SELECT status FROM installment_payments
      WHERE installment_id = ? AND month = ?
    `).get(item.id, targetMonth);

    if (payment && payment.status === 'paid') continue;

    const monthDiff = getMonthDifference(item.start_month, targetMonth);
    const installmentNumber = monthDiff + 1;
    const dueDate = getDueDateForMonth(targetMonth, item.effective_due_day);
    const diffDays = getDaysDifference(todayStr, dueDate);
    const threshold = getApplicableThreshold(diffDays);

    if (threshold !== null) {
      const alreadySent = dbInstance.prepare(`
        SELECT id FROM due_reminders
        WHERE reminder_type = 'installment'
          AND ref_id = ?
          AND month = ?
          AND threshold_days = ?
      `).get(item.id, targetMonth, threshold);

      if (!alreadySent) {
        pendingItems.push({
          reminder_type: 'installment',
          ref_id: item.id,
          month: targetMonth,
          name: `Cuota ${installmentNumber}/${item.total_installments}: ${item.description}`,
          amount: Number(item.installment_amount),
          payment_method: item.card_or_entity || 'Tarjeta de Crédito',
          due_date: dueDate,
          diff_days: diffDays,
          threshold
        });
      }
    }
  }

  return pendingItems;
}

// Find all due reminders for current month and next month (if near month end)
export function findPendingDueReminders(dbInstance, referenceDate = new Date()) {
  const todayStr = getLocalDate(referenceDate);
  const currentMonth = todayStr.slice(0, 7);
  const todayDay = parseInt(todayStr.slice(8, 10), 10);
  const [y, m] = currentMonth.split('-').map(Number);
  const daysInCurrentMonth = new Date(y, m, 0).getDate();

  const results = [...getPendingRemindersForMonth(dbInstance, currentMonth, referenceDate)];

  // If we are within 7 days of the end of the month, check next month's beginning
  if (todayDay > daysInCurrentMonth - 7) {
    const nextMonth = addMonths(currentMonth, 1);
    results.push(...getPendingRemindersForMonth(dbInstance, nextMonth, referenceDate));
  }

  return results;
}

// Format a list of items into a clean consolidated Telegram Markdown message
export function formatConsolidatedReminderMessage(items) {
  if (!Array.isArray(items) || items.length === 0) return null;

  // Group by diff_days
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.diff_days)) {
      groups.set(item.diff_days, []);
    }
    groups.get(item.diff_days).push(item);
  }

  // Sort groups ascending (0 = today first, then 1, 3, 7)
  const sortedDiffs = Array.from(groups.keys()).sort((a, b) => a - b);

  const isPlural = items.length > 1;
  let text = isPlural ? '⏰ *Recordatorio de Vencimientos*\n\n' : '⏰ *Recordatorio de Vencimiento*\n\n';

  for (const diff of sortedDiffs) {
    const groupItems = groups.get(diff);
    const sampleDueDate = groupItems[0].due_date;
    const [, mm, dd] = sampleDueDate.split('-');
    const dateDisplay = `${dd}/${mm}`;

    if (diff === 0) {
      text += `🚨 *¡${groupItems.length > 1 ? 'Vencen hoy' : 'Vence hoy'} (${dateDisplay})!*\n`;
    } else if (diff === 1) {
      text += `⚠️ *${groupItems.length > 1 ? 'Vencen mañana' : 'Vence mañana'} (${dateDisplay}) (últimas 24 hs):*\n`;
    } else {
      text += `📅 *${groupItems.length > 1 ? `Vencen en ${diff} días` : `Vence en ${diff} días`} (${dateDisplay}):*\n`;
    }

    for (const item of groupItems) {
      const typeLabel = item.reminder_type === 'fixed_expense' ? 'Gasto fijo' : 'Cuota';
      text += `• *${item.name}* [_${typeLabel}_]\n`;
      text += `   └ Monto: *${formatMoney(item.amount, item.currency || 'ARS')}* • ${item.payment_method}\n`;
    }
    text += '\n';
  }

  text += '💡 _Podés registrar el pago desde la app web o responder a este chat con tu comprobante o nota de voz._';
  return text.trim();
}

// Save sent reminders in SQLite to prevent duplicate alerts
export function recordSentReminders(dbInstance, items) {
  if (!Array.isArray(items) || items.length === 0) return;

  withTransaction(() => {
    const stmt = dbInstance.prepare(`
      INSERT OR IGNORE INTO due_reminders (reminder_type, ref_id, month, threshold_days)
      VALUES (?, ?, ?, ?)
    `);
    for (const item of items) {
      stmt.run(item.reminder_type, item.ref_id, item.month, item.threshold);
    }
  });
}

// Main check-and-send process
export async function checkAndSendReminders(dbInstance = db, options = {}) {
  const { token, chatId, enabled } = getTelegramSettings();
  if (!enabled || !token || !chatId) {
    return { sent: false, reason: 'bot_not_configured' };
  }

  const refDate = options.referenceDate || new Date();

  // Enforce 09:00 - 21:00 window unless force option is passed (e.g. testing)
  if (!options.force && !isWithinNotificationHours(refDate)) {
    return { sent: false, reason: 'outside_hours' };
  }

  const pendingItems = findPendingDueReminders(dbInstance, refDate);
  if (pendingItems.length === 0) {
    return { sent: false, count: 0 };
  }

  const messageText = formatConsolidatedReminderMessage(pendingItems);
  if (!messageText) {
    return { sent: false, count: 0 };
  }

  // Send message via Telegram
  let sendResult = null;
  if (!options.dryRun) {
    sendResult = await sendTelegramMessage(token, chatId, messageText);
  }

  // Record sent markers so they are not repeated
  if (!options.dryRun) {
    recordSentReminders(dbInstance, pendingItems);
  }

  return {
    sent: true,
    count: pendingItems.length,
    items: pendingItems,
    messageText,
    telegramResult: sendResult
  };
}

// Check and send weekly Sunday summary (20:00 - 21:00 ART)
export async function checkAndSendWeeklySummary(dbInstance = db, options = {}) {
  const { token, chatId, enabled } = getTelegramSettings();
  if (!enabled || !token || !chatId) {
    return { sent: false, reason: 'bot_not_configured' };
  }

  const refDate = options.referenceDate || new Date();
  const todayStr = getLocalDate(refDate);

  // Check if today is Sunday (day 0 in local ART)
  const [y, m, d] = todayStr.split('-').map(Number);
  const localDayOfWeek = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  if (!options.force && localDayOfWeek !== 0) {
    return { sent: false, reason: 'not_sunday' };
  }

  // Check courtesy hour (20:00 - 21:00 ART) unless forced
  const timeStr = getLocalTime(refDate);
  const [hour] = timeStr.split(':').map(Number);
  if (!options.force && (hour < 20 || hour >= 21)) {
    return { sent: false, reason: 'outside_weekly_hours' };
  }

  // Deduplication check via settings
  const lastSent = dbInstance.prepare("SELECT value FROM settings WHERE key = 'weekly_summary_last_sent'").get();
  if (!options.force && lastSent?.value === todayStr) {
    return { sent: false, reason: 'already_sent_today' };
  }

  // Calculate past 7 days (Monday through Sunday)
  const weekStartDateObj = new Date(Date.UTC(y, m - 1, d - 6, 12, 0, 0));
  const weekStartStr = weekStartDateObj.toISOString().slice(0, 10);

  // Sum expenses in this 7-day window
  const expRow = dbInstance.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count
    FROM transactions
    WHERE type = 'gasto'
      AND date >= ? AND date <= ?
      AND COALESCE(currency, 'ARS') = 'ARS'
  `).get(weekStartStr, todayStr);

  const weekTotal = expRow?.total || 0;
  const count = expRow?.count || 0;

  // Top 3 categories
  const topCategories = dbInstance.prepare(`
    SELECT COALESCE(c.name, 'Varios') as category, COALESCE(SUM(t.amount), 0) as total
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    WHERE t.type = 'gasto'
      AND t.date >= ? AND t.date <= ?
      AND COALESCE(t.currency, 'ARS') = 'ARS'
    GROUP BY category
    ORDER BY total DESC
    LIMIT 3
  `).all(weekStartStr, todayStr);

  // Upcoming due dates in next 7 days
  const upcomingReminders = findPendingDueReminders(dbInstance, refDate);

  const [, sM, sD] = weekStartStr.split('-');
  const [, eM, eD] = todayStr.split('-');
  let msg = `📊 *Resumen Semanal de Finanzas* (${sD}/${sM} al ${eD}/${eM})\n\n`;
  msg += `💸 *Total gastado en la semana:* *${formatMoney(weekTotal, 'ARS')}* (${count} ${count === 1 ? 'movimiento' : 'movimientos'})\n\n`;

  if (topCategories && topCategories.length > 0) {
    msg += `📁 *Principales categorías:*\n`;
    for (let i = 0; i < topCategories.length; i++) {
      const tc = topCategories[i];
      msg += `${i + 1}. *${tc.category}:* ${formatMoney(tc.total, 'ARS')}\n`;
    }
    msg += '\n';
  }

  if (upcomingReminders && upcomingReminders.length > 0) {
    msg += `📅 *Vencimientos de la próxima semana:*\n`;
    for (const r of upcomingReminders.slice(0, 4)) {
      const [, rM, rD] = r.due_date.split('-');
      msg += `• *${r.name}:* ${formatMoney(r.amount, r.currency || 'ARS')} (vence ${rD}/${rM})\n`;
    }
    msg += '\n';
  }

  msg += `✨ _¡Que comiences una excelente semana!_`;

  let sendResult = null;
  if (!options.dryRun) {
    sendResult = await sendTelegramMessage(token, chatId, msg);
    dbInstance.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('weekly_summary_last_sent', ?)").run(todayStr);
  }

  return {
    sent: true,
    weekTotal,
    count,
    messageText: msg,
    telegramResult: sendResult
  };
}

// Check and send monthly budget pace alert
export async function checkAndSendBudgetAlert(dbInstance = db, options = {}) {
  const { token, chatId, enabled } = getTelegramSettings();
  if (!enabled || !token || !chatId) {
    return { sent: false, reason: 'bot_not_configured' };
  }

  const refDate = options.referenceDate || new Date();
  const todayStr = getLocalDate(refDate);
  const currentMonth = todayStr.slice(0, 7);
  const todayDay = parseInt(todayStr.slice(8, 10), 10);

  // Only evaluate past day 15
  if (!options.force && todayDay < 15) {
    return { sent: false, reason: 'before_day_15' };
  }

  // Deduplication check: once per month
  const alertKey = `budget_alert_sent_${currentMonth}`;
  const alreadySent = dbInstance.prepare('SELECT value FROM settings WHERE key = ?').get(alertKey);
  if (!options.force && alreadySent) {
    return { sent: false, reason: 'already_sent_this_month' };
  }

  // Calculate current month's expenses
  const currentExpRow = dbInstance.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM transactions
    WHERE type = 'gasto'
      AND strftime('%Y-%m', date) = ?
      AND COALESCE(currency, 'ARS') = 'ARS'
  `).get(currentMonth);

  const currentExp = currentExpRow?.total || 0;
  if (currentExp <= 0) {
    return { sent: false, reason: 'no_expenses' };
  }

  // Calculate average of previous 2 months
  const prevMonth1 = addMonths(currentMonth, -1);
  const prevMonth2 = addMonths(currentMonth, -2);
  const prevExpRow = dbInstance.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total, COUNT(DISTINCT strftime('%Y-%m', date)) as months_count
    FROM transactions
    WHERE type = 'gasto'
      AND strftime('%Y-%m', date) IN (?, ?)
      AND COALESCE(currency, 'ARS') = 'ARS'
  `).get(prevMonth1, prevMonth2);

  const monthsCount = prevExpRow?.months_count || 0;
  if (monthsCount === 0) {
    return { sent: false, reason: 'insufficient_history' };
  }

  const avgMonthlyExp = prevExpRow.total / monthsCount;
  if (avgMonthlyExp <= 0) {
    return { sent: false, reason: 'no_historical_baseline' };
  }

  const paceRatio = currentExp / avgMonthlyExp;

  // Threshold: if past day 15 and already spent >= 75% of average monthly expenses
  if (!options.force && paceRatio < 0.75) {
    return { sent: false, reason: 'pace_below_threshold' };
  }

  const [y, m] = currentMonth.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const remainingDays = daysInMonth - todayDay;
  const pctDisplay = Math.round(paceRatio * 100);

  let msg = `⚠️ *Alerta de Ritmo de Gastos* (${currentMonth})\n\n`;
  msg += `A día ${todayDay}, tus gastos en pesos acumulan *${formatMoney(currentExp, 'ARS')}*.\n`;
  msg += `📈 Ya consumiste el *${pctDisplay}%* de tu gasto promedio mensual (${formatMoney(avgMonthlyExp, 'ARS')}).\n\n`;
  msg += `⏳ Te quedan *${remainingDays} días* para finalizar el mes.\n`;
  msg += `💡 _Sugerencia: Podés revisar tus gastos hormiga con /hormiga o moderar consumos discrecionales para cerrar el mes con saldo positivo._`;

  let sendResult = null;
  if (!options.dryRun) {
    sendResult = await sendTelegramMessage(token, chatId, msg);
    dbInstance.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, datetime("now"))').run(alertKey);
  }

  return {
    sent: true,
    currentExp,
    avgMonthlyExp,
    paceRatio,
    messageText: msg,
    telegramResult: sendResult
  };
}

/**
 * Evaluates variable expense pacing against historical benchmark milestones.
 * Triggers proactive alerts for 50%, 75%, 100%, and each 25% overdraft (125%, 150%...).
 * Uses smart jumping (e.g. 102% -> 156% jumps to 150% without intermediate spam).
 *
 * @param {object} dbInstance - SQLite database instance
 * @param {object} [options]
 * @param {Date} [options.referenceDate] - Custom date for evaluation
 * @param {boolean} [options.force] - Skip time-window and milestone-sent checks
 * @param {boolean} [options.dryRun] - Do not send Telegram message or save sent milestone
 * @param {string} [options.currency='ARS'] - Currency for pacing calculation
 * @returns {Promise<object>} Status object
 */
export async function checkAndSendPacingAlert(dbInstance = db, options = {}) {
  const { token, chatId, enabled } = getTelegramSettings();
  if (!enabled || !token || !chatId) {
    return { sent: false, reason: 'bot_not_configured' };
  }

  const refDate = options.referenceDate || new Date();

  // Enforce courtesy notification window (09:00 - 21:00 ART) unless forced
  if (!options.force && !isWithinNotificationHours(refDate)) {
    return { sent: false, reason: 'outside_hours' };
  }

  const todayStr = getLocalDate(refDate);
  const currentMonth = todayStr.slice(0, 7);
  const currency = options.currency || 'ARS';

  const pacingData = calculatePacing(dbInstance, {
    month: currentMonth,
    currency,
    todayStr
  });

  const B_3m = pacingData.variable_expenses.benchmark_3m;
  if (!B_3m || B_3m <= 0) {
    return { sent: false, reason: 'no_historical_benchmark' };
  }

  const V_t = pacingData.variable_expenses.accumulated;
  const spentRatioPct = (V_t / B_3m) * 100;
  const currentMilestone = computeReachedMilestone(spentRatioPct);

  if (currentMilestone === null) {
    return { sent: false, reason: 'no_milestone_reached', spentRatioPct };
  }

  const milestoneKey = `pacing_milestone_sent_${currentMonth}`;
  const row = dbInstance.prepare('SELECT value FROM settings WHERE key = ?').get(milestoneKey);
  const lastSentMilestone = row ? parseInt(row.value, 10) : 0;

  if (!options.force && currentMilestone <= lastSentMilestone) {
    return {
      sent: false,
      reason: 'milestone_already_sent',
      currentMilestone,
      lastSentMilestone
    };
  }

  const messageText = formatPacingMilestoneAlertMessage(pacingData, currentMilestone);
  let sendResult = null;

  if (!options.dryRun) {
    sendResult = await sendTelegramMessage(token, chatId, messageText);
    dbInstance.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(milestoneKey, String(currentMilestone));
  }

  return {
    sent: true,
    milestone: currentMilestone,
    previousMilestone: lastSentMilestone,
    spentRatioPct,
    pacingData,
    messageText,
    telegramResult: sendResult
  };
}

let activeIntervalTimer = null;

// Start periodic scheduler
export function startReminderScheduler(dbInstance = db, intervalMs = 15 * 60 * 1000) {
  if (activeIntervalTimer) {
    clearInterval(activeIntervalTimer);
  }

  // Initial non-blocking check on startup
  checkAndSendReminders(dbInstance).catch((err) => {
    console.error('[ReminderScheduler] Error en chequeo inicial:', err);
  });
  checkAndSendWeeklySummary(dbInstance).catch((err) => {
    console.error('[ReminderScheduler] Error en resumen semanal inicial:', err);
  });
  checkAndSendBudgetAlert(dbInstance).catch((err) => {
    console.error('[ReminderScheduler] Error en alerta de presupuesto inicial:', err);
  });
  checkAndSendPacingAlert(dbInstance).catch((err) => {
    console.error('[ReminderScheduler] Error en alerta de ritmo de gasto inicial:', err);
  });

  // Periodic interval
  activeIntervalTimer = setInterval(() => {
    checkAndSendReminders(dbInstance).catch((err) => {
      console.error('[ReminderScheduler] Error en chequeo periódico:', err);
    });
    checkAndSendWeeklySummary(dbInstance).catch((err) => {
      console.error('[ReminderScheduler] Error en resumen semanal periódico:', err);
    });
    checkAndSendBudgetAlert(dbInstance).catch((err) => {
      console.error('[ReminderScheduler] Error en alerta de presupuesto periódica:', err);
    });
    checkAndSendPacingAlert(dbInstance).catch((err) => {
      console.error('[ReminderScheduler] Error en alerta de ritmo de gasto periódica:', err);
    });
  }, intervalMs);

  return { running: true };
}

// Stop periodic scheduler
export function stopReminderScheduler() {
  if (activeIntervalTimer) {
    clearInterval(activeIntervalTimer);
    activeIntervalTimer = null;
  }
  return { running: false };
}

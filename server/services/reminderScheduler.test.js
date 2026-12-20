import test from 'node:test';
import assert from 'node:assert/strict';
import { db, initDatabase } from '../db.js';
import {
  getDueDateForMonth,
  getDaysDifference,
  getApplicableThreshold,
  isWithinNotificationHours,
  formatConsolidatedReminderMessage,
  findPendingDueReminders,
  recordSentReminders,
  checkAndSendReminders,
  checkAndSendWeeklySummary,
  checkAndSendBudgetAlert,
  checkAndSendPacingAlert,
  startReminderScheduler,
  stopReminderScheduler
} from './reminderScheduler.js';

initDatabase();

test('ReminderScheduler: getDueDateForMonth clamps day to valid month limits', () => {
  assert.equal(getDueDateForMonth('2026-10', 15), '2026-10-15');
  assert.equal(getDueDateForMonth('2026-02', 31), '2026-02-28');
  assert.equal(getDueDateForMonth('2026-04', 31), '2026-04-30');
  assert.equal(getDueDateForMonth('2026-11', 1), '2026-11-01');
  assert.equal(getDueDateForMonth('2026-10', null), '2026-10-10'); // fallback default day
});

test('ReminderScheduler: getDaysDifference calculates day delta accurately across months', () => {
  assert.equal(getDaysDifference('2026-10-10', '2026-10-17'), 7);
  assert.equal(getDaysDifference('2026-10-10', '2026-10-13'), 3);
  assert.equal(getDaysDifference('2026-10-10', '2026-10-11'), 1);
  assert.equal(getDaysDifference('2026-10-10', '2026-10-10'), 0);
  assert.equal(getDaysDifference('2026-10-28', '2026-11-04'), 7);
  assert.equal(getDaysDifference('2026-10-10', '2026-10-09'), -1);
});

test('ReminderScheduler: getApplicableThreshold returns 7, 3, 1, 0 or null', () => {
  assert.equal(getApplicableThreshold(0), 0, 'Today is milestone 0');
  assert.equal(getApplicableThreshold(1), 1, '1 day before is milestone 1');
  assert.equal(getApplicableThreshold(2), 3, '2 days before falls into milestone 3');
  assert.equal(getApplicableThreshold(3), 3, '3 days before is milestone 3');
  assert.equal(getApplicableThreshold(4), 7, '4 days before falls into milestone 7');
  assert.equal(getApplicableThreshold(5), 7, '5 days before falls into milestone 7');
  assert.equal(getApplicableThreshold(7), 7, '7 days before is milestone 7');
  assert.equal(getApplicableThreshold(8), null, '8 days before is out of window');
  assert.equal(getApplicableThreshold(-1), null, 'Overdue items do not qualify');
});

test('ReminderScheduler: isWithinNotificationHours checks 09:00 to 21:00 window in ART', () => {
  // 12:00 UTC = 09:00 ART -> EXACT opening boundary (must be true)
  assert.equal(isWithinNotificationHours(new Date('2026-10-10T12:00:00Z')), true);

  // 11:59:59 UTC = 08:59:59 ART -> just before opening (must be false)
  assert.equal(isWithinNotificationHours(new Date('2026-10-10T11:59:59Z')), false);

  // 18:00 UTC = 15:00 ART -> inside window
  assert.equal(isWithinNotificationHours(new Date('2026-10-10T18:00:00Z')), true);

  // 23:59:59 UTC = 20:59:59 ART -> just before closing (must be true)
  assert.equal(isWithinNotificationHours(new Date('2026-10-10T23:59:59Z')), true);

  // 00:00:00 UTC on next day = 21:00:00 ART -> EXACT closing boundary (must be false)
  assert.equal(isWithinNotificationHours(new Date('2026-10-11T00:00:00Z')), false);

  // 07:00 UTC = 04:00 ART -> outside window (early morning)
  assert.equal(isWithinNotificationHours(new Date('2026-10-10T07:00:00Z')), false);
});

test('ReminderScheduler: formatConsolidatedReminderMessage handles empty inputs, singulars, plurals and labels', () => {
  // Empty inputs
  assert.equal(formatConsolidatedReminderMessage([]), null);
  assert.equal(formatConsolidatedReminderMessage(null), null);
  assert.equal(formatConsolidatedReminderMessage(undefined), null);

  // Single item due in 24 hours (diff_days: 1)
  const singleTomorrow = [
    {
      reminder_type: 'fixed_expense',
      name: 'Internet Fibertel',
      amount: 15000,
      payment_method: 'Mercado Pago',
      due_date: '2026-10-11',
      diff_days: 1,
      threshold: 1
    }
  ];
  const msgSingleTomorrow = formatConsolidatedReminderMessage(singleTomorrow);
  assert.ok(msgSingleTomorrow.startsWith('⏰ *Recordatorio de Vencimiento*\n'));
  assert.ok(!msgSingleTomorrow.includes('Recordatorio de Vencimientos'));
  assert.ok(msgSingleTomorrow.includes('⚠️ *Vence mañana (11/10) (últimas 24 hs):*'));
  assert.ok(!msgSingleTomorrow.includes('Vencen mañana'));
  assert.ok(msgSingleTomorrow.includes('• *Internet Fibertel* [_Gasto fijo_]'));
  assert.ok(msgSingleTomorrow.includes('15.000'));

  // Single installment due today (diff_days: 0)
  const singleTodayInstallment = [
    {
      reminder_type: 'installment',
      name: 'Cuota 1/3: Zapatillas',
      amount: 22000,
      payment_method: 'Visa Santander',
      due_date: '2026-10-10',
      diff_days: 0,
      threshold: 0
    }
  ];
  const msgSingleToday = formatConsolidatedReminderMessage(singleTodayInstallment);
  assert.ok(msgSingleToday.startsWith('⏰ *Recordatorio de Vencimiento*\n'));
  assert.ok(msgSingleToday.includes('🚨 *¡Vence hoy (10/10)!*'));
  assert.ok(!msgSingleToday.includes('Vencen hoy'));
  assert.ok(msgSingleToday.includes('• *Cuota 1/3: Zapatillas* [_Cuota_]'));

  // Single item due in 3 days (diff_days: 3)
  const single3Days = [
    {
      reminder_type: 'fixed_expense',
      name: 'Expensas',
      amount: 45000,
      payment_method: 'Transferencia',
      due_date: '2026-10-13',
      diff_days: 3,
      threshold: 3
    }
  ];
  const msgSingle3Days = formatConsolidatedReminderMessage(single3Days);
  assert.ok(msgSingle3Days.includes('📅 *Vence en 3 días (13/10):*'));
  assert.ok(!msgSingle3Days.includes('Vencen en 3 días'));

  // Multiple items with mixed types and milestones
  const sampleItems = [
    {
      reminder_type: 'fixed_expense',
      name: 'Gimnasio Unlam',
      amount: 12000,
      payment_method: 'Efectivo',
      due_date: '2026-10-13',
      diff_days: 3,
      threshold: 3
    },
    {
      reminder_type: 'fixed_expense',
      name: 'Edenor Luz',
      amount: 18500,
      payment_method: 'Mercado Pago',
      due_date: '2026-10-13',
      diff_days: 3,
      threshold: 3
    },
    {
      reminder_type: 'installment',
      name: 'Cuota 2/6: Notebook',
      amount: 35000,
      payment_method: 'Visa Santander',
      due_date: '2026-10-10',
      diff_days: 0,
      threshold: 0
    },
    {
      reminder_type: 'installment',
      name: 'Cuota 1/12: Celular',
      amount: 50000,
      payment_method: 'Mastercard',
      due_date: '2026-10-10',
      diff_days: 0,
      threshold: 0
    }
  ];

  const msg = formatConsolidatedReminderMessage(sampleItems);
  assert.ok(msg);
  assert.ok(msg.startsWith('⏰ *Recordatorio de Vencimientos*\n'));
  // Due today section (multiple)
  assert.ok(msg.includes('🚨 *¡Vencen hoy (10/10)!*'));
  assert.ok(msg.includes('Cuota 2/6: Notebook'));
  assert.ok(msg.includes('Cuota 1/12: Celular'));
  assert.ok(msg.includes('• *Cuota 2/6: Notebook* [_Cuota_]'));
  // Due in 3 days section (multiple)
  assert.ok(msg.includes('📅 *Vencen en 3 días (13/10):*'));
  assert.ok(msg.includes('• *Gimnasio Unlam* [_Gasto fijo_]'));
  assert.ok(msg.includes('• *Edenor Luz* [_Gasto fijo_]'));
});

test('ReminderScheduler: finds pending due items, excludes paid ones, and deduplicates via due_reminders', () => {
  const TEST_FE_NAME = 'TEST_Reminder_Gym_' + Date.now();
  const TEST_INST_DESC = 'TEST_Reminder_Notebook_' + Date.now();
  let feId = null;
  let instId = null;

  try {
    // 0. Test recordSentReminders edge cases
    recordSentReminders(db, []);
    recordSentReminders(db, null);

    // 1. Create test fixed expense with due_day 15 starting 2026-10
    const feInfo = db.prepare(`
      INSERT INTO fixed_expenses (name, due_day, is_active)
      VALUES (?, 15, 1)
    `).run(TEST_FE_NAME);
    feId = Number(feInfo.lastInsertRowid);

    db.prepare(`
      INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from, payment_method)
      VALUES (?, 9500, '2026-10', 'Efectivo')
    `).run(feId);

    // 2. Create test installment with due_day 15 in range 2026-10 to 2026-12
    const instInfo = db.prepare(`
      INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity, is_active)
      VALUES (?, 30000, 10000, 3, '2026-10', '2026-12', 15, 'Visa Santander', 1)
    `).run(TEST_INST_DESC);
    instId = Number(instInfo.lastInsertRowid);

    // Reference date: 2026-10-12 (3 days before due_day 15)
    // 14:00 UTC = 11:00 ART
    const refDate3Days = new Date('2026-10-12T14:00:00Z');

    // Check detection of BOTH fixed expense and installment
    let pending = findPendingDueReminders(db, refDate3Days);
    const feItem = pending.find((p) => p.ref_id === feId && p.reminder_type === 'fixed_expense');
    assert.ok(feItem, 'Should detect fixed expense due in 3 days');
    assert.equal(feItem.diff_days, 3);
    assert.equal(feItem.threshold, 3);
    assert.equal(feItem.amount, 9500);
    assert.equal(feItem.payment_method, 'Efectivo');

    const instItem = pending.find((p) => p.ref_id === instId && p.reminder_type === 'installment');
    assert.ok(instItem, 'Should detect installment due in 3 days');
    assert.equal(instItem.diff_days, 3);
    assert.equal(instItem.threshold, 3);
    assert.equal(instItem.amount, 10000);
    assert.equal(instItem.payment_method, 'Visa Santander');
    assert.equal(instItem.name, `Cuota 1/3: ${TEST_INST_DESC}`);

    // 3. Record reminder sent for both
    recordSentReminders(db, [feItem, instItem]);

    // Subsequent search should NOT return them (deduplicated)
    pending = findPendingDueReminders(db, refDate3Days);
    assert.equal(pending.find((p) => p.ref_id === feId && p.reminder_type === 'fixed_expense'), undefined, 'Fixed expense deduplicated');
    assert.equal(pending.find((p) => p.ref_id === instId && p.reminder_type === 'installment'), undefined, 'Installment deduplicated');

    // 4. Next milestone (1 day before, 2026-10-14)
    const refDate1Day = new Date('2026-10-14T14:00:00Z');
    pending = findPendingDueReminders(db, refDate1Day);
    const feItem1Day = pending.find((p) => p.ref_id === feId && p.reminder_type === 'fixed_expense');
    const instItem1Day = pending.find((p) => p.ref_id === instId && p.reminder_type === 'installment');
    assert.ok(feItem1Day, 'Should detect milestone 1 day before for fixed expense');
    assert.equal(feItem1Day.threshold, 1);
    assert.ok(instItem1Day, 'Should detect milestone 1 day before for installment');
    assert.equal(instItem1Day.threshold, 1);

    // 5. Mark as paid in fixed_expense_payments and installment_payments
    db.prepare(`
      INSERT INTO fixed_expense_payments (fixed_expense_id, month, status)
      VALUES (?, '2026-10', 'paid')
    `).run(feId);

    db.prepare(`
      INSERT INTO installment_payments (installment_id, month, installment_number, status)
      VALUES (?, '2026-10', 1, 'paid')
    `).run(instId);

    // After marking as paid, neither should appear in pending
    pending = findPendingDueReminders(db, refDate1Day);
    assert.equal(pending.find((p) => p.ref_id === feId && p.reminder_type === 'fixed_expense'), undefined, 'Paid fixed expense excluded');
    assert.equal(pending.find((p) => p.ref_id === instId && p.reminder_type === 'installment'), undefined, 'Paid installment excluded');

  } finally {
    if (feId) {
      db.prepare('DELETE FROM due_reminders WHERE reminder_type = ? AND ref_id = ?').run('fixed_expense', feId);
      db.prepare('DELETE FROM fixed_expense_payments WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(feId);
    }
    if (instId) {
      db.prepare('DELETE FROM due_reminders WHERE reminder_type = ? AND ref_id = ?').run('installment', instId);
      db.prepare('DELETE FROM installment_payments WHERE installment_id = ?').run(instId);
      db.prepare('DELETE FROM installments WHERE id = ?').run(instId);
    }
  }
});

test('ReminderScheduler: checks end-of-month boundary across month transitions', () => {
  const TEST_FE_NOV = 'TEST_Reminder_Nov_' + Date.now();
  let feNovId = null;

  try {
    // Fixed expense with due_day = 1 starting in 2026-11
    const feInfo = db.prepare(`
      INSERT INTO fixed_expenses (name, due_day, is_active)
      VALUES (?, 1, 1)
    `).run(TEST_FE_NOV);
    feNovId = Number(feInfo.lastInsertRowid);

    db.prepare(`
      INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from)
      VALUES (?, 5000, '2026-11')
    `).run(feNovId);

    // Case A: 2026-10-24 (todayDay = 24 in 31-day month). 24 > 31 - 7 (24) is FALSE.
    // It should NOT check November.
    const refDateOct24 = new Date('2026-10-24T14:00:00Z');
    const pendingOct24 = findPendingDueReminders(db, refDateOct24);
    assert.equal(pendingOct24.find((p) => p.reminder_type === 'fixed_expense' && p.ref_id === feNovId), undefined, 'Oct 24 does not check Nov 01 yet');

    // Case B: 2026-10-25 (todayDay = 25 > 24). It checks November!
    // Days diff from 2026-10-25 to 2026-11-01 is 7 days -> threshold 7.
    const refDateOct25 = new Date('2026-10-25T14:00:00Z');
    const pendingOct25 = findPendingDueReminders(db, refDateOct25);
    const itemNov = pendingOct25.find((p) => p.reminder_type === 'fixed_expense' && p.ref_id === feNovId);
    assert.ok(itemNov, 'Oct 25 checks Nov 01 and detects 7-day milestone');
    assert.equal(itemNov.diff_days, 7);
    assert.equal(itemNov.threshold, 7);
    assert.equal(itemNov.payment_method, 'Mercado Pago'); // default fallback tested

  } finally {
    if (feNovId) {
      db.prepare('DELETE FROM due_reminders WHERE reminder_type = ? AND ref_id = ?').run('fixed_expense', feNovId);
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(feNovId);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(feNovId);
    }
  }
});

test('ReminderScheduler: checkAndSendReminders verifies configuration, hours, pending counts and dryRun', async () => {
  // Save current settings to restore later
  const originalSettings = db.prepare(`
    SELECT key, value FROM settings
    WHERE key IN ('telegram_bot_token', 'telegram_chat_id', 'telegram_bot_enabled')
  `).all();

  const setSetting = (k, v) => {
    db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = ?`).run(k, v, v);
  };

  const TEST_FE_CHECK = 'TEST_CheckAndSend_' + Date.now();
  let feCheckId = null;

  try {
    // 1. Bot not configured (disabled)
    setSetting('telegram_bot_enabled', '0');
    setSetting('telegram_bot_token', '');
    setSetting('telegram_chat_id', '');

    const resDisabled = await checkAndSendReminders(db, { force: true });
    assert.equal(resDisabled.sent, false);
    assert.equal(resDisabled.reason, 'bot_not_configured');

    // 1b. Bot disabled even with token and chatId populated
    setSetting('telegram_bot_enabled', '0');
    setSetting('telegram_bot_token', '123456:FAKE_TOKEN_ABC');
    setSetting('telegram_chat_id', '987654321');
    const resDisabledWithTokens = await checkAndSendReminders(db, { force: true });
    assert.equal(resDisabledWithTokens.sent, false);
    assert.equal(resDisabledWithTokens.reason, 'bot_not_configured');

    // 2. Bot configured
    setSetting('telegram_bot_enabled', '1');
    setSetting('telegram_bot_token', '123456:FAKE_TOKEN_ABC');
    setSetting('telegram_chat_id', '987654321');

    // 2a. Outside hours without force (07:00 UTC = 04:00 ART)
    const resOutside = await checkAndSendReminders(db, {
      referenceDate: new Date('2026-10-10T07:00:00Z'),
      force: false
    });
    assert.equal(resOutside.sent, false);
    assert.equal(resOutside.reason, 'outside_hours');

    // 2b. Inside hours (14:00 UTC = 11:00 ART), but zero items pending (reference date with no active items)
    const resNoItems = await checkAndSendReminders(db, {
      referenceDate: new Date('1999-01-01T14:00:00Z'),
      force: false,
      dryRun: true
    });
    assert.equal(resNoItems.sent, false);
    assert.equal(resNoItems.count, 0);

    // 2c. Create an item due today (2026-10-10) and run with dryRun: true
    const feInfo = db.prepare(`
      INSERT INTO fixed_expenses (name, due_day, is_active)
      VALUES (?, 10, 1)
    `).run(TEST_FE_CHECK);
    feCheckId = Number(feInfo.lastInsertRowid);

    db.prepare(`
      INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from)
      VALUES (?, 8000, '2026-10')
    `).run(feCheckId);

    const resDryRun = await checkAndSendReminders(db, {
      referenceDate: new Date('2026-10-10T14:00:00Z'),
      force: false,
      dryRun: true
    });
    assert.equal(resDryRun.sent, true);
    assert.ok(resDryRun.count >= 1);
    assert.ok(resDryRun.messageText.includes(TEST_FE_CHECK));

    // Because dryRun: true, it must NOT have recorded a marker in due_reminders
    const marker = db.prepare(`
      SELECT id FROM due_reminders
      WHERE reminder_type = 'fixed_expense' AND ref_id = ?
    `).get(feCheckId);
    assert.equal(marker, undefined, 'dryRun must not write to due_reminders');

  } finally {
    if (feCheckId) {
      db.prepare('DELETE FROM due_reminders WHERE reminder_type = ? AND ref_id = ?').run('fixed_expense', feCheckId);
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(feCheckId);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(feCheckId);
    }
    // Restore settings
    for (const s of originalSettings) {
      setSetting(s.key, s.value);
    }
  }
});

test('ReminderScheduler: startReminderScheduler and stopReminderScheduler lifecycle', () => {
  const started = startReminderScheduler(db, 60000);
  assert.equal(started.running, true);

  const stopped = stopReminderScheduler();
  assert.equal(stopped.running, false);
});

test('ReminderScheduler: checkAndSendWeeklySummary enforces Sunday and hours, and sends recap', async () => {
  // 1. Non-Sunday rejection (e.g. Wednesday 2026-10-14)
  const wednesday = new Date('2026-10-14T20:30:00Z');
  const resWed = await checkAndSendWeeklySummary(db, { referenceDate: wednesday, force: false });
  assert.equal(resWed.sent, false);
  assert.equal(resWed.reason, 'not_sunday');

  // 2. Sunday outside hours (e.g. Sunday 10:00 ART)
  const sundayMorning = new Date('2026-10-18T13:00:00Z'); // 10:00 ART
  const resMorning = await checkAndSendWeeklySummary(db, { referenceDate: sundayMorning, force: false });
  assert.equal(resMorning.sent, false);
  assert.equal(resMorning.reason, 'outside_weekly_hours');

  // 3. Sunday inside hours with force / dryRun
  const sundayEvening = new Date('2026-10-18T23:30:00Z'); // 20:30 ART
  const resSuccess = await checkAndSendWeeklySummary(db, {
    referenceDate: sundayEvening,
    force: true,
    dryRun: true
  });
  assert.equal(resSuccess.sent, true);
  assert.ok(resSuccess.messageText.includes('Resumen Semanal de Finanzas'));
  assert.ok(resSuccess.messageText.includes('Total gastado en la semana:'));
});

test('ReminderScheduler: checkAndSendBudgetAlert enforces day 15 threshold and sends warning when pace is high', async () => {
  // 1. Day before 15 (e.g. day 10)
  const day10 = new Date('2026-10-10T15:00:00Z');
  const resEarly = await checkAndSendBudgetAlert(db, { referenceDate: day10, force: false });
  assert.equal(resEarly.sent, false);
  assert.equal(resEarly.reason, 'before_day_15');

  // 2. Day 18 with history setup to trigger pace >= 75%
  let txIds = [];

  try {
    // History baseline: 50,000 per month
    const t1 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 50000, '2026-09-10', '12:00', 'Test Hist 1', 'ARS')`).run();
    const t2 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 50000, '2026-08-10', '12:00', 'Test Hist 2', 'ARS')`).run();
    // Current month expense: 45,000 (90% of baseline)
    const t3 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 45000, '2026-10-12', '12:00', 'Test Curr', 'ARS')`).run();
    txIds = [Number(t1.lastInsertRowid), Number(t2.lastInsertRowid), Number(t3.lastInsertRowid)];

    const resAlert = await checkAndSendBudgetAlert(db, {
      referenceDate: new Date('2026-10-18T15:00:00Z'),
      force: true,
      dryRun: true
    });

    assert.equal(resAlert.sent, true);
    assert.ok(resAlert.messageText.includes('Alerta de Ritmo de Gastos'));
    assert.ok(resAlert.messageText.includes('Ya consumiste el'));
    assert.ok(resAlert.paceRatio >= 0.75);
  } finally {
    for (const id of txIds) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
    }
  }
});



test('ReminderScheduler: checkAndSendPacingAlert enforces notification window, milestones, and smart jumping', async () => {
  // 1. Outside hours check (03:00 ART)
  const nightDate = new Date('2026-10-15T06:00:00Z'); // 03:00 ART
  const resNight = await checkAndSendPacingAlert(db, { referenceDate: nightDate, force: false });
  assert.equal(resNight.sent, false);
  assert.equal(resNight.reason, 'outside_hours');

  // Configure bot enabled in settings for test
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('telegram_bot_enabled', '1')").run();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('telegram_bot_token', 'fake_token_test')").run();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('telegram_chat_id', '12345678')").run();

  let txIds = [];
  const testMonth = '2026-10';
  const settingKey = `pacing_milestone_sent_${testMonth}`;
  db.prepare('DELETE FROM settings WHERE key = ?').run(settingKey);

  try {
    // 2. No history benchmark check
    const resNoHist = await checkAndSendPacingAlert(db, {
      referenceDate: new Date('2026-10-15T15:00:00Z'),
      force: true
    });
    assert.equal(resNoHist.sent, false);
    assert.equal(resNoHist.reason, 'no_historical_benchmark');

    // Setup 3-month baseline: 100,000 per month
    const h1 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 100000, '2026-09-10', '12:00', 'Hist M1', 'ARS')`).run();
    const h2 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 100000, '2026-08-10', '12:00', 'Hist M2', 'ARS')`).run();
    const h3 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 100000, '2026-07-10', '12:00', 'Hist M3', 'ARS')`).run();
    txIds.push(Number(h1.lastInsertRowid), Number(h2.lastInsertRowid), Number(h3.lastInsertRowid));

    // 3. Below 50% threshold: 30,000 spent -> no alert
    const c1 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 30000, '2026-10-05', '12:00', 'Curr M1', 'ARS')`).run();
    txIds.push(Number(c1.lastInsertRowid));

    const resBelow = await checkAndSendPacingAlert(db, {
      referenceDate: new Date('2026-10-15T15:00:00Z'),
      force: true,
      dryRun: true
    });
    assert.equal(resBelow.sent, false);
    assert.equal(resBelow.reason, 'no_milestone_reached');

    // 4. Hit 50% milestone: add 25,000 -> total 55,000 (55% of 100k)
    const c2 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 25000, '2026-10-06', '12:00', 'Curr M2', 'ARS')`).run();
    txIds.push(Number(c2.lastInsertRowid));

    const res50 = await checkAndSendPacingAlert(db, {
      referenceDate: new Date('2026-10-15T15:00:00Z'),
      force: true,
      dryRun: false // test persistence write to settings
    });
    assert.equal(res50.sent, true);
    assert.equal(res50.milestone, 50);
    assert.ok(res50.messageText.includes('50% del Presupuesto Variable'));

    // Check setting saved
    const savedSetting = db.prepare('SELECT value FROM settings WHERE key = ?').get(settingKey);
    assert.equal(savedSetting?.value, '50');

    // Subsequent check without new milestone should be skipped
    const resDup = await checkAndSendPacingAlert(db, {
      referenceDate: new Date('2026-10-15T15:00:00Z'),
      force: false,
      dryRun: true
    });
    assert.equal(resDup.sent, false);
    assert.equal(resDup.reason, 'milestone_already_sent');

    // 5. Smart Jump Anti-Spam: Sudden leap from 55% to 156% (total 156,000)
    // Add 101,000 -> total 156,000. It should emit milestone 150 (omitting 75, 100, 125)
    const c3 = db.prepare(`INSERT INTO transactions (type, amount, date, time, description, currency) VALUES ('gasto', 101000, '2026-10-10', '12:00', 'Curr Jump', 'ARS')`).run();
    txIds.push(Number(c3.lastInsertRowid));

    const resJump = await checkAndSendPacingAlert(db, {
      referenceDate: new Date('2026-10-15T15:00:00Z'),
      force: false,
      dryRun: false
    });
    assert.equal(resJump.sent, true);
    assert.equal(resJump.milestone, 150);
    assert.ok(resJump.messageText.includes('Sobregiro del 150% en Variables'));

    // Setting now updated to 150
    const jumpSetting = db.prepare('SELECT value FROM settings WHERE key = ?').get(settingKey);
    assert.equal(jumpSetting?.value, '150');

    // 6. Non-regression: if a transaction is deleted and spending drops to 110%, it does not send duplicate/lower alerts
    db.prepare('DELETE FROM transactions WHERE id = ?').run(Number(c3.lastInsertRowid));
    const resDrop = await checkAndSendPacingAlert(db, {
      referenceDate: new Date('2026-10-15T15:00:00Z'),
      force: false,
      dryRun: true
    });
    assert.equal(resDrop.sent, false);
    assert.equal(resDrop.reason, 'milestone_already_sent');
  } finally {
    for (const id of txIds) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
    }
    db.prepare('DELETE FROM settings WHERE key = ?').run(settingKey);
  }
});
test('ReminderScheduler: budget alert deduplication key persists properly in settings', () => {
  const testKey = 'budget_alert_sent_2099-01';
  try {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, datetime('now'))").run(testKey);
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(testKey);
    assert.ok(row?.value, 'Should store a valid datetime value');
  } finally {
    db.prepare('DELETE FROM settings WHERE key = ?').run(testKey);
  }
});


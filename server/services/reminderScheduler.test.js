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
  checkAndSendReminders
} from './reminderScheduler.js';

initDatabase();

test('ReminderScheduler: getDueDateForMonth clamps day to valid month limits', () => {
  assert.equal(getDueDateForMonth('2026-10', 15), '2026-10-15');
  assert.equal(getDueDateForMonth('2026-02', 31), '2026-02-28');
  assert.equal(getDueDateForMonth('2026-04', 31), '2026-04-30');
  assert.equal(getDueDateForMonth('2026-11', 1), '2026-11-01');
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
  // 13:00 UTC = 10:00 ART -> inside window
  const inside1 = new Date('2026-10-10T13:00:00Z');
  assert.equal(isWithinNotificationHours(inside1), true);

  // 18:00 UTC = 15:00 ART -> inside window
  const inside2 = new Date('2026-10-10T18:00:00Z');
  assert.equal(isWithinNotificationHours(inside2), true);

  // 07:00 UTC = 04:00 ART -> outside window (early morning)
  const outside1 = new Date('2026-10-10T07:00:00Z');
  assert.equal(isWithinNotificationHours(outside1), false);

  // 01:00 UTC on 2026-10-11 = 22:00 ART on 2026-10-10 -> outside window (night)
  const outside2 = new Date('2026-10-11T01:00:00Z');
  assert.equal(isWithinNotificationHours(outside2), false);
});

test('ReminderScheduler: formatConsolidatedReminderMessage groups multiple items by date and milestone', () => {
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
    }
  ];

  const msg = formatConsolidatedReminderMessage(sampleItems);
  assert.ok(msg);
  assert.ok(msg.includes('Recordatorio de Vencimientos'));
  // Due today should come first
  assert.ok(msg.includes('¡Vence hoy (10/10)!'));
  assert.ok(msg.includes('Cuota 2/6: Notebook'));
  assert.ok(msg.includes('35.000'));
  // Due in 3 days section should group both
  assert.ok(msg.includes('Vencen en 3 días (13/10):'));
  assert.ok(msg.includes('Gimnasio Unlam'));
  assert.ok(msg.includes('Edenor Luz'));
});

test('ReminderScheduler: finds pending due items, excludes paid ones, and deduplicates via due_reminders', () => {
  const TEST_FE_NAME = 'TEST_Reminder_Gym_' + Date.now();
  let feId = null;

  try {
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

    // Reference date: 2026-10-12 (3 days before due_day 15)
    // 14:00 UTC = 11:00 ART
    const refDate3Days = new Date('2026-10-12T14:00:00Z');

    // Check detection
    let pending = findPendingDueReminders(db, refDate3Days);
    const item = pending.find((p) => p.ref_id === feId && p.reminder_type === 'fixed_expense');
    assert.ok(item, 'Should detect fixed expense due in 3 days');
    assert.equal(item.diff_days, 3);
    assert.equal(item.threshold, 3);
    assert.equal(item.amount, 9500);

    // 2. Record reminder sent
    recordSentReminders(db, [item]);

    // Subsequent search should NOT return it (deduplicated)
    pending = findPendingDueReminders(db, refDate3Days);
    const itemAfterSent = pending.find((p) => p.ref_id === feId && p.reminder_type === 'fixed_expense');
    assert.equal(itemAfterSent, undefined, 'Must not return already recorded reminder');

    // 3. Next milestone (1 day before, 2026-10-14)
    const refDate1Day = new Date('2026-10-14T14:00:00Z');
    pending = findPendingDueReminders(db, refDate1Day);
    const item1Day = pending.find((p) => p.ref_id === feId && p.reminder_type === 'fixed_expense');
    assert.ok(item1Day, 'Should detect milestone 1 day before');
    assert.equal(item1Day.threshold, 1);

    // 4. Mark as paid in fixed_expense_payments
    db.prepare(`
      INSERT INTO fixed_expense_payments (fixed_expense_id, month, status)
      VALUES (?, '2026-10', 'paid')
    `).run(feId);

    // After marking as paid, it should NOT appear in pending
    pending = findPendingDueReminders(db, refDate1Day);
    const itemAfterPaid = pending.find((p) => p.ref_id === feId && p.reminder_type === 'fixed_expense');
    assert.equal(itemAfterPaid, undefined, 'Paid fixed expense must not be included');

  } finally {
    if (feId) {
      db.prepare('DELETE FROM due_reminders WHERE reminder_type = ? AND ref_id = ?').run('fixed_expense', feId);
      db.prepare('DELETE FROM fixed_expense_payments WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(feId);
    }
  }
});

test('ReminderScheduler: checkAndSendReminders dryRun executes cleanly without errors', async () => {
  const res = await checkAndSendReminders(db, {
    dryRun: true,
    force: true,
    referenceDate: new Date('2026-10-10T14:00:00Z')
  });

  assert.ok(res);
  assert.equal(typeof res.sent, 'boolean');
});

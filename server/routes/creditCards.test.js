import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import creditCardsRouter, { getCardBillingPeriod, getCardStatus } from './creditCards.js';
import { db, initDatabase } from '../db.js';
import { addMonths, getLocalDate } from '../utils/dates.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/credit-cards', creditCardsRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/credit-cards`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('getCardBillingPeriod computes correct cycle when due_day < closing_day', () => {
  // e.g. Due on 5th of September 2026, closes on 24th of August
  const cycle = getCardBillingPeriod('2026-09', 24, 5);

  assert.equal(cycle.dueDate, '2026-09-05');
  assert.equal(cycle.closingDate, '2026-08-24');
  assert.equal(cycle.prevClosingDate, '2026-07-24');
  assert.equal(cycle.periodFrom, '2026-07-25');
  assert.equal(cycle.periodTo, '2026-08-24');
});

test('getCardBillingPeriod computes correct cycle when due_day >= closing_day', () => {
  // e.g. Due on 25th of September 2026, closes on 10th of September
  const cycle = getCardBillingPeriod('2026-09', 10, 25);

  assert.equal(cycle.dueDate, '2026-09-25');
  assert.equal(cycle.closingDate, '2026-09-10');
  assert.equal(cycle.prevClosingDate, '2026-08-10');
  assert.equal(cycle.periodFrom, '2026-08-11');
  assert.equal(cycle.periodTo, '2026-09-10');
});

test('getCardBillingPeriod handles due_day exactly equal to closing_day', () => {
  const cycle = getCardBillingPeriod('2026-09', 15, 15);
  assert.equal(cycle.dueDate, '2026-09-15');
  assert.equal(cycle.closingDate, '2026-09-15');
  assert.equal(cycle.prevClosingDate, '2026-08-15');
  assert.equal(cycle.periodFrom, '2026-08-16');
  assert.equal(cycle.periodTo, '2026-09-15');
});

test('getCardBillingPeriod handles January and crosses year boundary', () => {
  // Due in Jan 2026, closes in Dec 2025
  const cycle = getCardBillingPeriod('2026-01', 24, 5);

  assert.equal(cycle.dueDate, '2026-01-05');
  assert.equal(cycle.closingDate, '2025-12-24');
  assert.equal(cycle.prevClosingDate, '2025-11-24');
  assert.equal(cycle.periodFrom, '2025-11-25');
  assert.equal(cycle.periodTo, '2025-12-24');
});

test('getCardBillingPeriod clamps day numbers for shorter months like February', () => {
  // Closes on 31st, March statement with due 10 -> previous close in Feb (max 28 in 2026)
  const cycle = getCardBillingPeriod('2026-03', 31, 10);

  assert.equal(cycle.dueDate, '2026-03-10');
  assert.equal(cycle.closingDate, '2026-02-28');
  assert.equal(cycle.prevClosingDate, '2026-01-31');
  assert.equal(cycle.periodFrom, '2026-02-01');
  assert.equal(cycle.periodTo, '2026-02-28');
});

test('Credit cards table exists and supports retroactive matching of installments and transactions', () => {
  // Clean up any test card
  db.prepare('DELETE FROM credit_cards WHERE name = ?').run('Test Card Retro');
  db.prepare('DELETE FROM installments WHERE description = ?').run('Compra Retro Test');
  db.prepare('DELETE FROM transactions WHERE description = ?').run('Gasto Retro Test');

  // 1. Insert installment and transaction BEFORE card exists (retroactive scenario)
  const instStmt = db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  instStmt.run('Compra Retro Test', 60000, 20000, 3, '2026-08', '2026-10', 5, 'Test Card Retro');

  const txStmt = db.prepare(`
    INSERT INTO transactions (type, amount, date, description, payment_method)
    VALUES ('gasto', ?, ?, ?, ?)
  `);
  // Date inside 2026-09 cycle (period: 2026-07-25 to 2026-08-24)
  txStmt.run(15000, '2026-08-10', 'Gasto Retro Test', 'Test Card Retro');

  // 2. Now insert the credit card
  const ccStmt = db.prepare(`
    INSERT INTO credit_cards (name, brand, closing_day, due_day, color)
    VALUES (?, ?, ?, ?, ?)
  `);
  const ccInfo = ccStmt.run('Test Card Retro', 'visa', 24, 5, '#10b981');
  const cardId = Number(ccInfo.lastInsertRowid);

  assert.ok(cardId > 0);

  // 3. Query card and verify statement calculation
  const card = db.prepare('SELECT * FROM credit_cards WHERE id = ?').get(cardId);
  assert.equal(card.name, 'Test Card Retro');
  assert.equal(card.brand, 'visa');
  assert.equal(card.closing_day, 24);
  assert.equal(card.due_day, 5);

  // Check retroactive matching
  const matchingInstallments = db.prepare(`
    SELECT * FROM installments
    WHERE LOWER(TRIM(card_or_entity)) = LOWER(TRIM(?))
      AND start_month <= '2026-09' AND end_month >= '2026-09'
  `).all(card.name);
  assert.equal(matchingInstallments.length, 1);
  assert.equal(matchingInstallments[0].installment_amount, 20000);

  const matchingTransactions = db.prepare(`
    SELECT * FROM transactions
    WHERE LOWER(TRIM(payment_method)) = LOWER(TRIM(?))
      AND date >= '2026-07-25' AND date <= '2026-08-24'
  `).all(card.name);
  assert.equal(matchingTransactions.length, 1);
  assert.equal(matchingTransactions[0].amount, 15000);

  // Clean up
  db.prepare('DELETE FROM credit_cards WHERE id = ?').run(cardId);
  db.prepare('DELETE FROM installments WHERE description = ?').run('Compra Retro Test');
  db.prepare('DELETE FROM transactions WHERE description = ?').run('Gasto Retro Test');
});

test('getCardStatus lifecycle and edge cases', async (t) => {
  await t.test('returns "open" when billing period is not closed yet', () => {
    const status = getCardStatus({
      isClosed: false,
      isPastDue: false,
      installmentsCount: 2,
      installmentsPendingTotal: 30000
    });
    assert.equal(status, 'open');
  });

  await t.test('returns "closed" when statement closed but due date has not passed yet', () => {
    const status = getCardStatus({
      isClosed: true,
      isPastDue: false,
      installmentsCount: 2,
      installmentsPendingTotal: 30000
    });
    assert.equal(status, 'closed');
  });

  await t.test('returns "paid" when all installments are paid before due date', () => {
    const status = getCardStatus({
      isClosed: true,
      isPastDue: false,
      installmentsCount: 2,
      installmentsPendingTotal: 0
    });
    assert.equal(status, 'paid');
  });

  await t.test('returns "overdue" when due date has passed with pending installments', () => {
    const status = getCardStatus({
      isClosed: true,
      isPastDue: true,
      installmentsCount: 2,
      installmentsPendingTotal: 15000
    });
    assert.equal(status, 'overdue');
  });

  await t.test('returns "paid" when due date has passed and all installments were paid', () => {
    const status = getCardStatus({
      isClosed: true,
      isPastDue: true,
      installmentsCount: 2,
      installmentsPendingTotal: 0
    });
    assert.equal(status, 'paid');
  });

  await t.test('returns "paid" when due date has passed with 0 installments (auto-assumed paid, avoiding negative days)', () => {
    const status = getCardStatus({
      isClosed: true,
      isPastDue: true,
      installmentsCount: 0,
      installmentsPendingTotal: 0
    });
    assert.equal(status, 'paid');
  });

  await t.test('returns "open" when billing period is not closed and 0 installments', () => {
    const status = getCardStatus({
      isClosed: false,
      isPastDue: false,
      installmentsCount: 0,
      installmentsPendingTotal: 0
    });
    assert.equal(status, 'open');
  });
});

test('updating card due_day synchronizes active installments while preserving historical ones', () => {
  const testCardName = 'Card Sync Test';
  // Clean up
  db.prepare('DELETE FROM credit_cards WHERE name = ?').run(testCardName);
  db.prepare('DELETE FROM installments WHERE card_or_entity = ?').run(testCardName);

  // 1. Create test card with due_day 5
  const ccInfo = db.prepare(`
    INSERT INTO credit_cards (name, brand, closing_day, due_day)
    VALUES (?, 'visa', 24, 5)
  `).run(testCardName);
  const cardId = Number(ccInfo.lastInsertRowid);

  // 2. Create a historical installment (ended in the past)
  db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
    VALUES (?, 10000, 5000, 2, '2025-01', '2025-02', 5, ?)
  `).run('Historical Plan', testCardName);

  // 3. Create an active installment (ongoing into future)
  db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
    VALUES (?, 50000, 10000, 5, '2026-08', '2026-12', 5, ?)
  `).run('Active Plan', testCardName);

  // 4. Simulate updating the card due_day to 13 (as in PUT /api/credit-cards/:id)
  const currentMonthStr = new Date().toISOString().slice(0, 7);
  const newDueDay = 13;

  db.prepare(`
    UPDATE credit_cards
    SET due_day = ?
    WHERE id = ?
  `).run(newDueDay, cardId);

  db.prepare(`
    UPDATE installments
    SET due_day = ?
    WHERE LOWER(TRIM(card_or_entity)) = LOWER(TRIM(?))
      AND end_month >= ?
  `).run(newDueDay, testCardName, currentMonthStr);

  // 5. Verify: Active plan got updated to 13
  const activePlan = db.prepare('SELECT * FROM installments WHERE description = ?').get('Active Plan');
  assert.equal(activePlan.due_day, 13);

  // 6. Verify: Historical plan PRESERVED its original due_day (5)
  const historicalPlan = db.prepare('SELECT * FROM installments WHERE description = ?').get('Historical Plan');
  assert.equal(historicalPlan.due_day, 5);

  // Clean up
  db.prepare('DELETE FROM credit_cards WHERE id = ?').run(cardId);
  db.prepare('DELETE FROM installments WHERE card_or_entity = ?').run(testCardName);
});

test('Credit Cards Express API: CRUD, statement calculations, and paying statement', async () => {
  const CARD_NAME = 'Visa Mutacion Test';

  // Cleanup
  const existingCards = db.prepare('SELECT id FROM credit_cards WHERE name = ?').all(CARD_NAME);
  for (const c of existingCards) {
    db.prepare('DELETE FROM installments WHERE card_or_entity = ?').run(CARD_NAME);
    db.prepare('DELETE FROM transactions WHERE payment_method = ?').run(CARD_NAME);
    db.prepare('DELETE FROM credit_cards WHERE id = ?').run(c.id);
  }

  let cardId = null;
  let instId = null;
  let cardNoInstId = null;

  try {
    // 1. Validation tests on POST /
    const badPostRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '', closing_day: 24, due_day: 5 })
    });
    assert.equal(badPostRes.status, 400);

    // 2. Create card successfully
    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: CARD_NAME,
        brand: 'visa',
        closing_day: 24,
        due_day: 5,
        color: '#3b82f6'
      })
    });
    assert.equal(createRes.status, 201);
    const createdCard = (await createRes.json()).data;
    assert.ok(createdCard.id > 0);
    cardId = createdCard.id;

    // 3. Duplicate name returns 409
    const dupRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: CARD_NAME,
        brand: 'visa',
        closing_day: 24,
        due_day: 5
      })
    });
    assert.equal(dupRes.status, 409);

    // 4. Create one installment and one transaction in cycle 2026-09 (period 2026-07-25 to 2026-08-24)
    const instInfo = db.prepare(`
      INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
      VALUES (?, 30000, 10000, 3, '2026-08', '2026-10', 5, ?)
    `).run('Notebook Cuotas', CARD_NAME);
    instId = Number(instInfo.lastInsertRowid);

    db.prepare(`
      INSERT INTO transactions (type, amount, date, description, payment_method)
      VALUES ('gasto', 5000, '2026-08-10', 'Compra Supermercado', ?)
    `).run(CARD_NAME);

    // Transaction outside period (should not be counted in 2026-09 cycle)
    db.prepare(`
      INSERT INTO transactions (type, amount, date, description, payment_method)
      VALUES ('gasto', 2000, '2026-08-25', 'Compra Fuera Periodo', ?)
    `).run(CARD_NAME);

    // 5. GET /api/credit-cards with default month and specific month
    const listDefaultRes = await fetch(baseUrl);
    assert.equal(listDefaultRes.status, 200);
    const listDefaultData = await listDefaultRes.json();
    assert.equal(listDefaultData.success, true);

    const listSepRes = await fetch(`${baseUrl}?month=2026-09`);
    assert.equal(listSepRes.status, 200);
    const listSepData = await listSepRes.json();
    const cardSummary = listSepData.data.find(c => c.id === cardId);
    assert.ok(cardSummary);
    assert.equal(cardSummary.summary.installments_count, 1);
    assert.equal(cardSummary.summary.installments_total, 10000);
    assert.equal(cardSummary.summary.installments_pending_total, 10000);
    assert.equal(cardSummary.summary.installments_paid_total, 0);
    assert.equal(cardSummary.summary.one_time_count, 1);
    assert.equal(cardSummary.summary.one_time_total, 5000);
    assert.equal(cardSummary.summary.statement_total, 15000);
    assert.equal(cardSummary.summary.is_overdue, true);

    // 6. GET /api/credit-cards/:id/statement
    const notFoundStatement = await fetch(`${baseUrl}/999999/statement`);
    assert.equal(notFoundStatement.status, 404);

    const statementRes = await fetch(`${baseUrl}/${cardId}/statement?month=2026-09`);
    assert.equal(statementRes.status, 200);
    const statementData = await statementRes.json();
    assert.equal(statementData.data.installments.length, 1);
    assert.equal(statementData.data.installments[0].payment_status, null);
    assert.equal(statementData.data.installments[0].is_paid, false);
    assert.equal(statementData.data.totals.is_fully_paid, false);
    assert.equal(statementData.data.one_time_charges.length, 1);
    assert.equal(statementData.data.one_time_charges[0].amount, 5000);
    assert.equal(statementData.data.next_statement_preview.installments_total, 10000);
    assert.equal(statementData.data.next_statement_preview.one_time_charges.length, 1);

    // 7. POST /api/credit-cards/:id/pay-statement
    const notFoundPay = await fetch(`${baseUrl}/999999/pay-statement`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month: '2026-09' })
    });
    assert.equal(notFoundPay.status, 404);

    const payRes = await fetch(`${baseUrl}/${cardId}/pay-statement`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month: '2026-09' })
    });
    assert.equal(payRes.status, 200);
    const payData = await payRes.json();
    assert.equal(payData.success, true);
    assert.equal(payData.updated_count, 1);

    // Verify payment status updated in credit-cards summary and statement detail
    const paidListRes = await fetch(`${baseUrl}?month=2026-09`);
    const paidSummary = (await paidListRes.json()).data.find(c => c.id === cardId);
    assert.equal(paidSummary.summary.installments_paid_total, 10000);
    assert.equal(paidSummary.summary.installments_pending_total, 0);
    assert.equal(paidSummary.summary.is_overdue, false);

    const paidStatementRes = await fetch(`${baseUrl}/${cardId}/statement?month=2026-09`);
    assert.equal(paidStatementRes.status, 200);
    const paidStatementData = await paidStatementRes.json();
    assert.equal(paidStatementData.data.installments[0].payment_status, 'paid');
    assert.equal(paidStatementData.data.installments[0].is_paid, true);
    assert.equal(paidStatementData.data.totals.is_fully_paid, true);

    // Test card with 0 installments and only one-time expenses in future month: is_fully_paid must be false
    const futureMonth = addMonths(getLocalDate().slice(0, 7), 1);
    const prevCycleMonth = addMonths(futureMonth, -1);

    db.prepare('DELETE FROM transactions WHERE payment_method = ?').run('Master No Cuotas');
    db.prepare('DELETE FROM credit_cards WHERE name = ?').run('Master No Cuotas');
    const cardNoInstInfo = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day)
      VALUES ('Master No Cuotas', 'mastercard', 28, 10)
    `).run();
    cardNoInstId = Number(cardNoInstInfo.lastInsertRowid);
    db.prepare(`
      INSERT INTO transactions (type, amount, date, description, payment_method)
      VALUES ('gasto', 8000, ?, 'Consumo Solo', 'Master No Cuotas')
    `).run(`${prevCycleMonth}-15`);

    const stmtNoInstRes = await fetch(`${baseUrl}/${cardNoInstId}/statement?month=${futureMonth}`);
    const stmtNoInstData = await stmtNoInstRes.json();
    assert.equal(stmtNoInstData.data.installments.length, 0);
    assert.equal(stmtNoInstData.data.totals.statement_total, 8000);
    assert.equal(stmtNoInstData.data.totals.is_fully_paid, false);

    // 8. PUT /api/credit-cards/:id and DELETE /api/credit-cards/:id
    const putRes = await fetch(`${baseUrl}/${cardId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ closing_day: 20, due_day: 10 })
    });
    assert.equal(putRes.status, 200);

    const delRes = await fetch(`${baseUrl}/${cardId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  } finally {
    db.prepare('DELETE FROM transactions WHERE payment_method = ?').run('Master No Cuotas');
    if (cardNoInstId) db.prepare('DELETE FROM credit_cards WHERE id = ?').run(cardNoInstId);
    if (instId) {
      db.prepare('DELETE FROM installments WHERE id = ?').run(instId);
      db.prepare('DELETE FROM installment_payments WHERE installment_id = ?').run(instId);
    }
    db.prepare('DELETE FROM transactions WHERE payment_method = ?').run(CARD_NAME);
    if (cardId) db.prepare('DELETE FROM credit_cards WHERE id = ?').run(cardId);
  }
});

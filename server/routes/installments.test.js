import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import installmentsRouter from './installments.js';
import { db, initDatabase } from '../db.js';
import { addMonths } from '../utils/dates.js';
import { 
  getOrCreateObligationsCategory, 
  syncRenameCardSubdivision,
  OBLIGATIONS_CATEGORY_NAME, 
  OBLIGATIONS_DEFAULT_SUBDIVISION_NAME 
} from '../utils/obligationsCategory.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/installments', installmentsRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/installments`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

function createTestDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      icon TEXT,
      color TEXT,
      is_default INTEGER DEFAULT 0
    );

    CREATE TABLE subdivisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      is_default INTEGER DEFAULT 0
    );

    CREATE TABLE installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL,
      total_amount REAL NOT NULL,
      installment_amount REAL NOT NULL,
      total_installments INTEGER NOT NULL,
      start_month TEXT NOT NULL,
      end_month TEXT NOT NULL,
      due_day INTEGER DEFAULT 10,
      card_or_entity TEXT,
      category_id INTEGER,
      subdivision_id INTEGER,
      is_active INTEGER DEFAULT 1
    );

    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      time TEXT,
      category_id INTEGER,
      subdivision_id INTEGER,
      description TEXT,
      payment_method TEXT,
      is_microexpense INTEGER DEFAULT 0
    );
  `);
  return db;
}

test('getOrCreateObligationsCategory creates specific card subdivisions under Pago de obligaciones', () => {
  const db = createTestDatabase();
  
  // 1. Create with specific card name
  const card1 = getOrCreateObligationsCategory(db, 'Visa Santander');
  assert.ok(card1.categoryId > 0);
  assert.ok(card1.subdivisionId > 0);
  assert.equal(card1.subdivisionName, 'Visa Santander');

  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(card1.categoryId);
  assert.equal(cat.name, OBLIGATIONS_CATEGORY_NAME);
  assert.equal(cat.type, 'gasto');

  const sub1 = db.prepare('SELECT * FROM subdivisions WHERE id = ?').get(card1.subdivisionId);
  assert.equal(sub1.name, 'Visa Santander');
  assert.equal(sub1.category_id, card1.categoryId);

  // 2. Create another subdivision under the same category
  const card2 = getOrCreateObligationsCategory(db, 'Mastercard Supervielle');
  assert.equal(card2.categoryId, card1.categoryId, 'Both subdivisions must share the same parent category');
  assert.notEqual(card2.subdivisionId, card1.subdivisionId, 'Different cards should have different subdivision IDs');
  assert.equal(card2.subdivisionName, 'Mastercard Supervielle');

  // 3. Fallback to default when no card name is passed
  const def = getOrCreateObligationsCategory(db, '');
  assert.equal(def.categoryId, card1.categoryId);
  assert.equal(def.subdivisionName, OBLIGATIONS_DEFAULT_SUBDIVISION_NAME);

  // 4. Idempotency: calling again with same card returns existing ID
  const card1Again = getOrCreateObligationsCategory(db, 'visa santander');
  assert.equal(card1Again.subdivisionId, card1.subdivisionId);

  const catCount = db.prepare('SELECT COUNT(*) as count FROM categories').get().count;
  assert.equal(catCount, 1);
  const subCount = db.prepare('SELECT COUNT(*) as count FROM subdivisions').get().count;
  assert.equal(subCount, 3); // Visa Santander, Mastercard Supervielle, Tarjeta de Crédito
});

test('syncRenameCardSubdivision renames subdivision under Pago de obligaciones', () => {
  const db = createTestDatabase();
  const created = getOrCreateObligationsCategory(db, 'Visa Santander');

  syncRenameCardSubdivision(db, 'Visa Santander', 'Visa Signature Santander');

  const updatedSub = db.prepare('SELECT * FROM subdivisions WHERE id = ?').get(created.subdivisionId);
  assert.equal(updatedSub.name, 'Visa Signature Santander');
});

test('existing installments are backfilled to specific card subdivisions under Pago de obligaciones', () => {
  const db = createTestDatabase();

  // Insert legacy installments with different cards
  db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, card_or_entity, category_id, subdivision_id)
    VALUES ('PC Gamer', 900000, 150000, 6, '2026-10', '2027-03', 'Mastercard Supervielle', NULL, NULL),
           ('Zapatillas', 120000, 40000, 3, '2026-10', '2027-01', 'Visa Santander', NULL, NULL)
  `).run();

  // Run backfill logic matching initDatabase()
  const allInsts = db.prepare('SELECT id, card_or_entity FROM installments').all();
  for (const inst of allInsts) {
    const { categoryId, subdivisionId } = getOrCreateObligationsCategory(db, inst.card_or_entity);
    db.prepare('UPDATE installments SET category_id = ?, subdivision_id = ? WHERE id = ?')
      .run(categoryId, subdivisionId, inst.id);
  }

  const rows = db.prepare(`
    SELECT i.description, i.card_or_entity, c.name as cat_name, s.name as sub_name
    FROM installments i
    JOIN categories c ON i.category_id = c.id
    JOIN subdivisions s ON i.subdivision_id = s.id
  `).all();

  assert.equal(rows.length, 2);
  assert.equal(rows[0].cat_name, 'Pago de obligaciones');
  assert.equal(rows[0].sub_name, 'Mastercard Supervielle');
  assert.equal(rows[1].cat_name, 'Pago de obligaciones');
  assert.equal(rows[1].sub_name, 'Visa Santander');
});

test('paying an installment creates transaction with card specific subdivision', () => {
  const db = createTestDatabase();
  const { categoryId, subdivisionId } = getOrCreateObligationsCategory(db, 'Mastercard Supervielle');

  const info = db.prepare(`
    INSERT INTO installments (
      description, total_amount, installment_amount, total_installments,
      start_month, end_month, due_day, card_or_entity, category_id, subdivision_id, is_active
    ) VALUES ('PC Gamer', 900000, 150000, 6, '2026-10', '2027-03', 10, 'Mastercard Supervielle', ?, ?, 1)
  `).run(categoryId, subdivisionId);
  const instId = Number(info.lastInsertRowid);

  const inst = db.prepare('SELECT * FROM installments WHERE id = ?').get(instId);

  // Transaction created when marking installment as paid
  const txInfo = db.prepare(`
    INSERT INTO transactions (
      type, amount, date, time, category_id, subdivision_id,
      description, payment_method, is_microexpense
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    'gasto',
    inst.installment_amount,
    '2026-10-10',
    '12:00',
    inst.category_id,
    inst.subdivision_id,
    `Cuota 1/6: ${inst.description} (${inst.card_or_entity})`,
    inst.card_or_entity
  );

  const createdTx = db.prepare(`
    SELECT t.*, c.name as cat_name, s.name as sub_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN subdivisions s ON t.subdivision_id = s.id
    WHERE t.id = ?
  `).get(Number(txInfo.lastInsertRowid));

  assert.equal(createdTx.payment_method, 'Mastercard Supervielle');
  assert.equal(createdTx.cat_name, 'Pago de obligaciones');
  assert.equal(createdTx.sub_name, 'Mastercard Supervielle');
});

test('Installments Express API: CRUD, monthly status calculation, summary, and payments lifecycle', async () => {
  const PLAN_NAME = 'Plan Mutacion Test';

  const cleanupAllTestItems = () => {
    const plans = db.prepare("SELECT id FROM installments WHERE description LIKE 'Plan %'").all();
    for (const p of plans) {
      db.prepare('DELETE FROM installment_payments WHERE installment_id = ?').run(p.id);
      db.prepare('DELETE FROM installments WHERE id = ?').run(p.id);
    }
    db.prepare("DELETE FROM credit_cards WHERE name = 'Visa Test Inst'").run();
  };

  cleanupAllTestItems();

  try {
    // Linked card with due_day 5 (while installment has due_day 10)
    const cardInfo = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day)
      VALUES ('Visa Test Inst', 'visa', 24, 5)
    `).run();
    const testCardId = Number(cardInfo.lastInsertRowid);

  // 1. Validation tests on POST /
  const badPostRes = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ description: '', total_amount: 1000 })
  });
  assert.equal(badPostRes.status, 400);

  // Compute dynamic relative months so the test never expires as calendar advances
  const todayMonthStr = new Date().toISOString().slice(0, 7);
  const todayDayNum = parseInt(new Date().toISOString().slice(8, 10), 10);
  const startMonth = addMonths(todayMonthStr, -2);
  const endMonth = addMonths(startMonth, 5);
  const beforeMonth = addMonths(startMonth, -1);
  const afterMonth = addMonths(endMonth, 1);
  const futurePlanMonth = addMonths(endMonth, 2);

  // 2. Create installment plan (6 cuotas de 10000, total 60000, de startMonth a endMonth)
  const createRes = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      description: PLAN_NAME,
      total_amount: 60000,
      total_installments: 6,
      start_month: startMonth,
      due_day: 10,
      card_or_entity: 'Visa Test Inst'
    })
  });
  assert.equal(createRes.status, 200);
  const createData = await createRes.json();
  assert.equal(createData.success, true);
  const planId = createData.data.id;
  assert.equal(createData.data.installment_amount, 10000);
  assert.equal(createData.data.end_month, endMonth);

  // 3. GET / with no month query (defaults to current month)
  const defaultListRes = await fetch(baseUrl);
  assert.equal(defaultListRes.status, 200);
  const defaultListData = await defaultListRes.json();
  assert.equal(defaultListData.success, true);

  // 4. GET / with month before start_month -> upcoming
  const beforeRes = await fetch(`${baseUrl}?month=${beforeMonth}`);
  const beforeData = await beforeRes.json();
  const planBefore = beforeData.data.find(p => p.id === planId);
  assert.ok(planBefore);
  assert.equal(planBefore.is_due_this_month, false);
  assert.equal(planBefore.status_for_month, 'upcoming');
  assert.equal(planBefore.current_installment_number, null);

  // 5. GET / with month after end_month -> completed
  const afterRes = await fetch(`${baseUrl}?month=${afterMonth}`);
  const afterData = await afterRes.json();
  const planAfter = afterData.data.find(p => p.id === planId);
  assert.ok(planAfter);
  assert.equal(planAfter.is_due_this_month, false);
  assert.equal(planAfter.status_for_month, 'completed');
  assert.equal(planAfter.current_installment_number, null);

  // 6. GET / with past month (startMonth) unpaid -> overdue (uses historical due_day 10)
  const pastRes = await fetch(`${baseUrl}?month=${startMonth}`);
  const pastData = await pastRes.json();
  const planPast = pastData.data.find(p => p.id === planId);
  assert.ok(planPast);
  assert.equal(planPast.is_due_this_month, true);
  assert.equal(planPast.due_day, 10);
  assert.equal(planPast.current_installment_number, 1);
  assert.equal(planPast.is_paid, false);
  assert.equal(planPast.is_overdue, true);
  assert.equal(planPast.status_for_month, 'overdue');

  // 7. GET / with future month (endMonth) unpaid -> pending (uses card due_day 5)
  const futureRes = await fetch(`${baseUrl}?month=${endMonth}`);
  const futureData = await futureRes.json();
  const planFuture = futureData.data.find(p => p.id === planId);
  assert.ok(planFuture);
  assert.equal(planFuture.is_due_this_month, true);
  assert.equal(planFuture.due_day, 5);
  assert.equal(planFuture.current_installment_number, 6);
  assert.equal(planFuture.is_paid, false);
  assert.equal(planFuture.is_overdue, false);
  assert.equal(planFuture.status_for_month, 'pending');

  // Current month due day tests (overdue if past due_day, pending if before due_day)
  const pPastDay = db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
    VALUES ('Plan Today Past Day', 1000, 1000, 1, ?, ?, 1, 'Efectivo')
  `).run(todayMonthStr, todayMonthStr);
  const pPastDayId = Number(pPastDay.lastInsertRowid);

  const pFutureDay = db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
    VALUES ('Plan Today Future Day', 1000, 1000, 1, ?, ?, 28, 'Efectivo')
  `).run(todayMonthStr, todayMonthStr);
  const pFutureDayId = Number(pFutureDay.lastInsertRowid);

  const pExactDay = db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
    VALUES ('Plan Today Exact Day', 1000, 1000, 1, ?, ?, ?, 'Efectivo')
  `).run(todayMonthStr, todayMonthStr, todayDayNum);
  const pExactDayId = Number(pExactDay.lastInsertRowid);

  // Baseline commitment for startMonth before inserting future plan
  const commBeforeFuture = (await (await fetch(`${baseUrl}/summary?month=${startMonth}`)).json()).data.this_month_commitment;

  // Future plan completely after endMonth to verify it doesn't count in startMonth
  const pFuturePlan = db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
    VALUES ('Plan Future', 50000, 50000, 1, ?, ?, 10, 'Efectivo')
  `).run(futurePlanMonth, futurePlanMonth);
  const pFuturePlanId = Number(pFuturePlan.lastInsertRowid);

  const todayListRes = await fetch(`${baseUrl}?month=${todayMonthStr}`);
  const todayListData = await todayListRes.json();
  const itemPastDay = todayListData.data.find(p => p.id === pPastDayId);
  const itemFutureDay = todayListData.data.find(p => p.id === pFutureDayId);
  const itemExactDay = todayListData.data.find(p => p.id === pExactDayId);
  const itemPlanToday = todayListData.data.find(p => p.id === planId);

  // Plan with card in current month must use card due_day 5 (not historical 10)
  assert.equal(itemPlanToday.due_day, 5);

  if (todayDayNum > 1) {
    assert.equal(itemPastDay.is_overdue, true);
    assert.equal(itemPastDay.status_for_month, 'overdue');
    assert.equal(itemPastDay.days_overdue, todayDayNum - 1);
  }
  if (todayDayNum <= 28) {
    assert.equal(itemFutureDay.is_overdue, false);
    assert.equal(itemFutureDay.status_for_month, 'pending');
  }

  // Exact due day (today) is still pending and not overdue
  assert.equal(itemExactDay.is_overdue, false);
  assert.equal(itemExactDay.status_for_month, 'pending');

  // 8. GET /summary without query (default) and with month startMonth
  const summaryDefaultRes = await fetch(`${baseUrl}/summary`);
  assert.equal(summaryDefaultRes.status, 200);
  const summaryDefaultData = await summaryDefaultRes.json();
  assert.equal(summaryDefaultData.success, true);

  const summaryRes = await fetch(`${baseUrl}/summary?month=${startMonth}`);
  assert.equal(summaryRes.status, 200);
  const summaryData = await summaryRes.json();
  assert.equal(summaryData.success, true);
  assert.ok(summaryData.data.total_financed >= 60000);
  assert.equal(summaryData.data.this_month_commitment, commBeforeFuture);
  assert.equal(summaryData.data.this_month_paid, 0);
  assert.ok(summaryData.data.this_month_overdue_count >= 1);
  assert.ok(summaryData.data.this_month_overdue_amount >= 10000);
  assert.equal(Array.isArray(summaryData.data.timeline), true);
  assert.equal(summaryData.data.timeline.length, 18);

  // Future month 2030-01: unpaid plan must NOT be overdue in summary
  db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
    VALUES ('Plan 2030', 44444, 44444, 1, '2030-01', '2030-01', 1, 'Efectivo')
  `).run();
  const summary2030 = await (await fetch(`${baseUrl}/summary?month=2030-01`)).json();
  assert.equal(summary2030.data.this_month_overdue_amount, 0);
  assert.equal(summary2030.data.this_month_overdue_count, 0);

  // 9. Payment validations on POST /:id/payment
  const badPayRes = await fetch(`${baseUrl}/${planId}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ month: '' })
  });
  assert.equal(badPayRes.status, 400);

  const notFoundPay = await fetch(`${baseUrl}/999999/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ month: startMonth, status: 'paid' })
  });
  assert.equal(notFoundPay.status, 404);

  // 10. Pay installment for startMonth with create_transaction = true
  const payRes = await fetch(`${baseUrl}/${planId}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      month: startMonth,
      status: 'paid',
      create_transaction: true,
      payment_method: 'Visa Test Inst'
    })
  });
  assert.equal(payRes.status, 200);
  const payData = await payRes.json();
  assert.equal(payData.success, true);

  // Verify payment status is now 'paid' and not overdue
  const paidCheckRes = await fetch(`${baseUrl}?month=${startMonth}`);
  const planPaidCheck = (await paidCheckRes.json()).data.find(p => p.id === planId);
  assert.equal(planPaidCheck.is_paid, true);
  assert.equal(planPaidCheck.status_for_month, 'paid');
  assert.equal(planPaidCheck.is_overdue, false);
  assert.ok(planPaidCheck.transaction_id > 0);

  // Verify summary now reflects the paid installment
  const summaryAfterPay = await (await fetch(`${baseUrl}/summary?month=${startMonth}`)).json();
  assert.ok(summaryAfterPay.data.this_month_paid >= 10000);

  // 11. Toggle payment back to pending (removes transaction)
  const unpayRes = await fetch(`${baseUrl}/${planId}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      month: startMonth,
      status: 'pending'
    })
  });
  assert.equal(unpayRes.status, 200);

  const unpayCheckRes = await fetch(`${baseUrl}?month=${startMonth}`);
  const planUnpayCheck = (await unpayCheckRes.json()).data.find(p => p.id === planId);
  assert.equal(planUnpayCheck.is_paid, false);
  assert.equal(planUnpayCheck.status_for_month, 'overdue');
  assert.equal(planUnpayCheck.transaction_id, null);

  assert.ok(pFuturePlanId > 0);

  } finally {
    cleanupAllTestItems();
  }
});

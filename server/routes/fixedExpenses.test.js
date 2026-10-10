import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import fixedExpensesRouter from './fixedExpenses.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/fixed-expenses', fixedExpensesRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/fixed-expenses`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Fixed Expenses: default payment method with temporal versioning, historical stability, and monthly override', async () => {
  const TEST_NAME = 'TEST_Gym_Vigencia_Historica';
  let fixedExpenseId = null;

  try {
    // 0. Clean any remnant test data
    const existingOld = db.prepare('SELECT id FROM fixed_expenses WHERE name = ?').all(TEST_NAME);
    for (const row of existingOld) {
      db.prepare('DELETE FROM transactions WHERE fixed_expense_id = ?').run(row.id);
      db.prepare('DELETE FROM fixed_expense_payments WHERE fixed_expense_id = ?').run(row.id);
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(row.id);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(row.id);
    }

    // 1. Create fixed expense with payment_method = 'Ualá' starting 2026-07
    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: TEST_NAME,
        amount: 5000,
        due_day: 10,
        effective_from: '2026-07',
        payment_method: 'Ualá'
      })
    });
    const createData = await createRes.json();
    assert.equal(createData.success, true, 'Creation must succeed');
    fixedExpenseId = createData.data.id;
    assert.equal(createData.data.payment_method, 'Ualá');

    // Verify initial version row
    const v1 = db.prepare('SELECT * FROM fixed_expense_versions WHERE fixed_expense_id = ?').get(fixedExpenseId);
    assert.ok(v1);
    assert.equal(v1.amount, 5000);
    assert.equal(v1.payment_method, 'Ualá');
    assert.equal(v1.effective_from, '2026-07');
    assert.equal(v1.effective_to, null);

    // 2. Query month 2026-07
    const resJuly = await fetch(`${baseUrl}?month=2026-07`);
    const dataJuly = await resJuly.json();
    assert.equal(dataJuly.success, true);
    const itemJuly = dataJuly.data.find((i) => i.id === fixedExpenseId);
    assert.ok(itemJuly, 'Should exist in July 2026');
    assert.equal(itemJuly.current_amount, 5000);
    assert.equal(itemJuly.payment_method, 'Ualá');
    assert.equal(itemJuly.default_payment_method, 'Ualá');

    // Query month prior to creation (e.g. 2026-06): should NOT appear
    const resJune = await fetch(`${baseUrl}?month=2026-06`);
    const dataJune = await resJune.json();
    const itemJune = dataJune.data.find((i) => i.id === fixedExpenseId);
    assert.equal(itemJune, undefined, 'Fixed expense should not exist before its effective_from month');

    // 3. Pay July (2026-07) and August (2026-08) with default Ualá
    const payJulyRes = await fetch(`${baseUrl}/${fixedExpenseId}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        month: '2026-07',
        status: 'paid',
        create_transaction: true
      })
    });
    const payJulyData = await payJulyRes.json();
    assert.equal(payJulyData.success, true);

    const payAugRes = await fetch(`${baseUrl}/${fixedExpenseId}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        month: '2026-08',
        status: 'paid',
        create_transaction: true
      })
    });
    const payAugData = await payAugRes.json();
    assert.equal(payAugData.success, true);

    // Corroborate transactions table
    const txJuly = db.prepare("SELECT * FROM transactions WHERE fixed_expense_id = ? AND description LIKE '%2026-07%'").get(fixedExpenseId);
    assert.ok(txJuly);
    assert.equal(txJuly.payment_method, 'Ualá');
    assert.equal(txJuly.amount, 5000);

    const txAug = db.prepare("SELECT * FROM transactions WHERE fixed_expense_id = ? AND description LIKE '%2026-08%'").get(fixedExpenseId);
    assert.ok(txAug);
    assert.equal(txAug.payment_method, 'Ualá');
    assert.equal(txAug.amount, 5000);

    // 4. In 2026-10, update amount to 8000 and payment_method to 'Supervielle' starting '2026-10'
    const updateRes = await fetch(`${baseUrl}/${fixedExpenseId}/update-amount`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        new_amount: 8000,
        payment_method: 'Supervielle',
        effective_from: '2026-10'
      })
    });
    const updateData = await updateRes.json();
    assert.equal(updateData.success, true);

    // Check version records in DB
    const versions = db.prepare('SELECT * FROM fixed_expense_versions WHERE fixed_expense_id = ? ORDER BY effective_from ASC').all(fixedExpenseId);
    assert.equal(versions.length, 2);
    // Version 1
    assert.equal(versions[0].effective_from, '2026-07');
    assert.equal(versions[0].effective_to, '2026-09');
    assert.equal(versions[0].amount, 5000);
    assert.equal(versions[0].payment_method, 'Ualá');
    // Version 2
    assert.equal(versions[1].effective_from, '2026-10');
    assert.equal(versions[1].effective_to, null);
    assert.equal(versions[1].amount, 8000);
    assert.equal(versions[1].payment_method, 'Supervielle');

    // 5. Corroborate Historical Stability (Past months remain untouched)
    // 5a. Past paid month: August (2026-08)
    const checkAugRes = await fetch(`${baseUrl}?month=2026-08`);
    const checkAugData = await checkAugRes.json();
    const itemAug = checkAugData.data.find((i) => i.id === fixedExpenseId);
    assert.equal(itemAug.current_amount, 5000);
    assert.equal(itemAug.payment_method, 'Ualá');
    assert.equal(itemAug.payment_status, 'paid');

    // 5b. Past pending month: September (2026-09)
    const checkSepRes = await fetch(`${baseUrl}?month=2026-09`);
    const checkSepData = await checkSepRes.json();
    const itemSep = checkSepData.data.find((i) => i.id === fixedExpenseId);
    assert.equal(itemSep.current_amount, 5000);
    assert.equal(itemSep.payment_method, 'Ualá');
    assert.equal(itemSep.default_payment_method, 'Ualá');
    assert.notEqual(itemSep.payment_status, 'paid');

    // 5c. New active month: October (2026-10)
    const checkOctRes = await fetch(`${baseUrl}?month=2026-10`);
    const checkOctData = await checkOctRes.json();
    const itemOct = checkOctData.data.find((i) => i.id === fixedExpenseId);
    assert.equal(itemOct.current_amount, 8000);
    assert.equal(itemOct.payment_method, 'Supervielle');
    assert.equal(itemOct.default_payment_method, 'Supervielle');

    // 5d. Future month: November (2026-11)
    const checkNovRes = await fetch(`${baseUrl}?month=2026-11`);
    const checkNovData = await checkNovRes.json();
    const itemNov = checkNovData.data.find((i) => i.id === fixedExpenseId);
    assert.equal(itemNov.current_amount, 8000);
    assert.equal(itemNov.payment_method, 'Supervielle');

    // 6. Monthly override payment for 2026-10: paid with 'Efectivo'
    const payOctOverrideRes = await fetch(`${baseUrl}/${fixedExpenseId}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        month: '2026-10',
        status: 'paid',
        create_transaction: true,
        payment_method: 'Efectivo' // Override!
      })
    });
    const payOctOverrideData = await payOctOverrideRes.json();
    assert.equal(payOctOverrideData.success, true);

    // Corroborate transaction created with 'Efectivo'
    const txOct = db.prepare("SELECT * FROM transactions WHERE fixed_expense_id = ? AND description LIKE '%2026-10%'").get(fixedExpenseId);
    assert.ok(txOct);
    assert.equal(txOct.payment_method, 'Efectivo');
    assert.equal(txOct.amount, 8000);

    // Corroborate GET 2026-10 returns Efectivo for payment_method (paid transaction truth)
    // but default_payment_method remains Supervielle
    const checkOctPaidRes = await fetch(`${baseUrl}?month=2026-10`);
    const checkOctPaidData = await checkOctPaidRes.json();
    const itemOctPaid = checkOctPaidData.data.find((i) => i.id === fixedExpenseId);
    assert.equal(itemOctPaid.payment_status, 'paid');
    assert.equal(itemOctPaid.payment_method, 'Efectivo');
    assert.equal(itemOctPaid.default_payment_method, 'Supervielle');

    // Corroborate future month 2026-11 STILL has Supervielle as default payment method!
    const checkNovPendingRes = await fetch(`${baseUrl}?month=2026-11`);
    const checkNovPendingData = await checkNovPendingRes.json();
    const itemNovPending = checkNovPendingData.data.find((i) => i.id === fixedExpenseId);
    assert.equal(itemNovPending.payment_method, 'Supervielle');
    assert.equal(itemNovPending.default_payment_method, 'Supervielle');

  } finally {
    // Clean up test data
    if (fixedExpenseId) {
      db.prepare('DELETE FROM transactions WHERE fixed_expense_id = ?').run(fixedExpenseId);
      db.prepare('DELETE FROM fixed_expense_payments WHERE fixed_expense_id = ?').run(fixedExpenseId);
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(fixedExpenseId);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(fixedExpenseId);
    }
  }
});

test('Fixed Expenses: payment accepts custom date and time or falls back to local time', async () => {
  const TEST_NAME = 'TEST_Fe_Local_Time_' + Date.now();
  let feId = null;

  try {
    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: TEST_NAME,
        amount: 12000,
        due_day: 15,
        effective_from: '2026-10',
        payment_method: 'Efectivo'
      })
    });
    const createData = await createRes.json();
    assert.equal(createData.success, true);
    feId = createData.data.id;

    // Pay with custom date and time
    const payRes = await fetch(`${baseUrl}/${feId}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        month: '2026-10',
        status: 'paid',
        create_transaction: true,
        date: '2026-10-10',
        time: '09:30'
      })
    });
    const payData = await payRes.json();
    assert.equal(payData.success, true);

    const tx = db.prepare('SELECT * FROM transactions WHERE fixed_expense_id = ?').get(feId);
    assert.ok(tx);
    assert.equal(tx.date, '2026-10-10');
    assert.equal(tx.time, '09:30');
  } finally {
    if (feId) {
      db.prepare('DELETE FROM transactions WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expense_payments WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(feId);
    }
  }
});


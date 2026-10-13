import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import analyticsRouter from './analytics.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/analytics', analyticsRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/analytics`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Analytics: paying an installment does not duplicate it as a variable expense in monthly total expenses', async () => {
  const TEST_MONTH = '2099-05';
  let instId = null;
  let varTxId = null;
  let payTxId = null;
  let payRecordId = null;

  try {
    // 1. Insert a variable expense of 50,000
    const varTx = db.prepare(`
      INSERT INTO transactions (type, amount, date, description, is_microexpense)
      VALUES ('gasto', 50000, ?, 'Supermercado Test', 0)
    `).run(`${TEST_MONTH}-05`);
    varTxId = Number(varTx.lastInsertRowid);

    // 2. Insert an active installment of 25,000 for TEST_MONTH
    const inst = db.prepare(`
      INSERT INTO installments (
        description, total_amount, installment_amount, total_installments,
        start_month, end_month, card_or_entity, is_active
      ) VALUES ('PlayStation 5 Test', 75000, 25000, 3, ?, ?, 'Visa Test', 1)
    `).run(TEST_MONTH, '2099-07');
    instId = Number(inst.lastInsertRowid);

    // 3. Query monthly analytics with installment pending
    const resPending = await fetch(`${baseUrl}/monthly?month=${TEST_MONTH}`);
    const jsonPending = await resPending.json();
    assert.equal(jsonPending.success, true);

    const summaryPending = jsonPending.data.summary;
    assert.equal(summaryPending.total_variable_expenses, 50000);
    assert.equal(summaryPending.installment_fixed_expenses, 25000);

    // 4. Simulate paying the installment: create transaction and link in installment_payments
    const payTx = db.prepare(`
      INSERT INTO transactions (type, amount, date, description, payment_method, is_microexpense)
      VALUES ('gasto', 25000, ?, 'Pago Cuota PS5 1/3', 'Visa Test', 0)
    `).run(`${TEST_MONTH}-10`);
    payTxId = Number(payTx.lastInsertRowid);

    const payRecord = db.prepare(`
      INSERT INTO installment_payments (
        installment_id, month, installment_number, status, paid_at, transaction_id
      ) VALUES (?, ?, 1, 'paid', datetime('now'), ?)
    `).run(instId, TEST_MONTH, payTxId);
    payRecordId = Number(payRecord.lastInsertRowid);

    // 5. Query monthly analytics with installment PAID
    const resPaid = await fetch(`${baseUrl}/monthly?month=${TEST_MONTH}`);
    const jsonPaid = await resPaid.json();
    assert.equal(jsonPaid.success, true);

    const summaryPaid = jsonPaid.data.summary;
    // CRITICAL: total_variable_expenses must NOT include the 25,000 paid installment!
    assert.equal(summaryPaid.total_variable_expenses, 50000, 'Variable expenses must remain 50,000 and not double-count the paid installment');
    assert.equal(summaryPaid.installment_fixed_expenses, 25000);
    assert.equal(summaryPaid.paid_fixed_expenses >= 25000, true);

    // CRITICAL: variable expenses + installment commitment must remain exactly equal before and after payment!
    const nonRegularCommitmentPending = summaryPending.total_variable_expenses + summaryPending.installment_fixed_expenses;
    const nonRegularCommitmentPaid = summaryPaid.total_variable_expenses + summaryPaid.installment_fixed_expenses;
    assert.equal(nonRegularCommitmentPaid, nonRegularCommitmentPending, 'Commitment excluding regular fixed must not increase upon payment');

    // Net delta in total expenses adjusted for any concurrent regular fixed expenses must be 0
    const netPending = summaryPending.total_expenses - (summaryPending.regular_fixed_expenses || 0);
    const netPaid = summaryPaid.total_expenses - (summaryPaid.regular_fixed_expenses || 0);
    assert.equal(netPaid, netPending, 'Total expenses minus regular fixed must remain strictly identical');

  } finally {
    // Cleanup
    if (payRecordId) db.prepare('DELETE FROM installment_payments WHERE id = ?').run(payRecordId);
    if (payTxId) db.prepare('DELETE FROM transactions WHERE id = ?').run(payTxId);
    if (varTxId) db.prepare('DELETE FROM transactions WHERE id = ?').run(varTxId);
    if (instId) db.prepare('DELETE FROM installments WHERE id = ?').run(instId);
  }
});

test('Analytics: monthly endpoint strictly isolates ARS and USD, returning counterpart_summary', async () => {
  const TEST_MONTH = '2099-06';
  let arsTxId = null;
  let usdTxId = null;
  let usdFeId = null;
  let usdVersionId = null;

  try {
    // 1. Insert ARS expense: $10,000
    const arsTx = db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description, is_microexpense)
      VALUES ('gasto', 10000, 'ARS', ?, 'Gasto en Pesos Test', 0)
    `).run(`${TEST_MONTH}-02`);
    arsTxId = Number(arsTx.lastInsertRowid);

    // 2. Insert USD expense: US$ 25
    const usdTx = db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description, is_microexpense)
      VALUES ('gasto', 25, 'USD', ?, 'Gasto en Dolares Test', 0)
    `).run(`${TEST_MONTH}-03`);
    usdTxId = Number(usdTx.lastInsertRowid);

    // 3. Insert USD fixed expense: US$ 15
    const fe = db.prepare(`
      INSERT INTO fixed_expenses (name, currency, is_active)
      VALUES ('ChatGPT Plus USD', 'USD', 1)
    `).run();
    usdFeId = Number(fe.lastInsertRowid);

    const fev = db.prepare(`
      INSERT INTO fixed_expense_versions (fixed_expense_id, amount, currency, effective_from)
      VALUES (?, 15, 'USD', ?)
    `).run(usdFeId, TEST_MONTH);
    usdVersionId = Number(fev.lastInsertRowid);

    // Query ARS monthly analytics
    const resArs = await fetch(`${baseUrl}/monthly?month=${TEST_MONTH}&currency=ARS`);
    const jsonArs = await resArs.json();
    assert.equal(jsonArs.success, true);
    assert.equal(jsonArs.data.currency, 'ARS');

    // ARS summary should only have the 10,000 ARS expense (plus any preexisting DB fixtures if any)
    assert.equal(jsonArs.data.summary.total_variable_expenses >= 10000, true);
    // Counterpart summary in ARS response must reflect the USD numbers!
    assert.equal(jsonArs.data.counterpart_summary.currency, 'USD');
    assert.equal(jsonArs.data.counterpart_summary.total_variable_expenses >= 25, true);
    assert.equal(jsonArs.data.counterpart_summary.regular_fixed_expenses >= 15, true);

    // Query USD monthly analytics
    const resUsd = await fetch(`${baseUrl}/monthly?month=${TEST_MONTH}&currency=USD`);
    const jsonUsd = await resUsd.json();
    assert.equal(jsonUsd.success, true);
    assert.equal(jsonUsd.data.currency, 'USD');

    // In USD summary:
    assert.equal(jsonUsd.data.summary.total_variable_expenses, 25);
    assert.equal(jsonUsd.data.summary.regular_fixed_expenses, 15);
    assert.equal(jsonUsd.data.summary.installment_fixed_expenses, 0, 'Installments are 0 for USD');
    assert.equal(jsonUsd.data.summary.total_expenses, 40);

    // In USD counterpart_summary:
    assert.equal(jsonUsd.data.counterpart_summary.currency, 'ARS');
    assert.equal(jsonUsd.data.counterpart_summary.total_variable_expenses >= 10000, true);

  } finally {
    if (arsTxId) db.prepare('DELETE FROM transactions WHERE id = ?').run(arsTxId);
    if (usdTxId) db.prepare('DELETE FROM transactions WHERE id = ?').run(usdTxId);
    if (usdVersionId) db.prepare('DELETE FROM fixed_expense_versions WHERE id = ?').run(usdVersionId);
    if (usdFeId) db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(usdFeId);
  }
});

test('Analytics: distribution endpoint strictly isolates ARS and USD', async () => {
  const TEST_MONTH = '2099-06';
  let arsTxId = null;
  let usdTxId = null;

  try {
    const arsTx = db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description, is_microexpense)
      VALUES ('gasto', 75000, 'ARS', ?, 'Gasto Pesos Dist Test', 0)
    `).run(`${TEST_MONTH}-10`);
    arsTxId = Number(arsTx.lastInsertRowid);

    const usdTx = db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description, is_microexpense)
      VALUES ('gasto', 120, 'USD', ?, 'Gasto Dolares Dist Test', 0)
    `).run(`${TEST_MONTH}-11`);
    usdTxId = Number(usdTx.lastInsertRowid);

    const resArs = await fetch(`${baseUrl}/distribution?month=${TEST_MONTH}&period=current&currency=ARS`);
    const jsonArs = await resArs.json();
    assert.equal(jsonArs.success, true);
    assert.equal(jsonArs.data.currency, 'ARS');
    assert.equal(jsonArs.data.total_amount >= 75000, true);

    const resUsd = await fetch(`${baseUrl}/distribution?month=${TEST_MONTH}&period=current&currency=USD`);
    const jsonUsd = await resUsd.json();
    assert.equal(jsonUsd.success, true);
    assert.equal(jsonUsd.data.currency, 'USD');
    assert.equal(jsonUsd.data.total_amount, 120);

  } finally {
    if (arsTxId) db.prepare('DELETE FROM transactions WHERE id = ?').run(arsTxId);
    if (usdTxId) db.prepare('DELETE FROM transactions WHERE id = ?').run(usdTxId);
  }
});

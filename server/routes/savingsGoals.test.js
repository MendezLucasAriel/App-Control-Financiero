import test, { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import savingsGoalsRouter from './savingsGoals.js';
import accountsRouter from './accounts.js';
import transactionsRouter from './transactions.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/savings-goals', savingsGoalsRouter);
app.use('/api/accounts', accountsRouter);
app.use('/api/transactions', transactionsRouter);

let server;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

let testAcc1, testAcc2;

function cleanupTestData() {
  const testAccs = db.prepare("SELECT id FROM accounts WHERE name LIKE 'TEST_ACC_%'").all();
  const testAccIds = testAccs.map((a) => a.id);

  if (testAccIds.length > 0) {
    const placeholders = testAccIds.map(() => '?').join(',');
    db.prepare(`DELETE FROM savings_goal_movements WHERE account_id IN (${placeholders}) OR goal_id IN (SELECT id FROM savings_goals WHERE name LIKE 'TEST_GOAL_%')`).run(...testAccIds);
    db.prepare("DELETE FROM savings_goals WHERE name LIKE 'TEST_GOAL_%'").run();
    db.prepare(`DELETE FROM account_transfers WHERE source_account_id IN (${placeholders}) OR target_account_id IN (${placeholders})`).run(...testAccIds, ...testAccIds);
    db.prepare(`DELETE FROM currency_conversions WHERE account_id IN (${placeholders})`).run(...testAccIds);
    db.prepare(`DELETE FROM transactions WHERE account_id IN (${placeholders}) OR description LIKE '%TEST_GOAL_%'`).run(...testAccIds);
    db.prepare(`DELETE FROM account_movements WHERE account_id IN (${placeholders}) OR notes LIKE '%TEST_GOAL_%' OR notes LIKE '%TEST_ACC_%'`).run(...testAccIds);
    db.prepare(`DELETE FROM payment_method_accounts WHERE account_id IN (${placeholders})`).run(...testAccIds);
    db.prepare(`DELETE FROM accounts WHERE id IN (${placeholders})`).run(...testAccIds);
  } else {
    db.prepare("DELETE FROM savings_goal_movements WHERE goal_id IN (SELECT id FROM savings_goals WHERE name LIKE 'TEST_GOAL_%')").run();
    db.prepare("DELETE FROM savings_goals WHERE name LIKE 'TEST_GOAL_%'").run();
    db.prepare("DELETE FROM transactions WHERE description LIKE '%TEST_GOAL_%'").run();
  }
}

beforeEach(() => {
  cleanupTestData();

  const info1 = db.prepare(`
    INSERT INTO accounts (name, type, is_active, display_order)
    VALUES ('TEST_ACC_1', 'bank', 1, 990)
  `).run();
  testAcc1 = Number(info1.lastInsertRowid);

  const info2 = db.prepare(`
    INSERT INTO accounts (name, type, is_active, display_order)
    VALUES ('TEST_ACC_2', 'wallet', 1, 991)
  `).run();
  testAcc2 = Number(info2.lastInsertRowid);

  // Seed initial balances for test accounts
  db.prepare(`
    INSERT INTO account_movements (account_id, currency, amount, kind, date, notes)
    VALUES (?, 'ARS', 100000, 'adjustment', '2026-01-01', 'TEST_ACC_1 initial funds')
  `).run(testAcc1);

  db.prepare(`
    INSERT INTO account_movements (account_id, currency, amount, kind, date, notes)
    VALUES (?, 'USD', 1000, 'adjustment', '2026-01-01', 'TEST_ACC_2 initial USD')
  `).run(testAcc2);
});

describe('savingsGoals Express API HTTP Integration Tests', () => {
  it('POST /api/savings-goals creates goal without initial contribution', async () => {
    const res = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_VIAJE',
        currency: 'ARS',
        target_amount: 500000,
        start_date: '2026-01-01',
        target_date: '2026-12-31'
      })
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.name, 'TEST_GOAL_VIAJE');
    assert.equal(body.data.target_amount, 500000);
    assert.equal(body.data.saved_total, 0);
  });

  it('POST /api/savings-goals rejects invalid payloads', async () => {
    const resNoName = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency: 'ARS', target_amount: 1000 })
    });
    assert.equal(resNoName.status, 400);

    const resBadCurrency = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_BAD', currency: 'EUR', target_amount: 1000 })
    });
    assert.equal(resBadCurrency.status, 400);

    const resBadTarget = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_BAD', currency: 'ARS', target_amount: 0 })
    });
    assert.equal(resBadTarget.status, 400);
  });

  it('POST /api/savings-goals with direct initial contribution', async () => {
    const res = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_INIT',
        currency: 'ARS',
        target_amount: 200000,
        start_date: '2026-01-01',
        initial_contribution: {
          account_id: testAcc1,
          amount: 25000
        }
      })
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.saved_total, 25000);
    assert.equal(body.data.reserved_current, 25000);

    // Verify account reserve in GET /api/accounts
    const accRes = await fetch(`${baseUrl}/accounts`);
    const accBody = await accRes.json();
    const acc1 = accBody.data.find((a) => a.id === testAcc1);
    assert.equal(acc1.balances.ARS, 100000);
    assert.equal(acc1.reserved_balances.ARS, 25000);
    assert.equal(acc1.available_balances.ARS, 75000);
  });

  it('GET /api/savings-goals lists goals with summary and supports status filter', async () => {
    const resActive = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_ACT', currency: 'ARS', target_amount: 100000, start_date: '2026-01-01' })
    });
    const { data: actGoal } = await resActive.json();

    const resCanc = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_CNC', currency: 'ARS', target_amount: 100000, start_date: '2026-01-01' })
    });
    const { data: cncGoal } = await resCanc.json();

    await fetch(`${baseUrl}/savings-goals/${cncGoal.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spent_resolution: 'total_loss' })
    });

    // Default status: active
    const resDef = await fetch(`${baseUrl}/savings-goals`);
    const bodyDef = await resDef.json();
    assert.equal(bodyDef.success, true);
    assert.ok(bodyDef.data.some((g) => g.id === actGoal.id));
    assert.ok(!bodyDef.data.some((g) => g.id === cncGoal.id));

    // Filter status=all
    const resAll = await fetch(`${baseUrl}/savings-goals?status=all`);
    const bodyAll = await resAll.json();
    assert.ok(bodyAll.data.some((g) => g.id === actGoal.id));
    assert.ok(bodyAll.data.some((g) => g.id === cncGoal.id));

    // Filter status=cancelled
    const resCncOnly = await fetch(`${baseUrl}/savings-goals?status=cancelled`);
    const bodyCncOnly = await resCncOnly.json();
    assert.ok(!bodyCncOnly.data.some((g) => g.id === actGoal.id));
    assert.ok(bodyCncOnly.data.some((g) => g.id === cncGoal.id));
  });

  it('GET /api/savings-goals/:id returns detail with movements and pacing', async () => {
    const createRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_DETAIL',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        target_date: '2026-12-31'
      })
    });
    const { data: created } = await createRes.json();

    const res = await fetch(`${baseUrl}/savings-goals/${created.id}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.id, created.id);
    assert.ok(body.data.pacing);
    assert.ok(Array.isArray(body.data.movements));
    assert.ok(Array.isArray(body.data.by_account));
  });

  it('PUT /api/savings-goals/:id updates metadata', async () => {
    const createRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_EDIT', currency: 'ARS', target_amount: 100000, start_date: '2026-01-01' })
    });
    const { data: created } = await createRes.json();

    const updateRes = await fetch(`${baseUrl}/savings-goals/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_EDITED',
        target_amount: 150000,
        notes: 'Notas actualizadas',
        color: '#10b981'
      })
    });
    assert.equal(updateRes.status, 200);
    const body = await updateRes.json();
    assert.equal(body.data.name, 'TEST_GOAL_EDITED');
    assert.equal(body.data.target_amount, 150000);
    assert.equal(body.data.notes, 'Notas actualizadas');
  });

  it('POST /api/savings-goals/:id/contribute handles direct and FX contributions', async () => {
    const createRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_CONTRIB', currency: 'ARS', target_amount: 500000, start_date: '2026-01-01' })
    });
    const { data: created } = await createRes.json();

    // 1. Direct contribution
    const cont1 = await fetch(`${baseUrl}/savings-goals/${created.id}/contribute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc1,
        amount: 20000
      })
    });
    assert.equal(cont1.status, 200);
    const b1 = await cont1.json();
    assert.equal(b1.data.saved_total, 20000);

    // 2. Overcontribution beyond account balance
    const contOver = await fetch(`${baseUrl}/savings-goals/${created.id}/contribute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc1,
        amount: 9999999
      })
    });
    assert.equal(contOver.status, 400);

    // 3. FX contribution: 50 USD at rate 1200 => 60000 ARS
    const contFx = await fetch(`${baseUrl}/savings-goals/${created.id}/contribute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc2,
        source_currency: 'USD',
        source_amount: 50,
        exchange_rate: 1200
      })
    });
    assert.equal(contFx.status, 200);
    const bFx = await contFx.json();
    assert.equal(bFx.data.saved_total, 80000); // 20000 + 60000
  });

  it('POST /api/savings-goals/:id/withdraw withdraws funds back to account and validates limit', async () => {
    const createRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_WITHDRAW',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 30000 }
      })
    });
    const { data: created } = await createRes.json();

    // Withdraw 10000
    const wRes = await fetch(`${baseUrl}/savings-goals/${created.id}/withdraw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc1,
        amount: 10000
      })
    });
    assert.equal(wRes.status, 200);
    const wBody = await wRes.json();
    assert.equal(wBody.data.saved_total, 20000);
    assert.equal(wBody.data.reserved_current, 20000);

    // Over-withdraw (trying 25000 when only 20000 left)
    const wOver = await fetch(`${baseUrl}/savings-goals/${created.id}/withdraw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc1,
        amount: 25000
      })
    });
    assert.equal(wOver.status, 400);
  });

  it('POST /api/savings-goals/:id/spend creates real expense in transactions and releases reserve', async () => {
    const createRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_SPEND',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 40000 }
      })
    });
    const { data: created } = await createRes.json();

    const spendRes = await fetch(`${baseUrl}/savings-goals/${created.id}/spend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc1,
        amount: 15000,
        description: 'TEST_GOAL_SPEND pasajes'
      })
    });
    assert.equal(spendRes.status, 200);
    const spendBody = await spendRes.json();
    assert.equal(spendBody.data.saved_total, 40000); // Saved total remains 40000!
    assert.equal(spendBody.data.reserved_current, 25000); // 40000 - 15000
    assert.equal(spendBody.data.spent_total, 15000);

    // Verify transaction created
    const tx = db.prepare("SELECT * FROM transactions WHERE description = 'TEST_GOAL_SPEND pasajes'").get();
    assert.ok(tx);
    assert.equal(tx.amount, 15000);
    assert.equal(tx.account_id, testAcc1);
  });

  it('POST /api/savings-goals/:id/cancel releases reserves and resolves spent funds', async () => {
    const createRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_CANCEL',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 50000 }
      })
    });
    const { data: created } = await createRes.json();

    // Spend 10000
    await fetch(`${baseUrl}/savings-goals/${created.id}/spend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc1,
        amount: 10000,
        description: 'TEST_GOAL_CANCEL gasto'
      })
    });

    // Cancel with full refund
    const cancelRes = await fetch(`${baseUrl}/savings-goals/${created.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spent_resolution: 'full_refund'
      })
    });
    assert.equal(cancelRes.status, 200);
    const cancelBody = await cancelRes.json();
    assert.equal(cancelBody.data.status, 'cancelled');
    assert.equal(cancelBody.data.cancel_resolution, 'full_refund');
    assert.equal(cancelBody.data.reserved_current, 0);

    // Verify refund transaction created
    const refundTx = db.prepare("SELECT * FROM transactions WHERE description LIKE 'Reembolso cancelación objetivo: TEST_GOAL_CANCEL%'").get();
    assert.ok(refundTx);
    assert.equal(refundTx.type, 'ingreso');
    assert.equal(refundTx.amount, 10000);
  });

  it('DELETE /api/savings-goals/:id blocks if active reserves exist, allows when cancelled', async () => {
    const createRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_DEL',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 20000 }
      })
    });
    const { data: created } = await createRes.json();

    // Delete while active reserves exist -> 400
    const delActive = await fetch(`${baseUrl}/savings-goals/${created.id}`, { method: 'DELETE' });
    assert.equal(delActive.status, 400);

    // Cancel goal
    await fetch(`${baseUrl}/savings-goals/${created.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spent_resolution: 'total_loss' })
    });

    // Delete now succeeds
    const delCancelled = await fetch(`${baseUrl}/savings-goals/${created.id}`, { method: 'DELETE' });
    assert.equal(delCancelled.status, 200);
    const check = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(created.id);
    assert.equal(check, undefined);
  });
});

describe('Accounts & Transactions Shielding Against Reserve Invasions', () => {
  it('PUT /api/accounts/:id and DELETE /api/accounts/:id block deactivation and deletion with 409 when reserves exist', async () => {
    // Create goal with reserves in testAcc1
    await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_SHIELD',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 40000 }
      })
    });

    // 1. Deactivation attempt -> 409
    const deactRes = await fetch(`${baseUrl}/accounts/${testAcc1}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: 0 })
    });
    assert.equal(deactRes.status, 409);
    const deactBody = await deactRes.json();
    assert.equal(deactBody.success, false);
    assert.ok(deactBody.error.includes('fondos reservados en objetivos de ahorro'));

    // 2. Deletion attempt -> 409
    const delRes = await fetch(`${baseUrl}/accounts/${testAcc1}`, { method: 'DELETE' });
    assert.equal(delRes.status, 409);
    const delBody = await delRes.json();
    assert.equal(delBody.success, false);
    assert.ok(delBody.error.includes('fondos reservados en objetivos de ahorro'));
  });

  it('POST /api/accounts/transfers checks reserve invasion (409 on invasion, allows deduction when confirmed)', async () => {
    // testAcc1 has 100000 total ARS. Reserve 70000 in goal.
    await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_TRF_INV',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 70000 }
      })
    });
    // Available is 30000. Try transferring 50000.
    const trfInv = await fetch(`${baseUrl}/accounts/transfers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_account_id: testAcc1,
        target_account_id: testAcc2,
        currency: 'ARS',
        amount: 50000,
        date: '2026-02-01'
      })
    });
    assert.equal(trfInv.status, 409);
    const trfInvBody = await trfInv.json();
    assert.equal(trfInvBody.code, 'GOAL_RESERVE_INVASION');
    assert.equal(trfInvBody.invasion_amount, 20000); // 50000 - 30000

    // Transfer with allow_goal_deduction: true
    const trfOk = await fetch(`${baseUrl}/accounts/transfers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_account_id: testAcc1,
        target_account_id: testAcc2,
        currency: 'ARS',
        amount: 50000,
        date: '2026-02-01',
        allow_goal_deduction: true
      })
    });
    assert.equal(trfOk.status, 200);
    const trfOkBody = await trfOk.json();
    assert.equal(trfOkBody.success, true);
    assert.ok(trfOkBody.warnings && trfOkBody.warnings.length > 0);
  });

  it('POST /api/transactions checks reserve invasion for gastos linked to accounts (409 on invasion, auto-deducts when confirmed)', async () => {
    // testAcc1 has 100000 total. Reserve 80000 in goal.
    await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_TX_INV',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 80000 }
      })
    });
    // Available is 20000. Gasto of 35000 invades 15000 of reserves.
    const txInv = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'gasto',
        amount: 35000,
        currency: 'ARS',
        date: '2026-02-01',
        account_id: testAcc1,
        description: 'TEST_GOAL_TX Compra grande'
      })
    });
    assert.equal(txInv.status, 409);
    const txInvBody = await txInv.json();
    assert.equal(txInvBody.code, 'GOAL_RESERVE_INVASION');
    assert.equal(txInvBody.invasion_amount, 15000);

    // Retry with allow_goal_deduction: true
    const txOk = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'gasto',
        amount: 35000,
        currency: 'ARS',
        date: '2026-02-01',
        account_id: testAcc1,
        description: 'TEST_GOAL_TX Compra grande',
        allow_goal_deduction: true
      })
    });
    assert.equal(txOk.status, 200);
    const txOkBody = await txOk.json();
    assert.equal(txOkBody.success, true);
    assert.ok(txOkBody.warnings && txOkBody.warnings.length > 0);
    assert.ok(txOkBody.goal_deductions && txOkBody.goal_deductions.length > 0);
    assert.equal(txOkBody.goal_deductions[0].amount, 15000);
  });

  it('O4: transfer, conversion and adjustment deduct exact invasion amount once (no double deduction) and DELETE reverts reserves', async () => {
    // 1. Transfer: testAcc1 has 100000 ARS, reserve 70000 -> available 30000. Transfer 50000 -> invades 20000.
    const gTrfRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_O4_TRF',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 70000 }
      })
    });
    const goalTrfId = (await gTrfRes.json()).data.id;

    const trfRes = await fetch(`${baseUrl}/accounts/transfers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_account_id: testAcc1,
        target_account_id: testAcc2,
        currency: 'ARS',
        amount: 50000,
        date: '2026-02-01',
        allow_goal_deduction: true
      })
    });
    assert.equal(trfRes.status, 200);
    const trfBody = await trfRes.json();
    assert.equal(trfBody.goal_deductions.length, 1);
    assert.equal(trfBody.goal_deductions[0].amount, 20000);

    // Must have deducted 20000 ONCE -> reserved_current = 50000 (not 30000!)
    const gAfterTrf = (await (await fetch(`${baseUrl}/savings-goals/${goalTrfId}`)).json()).data;
    assert.equal(gAfterTrf.reserved_current, 50000);

    // DELETE transfer reverts reserve back to 70000
    const delTrfRes = await fetch(`${baseUrl}/accounts/transfers/${trfBody.data.id}`, { method: 'DELETE' });
    assert.equal(delTrfRes.status, 200);
    const gAfterDelTrf = (await (await fetch(`${baseUrl}/savings-goals/${goalTrfId}`)).json()).data;
    assert.equal(gAfterDelTrf.reserved_current, 70000);

    // 2. Conversion: testAcc1 still has 100000 ARS, reserved 70000 -> available 30000. Convert 45000 ARS -> invades 15000.
    const convInvRes = await fetch(`${baseUrl}/accounts/conversions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc1,
        from_currency: 'ARS',
        from_amount: 45000,
        to_currency: 'USD',
        to_amount: 45,
        date: '2026-02-02'
      })
    });
    assert.equal(convInvRes.status, 409);

    const convOkRes = await fetch(`${baseUrl}/accounts/conversions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: testAcc1,
        from_currency: 'ARS',
        from_amount: 45000,
        to_currency: 'USD',
        to_amount: 45,
        date: '2026-02-02',
        allow_goal_deduction: true
      })
    });
    assert.equal(convOkRes.status, 200);
    const convOkBody = await convOkRes.json();
    assert.equal(convOkBody.goal_deductions[0].amount, 15000);

    // Must have deducted 15000 ONCE -> reserved_current = 55000 (not 40000!)
    const gAfterConv = (await (await fetch(`${baseUrl}/savings-goals/${goalTrfId}`)).json()).data;
    assert.equal(gAfterConv.reserved_current, 55000);

    // DELETE conversion reverts reserve back to 70000
    const delConvRes = await fetch(`${baseUrl}/accounts/conversions/${convOkBody.data.id}`, { method: 'DELETE' });
    assert.equal(delConvRes.status, 200);
    const gAfterDelConv = (await (await fetch(`${baseUrl}/savings-goals/${goalTrfId}`)).json()).data;
    assert.equal(gAfterDelConv.reserved_current, 70000);

    // 3. Negative adjustment: available 30000, adjust -40000 -> invades 10000 ONCE -> reserved_current = 60000
    const adjInvRes = await fetch(`${baseUrl}/accounts/${testAcc1}/adjustments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency: 'ARS', amount: -40000, date: '2026-02-03' })
    });
    assert.equal(adjInvRes.status, 409);

    const adjOkRes = await fetch(`${baseUrl}/accounts/${testAcc1}/adjustments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency: 'ARS', amount: -40000, date: '2026-02-03', allow_goal_deduction: true })
    });
    assert.equal(adjOkRes.status, 200);
    const adjOkBody = await adjOkRes.json();
    assert.equal(adjOkBody.goal_deductions[0].amount, 10000);

    const gAfterAdj = (await (await fetch(`${baseUrl}/savings-goals/${goalTrfId}`)).json()).data;
    assert.equal(gAfterAdj.reserved_current, 60000);
  });

  it('O4: DELETE /api/transactions/:id reverts installment_payments and auto_deduct reserve movements', async () => {
    const gRes = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TEST_GOAL_O4_TXDEL',
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: testAcc1, amount: 80000 }
      })
    });
    const goalId = (await gRes.json()).data.id;

    // Create expense invading 10000 of reserves
    const txRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'gasto',
        amount: 30000,
        currency: 'ARS',
        date: '2026-02-05',
        account_id: testAcc1,
        description: 'TEST_GOAL_TX Cuota vinculada',
        allow_goal_deduction: true
      })
    });
    const txId = (await txRes.json()).data.id;

    // Link a paid installment_payment to this transaction
    const instInfo = db.prepare(`
      INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity)
      VALUES ('TEST_GOAL_INST', 30000, 30000, 1, '2026-02', '2026-02', 10, 'Visa')
    `).run();
    const instId = Number(instInfo.lastInsertRowid);
    const payInfo = db.prepare(`
      INSERT INTO installment_payments (installment_id, month, installment_number, status, paid_at, transaction_id)
      VALUES (?, '2026-02', 1, 'paid', '2026-02-05', ?)
    `).run(instId, txId);
    const payId = Number(payInfo.lastInsertRowid);

    try {
      const gBeforeDel = (await (await fetch(`${baseUrl}/savings-goals/${goalId}`)).json()).data;
      assert.equal(gBeforeDel.reserved_current, 70000);

      // Delete transaction
      const delRes = await fetch(`${baseUrl}/transactions/${txId}`, { method: 'DELETE' });
      assert.equal(delRes.status, 200);

      // Reserve restored to 80000 and installment_payment reverted to pending
      const gAfterDel = (await (await fetch(`${baseUrl}/savings-goals/${goalId}`)).json()).data;
      assert.equal(gAfterDel.reserved_current, 80000);
      const payRow = db.prepare('SELECT status, paid_at, transaction_id FROM installment_payments WHERE id = ?').get(payId);
      assert.equal(payRow.status, 'pending');
      assert.equal(payRow.paid_at, null);
      assert.equal(payRow.transaction_id, null);
    } finally {
      db.prepare('DELETE FROM installment_payments WHERE installment_id = ?').run(instId);
      db.prepare('DELETE FROM installments WHERE id = ?').run(instId);
    }
  });

  it('O4: createSavingsGoal assigns incremental display_order and PUT /api/savings-goals/reorder persists custom order', async () => {
    const r1 = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_ORD_A', currency: 'ARS', target_amount: 10000, start_date: '2026-01-01' })
    });
    const g1 = (await r1.json()).data;

    const r2 = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_ORD_B', currency: 'ARS', target_amount: 10000, start_date: '2026-01-01' })
    });
    const g2 = (await r2.json()).data;

    const r3 = await fetch(`${baseUrl}/savings-goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TEST_GOAL_ORD_C', currency: 'ARS', target_amount: 10000, start_date: '2026-01-01' })
    });
    const g3 = (await r3.json()).data;

    assert.ok(g2.display_order > g1.display_order);
    assert.ok(g3.display_order > g2.display_order);

    // Reorder: C, A, B
    const reorderRes = await fetch(`${baseUrl}/savings-goals/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: [g3.id, g1.id, g2.id] })
    });
    assert.equal(reorderRes.status, 200);
    const reorderBody = await reorderRes.json();
    assert.equal(reorderBody.success, true);

    const listBody = await (await fetch(`${baseUrl}/savings-goals?status=active`)).json();
    const filtered = listBody.data.filter((g) => [g1.id, g2.id, g3.id].includes(g.id));
    assert.deepEqual(filtered.map((g) => g.id), [g3.id, g1.id, g2.id]);
    assert.deepEqual(filtered.map((g) => g.display_order), [1, 2, 3]);

    // Validation errors
    const bad1 = await fetch(`${baseUrl}/savings-goals/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: [] })
    });
    assert.equal(bad1.status, 400);

    const bad2 = await fetch(`${baseUrl}/savings-goals/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: ['abc', -2] })
    });
    assert.equal(bad2.status, 400);
  });
});

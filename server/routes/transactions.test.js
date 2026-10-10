import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import { getBalances, getAllBalances } from '../utils/ledger.js';
import { getNetContributions } from '../services/portfolioQueries.js';
import transactionsRouter from './transactions.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/transactions', transactionsRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/transactions`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Transactions multi-currency: USD and ARS transactions impact correct account balances', async () => {
  const TEST_ACC_NAME = 'TEST_Acc_USD_Transactions_' + Date.now();
  let accountId = null;
  let txArsId = null;
  let txUsdId = null;

  try {
    // 1. Create a test account
    const accInfo = db.prepare(`
      INSERT INTO accounts (name, type, include_in_portfolio, is_active)
      VALUES (?, 'bank', 1, 1)
    `).run(TEST_ACC_NAME);
    accountId = Number(accInfo.lastInsertRowid);

    // Initial balances should be 0
    let balances = getBalances(accountId);
    assert.equal(balances.ARS, 0);
    assert.equal(balances.USD, 0);

    // 2. Insert ARS income transaction (+10,000 ARS)
    const txArsInfo = db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, account_id, description)
      VALUES ('ingreso', 10000, 'ARS', '2026-10-01', ?, 'Cobro ARS')
    `).run(accountId);
    txArsId = Number(txArsInfo.lastInsertRowid);

    balances = getBalances(accountId);
    assert.equal(balances.ARS, 10000);
    assert.equal(balances.USD, 0, 'USD balance should remain 0 when ARS transaction is inserted');

    // 3. Insert USD expense transaction (-25.50 USD)
    const txUsdInfo = db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, account_id, description)
      VALUES ('gasto', 25.50, 'USD', '2026-10-02', ?, 'Gasto Software USD')
    `).run(accountId);
    txUsdId = Number(txUsdInfo.lastInsertRowid);

    balances = getBalances(accountId);
    assert.equal(balances.ARS, 10000, 'ARS balance should remain 10000');
    assert.equal(balances.USD, -25.50, 'USD balance should be debited by 25.50');

    // 4. Check getAllBalances
    const all = getAllBalances();
    assert.equal(all[accountId].ARS, 10000);
    assert.equal(all[accountId].USD, -25.50);

    // 5. Check getNetContributions
    const contribs = getNetContributions();
    assert.ok(contribs.ARS !== undefined);
    assert.ok(contribs.USD !== undefined);
  } finally {
    if (txArsId) db.prepare('DELETE FROM transactions WHERE id = ?').run(txArsId);
    if (txUsdId) db.prepare('DELETE FROM transactions WHERE id = ?').run(txUsdId);
    if (accountId) db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
  }
});

test('Transactions API: POST, GET, PUT support currency parameter and validation', async () => {
  let createdId = null;

  try {
    // 1. Validation test: Invalid currency returns 400
    const invalidRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'gasto',
        amount: 50,
        currency: 'EUR',
        date: '2026-10-05',
        description: 'Test EUR invalid'
      })
    });
    assert.equal(invalidRes.status, 400);
    const invalidJson = await invalidRes.json();
    assert.equal(invalidJson.success, false);

    // 2. Valid USD transaction creation
    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'gasto',
        amount: 49.99,
        currency: 'USD',
        date: '2026-10-05',
        description: 'Suscripción GitHub Copilot USD'
      })
    });
    assert.equal(createRes.status, 200);
    const createJson = await createRes.json();
    assert.equal(createJson.success, true);
    assert.equal(createJson.data.currency, 'USD');
    assert.equal(createJson.data.amount, 49.99);
    createdId = createJson.data.id;

    // 3. Filter GET by currency=USD
    const getRes = await fetch(`${baseUrl}?currency=USD`);
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    const found = getJson.data.find((t) => t.id === createdId);
    assert.ok(found, 'Created USD transaction should be found with currency=USD filter');
    assert.equal(found.currency, 'USD');

    // 4. Update via PUT
    const putRes = await fetch(`${baseUrl}/${createdId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: 59.99
      })
    });
    assert.equal(putRes.status, 200);
    const putJson = await putRes.json();
    assert.equal(putJson.data.amount, 59.99);
    assert.equal(putJson.data.currency, 'USD');
  } finally {
    if (createdId) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(createdId);
    }
  }
});

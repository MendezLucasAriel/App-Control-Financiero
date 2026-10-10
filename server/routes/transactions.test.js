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

test('Transactions API: field validations, microexpenses, account resolution and unlinking', async () => {
  const TEST_ACC = 'TEST_Acc_Tx_Fields_' + Date.now();
  let accId = null;
  const createdIds = [];

  try {
    const accInfo = db.prepare(`
      INSERT INTO accounts (name, type) VALUES (?, 'bank')
    `).run(TEST_ACC);
    accId = Number(accInfo.lastInsertRowid);

    // 1. Missing type -> 400
    const resNoType = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 100, date: '2026-10-01' })
    });
    assert.equal(resNoType.status, 400);

    // Missing amount -> 400
    const resNoAmount = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'gasto', date: '2026-10-01' })
    });
    assert.equal(resNoAmount.status, 400);

    // Missing date -> 400
    const resNoDate = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'gasto', amount: 100 })
    });
    assert.equal(resNoDate.status, 400);

    // 2. Auto-populating payment_method from account when account_id is provided without payment_method
    const resAutoPM = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'gasto',
        amount: 2500,
        date: '2026-10-01',
        account_id: accId,
        description: 'Auto PM test',
        extracted_data_json: { scanned: true } // tests object to JSON string serialization
      })
    });
    assert.equal(resAutoPM.status, 200);
    const jsonAutoPM = await resAutoPM.json();
    assert.equal(jsonAutoPM.data.payment_method, TEST_ACC, 'Payment method should inherit account name');
    createdIds.push(jsonAutoPM.data.id);

    // Check stored JSON
    const storedTx = db.prepare('SELECT extracted_data_json FROM transactions WHERE id = ?').get(jsonAutoPM.data.id);
    assert.ok(storedTx.extracted_data_json.includes('"scanned":true'));

    // 3. Microexpense filtering in GET
    const resMicro = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'gasto',
        amount: 300,
        date: '2026-10-01',
        description: 'Cafe express',
        is_microexpense: true
      })
    });
    assert.equal(resMicro.status, 200);
    const jsonMicro = await resMicro.json();
    createdIds.push(jsonMicro.data.id);

    // Filter is_microexpense=true
    const getMicroTrue = await fetch(`${baseUrl}?is_microexpense=true`);
    const jsonMicroTrue = await getMicroTrue.json();
    assert.ok(jsonMicroTrue.data.some((t) => t.id === jsonMicro.data.id));

    // Filter is_microexpense=false
    const getMicroFalse = await fetch(`${baseUrl}?is_microexpense=false`);
    const jsonMicroFalse = await getMicroFalse.json();
    assert.ok(!jsonMicroFalse.data.some((t) => t.id === jsonMicro.data.id));

    // 4. Custom payment_method with account_id should NOT be overwritten by account name
    const resCustomPM = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'gasto',
        amount: 1500,
        date: '2026-10-01',
        account_id: accId,
        payment_method: 'Tarjeta Especial',
        description: 'Custom PM test'
      })
    });
    assert.equal(resCustomPM.status, 200);
    const jsonCustomPM = await resCustomPM.json();
    assert.equal(jsonCustomPM.data.payment_method, 'Tarjeta Especial', 'Explicit payment method must be preserved');
    createdIds.push(jsonCustomPM.data.id);

    // 5. Update transaction via PUT preserving is_microexpense when not passed
    const resPreserveMicro = await fetch(`${baseUrl}/${jsonMicro.data.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description: 'Cafe express con medialuna'
      })
    });
    assert.equal(resPreserveMicro.status, 200);
    const jsonPreserveMicro = await resPreserveMicro.json();
    assert.equal(jsonPreserveMicro.data.is_microexpense, 1, 'is_microexpense must be preserved if omitted in PUT');

    // 6. Update transaction via PUT linking to account
    const resLinkAcc = await fetch(`${baseUrl}/${jsonMicro.data.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: accId
      })
    });
    assert.equal(resLinkAcc.status, 200);
    const jsonLinkAcc = await resLinkAcc.json();
    assert.equal(jsonLinkAcc.data.account_id, accId, 'account_id must be updated when passed in PUT');

    // 7. Update transaction via PUT to unlink account (account_id = null or '')
    const putUnlink = await fetch(`${baseUrl}/${jsonAutoPM.data.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: null,
        is_microexpense: false
      })
    });
    assert.equal(putUnlink.status, 200);
    const jsonUnlink = await putUnlink.json();
    assert.equal(jsonUnlink.data.account_id, null, 'Account should be unlinked via null');

    const putUnlinkEmpty = await fetch(`${baseUrl}/${jsonLinkAcc.data.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: ''
      })
    });
    assert.equal(putUnlinkEmpty.status, 200);
    const jsonUnlinkEmpty = await putUnlinkEmpty.json();
    assert.equal(jsonUnlinkEmpty.data.account_id, null, 'Account should be unlinked via empty string');

  } finally {
    for (const id of createdIds) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
    }
    if (accId) {
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accId);
    }
  }
});

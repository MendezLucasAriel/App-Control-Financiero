import test from 'node:test';
import assert from 'node:assert/strict';
import { db, initDatabase } from '../db.js';
import { getBalances, getAllBalances } from '../utils/ledger.js';
import { getNetContributions } from '../services/portfolioQueries.js';

initDatabase();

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

import test from 'node:test';
import assert from 'node:assert/strict';
import { db, initDatabase } from '../db.js';
import { guessAccountType, resolveTransactionAccount } from './paymentMethods.js';

initDatabase();

test('guessAccountType classifies common Argentine payment methods', () => {
  assert.equal(guessAccountType('Efectivo'), 'cash');
  assert.equal(guessAccountType('cash'), 'cash');
  assert.equal(guessAccountType('Visa Santander'), null);
  assert.equal(guessAccountType('Mastercard Mercado Pago'), null);
  assert.equal(guessAccountType('Banco Santander'), 'bank');
  assert.equal(guessAccountType('Mercado Pago'), 'wallet');
  assert.equal(guessAccountType('Naranja X'), 'wallet');
  assert.equal(guessAccountType('Binance'), 'exchange');
  assert.equal(guessAccountType('IOL'), 'broker');
  assert.equal(guessAccountType(''), 'wallet');
  assert.equal(guessAccountType(null), 'wallet');
});

test('resolveTransactionAccount: explicit account ID takes precedence, mappings fallback', () => {
  const TEST_ACC_NAME = 'TEST_PM_Acc_' + Date.now();
  let accId = null;

  try {
    const accInfo = db.prepare(`
      INSERT INTO accounts (name, type) VALUES (?, 'bank')
    `).run(TEST_ACC_NAME);
    accId = Number(accInfo.lastInsertRowid);

    // 1. Explicit account ID provided and exists
    const resExplicit = resolveTransactionAccount(accId, 'Cualquiera');
    assert.deepEqual(resExplicit, { accountId: accId });

    // 2. Explicit account ID provided but does not exist
    const resNonExistent = resolveTransactionAccount(999999999, 'Cualquiera');
    assert.deepEqual(resNonExistent, { error: 'La cuenta indicada no existe.' });

    // 3. accountIdInput is null or empty string: should fall back to payment method mapping
    db.prepare(`
      INSERT INTO payment_method_accounts (payment_method, account_id)
      VALUES (?, ?)
    `).run('TEST_MAPPED_PM', accId);

    const resMapped = resolveTransactionAccount(null, 'TEST_MAPPED_PM');
    assert.deepEqual(resMapped, { accountId: accId });

    const resEmptyIdMapped = resolveTransactionAccount('', 'TEST_MAPPED_PM');
    assert.deepEqual(resEmptyIdMapped, { accountId: accId });

    const resUndefinedMapped = resolveTransactionAccount(undefined, 'TEST_MAPPED_PM');
    assert.deepEqual(resUndefinedMapped, { accountId: accId });

    // 4. Payment method mapped to null (ignored)
    db.prepare(`
      INSERT INTO payment_method_accounts (payment_method, account_id)
      VALUES (?, NULL)
    `).run('TEST_IGNORED_PM');

    const resIgnored = resolveTransactionAccount(undefined, 'TEST_IGNORED_PM');
    assert.deepEqual(resIgnored, { accountId: null });

    // 5. Payment method not in mapping table
    const resUnmapped = resolveTransactionAccount(undefined, 'UNMAPPED_PM');
    assert.deepEqual(resUnmapped, { accountId: null });

    // 6. Payment method is empty or null
    assert.deepEqual(resolveTransactionAccount(undefined, ''), { accountId: null });
    assert.deepEqual(resolveTransactionAccount(undefined, null), { accountId: null });

  } finally {
    if (accId) {
      db.prepare('DELETE FROM payment_method_accounts WHERE payment_method IN (?, ?)').run('TEST_MAPPED_PM', 'TEST_IGNORED_PM');
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accId);
    }
  }
});

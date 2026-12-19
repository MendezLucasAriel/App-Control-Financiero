import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import express from 'express';
import { db, initDatabase } from '../db.js';
import accountsRouter from './accounts.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/accounts', accountsRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/accounts`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Accounts reorder: PUT /api/accounts/reorder updates display_order and respects sort in GET /api/accounts', async () => {
  const ts = Date.now();
  const accA_Name = `TEST_ACC_A_${ts}`;
  const accB_Name = `TEST_ACC_B_${ts}`;
  const accC_Name = `TEST_ACC_C_${ts}`;
  let idA, idB, idC;

  try {
    // 1. Insert 3 accounts directly into db with distinct initial display_order
    const infoA = db.prepare(`
      INSERT INTO accounts (name, type, is_active, display_order)
      VALUES (?, 'bank', 1, 100)
    `).run(accA_Name);
    idA = Number(infoA.lastInsertRowid);

    const infoB = db.prepare(`
      INSERT INTO accounts (name, type, is_active, display_order)
      VALUES (?, 'wallet', 1, 101)
    `).run(accB_Name);
    idB = Number(infoB.lastInsertRowid);

    const infoC = db.prepare(`
      INSERT INTO accounts (name, type, is_active, display_order)
      VALUES (?, 'cash', 1, 102)
    `).run(accC_Name);
    idC = Number(infoC.lastInsertRowid);

    // 2. Reorder them via API: C, A, B
    const reorderRes = await fetch(`${baseUrl}/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: [idC, idA, idB] })
    });
    const reorderData = await reorderRes.json();
    assert.equal(reorderData.success, true);

    // Verify in DB
    const rowC_after = db.prepare('SELECT display_order FROM accounts WHERE id = ?').get(idC);
    const rowA_after = db.prepare('SELECT display_order FROM accounts WHERE id = ?').get(idA);
    const rowB_after = db.prepare('SELECT display_order FROM accounts WHERE id = ?').get(idB);
    assert.equal(rowC_after.display_order, 1);
    assert.equal(rowA_after.display_order, 2);
    assert.equal(rowB_after.display_order, 3);

    // 3. Verify GET /api/accounts returns them in order
    const listRes = await fetch(baseUrl);
    const listData = await listRes.json();
    assert.equal(listData.success, true);

    const testAccounts = listData.data.filter((a) => [idA, idB, idC].includes(a.id));
    assert.equal(testAccounts.length, 3);
    assert.equal(testAccounts[0].id, idC);
    assert.equal(testAccounts[1].id, idA);
    assert.equal(testAccounts[2].id, idB);

    // 4. Test validation of /reorder (boundary cases)
    const invalidRes1 = await fetch(`${baseUrl}/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: [] })
    });
    assert.equal(invalidRes1.status, 400);

    const invalidRes2 = await fetch(`${baseUrl}/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: ['abc', -1] })
    });
    assert.equal(invalidRes2.status, 400);

    const invalidRes3 = await fetch(`${baseUrl}/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: [0, idA] })
    });
    assert.equal(invalidRes3.status, 400);

    const invalidRes4 = await fetch(`${baseUrl}/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: [1.5, idA] })
    });
    assert.equal(invalidRes4.status, 400);

    // 5. Verify GET /api/accounts/net-worth returns accounts in display_order
    const netWorthRes = await fetch(`${baseUrl}/net-worth`);
    const netWorthData = await netWorthRes.json();
    assert.equal(netWorthData.success, true);
    const nwTestAccounts = netWorthData.data.by_account.filter((a) => [idA, idB, idC].includes(a.id));
    assert.equal(nwTestAccounts.length, 3);
    assert.equal(nwTestAccounts[0].id, idC);
    assert.equal(nwTestAccounts[1].id, idA);
    assert.equal(nwTestAccounts[2].id, idB);
  } finally {
    // Cleanup
    if (idA) db.prepare('DELETE FROM accounts WHERE id = ?').run(idA);
    if (idB) db.prepare('DELETE FROM accounts WHERE id = ?').run(idB);
    if (idC) db.prepare('DELETE FROM accounts WHERE id = ?').run(idC);
  }
});

test('GET /api/accounts exposes usage_count excluding credit card transactions', async () => {
  const ts = Date.now();
  const walletName = `TEST_WALLET_USAGE_${ts}`;
  const bankName = `TEST_BANK_USAGE_${ts}`;
  const cardName = `TEST_VISA_BANK_${ts}`;
  let walletId;
  let bankId;
  let cardId;
  const txIds = [];

  try {
    walletId = Number(
      db.prepare("INSERT INTO accounts (name, type, is_active, display_order) VALUES (?, 'wallet', 1, 10)").run(walletName).lastInsertRowid
    );
    bankId = Number(
      db.prepare("INSERT INTO accounts (name, type, is_active, display_order) VALUES (?, 'bank', 1, 11)").run(bankName).lastInsertRowid
    );
    cardId = Number(
      db.prepare("INSERT INTO credit_cards (name, brand, closing_day, due_day, is_active) VALUES (?, 'visa', 20, 5, 1)").run(cardName).lastInsertRowid
    );

    // 2 direct liquid transactions on wallet
    for (let i = 0; i < 2; i++) {
      const info = db.prepare(`
        INSERT INTO transactions (type, amount, currency, date, description, payment_method, account_id)
        VALUES ('gasto', 1000, 'ARS', '2026-10-10', 'Direct wallet tx', ?, ?)
      `).run(walletName, walletId);
      txIds.push(Number(info.lastInsertRowid));
    }

    // 1 direct liquid transaction + 3 credit-card transactions linked to bankId
    txIds.push(
      Number(
        db.prepare(`
          INSERT INTO transactions (type, amount, currency, date, description, payment_method, account_id)
          VALUES ('gasto', 1500, 'ARS', '2026-10-10', 'Direct bank tx', ?, ?)
        `).run(bankName, bankId).lastInsertRowid
      )
    );
    for (let i = 0; i < 3; i++) {
      const info = db.prepare(`
        INSERT INTO transactions (type, amount, currency, date, description, payment_method, account_id)
        VALUES ('gasto', 5000, 'ARS', '2026-10-10', 'Card statement tx', ?, ?)
      `).run(cardName, bankId);
      txIds.push(Number(info.lastInsertRowid));
    }

    const res = await fetch(baseUrl);
    const body = await res.json();
    assert.equal(body.success, true);

    const walletRow = body.data.find((a) => a.id === walletId);
    const bankRow = body.data.find((a) => a.id === bankId);
    assert.ok(walletRow);
    assert.ok(bankRow);
    assert.equal(walletRow.usage_count, 2);
    assert.equal(bankRow.usage_count, 1);
  } finally {
    for (const txId of txIds) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(txId);
    }
    if (cardId) db.prepare('DELETE FROM credit_cards WHERE id = ?').run(cardId);
    if (walletId) db.prepare('DELETE FROM accounts WHERE id = ?').run(walletId);
    if (bankId) db.prepare('DELETE FROM accounts WHERE id = ?').run(bankId);
  }
});

test('Clean install seeds default Efectivo account once and respects deletions and existing DBs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzas-clean-install-'));
  const cleanDbPath = path.join(tmpDir, 'clean.db');
  const existingAccDbPath = path.join(tmpDir, 'existing-acc.db');
  const existingTxDbPath = path.join(tmpDir, 'existing-tx.db');

  try {
    // 1. Clean install creates Efectivo + payment_method_accounts link + seeded flag, and does NOT resurrect if deleted
    const cleanScript = `
      import assert from 'node:assert/strict';
      import { db, initDatabase } from './server/db.js';
      import { resolveTransactionAccount } from './server/utils/paymentMethods.js';

      initDatabase();
      const accs1 = db.prepare('SELECT id, name, type, is_active, display_order FROM accounts').all();
      assert.equal(accs1.length, 1);
      assert.equal(accs1[0].name, 'Efectivo');
      assert.equal(accs1[0].type, 'cash');
      assert.equal(accs1[0].is_active, 1);
      assert.equal(accs1[0].display_order, 1);

      const resolved = resolveTransactionAccount(undefined, 'Efectivo');
      assert.equal(resolved.accountId, accs1[0].id);

      const flag = db.prepare("SELECT value FROM settings WHERE key = 'default_accounts_seeded'").get();
      assert.equal(flag?.value, '1');

      // Delete Efectivo and re-run initDatabase (simulating restart) -> must NOT resurrect
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accs1[0].id);
      initDatabase();
      const accs2 = db.prepare('SELECT * FROM accounts').all();
      assert.equal(accs2.length, 0);
      console.log('CLEAN_OK');
    `;
    const r1 = spawnSync(process.execPath, ['--input-type=module', '-e', cleanScript], {
      env: { ...process.env, FINANZAS_DB_PATH: cleanDbPath, NODE_ENV: 'test' },
      encoding: 'utf8'
    });
    assert.equal(r1.status, 0, r1.stderr || r1.stdout);
    assert.match(r1.stdout, /CLEAN_OK/);

    // 2. Existing DB with another account (and no flag yet) must NOT auto-create Efectivo
    const existingAccScript = `
      import assert from 'node:assert/strict';
      import { db, initDatabase } from './server/db.js';

      db.exec(\`
        CREATE TABLE IF NOT EXISTS accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          type TEXT NOT NULL CHECK(type IN ('bank', 'wallet', 'broker', 'exchange', 'cash')),
          include_in_portfolio INTEGER NOT NULL DEFAULT 0,
          color TEXT DEFAULT '#6366f1',
          is_active INTEGER NOT NULL DEFAULT 1,
          display_order INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          created_at TEXT DEFAULT (datetime('now'))
        );
        INSERT INTO accounts (name, type) VALUES ('Banco Galicia', 'bank');
      \`);
      initDatabase();
      const accs = db.prepare('SELECT name FROM accounts').all();
      assert.deepEqual(accs.map((a) => a.name), ['Banco Galicia']);
      const flag = db.prepare("SELECT value FROM settings WHERE key = 'default_accounts_seeded'").get();
      assert.equal(flag?.value, '1');
      console.log('EXISTING_ACC_OK');
    `;
    const r2 = spawnSync(process.execPath, ['--input-type=module', '-e', existingAccScript], {
      env: { ...process.env, FINANZAS_DB_PATH: existingAccDbPath, NODE_ENV: 'test' },
      encoding: 'utf8'
    });
    assert.equal(r2.status, 0, r2.stderr || r2.stdout);
    assert.match(r2.stdout, /EXISTING_ACC_OK/);

    // 3. Existing DB with 0 accounts but existing transactions must NOT auto-create Efectivo
    const existingTxScript = `
      import assert from 'node:assert/strict';
      import { db, initDatabase } from './server/db.js';

      initDatabase();
      // Simulate a legacy DB that already had transactions but 0 accounts and no seeded flag
      db.prepare('DELETE FROM payment_method_accounts').run();
      db.prepare('DELETE FROM accounts').run();
      db.prepare("DELETE FROM settings WHERE key = 'default_accounts_seeded'").run();
      db.prepare("INSERT INTO transactions (type, amount, date) VALUES ('gasto', 1000, '2026-10-01')").run();

      initDatabase();
      const accs = db.prepare('SELECT * FROM accounts').all();
      assert.equal(accs.length, 0);
      const flag = db.prepare("SELECT value FROM settings WHERE key = 'default_accounts_seeded'").get();
      assert.equal(flag?.value, '1');
      console.log('EXISTING_TX_OK');
    `;
    const r3 = spawnSync(process.execPath, ['--input-type=module', '-e', existingTxScript], {
      env: { ...process.env, FINANZAS_DB_PATH: existingTxDbPath, NODE_ENV: 'test' },
      encoding: 'utf8'
    });
    assert.equal(r3.status, 0, r3.stderr || r3.stdout);
    assert.match(r3.stdout, /EXISTING_TX_OK/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

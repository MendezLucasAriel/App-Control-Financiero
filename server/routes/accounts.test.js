import test from 'node:test';
import assert from 'node:assert/strict';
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

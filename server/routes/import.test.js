import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import importRouter from './import.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/import', importRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/import`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Import API: POST /api/import/preview validates input and parses CSV with duplicates and summaries', async () => {
  const TEST_DESC_DUP = 'TEST_Import_Dup_' + Date.now();
  const TEST_DESC_NEW = 'TEST_Import_New_' + Date.now();
  const TEST_HIST_DESC = 'TEST_Hist_Cat_' + Date.now();
  let existingId = null;
  let histId = null;

  try {
    // 1. Insert existing transaction to test duplicate detection
    const existingInfo = db.prepare(`
      INSERT INTO transactions (type, amount, date, description, payment_method)
      VALUES ('gasto', 8450.50, '2026-09-18', ?, 'Mercado Pago')
    `).run(TEST_DESC_DUP);
    existingId = Number(existingInfo.lastInsertRowid);

    // Insert historical categorized transaction to test auto-categorization
    const histInfo = db.prepare(`
      INSERT INTO transactions (type, amount, date, description, category_id, payment_method)
      VALUES ('gasto', 500, '2026-09-01', ?, 1, 'Efectivo')
    `).run(TEST_HIST_DESC);
    histId = Number(histInfo.lastInsertRowid);

    // 2. Error handling: Empty string or whitespace-only CSV text -> 400
    const resEmpty = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText: '' })
    });
    assert.equal(resEmpty.status, 400);

    const resWhitespace = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText: '   \n  \n   ' })
    });
    assert.equal(resWhitespace.status, 400);

    // Error handling: Insufficient rows (only 1 header row) -> 400
    const resOneRow = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText: 'Fecha;Concepto;Importe\n' })
    });
    assert.equal(resOneRow.status, 400);

    // 2b. Exactly 2 rows (header + 1 data row) -> MUST SUCCEED (2 rows is minimum valid)
    const resTwoRows = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText: 'Fecha;Concepto;Importe\n2026-09-15;Item Unico;-500\n' })
    });
    assert.equal(resTwoRows.status, 200);
    const jsonTwoRows = await resTwoRows.json();
    assert.equal(jsonTwoRows.data.transactions.length, 1);

    // 3. Valid preview with 4 data rows: 1 duplicate, 1 new, 1 income, 1 auto-categorized by history
    const csvContent = `Fecha;Concepto;Importe
18/09/2026;${TEST_DESC_DUP};-8.450,50
19/09/2026;${TEST_DESC_NEW};-3.200,00
20/09/2026;Honorarios Cobro;150.000,00
21/09/2026;${TEST_HIST_DESC};-1.200,00
`;

    const resPreview = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csvText: csvContent,
        defaultPaymentMethod: 'Efectivo',
        defaultType: 'auto'
      })
    });
    assert.equal(resPreview.status, 200);
    const jsonPreview = await resPreview.json();
    assert.equal(jsonPreview.success, true);
    assert.equal(jsonPreview.data.delimiter, ';');
    assert.equal(jsonPreview.data.transactions.length, 4);

    // Check duplicate detection in API response
    const dupTx = jsonPreview.data.transactions.find((t) => t.description === TEST_DESC_DUP);
    assert.ok(dupTx);
    assert.equal(dupTx.is_duplicate, true);
    assert.equal(dupTx.amount, 8450.50);

    const newTx = jsonPreview.data.transactions.find((t) => t.description === TEST_DESC_NEW);
    assert.ok(newTx);
    assert.equal(newTx.is_duplicate, false);
    assert.equal(newTx.amount, 3200);
    assert.equal(newTx.is_microexpense, 1, 'Expenses <= 10000 should be tagged microexpense');

    const incTx = jsonPreview.data.transactions.find((t) => t.description === 'Honorarios Cobro');
    assert.ok(incTx);
    assert.equal(incTx.type, 'ingreso');
    assert.equal(incTx.is_microexpense, 0, 'Income must never be microexpense');

    // Check auto-categorization
    const histTx = jsonPreview.data.transactions.find((t) => t.description === TEST_HIST_DESC);
    assert.ok(histTx);
    assert.equal(histTx.category_id, 1);
    assert.equal(histTx.categorized_by, 'history');

    // Check summaries
    assert.equal(jsonPreview.data.summary.duplicatesCount, 1);
    assert.equal(jsonPreview.data.summary.gastosCount, 3);
    assert.equal(jsonPreview.data.summary.ingresosCount, 1);
    assert.equal(jsonPreview.data.summary.gastosTotal, 12850.50);
    assert.equal(jsonPreview.data.summary.ingresosTotal, 150000);
    assert.equal(jsonPreview.data.summary.autoCategorizedCount, 1);

    // 4. Preview with custom delimiter and custom mapping as stringified JSON
    const pipeCsv = `Fecha|Concepto|Importe
15/09/2026|Item Pipe|-2500
`;
    const customMappingStr = JSON.stringify({
      dateCol: 0,
      descCol: 1,
      amountCol: 2
    });

    const resCustom = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csvText: pipeCsv,
        delimiter: '|',
        mapping: customMappingStr,
        defaultType: 'gasto'
      })
    });
    assert.equal(resCustom.status, 200);
    const jsonCustom = await resCustom.json();
    assert.equal(jsonCustom.success, true);
    assert.equal(jsonCustom.data.delimiter, '|');
    assert.equal(jsonCustom.data.summary.gastosCount, 1);

    // 5. Preview with separate Débito and Crédito columns
    const bankCsv = `Fecha;Concepto;Débito;Crédito
22/09/2026;Compra Super;4500;
23/09/2026;Cobro Sueldo;;350000
`;
    const resBank = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csvText: bankCsv,
        mapping: { dateCol: 0, descCol: 1, debitCol: 2, creditCol: 3 }
      })
    });
    assert.equal(resBank.status, 200);
    const jsonBank = await resBank.json();
    assert.equal(jsonBank.data.summary.gastosCount, 1);
    assert.equal(jsonBank.data.summary.ingresosCount, 1);

  } finally {
    if (existingId) db.prepare('DELETE FROM transactions WHERE id = ?').run(existingId);
    if (histId) db.prepare('DELETE FROM transactions WHERE id = ?').run(histId);
  }
});

test('Import API: POST /api/import/confirm validates and atomically inserts batch transactions', async () => {
  const desc1 = 'TEST_Batch_Item_1_' + Date.now();
  const desc2 = 'TEST_Batch_Item_2_' + Date.now();

  try {
    // 1. Missing transactions array -> 400
    const resEmpty = await fetch(`${baseUrl}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactions: [] })
    });
    assert.equal(resEmpty.status, 400);

    // 2. Confirm valid batch of transactions (one valid gasto, one valid ingreso, one zero skipped)
    const resConfirm = await fetch(`${baseUrl}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: [
          {
            type: 'gasto',
            amount: 4500,
            date: '2026-09-20',
            time: '14:20',
            description: desc1,
            payment_method: 'Visa Santander',
            is_microexpense: 1
          },
          {
            type: 'ingreso',
            amount: 150000,
            date: '2026-09-21',
            time: '10:00',
            description: desc2,
            payment_method: 'Banco Galicia',
            is_microexpense: 0
          },
          {
            type: 'gasto',
            amount: 0, // Should be skipped
            date: '2026-09-21',
            description: 'Zero amount'
          }
        ]
      })
    });
    assert.equal(resConfirm.status, 200);
    const jsonConfirm = await resConfirm.json();
    assert.equal(jsonConfirm.success, true);
    assert.equal(jsonConfirm.data.count, 2, 'Should insert exactly 2 transactions (skipping zero amount)');

    // Verify rows in SQLite
    const row1 = db.prepare('SELECT * FROM transactions WHERE description = ?').get(desc1);
    assert.ok(row1);
    assert.equal(row1.amount, 4500);
    assert.equal(row1.type, 'gasto');
    assert.equal(row1.is_microexpense, 1);

    const row2 = db.prepare('SELECT * FROM transactions WHERE description = ?').get(desc2);
    assert.ok(row2);
    assert.equal(row2.amount, 150000);
    assert.equal(row2.type, 'ingreso');

  } finally {
    db.prepare('DELETE FROM transactions WHERE description IN (?, ?)').run(desc1, desc2);
  }
});

test('Import API: POST /api/import/classify-ai validates request format', async () => {
  const resEmpty = await fetch(`${baseUrl}/classify-ai`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [] })
  });
  assert.equal(resEmpty.status, 400);

  const resNoItems = await fetch(`${baseUrl}/classify-ai`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });
  assert.equal(resNoItems.status, 400);
});

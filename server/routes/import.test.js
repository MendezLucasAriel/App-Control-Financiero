import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initDatabase } from '../db.js';
import importRouter from './import.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const samplePdfPath = path.resolve(__dirname, '../../temp/resumen-tarjeta-mercado-pago-2026-10.pdf');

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

test('Import API: soporta moneda USD (defaultCurrency, columna Moneda y prefijo U$S), aislacion de duplicados y account_id', async () => {
  const suffix = Date.now();
  const descArs = `TEST_Dup_ARS_${suffix}`;
  const descDefaultUsd = `TEST_Import_DefaultUSD_${suffix}`;
  const descColUsd = `TEST_Import_ColUSD_${suffix}`;
  const descPrefixUsd = `TEST_Import_PrefixUSD_${suffix}`;
  const descColArs = `TEST_Import_ColARS_${suffix}`;
  let existingArsId = null;
  let accountId = null;

  try {
    // Existing ARS expense on same date & amount as a USD row should NOT flag USD row as duplicate
    existingArsId = Number(
      db.prepare(`
        INSERT INTO transactions (type, amount, currency, date, description, payment_method)
        VALUES ('gasto', 50, 'ARS', '2026-10-15', ?, 'Efectivo')
      `).run(descArs).lastInsertRowid
    );

    const testAccName = `TEST_AccUSD_${suffix}`;
    const accInfo = db.prepare(`
      INSERT INTO accounts (name, type, is_active) VALUES (?, 'bank', 1)
    `).run(testAccName);
    accountId = Number(accInfo.lastInsertRowid);

    // 1) defaultCurrency='USD' when no currency column exists and amount uses '$'
    const csvDefaultUsd = `Fecha;Concepto;Monto\n2026-10-15;${descDefaultUsd};-$50.00\n`;
    const resDefaultUsd = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csvText: csvDefaultUsd,
        defaultCurrency: 'USD',
        defaultPaymentMethod: 'Efectivo',
        defaultType: 'auto'
      })
    });
    assert.equal(resDefaultUsd.status, 200);
    const jsonDefaultUsd = await resDefaultUsd.json();
    assert.equal(jsonDefaultUsd.data.transactions.length, 1);
    assert.equal(jsonDefaultUsd.data.transactions[0].currency, 'USD');
    assert.equal(jsonDefaultUsd.data.transactions[0].amount, 50);
    assert.equal(jsonDefaultUsd.data.transactions[0].type, 'gasto');
    assert.equal(jsonDefaultUsd.data.transactions[0].is_microexpense, 0, 'USD expenses are never microexpenses');
    assert.equal(jsonDefaultUsd.data.transactions[0].is_duplicate, false, 'ARS row on same date/amount does not collide with USD');
    assert.equal(jsonDefaultUsd.data.summary.byCurrency.USD.gastos, 50);

    // 2) Mixed ARS + USD via Moneda column and U$S prefix + Tipo=gasto with positive amount
    const csvMixed = [
      'Fecha;Concepto;Tipo;Moneda;Monto',
      `2026-10-16;${descColUsd};gasto;USD;25.50`,
      `2026-10-17;${descPrefixUsd};;;-U$S 19.99`,
      `2026-10-18;${descColArs};gasto;ARS;500.00`
    ].join('\n');

    const resMixed = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csvText: csvMixed,
        defaultCurrency: 'ARS',
        defaultType: 'auto'
      })
    });
    assert.equal(resMixed.status, 200);
    const jsonMixed = await resMixed.json();
    const rows = jsonMixed.data.transactions;
    assert.equal(rows.length, 3);
    assert.equal(rows[0].currency, 'USD');
    assert.equal(rows[0].type, 'gasto', 'Positive amount with Tipo=gasto stays gasto');
    assert.equal(rows[0].amount, 25.5);
    assert.equal(rows[1].currency, 'USD');
    assert.equal(rows[1].type, 'gasto');
    assert.equal(rows[1].amount, 19.99);
    assert.equal(rows[2].currency, 'ARS');
    assert.equal(rows[2].amount, 500);
    assert.equal(jsonMixed.data.summary.byCurrency.USD.gastos, 45.49);
    assert.equal(jsonMixed.data.summary.byCurrency.ARS.gastos, 500);

    // 3) Confirm USD transactions with account_id
    const resConfirm = await fetch(`${baseUrl}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: [
          {
            ...jsonDefaultUsd.data.transactions[0],
            description: descDefaultUsd,
            account_id: accountId
          },
          rows[0]
        ]
      })
    });
    assert.equal(resConfirm.status, 200);
    const jsonConfirm = await resConfirm.json();
    assert.equal(jsonConfirm.data.count, 2);

    const saved1 = db.prepare('SELECT * FROM transactions WHERE description = ?').get(descDefaultUsd);
    const saved2 = db.prepare('SELECT * FROM transactions WHERE description = ?').get(descColUsd);
    assert.equal(saved1.currency, 'USD');
    assert.equal(saved1.amount, 50);
    assert.equal(saved1.is_microexpense, 0);
    if (accountId) assert.equal(saved1.account_id, accountId);
    assert.equal(saved2.currency, 'USD');
    assert.equal(saved2.amount, 25.5);
  } finally {
    db.prepare('DELETE FROM transactions WHERE id = ?').run(existingArsId || -1);
    db.prepare('DELETE FROM transactions WHERE description IN (?, ?, ?, ?)')
      .run(descDefaultUsd, descColUsd, descPrefixUsd, descColArs);
    db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId || -1);
  }
});

test('Import API: soporta notas de credito sueltas, vinculadas a gasto existente y vinculadas en el mismo CSV (2 pasadas)', async () => {
  const suffix = Date.now();
  const dbParentDesc = `TEST_ParentDB_${suffix}`;
  const dbChildDesc = `TEST_ReintegroDB_${suffix}`;
  const batchParentDesc = `TEST_ParentBatch_${suffix}`;
  const batchChildDesc = `TEST_ReintegroBatch_${suffix}`;
  const looseChildDesc = `TEST_ReintegroSuelto_${suffix}`;
  let dbParentId = null;

  try {
    const expCat = db.prepare("SELECT id FROM categories WHERE type = 'gasto' ORDER BY id LIMIT 1").get();
    assert.ok(expCat, 'Debe existir al menos una categoria de gasto');

    dbParentId = Number(
      db.prepare(`
        INSERT INTO transactions (type, amount, currency, date, category_id, description, payment_method)
        VALUES ('gasto', 10000, 'ARS', '2026-10-10', ?, ?, 'Mercado Pago')
      `).run(expCat.id, dbParentDesc).lastInsertRowid
    );

    // Child batch row intentionally placed BEFORE parent batch row to exercise 2-pass batch linking
    const csvWithNotes = [
      'ID;Fecha;Tipo;Moneda;Es Nota de Crédito;ID Gasto Origen;Descripción;Monto',
      `901;2026-10-12;ingreso;ARS;Sí;902;${batchChildDesc};1200.00`,
      `902;2026-10-11;gasto;ARS;No;;${batchParentDesc};5000.00`,
      `903;2026-10-12;ingreso;ARS;Sí;${dbParentId};${dbChildDesc};2500.00`,
      `904;2026-10-13;Reintegro;ARS;;;${looseChildDesc};800.00`
    ].join('\n');

    const resPreview = await fetch(`${baseUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csvText: csvWithNotes, defaultType: 'auto' })
    });
    assert.equal(resPreview.status, 200);
    const jsonPreview = await resPreview.json();
    const txs = jsonPreview.data.transactions;
    assert.equal(txs.length, 4);

    const pBatchChild = txs.find(t => t.description === batchChildDesc);
    const pBatchParent = txs.find(t => t.description === batchParentDesc);
    const pDbChild = txs.find(t => t.description === dbChildDesc);
    const pLooseChild = txs.find(t => t.description === looseChildDesc);

    assert.equal(pBatchChild.is_credit_note, 1);
    assert.equal(pBatchChild.parent_batch_id, pBatchParent.batch_id);
    assert.equal(pBatchParent.is_credit_note, 0);
    assert.equal(pBatchParent.type, 'gasto');

    assert.equal(pDbChild.is_credit_note, 1);
    assert.equal(pDbChild.parent_transaction_id, dbParentId);
    assert.equal(pDbChild.category_id, expCat.id, 'Inherits category from existing DB parent');

    assert.equal(pLooseChild.is_credit_note, 1);
    assert.equal(pLooseChild.parent_transaction_id, null);
    assert.equal(pLooseChild.parent_batch_id, null);
    assert.equal(jsonPreview.data.summary.creditNotesCount, 3);
    assert.ok(
      jsonPreview.data.availableParentExpenses.some(p => p.id === dbParentId && p.remaining_reimbursable >= 7500),
      'availableParentExpenses exposes DB parent remaining reimbursable'
    );

    // Assign categories to batch parent and loose credit note (parent category cascades to batch child if empty)
    const confirmRows = txs.map((t) => {
      if (t.description === batchParentDesc || t.description === looseChildDesc) {
        return { ...t, category_id: expCat.id };
      }
      return t;
    });

    const resConfirm = await fetch(`${baseUrl}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactions: confirmRows })
    });
    assert.equal(resConfirm.status, 200);
    const jsonConfirm = await resConfirm.json();
    assert.equal(jsonConfirm.data.count, 4);

    const savedBatchParent = db.prepare('SELECT * FROM transactions WHERE description = ?').get(batchParentDesc);
    const savedBatchChild = db.prepare('SELECT * FROM transactions WHERE description = ?').get(batchChildDesc);
    const savedDbChild = db.prepare('SELECT * FROM transactions WHERE description = ?').get(dbChildDesc);
    const savedLooseChild = db.prepare('SELECT * FROM transactions WHERE description = ?').get(looseChildDesc);

    assert.equal(savedBatchChild.is_credit_note, 1);
    assert.equal(savedBatchChild.parent_transaction_id, savedBatchParent.id);
    assert.equal(savedBatchChild.category_id, expCat.id);
    assert.equal(savedDbChild.is_credit_note, 1);
    assert.equal(savedDbChild.parent_transaction_id, dbParentId);
    assert.equal(savedLooseChild.is_credit_note, 1);
    assert.equal(savedLooseChild.parent_transaction_id, null);
    assert.equal(savedLooseChild.category_id, expCat.id);
  } finally {
    db.prepare('DELETE FROM transactions WHERE description IN (?, ?, ?, ?)')
      .run(batchChildDesc, batchParentDesc, dbChildDesc, looseChildDesc);
    db.prepare('DELETE FROM transactions WHERE id = ?').run(dbParentId || -1);
  }
});

test('Import API: POST /api/import/confirm valida reintegros y hace rollback atomico ante errores', async () => {
  const suffix = Date.now();
  const validDesc = `TEST_RollbackGuard_${suffix}`;
  const parentDesc = `TEST_ParentCap_${suffix}`;
  let parentId = null;

  try {
    const expCat = db.prepare("SELECT id FROM categories WHERE type = 'gasto' ORDER BY id LIMIT 1").get();
    const incCat = db.prepare("SELECT id FROM categories WHERE type = 'ingreso' ORDER BY id LIMIT 1").get();
    assert.ok(expCat);
    assert.ok(incCat);

    parentId = Number(
      db.prepare(`
        INSERT INTO transactions (type, amount, currency, date, category_id, description, payment_method)
        VALUES ('gasto', 1000, 'ARS', '2026-10-10', ?, ?, 'Efectivo')
      `).run(expCat.id, parentDesc).lastInsertRowid
    );

    // 1. Loose credit note missing category -> 400 + atomic rollback of valid row
    const resMissingCat = await fetch(`${baseUrl}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: [
          { type: 'gasto', amount: 100, currency: 'ARS', date: '2026-10-10', description: validDesc },
          { type: 'ingreso', amount: 50, currency: 'ARS', date: '2026-10-10', description: 'NC sin cat', is_credit_note: 1 }
        ]
      })
    });
    assert.equal(resMissingCat.status, 400);
    assert.equal(db.prepare('SELECT id FROM transactions WHERE description = ?').get(validDesc), undefined);

    // 2. Loose credit note with income category -> 400
    const resWrongCat = await fetch(`${baseUrl}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: [
          {
            type: 'ingreso',
            amount: 50,
            currency: 'ARS',
            date: '2026-10-10',
            description: 'NC cat ingreso',
            is_credit_note: 1,
            category_id: incCat.id
          }
        ]
      })
    });
    assert.equal(resWrongCat.status, 400);

    // 3. Reintegro exceeding parent remaining reimbursable -> 400
    const resExceedCap = await fetch(`${baseUrl}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: [
          {
            type: 'ingreso',
            amount: 1500,
            currency: 'ARS',
            date: '2026-10-11',
            description: 'NC excede tope',
            is_credit_note: 1,
            parent_transaction_id: parentId
          }
        ]
      })
    });
    assert.equal(resExceedCap.status, 400);

    // 4. Currency mismatch against parent -> 400
    const resCurrencyMismatch = await fetch(`${baseUrl}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: [
          {
            type: 'ingreso',
            amount: 100,
            currency: 'USD',
            date: '2026-10-11',
            description: 'NC moneda distinta',
            is_credit_note: 1,
            parent_transaction_id: parentId
          }
        ]
      })
    });
    assert.equal(resCurrencyMismatch.status, 400);
  } finally {
    db.prepare('DELETE FROM transactions WHERE description = ?').run(validDesc);
    db.prepare('DELETE FROM transactions WHERE id = ?').run(parentId || -1);
  }
});

test('Import API: GET /api/import/formats and POST /api/import/preview-pdf', async (t) => {
  const fmtRes = await fetch(`${baseUrl}/formats`);
  assert.equal(fmtRes.status, 200);
  const fmtJson = await fmtRes.json();
  assert.equal(fmtJson.success, true);
  assert.ok(fmtJson.data.some((f) => f.id === 'mercadopago_card'));

  // Missing file -> 400
  const missingRes = await fetch(`${baseUrl}/preview-pdf`, { method: 'POST' });
  assert.equal(missingRes.status, 400);

  // Non-PDF file -> 400
  const badForm = new FormData();
  badForm.append('file', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
  const badRes = await fetch(`${baseUrl}/preview-pdf`, { method: 'POST', body: badForm });
  assert.equal(badRes.status, 400);

  if (!fs.existsSync(samplePdfPath)) {
    t.skip('Sample PDF not present in temp/');
    return;
  }

  const pdfBuffer = fs.readFileSync(samplePdfPath);
  const form = new FormData();
  form.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), 'resumen-tarjeta-mercado-pago-2026-10.pdf');
  form.append('formatId', 'auto');
  form.append('defaultPaymentMethod', 'Mastercard Mercado Pago');

  const pdfRes = await fetch(`${baseUrl}/preview-pdf`, { method: 'POST', body: form });
  assert.equal(pdfRes.status, 200);
  const pdfJson = await pdfRes.json();
  assert.equal(pdfJson.success, true);
  assert.equal(pdfJson.data.formatId, 'mercadopago_card');
  assert.equal(pdfJson.data.statementMetadata.reconciled, true);
  assert.ok(pdfJson.data.transactions.length >= 15);
  assert.ok(pdfJson.data.transactions.every((tx) => tx.payment_method === 'Mastercard Mercado Pago'));
  assert.ok(pdfJson.data.transactions.some((tx) => tx.currency === 'USD' && tx.selected === true));
  assert.ok(pdfJson.data.transactions.some((tx) => tx.section === 'previous_balance' && tx.selected === false));
});

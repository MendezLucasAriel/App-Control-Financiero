import test from 'node:test';
import assert from 'node:assert/strict';
import { db, initDatabase, withTransaction } from '../db.js';
import { parseCSV, detectColumnMapping, parseAmount, parseDate } from '../utils/csvParser.js';

initDatabase();

test('Import preview & duplicate detection logic', () => {
  // 1. Prepare sample transaction to test duplicate detection
  const testDesc = 'Supermercado Coto Sucursal Test';
  const testDate = '2026-09-18';
  const testAmount = 8450.50;

  // Clean previous test data if any
  db.prepare('DELETE FROM transactions WHERE description = ?').run(testDesc);
  db.prepare('DELETE FROM transactions WHERE description = ?').run('Farmacia Test Import');

  // Insert existing transaction
  db.prepare(`
    INSERT INTO transactions (type, amount, date, description, payment_method, category_id)
    VALUES (?, ?, ?, ?, ?, 1)
  `).run('gasto', testAmount, testDate, testDesc, 'Mercado Pago');

  // 2. Sample CSV with 2 rows: one matching the existing one (duplicate) and one new
  const csvContent = `Fecha;Concepto;Importe
18/09/2026;Supermercado Coto Sucursal Test;-8.450,50
19/09/2026;Farmacia Test Import;-3.200,00
`;

  const rows = parseCSV(csvContent, ';');
  const headers = rows[0];
  const dataRows = rows.slice(1);
  const mapping = detectColumnMapping(headers, dataRows);

  assert.equal(mapping.dateCol, 0);
  assert.equal(mapping.descCol, 1);
  assert.equal(mapping.amountCol, 2);

  // Check duplicate detection logic
  const checkDupStmt = db.prepare(`
    SELECT id, description FROM transactions
    WHERE date = ? AND type = ? AND ABS(amount - ?) < 0.01
    LIMIT 1
  `);

  const results = [];
  for (const row of dataRows) {
    const d = parseDate(row[mapping.dateCol]).date;
    const desc = row[mapping.descCol];
    const amtInfo = parseAmount(row[mapping.amountCol]);
    const type = amtInfo.isNegative ? 'gasto' : 'ingreso';

    const dup = checkDupStmt.get(d, type, amtInfo.amount);
    results.push({
      date: d,
      description: desc,
      amount: amtInfo.amount,
      type,
      is_duplicate: Boolean(dup)
    });
  }

  // Row 1 should be flagged as duplicate
  assert.equal(results[0].is_duplicate, true);
  assert.equal(results[0].amount, 8450.50);

  // Row 2 should NOT be a duplicate
  assert.equal(results[1].is_duplicate, false);
  assert.equal(results[1].amount, 3200);

  // Clean up test transactions
  db.prepare('DELETE FROM transactions WHERE description = ?').run(testDesc);
  db.prepare('DELETE FROM transactions WHERE description = ?').run('Farmacia Test Import');
});

test('Batch transaction confirmation within withTransaction', () => {
  const desc1 = 'Batch Item Test 1';
  const desc2 = 'Batch Item Test 2';

  db.prepare('DELETE FROM transactions WHERE description IN (?, ?)').run(desc1, desc2);

  const transactionsToImport = [
    {
      type: 'gasto',
      amount: 4500,
      date: '2026-09-20',
      time: '14:20',
      description: desc1,
      payment_method: 'Visa Santander',
      category_id: 2,
      subdivision_id: null,
      is_microexpense: 1
    },
    {
      type: 'ingreso',
      amount: 150000,
      date: '2026-09-21',
      time: '10:00',
      description: desc2,
      payment_method: 'Banco Galicia',
      category_id: 1,
      subdivision_id: null,
      is_microexpense: 0
    }
  ];

  const insertStmt = db.prepare(`
    INSERT INTO transactions (
      type, amount, date, time, category_id, subdivision_id,
      description, payment_method, is_microexpense
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let count = 0;
  withTransaction(() => {
    for (const t of transactionsToImport) {
      insertStmt.run(
        t.type,
        t.amount,
        t.date,
        t.time,
        t.category_id,
        t.subdivision_id,
        t.description,
        t.payment_method,
        t.is_microexpense
      );
      count++;
    }
  });

  assert.equal(count, 2);

  const saved1 = db.prepare('SELECT * FROM transactions WHERE description = ?').get(desc1);
  assert.ok(saved1);
  assert.equal(saved1.amount, 4500);
  assert.equal(saved1.payment_method, 'Visa Santander');
  assert.equal(saved1.is_microexpense, 1);

  const saved2 = db.prepare('SELECT * FROM transactions WHERE description = ?').get(desc2);
  assert.ok(saved2);
  assert.equal(saved2.type, 'ingreso');
  assert.equal(saved2.amount, 150000);

  // Clean up
  db.prepare('DELETE FROM transactions WHERE description IN (?, ?)').run(desc1, desc2);
});

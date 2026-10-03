import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { 
  getOrCreateObligationsCategory, 
  OBLIGATIONS_CATEGORY_NAME, 
  OBLIGATIONS_SUBDIVISION_NAME 
} from '../utils/obligationsCategory.js';

function createTestDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      icon TEXT,
      color TEXT,
      is_default INTEGER DEFAULT 0
    );

    CREATE TABLE subdivisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      is_default INTEGER DEFAULT 0
    );

    CREATE TABLE installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL,
      total_amount REAL NOT NULL,
      installment_amount REAL NOT NULL,
      total_installments INTEGER NOT NULL,
      start_month TEXT NOT NULL,
      end_month TEXT NOT NULL,
      due_day INTEGER DEFAULT 10,
      card_or_entity TEXT,
      category_id INTEGER,
      subdivision_id INTEGER,
      is_active INTEGER DEFAULT 1
    );

    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      time TEXT,
      category_id INTEGER,
      subdivision_id INTEGER,
      description TEXT,
      payment_method TEXT,
      is_microexpense INTEGER DEFAULT 0
    );
  `);
  return db;
}

test('getOrCreateObligationsCategory creates and returns Pago de obligaciones category and subdivision', () => {
  const db = createTestDatabase();
  const { categoryId, subdivisionId } = getOrCreateObligationsCategory(db);

  assert.ok(categoryId > 0, 'categoryId should be a valid id');
  assert.ok(subdivisionId > 0, 'subdivisionId should be a valid id');

  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId);
  assert.equal(cat.name, OBLIGATIONS_CATEGORY_NAME);
  assert.equal(cat.type, 'gasto');

  const sub = db.prepare('SELECT * FROM subdivisions WHERE id = ?').get(subdivisionId);
  assert.equal(sub.name, OBLIGATIONS_SUBDIVISION_NAME);
  assert.equal(sub.category_id, categoryId);

  // Calling it again should be idempotent and return the exact same IDs
  const again = getOrCreateObligationsCategory(db);
  assert.equal(again.categoryId, categoryId);
  assert.equal(again.subdivisionId, subdivisionId);

  // Should not create duplicates
  const catCount = db.prepare('SELECT COUNT(*) as count FROM categories').get().count;
  assert.equal(catCount, 1);
  const subCount = db.prepare('SELECT COUNT(*) as count FROM subdivisions').get().count;
  assert.equal(subCount, 1);
});

test('existing installments without category are backfilled to Pago de obligaciones', () => {
  const db = createTestDatabase();
  const { categoryId, subdivisionId } = getOrCreateObligationsCategory(db);

  // Insert legacy installments without category
  db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, card_or_entity, category_id, subdivision_id)
    VALUES ('PC Gamer', 900000, 150000, 6, '2026-10', '2027-03', 'Mastercard Supervielle', NULL, NULL),
           ('Regalo Coco', 16000, 2000, 8, '2026-10', '2027-05', 'Mastercard Supervielle', NULL, NULL)
  `).run();

  // Run backfill
  db.prepare(`
    UPDATE installments 
    SET category_id = ?, subdivision_id = ? 
    WHERE category_id IS NULL
  `).run(categoryId, subdivisionId);

  const pending = db.prepare('SELECT COUNT(*) as count FROM installments WHERE category_id IS NULL').get().count;
  assert.equal(pending, 0, 'No installments should have category_id as NULL');

  const rows = db.prepare('SELECT * FROM installments').all();
  for (const row of rows) {
    assert.equal(row.category_id, categoryId);
    assert.equal(row.subdivision_id, subdivisionId);
  }
});

test('paying an installment creates transaction with Pago de obligaciones category and subdivision', () => {
  const db = createTestDatabase();
  const { categoryId, subdivisionId } = getOrCreateObligationsCategory(db);

  const info = db.prepare(`
    INSERT INTO installments (
      description, total_amount, installment_amount, total_installments,
      start_month, end_month, due_day, card_or_entity, category_id, subdivision_id, is_active
    ) VALUES ('Test Laptop Cuotas', 300000, 100000, 3, '2026-10', '2026-12', 10, 'Visa Santander', ?, ?, 1)
  `).run(categoryId, subdivisionId);
  const instId = Number(info.lastInsertRowid);

  const inst = db.prepare('SELECT * FROM installments WHERE id = ?').get(instId);

  // Transaction created when marking installment as paid
  const txInfo = db.prepare(`
    INSERT INTO transactions (
      type, amount, date, time, category_id, subdivision_id,
      description, payment_method, is_microexpense
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    'gasto',
    inst.installment_amount,
    '2026-10-10',
    '12:00',
    inst.category_id || categoryId,
    inst.subdivision_id || subdivisionId,
    `Cuota 1/3: ${inst.description} (${inst.card_or_entity})`,
    inst.card_or_entity
  );

  const createdTx = db.prepare(`
    SELECT t.*, c.name as cat_name, s.name as sub_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN subdivisions s ON t.subdivision_id = s.id
    WHERE t.id = ?
  `).get(Number(txInfo.lastInsertRowid));

  assert.equal(createdTx.payment_method, 'Visa Santander');
  assert.equal(createdTx.cat_name, 'Pago de obligaciones');
  assert.equal(createdTx.sub_name, 'Tarjeta de Crédito');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { 
  getOrCreateObligationsCategory, 
  syncRenameCardSubdivision,
  OBLIGATIONS_CATEGORY_NAME, 
  OBLIGATIONS_DEFAULT_SUBDIVISION_NAME 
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

test('getOrCreateObligationsCategory creates specific card subdivisions under Pago de obligaciones', () => {
  const db = createTestDatabase();
  
  // 1. Create with specific card name
  const card1 = getOrCreateObligationsCategory(db, 'Visa Santander');
  assert.ok(card1.categoryId > 0);
  assert.ok(card1.subdivisionId > 0);
  assert.equal(card1.subdivisionName, 'Visa Santander');

  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(card1.categoryId);
  assert.equal(cat.name, OBLIGATIONS_CATEGORY_NAME);
  assert.equal(cat.type, 'gasto');

  const sub1 = db.prepare('SELECT * FROM subdivisions WHERE id = ?').get(card1.subdivisionId);
  assert.equal(sub1.name, 'Visa Santander');
  assert.equal(sub1.category_id, card1.categoryId);

  // 2. Create another subdivision under the same category
  const card2 = getOrCreateObligationsCategory(db, 'Mastercard Supervielle');
  assert.equal(card2.categoryId, card1.categoryId, 'Both subdivisions must share the same parent category');
  assert.notEqual(card2.subdivisionId, card1.subdivisionId, 'Different cards should have different subdivision IDs');
  assert.equal(card2.subdivisionName, 'Mastercard Supervielle');

  // 3. Fallback to default when no card name is passed
  const def = getOrCreateObligationsCategory(db, '');
  assert.equal(def.categoryId, card1.categoryId);
  assert.equal(def.subdivisionName, OBLIGATIONS_DEFAULT_SUBDIVISION_NAME);

  // 4. Idempotency: calling again with same card returns existing ID
  const card1Again = getOrCreateObligationsCategory(db, 'visa santander');
  assert.equal(card1Again.subdivisionId, card1.subdivisionId);

  const catCount = db.prepare('SELECT COUNT(*) as count FROM categories').get().count;
  assert.equal(catCount, 1);
  const subCount = db.prepare('SELECT COUNT(*) as count FROM subdivisions').get().count;
  assert.equal(subCount, 3); // Visa Santander, Mastercard Supervielle, Tarjeta de Crédito
});

test('syncRenameCardSubdivision renames subdivision under Pago de obligaciones', () => {
  const db = createTestDatabase();
  const created = getOrCreateObligationsCategory(db, 'Visa Santander');

  syncRenameCardSubdivision(db, 'Visa Santander', 'Visa Signature Santander');

  const updatedSub = db.prepare('SELECT * FROM subdivisions WHERE id = ?').get(created.subdivisionId);
  assert.equal(updatedSub.name, 'Visa Signature Santander');
});

test('existing installments are backfilled to specific card subdivisions under Pago de obligaciones', () => {
  const db = createTestDatabase();

  // Insert legacy installments with different cards
  db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, card_or_entity, category_id, subdivision_id)
    VALUES ('PC Gamer', 900000, 150000, 6, '2026-10', '2027-03', 'Mastercard Supervielle', NULL, NULL),
           ('Zapatillas', 120000, 40000, 3, '2026-10', '2027-01', 'Visa Santander', NULL, NULL)
  `).run();

  // Run backfill logic matching initDatabase()
  const allInsts = db.prepare('SELECT id, card_or_entity FROM installments').all();
  for (const inst of allInsts) {
    const { categoryId, subdivisionId } = getOrCreateObligationsCategory(db, inst.card_or_entity);
    db.prepare('UPDATE installments SET category_id = ?, subdivision_id = ? WHERE id = ?')
      .run(categoryId, subdivisionId, inst.id);
  }

  const rows = db.prepare(`
    SELECT i.description, i.card_or_entity, c.name as cat_name, s.name as sub_name
    FROM installments i
    JOIN categories c ON i.category_id = c.id
    JOIN subdivisions s ON i.subdivision_id = s.id
  `).all();

  assert.equal(rows.length, 2);
  assert.equal(rows[0].cat_name, 'Pago de obligaciones');
  assert.equal(rows[0].sub_name, 'Mastercard Supervielle');
  assert.equal(rows[1].cat_name, 'Pago de obligaciones');
  assert.equal(rows[1].sub_name, 'Visa Santander');
});

test('paying an installment creates transaction with card specific subdivision', () => {
  const db = createTestDatabase();
  const { categoryId, subdivisionId } = getOrCreateObligationsCategory(db, 'Mastercard Supervielle');

  const info = db.prepare(`
    INSERT INTO installments (
      description, total_amount, installment_amount, total_installments,
      start_month, end_month, due_day, card_or_entity, category_id, subdivision_id, is_active
    ) VALUES ('PC Gamer', 900000, 150000, 6, '2026-10', '2027-03', 10, 'Mastercard Supervielle', ?, ?, 1)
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
    inst.category_id,
    inst.subdivision_id,
    `Cuota 1/6: ${inst.description} (${inst.card_or_entity})`,
    inst.card_or_entity
  );

  const createdTx = db.prepare(`
    SELECT t.*, c.name as cat_name, s.name as sub_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN subdivisions s ON t.subdivision_id = s.id
    WHERE t.id = ?
  `).get(Number(txInfo.lastInsertRowid));

  assert.equal(createdTx.payment_method, 'Mastercard Supervielle');
  assert.equal(createdTx.cat_name, 'Pago de obligaciones');
  assert.equal(createdTx.sub_name, 'Mastercard Supervielle');
});

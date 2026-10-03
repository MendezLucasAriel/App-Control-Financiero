export const OBLIGATIONS_CATEGORY_NAME = 'Pago de obligaciones';
export const OBLIGATIONS_SUBDIVISION_NAME = 'Tarjeta de Crédito';

/**
 * Ensures that the category "Pago de obligaciones" and its default subdivision "Tarjeta de Crédito" exist in SQLite.
 *
 * @param {import('node:sqlite').DatabaseSync} db - DatabaseSync instance
 * @returns {{ categoryId: number, subdivisionId: number }}
 */
export function getOrCreateObligationsCategory(db) {
  const category = db.prepare(`
    SELECT id FROM categories 
    WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND type = 'gasto'
  `).get(OBLIGATIONS_CATEGORY_NAME);

  let categoryId;
  if (!category) {
    const res = db.prepare(`
      INSERT INTO categories (name, type, icon, color, is_default)
      VALUES (?, 'gasto', 'CreditCard', '#8b5cf6', 1)
    `).run(OBLIGATIONS_CATEGORY_NAME);
    categoryId = Number(res.lastInsertRowid);
  } else {
    categoryId = Number(category.id);
  }

  const subdivision = db.prepare(`
    SELECT id FROM subdivisions
    WHERE category_id = ? AND (
      LOWER(TRIM(name)) = LOWER(TRIM(?)) OR
      LOWER(TRIM(name)) = 'tarjeta de credito'
    )
  `).get(categoryId, OBLIGATIONS_SUBDIVISION_NAME);

  let subdivisionId;
  if (!subdivision) {
    const res = db.prepare(`
      INSERT INTO subdivisions (category_id, name, is_default)
      VALUES (?, ?, 1)
    `).run(categoryId, OBLIGATIONS_SUBDIVISION_NAME);
    subdivisionId = Number(res.lastInsertRowid);
  } else {
    subdivisionId = Number(subdivision.id);
  }

  return { categoryId, subdivisionId };
}

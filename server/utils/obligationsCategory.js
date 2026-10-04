export const OBLIGATIONS_CATEGORY_NAME = 'Pago de obligaciones';
export const OBLIGATIONS_DEFAULT_SUBDIVISION_NAME = 'Tarjeta de Crédito';

/**
 * Ensures that the category "Pago de obligaciones" and a specific subdivision
 * (either the card name or 'Tarjeta de Crédito') exist in SQLite.
 *
 * @param {import('node:sqlite').DatabaseSync} db - DatabaseSync instance
 * @param {string} [cardOrEntityName] - Name of the credit card or financing entity
 * @returns {{ categoryId: number, subdivisionId: number, subdivisionName: string }}
 */
export function getOrCreateObligationsCategory(db, cardOrEntityName) {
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

  const rawName = typeof cardOrEntityName === 'string' ? cardOrEntityName.trim() : '';
  const subdivisionName = rawName || OBLIGATIONS_DEFAULT_SUBDIVISION_NAME;

  const subdivision = db.prepare(`
    SELECT id, name FROM subdivisions
    WHERE category_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))
  `).get(categoryId, subdivisionName);

  let subdivisionId;
  if (!subdivision) {
    const isDefault = subdivisionName.toLowerCase() === OBLIGATIONS_DEFAULT_SUBDIVISION_NAME.toLowerCase() ? 1 : 0;
    const res = db.prepare(`
      INSERT INTO subdivisions (category_id, name, is_default)
      VALUES (?, ?, ?)
    `).run(categoryId, subdivisionName, isDefault);
    subdivisionId = Number(res.lastInsertRowid);
  } else {
    subdivisionId = Number(subdivision.id);
  }

  return { categoryId, subdivisionId, subdivisionName };
}

/**
 * Synchronizes the name of a subdivision under "Pago de obligaciones" when a credit card is renamed.
 *
 * @param {import('node:sqlite').DatabaseSync} db - DatabaseSync instance
 * @param {string} oldName - Old card name
 * @param {string} newName - New card name
 */
export function syncRenameCardSubdivision(db, oldName, newName) {
  if (!oldName || !newName || oldName.trim().toLowerCase() === newName.trim().toLowerCase()) return;

  const category = db.prepare(`
    SELECT id FROM categories 
    WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND type = 'gasto'
  `).get(OBLIGATIONS_CATEGORY_NAME);

  if (!category) return;

  db.prepare(`
    UPDATE subdivisions
    SET name = ?
    WHERE category_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))
  `).run(newName.trim(), category.id, oldName.trim());
}

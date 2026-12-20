import { db } from '../db.js';

/**
 * Validates parent expense link (and remaining reimbursable cap) or expense category
 * for a credit note / reimbursement transaction.
 */
export function validateCreditNoteLink({ parentId, categoryId, amount, excludeTxId = null }, dbInstance = db) {
  if (parentId) {
    if (excludeTxId && Number(parentId) === Number(excludeTxId)) {
      return { status: 400, message: 'Solo se puede asociar una nota de crédito a un gasto original' };
    }
    const parentTx = dbInstance.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(parentId));
    if (!parentTx) {
      return { status: 404, message: 'El gasto original especificado no existe' };
    }
    if (parentTx.type !== 'gasto' || parentTx.is_credit_note) {
      return { status: 400, message: 'Solo se puede asociar una nota de crédito a un gasto original' };
    }
    const existingSumRow = excludeTxId
      ? dbInstance.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE parent_transaction_id = ? AND is_credit_note = 1 AND id <> ?').get(parentTx.id, Number(excludeTxId))
      : dbInstance.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE parent_transaction_id = ? AND is_credit_note = 1').get(parentTx.id);
    const alreadyReimbursed = Number(existingSumRow?.total || 0);
    if (alreadyReimbursed + Number(amount) > Number(parentTx.amount) + 0.01) {
      return { status: 400, message: 'El total de reintegros supera el monto del gasto original' };
    }
    return { parentTx };
  }

  if (!categoryId) {
    return { status: 400, message: 'Una nota de crédito debe asociarse a un gasto o a una categoría de gasto' };
  }
  const catRow = dbInstance.prepare('SELECT id, type FROM categories WHERE id = ?').get(Number(categoryId));
  if (!catRow || catRow.type !== 'gasto') {
    return { status: 400, message: 'Una nota de crédito debe asociarse a un gasto o a una categoría de gasto' };
  }
  return { parentTx: null };
}

/**
 * Deletes a transaction and cascades removal to any linked child credit notes.
 * Must be executed inside withTransaction() to guarantee atomicity.
 */
export function deleteTransactionWithChildren(txId, dbInstance = db) {
  const id = Number(txId);
  const children = dbInstance.prepare(
    'SELECT id FROM transactions WHERE parent_transaction_id = ? AND is_credit_note = 1'
  ).all(id);
  const idsToDelete = [id, ...children.map((c) => Number(c.id))];

  for (const targetId of idsToDelete) {
    dbInstance.prepare(`
      UPDATE fixed_expense_payments
      SET status = 'pending', paid_at = NULL, transaction_id = NULL
      WHERE transaction_id = ?
    `).run(targetId);
    dbInstance.prepare('DELETE FROM savings_goal_movements WHERE transaction_id = ?').run(targetId);
  }

  if (children.length > 0) {
    dbInstance.prepare(
      'DELETE FROM transactions WHERE parent_transaction_id = ? AND is_credit_note = 1'
    ).run(id);
  }
  dbInstance.prepare('DELETE FROM transactions WHERE id = ?').run(id);

  return { deletedIds: idsToDelete, deletedChildrenCount: children.length };
}

import { db } from '../db.js';
import { roundMoney } from './decimal.js';
import { todayISO } from './validation.js';

const EMPTY_BALANCES = () => ({ ARS: 0, USD: 0, USDT: 0 });
export const FAR_FUTURE = '9999-12-31';

// Inserts one ledger row. Amount is signed (negative = debit). Returns the new id.
export function insertMovement({ account_id, currency, amount, kind, ref_type = null, ref_id = null, date, notes = null }) {
  const info = db.prepare(`
    INSERT INTO account_movements (account_id, currency, amount, kind, ref_type, ref_id, date, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(account_id, currency, roundMoney(amount, currency), kind, ref_type, ref_id, date, notes);
  return Number(info.lastInsertRowid);
}

export function deleteMovementsFor(refType, refId) {
  db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id = ?').run(refType, refId);
}

// Balances of one account per currency, counting movements with date <= until.
export function getBalances(accountId, until = todayISO()) {
  const rows = db.prepare(`
    SELECT currency, COALESCE(SUM(amount), 0) AS total
    FROM account_movements
    WHERE account_id = ? AND date <= ?
    GROUP BY currency
  `).all(accountId, until);
  const balances = EMPTY_BALANCES();
  for (const r of rows) balances[r.currency] = roundMoney(r.total, r.currency);
  return balances;
}

// Balances of all accounts: { [accountId]: { ARS, USD, USDT } }
export function getAllBalances(until = todayISO()) {
  const rows = db.prepare(`
    SELECT account_id, currency, COALESCE(SUM(amount), 0) AS total
    FROM account_movements
    WHERE date <= ?
    GROUP BY account_id, currency
  `).all(until);
  const result = {};
  for (const r of rows) {
    if (!result[r.account_id]) result[r.account_id] = EMPTY_BALANCES();
    result[r.account_id][r.currency] = roundMoney(r.total, r.currency);
  }
  return result;
}

// Warnings for currencies whose balance (including future-dated movements) is negative.
export function negativeBalanceWarnings(account, currencies) {
  const balances = getBalances(account.id, FAR_FUTURE);
  const warnings = [];
  for (const c of [...new Set(currencies)]) {
    if (balances[c] < 0) {
      warnings.push(`Saldo insuficiente en ${account.name}: el saldo en ${c} queda en ${balances[c].toLocaleString('es-AR')}.`);
    }
  }
  return warnings;
}

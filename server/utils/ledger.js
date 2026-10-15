import { db } from '../db.js';
import { roundMoney } from './decimal.js';
import { todayISO } from './validation.js';

// True if a table exists in the current database.
function tableExists(name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

// SQL fragment that excludes mirror incomes of asset yields (the yield is already in the ledger).
// Returns '' when the legacy asset_yields table does not exist, so Accounts works without it.
// Expects the transactions table aliased as `t`.
export function mirrorIncomeExclusionSql(hasAssetYields = tableExists('asset_yields')) {
  return hasAssetYields
    ? 'AND t.id NOT IN (SELECT transaction_id FROM asset_yields WHERE transaction_id IS NOT NULL)'
    : '';
}

// Multi-currency balance impact of transactions linked to accounts.
function txImpactSql() {
  return `
  SELECT t.account_id,
         COALESCE(t.currency, 'ARS') AS currency,
         COALESCE(SUM(CASE WHEN t.type = 'ingreso' THEN t.amount ELSE -t.amount END), 0) AS total
  FROM transactions t
  WHERE t.account_id IS NOT NULL
    AND t.date <= ?
    ${mirrorIncomeExclusionSql()}
`;
}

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
  const txRows = db.prepare(`${txImpactSql()} AND t.account_id = ? GROUP BY t.account_id, COALESCE(t.currency, 'ARS')`).all(until, accountId);
  for (const tx of txRows) {
    if (balances[tx.currency] !== undefined) {
      balances[tx.currency] = roundMoney(balances[tx.currency] + tx.total, tx.currency);
    }
  }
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
  for (const tx of db.prepare(`${txImpactSql()} GROUP BY t.account_id, COALESCE(t.currency, 'ARS')`).all(until)) {
    if (!result[tx.account_id]) result[tx.account_id] = EMPTY_BALANCES();
    if (result[tx.account_id][tx.currency] !== undefined) {
      result[tx.account_id][tx.currency] = roundMoney(result[tx.account_id][tx.currency] + tx.total, tx.currency);
    }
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

// Liquid balance consolidated across active liquid accounts ('cash', 'bank', 'wallet')
// as of date 'until', with shielding for unassigned (orphan) transactions and legacy fallback.
export function getLiquidBalance(targetCurrency = 'ARS', until = todayISO(), {
  accountTypes = ['cash', 'bank', 'wallet']
} = {}) {
  const placeholders = accountTypes.map(() => '?').join(', ');
  const activeAccounts = db.prepare(`
    SELECT id, type FROM accounts
    WHERE is_active = 1 AND type IN (${placeholders})
  `).all(...accountTypes);

  // If there are NO active accounts in the entire system, fallback to legacy initial_balance + transactions
  if (activeAccounts.length === 0) {
    const totalAccounts = db.prepare('SELECT COUNT(*) as count FROM accounts WHERE is_active = 1').get();
    if (totalAccounts.count === 0) {
      const initKey = targetCurrency === 'USD' ? 'initial_balance_usd' : 'initial_balance';
      const initRow = db.prepare('SELECT value FROM settings WHERE key = ?').get(initKey);
      const initialBalance = initRow ? parseFloat(initRow.value) || 0 : 0;
      const inc = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND date <= ? AND COALESCE(currency, 'ARS') = ?").get(until, targetCurrency);
      const exp = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND date <= ? AND COALESCE(currency, 'ARS') = ?").get(until, targetCurrency);
      return roundMoney(initialBalance + Number(inc.total) - Number(exp.total), targetCurrency);
    }
  }

  // 1. Sum balances of active liquid accounts as of 'until'
  const balancesMap = getAllBalances(until);
  let liquidTotal = 0;
  for (const acc of activeAccounts) {
    const b = balancesMap[acc.id];
    if (b && b[targetCurrency] !== undefined) {
      liquidTotal += b[targetCurrency];
    }
  }

  // 2. Shield: incorporate orphan transactions (account_id IS NULL) up to 'until'
  const orphanInc = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM transactions
    WHERE account_id IS NULL AND type = 'ingreso' AND date <= ? AND COALESCE(currency, 'ARS') = ?
  `).get(until, targetCurrency);

  const orphanExp = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM transactions
    WHERE account_id IS NULL AND type = 'gasto' AND date <= ? AND COALESCE(currency, 'ARS') = ?
  `).get(until, targetCurrency);

  liquidTotal += (Number(orphanInc.total) - Number(orphanExp.total));

  return roundMoney(liquidTotal, targetCurrency);
}


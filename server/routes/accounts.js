import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { CURRENCIES, todayISO, isValidCurrency, isValidDate, parseMoney, parseBoolInt, cleanText } from '../utils/validation.js';
import { insertMovement, deleteMovementsFor, getBalances, getAllBalances, negativeBalanceWarnings } from '../utils/ledger.js';
import { toBase, conversionRate, computeUsdAverage } from '../services/portfolio.js';
import { RATE_TYPES, getUsdtUsdRate, resolveRateType, getLatestRate, getLatestRates, getAccount, getActiveAccount } from '../services/portfolioQueries.js';

const router = Router();
const ACCOUNT_TYPES = ['bank', 'wallet', 'broker', 'exchange', 'cash'];

function accountWithBalances(account, balancesMap) {
  return { ...account, balances: balancesMap[account.id] || { ARS: 0, USD: 0, USDT: 0 } };
}

// ---------------- 5.1 & 5.2 Movements ----------------

// GET /api/accounts/movements
router.get('/movements', (req, res) => {
  try {
    const { account_id, currency, kind, from, to, limit = 200, offset = 0 } = req.query;

    let query = `
      SELECT m.*, a.name AS account_name
      FROM account_movements m
      JOIN accounts a ON a.id = m.account_id
      WHERE 1=1
    `;
    const params = [];

    if (account_id) {
      query += ' AND m.account_id = ?';
      params.push(Number(account_id));
    }
    if (currency) {
      query += ' AND m.currency = ?';
      params.push(currency);
    }
    if (kind) {
      query += ' AND m.kind = ?';
      params.push(kind);
    }
    if (from) {
      query += ' AND m.date >= ?';
      params.push(from);
    }
    if (to) {
      query += ' AND m.date <= ?';
      params.push(to);
    }

    const lim = Math.min(Math.max(1, Number(limit) || 200), 1000);
    const off = Math.max(0, Number(offset) || 0);

    query += ' ORDER BY m.date DESC, m.id DESC LIMIT ? OFFSET ?';
    params.push(lim, off);

    const rows = db.prepare(query).all(...params);
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/accounts/movements/:id
router.delete('/movements/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM account_movements WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ success: false, error: 'Movimiento no encontrado.' });
    }
    if (row.ref_type !== null) {
      return res.status(400).json({ success: false, error: 'Este movimiento pertenece a una operación. Borrá la operación desde su historial.' });
    }
    db.prepare('DELETE FROM account_movements WHERE id = ?').run(id);
    res.json({ success: true, message: 'Movimiento eliminado.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------- 5.3 to 5.7 Accounts & Adjustments (literales antes de :id) ----------------

// GET /api/accounts
router.get('/', (req, res) => {
  try {
    const includeInactive = req.query.include_inactive === '1';
    const query = `
      SELECT * FROM accounts
      ${includeInactive ? '' : 'WHERE is_active = 1'}
      ORDER BY is_active DESC, type ASC, name ASC
    `;
    const rows = db.prepare(query).all();
    const balancesMap = getAllBalances();
    const data = rows.map((r) => accountWithBalances(r, balancesMap));
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/accounts
router.post('/', (req, res) => {
  try {
    const { name, type, include_in_portfolio, color, notes, opening_balances } = req.body;

    const cleanName = cleanText(name, 60);
    if (!cleanName) {
      return res.status(400).json({ success: false, error: 'El nombre es requerido (máx. 60 caracteres).' });
    }

    if (!type || !ACCOUNT_TYPES.includes(type)) {
      return res.status(400).json({ success: false, error: 'Tipo de cuenta inválido.' });
    }

    const validOpeningBalances = [];
    if (opening_balances !== undefined) {
      if (!Array.isArray(opening_balances)) {
        return res.status(400).json({ success: false, error: 'Formato inválido de saldos iniciales.' });
      }
      for (const ob of opening_balances) {
        if (!isValidCurrency(ob.currency)) {
          return res.status(400).json({ success: false, error: 'Moneda inválida en saldos iniciales.' });
        }
        const amt = parseMoney(ob.amount, { allowNegative: true, allowZero: true });
        if (amt === null) {
          return res.status(400).json({ success: false, error: 'El monto del saldo inicial debe ser numérico.' });
        }
        if (amt !== 0) {
          const d = isValidDate(ob.date) ? ob.date : todayISO();
          validOpeningBalances.push({ currency: ob.currency, amount: amt, date: d });
        }
      }
    }

    const existing = db.prepare('SELECT id FROM accounts WHERE name = ? COLLATE NOCASE').get(cleanName);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Ya existe una cuenta con ese nombre.' });
    }

    const defaultInclude = (type === 'broker' || type === 'exchange') ? 1 : 0;
    const incPort = include_in_portfolio !== undefined ? parseBoolInt(include_in_portfolio, defaultInclude) : defaultInclude;
    const colorRegex = /^#[0-9a-fA-F]{6}$/;
    const validColor = colorRegex.test(color) ? color : '#6366f1';
    const cleanNotes = cleanText(notes);

    const accountId = withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO accounts (name, type, include_in_portfolio, color, is_active, notes)
        VALUES (?, ?, ?, ?, 1, ?)
      `).run(cleanName, type, incPort, validColor, cleanNotes);
      const id = Number(info.lastInsertRowid);

      for (const ob of validOpeningBalances) {
        insertMovement({
          account_id: id,
          currency: ob.currency,
          amount: ob.amount,
          kind: 'opening',
          ref_type: null,
          ref_id: null,
          date: ob.date,
          notes: 'Saldo inicial'
        });
      }
      return id;
    });

    const createdAccount = getAccount(accountId);
    const balances = getBalances(accountId);
    res.json({ success: true, data: accountWithBalances(createdAccount, { [accountId]: balances }) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/accounts/:id/adjustments (antes de /:id para evitar conflicto)
router.post('/:id/adjustments', (req, res) => {
  try {
    const account = getActiveAccount(req.params.id);
    if (!account) {
      return res.status(404).json({ success: false, error: 'Cuenta no encontrada o inactiva.' });
    }

    const { currency, amount, date, notes, kind } = req.body;

    if (!isValidCurrency(currency)) {
      return res.status(400).json({ success: false, error: 'Moneda inválida.' });
    }

    const adjKind = kind || 'adjustment';
    if (adjKind !== 'adjustment' && adjKind !== 'opening') {
      return res.status(400).json({ success: false, error: 'Tipo de ajuste inválido.' });
    }

    const parsedAmount = parseMoney(amount, { allowNegative: true });
    if (parsedAmount === null) {
      return res.status(400).json({ success: false, error: 'El monto debe ser un número distinto de 0.' });
    }

    const adjDate = isValidDate(date) ? date : todayISO();

    insertMovement({
      account_id: account.id,
      currency,
      amount: parsedAmount,
      kind: adjKind,
      ref_type: null,
      ref_id: null,
      date: adjDate,
      notes: cleanText(notes)
    });

    const balances = getBalances(account.id);
    res.json({
      success: true,
      data: accountWithBalances(account, { [account.id]: balances }),
      warnings: negativeBalanceWarnings(account, [currency])
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/accounts/:id
router.put('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const account = getAccount(id);
    if (!account) {
      return res.status(404).json({ success: false, error: 'Cuenta no encontrada.' });
    }

    const { name, type, include_in_portfolio, color, notes, is_active } = req.body;
    const updates = [];
    const params = [];

    if (name !== undefined) {
      const cleanName = cleanText(name, 60);
      if (!cleanName) {
        return res.status(400).json({ success: false, error: 'El nombre es requerido (máx. 60 caracteres).' });
      }
      const dup = db.prepare('SELECT id FROM accounts WHERE name = ? COLLATE NOCASE AND id <> ?').get(cleanName, id);
      if (dup) {
        return res.status(409).json({ success: false, error: 'Ya existe una cuenta con ese nombre.' });
      }
      updates.push('name = ?');
      params.push(cleanName);
    }

    if (type !== undefined) {
      if (!ACCOUNT_TYPES.includes(type)) {
        return res.status(400).json({ success: false, error: 'Tipo de cuenta inválido.' });
      }
      updates.push('type = ?');
      params.push(type);
    }

    if (include_in_portfolio !== undefined) {
      updates.push('include_in_portfolio = ?');
      params.push(parseBoolInt(include_in_portfolio, account.include_in_portfolio));
    }

    if (color !== undefined) {
      const colorRegex = /^#[0-9a-fA-F]{6}$/;
      updates.push('color = ?');
      params.push(colorRegex.test(color) ? color : '#6366f1');
    }

    if (notes !== undefined) {
      updates.push('notes = ?');
      params.push(cleanText(notes));
    }

    if (is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(parseBoolInt(is_active, account.is_active));
    }

    if (updates.length > 0) {
      params.push(id);
      db.prepare(`UPDATE accounts SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    const updated = getAccount(id);
    const balances = getBalances(id);
    res.json({ success: true, data: accountWithBalances(updated, { [id]: balances }) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/accounts/:id
router.delete('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const account = getAccount(id);
    if (!account) {
      return res.status(404).json({ success: false, error: 'Cuenta no encontrada.' });
    }

    const hasMovements = db.prepare('SELECT 1 FROM account_movements WHERE account_id = ? LIMIT 1').get(id);
    if (hasMovements) {
      return res.status(409).json({ success: false, error: 'La cuenta tiene movimientos. Desactivala en lugar de borrarla.' });
    }

    db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    res.json({ success: true, message: 'Cuenta eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

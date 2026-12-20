import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { CURRENCIES, todayISO, isValidCurrency, isValidDate, parseMoney, parseBoolInt, cleanText } from '../utils/validation.js';
import { insertMovement, deleteMovementsFor, getBalances, getAllBalances, negativeBalanceWarnings, mirrorIncomeExclusionSql } from '../utils/ledger.js';
import { toBase, conversionRate, computeUsdAverage } from '../services/fx.js';
import { RATE_TYPES, getUsdtUsdRate, resolveRateType, getLatestRate, getLatestRates, getAccount, getActiveAccount } from '../services/accountQueries.js';
import { getAssetValuesByAccount, getThirdPartyAssetValues } from '../services/assetValuation.js';
import { guessAccountType } from '../utils/paymentMethods.js';
import { getAccountReservedMap, getAccountReservedDetails, checkAndApplyReserveInvasion } from '../services/savingsGoalsService.js';

const router = Router();
const ACCOUNT_TYPES = ['bank', 'wallet', 'broker', 'exchange', 'cash'];

function accountWithBalances(account, balancesMap, reservedMap = {}) {
  const b = balancesMap[account.id] || { ARS: 0, USD: 0, USDT: 0 };
  const r = reservedMap[account.id] || { ARS: 0, USD: 0, USDT: 0 };
  const reserved_balances = {
    ARS: roundMoney(r.ARS || 0, 'ARS'),
    USD: roundMoney(r.USD || 0, 'USD'),
    USDT: roundMoney(r.USDT || 0, 'USDT')
  };
  const available_balances = {
    ARS: roundMoney(b.ARS - reserved_balances.ARS, 'ARS'),
    USD: roundMoney(b.USD - reserved_balances.USD, 'USD'),
    USDT: roundMoney(b.USDT - reserved_balances.USDT, 'USDT')
  };
  return {
    ...account,
    balances: b,
    reserved_balances,
    available_balances
  };
}

// ---------------- 5.1 & 5.2 Movements ----------------

// GET /api/accounts/movements
router.get('/movements', (req, res) => {
  try {
    const { account_id, currency, kind, from, to, limit = 200, offset = 0, include_transactions } = req.query;

    const lim = Math.min(Math.max(1, Number(limit) || 200), 1000);
    const off = Math.max(0, Number(offset) || 0);

    const shouldIncludeTx = include_transactions === '1' && (!currency || currency === 'ARS' || currency === 'USD') && !kind;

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

    if (!shouldIncludeTx) {
      query += ' ORDER BY m.date DESC, m.id DESC LIMIT ? OFFSET ?';
      params.push(lim, off);

      const rows = db.prepare(query).all(...params);
      return res.json({ success: true, data: rows });
    }

    const movementRows = db.prepare(`${query} ORDER BY m.date DESC, m.id DESC`).all(...params);

    let txQuery = `
      SELECT t.id, t.account_id, a.name AS account_name, t.amount, t.type, t.date, t.description,
             COALESCE(t.currency, 'ARS') AS currency
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      WHERE t.account_id IS NOT NULL
        ${mirrorIncomeExclusionSql()}
    `;
    const txParams = [];
    if (account_id) {
      txQuery += ' AND t.account_id = ?';
      txParams.push(Number(account_id));
    }
    if (currency) {
      txQuery += " AND COALESCE(t.currency, 'ARS') = ?";
      txParams.push(currency);
    }
    if (from) {
      txQuery += ' AND t.date >= ?';
      txParams.push(from);
    }
    if (to) {
      txQuery += ' AND t.date <= ?';
      txParams.push(to);
    }

    const txRawRows = db.prepare(txQuery).all(...txParams);
    const txRows = txRawRows.map((t) => ({
      id: `tx-${t.id}`,
      account_id: t.account_id,
      account_name: t.account_name,
      currency: t.currency,
      amount: t.type === 'ingreso' ? t.amount : -t.amount,
      kind: t.type === 'ingreso' ? 'income' : 'expense',
      ref_type: 'transaction',
      ref_id: t.id,
      date: t.date,
      notes: t.description
    }));

    const combined = [...movementRows, ...txRows];
    // Stable sort: ledger rows keep their id DESC order, transactions follow within the same date.
    combined.sort((a, b) => b.date.localeCompare(a.date));
    const rows = combined.slice(off, off + lim);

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

// ---------------- 6.1 to 6.3 Transfers ----------------

// GET /api/accounts/transfers
router.get('/transfers', (req, res) => {
  try {
    const { account_id, from, to } = req.query;
    let query = `
      SELECT t.*, s.name AS source_account_name, d.name AS target_account_name,
             (t.amount_debited - t.amount_credited) AS fee
      FROM account_transfers t
      JOIN accounts s ON s.id = t.source_account_id
      JOIN accounts d ON d.id = t.target_account_id
      WHERE 1=1
    `;
    const params = [];
    if (account_id) {
      query += ' AND (t.source_account_id = ? OR t.target_account_id = ?)';
      params.push(Number(account_id), Number(account_id));
    }
    if (from) {
      query += ' AND t.date >= ?';
      params.push(from);
    }
    if (to) {
      query += ' AND t.date <= ?';
      params.push(to);
    }
    query += ' ORDER BY t.date DESC, t.id DESC';
    const rows = db.prepare(query).all(...params);
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/accounts/transfers
router.post('/transfers', (req, res) => {
  try {
    const { source_account_id, target_account_id, currency, amount, fee, date, notes, allow_goal_deduction, goal_deductions } = req.body;

    const source = getActiveAccount(source_account_id);
    const target = getActiveAccount(target_account_id);
    if (!source || !target) {
      return res.status(400).json({ success: false, error: 'La cuenta de origen o destino no existe o está inactiva.' });
    }
    if (source.id === target.id) {
      return res.status(400).json({ success: false, error: 'La cuenta de origen y destino deben ser distintas.' });
    }
    if (!isValidCurrency(currency)) {
      return res.status(400).json({ success: false, error: 'Moneda inválida.' });
    }
    const credited = parseMoney(amount);
    if (credited === null) {
      return res.status(400).json({ success: false, error: 'El monto debe ser mayor a 0.' });
    }
    const feeValue = fee === undefined || fee === null || fee === '' ? 0 : parseMoney(fee, { allowZero: true });
    if (feeValue === null) {
      return res.status(400).json({ success: false, error: 'La comisión debe ser 0 o mayor.' });
    }
    if (!isValidDate(date)) {
      return res.status(400).json({ success: false, error: 'Fecha inválida (YYYY-MM-DD).' });
    }

    const amountCredited = roundMoney(credited, currency);
    const feeRounded = roundMoney(feeValue, currency);
    const amountDebited = roundMoney(amountCredited + feeRounded, currency);

    const invasionCheck = checkAndApplyReserveInvasion({
      account_id: source.id,
      currency,
      amount_needed: amountDebited,
      allow_goal_deduction: false,
      goal_deductions,
      date
    });

    if (invasionCheck.requires_confirmation && !allow_goal_deduction) {
      return res.status(409).json({
        success: false,
        code: 'GOAL_RESERVE_INVASION',
        error: 'La transferencia invade fondos reservados en objetivos de ahorro. Se requiere confirmación.',
        ...invasionCheck
      });
    }
    const cleanNotes = cleanText(notes);
    let invasionResult = null;

    const transferId = withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO account_transfers (source_account_id, target_account_id, currency, amount_debited, amount_credited, date, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(source.id, target.id, currency, amountDebited, amountCredited, date, cleanNotes);
      const id = Number(info.lastInsertRowid);

      insertMovement({ account_id: source.id, currency, amount: -amountCredited, kind: 'transfer_out', ref_type: 'transfer', ref_id: id, date, notes: `Transferencia a ${target.name}` });
      if (feeRounded > 0) {
        insertMovement({ account_id: source.id, currency, amount: -feeRounded, kind: 'transfer_fee', ref_type: 'transfer', ref_id: id, date, notes: `Comisión transferencia a ${target.name}` });
      }
      insertMovement({ account_id: target.id, currency, amount: amountCredited, kind: 'transfer_in', ref_type: 'transfer', ref_id: id, date, notes: `Transferencia desde ${source.name}` });
      if (allow_goal_deduction && invasionCheck.invaded) {
        invasionResult = checkAndApplyReserveInvasion({
          account_id: source.id,
          currency,
          amount_needed: amountDebited,
          allow_goal_deduction: true,
          goal_deductions,
          date,
          invasion_amount: invasionCheck.invasion_amount,
          ref_info: { transfer_id: id, notes: `Invasión por transferencia a ${target.name}` }
        });
      }
      return id;
    });

    const created = db.prepare(`
      SELECT t.*, s.name AS source_account_name, d.name AS target_account_name,
             (t.amount_debited - t.amount_credited) AS fee
      FROM account_transfers t
      JOIN accounts s ON s.id = t.source_account_id
      JOIN accounts d ON d.id = t.target_account_id
      WHERE t.id = ?
    `).get(transferId);

    res.json({
      success: true,
      data: created,
      warnings: [...negativeBalanceWarnings(source, [currency]), ...(invasionResult?.warnings || [])],
      goal_deductions: invasionResult?.deductions || null
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/accounts/transfers/:id
router.delete('/transfers/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT id FROM account_transfers WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ success: false, error: 'Transferencia no encontrada.' });
    }
    withTransaction(() => {
      deleteMovementsFor('transfer', id);
      db.prepare('DELETE FROM savings_goal_movements WHERE transfer_id = ?').run(id);
      db.prepare('DELETE FROM account_transfers WHERE id = ?').run(id);
    });
    res.json({ success: true, message: 'Transferencia eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------- 6.4 to 6.6 Conversions ----------------

// GET /api/accounts/conversions
router.get('/conversions', (req, res) => {
  try {
    const { account_id, from, to } = req.query;
    let query = `
      SELECT c.*, a.name AS account_name
      FROM currency_conversions c
      JOIN accounts a ON a.id = c.account_id
      WHERE 1=1
    `;
    const params = [];
    if (account_id) {
      query += ' AND c.account_id = ?';
      params.push(Number(account_id));
    }
    if (from) {
      query += ' AND c.date >= ?';
      params.push(from);
    }
    if (to) {
      query += ' AND c.date <= ?';
      params.push(to);
    }
    query += ' ORDER BY c.date DESC, c.id DESC';
    const rows = db.prepare(query).all(...params);
    const data = rows.map((c) => ({
      ...c,
      direction: c.from_currency === 'ARS' ? 'buy_usd' : (c.to_currency === 'ARS' ? 'sell_usd' : 'swap')
    }));
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/accounts/conversions
router.post('/conversions', (req, res) => {
  try {
    const { account_id, from_currency, from_amount, to_currency, to_amount, fee, fee_currency, date, notes, allow_goal_deduction, goal_deductions } = req.body;

    const account = getActiveAccount(account_id);
    if (!account) {
      return res.status(400).json({ success: false, error: 'La cuenta no existe o está inactiva.' });
    }

    if (!isValidCurrency(from_currency) || !isValidCurrency(to_currency) || from_currency === to_currency) {
      return res.status(400).json({ success: false, error: 'Las monedas deben ser válidas y distintas.' });
    }

    const fromAmt = parseMoney(from_amount);
    const toAmt = parseMoney(to_amount);
    if (fromAmt === null || toAmt === null) {
      return res.status(400).json({ success: false, error: 'Los montos deben ser mayores a 0.' });
    }

    const feeVal = fee === undefined || fee === null || fee === '' ? 0 : parseMoney(fee, { allowZero: true });
    if (feeVal === null) {
      return res.status(400).json({ success: false, error: 'La comisión debe ser 0 o mayor.' });
    }

    const feeCurr = fee_currency || from_currency;
    if (feeCurr !== from_currency && feeCurr !== to_currency) {
      return res.status(400).json({ success: false, error: 'La moneda de la comisión debe ser la de origen o la de destino.' });
    }

    if (!isValidDate(date)) {
      return res.status(400).json({ success: false, error: 'Fecha inválida (YYYY-MM-DD).' });
    }

    const rawRate = conversionRate({ from_currency, from_amount: fromAmt, to_currency, to_amount: toAmt }, getUsdtUsdRate());
    const rateArsPerUsd = rawRate !== null ? Math.round(rawRate * 10000) / 10000 : null;

    const fromAmtRounded = roundMoney(fromAmt, from_currency);
    const feeRounded = roundMoney(feeVal, feeCurr);
    const fromAmtTotalNeeded = roundMoney(fromAmtRounded + (feeCurr === from_currency ? feeRounded : 0), from_currency);

    const invasionCheck = checkAndApplyReserveInvasion({
      account_id: account.id,
      currency: from_currency,
      amount_needed: fromAmtTotalNeeded,
      allow_goal_deduction: false,
      goal_deductions,
      date
    });

    if (invasionCheck.requires_confirmation && !allow_goal_deduction) {
      return res.status(409).json({
        success: false,
        code: 'GOAL_RESERVE_INVASION',
        error: 'La conversión invade fondos reservados en objetivos de ahorro. Se requiere confirmación.',
        ...invasionCheck
      });
    }
    const toAmtRounded = roundMoney(toAmt, to_currency);
    const cleanNotes = cleanText(notes);
    let invasionResult = null;

    const conversionId = withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO currency_conversions (account_id, from_currency, from_amount, to_currency, to_amount, fee, fee_currency, rate_ars_per_usd, date, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(account.id, from_currency, fromAmtRounded, to_currency, toAmtRounded, feeRounded, feeCurr, rateArsPerUsd, date, cleanNotes);
      const id = Number(info.lastInsertRowid);

      insertMovement({
        account_id: account.id,
        currency: from_currency,
        amount: -fromAmtRounded,
        kind: 'fx_out',
        ref_type: 'conversion',
        ref_id: id,
        date,
        notes: `Conversión ${from_currency} → ${to_currency}`
      });

      insertMovement({
        account_id: account.id,
        currency: to_currency,
        amount: toAmtRounded,
        kind: 'fx_in',
        ref_type: 'conversion',
        ref_id: id,
        date,
        notes: `Conversión ${from_currency} → ${to_currency}`
      });

      if (feeRounded > 0) {
        insertMovement({
          account_id: account.id,
          currency: feeCurr,
          amount: -feeRounded,
          kind: 'fx_fee',
          ref_type: 'conversion',
          ref_id: id,
          date,
          notes: `Comisión conversión ${from_currency} → ${to_currency}`
        });
      }

      if (allow_goal_deduction && invasionCheck.invaded) {
        invasionResult = checkAndApplyReserveInvasion({
          account_id: account.id,
          currency: from_currency,
          amount_needed: fromAmtTotalNeeded,
          allow_goal_deduction: true,
          goal_deductions,
          date,
          invasion_amount: invasionCheck.invasion_amount,
          ref_info: { conversion_id: id, notes: `Invasión por conversión ${from_currency} → ${to_currency}` }
        });
      }

      return id;
    });

    const created = db.prepare(`
      SELECT c.*, a.name AS account_name
      FROM currency_conversions c
      JOIN accounts a ON a.id = c.account_id
      WHERE c.id = ?
    `).get(conversionId);

    const data = {
      ...created,
      direction: created.from_currency === 'ARS' ? 'buy_usd' : (created.to_currency === 'ARS' ? 'sell_usd' : 'swap')
    };

    res.json({
      success: true,
      data,
      warnings: [...negativeBalanceWarnings(account, [from_currency, feeCurr]), ...(invasionResult?.warnings || [])],
      goal_deductions: invasionResult?.deductions || null
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/accounts/conversions/:id
router.delete('/conversions/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT id FROM currency_conversions WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ success: false, error: 'Conversión no encontrada.' });
    }
    withTransaction(() => {
      deleteMovementsFor('conversion', id);
      db.prepare('DELETE FROM savings_goal_movements WHERE conversion_id = ?').run(id);
      db.prepare('DELETE FROM currency_conversions WHERE id = ?').run(id);
    });
    res.json({ success: true, message: 'Conversión eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------- 7.1 to 7.4 FX Rates ----------------

// GET /api/accounts/fx-rates/latest
router.get('/fx-rates/latest', (req, res) => {
  try {
    res.json({ success: true, data: getLatestRates() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/accounts/fx-rates
router.get('/fx-rates', (req, res) => {
  try {
    const { rate_type, limit = 60 } = req.query;
    if (rate_type && !RATE_TYPES.includes(rate_type)) {
      return res.status(400).json({ success: false, error: 'Tipo de cotización inválido.' });
    }

    let query = 'SELECT * FROM fx_rates WHERE 1=1';
    const params = [];
    if (rate_type) {
      query += ' AND rate_type = ?';
      params.push(rate_type);
    }
    const lim = Math.max(1, Number(limit) || 60);
    query += ' ORDER BY date DESC, id DESC LIMIT ?';
    params.push(lim);

    const rows = db.prepare(query).all(...params);
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/accounts/fx-rates
router.post('/fx-rates', (req, res) => {
  try {
    const { date, rate_type, ars_per_usd } = req.body;

    if (!isValidDate(date)) {
      return res.status(400).json({ success: false, error: 'Fecha inválida (YYYY-MM-DD).' });
    }

    if (!rate_type || !RATE_TYPES.includes(rate_type)) {
      return res.status(400).json({ success: false, error: 'Tipo de cotización inválido.' });
    }

    const rateVal = parseMoney(ars_per_usd);
    if (rateVal === null) {
      return res.status(400).json({ success: false, error: 'La cotización debe ser un número mayor a 0.' });
    }

    db.prepare(`
      INSERT INTO fx_rates (date, rate_type, ars_per_usd, source) VALUES (?, ?, ?, 'manual')
      ON CONFLICT(date, rate_type) DO UPDATE SET ars_per_usd = excluded.ars_per_usd, source = excluded.source
    `).run(date, rate_type, rateVal);

    const row = db.prepare('SELECT * FROM fx_rates WHERE date = ? AND rate_type = ?').get(date, rate_type);
    res.json({ success: true, data: row });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/accounts/fx-rates/:id
router.delete('/fx-rates/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT id FROM fx_rates WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ success: false, error: 'Cotización no encontrada.' });
    }
    db.prepare('DELETE FROM fx_rates WHERE id = ?').run(id);
    res.json({ success: true, message: 'Cotización eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------- 7.5 USD Stats ----------------

// GET /api/accounts/usd-stats?rate_type=ccl
router.get('/usd-stats', (req, res) => {
  try {
    const rateType = resolveRateType(req.query.rate_type);
    const ref = getLatestRate(rateType);
    const usdtRate = getUsdtUsdRate();

    const conversions = db.prepare(`
      SELECT c.*, a.name AS account_name
      FROM currency_conversions c
      JOIN accounts a ON a.id = c.account_id
      ORDER BY c.date ASC, c.id ASC
    `).all();

    const stats = computeUsdAverage(conversions, usdtRate);

    const unrealizedArs = (ref && stats.usd_held > 0)
      ? (stats.usd_held * ref.ars_per_usd) - stats.ars_cost
      : null;

    const data = {
      rate_type: rateType,
      reference_rate: ref ? { id: ref.id, date: ref.date, ars_per_usd: ref.ars_per_usd, rate_type: ref.rate_type } : null,
      usd_held: roundMoney(stats.usd_held, 'USD'),
      ars_cost: roundMoney(stats.ars_cost, 'ARS'),
      avg_rate: stats.avg_rate !== null ? Math.round(stats.avg_rate * 100) / 100 : null,
      realized_ars: roundMoney(stats.realized_ars, 'ARS'),
      unrealized_ars: unrealizedArs !== null ? roundMoney(unrealizedArs, 'ARS') : null,
      unmatched_usd_sold: roundMoney(stats.unmatched_usd_sold, 'USD'),
      purchases: stats.purchases.map((p) => {
        const conv = conversions.find((c) => c.id === p.id);
        return {
          id: p.id,
          date: p.date,
          account_name: conv ? conv.account_name : '',
          usd: roundMoney(p.usd, 'USD'),
          ars: roundMoney(p.ars, 'ARS'),
          rate: Math.round(p.rate * 100) / 100
        };
      })
    };

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------- 7.6 Net Worth ----------------

// GET /api/accounts/net-worth?base=USD&rate_type=ccl
router.get('/net-worth', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const rate = getLatestRate(rateType);
    const usdtRate = getUsdtUsdRate();

    const allAccounts = db.prepare('SELECT * FROM accounts ORDER BY is_active DESC, display_order ASC, name ASC').all();
    const balancesMap = getAllBalances();

    const assetsByAccount = getAssetValuesByAccount();

    const includedAccounts = allAccounts.filter((a) => {
      const b = balancesMap[a.id] || { ARS: 0, USD: 0, USDT: 0 };
      const ast = assetsByAccount[a.id] || { ARS: 0, USD: 0, USDT: 0 };
      return a.is_active === 1 || b.ARS !== 0 || b.USD !== 0 || b.USDT !== 0 || ast.ARS !== 0 || ast.USD !== 0 || ast.USDT !== 0;
    });

    const liquidity = { ARS: 0, USD: 0, USDT: 0 };
    for (const acc of includedAccounts) {
      const b = balancesMap[acc.id] || { ARS: 0, USD: 0, USDT: 0 };
      liquidity.ARS += b.ARS;
      liquidity.USD += b.USD;
      liquidity.USDT += b.USDT;
    }
    liquidity.ARS = roundMoney(liquidity.ARS, 'ARS');
    liquidity.USD = roundMoney(liquidity.USD, 'USD');
    liquidity.USDT = roundMoney(liquidity.USDT, 'USDT');

    const assets = { ARS: 0, USD: 0, USDT: 0 };
    for (const acc of includedAccounts) {
      const ast = assetsByAccount[acc.id] || { ARS: 0, USD: 0, USDT: 0 };
      assets.ARS += ast.ARS;
      assets.USD += ast.USD;
      assets.USDT += ast.USDT;
    }
    assets.ARS = roundMoney(assets.ARS, 'ARS');
    assets.USD = roundMoney(assets.USD, 'USD');
    assets.USDT = roundMoney(assets.USDT, 'USDT');

    const subtotalArs = roundMoney(liquidity.ARS + assets.ARS, 'ARS');
    const subtotalUsd = roundMoney(liquidity.USD + assets.USD + (liquidity.USDT + assets.USDT) * usdtRate, 'USD');

    let consolidated = null;
    if (base === 'USD') {
      if (rate) {
        consolidated = subtotalUsd + subtotalArs / rate.ars_per_usd;
      } else if (subtotalArs === 0) {
        consolidated = subtotalUsd;
      }
    } else if (base === 'ARS') {
      if (rate) {
        consolidated = subtotalArs + subtotalUsd * rate.ars_per_usd;
      } else if (subtotalUsd === 0) {
        consolidated = subtotalArs;
      }
    }

    if (consolidated !== null) {
      consolidated = roundMoney(consolidated, base);
    }

    const byAccount = includedAccounts.map((acc) => {
      const b = balancesMap[acc.id] || { ARS: 0, USD: 0, USDT: 0 };
      const rawAst = assetsByAccount[acc.id] || { ARS: 0, USD: 0, USDT: 0 };
      const accAssets = {
        ARS: roundMoney(rawAst.ARS, 'ARS'),
        USD: roundMoney(rawAst.USD, 'USD'),
        USDT: roundMoney(rawAst.USDT, 'USDT')
      };

      let totalBaseSum = 0;
      let hasMissingRate = false;

      for (const cur of CURRENCIES) {
        const amt = (b[cur] || 0) + (accAssets[cur] || 0);
        if (amt !== 0) {
          const converted = toBase(amt, cur, base, rate?.ars_per_usd, usdtRate);
          if (converted === null) {
            hasMissingRate = true;
          } else {
            totalBaseSum += converted;
          }
        }
      }

      return {
        id: acc.id,
        name: acc.name,
        type: acc.type,
        include_in_portfolio: acc.include_in_portfolio,
        color: acc.color,
        is_active: acc.is_active,
        liquidity: { ARS: b.ARS, USD: b.USD, USDT: b.USDT },
        assets: accAssets,
        total_base: hasMissingRate ? null : roundMoney(totalBaseSum, base)
      };
    });

    const thirdParty = getThirdPartyAssetValues();
    const thirdPartyByGroup = thirdParty.byGroup.map((g) => {
      let groupBaseSum = 0;
      let groupMissingRate = false;
      for (const cur of CURRENCIES) {
        const amt = g.byCurrency[cur] || 0;
        if (amt !== 0) {
          const converted = toBase(amt, cur, base, rate?.ars_per_usd, usdtRate);
          if (converted === null) {
            groupMissingRate = true;
          } else {
            groupBaseSum += converted;
          }
        }
      }
      return {
        id: g.id,
        name: g.name,
        color: g.color,
        value_base: groupMissingRate ? null : roundMoney(groupBaseSum, base)
      };
    });

    const thirdPartyTotal = thirdPartyByGroup.length === 0
      ? 0
      : (thirdPartyByGroup.some((g) => g.value_base === null)
        ? null
        : roundMoney(thirdPartyByGroup.reduce((acc, g) => acc + g.value_base, 0), base));

    const grossTotalCustodied = (consolidated === null || thirdPartyTotal === null)
      ? null
      : roundMoney(consolidated + thirdPartyTotal, base);

    const warnings = [];
    if (!rate) {
      warnings.push(`No hay cotización ${rateType.toUpperCase()} cargada. Cargala para ver el consolidado.`);
    }

    res.json({
      success: true,
      data: {
        base,
        rate_type: rateType,
        rate: rate ? { date: rate.date, ars_per_usd: rate.ars_per_usd, rate_type: rate.rate_type } : null,
        usdt_usd_rate: usdtRate,
        liquidity,
        assets,
        subtotal_ars: subtotalArs,
        subtotal_usd: subtotalUsd,
        consolidated,
        third_party_total: thirdPartyTotal,
        third_party_by_group: thirdPartyByGroup,
        gross_total_custodied: grossTotalCustodied,
        by_account: byAccount
      },
      warnings
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------- Payment Methods Integration (literales antes de :id) ----------------

// GET /api/accounts/payment-methods
router.get('/payment-methods', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT TRIM(payment_method) AS payment_method,
             COUNT(*) AS tx_count,
             SUM(CASE WHEN account_id IS NOT NULL THEN 1 ELSE 0 END) AS linked_count
      FROM transactions
      WHERE payment_method IS NOT NULL AND TRIM(payment_method) <> ''
      GROUP BY TRIM(payment_method) COLLATE NOCASE
      ORDER BY tx_count DESC
    `).all();

    const mappingStmt = db.prepare(`
      SELECT pma.account_id, a.name AS account_name
      FROM payment_method_accounts pma
      LEFT JOIN accounts a ON a.id = pma.account_id
      WHERE pma.payment_method = ? COLLATE NOCASE
    `);

    const accStmt = db.prepare(`
      SELECT id FROM accounts WHERE name = ? COLLATE NOCASE
    `);

    const data = rows.map((row) => {
      const pm = row.payment_method;
      const map = mappingStmt.get(pm);

      let status = 'pending';
      let account_id = null;
      let account_name = null;

      if (map) {
        if (map.account_id !== null) {
          status = 'mapped';
          account_id = map.account_id;
          account_name = map.account_name;
        } else {
          status = 'ignored';
        }
      }

      const accMatch = accStmt.get(pm);
      const suggested_account_id = accMatch ? accMatch.id : null;
      const suggested_type = guessAccountType(pm);

      let suggested_action = 'create';
      if (suggested_account_id !== null) {
        suggested_action = 'map';
      } else if (suggested_type === null) {
        suggested_action = 'ignore';
      }

      return {
        payment_method: pm,
        tx_count: row.tx_count,
        linked_count: row.linked_count,
        status,
        account_id,
        account_name,
        suggested_account_id,
        suggested_type,
        suggested_action
      };
    });

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/accounts/payment-methods/map
router.post('/payment-methods/map', (req, res) => {
  try {
    const { apply_to_existing, mappings } = req.body;

    if (!Array.isArray(mappings) || mappings.length === 0) {
      return res.status(400).json({ success: false, error: 'mappings debe ser un array no vacío.' });
    }

    for (const item of mappings) {
      if (!item || typeof item !== 'object') {
        return res.status(400).json({ success: false, error: 'Cada mapeo debe ser un objeto.' });
      }
      const pm = cleanText(item.payment_method);
      if (!pm) {
        return res.status(400).json({ success: false, error: 'Cada mapeo requiere un payment_method válido.' });
      }
      if (!['map', 'create', 'ignore'].includes(item.action)) {
        return res.status(400).json({ success: false, error: 'Acción inválida. Debe ser map, create o ignore.' });
      }
      if (item.action === 'map') {
        const acc = item.account_id ? db.prepare('SELECT id FROM accounts WHERE id = ?').get(Number(item.account_id)) : null;
        if (!acc) {
          return res.status(400).json({ success: false, error: `La cuenta seleccionada para "${pm}" no existe.` });
        }
      }
      if (item.action === 'create') {
        if (!item.create || !ACCOUNT_TYPES.includes(item.create.type)) {
          return res.status(400).json({ success: false, error: `Tipo de cuenta inválido para "${pm}".` });
        }
        const cName = cleanText(item.create.name || pm, 60);
        if (!cName) {
          return res.status(400).json({ success: false, error: `Nombre de cuenta inválido para "${pm}".` });
        }
      }
    }

    const result = withTransaction(() => {
      const created_accounts = [];
      const reused_accounts = [];
      let mappings_saved = 0;
      let transactions_updated = 0;

      const upsertStmt = db.prepare(`
        INSERT INTO payment_method_accounts (payment_method, account_id, updated_at)
        VALUES (?, ?, datetime('now'))
        ON CONFLICT(payment_method) DO UPDATE SET account_id = excluded.account_id, updated_at = excluded.updated_at
      `);

      const updateTxStmt = db.prepare(`
        UPDATE transactions SET account_id = ?
        WHERE account_id IS NULL AND TRIM(payment_method) = ? COLLATE NOCASE
      `);

      for (const item of mappings) {
        const pm = cleanText(item.payment_method);
        let targetAccountId = null;

        if (item.action === 'create') {
          const cName = cleanText(item.create?.name || pm, 60);
          const cType = item.create.type;

          const existing = db.prepare('SELECT id, name FROM accounts WHERE name = ? COLLATE NOCASE').get(cName);
          if (existing) {
            targetAccountId = existing.id;
            if (!reused_accounts.some((a) => a.id === existing.id)) {
              reused_accounts.push({ id: existing.id, name: existing.name });
            }
          } else {
            const incPort = (cType === 'broker' || cType === 'exchange') ? 1 : 0;
            const maxOrderRow = db.prepare('SELECT COALESCE(MAX(display_order), 0) AS max_order FROM accounts').get();
            const nextOrder = (maxOrderRow?.max_order || 0) + 1;
            const info = db.prepare(`
              INSERT INTO accounts (name, type, include_in_portfolio, display_order)
              VALUES (?, ?, ?, ?)
            `).run(cName, cType, incPort, nextOrder);
            targetAccountId = Number(info.lastInsertRowid);
            created_accounts.push({ id: targetAccountId, name: cName, type: cType });
          }
        } else if (item.action === 'map') {
          targetAccountId = Number(item.account_id);
        } else if (item.action === 'ignore') {
          targetAccountId = null;
        }

        upsertStmt.run(pm, targetAccountId);
        mappings_saved++;

        if (apply_to_existing && targetAccountId !== null) {
          const upd = updateTxStmt.run(targetAccountId, pm);
          transactions_updated += Number(upd.changes);
        }
      }

      return {
        created_accounts,
        reused_accounts,
        mappings_saved,
        transactions_updated
      };
    });

    res.json({ success: true, data: result });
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
      ORDER BY is_active DESC, display_order ASC, name ASC
    `;
    const rows = db.prepare(query).all();
    const balancesMap = getAllBalances();
    const reservedMap = getAccountReservedMap();
    const usageRows = db.prepare(`
      SELECT t.account_id, COUNT(t.id) AS cnt
      FROM transactions t
      WHERE t.account_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM credit_cards cc
          WHERE LOWER(TRIM(cc.name)) = LOWER(TRIM(t.payment_method))
        )
      GROUP BY t.account_id
    `).all();
    const usageMap = {};
    for (const u of usageRows) {
      usageMap[u.account_id] = Number(u.cnt) || 0;
    }
    const data = rows.map((r) => ({
      ...accountWithBalances(r, balancesMap, reservedMap),
      usage_count: usageMap[r.id] || 0
    }));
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
      const maxOrderRow = db.prepare('SELECT COALESCE(MAX(display_order), 0) AS max_order FROM accounts').get();
      const nextOrder = (maxOrderRow?.max_order || 0) + 1;
      const info = db.prepare(`
        INSERT INTO accounts (name, type, include_in_portfolio, color, is_active, notes, display_order)
        VALUES (?, ?, ?, ?, 1, ?, ?)
      `).run(cleanName, type, incPort, validColor, cleanNotes, nextOrder);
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

    const { currency, amount, date, notes, kind, allow_goal_deduction, goal_deductions } = req.body;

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

    let invasionCheck = { invaded: false, warnings: [] };
    if (parsedAmount < 0) {
      invasionCheck = checkAndApplyReserveInvasion({
        account_id: account.id,
        currency,
        amount_needed: Math.abs(parsedAmount),
        allow_goal_deduction: false,
        goal_deductions,
        date: adjDate
      });

      if (invasionCheck.requires_confirmation && !allow_goal_deduction) {
        return res.status(409).json({
          success: false,
          code: "GOAL_RESERVE_INVASION",
          error: "El ajuste negativo invade fondos reservados en objetivos de ahorro. Se requiere confirmación.",
          ...invasionCheck
        });
      }
    }

    let invasionResult = null;
    withTransaction(() => {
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

      if (parsedAmount < 0 && allow_goal_deduction && invasionCheck.invaded) {
        invasionResult = checkAndApplyReserveInvasion({
          account_id: account.id,
          currency,
          amount_needed: Math.abs(parsedAmount),
          allow_goal_deduction: true,
          goal_deductions,
          date: adjDate,
          invasion_amount: invasionCheck.invasion_amount,
          ref_info: { notes: "Invasión por ajuste negativo de saldo" }
        });
      }
    });

    const balances = getBalances(account.id);
    res.json({
      success: true,
      data: accountWithBalances(account, { [account.id]: balances }, getAccountReservedMap()),
      warnings: [...negativeBalanceWarnings(account, [currency]), ...(invasionResult?.warnings || [])],
      goal_deductions: invasionResult?.deductions || null
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/accounts/reorder (reordenamiento masivo de cuentas)
router.put('/reorder', (req, res) => {
  try {
    const { ordered_ids } = req.body;
    if (!Array.isArray(ordered_ids) || ordered_ids.length === 0) {
      return res.status(400).json({ success: false, error: 'ordered_ids debe ser un array no vacío.' });
    }

    const ids = ordered_ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
    if (ids.length !== ordered_ids.length) {
      return res.status(400).json({ success: false, error: 'Todos los IDs deben ser números enteros válidos.' });
    }

    withTransaction(() => {
      const updateStmt = db.prepare('UPDATE accounts SET display_order = ? WHERE id = ?');
      ids.forEach((id, index) => {
        updateStmt.run(index + 1, id);
      });
    });

    res.json({ success: true, message: 'Orden de cuentas actualizado.' });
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
      const parsedActive = parseBoolInt(is_active, account.is_active);
      if (parsedActive === 0 && account.is_active === 1) {
        const activeReserves = getAccountReservedDetails(id);
        if (activeReserves.length > 0) {
          return res.status(409).json({
            success: false,
            error: 'No podés desactivar esta cuenta porque tiene fondos reservados en objetivos de ahorro activos. Liberá o cancelá esos objetivos primero.',
            affected_goals: activeReserves
          });
        }
      }
      updates.push('is_active = ?');
      params.push(parsedActive);
    }

    if (updates.length > 0) {
      params.push(id);
      db.prepare(`UPDATE accounts SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    const updated = getAccount(id);
    const balances = getBalances(id);
    res.json({ success: true, data: accountWithBalances(updated, { [id]: balances }, getAccountReservedMap()) });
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

    const activeReserves = getAccountReservedDetails(id);
    if (activeReserves.length > 0) {
      return res.status(409).json({
        success: false,
        error: 'No podés eliminar esta cuenta porque tiene fondos reservados en objetivos de ahorro activos. Liberá o cancelá esos objetivos primero.',
        affected_goals: activeReserves
      });
    }

    const hasMovements = db.prepare('SELECT 1 FROM account_movements WHERE account_id = ? LIMIT 1').get(id);
    const hasTransactions = db.prepare('SELECT 1 FROM transactions WHERE account_id = ? LIMIT 1').get(id);
    if (hasMovements || hasTransactions) {
      return res.status(409).json({ success: false, error: 'La cuenta tiene movimientos. Desactivala en lugar de borrarla.' });
    }

    db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    res.json({ success: true, message: 'Cuenta eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { dec, isValidQuantity, normalizeQty, roundMoney, toNumber } from '../utils/decimal.js';
import { todayISO, isValidCurrency, isValidDate, parseMoney, parseBoolInt, cleanText } from '../utils/validation.js';
import { insertMovement, deleteMovementsFor, getAllBalances, negativeBalanceWarnings } from '../utils/ledger.js';
import { tradeCashAmount, replayPositions, toBase } from '../services/portfolio.js';
import {
  getUsdtUsdRate, resolveRateType, getLatestRate, getAccount, getActiveAccount,
  getAsset, getPositionTrades, loadPositions, getNetContributions
} from '../services/portfolioQueries.js';

const router = Router();
const ASSET_TYPES = ['stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other'];
const YIELD_TYPES = ['dividend', 'coupon', 'interest', 'amortization', 'other'];
const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
const round8 = (n) => (n === null || n === undefined ? null : Math.round(n * 1e8) / 1e8);
const round2 = (n) => (n === null || n === undefined ? null : Math.round(n * 100) / 100);

// ===================== 5.1 Local Helpers =====================

// Validates a trade payload. mode: 'create' requires an active account.
function parseTrade(body, mode = 'create') {
  const asset = getAsset(body.asset_id);
  if (!asset) return { error: 'El activo no existe.' };
  const account = mode === 'create' ? getActiveAccount(body.account_id) : getAccount(body.account_id);
  if (!account) return { error: 'La cuenta no existe o está inactiva.' };
  if (!['buy', 'sell'].includes(body.trade_type)) return { error: 'Tipo de operación inválido (buy o sell).' };
  if (typeof body.quantity !== 'string' || !isValidQuantity(body.quantity)) {
    return { error: 'La cantidad debe enviarse como texto, mayor a 0 y con hasta 12 decimales (ej: "0.000045123987").' };
  }
  const price = parseMoney(body.price, { allowZero: body.trade_type === 'buy' });
  if (price === null) return { error: 'El precio debe ser mayor a 0 (0 solo en compras sin costo, ej. staking).' };
  const fee = body.fee === undefined || body.fee === null || body.fee === '' ? 0 : parseMoney(body.fee, { allowZero: true });
  if (fee === null) return { error: 'La comisión debe ser 0 o mayor.' };
  if (!isValidDate(body.date)) return { error: 'Fecha inválida (YYYY-MM-DD).' };
  return {
    value: {
      asset, account,
      trade_type: body.trade_type,
      quantity: normalizeQty(body.quantity),
      price, fee,
      date: body.date,
      notes: cleanText(body.notes)
    }
  };
}

// Throws InsufficientQuantityError if the position becomes invalid.
function assertPositionIsValid(assetId, accountId, priceDivisor) {
  replayPositions(getPositionTrades(assetId, accountId), priceDivisor);
}

function writeTradeMovement(tradeId, t) {
  const cash = tradeCashAmount(t, t.asset.price_divisor);
  insertMovement({
    account_id: t.account.id,
    currency: t.asset.currency,
    amount: toNumber(cash),
    kind: t.trade_type === 'buy' ? 'trade_buy' : 'trade_sell',
    ref_type: 'trade',
    ref_id: tradeId,
    date: t.date,
    notes: `${t.trade_type === 'buy' ? 'Compra' : 'Venta'} ${t.quantity} ${t.asset.ticker}`
  });
}

function insufficientMessage(err) {
  return `Tenencia insuficiente: el ${err.date} se venden ${err.requested} pero había ${err.available}.`;
}

// Trade row + computed cash_amount and realized_pnl.
function getTradeWithResult(tradeId) {
  const row = db.prepare(`
    SELECT t.*, a.ticker, a.asset_type, a.currency, a.price_divisor, ac.name AS account_name
    FROM asset_trades t
    JOIN investment_assets a ON a.id = t.asset_id
    JOIN accounts ac ON ac.id = t.account_id
    WHERE t.id = ?
  `).get(tradeId);
  if (!row) return null;
  const replay = replayPositions(getPositionTrades(row.asset_id, row.account_id), row.price_divisor);
  const result = replay.trade_results[row.id];
  return {
    ...row,
    cash_amount: roundMoney(result.cash_amount, row.currency),
    realized_pnl: result.realized_pnl === null ? null : roundMoney(result.realized_pnl, row.currency)
  };
}

// ===================== 4.1 to 4.5 Assets =====================

// GET /api/investments/assets
router.get('/assets', (req, res) => {
  try {
    const { asset_type, q, include_inactive } = req.query;
    let sql = `
      SELECT a.*,
             EXISTS(SELECT 1 FROM asset_trades WHERE asset_id = a.id) AS has_trades
      FROM investment_assets a
      WHERE 1=1
    `;
    const params = [];

    if (include_inactive !== '1') {
      sql += ' AND a.is_active = 1';
    }
    if (asset_type) {
      sql += ' AND a.asset_type = ?';
      params.push(asset_type);
    }
    if (q && q.trim()) {
      const term = `%${q.trim()}%`;
      sql += ' AND (a.ticker LIKE ? OR a.name LIKE ? OR a.isin LIKE ?)';
      params.push(term, term, term);
    }

    sql += ' ORDER BY a.ticker ASC, a.exchange ASC';
    const rows = db.prepare(sql).all(...params);
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/investments/assets
router.post('/assets', (req, res) => {
  try {
    const body = req.body || {};

    // 1. ticker: required, up to 20 chars
    const ticker = String(body.ticker || '').trim().toUpperCase();
    if (!ticker || ticker.length > 20) {
      return res.status(400).json({ success: false, error: 'El ticker es requerido (máx. 20 caracteres).' });
    }

    // 2. asset_type
    if (!ASSET_TYPES.includes(body.asset_type)) {
      return res.status(400).json({ success: false, error: 'Tipo de activo inválido.' });
    }
    const assetType = body.asset_type;

    // 3. currency
    if (!isValidCurrency(body.currency)) {
      return res.status(400).json({ success: false, error: 'Moneda inválida.' });
    }
    const currency = body.currency;

    // 4. exchange
    const exchange = cleanText(body.exchange, 40) || '';

    // 5. isin
    let isin = null;
    if (body.isin !== undefined && body.isin !== null && String(body.isin).trim() !== '') {
      const isinCandidate = String(body.isin).trim().toUpperCase();
      if (!ISIN_REGEX.test(isinCandidate)) {
        return res.status(400).json({ success: false, error: 'ISIN inválido (12 caracteres, ej: US0378331005).' });
      }
      isin = isinCandidate;
    }

    // 6. price_divisor
    let priceDivisor;
    if (body.price_divisor === undefined || body.price_divisor === null || body.price_divisor === '') {
      priceDivisor = assetType === 'bond' ? 100 : 1;
    } else {
      const parsedDiv = parseMoney(body.price_divisor);
      if (parsedDiv === null || parsedDiv <= 0) {
        return res.status(400).json({ success: false, error: 'El divisor de precio debe ser mayor a 0.' });
      }
      priceDivisor = parsedDiv;
    }

    // 7. current_price & last_price_date
    let currentPrice = null;
    let lastPriceDate = null;
    if (body.current_price !== undefined && body.current_price !== null && body.current_price !== '') {
      const parsedPrice = parseMoney(body.current_price, { allowZero: true });
      if (parsedPrice === null) {
        return res.status(400).json({ success: false, error: 'El precio debe ser un número mayor o igual a 0.' });
      }
      currentPrice = parsedPrice;
      lastPriceDate = isValidDate(body.last_price_date) ? body.last_price_date : todayISO();
    }

    // 8. plazo_fijo check
    let rateTna = null;
    let maturityDate = null;
    if (assetType === 'plazo_fijo') {
      const parsedTna = parseMoney(body.rate_tna);
      if (parsedTna === null || parsedTna <= 0 || !isValidDate(body.maturity_date)) {
        return res.status(400).json({ success: false, error: 'Para plazos fijos, la TNA y el vencimiento son obligatorios.' });
      }
      rateTna = parsedTna;
      maturityDate = body.maturity_date;
    } else {
      if (body.rate_tna !== undefined && body.rate_tna !== null && body.rate_tna !== '') {
        rateTna = parseMoney(body.rate_tna, { allowZero: true });
      }
      if (isValidDate(body.maturity_date)) {
        maturityDate = body.maturity_date;
      }
    }

    // 9. Duplicado (ticker, exchange)
    const duplicate = db.prepare(`
      SELECT id FROM investment_assets
      WHERE ticker = ? COLLATE NOCASE AND exchange = ? COLLATE NOCASE
    `).get(ticker, exchange);
    if (duplicate) {
      return res.status(409).json({ success: false, error: 'Ya existe un activo con ese ticker en esa bolsa/mercado.' });
    }

    const name = cleanText(body.name, 100) || null;
    const notes = cleanText(body.notes) || null;
    const isActive = body.is_active !== undefined ? parseBoolInt(body.is_active, 1) : 1;

    const info = db.prepare(`
      INSERT INTO investment_assets (
        ticker, name, asset_type, currency, isin, exchange, price_source,
        price_divisor, current_price, last_price_date, maturity_date, rate_tna,
        is_active, notes
      ) VALUES (?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ticker, name, assetType, currency, isin, exchange,
      priceDivisor, currentPrice, lastPriceDate, maturityDate, rateTna,
      isActive, notes
    );

    const created = getAsset(info.lastInsertRowid);
    res.json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/investments/assets/:id/price (literal before :id)
router.put('/assets/:id/price', (req, res) => {
  try {
    const id = Number(req.params.id);
    const asset = getAsset(id);
    if (!asset) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    const price = parseMoney(req.body.price, { allowZero: true });
    if (price === null || price < 0) {
      return res.status(400).json({ success: false, error: 'El precio debe ser un número mayor o igual a 0.' });
    }

    const date = isValidDate(req.body.date) ? req.body.date : todayISO();

    db.prepare(`
      UPDATE investment_assets
      SET current_price = ?, last_price_date = ?
      WHERE id = ?
    `).run(price, date, id);

    res.json({ success: true, data: getAsset(id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/investments/assets/:id
router.put('/assets/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = getAsset(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    const body = req.body || {};
    const hasTrades = db.prepare('SELECT 1 FROM asset_trades WHERE asset_id = ? LIMIT 1').get(id);

    // If has trades, currency and price_divisor cannot change
    if (hasTrades) {
      if (body.currency !== undefined && body.currency !== existing.currency) {
        return res.status(400).json({ success: false, error: 'No se puede cambiar la moneda ni el divisor de precio de un activo con operaciones.' });
      }
      if (body.price_divisor !== undefined) {
        const parsedDiv = parseMoney(body.price_divisor);
        if (parsedDiv !== null && parsedDiv !== existing.price_divisor) {
          return res.status(400).json({ success: false, error: 'No se puede cambiar la moneda ni el divisor de precio de un activo con operaciones.' });
        }
      }
    }

    const updates = [];
    const params = [];

    let newTicker = existing.ticker;
    let newExchange = existing.exchange;

    if (body.ticker !== undefined) {
      const ticker = String(body.ticker || '').trim().toUpperCase();
      if (!ticker || ticker.length > 20) {
        return res.status(400).json({ success: false, error: 'El ticker es requerido (máx. 20 caracteres).' });
      }
      newTicker = ticker;
      updates.push('ticker = ?');
      params.push(ticker);
    }

    let newAssetType = existing.asset_type;
    if (body.asset_type !== undefined) {
      if (!ASSET_TYPES.includes(body.asset_type)) {
        return res.status(400).json({ success: false, error: 'Tipo de activo inválido.' });
      }
      newAssetType = body.asset_type;
      updates.push('asset_type = ?');
      params.push(body.asset_type);
    }

    if (body.currency !== undefined) {
      if (!isValidCurrency(body.currency)) {
        return res.status(400).json({ success: false, error: 'Moneda inválida.' });
      }
      updates.push('currency = ?');
      params.push(body.currency);
    }

    if (body.exchange !== undefined) {
      newExchange = cleanText(body.exchange, 40) || '';
      updates.push('exchange = ?');
      params.push(newExchange);
    }

    if (body.isin !== undefined) {
      let isin = null;
      if (body.isin !== null && String(body.isin).trim() !== '') {
        const isinCandidate = String(body.isin).trim().toUpperCase();
        if (!ISIN_REGEX.test(isinCandidate)) {
          return res.status(400).json({ success: false, error: 'ISIN inválido (12 caracteres, ej: US0378331005).' });
        }
        isin = isinCandidate;
      }
      updates.push('isin = ?');
      params.push(isin);
    }

    if (body.price_divisor !== undefined) {
      const parsedDiv = parseMoney(body.price_divisor);
      if (parsedDiv === null || parsedDiv <= 0) {
        return res.status(400).json({ success: false, error: 'El divisor de precio debe ser mayor a 0.' });
      }
      updates.push('price_divisor = ?');
      params.push(parsedDiv);
    }

    if (body.current_price !== undefined) {
      if (body.current_price === null || body.current_price === '') {
        updates.push('current_price = ?');
        params.push(null);
      } else {
        const parsedPrice = parseMoney(body.current_price, { allowZero: true });
        if (parsedPrice === null) {
          return res.status(400).json({ success: false, error: 'El precio debe ser un número mayor o igual a 0.' });
        }
        updates.push('current_price = ?');
        params.push(parsedPrice);

        const priceDate = isValidDate(body.last_price_date) ? body.last_price_date : (existing.last_price_date || todayISO());
        updates.push('last_price_date = ?');
        params.push(priceDate);
      }
    } else if (body.last_price_date !== undefined) {
      const priceDate = isValidDate(body.last_price_date) ? body.last_price_date : null;
      updates.push('last_price_date = ?');
      params.push(priceDate);
    }

    if (newAssetType === 'plazo_fijo') {
      const rateTnaVal = body.rate_tna !== undefined ? parseMoney(body.rate_tna) : existing.rate_tna;
      const matDateVal = body.maturity_date !== undefined ? body.maturity_date : existing.maturity_date;
      if (rateTnaVal === null || rateTnaVal <= 0 || !isValidDate(matDateVal)) {
        return res.status(400).json({ success: false, error: 'Para plazos fijos, la TNA y el vencimiento son obligatorios.' });
      }
      if (body.rate_tna !== undefined) {
        updates.push('rate_tna = ?');
        params.push(rateTnaVal);
      }
      if (body.maturity_date !== undefined) {
        updates.push('maturity_date = ?');
        params.push(matDateVal);
      }
    } else {
      if (body.rate_tna !== undefined) {
        const parsedTna = body.rate_tna === null || body.rate_tna === '' ? null : parseMoney(body.rate_tna, { allowZero: true });
        updates.push('rate_tna = ?');
        params.push(parsedTna);
      }
      if (body.maturity_date !== undefined) {
        const matDate = isValidDate(body.maturity_date) ? body.maturity_date : null;
        updates.push('maturity_date = ?');
        params.push(matDate);
      }
    }

    if (body.name !== undefined) {
      updates.push('name = ?');
      params.push(cleanText(body.name, 100) || null);
    }

    if (body.notes !== undefined) {
      updates.push('notes = ?');
      params.push(cleanText(body.notes) || null);
    }

    if (body.is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(parseBoolInt(body.is_active, existing.is_active));
    }

    // Check duplicate (ticker, exchange) if changed
    if (newTicker !== existing.ticker || newExchange !== existing.exchange) {
      const duplicate = db.prepare(`
        SELECT id FROM investment_assets
        WHERE ticker = ? COLLATE NOCASE AND exchange = ? COLLATE NOCASE AND id <> ?
      `).get(newTicker, newExchange, id);
      if (duplicate) {
        return res.status(409).json({ success: false, error: 'Ya existe un activo con ese ticker en esa bolsa/mercado.' });
      }
    }

    if (updates.length > 0) {
      params.push(id);
      db.prepare(`UPDATE investment_assets SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    res.json({ success: true, data: getAsset(id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/investments/assets/:id
router.delete('/assets/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const asset = getAsset(id);
    if (!asset) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    const hasTrades = db.prepare('SELECT 1 FROM asset_trades WHERE asset_id = ? LIMIT 1').get(id);
    const hasYields = db.prepare('SELECT 1 FROM asset_yields WHERE asset_id = ? LIMIT 1').get(id);
    const hasStrategies = db.prepare('SELECT 1 FROM strategy_allocations WHERE asset_id = ? LIMIT 1').get(id);
    if (hasTrades || hasYields || hasStrategies) {
      return res.status(409).json({ success: false, error: 'El activo está usado en estrategias o tiene operaciones. Desactivalo en lugar de borrarlo.' });
    }

    db.prepare('DELETE FROM investment_assets WHERE id = ?').run(id);
    res.json({ success: true, message: 'Activo eliminado.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===================== 4.6 Positions =====================

// GET /api/investments/positions
router.get('/positions', (req, res) => {
  try {
    const { account_id, asset_type, asset_id, include_closed } = req.query;
    const includeClosed = include_closed === '1';

    const rawPositions = loadPositions({
      accountId: account_id,
      assetType: asset_type,
      assetId: asset_id,
      includeClosed
    });

    const data = rawPositions.map((p) => {
      const { trade_results, ...rest } = p;
      return {
        ...rest,
        cost_basis: roundMoney(p.cost_basis, p.currency),
        value: roundMoney(p.value, p.currency),
        unrealized_pnl: roundMoney(p.unrealized_pnl, p.currency),
        realized_pnl: roundMoney(p.realized_pnl, p.currency),
        avg_price: round8(p.avg_price),
        unrealized_pnl_pct: round2(p.unrealized_pnl_pct)
      };
    });

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===================== 5.2 to 5.5 Trades =====================

// POST /api/investments/trades
router.post('/trades', (req, res) => {
  try {
    // C3 (D18): trades moved to Cartera; this legacy module is read-only for trades.
    return res.status(409).json({ success: false, error: 'Las operaciones ahora se registran en la pestaña Cartera. Este módulo quedó de solo lectura.' });
    const parsed = parseTrade(req.body, 'create');
    if (parsed.error) return res.status(400).json({ success: false, error: parsed.error });
    const t = parsed.value;

    const tradeId = withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO asset_trades (asset_id, account_id, trade_type, quantity, price, fee, date, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(t.asset.id, t.account.id, t.trade_type, t.quantity, t.price, t.fee, t.date, t.notes);
      const id = Number(info.lastInsertRowid);
      assertPositionIsValid(t.asset.id, t.account.id, t.asset.price_divisor);
      writeTradeMovement(id, t);
      return id;
    });

    // Decision 2: buying without liquidity is allowed, but warned.
    const warnings = t.trade_type === 'buy' ? negativeBalanceWarnings(t.account, [t.asset.currency]) : [];
    res.json({ success: true, data: getTradeWithResult(tradeId), warnings });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_QUANTITY') {
      return res.status(400).json({ success: false, error: insufficientMessage(err) });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/investments/trades/:id
router.put('/trades/:id', (req, res) => {
  try {
    // C3 (D18): trades moved to Cartera; this legacy module is read-only for trades.
    return res.status(409).json({ success: false, error: 'Las operaciones ahora se registran en la pestaña Cartera. Este módulo quedó de solo lectura.' });
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM asset_trades WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Operación no encontrada.' });
    }

    if (
      (req.body.asset_id !== undefined && Number(req.body.asset_id) !== existing.asset_id) ||
      (req.body.account_id !== undefined && Number(req.body.account_id) !== existing.account_id)
    ) {
      return res.status(400).json({ success: false, error: 'Para cambiar el activo o la cuenta, borrá la operación y cargala de nuevo.' });
    }

    const merged = {
      asset_id: existing.asset_id,
      account_id: existing.account_id,
      trade_type: req.body.trade_type !== undefined ? req.body.trade_type : existing.trade_type,
      quantity: req.body.quantity !== undefined ? req.body.quantity : existing.quantity,
      price: req.body.price !== undefined ? req.body.price : existing.price,
      fee: req.body.fee !== undefined ? req.body.fee : existing.fee,
      date: req.body.date !== undefined ? req.body.date : existing.date,
      notes: req.body.notes !== undefined ? req.body.notes : existing.notes
    };

    const parsed = parseTrade(merged, 'edit');
    if (parsed.error) return res.status(400).json({ success: false, error: parsed.error });
    const t = parsed.value;

    withTransaction(() => {
      db.prepare(`
        UPDATE asset_trades
        SET trade_type = ?, quantity = ?, price = ?, fee = ?, date = ?, notes = ?
        WHERE id = ?
      `).run(t.trade_type, t.quantity, t.price, t.fee, t.date, t.notes, id);
      deleteMovementsFor('trade', id);
      assertPositionIsValid(t.asset.id, t.account.id, t.asset.price_divisor);
      writeTradeMovement(id, t);
    });

    const warnings = t.trade_type === 'buy' ? negativeBalanceWarnings(t.account, [t.asset.currency]) : [];
    res.json({ success: true, data: getTradeWithResult(id), warnings });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_QUANTITY') {
      return res.status(400).json({ success: false, error: insufficientMessage(err) });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/investments/trades/:id
router.delete('/trades/:id', (req, res) => {
  try {
    // C3 (D18): trades moved to Cartera; this legacy module is read-only for trades.
    return res.status(409).json({ success: false, error: 'Las operaciones ahora se registran en la pestaña Cartera. Este módulo quedó de solo lectura.' });
    const id = Number(req.params.id);
    const trade = db.prepare('SELECT * FROM asset_trades WHERE id = ?').get(id);
    if (!trade) {
      return res.status(404).json({ success: false, error: 'Operación no encontrada.' });
    }
    const asset = getAsset(trade.asset_id);

    withTransaction(() => {
      deleteMovementsFor('trade', id);
      db.prepare('DELETE FROM asset_trades WHERE id = ?').run(id);
      assertPositionIsValid(trade.asset_id, trade.account_id, asset.price_divisor);
    });

    res.json({ success: true, message: 'Operación eliminada.' });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_QUANTITY') {
      return res.status(400).json({ success: false, error: 'No se puede borrar: una venta posterior quedaría sin tenencia suficiente.' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/investments/trades
router.get('/trades', (req, res) => {
  try {
    const { asset_id, account_id, from, to, limit = 200, offset = 0 } = req.query;
    let sql = `
      SELECT t.*, a.ticker, a.asset_type, a.currency, a.price_divisor, ac.name AS account_name
      FROM asset_trades t
      JOIN investment_assets a ON a.id = t.asset_id
      JOIN accounts ac ON ac.id = t.account_id
      WHERE 1=1
    `;
    const params = [];

    if (asset_id) {
      sql += ' AND t.asset_id = ?';
      params.push(Number(asset_id));
    }
    if (account_id) {
      sql += ' AND t.account_id = ?';
      params.push(Number(account_id));
    }
    if (from) {
      sql += ' AND t.date >= ?';
      params.push(from);
    }
    if (to) {
      sql += ' AND t.date <= ?';
      params.push(to);
    }

    const lim = Math.min(Math.max(1, Number(limit) || 200), 1000);
    const off = Math.max(0, Number(offset) || 0);

    sql += ' ORDER BY t.date DESC, t.id DESC LIMIT ? OFFSET ?';
    params.push(lim, off);

    const rows = db.prepare(sql).all(...params);

    // Group rows by asset_id:account_id to run replayPositions once per group
    const groups = new Map();
    for (const r of rows) {
      const key = `${r.asset_id}:${r.account_id}`;
      if (!groups.has(key)) {
        groups.set(key, { asset_id: r.asset_id, account_id: r.account_id, price_divisor: r.price_divisor });
      }
    }

    const tradeResultsMap = {};
    for (const g of groups.values()) {
      const trades = getPositionTrades(g.asset_id, g.account_id);
      const replay = replayPositions(trades, g.price_divisor);
      Object.assign(tradeResultsMap, replay.trade_results);
    }

    const data = rows.map((r) => {
      const result = tradeResultsMap[r.id] || { cash_amount: 0, realized_pnl: null };
      return {
        ...r,
        cash_amount: roundMoney(result.cash_amount, r.currency),
        realized_pnl: result.realized_pnl === null ? null : roundMoney(result.realized_pnl, r.currency)
      };
    });

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===================== 5.6 Yields =====================

// POST /api/investments/yields
router.post('/yields', (req, res) => {
  try {
    const body = req.body || {};
    const YIELD_LABELS = {
      dividend: 'Dividendo',
      coupon: 'Cupón',
      interest: 'Interés',
      amortization: 'Amortización',
      other: 'Otro'
    };

    const asset = getAsset(body.asset_id);
    if (!asset) {
      return res.status(400).json({ success: false, error: 'El activo no existe.' });
    }

    const account = getActiveAccount(body.account_id);
    if (!account) {
      return res.status(400).json({ success: false, error: 'La cuenta no existe o está inactiva.' });
    }

    if (!YIELD_TYPES.includes(body.yield_type)) {
      return res.status(400).json({ success: false, error: 'Tipo de renta inválido.' });
    }

    const gross = parseMoney(body.gross_amount);
    if (gross === null || gross <= 0) {
      return res.status(400).json({ success: false, error: 'El monto bruto debe ser mayor a 0.' });
    }

    const withTax = body.withholding_tax === undefined || body.withholding_tax === null || body.withholding_tax === ''
      ? 0
      : parseMoney(body.withholding_tax, { allowZero: true });
    if (withTax === null || withTax < 0) {
      return res.status(400).json({ success: false, error: 'La retención debe ser 0 o mayor.' });
    }
    if (withTax >= gross) {
      return res.status(400).json({ success: false, error: 'La retención no puede ser mayor o igual al monto bruto.' });
    }

    const currency = body.currency || asset.currency;
    if (!isValidCurrency(currency)) {
      return res.status(400).json({ success: false, error: 'Moneda inválida.' });
    }

    if (!isValidDate(body.date)) {
      return res.status(400).json({ success: false, error: 'Fecha inválida (YYYY-MM-DD).' });
    }

    const mirrorAsIncome = Boolean(body.mirror_as_income);
    let mirrorArsAmount = null;

    if (mirrorAsIncome) {
      if (currency !== 'ARS') {
        const parsedMirror = parseMoney(body.mirror_ars_amount);
        if (parsedMirror === null || parsedMirror <= 0) {
          return res.status(400).json({ success: false, error: 'Indicá el monto en pesos para registrar el ingreso.' });
        }
        mirrorArsAmount = roundMoney(parsedMirror, 'ARS');
      } else {
        mirrorArsAmount = roundMoney(gross - withTax, 'ARS');
      }
    }

    const net = roundMoney(gross - withTax, currency);

    const yieldRow = withTransaction(() => {
      let transactionId = null;

      if (mirrorAsIncome) {
        const catRow = db.prepare("SELECT id FROM categories WHERE type = 'ingreso' AND name = 'Inversiones y Rentas'").get();
        const catId = catRow ? catRow.id : null;

        let subId = null;
        if (catId) {
          const subName = ['stock', 'cedear', 'etf', 'crypto'].includes(asset.asset_type)
            ? 'Cripto / Acciones'
            : 'Plazo Fijo / Intereses';
          const subRow = db.prepare('SELECT id FROM subdivisions WHERE category_id = ? AND name = ?').get(catId, subName);
          if (subRow) subId = subRow.id;
        }

        const description = `Renta ${YIELD_LABELS[body.yield_type]}: ${asset.ticker} (${account.name})`;
        const txInfo = db.prepare(`
          INSERT INTO transactions (type, amount, date, time, category_id, subdivision_id, description, payment_method, is_microexpense)
          VALUES ('ingreso', ?, ?, NULL, ?, ?, ?, ?, 0)
        `).run(mirrorArsAmount, body.date, catId, subId, description, account.name);

        transactionId = Number(txInfo.lastInsertRowid);
      }

      const yieldInfo = db.prepare(`
        INSERT INTO asset_yields (asset_id, account_id, yield_type, gross_amount, withholding_tax, currency, transaction_id, date, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        asset.id,
        account.id,
        body.yield_type,
        roundMoney(gross, currency),
        roundMoney(withTax, currency),
        currency,
        transactionId,
        body.date,
        cleanText(body.notes)
      );
      const yieldId = Number(yieldInfo.lastInsertRowid);

      insertMovement({
        account_id: account.id,
        currency,
        amount: net,
        kind: 'yield',
        ref_type: 'yield',
        ref_id: yieldId,
        date: body.date,
        notes: `${YIELD_LABELS[body.yield_type]} ${asset.ticker}`
      });

      return {
        id: yieldId,
        asset_id: asset.id,
        account_id: account.id,
        ticker: asset.ticker,
        account_name: account.name,
        yield_type: body.yield_type,
        gross_amount: roundMoney(gross, currency),
        withholding_tax: roundMoney(withTax, currency),
        net_amount: net,
        currency,
        transaction_id: transactionId,
        date: body.date,
        notes: cleanText(body.notes)
      };
    });

    res.json({ success: true, data: yieldRow, warnings: [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/investments/yields
router.get('/yields', (req, res) => {
  try {
    const { asset_id, account_id, from, to, limit = 200, offset = 0 } = req.query;
    let sql = `
      SELECT y.*, a.ticker, a.asset_type, ac.name AS account_name,
             (y.gross_amount - y.withholding_tax) AS net_amount
      FROM asset_yields y
      JOIN investment_assets a ON a.id = y.asset_id
      JOIN accounts ac ON ac.id = y.account_id
      WHERE 1=1
    `;
    const params = [];

    if (asset_id) {
      sql += ' AND y.asset_id = ?';
      params.push(Number(asset_id));
    }
    if (account_id) {
      sql += ' AND y.account_id = ?';
      params.push(Number(account_id));
    }
    if (from) {
      sql += ' AND y.date >= ?';
      params.push(from);
    }
    if (to) {
      sql += ' AND y.date <= ?';
      params.push(to);
    }

    const lim = Math.min(Math.max(1, Number(limit) || 200), 1000);
    const off = Math.max(0, Number(offset) || 0);

    sql += ' ORDER BY y.date DESC, y.id DESC LIMIT ? OFFSET ?';
    params.push(lim, off);

    const rows = db.prepare(sql).all(...params);
    const data = rows.map((r) => ({
      ...r,
      gross_amount: roundMoney(r.gross_amount, r.currency),
      withholding_tax: roundMoney(r.withholding_tax, r.currency),
      net_amount: roundMoney(r.net_amount, r.currency)
    }));

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/investments/yields/:id
router.delete('/yields/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM asset_yields WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ success: false, error: 'Renta no encontrada.' });
    }

    withTransaction(() => {
      deleteMovementsFor('yield', id);
      if (row.transaction_id !== null) {
        db.prepare('DELETE FROM transactions WHERE id = ?').run(row.transaction_id);
      }
      db.prepare('DELETE FROM asset_yields WHERE id = ?').run(id);
    });

    res.json({ success: true, message: 'Renta eliminada (y su ingreso asociado, si existía).' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===================== 5.7 Portfolio Summary =====================

// GET /api/investments/summary?base=USD&rate_type=ccl
router.get('/summary', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const rate = getLatestRate(rateType);
    const usdtRate = getUsdtUsdRate();

    const positions = loadPositions({ includeClosed: true });

    // Yields by currency:
    const yieldsByCurrency = { ARS: 0, USD: 0, USDT: 0 };
    const yieldRows = db.prepare(`
      SELECT currency, COALESCE(SUM(gross_amount - withholding_tax), 0) AS total
      FROM asset_yields
      GROUP BY currency
    `).all();
    for (const yr of yieldRows) {
      if (yieldsByCurrency[yr.currency] !== undefined) {
        yieldsByCurrency[yr.currency] = yr.total;
      }
    }

    const byCurrency = {
      ARS: { cost_basis: 0, value: 0, unrealized_pnl: 0, realized_pnl: 0, yields_net: roundMoney(yieldsByCurrency.ARS, 'ARS') },
      USD: { cost_basis: 0, value: 0, unrealized_pnl: 0, realized_pnl: 0, yields_net: roundMoney(yieldsByCurrency.USD, 'USD') },
      USDT: { cost_basis: 0, value: 0, unrealized_pnl: 0, realized_pnl: 0, yields_net: roundMoney(yieldsByCurrency.USDT, 'USDT') }
    };

    let openPositionsCount = 0;
    let positionsValuedAtCostCount = 0;

    for (const p of positions) {
      if (byCurrency[p.currency]) {
        byCurrency[p.currency].realized_pnl += p.realized_pnl;
        if (!p.is_closed) {
          openPositionsCount++;
          byCurrency[p.currency].cost_basis += p.cost_basis;
          byCurrency[p.currency].value += p.value;
          if (p.valued_at_cost) {
            positionsValuedAtCostCount++;
          }
        }
      }
    }

    for (const c of ['ARS', 'USD', 'USDT']) {
      byCurrency[c].unrealized_pnl = byCurrency[c].value - byCurrency[c].cost_basis;
      byCurrency[c].cost_basis = roundMoney(byCurrency[c].cost_basis, c);
      byCurrency[c].value = roundMoney(byCurrency[c].value, c);
      byCurrency[c].unrealized_pnl = roundMoney(byCurrency[c].unrealized_pnl, c);
      byCurrency[c].realized_pnl = roundMoney(byCurrency[c].realized_pnl, c);
    }

    // Portfolio accounts: include_in_portfolio = 1
    const portfolioAccounts = db.prepare('SELECT id FROM accounts WHERE include_in_portfolio = 1').all();
    const portfolioAccountIds = new Set(portfolioAccounts.map((a) => a.id));
    const allBalances = getAllBalances();

    const portfolioLiquidity = { ARS: 0, USD: 0, USDT: 0 };
    for (const accId of portfolioAccountIds) {
      const b = allBalances[accId] || { ARS: 0, USD: 0, USDT: 0 };
      portfolioLiquidity.ARS += b.ARS;
      portfolioLiquidity.USD += b.USD;
      portfolioLiquidity.USDT += b.USDT;
    }
    portfolioLiquidity.ARS = roundMoney(portfolioLiquidity.ARS, 'ARS');
    portfolioLiquidity.USD = roundMoney(portfolioLiquidity.USD, 'USD');
    portfolioLiquidity.USDT = roundMoney(portfolioLiquidity.USDT, 'USDT');

    const portfolioValue = { ARS: 0, USD: 0, USDT: 0 };
    for (const p of positions) {
      if (!p.is_closed && p.include_in_portfolio && portfolioValue[p.currency] !== undefined) {
        portfolioValue[p.currency] += p.value;
      }
    }
    portfolioValue.ARS = roundMoney(portfolioValue.ARS, 'ARS');
    portfolioValue.USD = roundMoney(portfolioValue.USD, 'USD');
    portfolioValue.USDT = roundMoney(portfolioValue.USDT, 'USDT');

    const rawNetContrib = getNetContributions();
    const netContributions = {
      ARS: roundMoney(rawNetContrib.ARS, 'ARS'),
      USD: roundMoney(rawNetContrib.USD, 'USD'),
      USDT: roundMoney(rawNetContrib.USDT, 'USDT')
    };

    const portfolio = {
      liquidity: portfolioLiquidity,
      value: portfolioValue,
      net_contributions: netContributions
    };

    // Consolidated:
    // Helper to sum converted values in base currency.
    // If any amount !== 0 cannot be converted (toBase returns null), returns null.
    const sumToBase = (amountsByCurrency) => {
      let sum = 0;
      for (const cur of ['ARS', 'USD', 'USDT']) {
        const amt = amountsByCurrency[cur] || 0;
        if (amt !== 0) {
          const converted = toBase(amt, cur, base, rate?.ars_per_usd, usdtRate);
          if (converted === null) return null;
          sum += converted;
        }
      }
      return sum;
    };

    const consCostBasis = sumToBase({ ARS: byCurrency.ARS.cost_basis, USD: byCurrency.USD.cost_basis, USDT: byCurrency.USDT.cost_basis });
    const consValue = sumToBase({ ARS: byCurrency.ARS.value, USD: byCurrency.USD.value, USDT: byCurrency.USDT.value });
    const consUnrealized = sumToBase({ ARS: byCurrency.ARS.unrealized_pnl, USD: byCurrency.USD.unrealized_pnl, USDT: byCurrency.USDT.unrealized_pnl });
    const consRealized = sumToBase({ ARS: byCurrency.ARS.realized_pnl, USD: byCurrency.USD.realized_pnl, USDT: byCurrency.USDT.realized_pnl });
    const consYieldsNet = sumToBase({ ARS: byCurrency.ARS.yields_net, USD: byCurrency.USD.yields_net, USDT: byCurrency.USDT.yields_net });
    const consPortLiquidity = sumToBase(portfolioLiquidity);
    const consPortValue = sumToBase(portfolioValue);
    const consNetContrib = sumToBase(netContributions);

    let consolidated = null;
    if (
      consCostBasis !== null &&
      consValue !== null &&
      consUnrealized !== null &&
      consRealized !== null &&
      consYieldsNet !== null &&
      consPortLiquidity !== null &&
      consPortValue !== null &&
      consNetContrib !== null
    ) {
      const totalResult = consPortLiquidity + consPortValue - consNetContrib;
      const totalResultPct = consNetContrib > 0 ? (totalResult / consNetContrib) * 100 : null;

      consolidated = {
        cost_basis: roundMoney(consCostBasis, base),
        value: roundMoney(consValue, base),
        unrealized_pnl: roundMoney(consUnrealized, base),
        realized_pnl: roundMoney(consRealized, base),
        yields_net: roundMoney(consYieldsNet, base),
        portfolio_liquidity: roundMoney(consPortLiquidity, base),
        portfolio_value: roundMoney(consPortValue, base),
        net_contributions: roundMoney(consNetContrib, base),
        total_result: roundMoney(totalResult, base),
        total_result_pct: round2(totalResultPct)
      };
    }

    const warnings = [];
    if (!rate) {
      warnings.push(`No hay cotización ${rateType.toUpperCase()} cargada. Cargala para ver el consolidado.`);
    }
    if (positionsValuedAtCostCount > 0) {
      warnings.push(`${positionsValuedAtCostCount} posición(es) sin cotización se valúan al costo.`);
    }

    res.json({
      success: true,
      data: {
        base,
        rate_type: rateType,
        rate: rate ? { id: rate.id, date: rate.date, rate_type: rate.rate_type, ars_per_usd: rate.ars_per_usd, source: rate.source } : null,
        usdt_usd_rate: usdtRate,
        by_currency: byCurrency,
        portfolio,
        consolidated,
        open_positions: openPositionsCount,
        positions_valued_at_cost: positionsValuedAtCostCount
      },
      warnings
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

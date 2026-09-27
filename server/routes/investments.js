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
    if (hasTrades || hasYields) {
      return res.status(409).json({ success: false, error: 'El activo tiene operaciones. Desactivalo en lugar de borrarlo.' });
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

export default router;

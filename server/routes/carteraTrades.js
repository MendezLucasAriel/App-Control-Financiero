import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { isValidQuantity, normalizeQty, roundMoney, toNumber } from '../utils/decimal.js';
import { CURRENCIES, todayISO, isValidDate, parseMoney, cleanText } from '../utils/validation.js';
import { insertMovement, deleteMovementsFor, negativeBalanceWarnings } from '../utils/ledger.js';
import { getActiveAccount, resolveRateType } from '../services/accountQueries.js';
import { toBase } from '../services/fx.js';
import { tradeCashAmount, replayPositions } from '../services/positions.js';
import {
  resolveDateRange,
  loadBrokerExternalMovements,
  computeExternalCapitalFlows
} from '../services/carteraCapital.js';
import { buildPortfolioContext } from './carteraPortfolio.js';
import {
  legacyTradesExist,
  getCarteraTrade,
  getCarteraPositionTrades,
  listCarteraTrades,
  loadCarteraPositions
} from '../services/carteraQueries.js';

const router = Router();

const LEGACY_TRADES_ERROR = 'Hay operaciones en el módulo viejo de inversiones. Avisá antes de seguir: Cartera no puede registrar operaciones mientras existan.';

// Validates a trade payload for POST and PUT (merging with existing for PUT).
function parseCarteraTrade(body, existing = null) {
  if (legacyTradesExist()) {
    return { status: 409, error: LEGACY_TRADES_ERROR };
  }

  let listing;
  if (!existing) {
    const listingId = Number(body?.listing_id);
    if (!body?.listing_id || Number.isNaN(listingId)) {
      return { status: 404, error: 'La cotización no existe.' };
    }
    listing = db.prepare('SELECT id, currency, ticker, default_account_id FROM cartera_listings WHERE id = ?').get(listingId);
    if (!listing) {
      return { status: 404, error: 'La cotización no existe.' };
    }
  } else {
    listing = {
      id: existing.listing_id,
      currency: existing.currency,
      ticker: existing.ticker
    };
  }

  if (!CURRENCIES.includes(listing.currency)) {
    return { status: 400, error: 'Solo se pueden registrar operaciones en ARS, USD o USDT.' };
  }

  let account;
  if (!existing) {
    const accountId = Number(body?.account_id);
    if (!body?.account_id || Number.isNaN(accountId)) {
      return { status: 400, error: 'Elegí una cuenta activa de tipo Broker o Exchange.' };
    }
    account = getActiveAccount(accountId);
    if (!account || !['broker', 'exchange'].includes(account.type)) {
      return { status: 400, error: 'Elegí una cuenta activa de tipo Broker o Exchange.' };
    }
  } else {
    account = getActiveAccount(existing.account_id) || { id: existing.account_id, name: existing.account_name };
  }

  const rawTradeType = body?.trade_type !== undefined ? body.trade_type : existing.trade_type;
  if (rawTradeType !== 'buy' && rawTradeType !== 'sell') {
    return { status: 400, error: 'Tipo de operación inválido.' };
  }

  const rawQuantity = body?.quantity !== undefined ? body.quantity : existing.quantity;
  if (typeof rawQuantity !== 'string' || !isValidQuantity(rawQuantity)) {
    return { status: 400, error: 'Cantidad inválida (número positivo, hasta 12 decimales, como texto).' };
  }
  const quantity = normalizeQty(rawQuantity);

  const rawPrice = body?.price !== undefined ? body.price : existing.price;
  const price = parseMoney(rawPrice);
  if (price === null || price <= 0) {
    return { status: 400, error: 'El precio tiene que ser mayor a cero.' };
  }

  const rawFee = parseMoney(body?.fee !== undefined ? body.fee : (existing?.fee ?? 0), { allowZero: true });
  if (rawFee === null || rawFee < 0) {
    return { status: 400, error: 'La comisión no puede ser negativa.' };
  }
  const fee = roundMoney(rawFee, listing.currency);

  const rawDate = body?.date !== undefined ? body.date : existing.date;
  if (!isValidDate(rawDate)) {
    return { status: 400, error: 'Fecha inválida.' };
  }
  if (rawDate > todayISO()) {
    return { status: 400, error: 'La fecha no puede ser futura.' };
  }

  const rawTime = body?.time !== undefined ? body.time : existing.time;
  let time = null;
  if (rawTime !== undefined && rawTime !== null && String(rawTime).trim() !== '') {
    const t = String(rawTime).trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(t)) {
      return { status: 400, error: 'Hora inválida (HH:MM).' };
    }
    time = t;
  }

  const rawNotes = body?.notes !== undefined ? body.notes : existing.notes;
  const notes = cleanText(rawNotes, 500);

  return {
    value: {
      listing_id: listing.id,
      account_id: account.id,
      trade_type: rawTradeType,
      quantity,
      price,
      fee,
      date: rawDate,
      time,
      notes,
      listing,
      account
    }
  };
}

// -------------------------------------------------------------
// Rutas de Posiciones y Operaciones
// -------------------------------------------------------------

// GET /positions - Replayed positions per (listing, account)
router.get('/positions', (req, res) => {
  try {
    const { account_id, include_closed } = req.query;
    const includeClosed = include_closed === '1' || include_closed === 'true';
    const data = loadCarteraPositions({
      accountId: account_id ? Number(account_id) : null,
      includeClosed
    });
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /trades - Filtered trades with cash impact and realized PnL
router.get('/trades', (req, res) => {
  try {
    const { listing_id, account_id, asset_id } = req.query;
    const data = listCarteraTrades({
      listingId: listing_id ? Number(listing_id) : null,
      accountId: account_id ? Number(account_id) : null,
      assetId: asset_id ? Number(asset_id) : null
    });
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /trades - Create a new trade with validation and ledger impact
router.post('/trades', (req, res) => {
  try {
    const parsed = parseCarteraTrade(req.body);
    if (parsed.error) {
      return res.status(parsed.status).json({ success: false, error: parsed.error });
    }

    const {
      listing_id,
      account_id,
      trade_type,
      quantity,
      price,
      fee,
      date,
      time,
      notes,
      listing,
      account
    } = parsed.value;

    let tradeId;
    withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO cartera_trades (listing_id, account_id, trade_type, quantity, price, fee, date, time, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(listing_id, account_id, trade_type, quantity, price, fee, date, time, notes);
      tradeId = Number(info.lastInsertRowid);

      if (listing.default_account_id && Number(listing.default_account_id) !== Number(account_id)) {
        db.prepare('UPDATE cartera_listings SET default_account_id = NULL WHERE id = ?').run(listing_id);
      }

      replayPositions(getCarteraPositionTrades(listing_id, account_id));

      const cashAmount = toNumber(tradeCashAmount({ trade_type, quantity, price, fee }));
      const movementKind = trade_type === 'buy' ? 'trade_buy' : 'trade_sell';
      const movementNotes = `${trade_type === 'buy' ? 'Compra' : 'Venta'} ${quantity} ${listing.ticker}`;

      insertMovement({
        account_id,
        currency: listing.currency,
        amount: cashAmount,
        kind: movementKind,
        ref_type: 'trade',
        ref_id: tradeId,
        date,
        notes: movementNotes
      });
    });

    const warnings = trade_type === 'buy' ? negativeBalanceWarnings(account, [listing.currency]) : [];
    const trades = listCarteraTrades({ listingId: listing_id, accountId: account_id });
    const trade = trades.find((t) => t.id === tradeId) || null;

    return res.status(201).json({ success: true, data: trade, warnings });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_QUANTITY') {
      return res.status(400).json({
        success: false,
        error: `Tenencia insuficiente: el ${err.date} se venden ${err.requested} pero había ${err.available}.`
      });
    }
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /trades/summary - Real KPIs for Operations (net contributions, realized PnL, capital origin, fees & activity)
// Defined BEFORE /trades/:id to respect literal route precedence.
router.get('/trades/summary', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const range = resolveDateRange(
      req.query.range || 'Todo',
      todayISO(),
      req.query.from || null,
      req.query.to || null
    );

    const accountId = req.query.account_id ? Number(req.query.account_id) : null;
    const assetId = req.query.asset_id ? Number(req.query.asset_id) : null;
    const tradeTypeFilter = req.query.trade_type === 'buy' || req.query.trade_type === 'sell' ? req.query.trade_type : null;
    const sourceFilter = req.query.source ? String(req.query.source).trim().toLowerCase() : null;
    const qFilter = req.query.q ? String(req.query.q).trim().toLowerCase() : null;

    const { result: portfolio, arsPerUsd, usdtRate } = buildPortfolioContext(base, rateType);
    const conv = (amount, currency) => toBase(amount, currency, base, arsPerUsd, usdtRate);

    const allTrades = listCarteraTrades({ accountId, assetId });
    const filteredTrades = allTrades.filter((t) => {
      if (range.from && t.date < range.from) return false;
      if (range.to && t.date > range.to) return false;
      if (tradeTypeFilter && t.trade_type !== tradeTypeFilter) return false;
      if (sourceFilter) {
        const tSource = (t.source || 'manual').toLowerCase();
        if (sourceFilter === 'ibkr' && !tSource.includes('ibkr')) return false;
        if (sourceFilter === 'manual' && tSource !== 'manual') return false;
        if (sourceFilter !== 'ibkr' && sourceFilter !== 'manual' && tSource !== sourceFilter) return false;
      }
      if (qFilter) {
        const hay = `${t.ticker || ''} ${t.asset_name || ''} ${t.account_name || ''} ${t.notes || ''}`.toLowerCase();
        if (!hay.includes(qFilter)) return false;
      }
      return true;
    });

    let buyCount = 0;
    let sellCount = 0;
    let winningSells = 0;
    let losingSells = 0;
    let realizedPnlRangeBase = 0;
    let realizedMissingRate = false;
    let totalFeesBase = 0;
    let feesMissingRate = false;

    for (const t of filteredTrades) {
      if (t.trade_type === 'buy') {
        buyCount += 1;
      } else if (t.trade_type === 'sell') {
        sellCount += 1;
        const rp = Number(t.realized_pnl || 0);
        if (rp > 0) winningSells += 1;
        else if (rp < 0) losingSells += 1;
        if (rp !== 0) {
          const rpBase = conv(rp, t.currency);
          if (rpBase === null) realizedMissingRate = true;
          else realizedPnlRangeBase += rpBase;
        }
      }
      const feeVal = Number(t.fee || 0);
      if (feeVal > 0) {
        const feeBase = conv(feeVal, t.currency);
        if (feeBase === null) feesMissingRate = true;
        else totalFeesBase += feeBase;
      }
    }

    const capitalOrigin = portfolio.summary.capital_origin;
    let netContributionsRangeBase = capitalOrigin.net_contributions_base;
    let rangeHasExternalFlows = capitalOrigin.has_external_flows;

    if (range.from || accountId) {
      const { brokerAccountIds, movements } = loadBrokerExternalMovements({
        fromDate: range.from,
        toDate: range.to,
        accountId
      });
      const rangeFlows = computeExternalCapitalFlows({
        movements,
        brokerAccountIds,
        thirdPartyCostBase: 0,
        base,
        arsPerUsd,
        usdtRate
      });
      rangeHasExternalFlows = rangeFlows.has_external_flows;
      netContributionsRangeBase = rangeFlows.has_external_flows ? rangeFlows.net_contributions_base : 0;
    }

    return res.json({
      success: true,
      data: {
        base,
        range,
        net_contributions_base: capitalOrigin.net_contributions_base,
        net_contributions_range_base: netContributionsRangeBase,
        range_has_external_flows: rangeHasExternalFlows,
        realized_pnl_range_base: realizedMissingRate ? null : realizedPnlRangeBase,
        realized_pnl_total_base: portfolio.summary.realized_pnl_total,
        capital_origin: capitalOrigin,
        activity: {
          total_trades: filteredTrades.length,
          buy_count: buyCount,
          sell_count: sellCount,
          winning_sells: winningSells,
          losing_sells: losingSells,
          win_rate_pct: sellCount > 0 ? (winningSells / sellCount) * 100 : null,
          total_fees_base: feesMissingRate ? null : totalFeesBase
        }
      },
      warnings: portfolio.warnings
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /trades/bulk-delete - Atomic deletion of multiple trades with ledger reversal and position replay
// Defined BEFORE /trades/:id to respect literal route precedence.
router.post('/trades/bulk-delete', (req, res) => {
  try {
    if (legacyTradesExist()) {
      return res.status(409).json({ success: false, error: LEGACY_TRADES_ERROR });
    }

    const rawIds = req.body?.trade_ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Seleccioná al menos una operación para eliminar.' });
    }

    const ids = [...new Set(rawIds.map((v) => Number(v)))];
    if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
      return res.status(400).json({ success: false, error: 'Lista de IDs de operaciones inválida.' });
    }

    let deletedIds = [];
    withTransaction(() => {
      const placeholders = ids.map(() => '?').join(', ');
      const existingRows = db.prepare(`
        SELECT id, listing_id, account_id
        FROM cartera_trades
        WHERE id IN (${placeholders})
      `).all(...ids);

      const affectedPairs = new Map();
      for (const row of existingRows) {
        db.prepare('DELETE FROM cartera_trades WHERE id = ?').run(row.id);
        deleteMovementsFor('trade', row.id);
        deletedIds.push(row.id);
        affectedPairs.set(`${row.listing_id}:${row.account_id}`, {
          listing_id: row.listing_id,
          account_id: row.account_id
        });
      }

      for (const pair of affectedPairs.values()) {
        replayPositions(getCarteraPositionTrades(pair.listing_id, pair.account_id));
      }
    });

    return res.json({
      success: true,
      data: {
        deleted_ids: deletedIds,
        deleted_count: deletedIds.length
      }
    });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_QUANTITY') {
      return res.status(400).json({
        success: false,
        error: 'No se pueden borrar las operaciones seleccionadas: dejarían ventas posteriores sin tenencia suficiente.'
      });
    }
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /trades/:id - Update an existing trade
router.put('/trades/:id', (req, res) => {
  try {
    if (legacyTradesExist()) {
      return res.status(409).json({ success: false, error: LEGACY_TRADES_ERROR });
    }

    const tradeId = Number(req.params.id);
    const existing = getCarteraTrade(tradeId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Operación no encontrada.' });
    }

    if (
      (req.body?.listing_id !== undefined && Number(req.body.listing_id) !== existing.listing_id) ||
      (req.body?.account_id !== undefined && Number(req.body.account_id) !== existing.account_id)
    ) {
      return res.status(400).json({
        success: false,
        error: 'Para cambiar el activo o la cuenta, borrá la operación y cargala de nuevo.'
      });
    }

    const parsed = parseCarteraTrade(req.body, existing);
    if (parsed.error) {
      return res.status(parsed.status).json({ success: false, error: parsed.error });
    }

    const {
      trade_type,
      quantity,
      price,
      fee,
      date,
      time,
      notes,
      listing,
      account
    } = parsed.value;

    withTransaction(() => {
      db.prepare(`
        UPDATE cartera_trades
        SET trade_type = ?, quantity = ?, price = ?, fee = ?, date = ?, time = ?, notes = ?
        WHERE id = ?
      `).run(trade_type, quantity, price, fee, date, time, notes, tradeId);

      replayPositions(getCarteraPositionTrades(existing.listing_id, existing.account_id));

      deleteMovementsFor('trade', tradeId);

      const cashAmount = toNumber(tradeCashAmount({ trade_type, quantity, price, fee }));
      const movementKind = trade_type === 'buy' ? 'trade_buy' : 'trade_sell';
      const movementNotes = `${trade_type === 'buy' ? 'Compra' : 'Venta'} ${quantity} ${listing.ticker}`;

      insertMovement({
        account_id: existing.account_id,
        currency: listing.currency,
        amount: cashAmount,
        kind: movementKind,
        ref_type: 'trade',
        ref_id: tradeId,
        date,
        notes: movementNotes
      });
    });

    const warnings = trade_type === 'buy' ? negativeBalanceWarnings(account, [listing.currency]) : [];
    const trades = listCarteraTrades({ listingId: existing.listing_id, accountId: existing.account_id });
    const trade = trades.find((t) => t.id === tradeId) || null;

    return res.json({ success: true, data: trade, warnings });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_QUANTITY') {
      return res.status(400).json({
        success: false,
        error: `Tenencia insuficiente: el ${err.date} se venden ${err.requested} pero había ${err.available}.`
      });
    }
    return res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /trades/:id - Remove a trade if remaining positions are valid
router.delete('/trades/:id', (req, res) => {
  try {
    if (legacyTradesExist()) {
      return res.status(409).json({ success: false, error: LEGACY_TRADES_ERROR });
    }

    const tradeId = Number(req.params.id);
    const existing = getCarteraTrade(tradeId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Operación no encontrada.' });
    }

    withTransaction(() => {
      db.prepare('DELETE FROM cartera_trades WHERE id = ?').run(tradeId);
      deleteMovementsFor('trade', tradeId);
      replayPositions(getCarteraPositionTrades(existing.listing_id, existing.account_id));
    });

    return res.json({ success: true, data: { id: tradeId } });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_QUANTITY') {
      return res.status(400).json({
        success: false,
        error: 'No se puede borrar: dejaría ventas posteriores sin tenencia.'
      });
    }
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

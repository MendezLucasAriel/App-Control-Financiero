import express from 'express';
import { db } from '../db.js';
import { CURRENCIES, isValidDate, parseBoolInt, parseMoney, todayISO } from '../utils/validation.js';
import { roundMoney } from '../utils/decimal.js';
import { hasAlphaVantageKey } from '../services/marketData/alphavantage.js';
import { refreshPrices, startFundamentalsRotation, getRefreshStatus } from '../services/carteraRefresh.js';

const router = express.Router();

// POST /api/cartera/market/refresh
router.post('/refresh', async (req, res) => {
  try {
    const force = parseBoolInt(req.body?.force, 0) === 1;
    const fundamentals = parseBoolInt(req.body?.fundamentals, 1) === 1;

    const { summary: prices, warnings } = await refreshPrices({ force });
    let fundamentalsStarted = false;

    if (fundamentals) {
      if (!hasAlphaVantageKey()) {
        warnings.push('No hay clave de Alpha Vantage configurada (ALPHAVANTAGE_API_KEY en .env): no se actualizan fundamentales.');
      } else {
        fundamentalsStarted = startFundamentalsRotation();
      }
    }

    res.json({
      success: true,
      data: {
        prices,
        fundamentals_started: fundamentalsStarted,
        status: getRefreshStatus()
      },
      warnings
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/cartera/market/refresh/status
router.get('/refresh/status', (req, res) => {
  try {
    res.json({ success: true, data: getRefreshStatus() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/cartera/market/listings/:id/price
router.put('/listings/:id/price', (req, res) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(404).json({ success: false, error: 'Cotización no encontrada.' });
    }
    const listing = db.prepare('SELECT id, currency FROM cartera_listings WHERE id = ?').get(listingId);
    if (!listing) {
      return res.status(404).json({ success: false, error: 'Cotización no encontrada.' });
    }

    const parsedPrice = parseMoney(req.body?.price);
    if (parsedPrice === null || parsedPrice <= 0) {
      return res.status(400).json({ success: false, error: 'El precio tiene que ser mayor a cero.' });
    }

    const today = todayISO();
    const asOf = req.body?.date !== undefined && req.body?.date !== null && String(req.body.date).trim() !== ''
      ? String(req.body.date).trim()
      : today;

    if (!isValidDate(asOf)) {
      return res.status(400).json({ success: false, error: 'Fecha inválida.' });
    }
    if (asOf > today) {
      return res.status(400).json({ success: false, error: 'La fecha del precio no puede ser futura.' });
    }

    const finalPrice = CURRENCIES.includes(listing.currency)
      ? roundMoney(parsedPrice, listing.currency)
      : parsedPrice;

    db.prepare(`
      INSERT INTO cartera_prices (listing_id, source, price, currency, as_of, fetched_at)
      VALUES (?, 'manual', ?, ?, ?, datetime('now'))
      ON CONFLICT(listing_id, source) DO UPDATE SET
        price = excluded.price, currency = excluded.currency, as_of = excluded.as_of, fetched_at = excluded.fetched_at
    `).run(listingId, finalPrice, listing.currency, asOf);

    res.json({
      success: true,
      data: {
        listing_id: listingId,
        source: 'manual',
        price: finalPrice,
        currency: listing.currency,
        as_of: asOf
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/cartera/market/listings/:id/price
router.delete('/listings/:id/price', (req, res) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(404).json({ success: false, error: 'No había precio manual para esta cotización.' });
    }
    const info = db.prepare("DELETE FROM cartera_prices WHERE listing_id = ? AND source = 'manual'").run(listingId);
    if (info.changes === 0) {
      return res.status(404).json({ success: false, error: 'No había precio manual para esta cotización.' });
    }
    res.json({ success: true, data: { listing_id: listingId } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

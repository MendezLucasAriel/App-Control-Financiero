import express from 'express';
import { db, isTestRuntime } from '../db.js';
import { CURRENCIES, isValidDate, parseBoolInt, parseMoney, todayISO } from '../utils/validation.js';
import { roundMoney } from '../utils/decimal.js';
import { hasAlphaVantageKey } from '../services/marketData/alphavantage.js';
import { refreshPrices, startFundamentalsRotation, getRefreshStatus, backfillYahooAssetProfiles } from '../services/carteraRefresh.js';
import { getYahooAssetProfile } from '../services/marketData/yahooFinance.js';
import { enqueueStatements, enqueueDeepDive, processQueue, getQueueStatus } from '../services/carteraQueue.js';
import { getMarketDb } from '../marketDb.js';
import { overviewToSnapshot, statementsToMetrics, STATEMENTS_COLUMNS } from '../services/carteraFundamentals.js';

function getQueueDb() {
  const mdb = getMarketDb();
  try {
    mdb.exec('PRAGMA busy_timeout = 5000;');
  } catch {}
  return mdb;
}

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

// GET /api/cartera/market/queue/status
router.get('/queue/status', (req, res) => {
  try {
    const queueStatus = getQueueStatus();
    res.json({ success: true, data: queueStatus });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/cartera/market/queue/retry
router.post('/queue/retry', (req, res) => {
  try {
    if (!isTestRuntime()) {
      processQueue().catch((err) => {
        console.error('[carteraMarket] Error processing queue on retry:', err?.message || err);
      });
    }
    res.json({
      success: true,
      data: {
        message: 'Procesamiento de cola iniciado.',
        queueStatus: getQueueStatus()
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/cartera/market/assets/:id/deep-dive
router.post('/assets/:id/deep-dive', async (req, res) => {
  try {
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    const asset = db.prepare('SELECT id, description FROM cartera_assets WHERE id = ?').get(assetId);
    if (!asset) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    const listing = db.prepare('SELECT ticker FROM cartera_listings WHERE asset_id = ? ORDER BY id ASC LIMIT 1').get(assetId);
    const ticker = listing?.ticker;

    if (!ticker) {
      return res.status(400).json({ success: false, error: 'El activo no tiene un ticker asociado.' });
    }

    let profile = null;
    try {
      profile = await getYahooAssetProfile(ticker);
    } catch (err) {
      console.error('[carteraMarket] Error en getYahooAssetProfile para', ticker, err?.message);
      profile = null;
    }

    let descriptionUpdated = false;
    const yahooDesc = profile?.description && typeof profile.description === 'string' && profile.description.trim()
      ? profile.description.trim()
      : null;

    if (yahooDesc) {
      db.prepare(`
        UPDATE cartera_assets
        SET description_yahoo = ?,
            description = COALESCE(description, ?),
            updated_at = datetime('now')
        WHERE id = ?
      `).run(yahooDesc, yahooDesc, assetId);
      descriptionUpdated = true;
    }

    if (profile?.sector || profile?.industry) {
      const sectorVal = profile?.sector && typeof profile.sector === 'string' && profile.sector.trim() ? profile.sector.trim() : null;
      const industryVal = profile?.industry && typeof profile.industry === 'string' && profile.industry.trim() ? profile.industry.trim() : null;
      db.prepare("UPDATE cartera_assets SET sector = COALESCE(sector, ?), industry = COALESCE(industry, ?), updated_at = datetime('now') WHERE id = ?")
        .run(sectorVal, industryVal, assetId);
    }

    // Sync Alpha Vantage qualitative description if present in cartera_fundamentals
    db.prepare(`
      UPDATE cartera_assets
      SET description_alphavantage = COALESCE(description_alphavantage, (
        SELECT description FROM cartera_fundamentals
        WHERE asset_id = ? AND kind = 'overview' AND source = 'alphavantage' AND description IS NOT NULL
        ORDER BY fetched_at DESC, id DESC LIMIT 1
      )),
      updated_at = datetime('now')
      WHERE id = ?
        AND EXISTS (
          SELECT 1 FROM cartera_fundamentals
          WHERE asset_id = ? AND kind = 'overview' AND source = 'alphavantage' AND description IS NOT NULL
        )
    `).run(assetId, assetId, assetId);

    // If description_alphavantage is still null, sync from raw_api_responses if available
    const checkRow = db.prepare('SELECT description_alphavantage FROM cartera_assets WHERE id = ?').get(assetId);
    if (!checkRow?.description_alphavantage) {
      try {
        const marketDb = getQueueDb();
        const rawOv = marketDb.prepare(`
          SELECT payload_json FROM raw_api_responses
          WHERE provider = 'alphavantage' AND symbol = ? AND endpoint = 'OVERVIEW'
          ORDER BY id DESC LIMIT 1
        `).get(ticker);
        if (rawOv?.payload_json) {
          const parsed = JSON.parse(rawOv.payload_json);
          const snap = overviewToSnapshot(parsed);
          if (snap?.description) {
            db.prepare(`
              UPDATE cartera_assets
              SET description_alphavantage = ?,
                  description = COALESCE(description, ?),
                  updated_at = datetime('now')
              WHERE id = ?
            `).run(snap.description.slice(0, 4000), snap.description.slice(0, 2000), assetId);
            descriptionUpdated = true;
          }
        }
      } catch (err) {
        console.error('[carteraMarket] Error sincronizando raw OVERVIEW:', err?.message);
      }
    }

    const queueRes = enqueueDeepDive(ticker, 10);

    if (queueRes.enqueued === 0) {
      // Recalculate DCF valuation if not already in cartera_fundamentals
      const existingStatements = db.prepare(`
        SELECT id FROM cartera_fundamentals
        WHERE asset_id = ? AND kind = 'statements'
        ORDER BY fetched_at DESC LIMIT 1
      `).get(assetId);

      if (!existingStatements) {
        try {
          const marketDb = getQueueDb();
          const rows = marketDb.prepare(`
            SELECT endpoint, payload_json FROM raw_api_responses
            WHERE provider = 'alphavantage' AND symbol = ?
              AND endpoint IN ('INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW')
            ORDER BY id DESC
          `).all(ticker);

          const byEndpoint = {};
          for (const r of rows) {
            if (!byEndpoint[r.endpoint]) {
              try {
                byEndpoint[r.endpoint] = JSON.parse(r.payload_json);
              } catch {}
            }
          }

          if (byEndpoint.INCOME_STATEMENT && byEndpoint.BALANCE_SHEET && byEndpoint.CASH_FLOW) {
            const metrics = statementsToMetrics(
              byEndpoint.INCOME_STATEMENT,
              byEndpoint.BALANCE_SHEET,
              byEndpoint.CASH_FLOW
            );
            const values = STATEMENTS_COLUMNS.map((c) => (metrics ? metrics[c] : null));
            db.prepare(`
              INSERT INTO cartera_fundamentals (asset_id, kind, source, ${STATEMENTS_COLUMNS.join(', ')})
              VALUES (?, 'statements', 'alphavantage', ${STATEMENTS_COLUMNS.map(() => '?').join(', ')})
            `).run(assetId, ...values);
          }
        } catch (err) {
          console.error('[carteraMarket] Error recalculando statements desde cache:', err?.message);
        }
      }

      return res.json({
        success: true,
        data: {
          assetId,
          cached: true,
          enqueued: 0,
          descriptionUpdated: Boolean(descriptionUpdated || profile?.description),
          message: 'Datos actualizados con la información reciente (últimos 7 días) sin consumir consultas adicionales.',
          queueStatus: getQueueStatus()
        }
      });
    }

    if (!isTestRuntime()) {
      processQueue().catch((err) => {
        console.error('[carteraMarket] Error processing queue:', err?.message || err);
      });
    }

    res.json({
      success: true,
      data: {
        assetId,
        cached: false,
        enqueued: queueRes.enqueued,
        descriptionUpdated: Boolean(descriptionUpdated || profile?.description),
        queueStatus: getQueueStatus()
      }
    });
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

// POST /api/cartera/market/backfill-profiles
router.post('/backfill-profiles', async (req, res) => {
  try {
    const updatedCount = await backfillYahooAssetProfiles();
    res.json({
      success: true,
      data: {
        updatedCount,
        message: updatedCount > 0
          ? `Se actualizaron las descripciones de Yahoo Finance para ${updatedCount} activo(s).`
          : 'Todos los activos activos ya cuentan con descripción de Yahoo Finance.'
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

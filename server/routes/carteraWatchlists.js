import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { cleanText } from '../utils/validation.js';
import { listCarteraAssets, getWatchlist } from '../services/carteraQueries.js';

const router = Router();

// GET / - Listado de watchlists con conteo de activos
router.get('/', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT w.id, w.name, COUNT(i.asset_id) AS item_count
      FROM cartera_watchlists w
      LEFT JOIN cartera_watchlist_items i ON i.watchlist_id = w.id
      GROUP BY w.id, w.name
      ORDER BY w.name COLLATE NOCASE ASC
    `).all();

    return res.json({ success: true, data: rows });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST / - Crear watchlist
router.post('/', (req, res) => {
  try {
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!rawName || rawName.length > 40) {
      return res.status(400).json({ success: false, error: 'El nombre es obligatorio y debe tener hasta 40 caracteres.' });
    }

    const existing = db.prepare('SELECT id FROM cartera_watchlists WHERE name = ? COLLATE NOCASE').get(rawName);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Ya existe una watchlist con ese nombre.' });
    }

    const info = db.prepare('INSERT INTO cartera_watchlists (name) VALUES (?)').run(rawName);
    const id = Number(info.lastInsertRowid);

    return res.status(201).json({ success: true, data: { id, name: rawName, item_count: 0 } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /items - Activos en watchlists (?watchlist_id=<id> opcional)
// Definir antes de /:id para respetar la precedencia de rutas literales
router.get('/items', (req, res) => {
  try {
    let watchlistId = 'any';
    if (req.query.watchlist_id !== undefined && req.query.watchlist_id !== '') {
      const parsedId = Number(req.query.watchlist_id);
      if (!Number.isInteger(parsedId) || !getWatchlist(parsedId)) {
        return res.status(404).json({ success: false, error: 'Watchlist no encontrada.' });
      }
      watchlistId = parsedId;
    }

    const data = listCarteraAssets({ watchlistId, includeInactive: true });
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /:id - Editar nombre de watchlist
router.put('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const wl = getWatchlist(id);
    if (!wl) {
      return res.status(404).json({ success: false, error: 'Watchlist no encontrada.' });
    }

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!rawName || rawName.length > 40) {
      return res.status(400).json({ success: false, error: 'El nombre es obligatorio y debe tener hasta 40 caracteres.' });
    }

    const clash = db.prepare('SELECT id FROM cartera_watchlists WHERE name = ? COLLATE NOCASE AND id != ?').get(rawName, id);
    if (clash) {
      return res.status(409).json({ success: false, error: 'Ya existe una watchlist con ese nombre.' });
    }

    db.prepare('UPDATE cartera_watchlists SET name = ? WHERE id = ?').run(rawName, id);

    return res.json({ success: true, data: { id, name: rawName } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /:id - Borrar watchlist (los ítems se eliminan por CASCADE)
router.delete('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const wl = getWatchlist(id);
    if (!wl) {
      return res.status(404).json({ success: false, error: 'Watchlist no encontrada.' });
    }

    withTransaction(() => {
      db.prepare('DELETE FROM cartera_watchlists WHERE id = ?').run(id);
    });

    return res.json({ success: true, data: { id } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

function parseTargetBuyPrice(raw) {
  if (raw === undefined) return { omitted: true };
  if (raw === null || raw === '') return { value: null };
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    return { error: 'El precio objetivo debe ser un número mayor a cero.' };
  }
  return { value: num };
}

// POST /:id/items - Agregar activo a watchlist
router.post('/:id/items', (req, res) => {
  try {
    const watchlistId = Number(req.params.id);
    const wl = getWatchlist(watchlistId);
    if (!wl) {
      return res.status(404).json({ success: false, error: 'Watchlist no encontrada.' });
    }

    const assetId = Number(req.body?.asset_id);
    if (!assetId || !Number.isInteger(assetId)) {
      return res.status(400).json({ success: false, error: 'ID de activo inválido.' });
    }

    const asset = db.prepare('SELECT id FROM cartera_assets WHERE id = ?').get(assetId);
    if (!asset) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    const existing = db.prepare('SELECT 1 FROM cartera_watchlist_items WHERE watchlist_id = ? AND asset_id = ?').get(watchlistId, assetId);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Ese activo ya está en la watchlist.' });
    }

    const note = cleanText(req.body?.note, 300);
    const parsedTarget = parseTargetBuyPrice(req.body?.target_buy_price);
    if (parsedTarget.error) {
      return res.status(400).json({ success: false, error: parsedTarget.error });
    }
    const targetBuyPrice = parsedTarget.omitted ? null : parsedTarget.value;

    db.prepare('INSERT INTO cartera_watchlist_items (watchlist_id, asset_id, note, target_buy_price) VALUES (?, ?, ?, ?)')
      .run(watchlistId, assetId, note, targetBuyPrice);

    return res.status(201).json({
      success: true,
      data: { watchlist_id: watchlistId, asset_id: assetId, note, target_buy_price: targetBuyPrice }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /:id/items/:assetId - Actualizar nota y/o target_buy_price de un activo en la watchlist
router.put('/:id/items/:assetId', (req, res) => {
  try {
    const watchlistId = Number(req.params.id);
    const assetId = Number(req.params.assetId);

    const item = db.prepare('SELECT * FROM cartera_watchlist_items WHERE watchlist_id = ? AND asset_id = ?').get(watchlistId, assetId);
    if (!item) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado en la watchlist.' });
    }

    const note = req.body?.note !== undefined ? cleanText(req.body.note, 300) : item.note;
    const parsedTarget = parseTargetBuyPrice(req.body?.target_buy_price);
    if (parsedTarget.error) {
      return res.status(400).json({ success: false, error: parsedTarget.error });
    }
    const targetBuyPrice = parsedTarget.omitted ? (item.target_buy_price ?? null) : parsedTarget.value;

    db.prepare('UPDATE cartera_watchlist_items SET note = ?, target_buy_price = ? WHERE watchlist_id = ? AND asset_id = ?')
      .run(note, targetBuyPrice, watchlistId, assetId);

    return res.json({
      success: true,
      data: { watchlist_id: watchlistId, asset_id: assetId, note, target_buy_price: targetBuyPrice }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /:id/items/:assetId - Quitar activo de la watchlist
router.delete('/:id/items/:assetId', (req, res) => {
  try {
    const watchlistId = Number(req.params.id);
    const assetId = Number(req.params.assetId);

    const item = db.prepare('SELECT * FROM cartera_watchlist_items WHERE watchlist_id = ? AND asset_id = ?').get(watchlistId, assetId);
    if (!item) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado en la watchlist.' });
    }

    db.prepare('DELETE FROM cartera_watchlist_items WHERE watchlist_id = ? AND asset_id = ?').run(watchlistId, assetId);

    return res.json({ success: true, data: { watchlist_id: watchlistId, asset_id: assetId } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

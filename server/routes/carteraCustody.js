import { Router } from 'express';
import { db } from '../db.js';
import { cleanText } from '../utils/validation.js';

const router = Router();
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isUniqueError(err) {
  return Boolean(err && typeof err.message === 'string' && err.message.includes('UNIQUE constraint failed'));
}

// ---------------- Custody Groups ----------------

// GET /api/cartera/custody/groups
router.get('/groups', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT g.*, COUNT(e.listing_id) AS positions_count
      FROM cartera_custody_groups g
      LEFT JOIN cartera_position_exclusions e ON e.custody_group_id = g.id
      GROUP BY g.id
      ORDER BY g.name COLLATE NOCASE ASC
    `).all();
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/cartera/custody/groups
router.post('/groups', (req, res) => {
  try {
    const name = cleanText(req.body?.name);
    if (!name) {
      return res.status(400).json({ success: false, error: 'El nombre del grupo de custodia es obligatorio.' });
    }
    const color = req.body?.color ? String(req.body.color).trim() : '#f59e0b';
    if (!HEX_COLOR_RE.test(color)) {
      return res.status(400).json({ success: false, error: 'El color debe ser un código HEX válido (ej. #f59e0b).' });
    }
    const notes = cleanText(req.body?.notes);

    const info = db.prepare(`
      INSERT INTO cartera_custody_groups (name, color, notes)
      VALUES (?, ?, ?)
    `).run(name, color, notes);

    const created = db.prepare('SELECT *, 0 AS positions_count FROM cartera_custody_groups WHERE id = ?').get(Number(info.lastInsertRowid));
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    if (isUniqueError(err)) {
      return res.status(409).json({ success: false, error: 'Ya existe un grupo de custodia con ese nombre.' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/cartera/custody/groups/:id
router.put('/groups/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM cartera_custody_groups WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Grupo de custodia no encontrado.' });
    }

    const name = req.body?.name !== undefined ? cleanText(req.body.name) : existing.name;
    if (!name) {
      return res.status(400).json({ success: false, error: 'El nombre del grupo de custodia es obligatorio.' });
    }
    const color = req.body?.color !== undefined ? String(req.body.color).trim() : existing.color;
    if (!HEX_COLOR_RE.test(color)) {
      return res.status(400).json({ success: false, error: 'El color debe ser un código HEX válido (ej. #f59e0b).' });
    }
    const notes = req.body?.notes !== undefined ? cleanText(req.body.notes) : existing.notes;

    db.prepare(`
      UPDATE cartera_custody_groups
      SET name = ?, color = ?, notes = ?
      WHERE id = ?
    `).run(name, color, notes, id);

    const updated = db.prepare(`
      SELECT g.*, COUNT(e.listing_id) AS positions_count
      FROM cartera_custody_groups g
      LEFT JOIN cartera_position_exclusions e ON e.custody_group_id = g.id
      WHERE g.id = ?
      GROUP BY g.id
    `).get(id);
    res.json({ success: true, data: updated });
  } catch (err) {
    if (isUniqueError(err)) {
      return res.status(409).json({ success: false, error: 'Ya existe un grupo de custodia con ese nombre.' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/cartera/custody/groups/:id
router.delete('/groups/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const info = db.prepare('DELETE FROM cartera_custody_groups WHERE id = ?').run(id);
    if (info.changes === 0) {
      return res.status(404).json({ success: false, error: 'Grupo de custodia no encontrado.' });
    }
    res.json({ success: true, data: { id } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------- Position Exclusions ----------------

// GET /api/cartera/custody/exclusions
router.get('/exclusions', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT e.listing_id, e.account_id, e.custody_group_id, e.notes, e.created_at,
             g.name AS group_name, g.color AS group_color,
             l.ticker, l.exchange, l.currency, a.id AS asset_id, a.name AS asset_name,
             ac.name AS account_name
      FROM cartera_position_exclusions e
      JOIN cartera_custody_groups g ON g.id = e.custody_group_id
      JOIN cartera_listings l ON l.id = e.listing_id
      JOIN cartera_assets a ON a.id = l.asset_id
      JOIN accounts ac ON ac.id = e.account_id
      ORDER BY g.name COLLATE NOCASE ASC, a.name COLLATE NOCASE ASC
    `).all();
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/cartera/custody/exclusions
router.put('/exclusions', (req, res) => {
  try {
    const listingId = Number(req.body?.listing_id);
    const accountId = Number(req.body?.account_id);
    const custodyGroupId = Number(req.body?.custody_group_id);
    if (!Number.isInteger(listingId) || !Number.isInteger(accountId) || !Number.isInteger(custodyGroupId)) {
      return res.status(400).json({ success: false, error: 'listing_id, account_id y custody_group_id son obligatorios.' });
    }

    const listing = db.prepare('SELECT id FROM cartera_listings WHERE id = ?').get(listingId);
    if (!listing) return res.status(404).json({ success: false, error: 'Listing no encontrado.' });

    const account = db.prepare('SELECT id FROM accounts WHERE id = ?').get(accountId);
    if (!account) return res.status(404).json({ success: false, error: 'Cuenta no encontrada.' });

    const group = db.prepare('SELECT id FROM cartera_custody_groups WHERE id = ?').get(custodyGroupId);
    if (!group) return res.status(404).json({ success: false, error: 'Grupo de custodia no encontrado.' });

    const notes = cleanText(req.body?.notes);

    db.prepare(`
      INSERT INTO cartera_position_exclusions (listing_id, account_id, custody_group_id, notes)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(listing_id, account_id) DO UPDATE SET
        custody_group_id = excluded.custody_group_id,
        notes = excluded.notes
    `).run(listingId, accountId, custodyGroupId, notes);

    const row = db.prepare(`
      SELECT e.listing_id, e.account_id, e.custody_group_id, e.notes, e.created_at,
             g.name AS group_name, g.color AS group_color
      FROM cartera_position_exclusions e
      JOIN cartera_custody_groups g ON g.id = e.custody_group_id
      WHERE e.listing_id = ? AND e.account_id = ?
    `).get(listingId, accountId);

    res.json({ success: true, data: row });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/cartera/custody/exclusions/:listingId/:accountId
router.delete('/exclusions/:listingId/:accountId', (req, res) => {
  try {
    const listingId = Number(req.params.listingId);
    const accountId = Number(req.params.accountId);
    const info = db.prepare('DELETE FROM cartera_position_exclusions WHERE listing_id = ? AND account_id = ?').run(listingId, accountId);
    if (info.changes === 0) {
      return res.status(404).json({ success: false, error: 'Exclusión de custodia no encontrada.' });
    }
    res.json({ success: true, data: { listing_id: listingId, account_id: accountId } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

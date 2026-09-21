import { Router } from 'express';
import { db } from '../db.js';

const router = Router();

// GET all categories with their subdivisions grouped
router.get('/', (req, res) => {
  try {
    const { type } = req.query; // 'ingreso', 'gasto', or all
    let catQuery = 'SELECT * FROM categories';
    const params = [];
    if (type) {
      catQuery += ' WHERE type = ?';
      params.push(type);
    }
    catQuery += ' ORDER BY id ASC';

    const categories = db.prepare(catQuery).all(...params);
    const subdivisions = db.prepare('SELECT * FROM subdivisions ORDER BY id ASC').all();

    const result = categories.map(cat => ({
      ...cat,
      subdivisions: subdivisions.filter(sub => sub.category_id === cat.id)
    }));

    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST new category
router.post('/', (req, res) => {
  try {
    const { name, type, icon, color } = req.body;
    if (!name || !type) {
      return res.status(400).json({ success: false, message: 'Nombre y tipo son requeridos.' });
    }
    const stmt = db.prepare(`
      INSERT INTO categories (name, type, icon, color, is_default)
      VALUES (?, ?, ?, ?, 0)
    `);
    const info = stmt.run(name.trim(), type, icon || 'Tag', color || '#6366f1');
    const created = db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, data: { ...created, subdivisions: [] } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT update category
router.put('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { name, icon, color } = req.body;
    db.prepare(`
      UPDATE categories
      SET name = COALESCE(?, name),
          icon = COALESCE(?, icon),
          color = COALESCE(?, color)
      WHERE id = ?
    `).run(name ? name.trim() : null, icon, color, id);

    const updated = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE category
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    res.json({ success: true, message: 'Categoría eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST new subdivision
router.post('/subdivisions', (req, res) => {
  try {
    const { category_id, name } = req.body;
    if (!category_id || !name) {
      return res.status(400).json({ success: false, message: 'category_id y name son requeridos.' });
    }
    const stmt = db.prepare(`
      INSERT INTO subdivisions (category_id, name, is_default)
      VALUES (?, ?, 0)
    `);
    const info = stmt.run(category_id, name.trim());
    const created = db.prepare('SELECT * FROM subdivisions WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT update subdivision
router.put('/subdivisions/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { name } = req.body;
    if (!name) {
      return res.status(400).json({ success: false, message: 'Nombre es requerido.' });
    }
    db.prepare('UPDATE subdivisions SET name = ? WHERE id = ?').run(name.trim(), id);
    const updated = db.prepare('SELECT * FROM subdivisions WHERE id = ?').get(id);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE subdivision
router.delete('/subdivisions/:id', (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM subdivisions WHERE id = ?').run(id);
    res.json({ success: true, message: 'Subdivisión eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

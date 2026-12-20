import { Router } from 'express';
import {
  getSavingsGoals,
  getSavingsGoalById,
  createSavingsGoal,
  updateSavingsGoal,
  reorderSavingsGoals,
  deleteSavingsGoal,
  contributeToGoal,
  withdrawFromGoal,
  spendFromGoal,
  cancelGoal
} from '../services/savingsGoalsService.js';

const router = Router();

// GET /api/savings-goals
router.get('/', (req, res) => {
  try {
    const status = req.query.status || 'active';
    const result = getSavingsGoals({ status });
    res.json({ success: true, data: result.goals, summary: result.summary });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/savings-goals/:id
router.get('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const goal = getSavingsGoalById(id);
    if (!goal) {
      return res.status(404).json({ success: false, error: 'Objetivo no encontrado.' });
    }
    res.json({ success: true, data: goal });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/savings-goals
router.post('/', (req, res) => {
  try {
    const result = createSavingsGoal(req.body);
    const warnings = result.initial_contribution?.warnings || [];
    res.status(201).json({
      success: true,
      data: result.goal,
      initial_contribution: result.initial_contribution,
      warnings
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// PUT /api/savings-goals/reorder
router.put('/reorder', (req, res) => {
  try {
    const { ordered_ids } = req.body;
    reorderSavingsGoals(ordered_ids);
    res.json({ success: true, message: 'Orden de objetivos actualizado.' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// PUT /api/savings-goals/:id
router.put('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const updated = updateSavingsGoal(id, req.body);
    res.json({ success: true, data: updated });
  } catch (err) {
    if (err.message.includes('no encontrado')) {
      return res.status(404).json({ success: false, error: err.message });
    }
    res.status(400).json({ success: false, error: err.message });
  }
});

// POST /api/savings-goals/:id/contribute
router.post('/:id/contribute', (req, res) => {
  try {
    const id = Number(req.params.id);
    const result = contributeToGoal(id, req.body);
    const goal = getSavingsGoalById(id);
    res.json({ success: true, data: goal, operation: result, warnings: result.warnings || [] });
  } catch (err) {
    if (err.message.includes('no encontrado')) {
      return res.status(404).json({ success: false, error: err.message });
    }
    res.status(400).json({ success: false, error: err.message });
  }
});

// POST /api/savings-goals/:id/withdraw
router.post('/:id/withdraw', (req, res) => {
  try {
    const id = Number(req.params.id);
    const result = withdrawFromGoal(id, req.body);
    const goal = getSavingsGoalById(id);
    res.json({ success: true, data: goal, operation: result });
  } catch (err) {
    if (err.message.includes('no encontrado')) {
      return res.status(404).json({ success: false, error: err.message });
    }
    res.status(400).json({ success: false, error: err.message });
  }
});

// POST /api/savings-goals/:id/spend
router.post('/:id/spend', (req, res) => {
  try {
    const id = Number(req.params.id);
    const result = spendFromGoal(id, req.body);
    const goal = getSavingsGoalById(id);
    res.json({ success: true, data: goal, operation: result });
  } catch (err) {
    if (err.message.includes('no encontrado')) {
      return res.status(404).json({ success: false, error: err.message });
    }
    res.status(400).json({ success: false, error: err.message });
  }
});

// POST /api/savings-goals/:id/cancel
router.post('/:id/cancel', (req, res) => {
  try {
    const id = Number(req.params.id);
    const result = cancelGoal(id, req.body);
    const goal = getSavingsGoalById(id);
    res.json({ success: true, data: goal, operation: result });
  } catch (err) {
    if (err.message.includes('no encontrado')) {
      return res.status(404).json({ success: false, error: err.message });
    }
    res.status(400).json({ success: false, error: err.message });
  }
});

// DELETE /api/savings-goals/:id
router.delete('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    deleteSavingsGoal(id);
    res.json({ success: true, message: 'Objetivo eliminado correctamente.' });
  } catch (err) {
    if (err.message.includes('no encontrado')) {
      return res.status(404).json({ success: false, error: err.message });
    }
    res.status(400).json({ success: false, error: err.message });
  }
});

export default router;

import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { cleanText, parseMoney } from '../utils/validation.js';
import { getAllBalances } from '../utils/ledger.js';
import {
  toBase, validateAllocations, bucketize, compareAllocations, suggestRebalance, strategyOverlap
} from '../services/portfolio.js';
import { getUsdtUsdRate, resolveRateType, getLatestRate, loadPositions } from '../services/portfolioQueries.js';

const router = Router();
const ALLOCATION_TYPES = ['stock', 'cedear', 'etf', 'crypto', 'bond', 'fci', 'plazo_fijo', 'other', 'cash'];
const TYPE_LABELS = {
  stock: 'Acciones', cedear: 'CEDEARs', etf: 'ETFs', crypto: 'Cripto', bond: 'Bonos',
  fci: 'FCI', plazo_fijo: 'Plazos Fijos', other: 'Otros', cash: 'Liquidez'
};
const r2 = (n) => Math.round(n * 100) / 100;

// Strategy with allocations (each with label, ticker and the asset_type of its asset).
function loadStrategy(id) {
  const strategy = db.prepare('SELECT * FROM investment_strategies WHERE id = ?').get(Number(id));
  if (!strategy) return null;
  const allocations = db.prepare(`
    SELECT sa.*, a.ticker, a.asset_type AS asset_asset_type
    FROM strategy_allocations sa
    LEFT JOIN investment_assets a ON a.id = sa.asset_id
    WHERE sa.strategy_id = ?
    ORDER BY sa.target_weight_pct DESC, sa.id ASC
  `).all(strategy.id).map((a) => ({
    ...a,
    label: a.asset_id ? a.ticker : TYPE_LABELS[a.asset_type]
  }));
  return { ...strategy, allocations };
}

// Portfolio snapshot in base currency. Returns { positions, cashBase, missingRate, rate }.
function portfolioSnapshot(base, rateType) {
  const rate = getLatestRate(rateType);
  const usdtRate = getUsdtUsdRate();
  let missingRate = false;
  const conv = (amount, currency) => {
    if (!amount) return 0;
    const v = toBase(amount, currency, base, rate?.ars_per_usd, usdtRate);
    if (v === null) { missingRate = true; return 0; }
    return v;
  };

  const positions = loadPositions({ includeClosed: false })
    .filter((p) => p.include_in_portfolio === 1)
    .map((p) => ({ asset_id: p.asset_id, asset_type: p.asset_type, value_base: conv(p.value, p.currency) }));

  const portfolioIds = db.prepare('SELECT id FROM accounts WHERE include_in_portfolio = 1').all().map((r) => r.id);
  const balances = getAllBalances();
  let cashBase = 0;
  for (const id of portfolioIds) {
    const b = balances[id];
    if (!b) continue;
    for (const c of ['ARS', 'USD', 'USDT']) cashBase += conv(b[c], c);
  }
  return { positions, cashBase, missingRate, rate };
}

// Validates body.allocations and existence of assets. Returns error string or null.
function checkAllocationsBody(allocations) {
  const err = validateAllocations(allocations);
  if (err) return err;
  for (const a of allocations) {
    if (a.asset_id !== undefined && a.asset_id !== null) {
      if (!db.prepare('SELECT id FROM investment_assets WHERE id = ?').get(Number(a.asset_id))) {
        return `El activo ${a.asset_id} no existe.`;
      }
    } else if (!ALLOCATION_TYPES.includes(a.asset_type)) {
      return 'Clase de activo inválida en una asignación.';
    }
  }
  return null;
}

function insertAllocations(strategyId, allocations) {
  const stmt = db.prepare(`
    INSERT INTO strategy_allocations (strategy_id, asset_id, asset_type, target_weight_pct, notes)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const a of allocations) {
    const hasAsset = a.asset_id !== undefined && a.asset_id !== null;
    stmt.run(strategyId, hasAsset ? Number(a.asset_id) : null, hasAsset ? null : a.asset_type,
      Number(a.target_weight_pct), cleanText(a.notes));
  }
}

// 3.1 GET /api/strategies
router.get('/', (req, res) => {
  try {
    const rows = db.prepare('SELECT id FROM investment_strategies ORDER BY name ASC').all();
    const data = rows.map((r) => {
      const s = loadStrategy(r.id);
      const total_weight = r2(s.allocations.reduce((sum, a) => sum + a.target_weight_pct, 0));
      return { ...s, total_weight };
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3.2 POST /api/strategies
router.post('/', (req, res) => {
  try {
    const rawName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!rawName || rawName.length > 80) {
      return res.status(400).json({ success: false, error: 'El nombre es requerido (máx. 80 caracteres).' });
    }

    const duplicate = db.prepare('SELECT id FROM investment_strategies WHERE name = ? COLLATE NOCASE').get(rawName);
    if (duplicate) {
      return res.status(409).json({ success: false, error: 'Ya existe una estrategia con ese nombre.' });
    }

    const allocErr = checkAllocationsBody(req.body.allocations);
    if (allocErr) {
      return res.status(400).json({ success: false, error: allocErr });
    }

    const strategyId = withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO investment_strategies (name, description, notes)
        VALUES (?, ?, ?)
      `).run(rawName, cleanText(req.body.description), cleanText(req.body.notes));
      const id = Number(info.lastInsertRowid);
      insertAllocations(id, req.body.allocations);
      return id;
    });

    res.json({ success: true, data: loadStrategy(strategyId) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3.6 GET /api/strategies/:id/compare?against=portfolio|<otroId>&base=USD&rate_type=ccl
router.get('/:id/compare', (req, res) => {
  try {
    const id = Number(req.params.id);
    const A = loadStrategy(id);
    if (!A) {
      return res.status(404).json({ success: false, error: 'Estrategia no encontrada.' });
    }

    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const against = req.query.against;

    if (!against || against === 'portfolio') {
      const snap = portfolioSnapshot(base, rateType);
      if (snap.missingRate) {
        return res.status(400).json({
          success: false,
          error: `No hay cotización ${rateType.toUpperCase()} cargada; es necesaria para comparar en ${base}.`
        });
      }

      const { buckets, total } = bucketize(snap.positions, snap.cashBase, A.allocations);
      const rawRows = compareAllocations(buckets, total, A.allocations);
      const rows = rawRows.map((r) => ({
        ...r,
        target_pct: r2(r.target_pct),
        actual_pct: r2(r.actual_pct),
        actual_value: r2(r.actual_value),
        target_value: r2(r.target_value),
        diff_pct: r2(r.diff_pct),
        diff_value: r2(r.diff_value)
      }));

      return res.json({
        success: true,
        data: {
          mode: 'portfolio',
          strategy: { id: A.id, name: A.name },
          base,
          rate_type: rateType,
          rate: snap.rate,
          total: r2(total),
          rows
        }
      });
    }

    // against is an id
    const B = loadStrategy(against);
    if (!B) {
      return res.status(404).json({ success: false, error: 'Estrategia a comparar no encontrada.' });
    }

    const mapA = new Map(A.allocations.map((a) => [a.asset_id ? `asset:${a.asset_id}` : `type:${a.asset_type}`, a]));
    const mapB = new Map(B.allocations.map((b) => [b.asset_id ? `asset:${b.asset_id}` : `type:${b.asset_type}`, b]));

    const keyOrder = [];
    const labels = {};
    for (const a of A.allocations) {
      const k = a.asset_id ? `asset:${a.asset_id}` : `type:${a.asset_type}`;
      if (!labels[k]) {
        keyOrder.push(k);
        labels[k] = a.label;
      }
    }
    for (const b of B.allocations) {
      const k = b.asset_id ? `asset:${b.asset_id}` : `type:${b.asset_type}`;
      if (!labels[k]) {
        keyOrder.push(k);
        labels[k] = b.label;
      }
    }

    const rows = keyOrder.map((key) => {
      const aAlloc = mapA.get(key);
      const bAlloc = mapB.get(key);
      const a_pct = aAlloc ? aAlloc.target_weight_pct : 0;
      const b_pct = bAlloc ? bAlloc.target_weight_pct : 0;
      return {
        key,
        label: labels[key],
        a_pct: r2(a_pct),
        b_pct: r2(b_pct),
        diff_pct: r2(a_pct - b_pct)
      };
    });

    const overlap_pct = r2(strategyOverlap(A.allocations, B.allocations));

    const sumByType = (allocations) => {
      const res = {};
      for (const a of allocations) {
        const type = a.asset_id ? a.asset_asset_type : a.asset_type;
        if (type) {
          res[type] = r2((res[type] || 0) + a.target_weight_pct);
        }
      }
      return res;
    };

    const by_type = {
      a: sumByType(A.allocations),
      b: sumByType(B.allocations)
    };

    res.json({
      success: true,
      data: {
        mode: 'strategy',
        a: { id: A.id, name: A.name },
        b: { id: B.id, name: B.name },
        rows,
        overlap_pct,
        by_type
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3.7 POST /api/strategies/:id/rebalance
router.post('/:id/rebalance', (req, res) => {
  try {
    const id = Number(req.params.id);
    const strategy = loadStrategy(id);
    if (!strategy) {
      return res.status(404).json({ success: false, error: 'Estrategia no encontrada.' });
    }

    const base = req.body.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.body.rate_type);

    let contribution = 0;
    if (req.body.contribution !== undefined && req.body.contribution !== null && req.body.contribution !== '') {
      const parsedContrib = parseMoney(req.body.contribution, { allowZero: true });
      if (parsedContrib === null || parsedContrib < 0) {
        return res.status(400).json({ success: false, error: 'El aporte debe ser 0 o mayor.' });
      }
      contribution = parsedContrib;
    }

    const allowSells = Boolean(req.body.allow_sells);

    if (contribution === 0 && !allowSells) {
      return res.status(400).json({ success: false, error: 'Indicá un aporte o permití ventas para rebalancear.' });
    }

    const snap = portfolioSnapshot(base, rateType);
    if (snap.missingRate) {
      return res.status(400).json({
        success: false,
        error: `No hay cotización ${rateType.toUpperCase()} cargada; es necesaria para comparar en ${base}.`
      });
    }

    const { buckets, total } = bucketize(snap.positions, snap.cashBase, strategy.allocations);
    const rawRows = compareAllocations(buckets, total, strategy.allocations);
    const rebalanceResult = suggestRebalance(rawRows, total, contribution, allowSells);

    const rows = rawRows.map((r) => ({
      ...r,
      target_pct: r2(r.target_pct),
      actual_pct: r2(r.actual_pct),
      actual_value: r2(r.actual_value),
      target_value: r2(r.target_value),
      diff_pct: r2(r.diff_pct),
      diff_value: r2(r.diff_value)
    }));

    const actions = rebalanceResult.actions.map((a) => ({
      key: a.key,
      label: a.label,
      action: a.action,
      amount: r2(a.amount)
    }));

    res.json({
      success: true,
      data: {
        base,
        rate_type: rateType,
        total: r2(total),
        contribution,
        allow_sells: allowSells,
        rows,
        actions,
        unallocated: r2(rebalanceResult.unallocated)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3.3 GET /api/strategies/:id
router.get('/:id', (req, res) => {
  try {
    const strategy = loadStrategy(req.params.id);
    if (!strategy) {
      return res.status(404).json({ success: false, error: 'Estrategia no encontrada.' });
    }
    res.json({ success: true, data: strategy });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3.4 PUT /api/strategies/:id
router.put('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM investment_strategies WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Estrategia no encontrada.' });
    }

    const rawName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!rawName || rawName.length > 80) {
      return res.status(400).json({ success: false, error: 'El nombre es requerido (máx. 80 caracteres).' });
    }

    const duplicate = db.prepare('SELECT id FROM investment_strategies WHERE name = ? COLLATE NOCASE AND id <> ?').get(rawName, id);
    if (duplicate) {
      return res.status(409).json({ success: false, error: 'Ya existe una estrategia con ese nombre.' });
    }

    const allocErr = checkAllocationsBody(req.body.allocations);
    if (allocErr) {
      return res.status(400).json({ success: false, error: allocErr });
    }

    withTransaction(() => {
      db.prepare(`
        UPDATE investment_strategies
        SET name = ?, description = ?, notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(rawName, cleanText(req.body.description), cleanText(req.body.notes), id);
      db.prepare('DELETE FROM strategy_allocations WHERE strategy_id = ?').run(id);
      insertAllocations(id, req.body.allocations);
    });

    res.json({ success: true, data: loadStrategy(id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3.5 DELETE /api/strategies/:id
router.delete('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM investment_strategies WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Estrategia no encontrada.' });
    }

    db.prepare('DELETE FROM investment_strategies WHERE id = ?').run(id);
    res.json({ success: true, message: 'Estrategia eliminada.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

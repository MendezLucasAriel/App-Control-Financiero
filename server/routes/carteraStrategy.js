import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { cleanText, parseBoolInt } from '../utils/validation.js';
import { roundMoney } from '../utils/decimal.js';
import { getAllBalances } from '../utils/ledger.js';
import { resolveRateType, getLatestRate, getUsdtUsdRate } from '../services/accountQueries.js';
import { loadCarteraPositions, listCarteraAssets, loadCustodyExclusionsMap } from '../services/carteraQueries.js';
import { aggregatePortfolio } from '../services/carteraPortfolio.js';
import { computeStrategyOverview } from '../services/carteraStrategy.js';

const router = Router();

const RESERVATION_CURRENCIES = ['ARS', 'USD', 'USDT'];
const PLAYBOOK_SETTING_KEY = 'cartera_strategy_playbook';
const ROADMAP_STATUSES = ['pending', 'in_progress', 'done'];

export function loadStrategyPlaybook() {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(PLAYBOOK_SETTING_KEY);
  if (!row || !row.value) {
    return { principles: '', rules: [], roadmap: [], updated_at: null };
  }
  try {
    const parsed = JSON.parse(row.value);
    return {
      principles: typeof parsed?.principles === 'string' ? parsed.principles : '',
      rules: Array.isArray(parsed?.rules) ? parsed.rules : [],
      roadmap: Array.isArray(parsed?.roadmap) ? parsed.roadmap : [],
      updated_at: typeof parsed?.updated_at === 'string' ? parsed.updated_at : null
    };
  } catch {
    return { principles: '', rules: [], roadmap: [], updated_at: null };
  }
}

function sanitizePlaybookPayload(body) {
  const principles = typeof body?.principles === 'string' ? body.principles.trim().slice(0, 4000) : '';

  const rawRules = Array.isArray(body?.rules) ? body.rules : [];
  if (rawRules.length > 40) {
    return { ok: false, error: 'Se admiten hasta 40 reglas operativas.' };
  }
  const rules = [];
  for (let i = 0; i < rawRules.length; i += 1) {
    const item = rawRules[i];
    const title = typeof item?.title === 'string' ? item.title.trim().slice(0, 120) : '';
    const detail = typeof item?.detail === 'string' ? item.detail.trim().slice(0, 600) : '';
    if (!title && !detail) continue;
    if (!title) {
      return { ok: false, error: `La regla #${i + 1} debe tener un título.` };
    }
    const id = typeof item?.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : `rule_${i + 1}`;
    rules.push({ id, title, detail });
  }

  const rawRoadmap = Array.isArray(body?.roadmap) ? body.roadmap : [];
  if (rawRoadmap.length > 40) {
    return { ok: false, error: 'Se admiten hasta 40 hitos en la hoja de ruta.' };
  }
  const roadmap = [];
  for (let i = 0; i < rawRoadmap.length; i += 1) {
    const item = rawRoadmap[i];
    const title = typeof item?.title === 'string' ? item.title.trim().slice(0, 140) : '';
    if (!title) continue;
    const status = ROADMAP_STATUSES.includes(item?.status) ? item.status : 'pending';
    const targetDate = typeof item?.target_date === 'string' && item.target_date.trim()
      ? item.target_date.trim().slice(0, 30)
      : null;
    const notes = typeof item?.notes === 'string' && item.notes.trim()
      ? item.notes.trim().slice(0, 500)
      : null;
    const id = typeof item?.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : `rm_${i + 1}`;
    roadmap.push({ id, title, status, target_date: targetDate, notes });
  }

  return {
    ok: true,
    value: {
      principles,
      rules,
      roadmap,
      updated_at: new Date().toISOString()
    }
  };
}

function loadProfilesWithTargets() {
  const profiles = db.prepare(`
    SELECT * FROM cartera_strategy_profiles
    ORDER BY is_active DESC, id ASC
  `).all();
  const allTargets = db.prepare('SELECT * FROM cartera_strategy_targets').all();
  const byProfile = new Map();
  for (const t of allTargets) {
    if (!byProfile.has(t.profile_id)) byProfile.set(t.profile_id, []);
    byProfile.get(t.profile_id).push(t);
  }
  return profiles.map((p) => ({
    ...p,
    is_active: Boolean(p.is_active),
    targets: byProfile.get(p.id) || []
  }));
}

function loadCategoriesAll() {
  return db.prepare(`
    SELECT id, name, color, parent_id, role_group, sort_order, exit_rule
    FROM cartera_categories
    ORDER BY sort_order ASC, name COLLATE NOCASE ASC
  `).all();
}

function loadReservationsAll() {
  return db.prepare(`
    SELECT r.*,
           ac.name AS account_name,
           a.name AS target_asset_name,
           a.category_id AS target_asset_category_id,
           (SELECT l.ticker FROM cartera_listings l WHERE l.asset_id = a.id ORDER BY l.is_primary DESC, l.id ASC LIMIT 1) AS target_asset_ticker,
           c.name AS target_category_name,
           c.color AS target_category_color
    FROM cartera_cash_reservations r
    JOIN accounts ac ON ac.id = r.account_id
    LEFT JOIN cartera_assets a ON a.id = r.target_asset_id
    LEFT JOIN cartera_categories c ON c.id = r.target_category_id
    ORDER BY r.id DESC
  `).all();
}

function buildPortfolioForStrategy(base, rateType) {
  const rate = getLatestRate(rateType);
  const balances = getAllBalances();
  const cash = { ARS: 0, USD: 0, USDT: 0 };
  const brokerAccounts = db.prepare(`
    SELECT id, name FROM accounts
    WHERE is_active = 1 AND type IN ('broker', 'exchange')
    ORDER BY display_order ASC, name ASC
  `).all();

  const cashByAccount = brokerAccounts.map((acc) => {
    const b = balances[acc.id] || { ARS: 0, USD: 0, USDT: 0 };
    const accCash = {
      account_id: acc.id,
      account_name: acc.name,
      ARS: roundMoney(b.ARS || 0, 'ARS'),
      USD: roundMoney(b.USD || 0, 'USD'),
      USDT: roundMoney(b.USDT || 0, 'USDT')
    };
    cash.ARS += accCash.ARS;
    cash.USD += accCash.USD;
    cash.USDT += accCash.USDT;
    return accCash;
  });
  for (const c of Object.keys(cash)) cash[c] = roundMoney(cash[c], c);

  const usdtRate = getUsdtUsdRate();
  const arsPerUsd = rate ? rate.ars_per_usd : null;

  const portfolio = aggregatePortfolio({
    positions: loadCarteraPositions({ includeClosed: false }),
    assets: listCarteraAssets({ includeInactive: true }),
    cash,
    cashByAccount,
    exclusionsMap: loadCustodyExclusionsMap(),
    base,
    arsPerUsd,
    usdtRate
  });

  return { portfolio, rate, arsPerUsd, usdtRate };
}

function parseOptionalCap(val, label) {
  if (val === undefined || val === null || val === '') return { ok: true, value: null };
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0 || num > 100) {
    return { ok: false, error: `${label} debe ser un número entre 0 y 100.` };
  }
  return { ok: true, value: Math.round(num * 100) / 100 };
}

function parsePctField(val, label, { min = 0, max = 100, defaultValue = 0 } = {}) {
  if (val === undefined || val === null || val === '') return { ok: true, value: defaultValue };
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { ok: false, error: `${label} debe estar entre ${min} y ${max}.` };
  }
  return { ok: true, value: Math.round(num * 100) / 100 };
}

// -------------------------------------------------------------
// GET /api/cartera/strategy/overview
// -------------------------------------------------------------
router.get('/overview', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const excludeTactical = parseBoolInt(req.query.exclude_tactical, 0) === 1;
    const includeDiscarded = parseBoolInt(req.query.include_discarded, 0) === 1;

    const profiles = loadProfilesWithTargets();
    let selectedProfile = null;
    if (req.query.profile_id !== undefined && req.query.profile_id !== '') {
      const pid = Number(req.query.profile_id);
      selectedProfile = profiles.find((p) => p.id === pid) || null;
      if (!selectedProfile) {
        return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
      }
    } else {
      selectedProfile = profiles.find((p) => p.is_active) || profiles[0] || null;
    }

    const categories = loadCategoriesAll();
    const reservations = loadReservationsAll();
    const { portfolio, rate, arsPerUsd, usdtRate } = buildPortfolioForStrategy(base, rateType);

    const overview = computeStrategyOverview({
      portfolio,
      categories,
      profile: selectedProfile,
      targets: selectedProfile?.targets || [],
      reservations,
      arsPerUsd,
      usdtRate,
      base,
      excludeTactical,
      includeDiscarded
    });

    return res.json({
      success: true,
      data: {
        profile: selectedProfile,
        profiles,
        rate_type: rateType,
        rate: rate ? { date: rate.date, ars_per_usd: rate.ars_per_usd } : null,
        overview,
        playbook: loadStrategyPlaybook()
      },
      warnings: overview.warnings
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// Profiles CRUD + Activate + Targets
// -------------------------------------------------------------
router.get('/profiles', (req, res) => {
  try {
    return res.json({ success: true, data: loadProfilesWithTargets() });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/profiles', (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 50) {
      return res.status(400).json({ success: false, error: 'El nombre del perfil es obligatorio (máximo 50 caracteres).' });
    }
    const existing = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE name = ? COLLATE NOCASE').get(name);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Ya existe un perfil con ese nombre.' });
    }

    const margin = parsePctField(req.body?.band_margin_pct, 'El margen de banda', { min: 0, max: 10, defaultValue: 0.5 });
    if (!margin.ok) return res.status(400).json({ success: false, error: margin.error });

    const maxBlock = parseOptionalCap(req.body?.max_single_asset_block_pct, 'El tope individual por bloque');
    if (!maxBlock.ok) return res.status(400).json({ success: false, error: maxBlock.error });

    const maxPort = parseOptionalCap(req.body?.max_single_asset_portfolio_pct, 'El tope individual de cartera');
    if (!maxPort.ok) return res.status(400).json({ success: false, error: maxPort.error });

    const cashMin = parsePctField(req.body?.cash_min_pct, 'El mínimo de cash', { min: 0, max: 100, defaultValue: 0 });
    if (!cashMin.ok) return res.status(400).json({ success: false, error: cashMin.error });

    const cashMax = parsePctField(req.body?.cash_max_pct, 'El máximo de cash', { min: 0, max: 100, defaultValue: 0 });
    if (!cashMax.ok) return res.status(400).json({ success: false, error: cashMax.error });

    if (cashMin.value > cashMax.value) {
      return res.status(400).json({ success: false, error: 'El mínimo de cash no puede superar el máximo.' });
    }

    const notes = cleanText(req.body?.notes, 500);
    const hasAny = db.prepare('SELECT COUNT(*) AS c FROM cartera_strategy_profiles').get().c > 0;
    const shouldActivate = !hasAny || parseBoolInt(req.body?.is_active, 0) === 1;

    let newId;
    withTransaction(() => {
      if (shouldActivate) {
        db.prepare('UPDATE cartera_strategy_profiles SET is_active = 0').run();
      }
      const info = db.prepare(`
        INSERT INTO cartera_strategy_profiles (
          name, is_active, band_margin_pct, max_single_asset_block_pct,
          max_single_asset_portfolio_pct, cash_min_pct, cash_max_pct, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        name,
        shouldActivate ? 1 : 0,
        margin.value,
        maxBlock.value,
        maxPort.value,
        cashMin.value,
        cashMax.value,
        notes
      );
      newId = Number(info.lastInsertRowid);
    });

    const created = loadProfilesWithTargets().find((p) => p.id === newId);
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/profiles/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM cartera_strategy_profiles WHERE id = ?').get(id);
    if (!current) {
      return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
    }

    let name = current.name;
    if (req.body?.name !== undefined) {
      const raw = typeof req.body.name === 'string' ? req.body.name.trim() : '';
      if (!raw || raw.length > 50) {
        return res.status(400).json({ success: false, error: 'El nombre del perfil es obligatorio (máximo 50 caracteres).' });
      }
      const clash = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE name = ? COLLATE NOCASE AND id != ?').get(raw, id);
      if (clash) {
        return res.status(409).json({ success: false, error: 'Ya existe un perfil con ese nombre.' });
      }
      name = raw;
    }

    const margin = req.body?.band_margin_pct !== undefined
      ? parsePctField(req.body.band_margin_pct, 'El margen de banda', { min: 0, max: 10, defaultValue: current.band_margin_pct })
      : { ok: true, value: current.band_margin_pct };
    if (!margin.ok) return res.status(400).json({ success: false, error: margin.error });

    const maxBlock = req.body?.max_single_asset_block_pct !== undefined
      ? parseOptionalCap(req.body.max_single_asset_block_pct, 'El tope individual por bloque')
      : { ok: true, value: current.max_single_asset_block_pct };
    if (!maxBlock.ok) return res.status(400).json({ success: false, error: maxBlock.error });

    const maxPort = req.body?.max_single_asset_portfolio_pct !== undefined
      ? parseOptionalCap(req.body.max_single_asset_portfolio_pct, 'El tope individual de cartera')
      : { ok: true, value: current.max_single_asset_portfolio_pct };
    if (!maxPort.ok) return res.status(400).json({ success: false, error: maxPort.error });

    const cashMin = req.body?.cash_min_pct !== undefined
      ? parsePctField(req.body.cash_min_pct, 'El mínimo de cash', { min: 0, max: 100, defaultValue: 0 })
      : { ok: true, value: current.cash_min_pct };
    if (!cashMin.ok) return res.status(400).json({ success: false, error: cashMin.error });

    const cashMax = req.body?.cash_max_pct !== undefined
      ? parsePctField(req.body.cash_max_pct, 'El máximo de cash', { min: 0, max: 100, defaultValue: 0 })
      : { ok: true, value: current.cash_max_pct };
    if (!cashMax.ok) return res.status(400).json({ success: false, error: cashMax.error });

    if (cashMin.value > cashMax.value) {
      return res.status(400).json({ success: false, error: 'El mínimo de cash no puede superar el máximo.' });
    }

    const notes = req.body?.notes !== undefined ? cleanText(req.body.notes, 500) : current.notes;

    db.prepare(`
      UPDATE cartera_strategy_profiles
      SET name = ?, band_margin_pct = ?, max_single_asset_block_pct = ?,
          max_single_asset_portfolio_pct = ?, cash_min_pct = ?, cash_max_pct = ?,
          notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(name, margin.value, maxBlock.value, maxPort.value, cashMin.value, cashMax.value, notes, id);

    const updated = loadProfilesWithTargets().find((p) => p.id === id);
    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/profiles/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM cartera_strategy_profiles WHERE id = ?').get(id);
    if (!current) {
      return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
    }

    withTransaction(() => {
      db.prepare('DELETE FROM cartera_strategy_profiles WHERE id = ?').run(id);
      if (current.is_active) {
        const next = db.prepare('SELECT id FROM cartera_strategy_profiles ORDER BY id ASC LIMIT 1').get();
        if (next) {
          db.prepare('UPDATE cartera_strategy_profiles SET is_active = 1 WHERE id = ?').run(next.id);
        }
      }
    });

    return res.json({ success: true, data: { id } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/profiles/:id/activate', (req, res) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM cartera_strategy_profiles WHERE id = ?').get(id);
    if (!current) {
      return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
    }

    withTransaction(() => {
      db.prepare('UPDATE cartera_strategy_profiles SET is_active = 0').run();
      db.prepare("UPDATE cartera_strategy_profiles SET is_active = 1, updated_at = datetime('now') WHERE id = ?").run(id);
    });

    const updated = loadProfilesWithTargets().find((p) => p.id === id);
    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/profiles/:id/targets', (req, res) => {
  try {
    const id = Number(req.params.id);
    const profile = db.prepare('SELECT * FROM cartera_strategy_profiles WHERE id = ?').get(id);
    if (!profile) {
      return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
    }

    const targets = req.body?.targets;
    if (!Array.isArray(targets)) {
      return res.status(400).json({ success: false, error: 'Enviá una lista de bandas objetivo (targets).' });
    }

    const validCats = new Set(db.prepare('SELECT id FROM cartera_categories').all().map((c) => c.id));
    const parsed = [];
    for (const item of targets) {
      const catId = Number(item?.category_id);
      if (!Number.isInteger(catId) || !validCats.has(catId)) {
        return res.status(400).json({ success: false, error: 'Una de las categorías indicadas no existe.' });
      }
      const minPct = Number(item?.min_pct ?? 0);
      const maxPct = Number(item?.max_pct ?? 0);
      const targetPct = item?.target_pct !== undefined && item?.target_pct !== ''
        ? Number(item.target_pct)
        : Math.round(((minPct + maxPct) / 2) * 100) / 100;

      if (!Number.isFinite(minPct) || !Number.isFinite(targetPct) || !Number.isFinite(maxPct)) {
        return res.status(400).json({ success: false, error: 'Los porcentajes de banda deben ser números válidos.' });
      }
      if (minPct < 0 || maxPct > 100 || minPct > targetPct || targetPct > maxPct) {
        return res.status(400).json({ success: false, error: 'Cada banda debe cumplir 0 ≤ Mín ≤ Objetivo ≤ Máx ≤ 100.' });
      }
      parsed.push({
        category_id: catId,
        min_pct: Math.round(minPct * 100) / 100,
        target_pct: Math.round(targetPct * 100) / 100,
        max_pct: Math.round(maxPct * 100) / 100
      });
    }

    withTransaction(() => {
      db.prepare('DELETE FROM cartera_strategy_targets WHERE profile_id = ?').run(id);
      const ins = db.prepare(`
        INSERT INTO cartera_strategy_targets (profile_id, category_id, min_pct, target_pct, max_pct)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const t of parsed) {
        ins.run(id, t.category_id, t.min_pct, t.target_pct, t.max_pct);
      }
      db.prepare("UPDATE cartera_strategy_profiles SET updated_at = datetime('now') WHERE id = ?").run(id);
    });

    const updated = loadProfilesWithTargets().find((p) => p.id === id);
    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// POST /api/cartera/strategy/init-template
// Explicit user action from UI (zero seeds in db.js)
// -------------------------------------------------------------
router.post('/init-template', (req, res) => {
  try {
    const topDefs = [
      { name: 'Core', color: '#3b82f6', role_group: 'risk', sort_order: 1 },
      { name: 'Satélite', color: '#8b5cf6', role_group: 'risk', sort_order: 2 },
      { name: 'Asimétrico', color: '#f59e0b', role_group: 'risk', sort_order: 3 },
      { name: 'Cobertura Real (Oro)', color: '#eab308', role_group: 'defense', sort_order: 4 },
      { name: 'Estabilizador', color: '#10b981', role_group: 'defense', sort_order: 5 },
      { name: 'Táctico', color: '#64748b', role_group: 'tactical', sort_order: 6 }
    ];

    const satChildrenDefs = [
      { name: 'Compounders', color: '#a855f7', sort_order: 1, min: 25, target: 30, max: 35 },
      { name: 'Calidad / Moat', color: '#8b5cf6', sort_order: 2, min: 20, target: 25, max: 30 },
      { name: 'Crecimiento', color: '#6366f1', sort_order: 3, min: 15, target: 20, max: 25 },
      { name: 'Value / Cíclicas', color: '#ec4899', sort_order: 4, min: 10, target: 15, max: 20 },
      { name: 'Dividendos / Defensivas', color: '#14b8a6', sort_order: 5, min: 5, target: 10, max: 15 }
    ];

    const profileDefs = [
      {
        name: 'Mi Plan',
        is_active: 1,
        band_margin_pct: 0.5,
        max_single_asset_block_pct: 40,
        max_single_asset_portfolio_pct: 15,
        cash_min_pct: 0,
        cash_max_pct: 0,
        notes: 'Plantilla Core-Satellite personal editable.',
        targets: {
          Core: [40, 42.5, 45],
          'Satélite': [20, 22.5, 25],
          'Asimétrico': [5, 10, 15],
          'Cobertura Real (Oro)': [7.5, 8.75, 10],
          Estabilizador: [5, 7.5, 10],
          'Táctico': [0, 0, 0]
        }
      },
      {
        name: 'Balanceado',
        is_active: 0,
        band_margin_pct: 1.0,
        max_single_asset_block_pct: 35,
        max_single_asset_portfolio_pct: 10,
        cash_min_pct: 5,
        cash_max_pct: 15,
        notes: 'Referencia conservadora/balanceada (60/40 global con cobertura real).',
        targets: {
          Core: [45, 50, 55],
          'Satélite': [10, 15, 20],
          'Asimétrico': [0, 2.5, 5],
          'Cobertura Real (Oro)': [7.5, 10, 12.5],
          Estabilizador: [15, 20, 25],
          'Táctico': [0, 0, 0]
        }
      },
      {
        name: 'Agresivo',
        is_active: 0,
        band_margin_pct: 1.0,
        max_single_asset_block_pct: 45,
        max_single_asset_portfolio_pct: 20,
        cash_min_pct: 0,
        cash_max_pct: 5,
        notes: 'Referencia orientada a crecimiento y alta convicción en acciones/cripto.',
        targets: {
          Core: [35, 40, 45],
          'Satélite': [30, 35, 40],
          'Asimétrico': [10, 15, 20],
          'Cobertura Real (Oro)': [0, 5, 10],
          Estabilizador: [0, 2.5, 5],
          'Táctico': [0, 0, 0]
        }
      },
      {
        name: 'All-Weather',
        is_active: 0,
        band_margin_pct: 1.0,
        max_single_asset_block_pct: 35,
        max_single_asset_portfolio_pct: 10,
        cash_min_pct: 5,
        cash_max_pct: 10,
        notes: 'Referencia diversificada para distintos regímenes de inflación y tasas.',
        targets: {
          Core: [30, 35, 40],
          'Satélite': [10, 12.5, 15],
          'Asimétrico': [0, 2.5, 5],
          'Cobertura Real (Oro)': [12.5, 15, 17.5],
          Estabilizador: [25, 30, 35],
          'Táctico': [0, 0, 0]
        }
      }
    ];

    withTransaction(() => {
      const catIds = {};
      const findCat = db.prepare('SELECT id FROM cartera_categories WHERE name = ? COLLATE NOCASE');
      const insCat = db.prepare(`
        INSERT INTO cartera_categories (name, color, parent_id, role_group, sort_order)
        VALUES (?, ?, ?, ?, ?)
      `);

      for (const d of topDefs) {
        const existing = findCat.get(d.name);
        if (existing) {
          catIds[d.name] = existing.id;
          db.prepare('UPDATE cartera_categories SET role_group = ?, sort_order = ? WHERE id = ? AND parent_id IS NULL')
            .run(d.role_group, d.sort_order, existing.id);
        } else {
          const info = insCat.run(d.name, d.color, null, d.role_group, d.sort_order);
          catIds[d.name] = Number(info.lastInsertRowid);
        }
      }

      const satId = catIds['Satélite'];
      for (const ch of satChildrenDefs) {
        const existing = findCat.get(ch.name);
        if (existing) {
          catIds[ch.name] = existing.id;
        } else {
          const info = insCat.run(ch.name, ch.color, satId, 'risk', ch.sort_order);
          catIds[ch.name] = Number(info.lastInsertRowid);
        }
      }

      const hasActive = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE is_active = 1 LIMIT 1').get();
      const findProf = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE name = ? COLLATE NOCASE');
      const insProf = db.prepare(`
        INSERT INTO cartera_strategy_profiles (
          name, is_active, band_margin_pct, max_single_asset_block_pct,
          max_single_asset_portfolio_pct, cash_min_pct, cash_max_pct, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const upsertTarget = db.prepare(`
        INSERT OR IGNORE INTO cartera_strategy_targets (profile_id, category_id, min_pct, target_pct, max_pct)
        VALUES (?, ?, ?, ?, ?)
      `);

      for (const p of profileDefs) {
        let profId;
        const existing = findProf.get(p.name);
        if (existing) {
          profId = existing.id;
        } else {
          const makeActive = !hasActive && p.is_active === 1 ? 1 : 0;
          const info = insProf.run(
            p.name,
            makeActive,
            p.band_margin_pct,
            p.max_single_asset_block_pct,
            p.max_single_asset_portfolio_pct,
            p.cash_min_pct,
            p.cash_max_pct,
            p.notes
          );
          profId = Number(info.lastInsertRowid);
        }

        for (const [blockName, [minP, tgtP, maxP]] of Object.entries(p.targets)) {
          if (catIds[blockName]) {
            upsertTarget.run(profId, catIds[blockName], minP, tgtP, maxP);
          }
        }
        for (const ch of satChildrenDefs) {
          if (catIds[ch.name]) {
            upsertTarget.run(profId, catIds[ch.name], ch.min, ch.target, ch.max);
          }
        }
      }
    });

    return res.status(201).json({
      success: true,
      data: {
        categories: loadCategoriesAll(),
        profiles: loadProfilesWithTargets()
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// Cash Reservations CRUD (/api/cartera/strategy/reservations)
// -------------------------------------------------------------
router.get('/reservations', (req, res) => {
  try {
    return res.json({ success: true, data: loadReservationsAll() });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/reservations', (req, res) => {
  try {
    const accountId = Number(req.body?.account_id);
    if (!Number.isInteger(accountId)) {
      return res.status(400).json({ success: false, error: 'Elegí una cuenta de broker o exchange.' });
    }
    const acc = db.prepare('SELECT id, type, is_active FROM accounts WHERE id = ?').get(accountId);
    if (!acc || !acc.is_active || (acc.type !== 'broker' && acc.type !== 'exchange')) {
      return res.status(400).json({ success: false, error: 'La cuenta debe ser un broker o exchange activo.' });
    }

    const currency = typeof req.body?.currency === 'string' ? req.body.currency.trim().toUpperCase() : '';
    if (!RESERVATION_CURRENCIES.includes(currency)) {
      return res.status(400).json({ success: false, error: 'Moneda inválida (usá ARS, USD o USDT).' });
    }

    const rawAmount = Number(req.body?.amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      return res.status(400).json({ success: false, error: 'El monto a reservar debe ser mayor a 0.' });
    }
    const amount = roundMoney(rawAmount, currency);

    let targetAssetId = null;
    if (req.body?.target_asset_id !== undefined && req.body.target_asset_id !== null && req.body.target_asset_id !== '') {
      const aid = Number(req.body.target_asset_id);
      const asset = db.prepare('SELECT id FROM cartera_assets WHERE id = ?').get(aid);
      if (!asset) return res.status(400).json({ success: false, error: 'El activo destino no existe.' });
      targetAssetId = asset.id;
    }

    let targetCategoryId = null;
    if (req.body?.target_category_id !== undefined && req.body.target_category_id !== null && req.body.target_category_id !== '') {
      const cid = Number(req.body.target_category_id);
      const cat = db.prepare('SELECT id FROM cartera_categories WHERE id = ?').get(cid);
      if (!cat) return res.status(400).json({ success: false, error: 'El bloque destino no existe.' });
      targetCategoryId = cat.id;
    }

    const note = cleanText(req.body?.note, 300);

    const info = db.prepare(`
      INSERT INTO cartera_cash_reservations (account_id, currency, amount, target_asset_id, target_category_id, note)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(accountId, currency, amount, targetAssetId, targetCategoryId, note);
    const id = Number(info.lastInsertRowid);

    const created = loadReservationsAll().find((r) => r.id === id);
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/reservations/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM cartera_cash_reservations WHERE id = ?').get(id);
    if (!current) {
      return res.status(404).json({ success: false, error: 'Reserva de cash no encontrada.' });
    }

    let accountId = current.account_id;
    if (req.body?.account_id !== undefined) {
      const aid = Number(req.body.account_id);
      const acc = db.prepare('SELECT id, type, is_active FROM accounts WHERE id = ?').get(aid);
      if (!acc || !acc.is_active || (acc.type !== 'broker' && acc.type !== 'exchange')) {
        return res.status(400).json({ success: false, error: 'La cuenta debe ser un broker o exchange activo.' });
      }
      accountId = acc.id;
    }

    let currency = current.currency;
    if (req.body?.currency !== undefined) {
      const c = String(req.body.currency).trim().toUpperCase();
      if (!RESERVATION_CURRENCIES.includes(c)) {
        return res.status(400).json({ success: false, error: 'Moneda inválida (usá ARS, USD o USDT).' });
      }
      currency = c;
    }

    let amount = current.amount;
    if (req.body?.amount !== undefined) {
      const rawAmount = Number(req.body.amount);
      if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
        return res.status(400).json({ success: false, error: 'El monto a reservar debe ser mayor a 0.' });
      }
      amount = roundMoney(rawAmount, currency);
    }

    let targetAssetId = current.target_asset_id;
    if (req.body?.target_asset_id !== undefined) {
      if (req.body.target_asset_id === null || req.body.target_asset_id === '') {
        targetAssetId = null;
      } else {
        const aid = Number(req.body.target_asset_id);
        const asset = db.prepare('SELECT id FROM cartera_assets WHERE id = ?').get(aid);
        if (!asset) return res.status(400).json({ success: false, error: 'El activo destino no existe.' });
        targetAssetId = asset.id;
      }
    }

    let targetCategoryId = current.target_category_id;
    if (req.body?.target_category_id !== undefined) {
      if (req.body.target_category_id === null || req.body.target_category_id === '') {
        targetCategoryId = null;
      } else {
        const cid = Number(req.body.target_category_id);
        const cat = db.prepare('SELECT id FROM cartera_categories WHERE id = ?').get(cid);
        if (!cat) return res.status(400).json({ success: false, error: 'El bloque destino no existe.' });
        targetCategoryId = cat.id;
      }
    }

    const note = req.body?.note !== undefined ? cleanText(req.body.note, 300) : current.note;

    db.prepare(`
      UPDATE cartera_cash_reservations
      SET account_id = ?, currency = ?, amount = ?, target_asset_id = ?, target_category_id = ?,
          note = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(accountId, currency, amount, targetAssetId, targetCategoryId, note, id);

    const updated = loadReservationsAll().find((r) => r.id === id);
    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/reservations/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT id FROM cartera_cash_reservations WHERE id = ?').get(id);
    if (!current) {
      return res.status(404).json({ success: false, error: 'Reserva de cash no encontrada.' });
    }
    db.prepare('DELETE FROM cartera_cash_reservations WHERE id = ?').run(id);
    return res.json({ success: true, data: { id } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// Playbook & Roadmap (stored in settings: cartera_strategy_playbook)
// -------------------------------------------------------------
router.get('/playbook', (req, res) => {
  try {
    return res.json({ success: true, data: loadStrategyPlaybook() });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/playbook', (req, res) => {
  try {
    const parsed = sanitizePlaybookPayload(req.body || {});
    if (!parsed.ok) {
      return res.status(400).json({ success: false, error: parsed.error });
    }
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run(PLAYBOOK_SETTING_KEY, JSON.stringify(parsed.value));
    return res.json({ success: true, data: parsed.value });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

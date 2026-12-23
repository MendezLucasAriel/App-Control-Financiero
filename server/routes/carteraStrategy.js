import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { cleanText, parseBoolInt } from '../utils/validation.js';
import { roundMoney } from '../utils/decimal.js';
import { getAllBalances } from '../utils/ledger.js';
import { resolveRateType, getLatestRate, getUsdtUsdRate } from '../services/accountQueries.js';
import {
  loadCarteraPositions,
  listCarteraAssets,
  loadCustodyExclusionsMap,
  getActiveStrategyProfileId,
  ensureActiveStrategyProfileId,
  upsertProfileAsset
} from '../services/carteraQueries.js';
import { aggregatePortfolio } from '../services/carteraPortfolio.js';
import { isValidHexColor } from '../services/carteraCatalog.js';
import {
  computeStrategyOverview,
  computeProfileTransition,
  DEFAULT_ROLE_GROUPS,
  ROLE_BEHAVIORS,
  normalizeRiskCaps,
  listStrategyTemplates,
  getStrategyTemplate,
  buildVirtualTemplateState
} from '../services/carteraStrategy.js';

const router = Router();

const RESERVATION_CURRENCIES = ['ARS', 'USD', 'USDT'];
const PLAYBOOK_SETTING_KEY = 'cartera_strategy_playbook';
const ROADMAP_STATUSES = ['pending', 'in_progress', 'done'];
const CONVICTION_TIERS = ['tier_1', 'tier_2', 'tier_3'];

function parsePlaybookRaw(raw) {
  if (!raw) return { principles: '', rules: [], roadmap: [], updated_at: null };
  try {
    const parsed = JSON.parse(raw);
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

export function loadStrategyPlaybook(profileId = null) {
  const effectiveId = profileId !== null && profileId !== undefined ? Number(profileId) : getActiveStrategyProfileId();
  if (effectiveId && Number.isInteger(effectiveId) && effectiveId > 0) {
    const row = db.prepare('SELECT playbook_json FROM cartera_strategy_profiles WHERE id = ?').get(effectiveId);
    if (row) {
      return parsePlaybookRaw(row.playbook_json);
    }
  }
  const settingRow = db.prepare('SELECT value FROM settings WHERE key = ?').get(PLAYBOOK_SETTING_KEY);
  return parsePlaybookRaw(settingRow?.value || null);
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
    risk_caps: normalizeRiskCaps(p.risk_caps_json),
    targets: byProfile.get(p.id) || []
  }));
}

function loadCategoriesForProfile(profileId) {
  if (!profileId) return [];
  return db.prepare(`
    SELECT id, profile_id, name, color, parent_id, role_group, sort_order, exit_rule, default_risk_level
    FROM cartera_categories
    WHERE profile_id = ?
    ORDER BY sort_order ASC, name COLLATE NOCASE ASC
  `).all(Number(profileId));
}

function loadEffectiveRoles(profileId = getActiveStrategyProfileId()) {
  if (!profileId) {
    return DEFAULT_ROLE_GROUPS.map((r) => ({ ...r, is_virtual: true, category_count: 0 }));
  }
  const counts = db.prepare(`
    SELECT LOWER(role_group) AS slug_lower, COUNT(*) AS cnt
    FROM cartera_categories
    WHERE profile_id = ? AND parent_id IS NULL
    GROUP BY LOWER(role_group)
  `).all(Number(profileId));
  const countMap = new Map(counts.map((r) => [r.slug_lower, Number(r.cnt)]));

  const persisted = db.prepare(`
    SELECT id, profile_id, slug, name, color, behavior, sort_order, created_at
    FROM cartera_role_groups
    WHERE profile_id = ?
    ORDER BY sort_order ASC, name COLLATE NOCASE ASC
  `).all(Number(profileId));

  if (persisted.length > 0) {
    return persisted.map((r) => ({
      ...r,
      is_virtual: false,
      category_count: countMap.get(String(r.slug).toLowerCase()) || 0
    }));
  }

  return DEFAULT_ROLE_GROUPS.map((r) => ({
    ...r,
    profile_id: Number(profileId),
    is_virtual: true,
    category_count: countMap.get(String(r.slug).toLowerCase()) || 0
  }));
}

function materializeDefaultRolesIfEmpty(profileId, rolesToInsert = DEFAULT_ROLE_GROUPS) {
  if (!profileId) return;
  const existing = db.prepare('SELECT COUNT(*) AS c FROM cartera_role_groups WHERE profile_id = ?').get(Number(profileId)).c;
  if (existing > 0) return;
  const ins = db.prepare(`
    INSERT OR IGNORE INTO cartera_role_groups (profile_id, slug, name, color, behavior, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const r of rolesToInsert) {
    ins.run(Number(profileId), r.slug, r.name, r.color, r.behavior, r.sort_order ?? 0);
  }
}

function normalizeRoleSlug(raw, fallbackName = '') {
  const base = (typeof raw === 'string' && raw.trim() ? raw.trim() : fallbackName)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return base;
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

function buildPortfolioForStrategy(base, rateType, profileId = undefined) {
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

  const assets = listCarteraAssets({ includeInactive: true, profileId });
  const portfolio = aggregatePortfolio({
    positions: loadCarteraPositions({ includeClosed: true }),
    assets,
    cash,
    cashByAccount,
    exclusionsMap: loadCustodyExclusionsMap(),
    base,
    arsPerUsd,
    usdtRate
  });

  const assetsById = new Map(assets.map((a) => [a.id, a]));
  for (const row of portfolio.rows || []) {
    const a = assetsById.get(row.asset_id);
    if (a) {
      row.risk_level = a.risk_level ?? null;
      row.effective_risk_level = a.effective_risk_level ?? null;
      row.risk_source = a.risk_source || 'unclassified';
    }
  }

  return { portfolio, rate, arsPerUsd, usdtRate };
}

// Reconciles cash reservations when switching active profile: remaps target_category_id by name (NOCASE) or clears with warning.
function reconcileCashReservationsForProfile(newActiveProfileId) {
  const warnings = [];
  const rows = db.prepare(`
    SELECT r.id, r.target_category_id, c.name AS cat_name, c.profile_id AS cat_profile_id
    FROM cartera_cash_reservations r
    LEFT JOIN cartera_categories c ON c.id = r.target_category_id
    WHERE r.target_category_id IS NOT NULL
  `).all();

  const findMatch = db.prepare('SELECT id FROM cartera_categories WHERE profile_id = ? AND name = ? COLLATE NOCASE LIMIT 1');
  const updRes = db.prepare("UPDATE cartera_cash_reservations SET target_category_id = ?, updated_at = datetime('now') WHERE id = ?");

  let unlinkedCount = 0;
  for (const r of rows) {
    if (r.cat_profile_id === newActiveProfileId) continue;
    const match = r.cat_name ? findMatch.get(newActiveProfileId, r.cat_name) : null;
    if (match) {
      updRes.run(match.id, r.id);
    } else {
      updRes.run(null, r.id);
      unlinkedCount += 1;
    }
  }
  if (unlinkedCount > 0) {
    warnings.push(
      `${unlinkedCount} reserva(s) de cash quedaron sin bloque asignado porque el nuevo perfil activo no tiene un bloque equivalente. Podés reasignarlas en Reservas de Cash.`
    );
  }
  return warnings;
}

function generateUniqueProfileName(baseName) {
  const clean = String(baseName || 'Estrategia').trim().slice(0, 44);
  const existsStmt = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE name = ? COLLATE NOCASE');
  if (!existsStmt.get(clean)) return clean;
  for (let i = 2; i <= 99; i += 1) {
    const candidate = `${clean} (${i})`.slice(0, 50);
    if (!existsStmt.get(candidate)) return candidate;
  }
  return `${clean.slice(0, 38)} ${Date.now().toString().slice(-6)}`;
}

function parseOptionalCap(val, label) {
  if (val === undefined || val === null || val === '') return { ok: true, value: null };
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0 || num > 100) {
    return { ok: false, error: `${label} debe ser un número entre 0 y 100.` };
  }
  return { ok: true, value: Math.round(num * 100) / 100 };
}

function parseRiskCapsInput(raw) {
  if (raw === null || raw === '') {
    return { ok: true, json: null, value: normalizeRiskCaps(null) };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Los topes de riesgo (risk_caps) deben ser un objeto.' };
  }
  const fields = [
    ['low_max_pct', 'El tope de riesgo Bajo'],
    ['moderate_max_pct', 'El tope de riesgo Moderado'],
    ['high_max_pct', 'El tope de riesgo Alto'],
    ['very_high_max_pct', 'El tope de riesgo Muy Alto'],
    ['high_and_very_high_max_pct', 'El tope acumulado Alto + Muy Alto']
  ];
  const out = {};
  let hasAny = false;
  for (const [key, label] of fields) {
    const parsed = parseOptionalCap(raw[key], label);
    if (!parsed.ok) return parsed;
    out[key] = parsed.value;
    if (parsed.value !== null) hasAny = true;
  }
  return { ok: true, json: hasAny ? JSON.stringify(out) : null, value: out };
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
// GET /api/cartera/strategy/templates
// -------------------------------------------------------------
router.get('/templates', (req, res) => {
  try {
    return res.json({ success: true, data: listStrategyTemplates() });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// Custom Role Groups CRUD (/api/cartera/strategy/roles)
// -------------------------------------------------------------
router.get('/roles', (req, res) => {
  try {
    let profileId = getActiveStrategyProfileId();
    if (req.query.profile_id !== undefined && req.query.profile_id !== '') {
      const pid = Number(req.query.profile_id);
      if (!Number.isInteger(pid) || pid <= 0) {
        return res.status(400).json({ success: false, error: 'ID de perfil inválido.' });
      }
      const exists = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE id = ?').get(pid);
      if (!exists) {
        return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
      }
      profileId = pid;
    }
    return res.json({ success: true, data: loadEffectiveRoles(profileId) });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/roles', (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 40) {
      return res.status(400).json({ success: false, error: 'El nombre del rol es obligatorio (máximo 40 caracteres).' });
    }
    const slug = normalizeRoleSlug(req.body?.slug, name);
    if (!slug) {
      return res.status(400).json({ success: false, error: 'El identificador (slug) del rol es inválido.' });
    }
    const color = req.body?.color !== undefined ? String(req.body.color).trim() : '#3b82f6';
    if (!isValidHexColor(color)) {
      return res.status(400).json({ success: false, error: 'Color inválido. Usá formato hexadecimal #RRGGBB.' });
    }
    const behavior = req.body?.behavior !== undefined ? String(req.body.behavior).trim() : 'structural';
    if (!ROLE_BEHAVIORS.includes(behavior)) {
      return res.status(400).json({ success: false, error: 'Comportamiento inválido (usá structural, tactical o discarded).' });
    }
    let sortOrder = 10;
    if (req.body?.sort_order !== undefined && req.body.sort_order !== null && req.body.sort_order !== '') {
      const parsed = Number(req.body.sort_order);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return res.status(400).json({ success: false, error: 'El orden debe ser un entero mayor o igual a 0.' });
      }
      sortOrder = parsed;
    }

    const targetProfileId = req.body?.profile_id ? Number(req.body.profile_id) : ensureActiveStrategyProfileId();
    let createdId;
    try {
      withTransaction(() => {
        materializeDefaultRolesIfEmpty(targetProfileId);
        const clash = db.prepare('SELECT id FROM cartera_role_groups WHERE profile_id = ? AND slug = ? COLLATE NOCASE').get(targetProfileId, slug);
        if (clash) {
          const e = new Error('Ya existe un rol con ese identificador en este perfil.');
          e.status = 409;
          throw e;
        }
        const info = db.prepare(`
          INSERT INTO cartera_role_groups (profile_id, slug, name, color, behavior, sort_order)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(targetProfileId, slug, name, color, behavior, sortOrder);
        createdId = Number(info.lastInsertRowid);
      });
    } catch (err) {
      if (err.status === 409) {
        return res.status(409).json({ success: false, error: err.message });
      }
      throw err;
    }

    const created = loadEffectiveRoles(targetProfileId).find((r) => r.id === createdId);
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/roles/:id', (req, res) => {
  try {
    const rawId = Number(req.params.id);
    let current = db.prepare('SELECT * FROM cartera_role_groups WHERE id = ?').get(rawId);

    // If user edits a virtual default role before any role was persisted, materialize defaults first
    if (!current && rawId < 0) {
      const virtualDef = DEFAULT_ROLE_GROUPS.find((r) => r.id === rawId);
      if (virtualDef) {
        const targetProfileId = req.body?.profile_id ? Number(req.body.profile_id) : ensureActiveStrategyProfileId();
        withTransaction(() => {
          materializeDefaultRolesIfEmpty(targetProfileId);
        });
        current = db.prepare('SELECT * FROM cartera_role_groups WHERE profile_id = ? AND slug = ? COLLATE NOCASE').get(targetProfileId, virtualDef.slug);
      }
    }

    if (!current) {
      return res.status(404).json({ success: false, error: 'Rol estratégico no encontrado.' });
    }

    let name = current.name;
    if (req.body?.name !== undefined) {
      const raw = typeof req.body.name === 'string' ? req.body.name.trim() : '';
      if (!raw || raw.length > 40) {
        return res.status(400).json({ success: false, error: 'El nombre del rol es obligatorio (máximo 40 caracteres).' });
      }
      name = raw;
    }

    let color = current.color;
    if (req.body?.color !== undefined) {
      const raw = String(req.body.color).trim();
      if (!isValidHexColor(raw)) {
        return res.status(400).json({ success: false, error: 'Color inválido. Usá formato hexadecimal #RRGGBB.' });
      }
      color = raw;
    }

    let behavior = current.behavior;
    if (req.body?.behavior !== undefined) {
      const raw = String(req.body.behavior).trim();
      if (!ROLE_BEHAVIORS.includes(raw)) {
        return res.status(400).json({ success: false, error: 'Comportamiento inválido (usá structural, tactical o discarded).' });
      }
      behavior = raw;
    }

    let sortOrder = current.sort_order ?? 0;
    if (req.body?.sort_order !== undefined && req.body.sort_order !== null && req.body.sort_order !== '') {
      const parsed = Number(req.body.sort_order);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return res.status(400).json({ success: false, error: 'El orden debe ser un entero mayor o igual a 0.' });
      }
      sortOrder = parsed;
    }

    db.prepare(`
      UPDATE cartera_role_groups
      SET name = ?, color = ?, behavior = ?, sort_order = ?
      WHERE id = ?
    `).run(name, color, behavior, sortOrder, current.id);

    const updated = loadEffectiveRoles(current.profile_id).find((r) => r.id === current.id);
    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/roles/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM cartera_role_groups WHERE id = ?').get(id);
    if (!current) {
      return res.status(404).json({ success: false, error: 'Rol estratégico no encontrado.' });
    }

    const inUseCount = Number(
      db.prepare('SELECT COUNT(*) AS c FROM cartera_categories WHERE profile_id = ? AND LOWER(role_group) = LOWER(?)').get(current.profile_id, current.slug)?.c || 0
    );
    const reassignTo = typeof (req.query?.reassign_to ?? req.body?.reassign_to) === 'string'
      ? String(req.query?.reassign_to ?? req.body?.reassign_to).trim()
      : '';

    if (inUseCount > 0 && !reassignTo) {
      return res.status(409).json({
        success: false,
        error: `Hay ${inUseCount} bloque(s) usando este rol. Reasignálos o indicá reassign_to para borrarlo.`
      });
    }

    if (reassignTo) {
      if (reassignTo.toLowerCase() === current.slug.toLowerCase()) {
        return res.status(400).json({ success: false, error: 'El rol destino de reasignación debe ser distinto.' });
      }
      const targetExists = db.prepare('SELECT slug FROM cartera_role_groups WHERE profile_id = ? AND slug = ? COLLATE NOCASE').get(current.profile_id, reassignTo);
      const isDefault = DEFAULT_ROLE_GROUPS.some((r) => r.slug === reassignTo.toLowerCase());
      if (!targetExists && !isDefault) {
        return res.status(400).json({ success: false, error: 'El rol destino de reasignación no existe.' });
      }
    }

    withTransaction(() => {
      if (inUseCount > 0 && reassignTo) {
        db.prepare('UPDATE cartera_categories SET role_group = ? WHERE profile_id = ? AND LOWER(role_group) = LOWER(?)')
          .run(reassignTo, current.profile_id, current.slug);
      }
      db.prepare('DELETE FROM cartera_role_groups WHERE id = ?').run(id);
    });

    return res.json({ success: true, data: { id, slug: current.slug, reassigned_count: inUseCount } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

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
    const reservations = loadReservationsAll();

    // Virtual template mode when no profiles exist in DB (zero DB writes)
    if (profiles.length === 0) {
      const { portfolio, rate, arsPerUsd, usdtRate } = buildPortfolioForStrategy(base, rateType, null);
      const requestedTpl = typeof req.query.template_id === 'string' && req.query.template_id.trim()
        ? req.query.template_id.trim()
        : 'core_satellite';
      const tplDef = getStrategyTemplate(requestedTpl) || getStrategyTemplate('core_satellite');
      const virtualState = buildVirtualTemplateState(tplDef.id);

      let selectedProfile = virtualState.profile;
      if (req.query.profile_id !== undefined && req.query.profile_id !== '') {
        const pid = Number(req.query.profile_id);
        const found = virtualState.profiles.find((p) => p.id === pid);
        if (found) selectedProfile = found;
      }

      const overview = computeStrategyOverview({
        portfolio,
        categories: virtualState.categories,
        roles: virtualState.roles,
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
          is_virtual_template: true,
          template_id: tplDef.id,
          templates: listStrategyTemplates(),
          roles: virtualState.roles,
          profile: selectedProfile,
          profiles: virtualState.profiles,
          rate_type: rateType,
          rate: rate ? { date: rate.date, ars_per_usd: rate.ars_per_usd } : null,
          overview,
          playbook: loadStrategyPlaybook(null)
        },
        warnings: overview.warnings
      });
    }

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

    const { portfolio, rate, arsPerUsd, usdtRate } = buildPortfolioForStrategy(base, rateType, selectedProfile?.id);
    const categories = loadCategoriesForProfile(selectedProfile?.id);
    const roles = loadEffectiveRoles(selectedProfile?.id);

    const overview = computeStrategyOverview({
      portfolio,
      categories,
      roles,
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
        is_virtual_template: false,
        template_id: null,
        templates: listStrategyTemplates(),
        roles,
        profile: selectedProfile,
        profiles,
        rate_type: rateType,
        rate: rate ? { date: rate.date, ars_per_usd: rate.ars_per_usd } : null,
        overview,
        playbook: loadStrategyPlaybook(selectedProfile?.id)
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

// POST /api/cartera/strategy/profiles/from-template (literal before :id)
router.post('/profiles/from-template', (req, res) => {
  try {
    const templateId = typeof req.body?.template_id === 'string' && req.body.template_id.trim()
      ? req.body.template_id.trim()
      : 'core_satellite';
    const isBlank = templateId === 'blank';
    const tpl = isBlank ? null : getStrategyTemplate(templateId);
    if (!isBlank && !tpl) {
      return res.status(400).json({ success: false, error: 'Plantilla de estrategia no encontrada.' });
    }

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (rawName.length > 50) {
      return res.status(400).json({ success: false, error: 'El nombre del perfil debe tener como máximo 50 caracteres.' });
    }
    let profileName;
    if (rawName) {
      const clash = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE name = ? COLLATE NOCASE').get(rawName);
      if (clash) {
        return res.status(409).json({ success: false, error: 'Ya existe un perfil con ese nombre.' });
      }
      profileName = rawName;
    } else {
      profileName = generateUniqueProfileName(isBlank ? 'Estrategia en blanco' : tpl.name);
    }

    const hasAny = db.prepare('SELECT COUNT(*) AS c FROM cartera_strategy_profiles').get().c > 0;
    const shouldActivate = !hasAny || parseBoolInt(req.body?.activate, 0) === 1;
    const autoAssign = parseBoolInt(req.body?.auto_assign_open_positions, 0) === 1;
    const prevActiveId = getActiveStrategyProfileId();

    const primaryTplProfile = tpl?.profiles?.find((p) => p.is_active === 1) || tpl?.profiles?.[0] || {
      band_margin_pct: 0.5,
      max_single_asset_block_pct: null,
      max_single_asset_portfolio_pct: null,
      cash_min_pct: 0,
      cash_max_pct: 0,
      notes: null,
      targets: {}
    };

    let newProfileId;
    let warnings = [];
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
        profileName,
        shouldActivate ? 1 : 0,
        primaryTplProfile.band_margin_pct ?? 0.5,
        primaryTplProfile.max_single_asset_block_pct ?? null,
        primaryTplProfile.max_single_asset_portfolio_pct ?? null,
        primaryTplProfile.cash_min_pct ?? 0,
        primaryTplProfile.cash_max_pct ?? 0,
        primaryTplProfile.notes ?? null
      );
      newProfileId = Number(info.lastInsertRowid);

      const insRole = db.prepare(`
        INSERT OR IGNORE INTO cartera_role_groups (profile_id, slug, name, color, behavior, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const r of tpl?.roles || DEFAULT_ROLE_GROUPS) {
        insRole.run(newProfileId, r.slug, r.name, r.color, r.behavior, r.sort_order ?? 0);
      }

      const catIdsByName = new Map();
      if (!isBlank && Array.isArray(tpl.categories)) {
        const insCat = db.prepare(`
          INSERT INTO cartera_categories (profile_id, name, color, parent_id, role_group, sort_order)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        const upsertTarget = db.prepare(`
          INSERT OR IGNORE INTO cartera_strategy_targets (profile_id, category_id, min_pct, target_pct, max_pct)
          VALUES (?, ?, ?, ?, ?)
        `);
        const childTargets = [];

        for (const d of tpl.categories) {
          const cInfo = insCat.run(newProfileId, d.name, d.color, null, d.role_group, d.sort_order ?? 0);
          const cid = Number(cInfo.lastInsertRowid);
          catIdsByName.set(d.name.toLowerCase(), cid);

          if (Array.isArray(d.children)) {
            for (const ch of d.children) {
              const chInfo = insCat.run(newProfileId, ch.name, ch.color, cid, d.role_group, ch.sort_order ?? 0);
              const chId = Number(chInfo.lastInsertRowid);
              catIdsByName.set(ch.name.toLowerCase(), chId);
              childTargets.push({ id: chId, min: ch.min, target: ch.target, max: ch.max });
            }
          }
        }

        for (const [blockName, [minP, tgtP, maxP]] of Object.entries(primaryTplProfile.targets || {})) {
          const cid = catIdsByName.get(blockName.toLowerCase());
          if (cid) upsertTarget.run(newProfileId, cid, minP, tgtP, maxP);
        }
        for (const ch of childTargets) {
          upsertTarget.run(newProfileId, ch.id, ch.min, ch.target, ch.max);
        }
      }

      if (autoAssign && prevActiveId) {
        const prevAssignments = db.prepare(`
          SELECT pa.asset_id, pa.conviction_tier, pa.exit_rule, pa.notes, c.name AS cat_name
          FROM cartera_profile_assets pa
          LEFT JOIN cartera_categories c ON c.id = pa.category_id
          WHERE pa.profile_id = ?
        `).all(prevActiveId);
        const insPA = db.prepare(`
          INSERT OR IGNORE INTO cartera_profile_assets (profile_id, asset_id, category_id, conviction_tier, exit_rule, notes)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const row of prevAssignments) {
          const matchedCatId = row.cat_name ? (catIdsByName.get(String(row.cat_name).toLowerCase()) ?? null) : null;
          if (matchedCatId !== null || row.conviction_tier || row.exit_rule) {
            insPA.run(newProfileId, row.asset_id, matchedCatId, row.conviction_tier ?? null, row.exit_rule ?? null, row.notes ?? null);
          }
        }
      }

      if (shouldActivate && hasAny) {
        warnings = reconcileCashReservationsForProfile(newProfileId);
      }
    });

    const created = loadProfilesWithTargets().find((p) => p.id === newProfileId);
    return res.status(201).json({
      success: true,
      data: {
        profile: created,
        roles: loadEffectiveRoles(newProfileId),
        categories: loadCategoriesForProfile(newProfileId)
      },
      warnings
    });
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
    let riskCapsJson = null;
    if (req.body?.risk_caps !== undefined) {
      const parsedCaps = parseRiskCapsInput(req.body.risk_caps);
      if (!parsedCaps.ok) return res.status(400).json({ success: false, error: parsedCaps.error });
      riskCapsJson = parsedCaps.json;
    }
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
          max_single_asset_portfolio_pct, cash_min_pct, cash_max_pct, notes, risk_caps_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        name,
        shouldActivate ? 1 : 0,
        margin.value,
        maxBlock.value,
        maxPort.value,
        cashMin.value,
        cashMax.value,
        notes,
        riskCapsJson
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
    let riskCapsJson = current.risk_caps_json ?? null;
    if (req.body?.risk_caps !== undefined) {
      const parsedCaps = parseRiskCapsInput(req.body.risk_caps);
      if (!parsedCaps.ok) return res.status(400).json({ success: false, error: parsedCaps.error });
      riskCapsJson = parsedCaps.json;
    }

    db.prepare(`
      UPDATE cartera_strategy_profiles
      SET name = ?, band_margin_pct = ?, max_single_asset_block_pct = ?,
          max_single_asset_portfolio_pct = ?, cash_min_pct = ?, cash_max_pct = ?,
          notes = ?, risk_caps_json = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(name, margin.value, maxBlock.value, maxPort.value, cashMin.value, cashMax.value, notes, riskCapsJson, id);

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

router.post('/profiles/:id/clone', (req, res) => {
  try {
    const sourceId = Number(req.params.id);
    const source = db.prepare('SELECT * FROM cartera_strategy_profiles WHERE id = ?').get(sourceId);
    if (!source) {
      return res.status(404).json({ success: false, error: 'Perfil de estrategia origen no encontrado.' });
    }

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const cloneName = rawName || generateUniqueProfileName(`${source.name} (Copia)`);
    if (cloneName.length > 50) {
      return res.status(400).json({ success: false, error: 'El nombre del perfil debe tener como máximo 50 caracteres.' });
    }
    const clash = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE name = ? COLLATE NOCASE').get(cloneName);
    if (clash) {
      return res.status(409).json({ success: false, error: 'Ya existe un perfil con ese nombre.' });
    }

    let clonedId;
    withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO cartera_strategy_profiles (
          name, is_active, band_margin_pct, max_single_asset_block_pct,
          max_single_asset_portfolio_pct, cash_min_pct, cash_max_pct, notes, playbook_json, risk_caps_json
        ) VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        cloneName,
        source.band_margin_pct,
        source.max_single_asset_block_pct,
        source.max_single_asset_portfolio_pct,
        source.cash_min_pct,
        source.cash_max_pct,
        source.notes,
        source.playbook_json ?? null,
        source.risk_caps_json ?? null
      );
      clonedId = Number(info.lastInsertRowid);

      // Clone roles
      const srcRoles = db.prepare('SELECT * FROM cartera_role_groups WHERE profile_id = ? ORDER BY sort_order ASC, id ASC').all(sourceId);
      const insRole = db.prepare(`
        INSERT OR IGNORE INTO cartera_role_groups (profile_id, slug, name, color, behavior, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const r of srcRoles) {
        insRole.run(clonedId, r.slug, r.name, r.color, r.behavior, r.sort_order);
      }

      // Clone 2-level categories remapping parent_id
      const srcCats = db.prepare('SELECT * FROM cartera_categories WHERE profile_id = ? ORDER BY id ASC').all(sourceId);
      const insCat = db.prepare(`
        INSERT INTO cartera_categories (profile_id, name, color, parent_id, role_group, sort_order, exit_rule, default_risk_level)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const catIdMap = new Map();
      for (const c of srcCats.filter((x) => x.parent_id == null)) {
        const cInfo = insCat.run(clonedId, c.name, c.color, null, c.role_group, c.sort_order, c.exit_rule ?? null, c.default_risk_level ?? null);
        catIdMap.set(c.id, Number(cInfo.lastInsertRowid));
      }
      for (const c of srcCats.filter((x) => x.parent_id != null)) {
        const cInfo = insCat.run(clonedId, c.name, c.color, catIdMap.get(c.parent_id) ?? null, c.role_group, c.sort_order, c.exit_rule ?? null, c.default_risk_level ?? null);
        catIdMap.set(c.id, Number(cInfo.lastInsertRowid));
      }

      // Clone targets remapping category_id
      const srcTargets = db.prepare('SELECT * FROM cartera_strategy_targets WHERE profile_id = ?').all(sourceId);
      const insTarget = db.prepare(`
        INSERT OR IGNORE INTO cartera_strategy_targets (profile_id, category_id, min_pct, target_pct, max_pct)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const t of srcTargets) {
        const mappedCat = catIdMap.get(t.category_id);
        if (mappedCat !== undefined) {
          insTarget.run(clonedId, mappedCat, t.min_pct, t.target_pct, t.max_pct);
        }
      }

      // Clone profile_assets remapping category_id
      const srcAssets = db.prepare('SELECT * FROM cartera_profile_assets WHERE profile_id = ?').all(sourceId);
      const insPA = db.prepare(`
        INSERT OR IGNORE INTO cartera_profile_assets (profile_id, asset_id, category_id, model_weight_pct, conviction_tier, exit_rule, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const pa of srcAssets) {
        const mappedCat = pa.category_id != null ? (catIdMap.get(pa.category_id) ?? null) : null;
        insPA.run(clonedId, pa.asset_id, mappedCat, pa.model_weight_pct ?? null, pa.conviction_tier ?? null, pa.exit_rule ?? null, pa.notes ?? null);
      }
    });

    const cloned = loadProfilesWithTargets().find((p) => p.id === clonedId);
    return res.status(201).json({ success: true, data: cloned });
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

    let warnings = [];
    withTransaction(() => {
      db.prepare('UPDATE cartera_strategy_profiles SET is_active = 0').run();
      db.prepare("UPDATE cartera_strategy_profiles SET is_active = 1, updated_at = datetime('now') WHERE id = ?").run(id);
      warnings = reconcileCashReservationsForProfile(id);
    });

    const updated = loadProfilesWithTargets().find((p) => p.id === id);
    return res.json({ success: true, data: updated, warnings });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/cartera/strategy/profiles/:id/assets
router.get('/profiles/:id/assets', (req, res) => {
  try {
    const id = Number(req.params.id);
    const profile = db.prepare('SELECT * FROM cartera_strategy_profiles WHERE id = ?').get(id);
    if (!profile) {
      return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
    }

    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const { portfolio } = buildPortfolioForStrategy(base, rateType, id);
    const realByAsset = new Map();
    for (const r of portfolio.rows || []) {
      realByAsset.set(r.asset_id, {
        in_portfolio: true,
        real_weight_pct: r.weight !== null && r.weight !== undefined ? Math.round(r.weight * 10000) / 100 : 0,
        real_value_base: r.value_base ?? null
      });
    }

    const catalogAssets = listCarteraAssets({ includeInactive: false, profileId: id });
    const categories = loadCategoriesForProfile(id);
    let sumModelWeightPct = 0;

    const items = catalogAssets.map((a) => {
      const real = realByAsset.get(a.id) || { in_portfolio: false, real_weight_pct: 0, real_value_base: 0 };
      const primary = (a.listings || []).find((l) => l.is_primary === 1) || (a.listings || [])[0] || null;
      const mw = a.model_weight_pct !== null && a.model_weight_pct !== undefined ? Number(a.model_weight_pct) : null;
      if (mw !== null && Number.isFinite(mw)) sumModelWeightPct += mw;
      return {
        asset_id: a.id,
        ticker: primary?.ticker || a.name,
        name: a.name,
        asset_class: a.asset_class,
        sector: a.sector || null,
        category_id: a.category_id ?? null,
        category_name: a.category?.name || null,
        category_color: a.category?.color || null,
        model_weight_pct: mw,
        conviction_tier: a.conviction_tier ?? null,
        exit_rule: a.exit_rule ?? null,
        in_portfolio: real.in_portfolio,
        real_weight_pct: real.real_weight_pct,
        real_value_base: real.real_value_base
      };
    });

    return res.json({
      success: true,
      data: {
        profile_id: id,
        profile_name: profile.name,
        is_active: Boolean(profile.is_active),
        base,
        sum_model_weight_pct: Math.round(sumModelWeightPct * 100) / 100,
        categories,
        items
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/cartera/strategy/profiles/:id/assets
router.put('/profiles/:id/assets', (req, res) => {
  try {
    const id = Number(req.params.id);
    const profile = db.prepare('SELECT * FROM cartera_strategy_profiles WHERE id = ?').get(id);
    if (!profile) {
      return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
    }

    // Optional action: copy classification from another profile matching category names
    if (req.body?.copy_from_profile_id !== undefined && req.body.copy_from_profile_id !== null && req.body.copy_from_profile_id !== '') {
      const fromId = Number(req.body.copy_from_profile_id);
      if (!Number.isInteger(fromId) || fromId === id) {
        return res.status(400).json({ success: false, error: 'Elegí otro perfil válido desde el cual copiar.' });
      }
      const fromProf = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE id = ?').get(fromId);
      if (!fromProf) {
        return res.status(404).json({ success: false, error: 'Perfil origen no encontrado.' });
      }
      const targetCats = loadCategoriesForProfile(id);
      const targetCatByName = new Map(targetCats.map((c) => [String(c.name).toLowerCase(), c.id]));
      const srcRows = db.prepare(`
        SELECT pa.asset_id, pa.model_weight_pct, pa.conviction_tier, pa.exit_rule, pa.notes, c.name AS cat_name
        FROM cartera_profile_assets pa
        LEFT JOIN cartera_categories c ON c.id = pa.category_id
        WHERE pa.profile_id = ?
      `).all(fromId);

      let copiedCount = 0;
      withTransaction(() => {
        for (const r of srcRows) {
          const mappedCat = r.cat_name ? (targetCatByName.get(String(r.cat_name).toLowerCase()) ?? null) : null;
          upsertProfileAsset(id, r.asset_id, {
            category_id: mappedCat,
            model_weight_pct: r.model_weight_pct ?? null,
            conviction_tier: r.conviction_tier ?? null,
            exit_rule: r.exit_rule ?? null,
            notes: r.notes ?? null
          });
          if (profile.is_active) {
            db.prepare("UPDATE cartera_assets SET category_id = ?, conviction_tier = ?, exit_rule = ?, updated_at = datetime('now') WHERE id = ?")
              .run(mappedCat, r.conviction_tier ?? null, r.exit_rule ?? null, r.asset_id);
          }
          copiedCount += 1;
        }
      });

      return res.json({ success: true, data: { profile_id: id, copied_count: copiedCount } });
    }

    const rawItems = req.body?.items;
    if (!Array.isArray(rawItems)) {
      return res.status(400).json({ success: false, error: 'Enviá una lista de asignaciones (items).' });
    }

    const validAssets = new Set(db.prepare('SELECT id FROM cartera_assets').all().map((a) => a.id));
    const validCats = new Set(db.prepare('SELECT id FROM cartera_categories WHERE profile_id = ?').all(id).map((c) => c.id));
    const parsedItems = [];

    for (const item of rawItems) {
      const assetId = Number(item?.asset_id);
      if (!Number.isInteger(assetId) || !validAssets.has(assetId)) {
        return res.status(400).json({ success: false, error: 'Uno de los activos indicados no existe.' });
      }

      let catId = null;
      if (item?.category_id !== undefined && item.category_id !== null && item.category_id !== '') {
        const cid = Number(item.category_id);
        if (!Number.isInteger(cid) || !validCats.has(cid)) {
          return res.status(400).json({ success: false, error: 'Una de las categorías indicadas no pertenece a este perfil.' });
        }
        catId = cid;
      }

      let modelWeight = null;
      if (item?.model_weight_pct !== undefined && item.model_weight_pct !== null && item.model_weight_pct !== '') {
        const mw = Number(item.model_weight_pct);
        if (!Number.isFinite(mw) || mw < 0 || mw > 100) {
          return res.status(400).json({ success: false, error: 'El peso modelo debe estar entre 0 y 100.' });
        }
        modelWeight = Math.round(mw * 100) / 100;
      }

      let tier = null;
      if (item?.conviction_tier !== undefined && item.conviction_tier !== null && item.conviction_tier !== '') {
        if (!CONVICTION_TIERS.includes(item.conviction_tier)) {
          return res.status(400).json({ success: false, error: 'Nivel de convicción inválido (usá tier_1, tier_2 o tier_3).' });
        }
        tier = item.conviction_tier;
      }

      const exitRule = item?.exit_rule !== undefined ? cleanText(item.exit_rule, 1000) : undefined;
      const notes = item?.notes !== undefined ? cleanText(item.notes, 500) : undefined;

      parsedItems.push({
        asset_id: assetId,
        category_id: catId,
        model_weight_pct: modelWeight,
        conviction_tier: tier,
        exit_rule: exitRule,
        notes
      });
    }

    // Validate total model_weight_pct <= 100.01 across entire profile
    const existingWeights = db.prepare('SELECT asset_id, model_weight_pct FROM cartera_profile_assets WHERE profile_id = ?').all(id);
    const weightMap = new Map(existingWeights.map((r) => [r.asset_id, Number(r.model_weight_pct) || 0]));
    for (const item of parsedItems) {
      weightMap.set(item.asset_id, item.model_weight_pct ?? 0);
    }
    let totalModelWeight = 0;
    for (const w of weightMap.values()) totalModelWeight += w;
    if (totalModelWeight > 100.01) {
      return res.status(400).json({
        success: false,
        error: `La suma de pesos modelo (${totalModelWeight.toFixed(2)}%) no puede superar 100%.`
      });
    }

    withTransaction(() => {
      for (const item of parsedItems) {
        const fields = {
          category_id: item.category_id,
          model_weight_pct: item.model_weight_pct,
          conviction_tier: item.conviction_tier
        };
        if (item.exit_rule !== undefined) fields.exit_rule = item.exit_rule;
        if (item.notes !== undefined) fields.notes = item.notes;
        upsertProfileAsset(id, item.asset_id, fields);

        if (profile.is_active) {
          if (item.exit_rule !== undefined) {
            db.prepare("UPDATE cartera_assets SET category_id = ?, conviction_tier = ?, exit_rule = ?, updated_at = datetime('now') WHERE id = ?")
              .run(item.category_id, item.conviction_tier, item.exit_rule, item.asset_id);
          } else {
            db.prepare("UPDATE cartera_assets SET category_id = ?, conviction_tier = ?, updated_at = datetime('now') WHERE id = ?")
              .run(item.category_id, item.conviction_tier, item.asset_id);
          }
        }
      }
      db.prepare("UPDATE cartera_strategy_profiles SET updated_at = datetime('now') WHERE id = ?").run(id);
    });

    return res.json({
      success: true,
      data: {
        profile_id: id,
        updated_count: parsedItems.length,
        sum_model_weight_pct: Math.round(totalModelWeight * 100) / 100
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/cartera/strategy/profiles/:id/transition
router.get('/profiles/:id/transition', (req, res) => {
  try {
    const id = Number(req.params.id);
    const profile = loadProfilesWithTargets().find((p) => p.id === id);
    if (!profile) {
      return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
    }

    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const excludeTactical = parseBoolInt(req.query.exclude_tactical, 0) === 1;
    const includeDiscarded = parseBoolInt(req.query.include_discarded, 0) === 1;

    const { portfolio, arsPerUsd, usdtRate } = buildPortfolioForStrategy(base, rateType, id);
    const categories = loadCategoriesForProfile(id);
    const roles = loadEffectiveRoles(id);
    const reservations = loadReservationsAll();

    const targetOverview = computeStrategyOverview({
      portfolio,
      categories,
      roles,
      profile,
      targets: profile.targets || [],
      reservations,
      arsPerUsd,
      usdtRate,
      base,
      excludeTactical,
      includeDiscarded
    });

    const profileAssets = listCarteraAssets({ includeInactive: false, profileId: id })
      .filter((a) => a.model_weight_pct !== null && a.model_weight_pct !== undefined)
      .map((a) => {
        const primary = (a.listings || []).find((l) => l.is_primary === 1) || (a.listings || [])[0] || null;
        return {
          asset_id: a.id,
          ticker: primary?.ticker || a.name,
          name: a.name,
          category_id: a.category_id ?? null,
          category_name: a.category?.name || 'Sin clasificar',
          model_weight_pct: a.model_weight_pct
        };
      });

    const transition = computeProfileTransition({
      portfolio,
      targetOverview,
      targetProfile: profile,
      profileAssets
    });

    return res.json({
      success: true,
      data: transition,
      warnings: targetOverview.warnings
    });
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

    const validCats = new Set(db.prepare('SELECT id FROM cartera_categories WHERE profile_id = ?').all(id).map((c) => c.id));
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
    const requestedTpl = typeof req.body?.template_id === 'string' && req.body.template_id.trim()
      ? req.body.template_id.trim()
      : 'core_satellite';
    const tpl = getStrategyTemplate(requestedTpl);
    if (!tpl) {
      return res.status(400).json({ success: false, error: 'Plantilla de estrategia no encontrada.' });
    }

    withTransaction(() => {
      // Check if there is an active profile that actually has categories/targets
      const existingActive = db.prepare('SELECT id, name FROM cartera_strategy_profiles WHERE is_active = 1 LIMIT 1').get();
      let hasNonEmptyActive = false;
      if (existingActive) {
        const catCnt = db.prepare('SELECT COUNT(*) AS c FROM cartera_categories WHERE profile_id = ?').get(existingActive.id).c;
        const tgtCnt = db.prepare('SELECT COUNT(*) AS c FROM cartera_strategy_targets WHERE profile_id = ?').get(existingActive.id).c;
        hasNonEmptyActive = catCnt > 0 || tgtCnt > 0;
        if (!hasNonEmptyActive && existingActive.name === 'Principal') {
          db.prepare('DELETE FROM cartera_strategy_profiles WHERE id = ?').run(existingActive.id);
        }
      }

      const findProf = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE name = ? COLLATE NOCASE');
      const insProf = db.prepare(`
        INSERT INTO cartera_strategy_profiles (
          name, is_active, band_margin_pct, max_single_asset_block_pct,
          max_single_asset_portfolio_pct, cash_min_pct, cash_max_pct, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insRole = db.prepare(`
        INSERT OR IGNORE INTO cartera_role_groups (profile_id, slug, name, color, behavior, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const findCat = db.prepare('SELECT id FROM cartera_categories WHERE profile_id = ? AND name = ? COLLATE NOCASE');
      const insCat = db.prepare(`
        INSERT INTO cartera_categories (profile_id, name, color, parent_id, role_group, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const upsertTarget = db.prepare(`
        INSERT OR IGNORE INTO cartera_strategy_targets (profile_id, category_id, min_pct, target_pct, max_pct)
        VALUES (?, ?, ?, ?, ?)
      `);

      for (const p of tpl.profiles) {
        let profId;
        const existing = findProf.get(p.name);
        if (existing) {
          profId = existing.id;
        } else {
          const makeActive = !hasNonEmptyActive && p.is_active === 1 ? 1 : 0;
          if (makeActive) {
            db.prepare('UPDATE cartera_strategy_profiles SET is_active = 0').run();
            hasNonEmptyActive = true;
          }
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

        // Persist roles scoped to this profile
        for (const r of tpl.roles || DEFAULT_ROLE_GROUPS) {
          insRole.run(profId, r.slug, r.name, r.color, r.behavior, r.sort_order ?? 0);
        }

        // Persist 2-level categories scoped to this profile
        const catIds = {};
        const childTargets = [];
        for (const d of tpl.categories) {
          const existingCat = findCat.get(profId, d.name);
          if (existingCat) {
            catIds[d.name] = existingCat.id;
            db.prepare('UPDATE cartera_categories SET role_group = ?, sort_order = ? WHERE id = ? AND parent_id IS NULL')
              .run(d.role_group, d.sort_order, existingCat.id);
          } else {
            const info = insCat.run(profId, d.name, d.color, null, d.role_group, d.sort_order);
            catIds[d.name] = Number(info.lastInsertRowid);
          }

          if (Array.isArray(d.children)) {
            const parentId = catIds[d.name];
            for (const ch of d.children) {
              const existingCh = findCat.get(profId, ch.name);
              if (existingCh) {
                catIds[ch.name] = existingCh.id;
              } else {
                const info = insCat.run(profId, ch.name, ch.color, parentId, d.role_group, ch.sort_order);
                catIds[ch.name] = Number(info.lastInsertRowid);
              }
              childTargets.push({ name: ch.name, min: ch.min, target: ch.target, max: ch.max });
            }
          }
        }

        for (const [blockName, [minP, tgtP, maxP]] of Object.entries(p.targets || {})) {
          if (catIds[blockName]) {
            upsertTarget.run(profId, catIds[blockName], minP, tgtP, maxP);
          }
        }
        for (const ch of childTargets) {
          if (catIds[ch.name]) {
            upsertTarget.run(profId, catIds[ch.name], ch.min, ch.target, ch.max);
          }
        }
      }
    });

    const activeId = getActiveStrategyProfileId();
    return res.status(201).json({
      success: true,
      data: {
        template_id: tpl.id,
        roles: loadEffectiveRoles(activeId),
        categories: loadCategoriesForProfile(activeId),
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
// Playbook & Roadmap (per-profile in cartera_strategy_profiles.playbook_json)
// -------------------------------------------------------------
router.get('/playbook', (req, res) => {
  try {
    let profileId = null;
    if (req.query.profile_id !== undefined && req.query.profile_id !== '') {
      const pid = Number(req.query.profile_id);
      if (!Number.isInteger(pid) || pid <= 0) {
        return res.status(400).json({ success: false, error: 'ID de perfil inválido.' });
      }
      const exists = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE id = ?').get(pid);
      if (!exists) {
        return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
      }
      profileId = pid;
    }
    return res.json({ success: true, data: loadStrategyPlaybook(profileId) });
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
    const rawPid = req.query.profile_id ?? req.body?.profile_id;
    let targetProfileId = getActiveStrategyProfileId();
    if (rawPid !== undefined && rawPid !== null && rawPid !== '') {
      const pid = Number(rawPid);
      if (!Number.isInteger(pid) || pid <= 0) {
        return res.status(400).json({ success: false, error: 'ID de perfil inválido.' });
      }
      const exists = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE id = ?').get(pid);
      if (!exists) {
        return res.status(404).json({ success: false, error: 'Perfil de estrategia no encontrado.' });
      }
      targetProfileId = pid;
    }

    const serialized = JSON.stringify(parsed.value);
    if (targetProfileId !== null) {
      db.prepare("UPDATE cartera_strategy_profiles SET playbook_json = ?, updated_at = datetime('now') WHERE id = ?")
        .run(serialized, targetProfileId);
    } else {
      db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
        .run(PLAYBOOK_SETTING_KEY, serialized);
    }
    return res.json({ success: true, data: parsed.value });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

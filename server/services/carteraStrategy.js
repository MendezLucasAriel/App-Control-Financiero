import { toBase } from './fx.js';

// Pure Core-Satellite strategy engine (no DB).
// All percentages in inputs/outputs are in percentage points (0..100), e.g. 42.5 means 42.5%.

export const ROLE_GROUPS = ['risk', 'defense', 'tactical', 'discarded'];
export const ROLE_BEHAVIORS = ['structural', 'tactical', 'discarded'];
export const RISK_LEVELS = ['low', 'moderate', 'high', 'very_high'];
export const RISK_LEVEL_LABELS = {
  low: 'Bajo',
  moderate: 'Moderado',
  high: 'Alto',
  very_high: 'Muy Alto'
};

export function normalizeRiskLevel(val) {
  if (typeof val !== 'string') return null;
  const clean = val.trim().toLowerCase();
  return RISK_LEVELS.includes(clean) ? clean : null;
}

// Deterministic cascade: asset override -> category default -> parent category default -> unclassified.
export function resolveEffectiveRiskLevel(asset, category = null, parentCategory = null) {
  const assetRisk = normalizeRiskLevel(asset?.risk_level);
  if (assetRisk) return { level: assetRisk, source: 'asset' };

  const catRisk = normalizeRiskLevel(category?.default_risk_level ?? asset?.category?.default_risk_level);
  if (catRisk) return { level: catRisk, source: 'category' };

  const parentRisk = normalizeRiskLevel(
    parentCategory?.default_risk_level
    ?? category?.parent?.default_risk_level
    ?? asset?.category?.parent?.default_risk_level
  );
  if (parentRisk) return { level: parentRisk, source: 'parent_category' };

  return { level: null, source: 'unclassified' };
}

export function normalizeRiskCaps(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = null;
    }
  }
  const pick = (key) => {
    const v = obj && typeof obj === 'object' ? obj[key] : null;
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
  };
  return {
    low_max_pct: pick('low_max_pct'),
    moderate_max_pct: pick('moderate_max_pct'),
    high_max_pct: pick('high_max_pct'),
    very_high_max_pct: pick('very_high_max_pct'),
    high_and_very_high_max_pct: pick('high_and_very_high_max_pct')
  };
}

export const DEFAULT_ROLE_GROUPS = [
  { id: -1, slug: 'risk', name: 'Riesgo / Crecimiento', color: '#3b82f6', behavior: 'structural', sort_order: 1 },
  { id: -2, slug: 'defense', name: 'Defensa / Estabilidad', color: '#10b981', behavior: 'structural', sort_order: 2 },
  { id: -3, slug: 'tactical', name: 'Táctico / Oportunista', color: '#64748b', behavior: 'tactical', sort_order: 3 },
  { id: -4, slug: 'discarded', name: 'Descartado / Archivo', color: '#475569', behavior: 'discarded', sort_order: 4 }
];

export const STRATEGY_TEMPLATES = [
  {
    id: 'core_satellite',
    name: 'Core-Satellite 80/20',
    description: 'Núcleo indexado global + Satélite de convicción con 5 sub-factores, asimétrico, oro y estabilizador.',
    roles: DEFAULT_ROLE_GROUPS.map(({ slug, name, color, behavior, sort_order }) => ({ slug, name, color, behavior, sort_order })),
    categories: [
      { name: 'Core', color: '#3b82f6', role_group: 'risk', sort_order: 1 },
      {
        name: 'Satélite',
        color: '#8b5cf6',
        role_group: 'risk',
        sort_order: 2,
        children: [
          { name: 'Calidad / Compounders', color: '#a855f7', sort_order: 1, min: 25, target: 30, max: 35 },
          { name: 'Tecnología y Plataformas', color: '#6366f1', sort_order: 2, min: 20, target: 25, max: 30 },
          { name: 'Defensivas / Anticíclicas', color: '#14b8a6', sort_order: 3, min: 15, target: 20, max: 25 },
          { name: 'Cíclicas / Reales', color: '#f97316', sort_order: 4, min: 10, target: 15, max: 20 },
          { name: 'Crecimiento Asimétrico / Emergentes', color: '#ec4899', sort_order: 5, min: 5, target: 10, max: 15 }
        ]
      },
      { name: 'Asimétrico', color: '#f59e0b', role_group: 'risk', sort_order: 3 },
      { name: 'Cobertura Real (Oro)', color: '#eab308', role_group: 'defense', sort_order: 4 },
      { name: 'Estabilizador', color: '#10b981', role_group: 'defense', sort_order: 5 },
      { name: 'Táctico', color: '#64748b', role_group: 'tactical', sort_order: 6 }
    ],
    profiles: [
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
    ]
  },
  {
    id: 'balanced_60_40',
    name: 'Balanceado 60/40',
    description: 'Clásico equilibrado: 60% renta variable global/calidad y 40% renta fija, cobertura real y liquidez.',
    roles: DEFAULT_ROLE_GROUPS.map(({ slug, name, color, behavior, sort_order }) => ({ slug, name, color, behavior, sort_order })),
    categories: [
      { name: 'Renta Variable Global', color: '#3b82f6', role_group: 'risk', sort_order: 1 },
      { name: 'Acciones Calidad', color: '#8b5cf6', role_group: 'risk', sort_order: 2 },
      { name: 'Renta Fija / Bonos', color: '#10b981', role_group: 'defense', sort_order: 3 },
      { name: 'Cobertura Real (Oro)', color: '#eab308', role_group: 'defense', sort_order: 4 },
      { name: 'Táctico', color: '#64748b', role_group: 'tactical', sort_order: 5 }
    ],
    profiles: [
      {
        name: 'Balanceado 60/40',
        is_active: 1,
        band_margin_pct: 1.0,
        max_single_asset_block_pct: 35,
        max_single_asset_portfolio_pct: 10,
        cash_min_pct: 5,
        cash_max_pct: 10,
        notes: 'Equilibrio entre crecimiento compuesto y estabilidad patrimonial.',
        targets: {
          'Renta Variable Global': [40, 45, 50],
          'Acciones Calidad': [10, 15, 20],
          'Renta Fija / Bonos': [25, 30, 35],
          'Cobertura Real (Oro)': [5, 10, 12.5],
          'Táctico': [0, 0, 0]
        }
      }
    ]
  },
  {
    id: 'aggressive_90_10',
    name: 'Agresivo 90/10',
    description: 'Horizonte largo (+10 años) enfocado en maximizar crecimiento con 90% activos de riesgo y 10% defensa.',
    roles: DEFAULT_ROLE_GROUPS.map(({ slug, name, color, behavior, sort_order }) => ({ slug, name, color, behavior, sort_order })),
    categories: [
      { name: 'Core Global', color: '#3b82f6', role_group: 'risk', sort_order: 1 },
      { name: 'Acciones Alta Convicción', color: '#8b5cf6', role_group: 'risk', sort_order: 2 },
      { name: 'Asimétrico / Cripto', color: '#f59e0b', role_group: 'risk', sort_order: 3 },
      { name: 'Defensa / Liquidez Táctica', color: '#10b981', role_group: 'defense', sort_order: 4 },
      { name: 'Táctico', color: '#64748b', role_group: 'tactical', sort_order: 5 }
    ],
    profiles: [
      {
        name: 'Agresivo 90/10',
        is_active: 1,
        band_margin_pct: 1.0,
        max_single_asset_block_pct: 45,
        max_single_asset_portfolio_pct: 20,
        cash_min_pct: 0,
        cash_max_pct: 5,
        notes: 'Orientado a crecimiento de largo plazo con tolerancia a volatilidad.',
        targets: {
          'Core Global': [40, 45, 50],
          'Acciones Alta Convicción': [25, 30, 35],
          'Asimétrico / Cripto': [10, 15, 20],
          'Defensa / Liquidez Táctica': [5, 10, 15],
          'Táctico': [0, 0, 0]
        }
      }
    ]
  },
  {
    id: 'all_weather',
    name: 'All-Weather',
    description: 'Inspirada en Ray Dalio: balancea crecimiento, inflación, deflación y tasas con baja volatilidad.',
    roles: DEFAULT_ROLE_GROUPS.map(({ slug, name, color, behavior, sort_order }) => ({ slug, name, color, behavior, sort_order })),
    categories: [
      { name: 'Acciones Globales', color: '#3b82f6', role_group: 'risk', sort_order: 1 },
      { name: 'Bonos Largo Plazo', color: '#10b981', role_group: 'defense', sort_order: 2 },
      { name: 'Bonos Mediano Plazo', color: '#14b8a6', role_group: 'defense', sort_order: 3 },
      { name: 'Oro', color: '#eab308', role_group: 'defense', sort_order: 4 },
      { name: 'Commodities / Reales', color: '#f97316', role_group: 'defense', sort_order: 5 }
    ],
    profiles: [
      {
        name: 'All-Weather',
        is_active: 1,
        band_margin_pct: 1.0,
        max_single_asset_block_pct: 40,
        max_single_asset_portfolio_pct: 15,
        cash_min_pct: 0,
        cash_max_pct: 5,
        notes: 'Cartera todoterreno para distintos ciclos macroeconómicos.',
        targets: {
          'Acciones Globales': [25, 30, 35],
          'Bonos Largo Plazo': [35, 40, 45],
          'Bonos Mediano Plazo': [12, 15, 18],
          Oro: [5, 7.5, 10],
          'Commodities / Reales': [5, 7.5, 10]
        }
      }
    ]
  },
  {
    id: 'bogleheads',
    name: 'Bogleheads (3 Fondos)',
    description: 'Simplicidad máxima indexada: acciones globales, mercados internacionales/emergentes y bonos de grado de inversión.',
    roles: DEFAULT_ROLE_GROUPS.map(({ slug, name, color, behavior, sort_order }) => ({ slug, name, color, behavior, sort_order })),
    categories: [
      { name: 'Acciones Desarrollados / US', color: '#3b82f6', role_group: 'risk', sort_order: 1 },
      { name: 'Acciones Internacionales / EM', color: '#6366f1', role_group: 'risk', sort_order: 2 },
      { name: 'Bonos Investment Grade', color: '#10b981', role_group: 'defense', sort_order: 3 }
    ],
    profiles: [
      {
        name: 'Bogleheads 3-Fund',
        is_active: 1,
        band_margin_pct: 1.0,
        max_single_asset_block_pct: 50,
        max_single_asset_portfolio_pct: 20,
        cash_min_pct: 0,
        cash_max_pct: 5,
        notes: 'Indexación pasiva de bajo costo con rebalanceo anual por bandas.',
        targets: {
          'Acciones Desarrollados / US': [45, 50, 55],
          'Acciones Internacionales / EM': [25, 30, 35],
          'Bonos Investment Grade': [15, 20, 25]
        }
      }
    ]
  }
];

export function getStrategyTemplate(templateId = 'core_satellite') {
  return STRATEGY_TEMPLATES.find((t) => t.id === templateId) || null;
}

export function listStrategyTemplates() {
  return STRATEGY_TEMPLATES.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    blocks_count: t.categories.length,
    profiles_count: t.profiles.length,
    roles: t.roles,
    categories: t.categories,
    profiles: t.profiles.map((p) => ({
      name: p.name,
      band_margin_pct: p.band_margin_pct,
      cash_min_pct: p.cash_min_pct,
      cash_max_pct: p.cash_max_pct,
      notes: p.notes
    }))
  }));
}

// Builds an in-memory virtual strategy state (negative synthetic IDs, zero DB writes).
export function buildVirtualTemplateState(templateId = 'core_satellite') {
  const tpl = getStrategyTemplate(templateId) || STRATEGY_TEMPLATES[0];
  let nextCatId = -100;
  const catIdByName = new Map();
  const categories = [];
  const childTargets = [];

  for (const top of tpl.categories) {
    const id = nextCatId--;
    catIdByName.set(top.name, id);
    categories.push({
      id,
      name: top.name,
      color: top.color,
      parent_id: null,
      role_group: top.role_group,
      sort_order: top.sort_order,
      exit_rule: null,
      default_risk_level: null
    });
    if (Array.isArray(top.children)) {
      for (const ch of top.children) {
        const chId = nextCatId--;
        catIdByName.set(ch.name, chId);
        categories.push({
          id: chId,
          name: ch.name,
          color: ch.color,
          parent_id: id,
          role_group: top.role_group,
          sort_order: ch.sort_order,
          exit_rule: null,
          default_risk_level: null
        });
        childTargets.push({
          category_id: chId,
          min_pct: ch.min,
          target_pct: ch.target,
          max_pct: ch.max
        });
      }
    }
  }

  let nextProfId = -10;
  const profiles = tpl.profiles.map((p) => {
    const pid = nextProfId--;
    const targets = [];
    for (const [blockName, [minP, tgtP, maxP]] of Object.entries(p.targets || {})) {
      const cid = catIdByName.get(blockName);
      if (cid !== undefined) {
        targets.push({ profile_id: pid, category_id: cid, min_pct: minP, target_pct: tgtP, max_pct: maxP });
      }
    }
    for (const ct of childTargets) {
      targets.push({ profile_id: pid, ...ct });
    }
    return {
      id: pid,
      name: p.name,
      is_active: Boolean(p.is_active),
      band_margin_pct: p.band_margin_pct,
      max_single_asset_block_pct: p.max_single_asset_block_pct,
      max_single_asset_portfolio_pct: p.max_single_asset_portfolio_pct,
      cash_min_pct: p.cash_min_pct,
      cash_max_pct: p.cash_max_pct,
      risk_caps: normalizeRiskCaps(null),
      notes: p.notes,
      targets
    };
  });

  const activeProfile = profiles.find((p) => p.is_active) || profiles[0];
  const roles = tpl.roles.map((r, idx) => ({ id: -(idx + 1), ...r, is_virtual: true }));

  return {
    template: tpl,
    roles,
    categories,
    profiles,
    profile: activeProfile,
    targets: activeProfile?.targets || []
  };
}

export function resolveRoleBehavior(roleSlug, roleMap) {
  if (!roleSlug) return 'structural';
  const entry = roleMap?.get(roleSlug) || roleMap?.get(String(roleSlug).toLowerCase());
  if (entry && ROLE_BEHAVIORS.includes(entry.behavior)) return entry.behavior;
  if (roleSlug === 'tactical') return 'tactical';
  if (roleSlug === 'discarded') return 'discarded';
  return 'structural';
}

const SINGLE_ASSET_CAP_CLASSES = new Set(['stock', 'cedear']);

const round2 = (n) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

export function evaluateStatus(actualPct, minPct, maxPct, roleGroup = 'risk', bandMarginPct = 0.5) {
  const actual = Number.isFinite(actualPct) ? actualPct : 0;
  const min = Number.isFinite(minPct) ? minPct : 0;
  const max = Number.isFinite(maxPct) ? maxPct : 0;

  if (roleGroup === 'tactical') {
    return actual > 0.0001 ? 'TEMPORAL' : 'CERRADO';
  }
  if (roleGroup === 'discarded') {
    return 'DESCARTADO';
  }
  if (max <= 0 && min <= 0) {
    return 'INFORMATIVO';
  }
  if (actual <= 0.0001 && max > 0) {
    return 'SIN_IMPLEMENTAR';
  }

  const rawMargin = Math.max(0, Number.isFinite(bandMarginPct) ? bandMarginPct : 0.5);
  const halfSpan = Math.max(0, (max - min) / 2 - 0.01);
  const m = Math.min(rawMargin, halfSpan);

  if (actual < min - m) return 'EN_CONSTRUCCION';
  if (actual <= min + m) return 'EN_PISO';
  if (actual < max - m) return 'EN_RANGO_IDEAL';
  if (actual <= max + m) return 'EN_TECHO';
  return 'SOBREPONDERADO';
}

export function computeStrategyOverview({
  portfolio,
  categories = [],
  roles = [],
  profile = null,
  targets = [],
  reservations = [],
  arsPerUsd = null,
  usdtRate = 1,
  base = 'USD',
  excludeTactical = false,
  includeDiscarded = false
}) {
  const warnings = [...(portfolio?.warnings || [])];
  const conv = (amount, currency) => toBase(amount, currency, base, arsPerUsd, usdtRate);

  const effectiveRoles = Array.isArray(roles) && roles.length > 0 ? roles : DEFAULT_ROLE_GROUPS;
  const roleBySlug = new Map();
  for (const r of DEFAULT_ROLE_GROUPS) roleBySlug.set(r.slug.toLowerCase(), r);
  for (const r of effectiveRoles) {
    if (r && r.slug) roleBySlug.set(String(r.slug).toLowerCase(), r);
  }
  const getBehavior = (slug) => resolveRoleBehavior(slug, roleBySlug);
  const getRoleMeta = (slug) => {
    const key = String(slug || 'risk').toLowerCase();
    const found = roleBySlug.get(key);
    if (found) return found;
    return { slug: key, name: slug || 'Sin rol', color: '#64748b', behavior: getBehavior(key), sort_order: 99 };
  };

  const bandMarginPct = profile?.band_margin_pct ?? 0.5;
  const maxBlockCapPct = profile?.max_single_asset_block_pct ?? null;
  const maxPortfolioCapPct = profile?.max_single_asset_portfolio_pct ?? null;
  const cashMinPct = profile?.cash_min_pct ?? 0;
  const cashMaxPct = profile?.cash_max_pct ?? 0;

  // Build 2-level category hierarchy
  const catById = new Map();
  const topCategories = [];
  const childrenByParent = new Map();

  for (const c of categories) {
    const item = {
      id: c.id,
      name: c.name,
      color: c.color || '#6366f1',
      parent_id: c.parent_id ?? null,
      role_group: c.role_group || 'risk',
      sort_order: c.sort_order ?? 0,
      exit_rule: c.exit_rule ?? null,
      default_risk_level: normalizeRiskLevel(c.default_risk_level)
    };
    catById.set(item.id, item);
  }

  for (const item of catById.values()) {
    if (item.parent_id && catById.has(item.parent_id)) {
      if (!childrenByParent.has(item.parent_id)) childrenByParent.set(item.parent_id, []);
      childrenByParent.get(item.parent_id).push(item);
    } else {
      topCategories.push(item);
    }
  }

  const sortCats = (a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name, 'es');
  topCategories.sort(sortCats);
  for (const list of childrenByParent.values()) list.sort(sortCats);

  // Target map by category_id
  const targetByCatId = new Map();
  for (const t of targets || []) {
    targetByCatId.set(t.category_id, {
      min_pct: Number(t.min_pct) || 0,
      target_pct: Number(t.target_pct) || 0,
      max_pct: Number(t.max_pct) || 0
    });
  }

  // Helper to resolve any category_id to its top-level block id
  const resolveTopBlockId = (categoryId) => {
    if (!categoryId) return null;
    const c = catById.get(categoryId);
    if (!c) return null;
    if (c.parent_id && catById.has(c.parent_id)) return c.parent_id;
    return c.id;
  };

  // Map own rows from portfolio
  const ownRows = portfolio?.rows || [];
  const rowsByTopBlock = new Map();
  const unclassifiedRows = [];
  const assetTopBlockMap = new Map();

  for (const r of ownRows) {
    const catId = r.category?.id ?? null;
    const topId = resolveTopBlockId(catId);
    if (topId !== null) {
      assetTopBlockMap.set(r.asset_id, topId);
      if (!rowsByTopBlock.has(topId)) rowsByTopBlock.set(topId, []);
      rowsByTopBlock.get(topId).push(r);
    } else {
      unclassifiedRows.push(r);
    }
  }

  // Process cash reservations (virtual, never touch account_movements)
  const cashByAccount = portfolio?.cash_by_account || [];
  const balanceByAccCur = new Map();
  for (const acc of cashByAccount) {
    balanceByAccCur.set(`${acc.account_id}:ARS`, acc.ARS || 0);
    balanceByAccCur.set(`${acc.account_id}:USD`, acc.USD || 0);
    balanceByAccCur.set(`${acc.account_id}:USDT`, acc.USDT || 0);
  }

  const sumReservedByAccCur = new Map();
  for (const res of reservations || []) {
    const key = `${res.account_id}:${res.currency}`;
    sumReservedByAccCur.set(key, (sumReservedByAccCur.get(key) || 0) + (Number(res.amount) || 0));
  }

  const reservedByAccountBase = new Map();
  const reservedByBlockBase = new Map();
  const reservedByAssetBase = new Map();
  let totalReservedBase = 0;
  let anyReservationMissingRate = false;
  let exceededCount = 0;

  const processedReservations = (reservations || []).map((res) => {
    const amountBase = conv(res.amount, res.currency);
    if (amountBase === null) anyReservationMissingRate = true;
    else totalReservedBase += amountBase;

    const accBal = balanceByAccCur.get(`${res.account_id}:${res.currency}`) ?? 0;
    const totalResInAccCur = sumReservedByAccCur.get(`${res.account_id}:${res.currency}`) || 0;
    const exceedsBalance = totalResInAccCur > accBal + 0.000001;
    if (exceedsBalance) exceededCount += 1;

    if (amountBase !== null) {
      reservedByAccountBase.set(res.account_id, (reservedByAccountBase.get(res.account_id) || 0) + amountBase);

      let destBlockId = null;
      if (res.target_category_id) {
        destBlockId = resolveTopBlockId(res.target_category_id);
      } else if (res.target_asset_id) {
        destBlockId = assetTopBlockMap.get(res.target_asset_id)
          ?? resolveTopBlockId(res.target_asset_category_id ?? null);
      }
      if (destBlockId !== null) {
        reservedByBlockBase.set(destBlockId, (reservedByBlockBase.get(destBlockId) || 0) + amountBase);
      }
      if (res.target_asset_id) {
        reservedByAssetBase.set(res.target_asset_id, (reservedByAssetBase.get(res.target_asset_id) || 0) + amountBase);
      }
    }

    return {
      ...res,
      amount_base: round2(amountBase),
      account_balance: accBal,
      exceeds_balance: exceedsBalance
    };
  });

  if (exceededCount > 0) {
    warnings.push(`${exceededCount} reserva(s) de cash superan el saldo real disponible en la cuenta.`);
  }
  if (anyReservationMissingRate) {
    warnings.push('Falta la cotización de referencia para convertir alguna reserva de cash.');
  }

  // Compute total denominator (optionally excluding tactical blocks)
  const rawTotalValue = portfolio?.summary?.total_value ?? null;
  let tacticalExcludedBase = 0;
  if (excludeTactical && rawTotalValue !== null) {
    for (const top of topCategories) {
      if (getBehavior(top.role_group) === 'tactical') {
        const bRows = rowsByTopBlock.get(top.id) || [];
        for (const r of bRows) {
          if (r.value_base !== null) tacticalExcludedBase += r.value_base;
        }
      }
    }
  }
  const denominatorBase = rawTotalValue !== null ? Math.max(0, rawTotalValue - tacticalExcludedBase) : null;
  const pctOfDenom = (val) => {
    if (denominatorBase === null || val === null) return null;
    if (denominatorBase <= 0) return 0;
    return (val / denominatorBase) * 100;
  };

  // Build Master Table blocks
  let discardedHiddenCount = 0;
  const blocks = [];
  let sumTargetPct = 0;
  let sumMinPct = 0;
  let sumMaxPct = 0;

  // For concentrations
  const eligibleSingleAssets = [];

  for (const top of topCategories) {
    const bRows = rowsByTopBlock.get(top.id) || [];
    const blockValue = bRows.some((r) => r.value_base === null)
      ? null
      : bRows.reduce((acc, r) => acc + (r.value_base || 0), 0);
    const roleBehavior = getBehavior(top.role_group);
    const roleMeta = getRoleMeta(top.role_group);

    if (excludeTactical && roleBehavior === 'tactical') {
      continue;
    }

    if (!includeDiscarded && roleBehavior === 'discarded' && (blockValue === null || blockValue <= 0.0001)) {
      discardedHiddenCount += 1;
      continue;
    }

    const target = targetByCatId.get(top.id) || { min_pct: 0, target_pct: 0, max_pct: 0 };
    if (roleBehavior === 'structural') {
      sumMinPct += target.min_pct;
      sumTargetPct += target.target_pct;
      sumMaxPct += target.max_pct;
    }

    const actualPct = pctOfDenom(blockValue);
    const status = evaluateStatus(actualPct ?? 0, target.min_pct, target.max_pct, roleBehavior, bandMarginPct);

    const deltaToTargetBase = denominatorBase !== null && blockValue !== null
      ? round2((target.target_pct / 100) * denominatorBase - blockValue)
      : null;
    const deltaToMinBase = denominatorBase !== null && blockValue !== null
      ? round2((target.min_pct / 100) * denominatorBase - blockValue)
      : null;
    const deltaToMaxBase = denominatorBase !== null && blockValue !== null
      ? round2((target.max_pct / 100) * denominatorBase - blockValue)
      : null;

    const blockAssets = bRows.map((r) => {
      const weightTotalPct = pctOfDenom(r.value_base);
      const weightBlockPct = blockValue && r.value_base !== null ? (r.value_base / blockValue) * 100 : 0;
      const isDirectChild = r.category?.parent_id === top.id;

      if (SINGLE_ASSET_CAP_CLASSES.has(r.asset_class)) {
        eligibleSingleAssets.push({
          asset_id: r.asset_id,
          ticker: r.ticker,
          name: r.name,
          asset_class: r.asset_class,
          block_id: top.id,
          block_name: top.name,
          value_base: round2(r.value_base),
          weight_portfolio_pct: round2(weightTotalPct),
          weight_block_pct: round2(weightBlockPct)
        });
      }

      return {
        asset_id: r.asset_id,
        ticker: r.ticker,
        name: r.name,
        asset_class: r.asset_class,
        category_id: r.category?.id ?? null,
        sub_block_name: isDirectChild ? r.category.name : null,
        value_base: round2(r.value_base),
        weight_total_pct: round2(weightTotalPct),
        weight_block_pct: round2(weightBlockPct),
        reserved_cash_base: round2(reservedByAssetBase.get(r.asset_id) || 0)
      };
    });

    // Sub-distribution base 100% if block has Level-2 children
    const children = childrenByParent.get(top.id) || [];
    const subBlocks = [];
    let unclassifiedInBlock = null;

    if (children.length > 0) {
      const childIds = new Set(children.map((ch) => ch.id));
      for (const ch of children) {
        const chRows = bRows.filter((r) => r.category?.id === ch.id);
        const chVal = chRows.some((r) => r.value_base === null)
          ? null
          : chRows.reduce((acc, r) => acc + (r.value_base || 0), 0);
        const internalPct = blockValue && chVal !== null ? (chVal / blockValue) * 100 : 0;
        const chTarget = targetByCatId.get(ch.id) || { min_pct: 0, target_pct: 0, max_pct: 0 };
        const chStatus = evaluateStatus(internalPct, chTarget.min_pct, chTarget.max_pct, roleBehavior, bandMarginPct);
        subBlocks.push({
          id: ch.id,
          name: ch.name,
          color: ch.color,
          parent_id: top.id,
          sort_order: ch.sort_order,
          exit_rule: ch.exit_rule,
          value_base: round2(chVal),
          internal_pct: round2(internalPct),
          portfolio_pct: round2(pctOfDenom(chVal)),
          min_pct: chTarget.min_pct,
          target_pct: chTarget.target_pct,
          max_pct: chTarget.max_pct,
          status: chStatus,
          assets: chRows.map((r) => ({
            asset_id: r.asset_id,
            ticker: r.ticker,
            name: r.name,
            value_base: round2(r.value_base),
            internal_pct: blockValue && r.value_base !== null ? round2((r.value_base / blockValue) * 100) : 0
          }))
        });
      }

      const directParentRows = bRows.filter((r) => !childIds.has(r.category?.id));
      if (directParentRows.length > 0) {
        const dpVal = directParentRows.some((r) => r.value_base === null)
          ? null
          : directParentRows.reduce((acc, r) => acc + (r.value_base || 0), 0);
        unclassifiedInBlock = {
          value_base: round2(dpVal),
          internal_pct: blockValue && dpVal !== null ? round2((dpVal / blockValue) * 100) : 0,
          assets: directParentRows.map((r) => ({
            asset_id: r.asset_id,
            ticker: r.ticker,
            name: r.name,
            value_base: round2(r.value_base)
          }))
        };
      }
    }

    blocks.push({
      id: top.id,
      name: top.name,
      color: top.color,
      role_group: top.role_group,
      role_behavior: roleBehavior,
      role_name: roleMeta.name,
      role_color: roleMeta.color,
      sort_order: top.sort_order,
      exit_rule: top.exit_rule,
      value_base: round2(blockValue),
      actual_pct: round2(actualPct),
      min_pct: target.min_pct,
      target_pct: target.target_pct,
      max_pct: target.max_pct,
      status,
      delta_to_target_base: deltaToTargetBase,
      delta_to_min_base: deltaToMinBase,
      delta_to_max_base: deltaToMaxBase,
      reserved_cash_base: round2(reservedByBlockBase.get(top.id) || 0),
      assets: blockAssets,
      sub_blocks: subBlocks,
      unclassified_in_block: unclassifiedInBlock
    });
  }

  // Unclassified own holdings (no category_id)
  let unclassified = null;
  if (unclassifiedRows.length > 0) {
    const uncValue = unclassifiedRows.some((r) => r.value_base === null)
      ? null
      : unclassifiedRows.reduce((acc, r) => acc + (r.value_base || 0), 0);
    const uncPct = pctOfDenom(uncValue);
    for (const r of unclassifiedRows) {
      if (SINGLE_ASSET_CAP_CLASSES.has(r.asset_class)) {
        eligibleSingleAssets.push({
          asset_id: r.asset_id,
          ticker: r.ticker,
          name: r.name,
          asset_class: r.asset_class,
          block_id: null,
          block_name: 'Sin clasificar',
          value_base: round2(r.value_base),
          weight_portfolio_pct: round2(pctOfDenom(r.value_base)),
          weight_block_pct: uncValue && r.value_base !== null ? round2((r.value_base / uncValue) * 100) : 0
        });
      }
    }
    unclassified = {
      value_base: round2(uncValue),
      actual_pct: round2(uncPct),
      assets: unclassifiedRows.map((r) => ({
        asset_id: r.asset_id,
        ticker: r.ticker,
        name: r.name,
        asset_class: r.asset_class,
        value_base: round2(r.value_base),
        weight_total_pct: round2(pctOfDenom(r.value_base))
      }))
    };
  }

  // Cash / Liquidity separate row
  const totalCashBase = portfolio?.summary?.cash_base ?? null;
  const cashActualPct = pctOfDenom(totalCashBase);
  const cashStatus = cashMaxPct > 0
    ? evaluateStatus(cashActualPct ?? 0, cashMinPct, cashMaxPct, 'defense', bandMarginPct)
    : 'INFORMATIVO';
  const freeCashBase = totalCashBase !== null && !anyReservationMissingRate
    ? round2(totalCashBase - totalReservedBase)
    : null;

  const cashByAccountRows = cashByAccount.map((acc) => {
    const resBase = reservedByAccountBase.get(acc.account_id) || 0;
    const accCashBase = acc.cash_base;
    return {
      account_id: acc.account_id,
      account_name: acc.account_name,
      ARS: acc.ARS,
      USD: acc.USD,
      USDT: acc.USDT,
      cash_base: round2(accCashBase),
      reserved_base: round2(resBase),
      free_base: accCashBase !== null ? round2(accCashBase - resBase) : null
    };
  });

  const cashRow = {
    total_cash_base: round2(totalCashBase),
    actual_pct: round2(cashActualPct),
    min_pct: cashMinPct,
    max_pct: cashMaxPct,
    status: cashStatus,
    free_cash_base: freeCashBase,
    reserved_cash_base: anyReservationMissingRate ? null : round2(totalReservedBase),
    by_account: cashByAccountRows,
    reservations: processedReservations
  };

  // Concentrations 1: Single-asset double cap (stocks & cedears only; ETFs exempt)
  const singleAssetAlerts = [];
  const topSingleAssets = eligibleSingleAssets
    .map((item) => {
      const exceedsBlock = maxBlockCapPct !== null && item.weight_block_pct !== null && item.weight_block_pct > maxBlockCapPct;
      const exceedsPortfolio = maxPortfolioCapPct !== null && item.weight_portfolio_pct !== null && item.weight_portfolio_pct > maxPortfolioCapPct;
      const entry = {
        ...item,
        exceeds_block_cap: exceedsBlock,
        exceeds_portfolio_cap: exceedsPortfolio
      };
      if (exceedsBlock || exceedsPortfolio) {
        singleAssetAlerts.push(entry);
      }
      return entry;
    })
    .sort((a, b) => (b.weight_portfolio_pct ?? -Infinity) - (a.weight_portfolio_pct ?? -Infinity));

  // Concentrations 2: Double sector exposure (direct stocks/cedears + ETF look-through)
  const sectorMap = new Map();
  const etfsMissingLookthrough = [];

  const addSector = (name, directAdd, etfAdd) => {
    const key = name || 'Sin sector';
    const cur = sectorMap.get(key) || { sector: key, direct_pct: 0, etf_lookthrough_pct: 0 };
    cur.direct_pct += directAdd;
    cur.etf_lookthrough_pct += etfAdd;
    sectorMap.set(key, cur);
  };

  for (const r of ownRows) {
    const topId = resolveTopBlockId(r.category?.id ?? null);
    const topCat = topId ? catById.get(topId) : null;
    if (excludeTactical && topCat && getBehavior(topCat.role_group) === 'tactical') continue;

    const wPct = pctOfDenom(r.value_base);
    if (wPct === null || wPct <= 0) continue;

    if (SINGLE_ASSET_CAP_CLASSES.has(r.asset_class)) {
      addSector(r.sector || 'Sin sector', wPct, 0);
    } else if (r.asset_class === 'etf') {
      const sw = r.sector_weights;
      if (sw && typeof sw === 'object' && Object.keys(sw).length > 0) {
        for (const [secName, secWeightInEtf] of Object.entries(sw)) {
          const num = Number(secWeightInEtf);
          if (Number.isFinite(num) && num > 0) {
            addSector(secName, 0, wPct * (num / 100));
          }
        }
      } else {
        etfsMissingLookthrough.push({
          asset_id: r.asset_id,
          ticker: r.ticker,
          name: r.name,
          weight_portfolio_pct: round2(wPct)
        });
      }
    }
  }

  const sectorRows = [...sectorMap.values()]
    .map((s) => ({
      sector: s.sector,
      direct_pct: round2(s.direct_pct),
      etf_lookthrough_pct: round2(s.etf_lookthrough_pct),
      estimated_total_pct: round2(s.direct_pct + s.etf_lookthrough_pct)
    }))
    .sort((a, b) => (b.estimated_total_pct ?? 0) - (a.estimated_total_pct ?? 0));

  // Concentrations 3: Risk exposure (4 closed levels + unclassified + separate cash row + combined high cap)
  const riskCaps = normalizeRiskCaps(profile?.risk_caps ?? profile?.risk_caps_json ?? null);
  const riskBuckets = {};
  for (const lvl of RISK_LEVELS) {
    riskBuckets[lvl] = { value_base: 0, has_null_value: false, assets: [] };
  }
  const uncRiskBucket = { value_base: 0, has_null_value: false, assets: [] };

  for (const r of ownRows) {
    const catId = r.category?.id ?? null;
    const topId = resolveTopBlockId(catId);
    const topCat = topId ? catById.get(topId) : null;
    if (excludeTactical && topCat && getBehavior(topCat.role_group) === 'tactical') continue;

    const catObj = catId ? (catById.get(catId) || r.category || null) : null;
    const parentObj = catObj?.parent_id ? (catById.get(catObj.parent_id) || r.category?.parent || null) : null;
    const resolved = resolveEffectiveRiskLevel(r, catObj, parentObj);
    const targetBucket = resolved.level ? riskBuckets[resolved.level] : uncRiskBucket;

    if (r.value_base === null || r.value_base === undefined) {
      targetBucket.has_null_value = true;
    } else {
      targetBucket.value_base += r.value_base;
    }

    targetBucket.assets.push({
      asset_id: r.asset_id,
      ticker: r.ticker,
      name: r.name,
      value_base: round2(r.value_base),
      weight_portfolio_pct: round2(pctOfDenom(r.value_base)),
      risk_source: resolved.source,
      block_name: topCat ? topCat.name : 'Sin clasificar'
    });
  }

  const riskAlerts = [];
  const riskRows = RISK_LEVELS.map((level) => {
    const b = riskBuckets[level];
    const valBase = b.has_null_value ? null : b.value_base;
    const actualPct = round2(pctOfDenom(valBase));
    const maxPct = riskCaps[`${level}_max_pct`] ?? null;
    const exceedsCap = maxPct !== null && actualPct !== null && actualPct > maxPct + 0.0001;
    b.assets.sort((a, x) => (x.weight_portfolio_pct ?? -Infinity) - (a.weight_portfolio_pct ?? -Infinity));

    if (exceedsCap) {
      riskAlerts.push({
        type: 'level',
        level,
        label: RISK_LEVEL_LABELS[level],
        actual_pct: actualPct,
        max_pct: maxPct,
        excess_pct: round2(actualPct - maxPct)
      });
    }

    return {
      level,
      label: RISK_LEVEL_LABELS[level],
      value_base: round2(valBase),
      actual_pct: actualPct,
      max_pct: maxPct,
      exceeds_cap: exceedsCap,
      assets_count: b.assets.length,
      assets: b.assets
    };
  });

  let unclassifiedRisk = null;
  if (uncRiskBucket.assets.length > 0) {
    const uncValBase = uncRiskBucket.has_null_value ? null : uncRiskBucket.value_base;
    uncRiskBucket.assets.sort((a, x) => (x.weight_portfolio_pct ?? -Infinity) - (a.weight_portfolio_pct ?? -Infinity));
    unclassifiedRisk = {
      value_base: round2(uncValBase),
      actual_pct: round2(pctOfDenom(uncValBase)),
      assets_count: uncRiskBucket.assets.length,
      assets: uncRiskBucket.assets
    };
  }

  const highValRaw = riskBuckets.high.has_null_value ? null : riskBuckets.high.value_base;
  const veryHighValRaw = riskBuckets.very_high.has_null_value ? null : riskBuckets.very_high.value_base;
  const combinedHighValRaw = (highValRaw !== null && veryHighValRaw !== null) ? highValRaw + veryHighValRaw : null;
  const combinedHighPct = round2(pctOfDenom(combinedHighValRaw));
  const combinedHighMax = riskCaps.high_and_very_high_max_pct ?? null;
  const combinedHighExceeds = combinedHighMax !== null && combinedHighPct !== null && combinedHighPct > combinedHighMax + 0.0001;
  if (combinedHighExceeds) {
    riskAlerts.push({
      type: 'combined_high',
      level: 'high_and_very_high',
      label: 'Alto + Muy Alto',
      actual_pct: combinedHighPct,
      max_pct: combinedHighMax,
      excess_pct: round2(combinedHighPct - combinedHighMax)
    });
  }

  const riskConcentration = {
    caps: riskCaps,
    rows: riskRows,
    unclassified: unclassifiedRisk,
    cash_row: {
      value_base: round2(totalCashBase),
      actual_pct: round2(cashActualPct)
    },
    combined_high: {
      actual_pct: combinedHighPct,
      value_base: round2(combinedHighValRaw),
      max_pct: combinedHighMax,
      exceeds_cap: combinedHighExceeds
    },
    alerts: riskAlerts
  };

  // Dynamic role summary (aggregates visible blocks by their role slug)
  const roleSummaryMap = new Map();
  for (const r of effectiveRoles) {
    if (r.behavior === 'discarded' && !includeDiscarded) continue;
    if (r.behavior === 'tactical' && excludeTactical) continue;
    roleSummaryMap.set(String(r.slug).toLowerCase(), {
      slug: r.slug,
      name: r.name,
      color: r.color || '#3b82f6',
      behavior: r.behavior || 'structural',
      sort_order: r.sort_order ?? 0,
      actual_pct: 0,
      target_pct: 0,
      min_pct: 0,
      max_pct: 0,
      value_base: 0,
      blocks_count: 0
    });
  }
  for (const b of blocks) {
    const key = String(b.role_group || 'risk').toLowerCase();
    if (!roleSummaryMap.has(key)) {
      const meta = getRoleMeta(key);
      roleSummaryMap.set(key, {
        slug: meta.slug,
        name: meta.name,
        color: meta.color || '#64748b',
        behavior: meta.behavior || 'structural',
        sort_order: meta.sort_order ?? 99,
        actual_pct: 0,
        target_pct: 0,
        min_pct: 0,
        max_pct: 0,
        value_base: 0,
        blocks_count: 0
      });
    }
    const entry = roleSummaryMap.get(key);
    entry.actual_pct += b.actual_pct || 0;
    entry.target_pct += b.target_pct || 0;
    entry.min_pct += b.min_pct || 0;
    entry.max_pct += b.max_pct || 0;
    entry.value_base += b.value_base || 0;
    entry.blocks_count += 1;
  }
  const roleSummary = [...roleSummaryMap.values()]
    .filter((r) => r.blocks_count > 0 || r.behavior === 'structural')
    .map((r) => ({
      ...r,
      actual_pct: round2(r.actual_pct),
      target_pct: round2(r.target_pct),
      min_pct: round2(r.min_pct),
      max_pct: round2(r.max_pct),
      value_base: round2(r.value_base)
    }))
    .sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name, 'es'));

  return {
    totals: {
      base,
      total_value_base: round2(rawTotalValue),
      denominator_base: round2(denominatorBase),
      tactical_excluded_base: round2(tacticalExcludedBase),
      exclude_tactical: Boolean(excludeTactical),
      include_discarded: Boolean(includeDiscarded),
      discarded_hidden_count: discardedHiddenCount,
      sum_min_pct: round2(sumMinPct),
      sum_target_pct: round2(sumTargetPct),
      sum_max_pct: round2(sumMaxPct),
      band_margin_pct: bandMarginPct
    },
    role_summary: roleSummary,
    blocks,
    unclassified,
    cash_row: cashRow,
    concentrations: {
      single_asset: {
        max_block_pct: maxBlockCapPct,
        max_portfolio_pct: maxPortfolioCapPct,
        alerts: singleAssetAlerts,
        top_assets: topSingleAssets
      },
      sectors: {
        rows: sectorRows,
        etfs_missing_lookthrough: etfsMissingLookthrough
      },
      risk: riskConcentration
    },
    warnings
  };
}

// Pure transition simulator: compares real portfolio against target profile's blocks and optional model asset weights.
export function computeProfileTransition({
  portfolio,
  targetOverview,
  targetProfile = null,
  profileAssets = []
} = {}) {
  const base = targetOverview?.totals?.base || portfolio?.summary?.base || 'USD';
  const totalBase = Number.isFinite(targetOverview?.totals?.denominator_base)
    ? targetOverview.totals.denominator_base
    : (Number.isFinite(portfolio?.summary?.total_value) ? portfolio.summary.total_value : 0);
  const rawMargin = Math.max(0, Number.isFinite(targetProfile?.band_margin_pct) ? targetProfile.band_margin_pct : 0.5);

  const blockRows = [];
  let totalBuyBase = 0;
  let totalSellBase = 0;
  let blocksUnderweight = 0;
  let blocksInBand = 0;
  let blocksOverweight = 0;

  for (const b of targetOverview?.blocks || []) {
    const actualVal = Number.isFinite(b.value_base) ? b.value_base : 0;
    const actualPct = Number.isFinite(b.actual_pct) ? b.actual_pct : 0;
    const minPct = Number.isFinite(b.min_pct) ? b.min_pct : 0;
    const targetPct = Number.isFinite(b.target_pct) ? b.target_pct : 0;
    const maxPct = Number.isFinite(b.max_pct) ? b.max_pct : 0;

    if (b.role_behavior === 'discarded' && actualVal <= 0.0001 && targetPct <= 0) continue;

    const halfSpan = Math.max(0, (maxPct - minPct) / 2 - 0.01);
    const m = Math.min(rawMargin, halfSpan);
    const bandMinEff = round2(Math.max(0, minPct - m));
    const bandMaxEff = round2(Math.min(100, maxPct + m));

    let status = 'in_band';
    if (maxPct <= 0 && minPct <= 0 && targetPct <= 0) {
      status = actualPct > 0.01 ? 'overweight' : 'in_band';
    } else if (actualPct < bandMinEff - 0.0001) {
      status = 'underweight';
    } else if (actualPct > bandMaxEff + 0.0001) {
      status = 'overweight';
    }

    if (status === 'underweight') blocksUnderweight += 1;
    else if (status === 'overweight') blocksOverweight += 1;
    else blocksInBand += 1;

    const deltaPct = round2(targetPct - actualPct);
    const deltaAmount = totalBase > 0 ? round2((targetPct / 100) * totalBase - actualVal) : 0;
    const action = deltaAmount > 0.01 ? 'buy' : (deltaAmount < -0.01 ? 'sell' : 'hold');
    if (deltaAmount > 0) totalBuyBase += deltaAmount;
    else if (deltaAmount < 0) totalSellBase += Math.abs(deltaAmount);

    blockRows.push({
      id: b.id,
      name: b.name,
      color: b.color,
      role_group: b.role_group,
      role_name: b.role_name,
      is_unclassified: false,
      actual_value_base: round2(actualVal),
      actual_pct: round2(actualPct),
      min_pct: round2(minPct),
      target_pct: round2(targetPct),
      max_pct: round2(maxPct),
      band_min_eff: bandMinEff,
      band_max_eff: bandMaxEff,
      status,
      delta_pct_to_target: deltaPct,
      delta_amount_base: deltaAmount,
      action
    });
  }

  let unclassifiedVal = 0;
  let unclassifiedPct = 0;
  if (targetOverview?.unclassified && (targetOverview.unclassified.value_base > 0.0001 || (targetOverview.unclassified.assets || []).length > 0)) {
    unclassifiedVal = Number.isFinite(targetOverview.unclassified.value_base) ? targetOverview.unclassified.value_base : 0;
    unclassifiedPct = Number.isFinite(targetOverview.unclassified.actual_pct) ? targetOverview.unclassified.actual_pct : 0;
    if (unclassifiedVal > 0.01) {
      totalSellBase += unclassifiedVal;
      blocksOverweight += 1;
    }
    blockRows.push({
      id: null,
      name: 'Sin clasificar en este perfil',
      color: '#64748b',
      role_group: 'unclassified',
      role_name: 'Sin clasificar',
      is_unclassified: true,
      actual_value_base: round2(unclassifiedVal),
      actual_pct: round2(unclassifiedPct),
      min_pct: 0,
      target_pct: 0,
      max_pct: 0,
      band_min_eff: 0,
      band_max_eff: 0,
      status: unclassifiedPct > 0.01 ? 'overweight' : 'in_band',
      delta_pct_to_target: round2(-unclassifiedPct),
      delta_amount_base: round2(-unclassifiedVal),
      action: unclassifiedVal > 0.01 ? 'sell' : 'hold'
    });
  }

  // Asset-level comparison when model_weight_pct is defined on profileAssets
  const realByAssetId = new Map();
  for (const r of portfolio?.rows || []) {
    const val = Number.isFinite(r.value_base) ? r.value_base : 0;
    const pct = totalBase > 0 ? (val / totalBase) * 100 : 0;
    realByAssetId.set(r.asset_id, {
      asset_id: r.asset_id,
      ticker: r.ticker,
      name: r.name,
      actual_value_base: val,
      actual_pct: pct
    });
  }

  const profileAssetById = new Map();
  let sumModelWeightPct = 0;
  let hasModelWeights = false;
  for (const pa of profileAssets || []) {
    const aid = pa.asset_id ?? pa.id;
    if (!aid) continue;
    const mw = pa.model_weight_pct !== null && pa.model_weight_pct !== undefined && Number.isFinite(Number(pa.model_weight_pct))
      ? Number(pa.model_weight_pct)
      : null;
    if (mw !== null && mw > 0) {
      hasModelWeights = true;
      sumModelWeightPct += mw;
    }
    profileAssetById.set(aid, { ...pa, asset_id: aid, model_weight_pct: mw });
  }

  const assetRows = [];
  if (hasModelWeights) {
    const allAssetIds = new Set([...profileAssetById.keys(), ...realByAssetId.keys()]);
    for (const aid of allAssetIds) {
      const pa = profileAssetById.get(aid);
      const real = realByAssetId.get(aid);
      const modelPct = pa?.model_weight_pct ?? 0;
      const actualVal = real?.actual_value_base ?? 0;
      const actualPct = real?.actual_pct ?? 0;
      if (modelPct <= 0 && actualVal <= 0.0001) continue;

      const deltaPct = round2(modelPct - actualPct);
      const deltaAmount = totalBase > 0 ? round2((modelPct / 100) * totalBase - actualVal) : 0;
      const action = deltaAmount > 0.01 ? 'buy' : (deltaAmount < -0.01 ? 'sell' : 'hold');
      let status = 'in_band';
      if (deltaPct > 0.5) status = 'underweight';
      else if (deltaPct < -0.5) status = 'overweight';

      assetRows.push({
        asset_id: aid,
        ticker: pa?.ticker || real?.ticker || `#${aid}`,
        name: pa?.name || real?.name || '',
        category_id: pa?.category_id ?? pa?.category?.id ?? null,
        category_name: pa?.category_name || pa?.category?.name || 'Sin clasificar',
        actual_value_base: round2(actualVal),
        actual_pct: round2(actualPct),
        model_weight_pct: round2(modelPct),
        delta_pct_to_target: deltaPct,
        delta_amount_base: deltaAmount,
        status,
        action
      });
    }
    assetRows.sort((a, b) => Math.abs(b.delta_amount_base || 0) - Math.abs(a.delta_amount_base || 0));
  }

  const turnoverBase = round2((totalBuyBase + totalSellBase) / 2);
  const turnoverPct = totalBase > 0 ? round2((turnoverBase / totalBase) * 100) : 0;

  return {
    profile: targetProfile ? { id: targetProfile.id, name: targetProfile.name, is_active: Boolean(targetProfile.is_active) } : null,
    summary: {
      base,
      total_value_base: round2(totalBase),
      total_buy_base: round2(totalBuyBase),
      total_sell_base: round2(totalSellBase),
      turnover_base: turnoverBase,
      turnover_pct: turnoverPct,
      unclassified_value_base: round2(unclassifiedVal),
      unclassified_pct: round2(unclassifiedPct),
      blocks_underweight: blocksUnderweight,
      blocks_in_band: blocksInBand,
      blocks_overweight: blocksOverweight,
      has_model_weights: hasModelWeights,
      sum_model_weight_pct: round2(sumModelWeightPct)
    },
    blocks: blockRows,
    assets: assetRows
  };
}

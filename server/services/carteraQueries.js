import { db } from '../db.js';
import { pickBestPrice, buildFundamentals } from './carteraFundamentals.js';
import { replayPositions, valuatePosition } from './positions.js';
import { getLatestRate } from './accountQueries.js';
import { normalizeRiskLevel, resolveEffectiveRiskLevel } from './carteraStrategy.js';

// Listings of several assets, grouped by asset id.
function listingsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT id, asset_id, ticker, exchange, currency, figi, provider_symbol, is_primary, default_account_id
    FROM cartera_listings
    WHERE asset_id IN (${assetIds.map(() => '?').join(', ')})
    ORDER BY is_primary DESC, id ASC
  `).all(...assetIds);
  for (const r of rows) (result[r.asset_id] ||= []).push(r);
  return result;
}

// Watchlists of several assets, grouped by asset id: [{ id, name, note, target_buy_price }].
function watchlistsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT i.asset_id, w.id, w.name, i.note, i.target_buy_price
    FROM cartera_watchlist_items i JOIN cartera_watchlists w ON w.id = i.watchlist_id
    WHERE i.asset_id IN (${assetIds.map(() => '?').join(', ')})
    ORDER BY w.name COLLATE NOCASE ASC
  `).all(...assetIds);
  for (const r of rows) {
    (result[r.asset_id] ||= []).push({
      id: r.id,
      name: r.name,
      note: r.note,
      target_buy_price: r.target_buy_price ?? null
    });
  }
  return result;
}

// Price rows of several listings, grouped by listing id.
function pricesByListing(listingIds) {
  const result = {};
  if (listingIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT listing_id, source, price, currency, as_of, prev_close, change_pct, fetched_at
    FROM cartera_prices WHERE listing_id IN (${listingIds.map(() => '?').join(', ')})
  `).all(...listingIds);
  for (const r of rows) (result[r.listing_id] ||= []).push(r);
  return result;
}

// Total trade count per asset id (across all its listings).
function tradeCountsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT l.asset_id, COUNT(t.id) AS trade_count
    FROM cartera_trades t
    JOIN cartera_listings l ON l.id = t.listing_id
    WHERE l.asset_id IN (${assetIds.map(() => '?').join(', ')})
    GROUP BY l.asset_id
  `).all(...assetIds);
  for (const r of rows) result[r.asset_id] = r.trade_count;
  return result;
}

// Latest snapshot per kind ('overview' | 'statements') of several assets: { [assetId]: { overview, statements } }.
export function latestFundamentalsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT f.* FROM cartera_fundamentals f
    WHERE f.asset_id IN (${assetIds.map(() => '?').join(', ')})
      AND f.id = (
        SELECT f2.id FROM cartera_fundamentals f2
        WHERE f2.asset_id = f.asset_id AND f2.kind = f.kind
        ORDER BY f2.fetched_at DESC, f2.id DESC LIMIT 1
      )
  `).all(...assetIds);
  for (const r of rows) (result[r.asset_id] ||= {})[r.kind] = r;
  return result;
}

// Latest LLM suggestion of several assets: { [assetId]: suggestionRow }.
function latestLlmSuggestionsByAsset(assetIds) {
  const result = {};
  if (assetIds.length === 0) return result;
  const rows = db.prepare(`
    SELECT s.* FROM cartera_llm_suggestions s
    WHERE s.asset_id IN (${assetIds.map(() => '?').join(', ')})
      AND s.id = (
        SELECT s2.id FROM cartera_llm_suggestions s2
        WHERE s2.asset_id = s.asset_id
        ORDER BY s2.created_at DESC, s2.id DESC LIMIT 1
      )
  `).all(...assetIds);
  for (const r of rows) {
    result[r.asset_id] = {
      ...r,
      bull_points: r.bull_points_json ? JSON.parse(r.bull_points_json) : (r.bull_case ? [r.bull_case] : []),
      bear_points: r.bear_points_json ? JSON.parse(r.bear_points_json) : (r.bear_case ? [r.bear_case] : []),
      riesgos_ruina: r.riesgos_ruina_json ? JSON.parse(r.riesgos_ruina_json) : []
    };
  }
  return result;
}

function safeParseJsonObj(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function cedearRatiosMap() {
  const rows = db.prepare('SELECT ticker, underlying_ticker, ratio_cedear, ratio_underlying, updated_at FROM cartera_cedear_ratios').all();
  const map = new Map();
  for (const r of rows) {
    map.set(String(r.ticker).trim().toUpperCase(), r);
  }
  return map;
}

function withRelations(rows) {
  const ids = rows.map((r) => r.id);
  const listings = listingsByAsset(ids);
  const watchlists = watchlistsByAsset(ids);
  const listingIds = Object.values(listings).flat().map((l) => l.id);
  const prices = pricesByListing(listingIds);
  const fundamentals = latestFundamentalsByAsset(ids);
  const llmSuggestions = latestLlmSuggestionsByAsset(ids);
  const tradeCounts = tradeCountsByAsset(ids);
  const hasAnyCedear = rows.some((r) => r.asset_class === 'cedear');
  const cedearMap = hasAnyCedear ? cedearRatiosMap() : null;
  const cclRow = hasAnyCedear ? getLatestRate('ccl') : null;
  const cclRate = cclRow && Number(cclRow.ars_per_usd) > 0 ? Number(cclRow.ars_per_usd) : null;

  return rows.map(({
    category_name,
    category_color,
    category_parent_id,
    category_role_group,
    category_sort_order,
    category_default_risk_level,
    parent_category_name,
    parent_category_color,
    parent_category_role_group,
    parent_category_default_risk_level,
    ...a
  }) => {
    const assetListings = (listings[a.id] || []).map((l) => ({ ...l, price: pickBestPrice(prices[l.id]) }));
    const primary = assetListings.find((l) => l.is_primary === 1) || assetListings[0] || null;
    const price = primary?.price || null;
    const f = fundamentals[a.id] || {};
    const cedearRatio = a.asset_class === 'cedear' && primary?.ticker && cedearMap
      ? (cedearMap.get(String(primary.ticker).trim().toUpperCase()) || null)
      : null;

    let effectivePriceForDcf = price;
    if (cedearRatio && price && price.price > 0 && price.currency === 'ARS' && cclRate) {
      const ratioFactor = cedearRatio.ratio_cedear / (cedearRatio.ratio_underlying || 1);
      const impliedUnderlyingUsd = (price.price * ratioFactor) / cclRate;
      if (Number.isFinite(impliedUnderlyingUsd) && impliedUnderlyingUsd > 0) {
        effectivePriceForDcf = { ...price, price: impliedUnderlyingUsd, currency: 'USD' };
      }
    }

    const assetMetadata = {
      ticker: cedearRatio?.underlying_ticker || primary?.ticker || a.name,
      asset_class: cedearRatio ? 'stock' : a.asset_class,
      sector: a.sector,
      industry: a.industry,
      country: a.country,
      description: a.description
    };
    const builtFundamentals = buildFundamentals(f.overview || null, f.statements || null, effectivePriceForDcf, assetMetadata);
    if (builtFundamentals && cedearRatio && builtFundamentals.valuation?.blended_fair_value > 0) {
      const ratioFactor = cedearRatio.ratio_cedear / (cedearRatio.ratio_underlying || 1);
      const underlyingFairUsd = builtFundamentals.valuation.blended_fair_value;
      builtFundamentals.cedear_valuation = {
        underlying_ticker: cedearRatio.underlying_ticker,
        ratio_cedear: cedearRatio.ratio_cedear,
        ratio_underlying: cedearRatio.ratio_underlying || 1,
        ccl_rate: cclRate,
        underlying_fair_value_usd: underlyingFairUsd,
        cedear_fair_value_ars: cclRate ? Math.round(((underlyingFairUsd * cclRate) / ratioFactor) * 100) / 100 : null
      };
    }

    const resolvedRisk = resolveEffectiveRiskLevel(
      a,
      { default_risk_level: category_default_risk_level },
      { default_risk_level: parent_category_default_risk_level }
    );

    return {
      ...a,
      risk_level: normalizeRiskLevel(a.risk_level),
      effective_risk_level: resolvedRisk.level,
      risk_source: resolvedRisk.source,
      cedear_ratio: cedearRatio,
      sector_weights: safeParseJsonObj(a.sector_weights_json),
      category: a.category_id ? {
        id: a.category_id,
        name: category_name,
        color: category_color,
        parent_id: category_parent_id ?? null,
        role_group: category_role_group || 'risk',
        sort_order: category_sort_order ?? 0,
        default_risk_level: normalizeRiskLevel(category_default_risk_level),
        parent: category_parent_id ? {
          id: category_parent_id,
          name: parent_category_name,
          color: parent_category_color,
          role_group: parent_category_role_group || category_role_group || 'risk',
          default_risk_level: normalizeRiskLevel(parent_category_default_risk_level)
        } : null
      } : null,
      listings: assetListings,
      watchlists: watchlists[a.id] || [],
      price,
      manual_price: (prices[primary?.id] || []).find((p) => p.source === 'manual') || null,
      fundamentals: builtFundamentals,
      llm_suggestion: llmSuggestions[a.id] || null,
      trade_count: tradeCounts[a.id] || 0
    };
  });
}

export function getActiveStrategyProfileId() {
  const active = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE is_active = 1 ORDER BY id ASC LIMIT 1').get();
  if (active) return active.id;
  const first = db.prepare('SELECT id FROM cartera_strategy_profiles ORDER BY id ASC LIMIT 1').get();
  return first ? first.id : null;
}

export function ensureActiveStrategyProfileId() {
  const existing = getActiveStrategyProfileId();
  if (existing !== null) return existing;
  const info = db.prepare(`
    INSERT INTO cartera_strategy_profiles (name, is_active, band_margin_pct, cash_min_pct, cash_max_pct)
    VALUES ('Principal', 1, 0.5, 0, 0)
  `).run();
  return Number(info.lastInsertRowid);
}

export function upsertProfileAsset(profileId, assetId, fields = {}) {
  if (!profileId || !assetId) return;
  const existing = db.prepare(`
    SELECT category_id, model_weight_pct, conviction_tier, exit_rule, notes
    FROM cartera_profile_assets
    WHERE profile_id = ? AND asset_id = ?
  `).get(Number(profileId), Number(assetId));

  const categoryId = fields.category_id !== undefined ? fields.category_id : (existing?.category_id ?? null);
  const modelWeightPct = fields.model_weight_pct !== undefined ? fields.model_weight_pct : (existing?.model_weight_pct ?? null);
  const convictionTier = fields.conviction_tier !== undefined ? fields.conviction_tier : (existing?.conviction_tier ?? null);
  const exitRule = fields.exit_rule !== undefined ? fields.exit_rule : (existing?.exit_rule ?? null);
  const notes = fields.notes !== undefined ? fields.notes : (existing?.notes ?? null);

  db.prepare(`
    INSERT INTO cartera_profile_assets (profile_id, asset_id, category_id, model_weight_pct, conviction_tier, exit_rule, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(profile_id, asset_id) DO UPDATE SET
      category_id = excluded.category_id,
      model_weight_pct = excluded.model_weight_pct,
      conviction_tier = excluded.conviction_tier,
      exit_rule = excluded.exit_rule,
      notes = excluded.notes,
      updated_at = datetime('now')
  `).run(Number(profileId), Number(assetId), categoryId, modelWeightPct, convictionTier, exitRule, notes);
}

const ASSET_SELECT_LEGACY = `
  SELECT a.*,
         NULL AS model_weight_pct,
         c.name AS category_name,
         c.color AS category_color,
         c.parent_id AS category_parent_id,
         c.role_group AS category_role_group,
         c.sort_order AS category_sort_order,
         c.default_risk_level AS category_default_risk_level,
         pc.name AS parent_category_name,
         pc.color AS parent_category_color,
         pc.role_group AS parent_category_role_group,
         pc.default_risk_level AS parent_category_default_risk_level
  FROM cartera_assets a
  LEFT JOIN cartera_categories c ON c.id = a.category_id
  LEFT JOIN cartera_categories pc ON pc.id = c.parent_id
`;

const ASSET_SELECT_BY_PROFILE = `
  SELECT a.*,
         pa.category_id AS category_id,
         pa.conviction_tier AS conviction_tier,
         pa.exit_rule AS exit_rule,
         pa.model_weight_pct AS model_weight_pct,
         c.name AS category_name,
         c.color AS category_color,
         c.parent_id AS category_parent_id,
         c.role_group AS category_role_group,
         c.sort_order AS category_sort_order,
         c.default_risk_level AS category_default_risk_level,
         pc.name AS parent_category_name,
         pc.color AS parent_category_color,
         pc.role_group AS parent_category_role_group,
         pc.default_risk_level AS parent_category_default_risk_level
  FROM cartera_assets a
  LEFT JOIN cartera_profile_assets pa ON pa.profile_id = ? AND pa.asset_id = a.id
  LEFT JOIN cartera_categories c ON c.id = pa.category_id
  LEFT JOIN cartera_categories pc ON pc.id = c.parent_id
`;

// filters: { q, categoryId (number | 'none'), assetClass, includeInactive, watchlistId, profileId }
export function listCarteraAssets({ q = null, categoryId = null, assetClass = null, includeInactive = false, watchlistId = null, profileId } = {}) {
  const effectiveProfileId = profileId !== undefined ? profileId : getActiveStrategyProfileId();
  const useProfile = effectiveProfileId !== null && effectiveProfileId !== undefined;
  const where = [];
  const params = useProfile ? [Number(effectiveProfileId)] : [];

  if (!includeInactive) where.push('a.is_active = 1');
  if (q) {
    where.push(`(a.name LIKE ? OR a.isin LIKE ? OR EXISTS (
      SELECT 1 FROM cartera_listings l WHERE l.asset_id = a.id AND l.ticker LIKE ?))`);
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  const catExpr = useProfile ? 'pa.category_id' : 'a.category_id';
  if (categoryId === 'none') where.push(`${catExpr} IS NULL`);
  else if (categoryId) { where.push(`${catExpr} = ?`); params.push(categoryId); }
  if (assetClass) { where.push('a.asset_class = ?'); params.push(assetClass); }
  if (watchlistId === 'any') {
    where.push('EXISTS (SELECT 1 FROM cartera_watchlist_items i WHERE i.asset_id = a.id)');
  } else if (watchlistId) {
    where.push('EXISTS (SELECT 1 FROM cartera_watchlist_items i WHERE i.asset_id = a.id AND i.watchlist_id = ?)');
    params.push(watchlistId);
  }
  const baseSql = useProfile ? ASSET_SELECT_BY_PROFILE : ASSET_SELECT_LEGACY;
  const sql = `${baseSql} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.name COLLATE NOCASE ASC`;
  return withRelations(db.prepare(sql).all(...params));
}

export function getCarteraAsset(id, { profileId } = {}) {
  const effectiveProfileId = profileId !== undefined ? profileId : getActiveStrategyProfileId();
  const useProfile = effectiveProfileId !== null && effectiveProfileId !== undefined;
  const row = useProfile
    ? db.prepare(`${ASSET_SELECT_BY_PROFILE} WHERE a.id = ?`).get(Number(effectiveProfileId), Number(id))
    : db.prepare(`${ASSET_SELECT_LEGACY} WHERE a.id = ?`).get(Number(id));
  return row ? withRelations([row])[0] : null;
}

export function getListingByTicker(ticker, exchange) {
  return db.prepare('SELECT * FROM cartera_listings WHERE ticker = ? AND exchange = ?').get(ticker, exchange) || null;
}

export function getCarteraCategory(id) {
  return db.prepare('SELECT * FROM cartera_categories WHERE id = ?').get(Number(id)) || null;
}

export function getWatchlist(id) {
  return db.prepare('SELECT * FROM cartera_watchlists WHERE id = ?').get(Number(id)) || null;
}

// True if the legacy asset_trades table exists and has rows (their ref_ids would clash with Cartera, see D18).
export function legacyTradesExist() {
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'asset_trades'").get();
  return Boolean(table) && Boolean(db.prepare('SELECT 1 FROM asset_trades LIMIT 1').get());
}

const TRADE_SELECT = `
  SELECT t.*, l.ticker, l.exchange, l.currency, l.asset_id, a.name AS asset_name, a.asset_class, ac.name AS account_name
  FROM cartera_trades t
  JOIN cartera_listings l ON l.id = t.listing_id
  JOIN cartera_assets a ON a.id = l.asset_id
  JOIN accounts ac ON ac.id = t.account_id
`;

export function getCarteraTrade(id) {
  return db.prepare(`${TRADE_SELECT} WHERE t.id = ?`).get(Number(id)) || null;
}

// All trades of one (listing, account) pair, ready for replayPositions.
export function getCarteraPositionTrades(listingId, accountId) {
  return db.prepare(`
    SELECT id, trade_type, quantity, price, fee, date, time
    FROM cartera_trades WHERE listing_id = ? AND account_id = ?
  `).all(listingId, accountId);
}

function groupByPosition(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.listing_id}:${row.account_id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

// Trades with cash_amount and realized_pnl (from the replay of their whole position), newest first.
// filters: { listingId, accountId, assetId }
export function listCarteraTrades({ listingId = null, accountId = null, assetId = null } = {}) {
  const rows = db.prepare(TRADE_SELECT).all();
  const results = {};
  for (const trades of groupByPosition(rows).values()) {
    Object.assign(results, replayPositions(trades).trade_results);
  }
  return rows
    .filter((t) => (!listingId || t.listing_id === Number(listingId))
      && (!accountId || t.account_id === Number(accountId))
      && (!assetId || t.asset_id === Number(assetId)))
    .map((t) => ({ ...t, cash_amount: results[t.id]?.cash_amount ?? null, realized_pnl: results[t.id]?.realized_pnl ?? null }))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      const ta = a.time || '';
      const tb = b.time || '';
      if (ta !== tb) return ta < tb ? 1 : -1;
      return b.id - a.id;
    });
}

// Positions per (listing, account), replayed and valued with the best known price.
// filters: { accountId, includeClosed }
export function loadCarteraPositions({ accountId = null, includeClosed = false } = {}) {
  const params = [];
  let sql = TRADE_SELECT;
  if (accountId) {
    sql += ' WHERE t.account_id = ?';
    params.push(Number(accountId));
  }
  const groups = groupByPosition(db.prepare(sql).all(...params));
  const listingIds = [...new Set([...groups.values()].map((g) => g[0].listing_id))];
  const prices = pricesByListing(listingIds);
  const positions = [];
  for (const trades of groups.values()) {
    const first = trades[0];
    const replay = replayPositions(trades);
    if (replay.is_closed && !includeClosed) continue;
    const price = pickBestPrice(prices[first.listing_id]);
    positions.push({
      listing_id: first.listing_id,
      account_id: first.account_id,
      account_name: first.account_name,
      asset_id: first.asset_id,
      asset_name: first.asset_name,
      asset_class: first.asset_class,
      ticker: first.ticker,
      exchange: first.exchange,
      currency: first.currency,
      quantity: replay.quantity,
      cost_basis: replay.cost_basis,
      avg_price: replay.avg_price,
      realized_pnl: replay.realized_pnl,
      is_closed: replay.is_closed,
      opened_at: replay.opened_at,
      buy_count: replay.buy_count,
      min_buy_price: replay.min_buy_price,
      max_buy_price: replay.max_buy_price,
      first_buy_date: replay.first_buy_date,
      last_buy_date: replay.last_buy_date,
      trade_count: trades.length,
      price,
      ...valuatePosition(replay, price)
    });
  }
  return positions.sort((a, b) => a.asset_name.localeCompare(b.asset_name, 'es') || a.account_id - b.account_id);
}

// Map<"listingId:accountId", { custody_group_id, group_name, group_color, notes }> for third-party positions.
export function loadCustodyExclusionsMap() {
  const rows = db.prepare(`
    SELECT e.listing_id, e.account_id, e.custody_group_id, e.notes,
           g.name AS group_name, g.color AS group_color
    FROM cartera_position_exclusions e
    JOIN cartera_custody_groups g ON g.id = e.custody_group_id
  `).all();
  const map = new Map();
  for (const r of rows) {
    map.set(`${r.listing_id}:${r.account_id}`, {
      custody_group_id: r.custody_group_id,
      group_name: r.group_name,
      group_color: r.group_color,
      notes: r.notes
    });
  }
  return map;
}


export function saveLlmSuggestion(assetId, suggestion) {
  const stmt = db.prepare(`
    INSERT INTO cartera_llm_suggestions (
      asset_id, provider, model, verdict, target_horizon, confidence,
      suggested_target_price, suggested_action, thesis_summary,
      bull_points_json, bear_points_json, raw_response_json,
      final_recommendation, bull_case, bear_case, riesgos_ruina_json,
      delta_g5y_bps, delta_wacc_bps, cap_years, adjustment_rationale,
      base_intrinsic_value, stressed_intrinsic_value, reasoning_audit,
      status, decided_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const verdict = suggestion.verdict || suggestion.llm_audit?.verdict || 'WAIT';
  const targetHorizon = suggestion.target_horizon || (suggestion.llm_audit?.parameter_adjustments?.cap_years === 10 ? 'long' : 'medium');
  const confidence = suggestion.confidence ?? 0.85;
  const suggestedTargetPrice = suggestion.suggested_target_price ?? suggestion.stressed_dcf?.blended_fair_value ?? null;
  const suggestedAction = suggestion.suggested_action ?? suggestion.final_recommendation ?? null;
  const thesisSummary = suggestion.thesis_summary ?? suggestion.llm_audit?.parameter_adjustments?.rationale ?? null;

  const bullPoints = suggestion.bull_points
    ? JSON.stringify(suggestion.bull_points)
    : (suggestion.llm_audit?.bull_case ? JSON.stringify([suggestion.llm_audit.bull_case]) : (suggestion.bull_case ? JSON.stringify([suggestion.bull_case]) : null));

  const bearPoints = suggestion.bear_points
    ? JSON.stringify(suggestion.bear_points)
    : (suggestion.llm_audit?.bear_case ? JSON.stringify([suggestion.llm_audit.bear_case]) : (suggestion.bear_case ? JSON.stringify([suggestion.bear_case]) : null));

  const rawResponse = suggestion.raw_response
    ? JSON.stringify(suggestion.raw_response)
    : (suggestion.raw_response_json || JSON.stringify(suggestion));

  const finalRecommendation = suggestion.final_recommendation || null;
  const bullCase = suggestion.bull_case || suggestion.llm_audit?.bull_case || null;
  const bearCase = suggestion.bear_case || suggestion.llm_audit?.bear_case || null;

  const riesgosRuina = suggestion.riesgos_ruina
    ? JSON.stringify(suggestion.riesgos_ruina)
    : (suggestion.llm_audit?.riesgos_ruina ? JSON.stringify(suggestion.llm_audit.riesgos_ruina) : null);

  const deltaG5yBps = suggestion.delta_g5y_bps ?? suggestion.llm_audit?.parameter_adjustments?.delta_g5y_bps ?? null;
  const deltaWaccBps = suggestion.delta_wacc_bps ?? suggestion.llm_audit?.parameter_adjustments?.delta_wacc_bps ?? null;
  const capYears = suggestion.cap_years ?? suggestion.llm_audit?.parameter_adjustments?.cap_years ?? null;
  const adjustmentRationale = suggestion.adjustment_rationale || suggestion.llm_audit?.parameter_adjustments?.rationale || null;
  const baseIntrinsicValue = suggestion.base_intrinsic_value ?? suggestion.base_dcf?.blended_fair_value ?? null;
  const stressedIntrinsicValue = suggestion.stressed_intrinsic_value ?? suggestion.stressed_dcf?.blended_fair_value ?? null;
  const reasoningAudit = suggestion.reasoning_audit || null;
  const status = suggestion.status || 'pending';
  const decidedAt = suggestion.decided_at || null;

  const info = stmt.run(
    Number(assetId),
    suggestion.provider,
    suggestion.model,
    verdict,
    targetHorizon,
    confidence,
    suggestedTargetPrice,
    suggestedAction,
    thesisSummary,
    bullPoints,
    bearPoints,
    rawResponse,
    finalRecommendation,
    bullCase,
    bearCase,
    riesgosRuina,
    deltaG5yBps,
    deltaWaccBps,
    capYears,
    adjustmentRationale,
    baseIntrinsicValue,
    stressedIntrinsicValue,
    reasoningAudit,
    status,
    decidedAt
  );
  return Number(info.lastInsertRowid);
}

export function getLatestLlmSuggestion(assetId) {
  const row = db.prepare(`
    SELECT * FROM cartera_llm_suggestions
    WHERE asset_id = ?
    ORDER BY created_at DESC, id DESC LIMIT 1
  `).get(Number(assetId));
  if (!row) return null;
  return {
    ...row,
    bull_points: row.bull_points_json ? JSON.parse(row.bull_points_json) : (row.bull_case ? [row.bull_case] : []),
    bear_points: row.bear_points_json ? JSON.parse(row.bear_points_json) : (row.bear_case ? [row.bear_case] : []),
    riesgos_ruina: row.riesgos_ruina_json ? JSON.parse(row.riesgos_ruina_json) : []
  };
}

export function listLlmSuggestions(assetId, limit = 10) {
  const rows = db.prepare(`
    SELECT * FROM cartera_llm_suggestions
    WHERE asset_id = ?
    ORDER BY created_at DESC, id DESC LIMIT ?
  `).all(Number(assetId), Number(limit));
  return rows.map((r) => ({
    ...r,
    bull_points: r.bull_points_json ? JSON.parse(r.bull_points_json) : (r.bull_case ? [r.bull_case] : []),
    bear_points: r.bear_points_json ? JSON.parse(r.bear_points_json) : (r.bear_case ? [r.bear_case] : []),
    riesgos_ruina: r.riesgos_ruina_json ? JSON.parse(r.riesgos_ruina_json) : []
  }));
}

export function updateLlmSuggestionStatus(id, status, decidedAt = new Date().toISOString().slice(0, 10)) {
  db.prepare(`
    UPDATE cartera_llm_suggestions
    SET status = ?, decided_at = ?
    WHERE id = ?
  `).run(status, decidedAt, Number(id));
}

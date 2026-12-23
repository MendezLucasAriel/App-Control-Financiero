import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { getMarketDb } from '../marketDb.js';
import { cleanText, parseBoolInt } from '../utils/validation.js';
import {
  CARTERA_CURRENCIES,
  ASSET_CLASSES,
  CALLS,
  isUsExchange,
  isTradeableCurrency,
  normalizeTicker,
  isValidIsin,
  isValidHexColor,
  suggestAssetClass,
  parseSymbolMarket
} from '../services/carteraCatalog.js';
import {
  listCarteraAssets,
  getCarteraAsset,
  getListingByTicker,
  getCarteraCategory,
  getActiveStrategyProfileId,
  ensureActiveStrategyProfileId,
  upsertProfileAsset
} from '../services/carteraQueries.js';
import { hasFinnhubKey, searchSymbols, getCompanyProfile } from '../services/marketData/finnhub.js';
import { mapUsTicker } from '../services/marketData/openfigi.js';
import {
  getYahooAssetProfile,
  getYahooQuote,
  searchYahooInstruments,
  resolveYahooSymbol,
  resolveYahooQuoteForListing,
  mapYahooExchange,
  mapYahooQuoteType
} from '../services/marketData/yahooFinance.js';
import {
  DEFAULT_CONFIG,
  callOpenAICompatible,
  callGeminiRest,
  getEffectiveGeminiApiKey,
  parseReasoningAndJson
} from '../services/llmAdapter.js';
import { refreshPrices } from '../services/carteraRefresh.js';
import { ProviderError } from '../services/marketData/providerError.js';
import { RISK_LEVELS } from '../services/carteraStrategy.js';
import { handleAnalyzeAsset } from './carteraLlm.js';

const router = Router();

let testHooks = null;
export function setCatalogHooksForTests(hooks) {
  testHooks = hooks;
}
export function resetCatalogHooksForTests() {
  testHooks = null;
}

function getCedearTickersSet() {
  const rows = db.prepare('SELECT ticker FROM cartera_cedear_ratios').all();
  return new Set(rows.map((r) => String(r.ticker).trim().toUpperCase()));
}

function annotateSearchCandidates(items, detectedIsin = null) {
  const findAssetByIsin = db.prepare('SELECT id, name FROM cartera_assets WHERE isin = ? LIMIT 1');
  const findOtherListingByTicker = db.prepare(`
    SELECT l.asset_id AS id, a.name
    FROM cartera_listings l
    JOIN cartera_assets a ON a.id = l.asset_id
    WHERE l.ticker = ? AND l.exchange != ?
    ORDER BY l.is_primary DESC, l.id ASC
    LIMIT 1
  `);

  return (items || []).map((item) => {
    const cleanTicker = normalizeTicker(item.ticker || item.clean_ticker || '') || String(item.ticker || item.symbol || '').trim().toUpperCase();
    const exchange = String(item.exchange || item.detected_exchange || 'US').trim().toUpperCase();
    const currency = String(item.currency || 'USD').trim().toUpperCase();
    const isin = item.isin || detectedIsin || null;

    let registeredAssetId = null;
    let registeredListingId = null;
    let matchingExistingAsset = null;

    if (cleanTicker) {
      const exact = getListingByTicker(cleanTicker, exchange);
      if (exact) {
        registeredAssetId = exact.asset_id;
        registeredListingId = exact.id;
      } else {
        if (isin) {
          const byIsin = findAssetByIsin.get(isin);
          if (byIsin) {
            matchingExistingAsset = { id: byIsin.id, name: byIsin.name, match_reason: 'isin' };
          }
        }
        if (!matchingExistingAsset) {
          const byTicker = findOtherListingByTicker.get(cleanTicker, exchange);
          if (byTicker) {
            matchingExistingAsset = { id: byTicker.id, name: byTicker.name, match_reason: 'ticker_other_exchange' };
          }
        }
      }
    }

    const name = item.name || item.description || item.symbol;
    const assetClass = item.asset_class || item.suggested_asset_class || 'other';
    const providerSymbol = item.provider_symbol || item.symbol;

    return {
      symbol: item.symbol,
      display_symbol: item.display_symbol || item.symbol,
      provider_symbol: providerSymbol,
      ticker: cleanTicker,
      clean_ticker: cleanTicker,
      name,
      description: name,
      exchange,
      detected_exchange: exchange,
      currency,
      price: item.price ?? null,
      asset_class: assetClass,
      suggested_asset_class: assetClass,
      isin,
      detected_isin: isin,
      is_tradeable_currency: isTradeableCurrency(currency),
      registered_asset_id: registeredAssetId,
      registered_listing_id: registeredListingId,
      matching_existing_asset: matchingExistingAsset,
      verified: item.verified ?? true,
      ai_rationale: item.ai_rationale ?? null,
      source: item.source || 'yahoo'
    };
  });
}

const AI_SEARCH_SYSTEM_PROMPT = `Sos un asistente financiero experto en identificación de instrumentos bursátiles (acciones, ETFs UCITS/US, ADRs, CEDEARs, criptomonedas).
Tu única tarea es desambiguar la consulta del usuario y devolver hasta 6 candidatos reales con su símbolo exacto de Yahoo Finance.
REGLAS ESTRICTAS:
1. Respondé EXCLUSIVAMENTE con un objeto JSON válido con la forma:
   {"candidates":[{"yahoo_symbol":"VWRA.L","clean_ticker":"VWRA","asset_class_hint":"etf","rationale":"ETF UCITS global acumulativo en LSE que cotiza en USD"}]}
2. Cada "rationale" debe ser 1 frase breve en castellano rioplatense explicando plaza, moneda, si es acumulativo/distributivo o ADR/CEDEAR.
3. No inventes símbolos. Usá sufijos reales de Yahoo Finance (.L, .DE, .AS, .SW, .MI, .BA, -USD) cuando corresponda.
4. Máximo 6 candidatos ordenados por relevancia.`;

async function invokeAiSearchLlm(query, timeoutMs = 4500) {
  if (testHooks?.callAiSearchLlm) {
    return testHooks.callAiSearchLlm(query, timeoutMs);
  }

  let primaryProvider = DEFAULT_CONFIG.primaryProvider;
  try {
    const cfgRow = db.prepare("SELECT value FROM settings WHERE key = 'cartera_llm_config'").get();
    if (cfgRow?.value) {
      const parsed = JSON.parse(cfgRow.value);
      if (parsed.primary_provider) primaryProvider = parsed.primary_provider;
    }
  } catch {}

  const payload = { query };

  // Prefer configured provider; if gemini key is present and primary fails, fallback to gemini
  if (primaryProvider === 'gemini') {
    const res = await callGeminiRest(AI_SEARCH_SYSTEM_PROMPT, payload, { timeoutMs });
    return parseReasoningAndJson(res.rawText).parsed;
  }

  try {
    const res = await callOpenAICompatible(primaryProvider, AI_SEARCH_SYSTEM_PROMPT, payload, { timeoutMs });
    return parseReasoningAndJson(res.rawText).parsed;
  } catch (primaryErr) {
    if (DEFAULT_CONFIG.enableGeminiFallback && getEffectiveGeminiApiKey()) {
      const res = await callGeminiRest(AI_SEARCH_SYSTEM_PROMPT, payload, { timeoutMs });
      return parseReasoningAndJson(res.rawText).parsed;
    }
    throw primaryErr;
  }
}

const DEFAULT_ROLE_SLUGS = ['risk', 'defense', 'tactical', 'discarded'];
const CONVICTION_TIERS = ['tier_1', 'tier_2', 'tier_3'];

function parseRiskLevelInput(raw, label = 'Nivel de riesgo') {
  if (raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') {
    return { ok: false, error: `${label} inválido (usá low, moderate, high o very_high).` };
  }
  const clean = raw.trim().toLowerCase();
  if (!RISK_LEVELS.includes(clean)) {
    return { ok: false, error: `${label} inválido (usá low, moderate, high o very_high).` };
  }
  return { ok: true, value: clean };
}

function resolveCatalogProfileId(req, { ensureForWrite = false } = {}) {
  const raw = req.query?.profile_id ?? req.body?.profile_id;
  if (raw !== undefined && raw !== null && raw !== '') {
    const pid = Number(raw);
    if (!Number.isInteger(pid) || pid <= 0) {
      return { ok: false, status: 400, error: 'ID de perfil inválido.' };
    }
    const exists = db.prepare('SELECT id FROM cartera_strategy_profiles WHERE id = ?').get(pid);
    if (!exists) {
      return { ok: false, status: 404, error: 'Perfil de estrategia no encontrado.' };
    }
    return { ok: true, profileId: pid };
  }
  const activeId = ensureForWrite ? ensureActiveStrategyProfileId() : getActiveStrategyProfileId();
  return { ok: true, profileId: activeId };
}

function isValidRoleSlug(slug, profileId = null) {
  if (!slug || typeof slug !== 'string') return false;
  if (DEFAULT_ROLE_SLUGS.includes(slug)) return true;
  const row = profileId
    ? db.prepare('SELECT 1 FROM cartera_role_groups WHERE profile_id = ? AND slug = ? COLLATE NOCASE').get(profileId, slug)
    : db.prepare('SELECT 1 FROM cartera_role_groups WHERE slug = ? COLLATE NOCASE').get(slug);
  return Boolean(row);
}

// Validates and normalizes sector_weights_json (map of { SectorName: pct })
function parseSectorWeightsInput(raw) {
  if (raw === null || raw === '') return { ok: true, value: null };
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'El JSON de pesos sectoriales no es válido.' };
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: 'Los pesos sectoriales deben ser un objeto { sector: porcentaje }.' };
  }
  const normalized = {};
  let sum = 0;
  for (const [k, v] of Object.entries(obj)) {
    const key = typeof k === 'string' ? k.trim().slice(0, 80) : '';
    if (!key) continue;
    const num = Number(v);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      return { ok: false, error: `Porcentaje sectorial inválido para "${key}" (debe estar entre 0 y 100).` };
    }
    if (num > 0) {
      normalized[key] = Math.round(num * 100) / 100;
      sum += normalized[key];
    }
  }
  if (sum > 100.01) {
    return { ok: false, error: `La suma de pesos sectoriales (${sum.toFixed(2)}%) no puede superar 100%.` };
  }
  const keys = Object.keys(normalized);
  return { ok: true, value: keys.length > 0 ? JSON.stringify(normalized) : null };
}

// -------------------------------------------------------------
// Categorías (literales antes que parametrizadas)
// -------------------------------------------------------------

// GET /categories - Listado de categorías (2 niveles) del perfil indicado (o activo) con conteo de activos
router.get('/categories', (req, res) => {
  try {
    const resolved = resolveCatalogProfileId(req, { ensureForWrite: false });
    if (!resolved.ok) {
      return res.status(resolved.status).json({ success: false, error: resolved.error });
    }
    if (resolved.profileId === null) {
      return res.json({ success: true, data: [] });
    }
    const rows = db.prepare(`
      SELECT c.id, c.profile_id, c.name, c.color, c.parent_id, c.role_group, c.sort_order, c.exit_rule, c.default_risk_level,
             COUNT(pa.asset_id) AS asset_count
      FROM cartera_categories c
      LEFT JOIN cartera_profile_assets pa ON pa.category_id = c.id AND pa.profile_id = c.profile_id
      WHERE c.profile_id = ?
      GROUP BY c.id, c.profile_id, c.name, c.color, c.parent_id, c.role_group, c.sort_order, c.exit_rule, c.default_risk_level
      ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC
    `).all(resolved.profileId);

    return res.json({ success: true, data: rows });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /categories - Crear categoría o sub-bloque (máximo 2 niveles) dentro del perfil indicado (o activo)
router.post('/categories', (req, res) => {
  try {
    const resolved = resolveCatalogProfileId(req, { ensureForWrite: true });
    if (!resolved.ok) {
      return res.status(resolved.status).json({ success: false, error: resolved.error });
    }
    const profileId = resolved.profileId;

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!rawName || rawName.length > 40) {
      return res.status(400).json({ success: false, error: 'El nombre es obligatorio y debe tener hasta 40 caracteres.' });
    }

    const color = req.body?.color !== undefined ? String(req.body.color).trim() : '#6366f1';
    if (!isValidHexColor(color)) {
      return res.status(400).json({ success: false, error: 'Color inválido. Usá formato hexadecimal #RRGGBB.' });
    }

    let parentId = null;
    let roleGroup = req.body?.role_group !== undefined ? String(req.body.role_group).trim() : 'risk';
    if (req.body?.parent_id !== undefined && req.body.parent_id !== null && req.body.parent_id !== '') {
      const parsedParent = Number(req.body.parent_id);
      if (!Number.isInteger(parsedParent)) {
        return res.status(400).json({ success: false, error: 'ID de bloque padre inválido.' });
      }
      const parent = getCarteraCategory(parsedParent);
      if (!parent || parent.profile_id !== profileId) {
        return res.status(400).json({ success: false, error: 'El bloque padre no existe en este perfil.' });
      }
      if (parent.parent_id !== null && parent.parent_id !== undefined) {
        return res.status(400).json({ success: false, error: 'Un sub-bloque no puede tener hijos (máximo 2 niveles).' });
      }
      parentId = parent.id;
      roleGroup = parent.role_group || 'risk';
    } else if (!isValidRoleSlug(roleGroup, profileId)) {
      return res.status(400).json({ success: false, error: 'Rol de bloque inválido.' });
    }

    let sortOrder = 0;
    if (req.body?.sort_order !== undefined && req.body.sort_order !== null && req.body.sort_order !== '') {
      const parsedSort = Number(req.body.sort_order);
      if (!Number.isInteger(parsedSort) || parsedSort < 0) {
        return res.status(400).json({ success: false, error: 'El orden debe ser un número entero mayor o igual a 0.' });
      }
      sortOrder = parsedSort;
    }

    const exitRule = cleanText(req.body?.exit_rule, 500);
    let defaultRiskLevel = null;
    if (req.body?.default_risk_level !== undefined) {
      const parsedRisk = parseRiskLevelInput(req.body.default_risk_level, 'Nivel de riesgo default');
      if (!parsedRisk.ok) {
        return res.status(400).json({ success: false, error: parsedRisk.error });
      }
      defaultRiskLevel = parsedRisk.value;
    }

    const existing = db.prepare('SELECT id FROM cartera_categories WHERE profile_id = ? AND name = ? COLLATE NOCASE').get(profileId, rawName);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Ya existe una categoría con ese nombre en este perfil.' });
    }

    const info = db.prepare(`
      INSERT INTO cartera_categories (profile_id, name, color, parent_id, role_group, sort_order, exit_rule, default_risk_level)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(profileId, rawName, color, parentId, roleGroup, sortOrder, exitRule, defaultRiskLevel);
    const id = Number(info.lastInsertRowid);

    return res.status(201).json({
      success: true,
      data: { id, profile_id: profileId, name: rawName, color, parent_id: parentId, role_group: roleGroup, sort_order: sortOrder, exit_rule: exitRule, default_risk_level: defaultRiskLevel }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /categories/:id - Editar categoría o sub-bloque
router.put('/categories/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const cat = getCarteraCategory(id);
    if (!cat) {
      return res.status(404).json({ success: false, error: 'Categoría no encontrada.' });
    }

    let newName = cat.name;
    if (req.body?.name !== undefined) {
      const rawName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
      if (!rawName || rawName.length > 40) {
        return res.status(400).json({ success: false, error: 'El nombre es obligatorio y debe tener hasta 40 caracteres.' });
      }
      const clash = db.prepare('SELECT id FROM cartera_categories WHERE profile_id = ? AND name = ? COLLATE NOCASE AND id != ?').get(cat.profile_id, rawName, id);
      if (clash) {
        return res.status(409).json({ success: false, error: 'Ya existe una categoría con ese nombre en este perfil.' });
      }
      newName = rawName;
    }

    let newColor = cat.color;
    if (req.body?.color !== undefined) {
      const rawColor = String(req.body.color).trim();
      if (!isValidHexColor(rawColor)) {
        return res.status(400).json({ success: false, error: 'Color inválido. Usá formato hexadecimal #RRGGBB.' });
      }
      newColor = rawColor;
    }

    let newParentId = cat.parent_id ?? null;
    let newRoleGroup = cat.role_group || 'risk';

    if (req.body?.parent_id !== undefined) {
      if (req.body.parent_id === null || req.body.parent_id === '') {
        newParentId = null;
      } else {
        const parsedParent = Number(req.body.parent_id);
        if (!Number.isInteger(parsedParent)) {
          return res.status(400).json({ success: false, error: 'ID de bloque padre inválido.' });
        }
        if (parsedParent === id) {
          return res.status(400).json({ success: false, error: 'Un bloque no puede ser padre de sí mismo.' });
        }
        const parent = getCarteraCategory(parsedParent);
        if (!parent || parent.profile_id !== cat.profile_id) {
          return res.status(400).json({ success: false, error: 'El bloque padre no existe en este perfil.' });
        }
        if (parent.parent_id !== null && parent.parent_id !== undefined) {
          return res.status(400).json({ success: false, error: 'Un sub-bloque no puede tener hijos (máximo 2 niveles).' });
        }
        const hasChildren = db.prepare('SELECT 1 FROM cartera_categories WHERE parent_id = ? LIMIT 1').get(id);
        if (hasChildren) {
          return res.status(400).json({ success: false, error: 'Este bloque tiene sub-bloques hijos y no puede convertirse en sub-bloque.' });
        }
        newParentId = parent.id;
        newRoleGroup = parent.role_group || 'risk';
      }
    }

    if (newParentId !== null) {
      const parent = getCarteraCategory(newParentId);
      newRoleGroup = parent?.role_group || 'risk';
    } else if (req.body?.role_group !== undefined) {
      const rg = String(req.body.role_group).trim();
      if (!isValidRoleSlug(rg, cat.profile_id)) {
        return res.status(400).json({ success: false, error: 'Rol de bloque inválido.' });
      }
      newRoleGroup = rg;
    }

    let newSortOrder = cat.sort_order ?? 0;
    if (req.body?.sort_order !== undefined && req.body.sort_order !== null && req.body.sort_order !== '') {
      const parsedSort = Number(req.body.sort_order);
      if (!Number.isInteger(parsedSort) || parsedSort < 0) {
        return res.status(400).json({ success: false, error: 'El orden debe ser un número entero mayor o igual a 0.' });
      }
      newSortOrder = parsedSort;
    }

    const newExitRule = req.body?.exit_rule !== undefined ? cleanText(req.body.exit_rule, 500) : (cat.exit_rule ?? null);
    let newDefaultRiskLevel = cat.default_risk_level ?? null;
    if (req.body?.default_risk_level !== undefined) {
      const parsedRisk = parseRiskLevelInput(req.body.default_risk_level, 'Nivel de riesgo default');
      if (!parsedRisk.ok) {
        return res.status(400).json({ success: false, error: parsedRisk.error });
      }
      newDefaultRiskLevel = parsedRisk.value;
    }

    withTransaction(() => {
      db.prepare(`
        UPDATE cartera_categories
        SET name = ?, color = ?, parent_id = ?, role_group = ?, sort_order = ?, exit_rule = ?, default_risk_level = ?
        WHERE id = ?
      `).run(newName, newColor, newParentId, newRoleGroup, newSortOrder, newExitRule, newDefaultRiskLevel, id);

      // Propagate role_group to direct children when editing a top-level block
      if (newParentId === null) {
        db.prepare('UPDATE cartera_categories SET role_group = ? WHERE parent_id = ?').run(newRoleGroup, id);
      }
    });

    return res.json({
      success: true,
      data: {
        id,
        name: newName,
        color: newColor,
        parent_id: newParentId,
        role_group: newRoleGroup,
        sort_order: newSortOrder,
        exit_rule: newExitRule,
        default_risk_level: newDefaultRiskLevel
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /categories/:id - Borrar categoría (ON DELETE SET NULL en activos)
router.delete('/categories/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const cat = getCarteraCategory(id);
    if (!cat) {
      return res.status(404).json({ success: false, error: 'Categoría no encontrada.' });
    }

    db.prepare('DELETE FROM cartera_categories WHERE id = ?').run(id);

    return res.json({ success: true, data: { id } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// Buscador de símbolos en 2 velocidades (Yahoo Determinista + IA Verificada)
// -------------------------------------------------------------

// GET /search?q= - Velocidad 1: Yahoo Finance determinista con moneda/precio real y fallback Finnhub
router.get('/search', async (req, res) => {
  try {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!rawQ || rawQ.length > 50) {
      return res.status(400).json({ success: false, error: 'Término de búsqueda inválido (debe tener entre 1 y 50 caracteres).' });
    }

    const warnings = [];
    const detectedIsin = isValidIsin(rawQ.toUpperCase()) ? rawQ.toUpperCase() : null;
    const cedearTickers = getCedearTickersSet();
    const yahooSearchFn = testHooks?.searchYahooInstruments || searchYahooInstruments;
    const finnhubSearchFn = testHooks?.searchSymbols || searchSymbols;

    try {
      const yahooItems = await yahooSearchFn(rawQ, { cedearTickers });
      const data = annotateSearchCandidates(yahooItems, detectedIsin);
      return res.json({ success: true, data, warnings, source: 'yahoo' });
    } catch (yahooErr) {
      warnings.push('Yahoo Finance no respondió; intentando respaldo con Finnhub.');
      if (!hasFinnhubKey() && !testHooks?.searchSymbols) {
        return res.json({
          success: true,
          data: [],
          warnings: ['No se pudo consultar Yahoo Finance y no hay clave de Finnhub configurada (FINNHUB_API_KEY en .env). Podés registrar el activo a mano.']
        });
      }

      try {
        const rawResults = await finnhubSearchFn(rawQ);
        const mapped = (rawResults || []).map((r) => {
          const parsed = parseSymbolMarket(r.symbol) || { ticker: r.symbol, exchange: 'US', provider_symbol: r.symbol };
          return {
            symbol: r.symbol,
            display_symbol: r.display_symbol,
            provider_symbol: parsed.provider_symbol,
            ticker: parsed.ticker,
            name: r.description,
            exchange: parsed.exchange,
            currency: parsed.exchange === 'BCBA' ? 'ARS' : 'USD',
            price: null,
            asset_class: suggestAssetClass(r.type),
            isin: detectedIsin,
            source: 'finnhub'
          };
        });
        return res.json({ success: true, data: annotateSearchCandidates(mapped, detectedIsin), warnings, source: 'finnhub' });
      } catch (fhErr) {
        if (fhErr instanceof ProviderError) {
          return res.json({
            success: true,
            data: [],
            warnings: [...warnings, fhErr.message + ' Podés registrar el activo a mano.']
          });
        }
        return res.json({
          success: true,
          data: [],
          warnings: [...warnings, 'Tampoco se pudo consultar Finnhub. Podés registrar el activo a mano.']
        });
      }
    }
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /search/ai-assist - Velocidad 2: Desambiguación IA con privacidad estricta y verificación determinista Yahoo
router.post('/search/ai-assist', async (req, res) => {
  try {
    const rawQ = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!rawQ || rawQ.length > 160) {
      return res.status(400).json({ success: false, error: 'La consulta debe tener entre 1 y 160 caracteres.' });
    }

    const warnings = [];
    const detectedIsin = isValidIsin(rawQ.toUpperCase()) ? rawQ.toUpperCase() : null;
    const cedearTickers = getCedearTickersSet();
    const yahooSearchFn = testHooks?.searchYahooInstruments || searchYahooInstruments;
    const yahooQuoteFn = testHooks?.getYahooQuote || getYahooQuote;

    let aiCandidates = null;
    let aiAvailable = true;

    try {
      const parsed = await invokeAiSearchLlm(rawQ, 4500);
      if (parsed && Array.isArray(parsed.candidates) && parsed.candidates.length > 0) {
        aiCandidates = parsed.candidates.slice(0, 6);
      } else {
        aiAvailable = false;
        warnings.push('La IA no devolvió candidatos estructurados; mostrando búsqueda directa de Yahoo Finance.');
      }
    } catch {
      aiAvailable = false;
      warnings.push('El asistente IA no está disponible o superó el tiempo límite (4,5 s); mostrando resultados directos de Yahoo Finance.');
    }

    if (aiAvailable && aiCandidates) {
      const settled = await Promise.allSettled(
        aiCandidates.map(async (cand) => {
          const sym = typeof cand?.yahoo_symbol === 'string' ? cand.yahoo_symbol.trim().toUpperCase() : '';
          if (!sym) return null;
          const quote = await yahooQuoteFn(sym);
          if (!quote || quote.price == null) return null;

          const exchange = mapYahooExchange(quote.exchange || '', sym);
          const name = quote.long_name || quote.short_name || sym;
          const parsedSym = parseSymbolMarket(sym);
          const cleanTicker = normalizeTicker(cand.clean_ticker || '')
            || (sym.includes('-') ? sym.split('-')[0] : (parsedSym?.ticker || sym));
          const hintClass = ASSET_CLASSES.includes(cand.asset_class_hint) ? cand.asset_class_hint : null;
          const inferredClass = hintClass || mapYahooQuoteType('EQUITY', sym, name, cedearTickers);

          return {
            symbol: sym,
            provider_symbol: sym,
            ticker: cleanTicker,
            name,
            exchange,
            currency: quote.currency || (exchange === 'BCBA' ? 'ARS' : 'USD'),
            price: quote.price,
            asset_class: inferredClass,
            isin: detectedIsin,
            verified: true,
            ai_rationale: cleanText(cand.rationale, 240),
            source: 'ai_verified'
          };
        })
      );

      const verified = settled
        .filter((r) => r.status === 'fulfilled' && r.value !== null)
        .map((r) => r.value);

      if (verified.length > 0) {
        return res.json({
          success: true,
          data: annotateSearchCandidates(verified, detectedIsin),
          ai_available: true,
          warnings
        });
      }

      warnings.push('Ningún símbolo sugerido por la IA pudo verificarse en Yahoo Finance; mostrando búsqueda directa.');
    }

    // Fallback determinista a Yahoo Finance
    try {
      const fallbackItems = await yahooSearchFn(rawQ, { cedearTickers });
      return res.json({
        success: true,
        data: annotateSearchCandidates(fallbackItems, detectedIsin),
        ai_available: false,
        warnings
      });
    } catch {
      return res.json({
        success: true,
        data: [],
        ai_available: false,
        warnings: [...warnings, 'No se pudo consultar Yahoo Finance. Podés registrar el activo manualmente.']
      });
    }
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// Ratios de CEDEARs (dinámicos)
// -------------------------------------------------------------

// GET /cedear-ratios - Lista todos los ratios de CEDEARs configurados
router.get('/cedear-ratios', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT ticker, underlying_ticker, ratio_cedear, ratio_underlying, updated_at
      FROM cartera_cedear_ratios
      ORDER BY ticker COLLATE NOCASE ASC
    `).all();
    return res.json({ success: true, data: rows });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /cedear-ratios/:ticker - Crea o actualiza el ratio de un CEDEAR
router.put('/cedear-ratios/:ticker', (req, res) => {
  try {
    const ticker = normalizeTicker(req.params.ticker);
    if (!ticker) {
      return res.status(400).json({ success: false, error: 'Ticker de CEDEAR inválido.' });
    }
    const underlyingTicker = normalizeTicker(req.body?.underlying_ticker);
    if (!underlyingTicker) {
      return res.status(400).json({ success: false, error: 'Ticker subyacente inválido.' });
    }
    const ratioCedear = Number(req.body?.ratio_cedear);
    const ratioUnderlying = req.body?.ratio_underlying !== undefined && req.body.ratio_underlying !== null && req.body.ratio_underlying !== ''
      ? Number(req.body.ratio_underlying)
      : 1;
    if (!Number.isInteger(ratioCedear) || ratioCedear <= 0) {
      return res.status(400).json({ success: false, error: 'El ratio de CEDEARs debe ser un entero positivo.' });
    }
    if (!Number.isInteger(ratioUnderlying) || ratioUnderlying <= 0) {
      return res.status(400).json({ success: false, error: 'El ratio del subyacente debe ser un entero positivo.' });
    }

    db.prepare(`
      INSERT INTO cartera_cedear_ratios (ticker, underlying_ticker, ratio_cedear, ratio_underlying, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(ticker) DO UPDATE SET
        underlying_ticker = excluded.underlying_ticker,
        ratio_cedear = excluded.ratio_cedear,
        ratio_underlying = excluded.ratio_underlying,
        updated_at = datetime('now')
    `).run(ticker, underlyingTicker, ratioCedear, ratioUnderlying);

    const saved = db.prepare('SELECT ticker, underlying_ticker, ratio_cedear, ratio_underlying, updated_at FROM cartera_cedear_ratios WHERE ticker = ?').get(ticker);
    return res.json({ success: true, data: saved });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// Activos y listings (literales antes que parametrizadas)
// -------------------------------------------------------------

// GET /assets - Listado con filtros
router.get('/assets', (req, res) => {
  try {
    const { q, category_id, asset_class, include_inactive, watchlist_id } = req.query;

    if (asset_class && !ASSET_CLASSES.includes(asset_class)) {
      return res.status(400).json({ success: false, error: 'Clase de activo inválida.' });
    }

    let categoryId = null;
    if (category_id === 'none') {
      categoryId = 'none';
    } else if (category_id !== undefined && category_id !== '') {
      const parsedCatId = Number(category_id);
      if (!Number.isInteger(parsedCatId)) {
        return res.status(400).json({ success: false, error: 'ID de categoría inválido.' });
      }
      categoryId = parsedCatId;
    }

    let watchlistId = null;
    if (watchlist_id === 'any') {
      watchlistId = 'any';
    } else if (watchlist_id !== undefined && watchlist_id !== '') {
      const parsedWlId = Number(watchlist_id);
      if (!Number.isInteger(parsedWlId)) {
        return res.status(400).json({ success: false, error: 'ID de watchlist inválido.' });
      }
      watchlistId = parsedWlId;
    }

    const includeInactive = parseBoolInt(include_inactive, 0) === 1;

    const data = listCarteraAssets({
      q: q ? String(q).trim() : null,
      categoryId,
      assetClass: asset_class || null,
      includeInactive,
      watchlistId
    });

    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /assets - Registrar activo y listing primario
router.post('/assets', async (req, res) => {
  try {
    // 1. Validar entradas
    const ticker = normalizeTicker(req.body?.ticker);
    if (!ticker) {
      return res.status(400).json({ success: false, error: 'Ticker inválido.' });
    }

    const exchange = typeof req.body?.exchange === 'string' && req.body.exchange.trim()
      ? req.body.exchange.trim().toUpperCase()
      : 'US';
    if (exchange.length < 1 || exchange.length > 10) {
      return res.status(400).json({ success: false, error: 'Exchange inválido.' });
    }

    const currency = typeof req.body?.currency === 'string' && req.body.currency.trim()
      ? req.body.currency.trim().toUpperCase()
      : 'USD';
    if (!CARTERA_CURRENCIES.includes(currency)) {
      return res.status(400).json({ success: false, error: 'Moneda no soportada.' });
    }

    const assetClass = req.body?.asset_class;
    if (!assetClass || !ASSET_CLASSES.includes(assetClass)) {
      return res.status(400).json({ success: false, error: 'Elegí la clase del activo.' });
    }

    let categoryId = null;
    if (req.body?.category_id !== undefined && req.body.category_id !== null && req.body.category_id !== '') {
      const cat = getCarteraCategory(req.body.category_id);
      if (!cat) {
        return res.status(400).json({ success: false, error: 'La categoría no existe.' });
      }
      categoryId = cat.id;
    }

    let isin = null;
    if (req.body?.isin !== undefined && req.body.isin !== null && req.body.isin !== '') {
      isin = typeof req.body.isin === 'string' ? req.body.isin.trim().toUpperCase() : '';
      if (!isValidIsin(isin)) {
        return res.status(400).json({ success: false, error: 'El ISIN no es válido.' });
      }
    }

    let validatedDefaultAccountId = null;
    const default_account_id = req.body?.default_account_id ?? req.body?.initial_listing?.default_account_id;
    if (default_account_id !== undefined && default_account_id !== null && default_account_id !== '') {
      const parsedDefaultAccountId = Number(default_account_id);
      if (!Number.isInteger(parsedDefaultAccountId)) {
        return res.status(400).json({ success: false, error: 'ID de cuenta inválido.' });
      }
      const acc = db.prepare('SELECT id, type, is_active FROM accounts WHERE id = ?').get(parsedDefaultAccountId);
      if (!acc || !acc.is_active) {
        return res.status(400).json({ success: false, error: 'La cuenta asignada no existe o no está activa.' });
      }
      if (acc.type !== 'broker' && acc.type !== 'exchange') {
        return res.status(400).json({ success: false, error: 'Elegí una cuenta activa de tipo Broker o Exchange.' });
      }
      validatedDefaultAccountId = parsedDefaultAccountId;
    }

    const providerSymbol = cleanText(req.body?.provider_symbol, 20);
    const enrich = parseBoolInt(req.body?.enrich, providerSymbol ? 1 : 0) === 1;
    const notes = cleanText(req.body?.notes, 500);
    const cleanName = cleanText(req.body?.name, 120);
    let riskLevel = null;
    if (req.body?.risk_level !== undefined) {
      const parsedRisk = parseRiskLevelInput(req.body.risk_level, 'Nivel de riesgo');
      if (!parsedRisk.ok) {
        return res.status(400).json({ success: false, error: parsedRisk.error });
      }
      riskLevel = parsedRisk.value;
    }
    const rawInitialPrice = req.body?.initial_price != null ? Number(req.body.initial_price) : NaN;
    const initialPrice = Number.isFinite(rawInitialPrice) && rawInitialPrice > 0 ? rawInitialPrice : null;

    // Optional explicit multi-listing attachment
    let attachToAsset = null;
    if (req.body?.attach_to_asset_id !== undefined && req.body.attach_to_asset_id !== null && req.body.attach_to_asset_id !== '') {
      const attachId = Number(req.body.attach_to_asset_id);
      if (!Number.isInteger(attachId) || attachId <= 0) {
        return res.status(400).json({ success: false, error: 'ID de activo a vincular inválido.' });
      }
      attachToAsset = db.prepare('SELECT * FROM cartera_assets WHERE id = ?').get(attachId);
      if (!attachToAsset) {
        return res.status(404).json({ success: false, error: 'El activo destino para vincular la cotización no existe.' });
      }
    }

    // Optional manual sector weights
    let manualSectorWeightsJson = null;
    let hasManualSectorWeights = false;
    if (req.body?.sector_weights !== undefined || req.body?.sector_weights_json !== undefined) {
      const rawSw = req.body.sector_weights !== undefined ? req.body.sector_weights : req.body.sector_weights_json;
      const parsedSw = parseSectorWeightsInput(rawSw);
      if (!parsedSw.ok) {
        return res.status(400).json({ success: false, error: parsedSw.error });
      }
      manualSectorWeightsJson = parsedSw.value;
      hasManualSectorWeights = true;
    }

    // Optional CEDEAR ratio payload
    let cedearRatioInput = null;
    if (assetClass === 'cedear' && req.body?.cedear_ratio && typeof req.body.cedear_ratio === 'object') {
      const uTicker = normalizeTicker(req.body.cedear_ratio.underlying_ticker);
      const rCedear = Number(req.body.cedear_ratio.ratio_cedear);
      const rUnderlying = req.body.cedear_ratio.ratio_underlying ? Number(req.body.cedear_ratio.ratio_underlying) : 1;
      if (uTicker && Number.isInteger(rCedear) && rCedear > 0 && Number.isInteger(rUnderlying) && rUnderlying > 0) {
        cedearRatioInput = { underlying_ticker: uTicker, ratio_cedear: rCedear, ratio_underlying: rUnderlying };
      }
    }

    // Verificar si el listing ya existe
    const existingListing = getListingByTicker(ticker, exchange);
    if (existingListing) {
      return res.status(409).json({ success: false, error: 'Ese activo ya está registrado en el catálogo.' });
    }

    // 2. Enriquecimiento externo fuera de la transacción
    const warnings = [];
    let profile = null;
    let figis = null;

    if (enrich && (isUsExchange(exchange) || exchange === 'LSE')) {
      if (isUsExchange(exchange) && hasFinnhubKey()) {
        try {
          profile = await getCompanyProfile(providerSymbol || ticker);
        } catch (err) {
          if (err instanceof ProviderError) {
            warnings.push('No se pudo traer el perfil: ' + err.message);
          } else {
            throw err;
          }
        }
      }

      try {
        figis = await mapUsTicker(ticker, isUsExchange(exchange) ? 'US' : exchange);
        if (!figis) {
          warnings.push('OpenFIGI no encontró el ticker; el activo se registra sin FIGI.');
        }
      } catch (err) {
        if (err instanceof ProviderError) {
          warnings.push('No se pudo obtener el FIGI: ' + err.message);
        } else {
          throw err;
        }
      }
    }

    // Perfil cualitativo de Yahoo Finance (descripción, sector, industria, país y look-through sectorial ETF)
    let yahooProfile = null;
    const yahooProfileFn = testHooks?.getYahooAssetProfile || getYahooAssetProfile;
    if (enrich || assetClass === 'etf') {
      try {
        const ySym = providerSymbol || resolveYahooSymbol({ ticker, exchange, currency, asset_class: assetClass, isin }) || ticker;
        yahooProfile = await yahooProfileFn(ySym);
        if (ySym !== ticker && (!yahooProfile || (!yahooProfile.description && !yahooProfile.sector_weights))) {
          const fallbackProfile = await yahooProfileFn(ticker).catch(() => null);
          if (fallbackProfile && (fallbackProfile.description || fallbackProfile.sector_weights)) {
            yahooProfile = fallbackProfile;
          }
        }
      } catch (err) {
        // Non-blocking warning: failure in Yahoo qualitative profile should not prevent asset registration
      }
    }

    const yahooDescription = yahooProfile?.description && typeof yahooProfile.description === 'string'
      ? cleanText(yahooProfile.description, 4000)
      : null;
    const yahooSector = yahooProfile?.sector && typeof yahooProfile.sector === 'string'
      ? cleanText(yahooProfile.sector, 80)
      : null;
    const yahooIndustry = yahooProfile?.industry && typeof yahooProfile.industry === 'string'
      ? cleanText(yahooProfile.industry, 80)
      : null;
    const yahooCountry = yahooProfile?.country && typeof yahooProfile.country === 'string'
      ? cleanText(yahooProfile.country, 80)
      : null;
    const autoSectorWeightsJson = !hasManualSectorWeights && assetClass === 'etf' && yahooProfile?.sector_weights
      ? JSON.stringify(yahooProfile.sector_weights)
      : null;
    const finalSectorWeightsJson = hasManualSectorWeights ? manualSectorWeightsJson : autoSectorWeightsJson;

    const userDescription = cleanText(req.body?.description, 4000);
    const userSector = cleanText(req.body?.sector, 80);
    const userIndustry = cleanText(req.body?.industry, 80);

    const finalDescription = userDescription || yahooDescription || null;
    const finalSector = userSector || yahooSector || null;
    const finalIndustry = userIndustry || yahooIndustry || (profile?.finnhubIndustry ? cleanText(profile.finnhubIndustry, 80) : null);
    const finalCountry = cleanText(req.body?.country, 80) || yahooCountry || (profile?.country ? cleanText(profile.country, 80) : null);

    // 3. Resolución de nombre
    const finalName = cleanName || (profile?.name ? cleanText(profile.name, 120) : null) || (attachToAsset ? attachToAsset.name : null);
    if (!finalName) {
      return res.status(400).json({ success: false, error: 'Falta el nombre del activo.' });
    }

    // 4. Búsqueda de activo existente para agrupar cotización (explícita o por ISIN/FIGI)
    let existingAsset = attachToAsset;
    if (!existingAsset && isin) {
      existingAsset = db.prepare('SELECT * FROM cartera_assets WHERE isin = ?').get(isin);
    }
    if (!existingAsset && figis?.shareClassFIGI) {
      existingAsset = db.prepare('SELECT * FROM cartera_assets WHERE share_class_figi = ?').get(figis.shareClassFIGI);
    }

    // 5. Escritura atómica en base de datos
    let targetAssetId = existingAsset ? existingAsset.id : null;
    let createdListingId = null;

    try {
      withTransaction(() => {
        if (existingAsset) {
          warnings.push(`Se agregó como otra cotización de «${existingAsset.name}».`);
          if (isin && !existingAsset.isin) {
            db.prepare("UPDATE cartera_assets SET isin = ?, updated_at = datetime('now') WHERE id = ?").run(isin, existingAsset.id);
          }
          if (yahooDescription || finalSector || finalIndustry || finalSectorWeightsJson) {
            db.prepare(`
              UPDATE cartera_assets SET
                description_yahoo = COALESCE(description_yahoo, ?),
                description = COALESCE(description, ?),
                sector = COALESCE(sector, ?),
                industry = COALESCE(industry, ?),
                sector_weights_json = COALESCE(sector_weights_json, ?),
                updated_at = datetime('now')
              WHERE id = ?
            `).run(yahooDescription, finalDescription, finalSector, finalIndustry, finalSectorWeightsJson, existingAsset.id);
          }
          const lInfo = db.prepare(`
            INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, figi, provider_symbol, is_primary, default_account_id)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?)
          `).run(existingAsset.id, ticker, exchange, currency, figis?.figi ?? null, providerSymbol, validatedDefaultAccountId);
          createdListingId = Number(lInfo.lastInsertRowid);
        } else {
          const info = db.prepare(`
            INSERT INTO cartera_assets (name, asset_class, category_id, isin, share_class_figi, country, sector, industry, description, description_yahoo, sector_weights_json, risk_level, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            finalName,
            assetClass,
            categoryId,
            isin,
            figis?.shareClassFIGI ?? null,
            finalCountry,
            finalSector,
            finalIndustry,
            finalDescription,
            yahooDescription,
            finalSectorWeightsJson,
            riskLevel,
            notes
          );
          targetAssetId = Number(info.lastInsertRowid);
          if (categoryId !== null) {
            const activeProfileId = getActiveStrategyProfileId();
            if (activeProfileId !== null) {
              upsertProfileAsset(activeProfileId, targetAssetId, { category_id: categoryId });
            }
          }
          const lInfo = db.prepare(`
            INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, figi, provider_symbol, is_primary, default_account_id)
            VALUES (?, ?, ?, ?, ?, ?, 1, ?)
          `).run(targetAssetId, ticker, exchange, currency, figis?.figi ?? null, providerSymbol, validatedDefaultAccountId);
          createdListingId = Number(lInfo.lastInsertRowid);
        }

        if (initialPrice && createdListingId) {
          db.prepare(`
            INSERT INTO cartera_prices (listing_id, source, price, currency, as_of, fetched_at)
            VALUES (?, 'yahoo', ?, ?, ?, datetime('now'))
            ON CONFLICT(listing_id, source) DO UPDATE SET
              price = excluded.price,
              currency = excluded.currency,
              as_of = excluded.as_of,
              fetched_at = excluded.fetched_at
          `).run(createdListingId, initialPrice, currency, new Date().toISOString());
        }

        if (cedearRatioInput) {
          db.prepare(`
            INSERT INTO cartera_cedear_ratios (ticker, underlying_ticker, ratio_cedear, ratio_underlying, updated_at)
            VALUES (?, ?, ?, ?, datetime('now'))
            ON CONFLICT(ticker) DO UPDATE SET
              underlying_ticker = excluded.underlying_ticker,
              ratio_cedear = excluded.ratio_cedear,
              ratio_underlying = excluded.ratio_underlying,
              updated_at = datetime('now')
          `).run(ticker, cedearRatioInput.underlying_ticker, cedearRatioInput.ratio_cedear, cedearRatioInput.ratio_underlying);
        }
      });
    } catch (err) {
      if (err.message && err.message.includes('UNIQUE')) {
        if (err.message.includes('cartera_listings')) {
          return res.status(409).json({ success: false, error: 'Ese activo ya está registrado en el catálogo.' });
        }
        return res.status(409).json({ success: false, error: 'Ya hay otro activo con ese ISIN o FIGI.' });
      }
      throw err;
    }

    const savedAsset = getCarteraAsset(targetAssetId);
    return res.status(201).json({ success: true, data: savedAsset, warnings });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /listings/:id - Borrar una cotización específica
router.delete('/listings/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const listing = db.prepare('SELECT * FROM cartera_listings WHERE id = ?').get(id);
    if (!listing) {
      return res.status(404).json({ success: false, error: 'Cotización no encontrada.' });
    }

    const hasTrades = db.prepare('SELECT 1 FROM cartera_trades WHERE listing_id = ? LIMIT 1').get(Number(req.params.id));
    if (hasTrades) {
      return res.status(409).json({ success: false, error: 'La cotización tiene operaciones registradas.' });
    }

    const countRow = db.prepare('SELECT COUNT(*) AS c FROM cartera_listings WHERE asset_id = ?').get(listing.asset_id);
    if (countRow.c <= 1) {
      return res.status(409).json({ success: false, error: 'Un activo necesita al menos una cotización. Si querés, borrá el activo.' });
    }

    withTransaction(() => {
      db.prepare('DELETE FROM cartera_listings WHERE id = ?').run(id);
      if (listing.is_primary) {
        const next = db.prepare('SELECT id FROM cartera_listings WHERE asset_id = ? ORDER BY id ASC LIMIT 1').get(listing.asset_id);
        if (next) {
          db.prepare('UPDATE cartera_listings SET is_primary = 1 WHERE id = ?').run(next.id);
        }
      }
    });

    return res.json({ success: true, data: { id } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /listings/:id - Actualizar atributos de una cotización (plataforma preferida)
router.put('/listings/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const listing = db.prepare('SELECT * FROM cartera_listings WHERE id = ?').get(id);
    if (!listing) {
      return res.status(404).json({ success: false, error: 'Cotización no encontrada.' });
    }

    let defaultAccountId = listing.default_account_id;
    if (req.body.default_account_id !== undefined) {
      if (req.body.default_account_id === null || req.body.default_account_id === '') {
        defaultAccountId = null;
      } else {
        const accId = Number(req.body.default_account_id);
        const account = db.prepare('SELECT id, type, is_active FROM accounts WHERE id = ?').get(accId);
        if (!account || !account.is_active) {
          return res.status(400).json({ success: false, error: 'La cuenta asignada no existe o no está activa.' });
        }
        if (account.type !== 'broker' && account.type !== 'exchange') {
          return res.status(400).json({ success: false, error: 'Elegí una cuenta activa de tipo Broker o Exchange.' });
        }
        defaultAccountId = accId;
      }
    }

    db.prepare('UPDATE cartera_listings SET default_account_id = ? WHERE id = ?').run(defaultAccountId, id);
    const updated = db.prepare('SELECT * FROM cartera_listings WHERE id = ?').get(id);

    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /assets/bulk-update - Actualización en lote (bloque, convicción, call, activo/inactivo)
router.post('/assets/bulk-update', (req, res) => {
  try {
    const rawIds = req.body?.asset_ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Seleccioná al menos un activo.' });
    }
    const assetIds = [...new Set(rawIds.map((v) => Number(v)))];
    if (assetIds.some((id) => !Number.isInteger(id) || id <= 0)) {
      return res.status(400).json({ success: false, error: 'Lista de IDs de activos inválida.' });
    }

    const updates = [];
    const params = [];

    if (req.body?.category_id !== undefined) {
      let catId = null;
      if (req.body.category_id !== null && req.body.category_id !== '') {
        const cat = getCarteraCategory(req.body.category_id);
        if (!cat) {
          return res.status(400).json({ success: false, error: 'La categoría no existe.' });
        }
        catId = cat.id;
      }
      updates.push('category_id = ?');
      params.push(catId);
    }

    if (req.body?.conviction_tier !== undefined) {
      let tierVal = null;
      if (req.body.conviction_tier !== null && req.body.conviction_tier !== '') {
        if (!CONVICTION_TIERS.includes(req.body.conviction_tier)) {
          return res.status(400).json({ success: false, error: 'Nivel de convicción inválido (usá tier_1, tier_2 o tier_3).' });
        }
        tierVal = req.body.conviction_tier;
      }
      updates.push('conviction_tier = ?');
      params.push(tierVal);
    }

    if (req.body?.my_call !== undefined) {
      let callVal = null;
      if (req.body.my_call !== null && req.body.my_call !== '') {
        if (!CALLS.includes(req.body.my_call)) {
          return res.status(400).json({ success: false, error: 'Call inválido.' });
        }
        callVal = req.body.my_call;
      }
      updates.push('my_call = ?');
      params.push(callVal);
      updates.push("my_call_updated_at = datetime('now')");
    }

    if (req.body?.risk_level !== undefined) {
      const parsedRisk = parseRiskLevelInput(req.body.risk_level, 'Nivel de riesgo');
      if (!parsedRisk.ok) {
        return res.status(400).json({ success: false, error: parsedRisk.error });
      }
      updates.push('risk_level = ?');
      params.push(parsedRisk.value);
    }

    if (req.body?.is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(parseBoolInt(req.body.is_active, 1));
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, error: 'Indicá al menos un campo para actualizar en lote.' });
    }

    updates.push("updated_at = datetime('now')");

    let updatedCount = 0;
    const placeholders = assetIds.map(() => '?').join(', ');
    const profileFields = {};
    if (req.body?.category_id !== undefined) {
      profileFields.category_id = req.body.category_id === null || req.body.category_id === '' ? null : Number(req.body.category_id);
    }
    if (req.body?.conviction_tier !== undefined) {
      profileFields.conviction_tier = req.body.conviction_tier === null || req.body.conviction_tier === '' ? null : req.body.conviction_tier;
    }
    withTransaction(() => {
      const info = db.prepare(`UPDATE cartera_assets SET ${updates.join(', ')} WHERE id IN (${placeholders})`)
        .run(...params, ...assetIds);
      updatedCount = Number(info.changes);
      if (Object.keys(profileFields).length > 0) {
        const activeProfileId = getActiveStrategyProfileId();
        if (activeProfileId !== null) {
          for (const aid of assetIds) {
            upsertProfileAsset(activeProfileId, aid, profileFields);
          }
        }
      }
    });

    return res.json({
      success: true,
      data: { updated_count: updatedCount, asset_ids: assetIds }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /assets/bulk-delete - Borrado en lote protegiendo activos con historial en cartera_trades
router.post('/assets/bulk-delete', (req, res) => {
  try {
    const rawIds = req.body?.asset_ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Seleccioná al menos un activo.' });
    }
    const assetIds = [...new Set(rawIds.map((v) => Number(v)))];
    if (assetIds.some((id) => !Number.isInteger(id) || id <= 0)) {
      return res.status(400).json({ success: false, error: 'Lista de IDs de activos inválida.' });
    }

    const deletedIds = [];
    const skippedWithTrades = [];

    withTransaction(() => {
      const findAsset = db.prepare(`
        SELECT a.id, a.name,
               (SELECT l.ticker FROM cartera_listings l WHERE l.asset_id = a.id ORDER BY l.is_primary DESC, l.id ASC LIMIT 1) AS ticker
        FROM cartera_assets a
        WHERE a.id = ?
      `);
      const countTrades = db.prepare(`
        SELECT COUNT(*) AS c
        FROM cartera_trades t
        JOIN cartera_listings l ON l.id = t.listing_id
        WHERE l.asset_id = ?
      `);
      const deleteAsset = db.prepare('DELETE FROM cartera_assets WHERE id = ?');

      for (const id of assetIds) {
        const asset = findAsset.get(id);
        if (!asset) continue;
        const tradeCount = Number(countTrades.get(id)?.c || 0);
        if (tradeCount > 0) {
          skippedWithTrades.push({
            id: asset.id,
            ticker: asset.ticker || null,
            name: asset.name,
            trade_count: tradeCount
          });
        } else {
          deleteAsset.run(id);
          deletedIds.push(asset.id);
        }
      }
    });

    return res.json({
      success: true,
      data: {
        deleted_ids: deletedIds,
        skipped_with_trades: skippedWithTrades
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Helper: repairs metadata for a single asset without touching listing.id or cartera_trades
async function repairSingleAssetMetadata(assetId, { overwriteSectors = false } = {}) {
  const asset = db.prepare('SELECT * FROM cartera_assets WHERE id = ?').get(Number(assetId));
  if (!asset) return { notFound: true };

  const primary = db.prepare(`
    SELECT * FROM cartera_listings
    WHERE asset_id = ?
    ORDER BY is_primary DESC, id ASC
    LIMIT 1
  `).get(asset.id);
  if (!primary) return { notFound: true };

  const warnings = [];
  const changes = [];
  const resolveQuoteFn = testHooks?.resolveYahooQuoteForListing || resolveYahooQuoteForListing;
  const yahooProfileFn = testHooks?.getYahooAssetProfile || getYahooAssetProfile;
  const refreshPricesFn = testHooks?.refreshPrices || refreshPrices;

  let resolvedSymbol = primary.provider_symbol || resolveYahooSymbol({
    ticker: primary.ticker,
    exchange: primary.exchange,
    currency: primary.currency,
    asset_class: asset.asset_class,
    isin: asset.isin
  }) || primary.ticker;
  let quote = null;

  try {
    const resolved = await resolveQuoteFn({
      ticker: primary.ticker,
      provider_symbol: primary.provider_symbol,
      exchange: primary.exchange,
      currency: primary.currency,
      asset_class: asset.asset_class,
      isin: asset.isin
    });
    if (resolved?.symbol) resolvedSymbol = resolved.symbol;
    if (resolved?.quote) quote = resolved.quote;
  } catch {
    warnings.push(`No se pudo obtener cotización en Yahoo Finance para ${primary.ticker}.`);
  }

  let yahooProfile = null;
  try {
    yahooProfile = await yahooProfileFn(resolvedSymbol);
  } catch {
    // Non-blocking
  }

  // Lookup CIK from local sec_cik_map if missing
  let resolvedCik = asset.cik || null;
  if (!resolvedCik) {
    try {
      const mdb = getMarketDb();
      const cikRow = mdb.prepare('SELECT cik10 FROM sec_cik_map WHERE ticker = ? COLLATE NOCASE').get(primary.ticker);
      if (cikRow?.cik10) resolvedCik = cikRow.cik10;
    } catch {}
  }

  // Determine new listing fields
  let newExchange = primary.exchange;
  if (primary.exchange === 'US' && quote?.exchange) {
    const mapped = mapYahooExchange(quote.exchange, resolvedSymbol);
    if (mapped && mapped !== 'US') {
      const collision = db.prepare('SELECT id FROM cartera_listings WHERE ticker = ? AND exchange = ? AND id != ?')
        .get(primary.ticker, mapped, primary.id);
      if (!collision) {
        newExchange = mapped;
        changes.push(`exchange: US → ${mapped}`);
      }
    }
  }

  const newProviderSymbol = resolvedSymbol || primary.provider_symbol;
  if (newProviderSymbol && newProviderSymbol !== primary.provider_symbol) {
    changes.push(`provider_symbol: ${newProviderSymbol}`);
  }

  // Currency protection: NEVER alter listing.currency if it already has trades
  const tradeCount = Number(
    db.prepare('SELECT COUNT(*) AS c FROM cartera_trades WHERE listing_id = ?').get(primary.id)?.c || 0
  );
  let newCurrency = primary.currency;
  const detectedCurrency = quote?.currency ? String(quote.currency).trim().toUpperCase() : null;
  if (detectedCurrency && detectedCurrency !== primary.currency && CARTERA_CURRENCIES.includes(detectedCurrency)) {
    if (tradeCount === 0) {
      newCurrency = detectedCurrency;
      changes.push(`currency: ${primary.currency} → ${detectedCurrency}`);
    } else {
      warnings.push(`La cotización en Yahoo indica ${detectedCurrency}, pero se conservó ${primary.currency} porque el activo ya tiene ${tradeCount} operación(es) registrada(s).`);
    }
  }

  const yahooDesc = yahooProfile?.description ? cleanText(yahooProfile.description, 4000) : null;
  const yahooSector = yahooProfile?.sector ? cleanText(yahooProfile.sector, 80) : null;
  const yahooIndustry = yahooProfile?.industry ? cleanText(yahooProfile.industry, 80) : null;
  const yahooCountry = yahooProfile?.country ? cleanText(yahooProfile.country, 80) : null;
  const yahooSectorWeightsJson = asset.asset_class === 'etf' && yahooProfile?.sector_weights
    ? JSON.stringify(yahooProfile.sector_weights)
    : null;

  withTransaction(() => {
    if (newExchange !== primary.exchange || newProviderSymbol !== primary.provider_symbol || newCurrency !== primary.currency) {
      db.prepare(`
        UPDATE cartera_listings
        SET exchange = ?, provider_symbol = ?, currency = ?
        WHERE id = ?
      `).run(newExchange, newProviderSymbol, newCurrency, primary.id);
    }

    const nextSectorWeights = yahooSectorWeightsJson
      ? (overwriteSectors || !asset.sector_weights_json ? yahooSectorWeightsJson : asset.sector_weights_json)
      : asset.sector_weights_json;

    db.prepare(`
      UPDATE cartera_assets
      SET sector = COALESCE(sector, ?),
          industry = COALESCE(industry, ?),
          country = COALESCE(country, ?),
          description_yahoo = COALESCE(?, description_yahoo),
          description = COALESCE(description, ?),
          cik = COALESCE(cik, ?),
          sector_weights_json = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      yahooSector,
      yahooIndustry,
      yahooCountry,
      yahooDesc,
      yahooDesc,
      resolvedCik,
      nextSectorWeights,
      asset.id
    );
  });

  // Trigger immediate price refresh for the primary listing
  try {
    if (quote && quote.price != null) {
      const asOf = quote.as_of || new Date().toISOString().slice(0, 10);
      db.prepare(`
        INSERT INTO cartera_prices (listing_id, source, price, currency, as_of, prev_close, change_pct, fetched_at)
        VALUES (?, 'yahoo', ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(listing_id, source) DO UPDATE SET
          price = excluded.price,
          currency = excluded.currency,
          as_of = excluded.as_of,
          prev_close = COALESCE(excluded.prev_close, cartera_prices.prev_close),
          change_pct = COALESCE(excluded.change_pct, cartera_prices.change_pct),
          fetched_at = excluded.fetched_at
      `).run(primary.id, quote.price, quote.currency || newCurrency, asOf, quote.prev_close ?? null, quote.change_pct ?? null);
    } else if (!testHooks?.skipPriceRefresh) {
      await refreshPricesFn([primary.id]);
    }
  } catch {
    // Non-blocking
  }

  return {
    notFound: false,
    asset: getCarteraAsset(asset.id),
    changes,
    warnings
  };
}

// POST /assets/bulk-repair - Reparación de metadata en lote (literal antes que /:id)
router.post('/assets/bulk-repair', async (req, res) => {
  try {
    const overwriteSectors = Boolean(req.body?.overwrite_sectors);
    let assetIds = [];

    if (Array.isArray(req.body?.asset_ids) && req.body.asset_ids.length > 0) {
      assetIds = [...new Set(req.body.asset_ids.map((v) => Number(v)))];
      if (assetIds.some((id) => !Number.isInteger(id) || id <= 0)) {
        return res.status(400).json({ success: false, error: 'Lista de IDs de activos inválida.' });
      }
    } else {
      const rows = db.prepare(`
        SELECT DISTINCT a.id
        FROM cartera_assets a
        JOIN cartera_listings l ON l.asset_id = a.id AND l.is_primary = 1
        WHERE a.is_active = 1
          AND (l.exchange = 'US' OR l.provider_symbol IS NULL OR a.sector IS NULL OR (a.asset_class = 'etf' AND a.sector_weights_json IS NULL))
        ORDER BY a.id ASC
        LIMIT 50
      `).all();
      assetIds = rows.map((r) => r.id);
    }

    const updatedIds = [];
    const warnings = [];
    const errors = [];

    for (const id of assetIds.slice(0, 50)) {
      try {
        const result = await repairSingleAssetMetadata(id, { overwriteSectors });
        if (!result.notFound) {
          updatedIds.push(id);
          if (result.warnings.length > 0) warnings.push(...result.warnings);
        }
      } catch (err) {
        errors.push({ asset_id: id, error: err.message });
      }
    }

    return res.json({
      success: true,
      data: {
        repaired_count: updatedIds.length,
        updated_ids: updatedIds,
        errors
      },
      warnings
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /assets/:id/repair-metadata - Re-sincronizar / reparar ficha de un activo
router.post('/assets/:id/repair-metadata', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'ID de activo inválido.' });
    }
    const overwriteSectors = Boolean(req.body?.overwrite_sectors);
    const result = await repairSingleAssetMetadata(id, { overwriteSectors });
    if (result.notFound) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }
    return res.json({
      success: true,
      data: result.asset,
      changes: result.changes,
      warnings: result.warnings
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /assets/:id/analyze-llm - Disparar auditoria LLM de 3 pasadas
router.post('/assets/:id/analyze-llm', handleAnalyzeAsset);

// GET /assets/:id - Obtener un activo por ID
router.get('/assets/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const asset = getCarteraAsset(id);
    if (!asset) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    return res.json({ success: true, data: asset });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /assets/:id - Actualizar datos del activo
router.put('/assets/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM cartera_assets WHERE id = ?').get(id);
    if (!current) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    const updates = [];
    const params = [];

    if (req.body?.name !== undefined) {
      const raw = typeof req.body.name === 'string' ? req.body.name.trim() : '';
      if (!raw || raw.length > 120) {
        return res.status(400).json({ success: false, error: 'El nombre es obligatorio y debe tener hasta 120 caracteres.' });
      }
      updates.push('name = ?');
      params.push(raw);
    }

    if (req.body?.asset_class !== undefined) {
      if (!ASSET_CLASSES.includes(req.body.asset_class)) {
        return res.status(400).json({ success: false, error: 'Clase de activo inválida.' });
      }
      updates.push('asset_class = ?');
      params.push(req.body.asset_class);
    }

    if (req.body?.category_id !== undefined) {
      let catId = null;
      if (req.body.category_id !== null && req.body.category_id !== '') {
        const cat = getCarteraCategory(req.body.category_id);
        if (!cat) {
          return res.status(400).json({ success: false, error: 'La categoría no existe.' });
        }
        catId = cat.id;
      }
      updates.push('category_id = ?');
      params.push(catId);
    }

    if (req.body?.isin !== undefined) {
      let isinVal = null;
      if (req.body.isin !== null && req.body.isin !== '') {
        isinVal = typeof req.body.isin === 'string' ? req.body.isin.trim().toUpperCase() : '';
        if (!isValidIsin(isinVal)) {
          return res.status(400).json({ success: false, error: 'El ISIN no es válido.' });
        }
        const clash = db.prepare('SELECT id FROM cartera_assets WHERE isin = ? AND id != ?').get(isinVal, current.id);
        if (clash) {
          return res.status(409).json({ success: false, error: 'Ya hay otro activo con ese ISIN.' });
        }
      }
      updates.push('isin = ?');
      params.push(isinVal);
    }

    if (req.body?.country !== undefined) {
      updates.push('country = ?');
      params.push(cleanText(req.body.country, 80));
    }

    if (req.body?.sector !== undefined) {
      updates.push('sector = ?');
      params.push(cleanText(req.body.sector, 80));
    }

    if (req.body?.industry !== undefined) {
      updates.push('industry = ?');
      params.push(cleanText(req.body.industry, 80));
    }

    if (req.body?.description !== undefined) {
      updates.push('description = ?');
      params.push(cleanText(req.body.description, 4000));
    }

    if (req.body?.description_yahoo !== undefined) {
      updates.push('description_yahoo = ?');
      params.push(cleanText(req.body.description_yahoo, 4000));
    }

    if (req.body?.description_alphavantage !== undefined) {
      updates.push('description_alphavantage = ?');
      params.push(cleanText(req.body.description_alphavantage, 4000));
    }

    if (req.body?.my_call !== undefined) {
      let callVal = null;
      if (req.body.my_call !== null && req.body.my_call !== '') {
        if (!CALLS.includes(req.body.my_call)) {
          return res.status(400).json({ success: false, error: 'Call inválido.' });
        }
        callVal = req.body.my_call;
      }
      updates.push('my_call = ?');
      params.push(callVal);
      if (callVal !== current.my_call) {
        updates.push("my_call_updated_at = datetime('now')");
      }
    }

    if (req.body?.my_thesis !== undefined) {
      updates.push('my_thesis = ?');
      params.push(cleanText(req.body.my_thesis, 4000));
    }

    if (req.body?.conviction_tier !== undefined) {
      let tierVal = null;
      if (req.body.conviction_tier !== null && req.body.conviction_tier !== '') {
        if (!CONVICTION_TIERS.includes(req.body.conviction_tier)) {
          return res.status(400).json({ success: false, error: 'Nivel de convicción inválido (usá tier_1, tier_2 o tier_3).' });
        }
        tierVal = req.body.conviction_tier;
      }
      updates.push('conviction_tier = ?');
      params.push(tierVal);
    }

    if (req.body?.exit_rule !== undefined) {
      updates.push('exit_rule = ?');
      params.push(cleanText(req.body.exit_rule, 1000));
    }

    if (req.body?.risk_level !== undefined) {
      const parsedRisk = parseRiskLevelInput(req.body.risk_level, 'Nivel de riesgo');
      if (!parsedRisk.ok) {
        return res.status(400).json({ success: false, error: parsedRisk.error });
      }
      updates.push('risk_level = ?');
      params.push(parsedRisk.value);
    }

    if (req.body?.notes !== undefined) {
      updates.push('notes = ?');
      params.push(cleanText(req.body.notes, 500));
    }

    if (req.body?.sector_weights !== undefined || req.body?.sector_weights_json !== undefined) {
      const rawSw = req.body.sector_weights !== undefined ? req.body.sector_weights : req.body.sector_weights_json;
      const parsedSw = parseSectorWeightsInput(rawSw);
      if (!parsedSw.ok) {
        return res.status(400).json({ success: false, error: parsedSw.error });
      }
      updates.push('sector_weights_json = ?');
      params.push(parsedSw.value);
    }

    if (req.body?.is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(parseBoolInt(req.body.is_active, current.is_active));
    }

    updates.push("updated_at = datetime('now')");
    params.push(current.id);

    const profileFields = {};
    if (req.body?.category_id !== undefined) {
      profileFields.category_id = req.body.category_id === null || req.body.category_id === '' ? null : Number(req.body.category_id);
    }
    if (req.body?.conviction_tier !== undefined) {
      profileFields.conviction_tier = req.body.conviction_tier === null || req.body.conviction_tier === '' ? null : req.body.conviction_tier;
    }
    if (req.body?.exit_rule !== undefined) {
      profileFields.exit_rule = cleanText(req.body.exit_rule, 1000);
    }

    try {
      withTransaction(() => {
        db.prepare(`UPDATE cartera_assets SET ${updates.join(', ')} WHERE id = ?`).run(...params);
        if (Object.keys(profileFields).length > 0) {
          const activeProfileId = getActiveStrategyProfileId();
          if (activeProfileId !== null) {
            upsertProfileAsset(activeProfileId, current.id, profileFields);
          }
        }
      });
    } catch (err) {
      if (err.message && err.message.includes('UNIQUE')) {
        return res.status(409).json({ success: false, error: 'Ya hay otro activo con ese ISIN.' });
      }
      throw err;
    }

    const updatedAsset = getCarteraAsset(current.id);
    return res.json({ success: true, data: updatedAsset });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /assets/:id - Borrar activo (cascada borra cotizaciones y watchlists)
router.delete('/assets/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const asset = db.prepare('SELECT id FROM cartera_assets WHERE id = ?').get(id);
    if (!asset) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado.' });
    }

    const hasTrades = db.prepare('SELECT 1 FROM cartera_trades t JOIN cartera_listings l ON l.id = t.listing_id WHERE l.asset_id = ? LIMIT 1').get(Number(req.params.id));
    if (hasTrades) {
      return res.status(409).json({ success: false, error: 'El activo tiene operaciones. Desactivalo en lugar de borrarlo.' });
    }

    withTransaction(() => {
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(id);
    });

    return res.json({ success: true, data: { id } });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

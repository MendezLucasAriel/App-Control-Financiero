import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { cleanText, parseBoolInt } from '../utils/validation.js';
import {
  CARTERA_CURRENCIES,
  ASSET_CLASSES,
  CALLS,
  isUsExchange,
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
  getCarteraCategory
} from '../services/carteraQueries.js';
import { hasFinnhubKey, searchSymbols, getCompanyProfile } from '../services/marketData/finnhub.js';
import { mapUsTicker } from '../services/marketData/openfigi.js';
import { getYahooAssetProfile } from '../services/marketData/yahooFinance.js';
import { ProviderError } from '../services/marketData/providerError.js';
import { handleAnalyzeAsset } from './carteraLlm.js';

const router = Router();

const DEFAULT_ROLE_SLUGS = ['risk', 'defense', 'tactical', 'discarded'];
const CONVICTION_TIERS = ['tier_1', 'tier_2', 'tier_3'];

function isValidRoleSlug(slug) {
  if (!slug || typeof slug !== 'string') return false;
  if (DEFAULT_ROLE_SLUGS.includes(slug)) return true;
  const row = db.prepare('SELECT 1 FROM cartera_role_groups WHERE slug = ? COLLATE NOCASE').get(slug);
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

// GET /categories - Listado de categorías (2 niveles) con conteo de activos
router.get('/categories', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT c.id, c.name, c.color, c.parent_id, c.role_group, c.sort_order, c.exit_rule,
             COUNT(a.id) AS asset_count
      FROM cartera_categories c
      LEFT JOIN cartera_assets a ON a.category_id = c.id
      GROUP BY c.id, c.name, c.color, c.parent_id, c.role_group, c.sort_order, c.exit_rule
      ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC
    `).all();

    return res.json({ success: true, data: rows });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /categories - Crear categoría o sub-bloque (máximo 2 niveles)
router.post('/categories', (req, res) => {
  try {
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
      if (!parent) {
        return res.status(400).json({ success: false, error: 'El bloque padre no existe.' });
      }
      if (parent.parent_id !== null && parent.parent_id !== undefined) {
        return res.status(400).json({ success: false, error: 'Un sub-bloque no puede tener hijos (máximo 2 niveles).' });
      }
      parentId = parent.id;
      roleGroup = parent.role_group || 'risk';
    } else if (!isValidRoleSlug(roleGroup)) {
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

    const existing = db.prepare('SELECT id FROM cartera_categories WHERE name = ? COLLATE NOCASE').get(rawName);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Ya existe una categoría con ese nombre.' });
    }

    const info = db.prepare(`
      INSERT INTO cartera_categories (name, color, parent_id, role_group, sort_order, exit_rule)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(rawName, color, parentId, roleGroup, sortOrder, exitRule);
    const id = Number(info.lastInsertRowid);

    return res.status(201).json({
      success: true,
      data: { id, name: rawName, color, parent_id: parentId, role_group: roleGroup, sort_order: sortOrder, exit_rule: exitRule }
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
      const clash = db.prepare('SELECT id FROM cartera_categories WHERE name = ? COLLATE NOCASE AND id != ?').get(rawName, id);
      if (clash) {
        return res.status(409).json({ success: false, error: 'Ya existe una categoría con ese nombre.' });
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
        if (!parent) {
          return res.status(400).json({ success: false, error: 'El bloque padre no existe.' });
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
      if (!isValidRoleSlug(rg)) {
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

    withTransaction(() => {
      db.prepare(`
        UPDATE cartera_categories
        SET name = ?, color = ?, parent_id = ?, role_group = ?, sort_order = ?, exit_rule = ?
        WHERE id = ?
      `).run(newName, newColor, newParentId, newRoleGroup, newSortOrder, newExitRule, id);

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
        exit_rule: newExitRule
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
// Buscador de símbolos (literal)
// -------------------------------------------------------------

// GET /search?q= - Búsqueda en Finnhub con sugerencias y estado de registro
router.get('/search', async (req, res) => {
  try {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!rawQ || rawQ.length > 50) {
      return res.status(400).json({ success: false, error: 'Término de búsqueda inválido (debe tener entre 1 y 50 caracteres).' });
    }

    if (!hasFinnhubKey()) {
      return res.json({
        success: true,
        data: [],
        warnings: ['No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env). Podés registrar el activo a mano.']
      });
    }

    let rawResults = [];
    const warnings = [];
    try {
      rawResults = await searchSymbols(rawQ);
    } catch (err) {
      if (err instanceof ProviderError) {
        return res.json({
          success: true,
          data: [],
          warnings: [err.message + ' Podés registrar el activo a mano.']
        });
      }
      throw err;
    }

    const detectedIsin = isValidIsin(rawQ) ? rawQ.toUpperCase() : null;

    const data = rawResults.map((r) => {
      const parsed = parseSymbolMarket(r.symbol) || {
        ticker: r.symbol,
        exchange: 'US',
        provider_symbol: r.symbol
      };
      const normTicker = normalizeTicker(parsed.ticker);
      let registeredAssetId = null;
      if (normTicker) {
        const listing = getListingByTicker(normTicker, parsed.exchange);
        if (listing) registeredAssetId = listing.asset_id;
      }
      return {
        symbol: r.symbol,
        display_symbol: r.display_symbol,
        clean_ticker: parsed.ticker,
        detected_exchange: parsed.exchange,
        provider_symbol: parsed.provider_symbol,
        description: r.description,
        type: r.type,
        suggested_asset_class: suggestAssetClass(r.type),
        registered_asset_id: registeredAssetId,
        detected_isin: detectedIsin
      };
    });

    return res.json({ success: true, data, warnings });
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

    // Perfil cualitativo de Yahoo Finance (descripción, sector, industria)
    let yahooProfile = null;
    if (enrich) {
      try {
        yahooProfile = await getYahooAssetProfile(providerSymbol || ticker);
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

    const userDescription = cleanText(req.body?.description, 4000);
    const userSector = cleanText(req.body?.sector, 80);
    const userIndustry = cleanText(req.body?.industry, 80);

    const finalDescription = userDescription || yahooDescription || null;
    const finalSector = userSector || yahooSector || null;
    const finalIndustry = userIndustry || yahooIndustry || (profile?.finnhubIndustry ? cleanText(profile.finnhubIndustry, 80) : null);

    // 3. Resolución de nombre
    const finalName = cleanName || (profile?.name ? cleanText(profile.name, 120) : null);
    if (!finalName) {
      return res.status(400).json({ success: false, error: 'Falta el nombre del activo.' });
    }

    // 4. Búsqueda de activo existente para agrupar cotización
    let existingAsset = null;
    if (isin) {
      existingAsset = db.prepare('SELECT * FROM cartera_assets WHERE isin = ?').get(isin);
    }
    if (!existingAsset && figis?.shareClassFIGI) {
      existingAsset = db.prepare('SELECT * FROM cartera_assets WHERE share_class_figi = ?').get(figis.shareClassFIGI);
    }

    // 5. Escritura atómica en base de datos
    let targetAssetId = existingAsset ? existingAsset.id : null;

    try {
      withTransaction(() => {
        if (existingAsset) {
          warnings.push(`Se agregó como otra cotización de «${existingAsset.name}».`);
          if (isin && !existingAsset.isin) {
            db.prepare("UPDATE cartera_assets SET isin = ?, updated_at = datetime('now') WHERE id = ?").run(isin, existingAsset.id);
          }
          if (yahooDescription || finalSector || finalIndustry) {
            db.prepare(`
              UPDATE cartera_assets SET
                description_yahoo = COALESCE(description_yahoo, ?),
                description = COALESCE(description, ?),
                sector = COALESCE(sector, ?),
                industry = COALESCE(industry, ?),
                updated_at = datetime('now')
              WHERE id = ?
            `).run(yahooDescription, finalDescription, finalSector, finalIndustry, existingAsset.id);
          }
          db.prepare(`
            INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, figi, provider_symbol, is_primary, default_account_id)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?)
          `).run(existingAsset.id, ticker, exchange, currency, figis?.figi ?? null, providerSymbol, validatedDefaultAccountId);
        } else {
          const info = db.prepare(`
            INSERT INTO cartera_assets (name, asset_class, category_id, isin, share_class_figi, country, sector, industry, description, description_yahoo, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            finalName,
            assetClass,
            categoryId,
            isin,
            figis?.shareClassFIGI ?? null,
            profile?.country ? cleanText(profile.country, 80) : null,
            finalSector,
            finalIndustry,
            finalDescription,
            yahooDescription,
            notes
          );
          targetAssetId = Number(info.lastInsertRowid);
          db.prepare(`
            INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, figi, provider_symbol, is_primary, default_account_id)
            VALUES (?, ?, ?, ?, ?, ?, 1, ?)
          `).run(targetAssetId, ticker, exchange, currency, figis?.figi ?? null, providerSymbol, validatedDefaultAccountId);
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
    withTransaction(() => {
      const info = db.prepare(`UPDATE cartera_assets SET ${updates.join(', ')} WHERE id IN (${placeholders})`)
        .run(...params, ...assetIds);
      updatedCount = Number(info.changes);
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

    try {
      db.prepare(`UPDATE cartera_assets SET ${updates.join(', ')} WHERE id = ?`).run(...params);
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

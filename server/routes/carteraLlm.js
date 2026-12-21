import express from 'express';
import { db } from '../db.js';
import { todayISO } from '../utils/validation.js';
import { getCarteraAsset, latestFundamentalsByAsset, listLlmSuggestions, saveLlmSuggestion, updateLlmSuggestionStatus } from '../services/carteraQueries.js';
import { getLatestRate } from '../services/accountQueries.js';
import { buildRawAssetData } from '../services/carteraFundamentals.js';
import { DEFAULT_CONFIG, orchestrateThreePassAnalysis } from '../services/llmAdapter.js';

export const DEFAULT_FRAMEWORK = {
  principles: [
    'Enfocarse en ventajas competitivas duraderas (moats) y ROIC sostenido sobre WACC.',
    'Evaluar el impacto de la intensidad de capital y vida útil de activos en el FCF futuro.',
    'Contrastar las tasas de crecimiento implícitas del mercado (Reverse DCF) con catalizadores observables.',
    'Priorizar preservación de capital: detectar riesgos de ruina estructurales antes de proyectar retornos.'
  ],
  version: '1.0'
};

const router = express.Router();

export async function handleAnalyzeAsset(req, res) {
  const assetId = Number(req.params.assetId || req.params.id);
  if (!assetId || Number.isNaN(assetId)) {
    return res.status(400).json({ success: false, error: 'ID de activo inválido' });
  }

  try {
    const asset = getCarteraAsset(assetId);
    if (!asset) {
      return res.status(404).json({ success: false, error: 'Activo no encontrado en la cartera' });
    }

    const price = asset.price;
    if (!price || !(price.price > 0)) {
      return res.status(400).json({
        success: false,
        error: 'El activo no tiene cotización de mercado registrada para calcular la valuación DCF'
      });
    }

    const f = latestFundamentalsByAsset([assetId])[assetId] || {};
    const overview = f.overview || null;
    const statements = f.statements || null;

    let effectivePrice = price;
    if (asset.asset_class === 'cedear' && asset.cedear_ratio && price.currency === 'ARS') {
      const cclRow = getLatestRate('ccl');
      const cclRate = cclRow && Number(cclRow.ars_per_usd) > 0 ? Number(cclRow.ars_per_usd) : null;
      if (cclRate) {
        const ratioFactor = asset.cedear_ratio.ratio_cedear / (asset.cedear_ratio.ratio_underlying || 1);
        const impliedUsd = (price.price * ratioFactor) / cclRate;
        if (Number.isFinite(impliedUsd) && impliedUsd > 0) {
          effectivePrice = { ...price, price: impliedUsd, currency: 'USD' };
        }
      }
    }

    const assetMetadata = {
      ticker: asset.cedear_ratio?.underlying_ticker || asset.ticker || asset.listings?.[0]?.ticker || asset.name,
      name: asset.name,
      asset_class: asset.cedear_ratio ? 'stock' : asset.asset_class,
      sector: asset.sector,
      industry: asset.industry,
      country: asset.country,
      description: asset.description
    };

    const rawAssetData = buildRawAssetData(overview, statements, effectivePrice, assetMetadata);
    if (!rawAssetData) {
      return res.status(400).json({
        success: false,
        error: 'El activo no cuenta con fundamentales suficientes (overview + statements + cotización) para ejecutar la valuación DCF y auditoría LLM.'
      });
    }

    let effectiveProvider = req.body?.provider;
    if (!effectiveProvider) {
      try {
        const cfgRow = db.prepare("SELECT value FROM settings WHERE key = 'cartera_llm_config'").get();
        if (cfgRow?.value) {
          const parsed = JSON.parse(cfgRow.value);
          if (parsed.primary_provider) {
            effectiveProvider = parsed.primary_provider;
          }
        }
      } catch {}
    }
    if (!effectiveProvider) {
      effectiveProvider = DEFAULT_CONFIG.primaryProvider;
    }

    const options = {
      provider: effectiveProvider,
      model: req.body?.model,
      timeoutMs: req.body?.timeoutMs
    };

    const result = await orchestrateThreePassAnalysis(rawAssetData, options);

    const suggestionId = saveLlmSuggestion(assetId, {
      provider: result.provider,
      model: result.model,
      verdict: result.llm_audit.verdict,
      final_recommendation: result.final_recommendation,
      bull_case: result.llm_audit.bull_case,
      bear_case: result.llm_audit.bear_case,
      riesgos_ruina: result.llm_audit.riesgos_ruina,
      delta_g5y_bps: result.llm_audit.parameter_adjustments.delta_g5y_bps,
      delta_wacc_bps: result.llm_audit.parameter_adjustments.delta_wacc_bps,
      cap_years: result.llm_audit.parameter_adjustments.cap_years,
      adjustment_rationale: result.llm_audit.parameter_adjustments.rationale,
      base_intrinsic_value: result.base_dcf?.blended_fair_value,
      stressed_intrinsic_value: result.stressed_dcf?.blended_fair_value,
      reasoning_audit: result.reasoning_audit,
      target_horizon: result.llm_audit.parameter_adjustments.cap_years === 10 ? 'long' : 'medium',
      confidence: 0.85,
      suggested_target_price: result.stressed_dcf?.blended_fair_value,
      suggested_action: result.final_recommendation,
      thesis_summary: result.llm_audit.parameter_adjustments.rationale,
      status: 'pending',
      raw_response: result
    });

    return res.status(200).json({
      success: true,
      data: {
        suggestion_id: suggestionId,
        asset_id: assetId,
        ticker: assetMetadata.ticker,
        pass_1_base_dcf: result.base_dcf,
        pass_2_llm_audit: result.llm_audit,
        pass_3_stressed_dcf: result.stressed_dcf,
        final_recommendation: result.final_recommendation,
        reasoning_audit: result.reasoning_audit,
        meta: {
          provider: result.provider,
          model: result.model
        }
      }
    });
  } catch (error) {
    console.error(`[carteraLlm] Error procesando activo ${assetId}:`, error);
    return res.status(502).json({
      success: false,
      error: 'No se pudo completar la auditoría LLM del activo',
      details: error.message
    });
  }
}

// POST /api/cartera/llm/analyze/:assetId
router.post('/analyze/:assetId', handleAnalyzeAsset);

// GET /api/cartera/llm/suggestions/:assetId
router.get('/suggestions/:assetId', (req, res) => {
  try {
    const assetId = Number(req.params.assetId);
    const limit = Number(req.query.limit) || 10;
    const list = listLlmSuggestions(assetId, limit);
    res.json({ success: true, data: list });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/cartera/llm/decision
router.post('/decision', (req, res) => {
  try {
    const { suggestion_id, action } = req.body || {};
    if (!suggestion_id || !['adopt_call', 'dismiss'].includes(action)) {
      return res.status(400).json({
        success: false,
        error: "suggestion_id y action ('adopt_call' | 'dismiss') son obligatorios"
      });
    }

    const suggestion = db.prepare('SELECT * FROM cartera_llm_suggestions WHERE id = ?').get(Number(suggestion_id));
    if (!suggestion) {
      return res.status(404).json({ success: false, error: 'Sugerencia no encontrada' });
    }

    const today = todayISO();
    if (action === 'adopt_call') {
      const verdict = suggestion.verdict;
      const call = ['BUY', 'HOLD', 'SELL'].includes(verdict) ? verdict : 'HOLD';
      db.prepare(`
        UPDATE cartera_assets
        SET my_call = ?, my_call_updated_at = ?
        WHERE id = ?
      `).run(call, today, suggestion.asset_id);

      updateLlmSuggestionStatus(suggestion_id, 'accepted', today);
    } else {
      updateLlmSuggestionStatus(suggestion_id, 'dismissed', today);
    }

    res.json({
      success: true,
      data: {
        suggestion_id: Number(suggestion_id),
        action,
        status: action === 'adopt_call' ? 'accepted' : 'dismissed'
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/cartera/llm/framework
router.get('/framework', (req, res) => {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'cartera_llm_framework'").get();
    let framework = DEFAULT_FRAMEWORK;
    if (row?.value) {
      try {
        framework = JSON.parse(row.value);
      } catch {}
    }

    let storedProvider = null;
    try {
      const cfgRow = db.prepare("SELECT value FROM settings WHERE key = 'cartera_llm_config'").get();
      if (cfgRow?.value) {
        const parsed = JSON.parse(cfgRow.value);
        storedProvider = parsed.primary_provider;
      }
    } catch {}

    const primaryProvider = storedProvider || DEFAULT_CONFIG.primaryProvider;

    res.json({
      success: true,
      data: {
        framework,
        config: {
          primary_provider: primaryProvider,
          enable_gemini_fallback: DEFAULT_CONFIG.enableGeminiFallback,
          endpoints: DEFAULT_CONFIG.endpoints,
          models: DEFAULT_CONFIG.models
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/cartera/llm/framework
router.put('/framework', (req, res) => {
  try {
    const framework = req.body?.framework || req.body;
    db.prepare(`
      INSERT INTO settings (key, value) VALUES ('cartera_llm_framework', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(framework));

    const provider = req.body?.provider ? String(req.body.provider).trim() : null;
    if (provider) {
      let currentCfg = {};
      try {
        const cfgRow = db.prepare("SELECT value FROM settings WHERE key = 'cartera_llm_config'").get();
        if (cfgRow?.value) {
          currentCfg = JSON.parse(cfgRow.value);
        }
      } catch {}

      currentCfg.primary_provider = provider;
      db.prepare(`
        INSERT INTO settings (key, value) VALUES ('cartera_llm_config', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(JSON.stringify(currentCfg));

      DEFAULT_CONFIG.primaryProvider = provider;
    }

    res.json({ success: true, data: framework });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

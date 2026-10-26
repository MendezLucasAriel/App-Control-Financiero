import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clamp,
  parseReasoningAndJson,
  sanitizeLlmOutput,
  resolveFinalRecommendation,
  buildPrunedLlmPayload,
  orchestrateThreePassAnalysis,
  setLlmAdapterForTests,
  resetLlmAdapter
} from './llmAdapter.js';

test('clamp enforces numeric boundaries and handles NaN', () => {
  assert.equal(clamp(50, -150, 150), 50);
  assert.equal(clamp(200, -150, 150), 150);
  assert.equal(clamp(-300, -150, 150), -150);
  assert.equal(clamp('invalid', -150, 150), -150);
});

test('parseReasoningAndJson extracts <think> reasoning blocks and parses json', () => {
  const rawWithThink = `<think>
El moat de la compañía es sólido debido a efectos de red.
Ajustamos g5y levemente al alza pero subimos WACC por riesgo regulatorio.
</think>
\`\`\`json
{
  "verdict": "BUY",
  "bull_case": "Liderazgo indiscutible en su nicho.",
  "bear_case": "Presión regulatoria creciente.",
  "riesgos_ruina": ["Riesgo antimonopolio", "Disrupción tecnológica", "Saturación de mercado"],
  "parameter_adjustments": {
    "delta_g5y_bps": 50,
    "delta_wacc_bps": 20,
    "cap_years": 10,
    "rationale": "Ampliamos horizonte CAP por foso defensivo."
  }
}
\`\`\``;

  const { parsed, reasoningAudit } = parseReasoningAndJson(rawWithThink);
  assert.equal(parsed.verdict, 'BUY');
  assert.ok(reasoningAudit.includes('El moat de la compañía'));
  assert.equal(parsed.parameter_adjustments.delta_g5y_bps, 50);
  assert.equal(parsed.parameter_adjustments.cap_years, 10);
});

test('parseReasoningAndJson handles plain json without reasoning', () => {
  const rawPlain = JSON.stringify({
    verdict: 'HOLD',
    bull_case: 'Flujos estables',
    bear_case: 'Crecimiento lento',
    riesgos_ruina: ['R1', 'R2', 'R3'],
    parameter_adjustments: { delta_g5y_bps: 0, delta_wacc_bps: 0, cap_years: 5 }
  });

  const { parsed, reasoningAudit } = parseReasoningAndJson(rawPlain);
  assert.equal(parsed.verdict, 'HOLD');
  assert.equal(reasoningAudit, null);
});

test('parseReasoningAndJson handles unclosed <think> tag gracefully', () => {
  const rawUnclosed = `<think>Razonamiento preliminar sin cerrar tag</think>
{"verdict":"WAIT","bull_case":"b","bear_case":"c","riesgos_ruina":["1","2","3"]}`;

  const { parsed, reasoningAudit } = parseReasoningAndJson(rawUnclosed);
  assert.equal(parsed.verdict, 'WAIT');
  assert.ok(reasoningAudit.includes('Razonamiento preliminar'));
});

test('parseReasoningAndJson throws when no valid JSON is present', () => {
  assert.throws(() => parseReasoningAndJson('Solo texto sin estructura json'), /No se encontró una estructura JSON válida/);
  assert.throws(() => parseReasoningAndJson(''), /Respuesta vacía del proveedor LLM/);
});

test('sanitizeLlmOutput applies hard-clamping to governance boundaries', () => {
  const overstepped = {
    verdict: 'INVALID_VERDICT',
    bull_case: 'Bull',
    bear_case: 'Bear',
    riesgos_ruina: ['R1', 'R2', 'R3', 'R4', 'R5'], // Excede 3
    parameter_adjustments: {
      delta_g5y_bps: 350,   // Excede 150
      delta_wacc_bps: -120, // Excede -50
      cap_years: 7,         // No es 5 ni 10
      rationale: 'Ajuste excesivo'
    }
  };

  const sanitized = sanitizeLlmOutput(overstepped);
  assert.equal(sanitized.verdict, 'WAIT'); // Default defensivo
  assert.equal(sanitized.parameter_adjustments.delta_g5y_bps, 150); // Clamped to 150
  assert.equal(sanitized.parameter_adjustments.delta_wacc_bps, -50); // Clamped to -50
  assert.equal(sanitized.parameter_adjustments.cap_years, 5); // Clamped to 5
  assert.equal(sanitized.riesgos_ruina.length, 3); // Sliced to exactly 3
});

test('sanitizeLlmOutput pads riesgos_ruina if fewer than 3 items provided', () => {
  const understepped = {
    verdict: 'BUY',
    riesgos_ruina: ['R1'],
    parameter_adjustments: { cap_years: 10 }
  };

  const sanitized = sanitizeLlmOutput(understepped);
  assert.equal(sanitized.riesgos_ruina.length, 3);
  assert.equal(sanitized.parameter_adjustments.cap_years, 10);
});

test('resolveFinalRecommendation implements four-quadrant combinatorial matrix', () => {
  const currentPrice = 100;

  // 1. CONVICTION_BUY: Base > 110, Stressed > 105, LLM = BUY
  const buy1 = resolveFinalRecommendation(
    { blended_fair_value: 130 },
    { blended_fair_value: 115 },
    'BUY',
    currentPrice
  );
  assert.equal(buy1, 'CONVICTION_BUY');

  // 2. VALUE_TRAP_WAIT: Base > 110 (barata por pasado), pero Stressed <= 105 (cara bajo estres)
  const trap = resolveFinalRecommendation(
    { blended_fair_value: 125 },
    { blended_fair_value: 95 },
    'BUY',
    currentPrice
  );
  assert.equal(trap, 'VALUE_TRAP_WAIT');

  // 3. GROWTH_HOLD: Base <= 110 (cara por numeros historicos), pero con foso o catalizador
  const hold = resolveFinalRecommendation(
    { blended_fair_value: 90 },
    { blended_fair_value: 85 },
    'BUY',
    currentPrice
  );
  assert.equal(hold, 'GROWTH_HOLD');

  // 4. STRONG_SELL: Base <= 110, Stressed <= 105, LLM = SELL
  const sell = resolveFinalRecommendation(
    { blended_fair_value: 80 },
    { blended_fair_value: 70 },
    'SELL',
    currentPrice
  );
  assert.equal(sell, 'STRONG_SELL');
});

test('buildPrunedLlmPayload generates concise 30-50 line snapshot without personal portfolio data', () => {
  const rawAsset = {
    ticker: 'AAPL',
    name: 'Apple Inc.',
    industry: 'Consumer Electronics',
    current_price: 220,
    shares_outstanding: 15200000000,
    revenue_ttm: 391000000000,
    fcf_ttm: 108000000000,
    total_debt: 105000000000,
    total_cash: 65000000000,
    ebitda_ttm: 130000000000,
    revenue_growth_yoy: 0.062
  };

  const baseDcf = {
    blended_fair_value: 235,
    margin_of_safety_pct: 6.8,
    upside_pct: 6.8,
    signal: 'BUY',
    deterministic_dcf_base: {
      assumptions_used: {
        clean_roic_pct: 28.4,
        wacc_pct: 8.4,
        growth_rate_5y_pct: 11.5,
        terminal_growth_pct: 2.5,
        cap_horizon_years: 10,
        is_wide_moat: true
      },
      reverse_dcf: {
        implied_growth_rate_pct: 9.8,
        expectations_gap_pct: 1.7,
        implied_cap_years: 12,
        steady_state_value_per_share: 94.2,
        pvgo_pct_of_price: 57.3
      },
      lenses: {
        primary_lens: 'COMPOUNDER_QARP',
        matched_lenses: ['COMPOUNDER_QARP'],
        peg_effective: 1.65,
        total_shareholder_yield_pct: 3.8
      }
    }
  };

  const pruned = buildPrunedLlmPayload(rawAsset, baseDcf);
  assert.equal(pruned.ticker, 'AAPL');
  assert.equal(pruned.current_price, 220);
  assert.equal(pruned.key_ratios.roic_ttm, 28.4);
  assert.equal(pruned.key_ratios.wacc_base, 8.4);
  assert.equal(pruned.key_ratios.roic_wacc_spread, 20.0);
  assert.equal(pruned.reverse_dcf.implied_growth_rate_pct, 9.8);
  assert.equal(pruned.lenses_summary.primary_lens, 'COMPOUNDER_QARP');

  // Verificar que NO existan datos de cuenta o tenencias personales
  assert.equal(pruned.quantity, undefined);
  assert.equal(pruned.account_id, undefined);
  assert.equal(pruned.portfolio_share, undefined);
});

test('orchestrateThreePassAnalysis executes 3-pass workflow with mock adapter', async () => {
  const rawAsset = {
    ticker: 'TEST',
    name: 'Test Corp',
    industry: 'Software',
    current_price: 100,
    shares_outstanding: 10000000,
    revenue_ttm: 500000000,
    fcf_ttm: 100000000,
    operating_cashflow_ttm: 120000000,
    depreciation_ttm: 20000000,
    sbc_ttm: 10000000,
    book_value_total: 400000000,
    nopat_ttm: 80000000,
    total_debt: 20000000,
    total_cash: 50000000,
    ebitda_ttm: 110000000,
    revenue_growth_yoy: 0.15,
    earnings_growth_yoy: 0.18,
    beta: 1.05
  };

  setLlmAdapterForTests(async (systemPrompt, userPayload, options) => {
    return {
      rawText: `<think>La empresa tiene buen crecimiento pero el WACC esta algo optimista</think>
{
  "verdict": "BUY",
  "bull_case": "Crecimiento solido del 15% en software",
  "bear_case": "Competencia creciente de gigantes tech",
  "riesgos_ruina": ["Dependencia de cloud", "Ciberseguridad", "Riesgo macro"],
  "parameter_adjustments": {
    "delta_g5y_bps": -50,
    "delta_wacc_bps": 30,
    "cap_years": 10,
    "rationale": "Ajuste conservador por competencia"
  }
}`,
      nativeReasoning: null,
      providerUsed: 'mock-llm',
      modelUsed: 'mock-v1'
    };
  });

  try {
    const result = await orchestrateThreePassAnalysis(rawAsset);
    assert.equal(result.provider, 'mock-llm');
    assert.equal(result.model, 'mock-v1');
    assert.ok(result.reasoning_audit.includes('La empresa tiene buen crecimiento'));
    assert.equal(result.llm_audit.verdict, 'BUY');
    assert.equal(result.llm_audit.parameter_adjustments.delta_g5y_bps, -50);
    assert.equal(result.llm_audit.parameter_adjustments.delta_wacc_bps, 30);
    assert.equal(result.llm_audit.parameter_adjustments.cap_years, 10);
    assert.ok(result.base_dcf.blended_fair_value > 0);
    assert.ok(result.stressed_dcf.blended_fair_value > 0);
    assert.ok(['CONVICTION_BUY', 'VALUE_TRAP_WAIT', 'GROWTH_HOLD', 'STRONG_SELL'].includes(result.final_recommendation));
  } finally {
    resetLlmAdapter();
  }
});

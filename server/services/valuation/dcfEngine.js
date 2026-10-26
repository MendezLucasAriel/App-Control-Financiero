// Motor cuantitativo determinista de valuación por 6 regímenes de industria (Damodaran Enero 2026, Mauboussin, GICS).
// Incluye Reverse DCF (Expectations Investing), Horizonte CAP 10 años y los 4 Lentes de Inversión.

import { DAMODARAN_META, DAMODARAN_SECTOR_BENCHMARKS } from './damodaranBenchmarks.js';

const clamp = (n, min, max) => Math.min(Math.max(n, min), max);
const round2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
const numOr = (v, fallback) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : fallback);
const numOrNull = (v) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * Clasifica determinísticamente cualquier activo en uno de los 6 regímenes de valuación.
 * @param {Object} rawAssetData - Unión de cartera_assets + overview + statements + price
 * @returns {{ regime: string, sub_mode: string, benchmarkKey: string, overrideReason: string|null, dcfApplicable: boolean }}
 */
export function classifyValuationRegime(rawAssetData) {
  const assetClass = String(rawAssetData?.asset_class || 'stock').toLowerCase();
  const sector = String(rawAssetData?.sector || '').toLowerCase();
  const industry = String(rawAssetData?.industry || '').toLowerCase();
  const desc = String(rawAssetData?.description || '').toLowerCase();

  // Regla 0: Activos sin DCF corporativo (ETFs, Cripto, Bonos, Fondos)
  if (['etf', 'crypto', 'bond', 'fund', 'other'].includes(assetClass)) {
    return {
      regime: 'REIT_OR_NON_DCF',
      sub_mode: 'NON_CORPORATE_ASSET',
      benchmarkKey: 'total_market',
      overrideReason: `Exclusión por clase de activo (${assetClass})`,
      dcfApplicable: false
    };
  }

  // Regla 1: REITs y Real Estate
  if (sector.includes('real estate') || industry.includes('reit') || industry.includes('real estate')) {
    if (industry.includes('mortgage reit')) {
      return {
        regime: 'FINANCIAL_FINTECH',
        sub_mode: 'EXCESS_RETURN',
        benchmarkKey: 'financial_svcs_non_bank',
        overrideReason: 'Mortgage REIT valuado por Excess Return financiero',
        dcfApplicable: true
      };
    }
    return {
      regime: 'REIT_OR_NON_DCF',
      sub_mode: 'REIT_FFO',
      benchmarkKey: industry.includes('retail') ? 'reit_retail' : 'reit_general',
      overrideReason: null,
      dcfApplicable: true
    };
  }

  const ocf = numOrNull(rawAssetData?.operating_cashflow_ttm);
  const ebitda = numOrNull(rawAssetData?.ebitda_ttm);
  const nopat = numOrNull(rawAssetData?.nopat_ttm);
  const fcf = numOrNull(rawAssetData?.fcf_ttm);
  const mcap = numOrNull(rawAssetData?.market_cap);
  const debt = numOr(rawAssetData?.total_debt, 0);
  const rev = numOr(rawAssetData?.revenue_ttm, 0);
  const dep = numOr(rawAssetData?.depreciation_ttm, 0);
  const roic = numOrNull(rawAssetData?.roic);
  const opMargin = numOrNull(rawAssetData?.operating_margin);

  // Regla 2: Redes de pagos puras y bolsas/datos financieros -> CAPITAL_LIGHT_COMPOUNDER
  const isPaymentNetworkOrExchange =
    industry.includes('financial exchanges') ||
    industry.includes('data processing') ||
    (opMargin >= 0.40 && roic >= 0.20 && nopat > 0 && ocf / nopat <= 1.35);

  if (isPaymentNetworkOrExchange) {
    return {
      regime: 'CAPITAL_LIGHT_COMPOUNDER',
      sub_mode: 'SBC_ADJUSTED_DCF',
      benchmarkKey: 'software_system_application',
      overrideReason: 'Red de pagos / intercambio capital-light sin riesgo crediticio en balance',
      dcfApplicable: true
    };
  }

  // Regla 2B: Financieras tradicionales y Fintechs puras
  const isFinancialSector =
    sector.includes('financial') ||
    sector.includes('finance') ||
    /(bank|insurance|thrift|consumer finance|capital markets|brokerage|asset management|credit services|reinsurance)/.test(industry);

  if (isFinancialSector) {
    const bKey = industry.includes('regional')
      ? 'banks_regional'
      : industry.includes('bank')
      ? 'bank_money_center'
      : industry.includes('insurance')
      ? 'insurance_general'
      : industry.includes('broker') || industry.includes('capital market')
      ? 'brokerage_investment_banking'
      : 'financial_svcs_non_bank';
    return {
      regime: 'FINANCIAL_FINTECH',
      sub_mode: 'EXCESS_RETURN',
      benchmarkKey: bKey,
      overrideReason: null,
      dcfApplicable: true
    };
  }

  // Regla 3: Override Cuantitativo para E-commerce / Tech con brazo financiero (MELI, PYPL, SQ)
  const fcfYield = mcap > 0 && Number.isFinite(fcf) ? fcf / mcap : 0;
  const cond3A = ebitda > 0 && ocf / ebitda > 1.45 && fcfYield > 0.075;
  const cond3B = nopat > 0 && fcf / nopat > 1.75 && debt / Math.max(ebitda, 1) > 2.20;
  const hasFintechText = /(fintech|mercado pago|loan portfolio|credit card|bnpl|digital bank|payment|wallet)/.test(`${industry} ${desc}`);
  const cond3C = hasFintechText && nopat > 0 && (ocf / nopat > 1.50 || fcf / nopat < 0.40);

  if (cond3A || cond3B || cond3C) {
    return {
      regime: 'FINANCIAL_FINTECH',
      sub_mode: 'HYBRID_FINTECH_EXCESS_RETURN',
      benchmarkKey: 'financial_svcs_non_bank',
      overrideReason: 'Override cuantitativo: OCF/FCF distorsionado por depósitos de terceros o cartera de crédito fintech',
      dcfApplicable: true
    };
  }

  // Regla 4: Separación CAPEX_GROWTH_TECH vs CAPITAL_LIGHT_COMPOUNDER
  const isTechOrCommOrInternetRetail =
    sector.includes('technology') ||
    sector.includes('communication') ||
    /(software|internet|interactive media|cloud|it services|e-commerce|direct marketing retail)/.test(industry);

  const capex = Number.isFinite(ocf) && Number.isFinite(fcf) ? Math.max(0, ocf - fcf) : 0;
  const capexToDep = dep > 0 ? capex / dep : 0;
  const capexToRev = rev > 0 ? capex / rev : 0;
  const fcfToNopat = nopat > 0 && Number.isFinite(fcf) ? fcf / nopat : 1;

  if (
    isTechOrCommOrInternetRetail &&
    !industry.includes('semiconductor') &&
    !industry.includes('telecom') &&
    ((capexToDep >= 1.45 && capexToRev >= 0.09) || (fcfToNopat <= 0.78 && capexToRev >= 0.10 && roic >= 0.12))
  ) {
    return {
      regime: 'CAPEX_GROWTH_TECH',
      sub_mode: 'NORMALIZED_GROWTH_CAPEX_DCF',
      benchmarkKey: 'software_internet',
      overrideReason: `Superciclo de CapEx detectado (CapEx/D&A=${capexToDep.toFixed(2)}x, CapEx/Ventas=${(capexToRev * 100).toFixed(1)}%)`,
      dcfApplicable: true
    };
  }

  // Regla 5: Defensivas / Dividendos / Utilities / Telecom
  if (
    sector.includes('staples') ||
    sector.includes('defensive') ||
    sector.includes('utilities') ||
    /(beverage|food|tobacco|household product|personal product|drug retail|hypermarket|super center|utility|utilities|power|telecom|managed health)/.test(industry)
  ) {
    const bKey = industry.includes('utility') || industry.includes('utilities')
      ? 'utility_general'
      : industry.includes('power')
      ? 'power'
      : industry.includes('telecom')
      ? 'telecom_services'
      : industry.includes('tobacco')
      ? 'tobacco'
      : industry.includes('beverage')
      ? 'beverage_soft'
      : 'household_products';
    return {
      regime: 'DEFENSIVE_DIVIDEND',
      sub_mode: 'GORDON_AND_TSY_DCF',
      benchmarkKey: bKey,
      overrideReason: null,
      dcfApplicable: true
    };
  }

  // Regla 6: Cíclicas, Semiconductores, Hardware, Energía, Materiales, Industriales, Consumo Cíclico
  if (
    sector.includes('energy') ||
    sector.includes('materials') ||
    sector.includes('industrial') ||
    sector.includes('consumer discretionary') ||
    sector.includes('cyclical') ||
    /(semiconductor|hardware|computer|communications equipment|electronic|oil|gas|mining|metal|steel|chemical|machinery|aerospace|auto|homebuilding|airline|marine|rail|trucking|hotel|restaurant|specialty retail)/.test(industry)
  ) {
    const bKey = industry.includes('semiconductor equip')
      ? 'semiconductor_equip'
      : industry.includes('semiconductor')
      ? 'semiconductor'
      : industry.includes('computer') || industry.includes('hardware')
      ? 'computers_peripherals'
      : industry.includes('oil') || industry.includes('gas')
      ? 'oil_gas_ep'
      : industry.includes('mining') || industry.includes('metal')
      ? 'metals_mining'
      : industry.includes('steel')
      ? 'steel'
      : industry.includes('chemical')
      ? 'chemical_specialty'
      : industry.includes('auto')
      ? 'auto_truck'
      : industry.includes('aerospace')
      ? 'aerospace_defense'
      : industry.includes('restaurant')
      ? 'restaurant_dining'
      : 'machinery';
    return {
      regime: 'CYCLICAL_HARDWARE',
      sub_mode: 'FULL_CYCLE_MARGIN_DCF',
      benchmarkKey: bKey,
      overrideReason: null,
      dcfApplicable: true
    };
  }

  // Default: Capital-Light Compounder (Software, SaaS, Pharma, Biotech, Servicios B2B)
  const bKey = industry.includes('biotech')
    ? 'drugs_biotechnology'
    : industry.includes('pharma')
    ? 'drugs_pharmaceutical'
    : industry.includes('health') || industry.includes('medical')
    ? 'healthcare_products'
    : 'software_system_application';

  return {
    regime: 'CAPITAL_LIGHT_COMPOUNDER',
    sub_mode: 'SBC_ADJUSTED_DCF',
    benchmarkKey: bKey,
    overrideReason: null,
    dcfApplicable: true
  };
}

/**
 * Reverse DCF por bisección numérica: despeja g_implied dado el precio actual P_0,
 * y calcula los años de Ventaja Competitiva (implied_cap_years) descontados en P_0.
 */
export function runReverseDCF({
  currentPrice,
  fcfBase0,
  effectiveShares,
  netDebt,
  wacc,
  gn,
  lambda = 0.20,
  horizonYears = 5,
  expectedGrowth5y = 0.08,
  cleanRoic = 0.15
}) {
  if (!(currentPrice > 0) || !(fcfBase0 > 0) || !(effectiveShares > 0) || !(wacc > gn)) {
    return {
      implied_growth_rate_pct: null,
      expectations_gap_pct: null,
      implied_cap_years: null,
      steady_state_value_per_share: null,
      pvgo_pct_of_price: null
    };
  }

  // 1. Bisección para hallar g_implied en [-15%, +45%]
  const evalPriceAtGrowth = (gCandidate) => {
    let fcfT = fcfBase0;
    let sumPv = 0;
    for (let t = 1; t <= horizonYears; t++) {
      const gT = gCandidate * (1 - lambda * ((t - 1) / Math.max(1, horizonYears - 1)))
        + gn * (lambda * ((t - 1) / Math.max(1, horizonYears - 1)));
      fcfT *= (1 + gT);
      sumPv += fcfT / ((1 + wacc) ** t);
    }
    const tvGordon = (fcfT * (1 + gn)) / (wacc - gn);
    const pvTv = tvGordon / ((1 + wacc) ** horizonYears);
    return (sumPv + pvTv - netDebt) / effectiveShares;
  };

  let low = -0.15;
  let high = 0.45;
  for (let iter = 0; iter < 18; iter++) {
    const mid = 0.5 * (low + high);
    const modelPrice = evalPriceAtGrowth(mid);
    if (modelPrice < currentPrice) low = mid;
    else high = mid;
  }
  const impliedGrowth = clamp(0.5 * (low + high), -0.15, 0.45);
  const expectationsGap = expectedGrowth5y - impliedGrowth;

  // 2. Cálculo de implied_cap_years (T en 1..25 años usando expectedGrowth5y fijo)
  let bestCapYears = 1;
  let minDiff = Infinity;
  for (let capT = 1; capT <= 25; capT++) {
    let fcfT = fcfBase0;
    let sumPv = 0;
    for (let t = 1; t <= capT; t++) {
      fcfT *= (1 + expectedGrowth5y);
      sumPv += fcfT / ((1 + wacc) ** t);
    }
    const tv = (fcfT * (1 + gn)) / (wacc - gn);
    const valPerShare = (sumPv + tv / ((1 + wacc) ** capT) - netDebt) / effectiveShares;
    const diff = Math.abs(valPerShare - currentPrice);
    if (diff < minDiff) {
      minDiff = diff;
      bestCapYears = capT;
    }
  }

  // 3. Descomposición Miller-Modigliani: Steady-State Value vs PVGO (%)
  const nopatProxy = fcfBase0 / Math.max(0.25, 1 - gn / clamp(cleanRoic, 0.08, 0.35));
  const steadyStateEv = nopatProxy / wacc;
  const steadyStatePerShare = Math.max(0, (steadyStateEv - netDebt) / effectiveShares);
  const pvgoPct = clamp(((currentPrice - steadyStatePerShare) / currentPrice) * 100, -100, 95);

  return {
    implied_growth_rate_pct: round2(impliedGrowth * 100),
    expectations_gap_pct: round2(expectationsGap * 100),
    implied_cap_years: bestCapYears,
    steady_state_value_per_share: round2(steadyStatePerShare),
    pvgo_pct_of_price: round2(pvgoPct)
  };
}

/**
 * Clasifica el activo en los 4 Lentes de Inversión y determina la señal ajustada por calidad.
 */
export function evaluateInvestmentLenses({
  regime,
  isWideMoat,
  cleanRoic,
  g5y,
  peObs,
  dividendYield,
  buybackYield,
  betaEff,
  netDebtToEbitda,
  operatingMargin,
  upsidePct,
  expectationsGapPct
}) {
  const matchedLenses = [];
  const totalShareholderYield = Math.max(0, dividendYield || 0) + Math.max(0, buybackYield || 0);
  const pegEff = peObs > 0 && g5y > 0.01 ? peObs / (g5y * 100) : null;

  const isCompounderQarp =
    isWideMoat ||
    (cleanRoic >= 0.18 && g5y >= 0.07 && (netDebtToEbitda ?? 0) <= 1.8 && (operatingMargin ?? 0.15) >= 0.15);

  const isGarp = g5y >= 0.12 && cleanRoic >= 0.12 && pegEff !== null && pegEff <= 1.75;
  const isDividendShield = totalShareholderYield >= 0.045 && betaEff <= 0.95;
  const isDeepValue = upsidePct >= 18.0 || (peObs > 0 && peObs <= 12.5);

  if (isCompounderQarp) matchedLenses.push('COMPOUNDER_QARP');
  if (isGarp) matchedLenses.push('GARP');
  if (isDividendShield) matchedLenses.push('DIVIDEND_SHIELD');
  if (isDeepValue) matchedLenses.push('DEEP_VALUE');

  const primaryLens = isCompounderQarp
    ? 'COMPOUNDER_QARP'
    : isGarp
    ? 'GARP'
    : isDividendShield
    ? 'DIVIDEND_SHIELD'
    : 'DEEP_VALUE';

  // Umbrales de señal adaptados al Lente Primario
  const thresholds = {
    COMPOUNDER_QARP: { strongBuy: 12.0, buy: 2.0, hold: -12.0, trim: -20.0 },
    GARP:            { strongBuy: 18.0, buy: 10.0, hold: -10.0, trim: -18.0 },
    DIVIDEND_SHIELD: { strongBuy: 15.0, buy: 8.0,  hold: -8.0,  trim: -16.0 },
    DEEP_VALUE:      { strongBuy: 28.0, buy: 18.0, hold: -5.0,  trim: -15.0 }
  }[primaryLens];

  let signal;
  if (upsidePct >= thresholds.strongBuy || (isCompounderQarp && (expectationsGapPct ?? 0) >= 3.0 && upsidePct >= 0)) {
    signal = 'STRONG BUY';
  } else if (upsidePct >= thresholds.buy) {
    signal = 'BUY';
  } else if (upsidePct >= thresholds.hold) {
    signal = 'HOLD';
  } else if (upsidePct >= thresholds.trim) {
    signal = 'REDUCE / TRIM';
  } else {
    signal = 'SELL';
  }

  return {
    primary_lens: primaryLens,
    matched_lenses: matchedLenses,
    peg_effective: round2(pegEff),
    total_shareholder_yield_pct: round2(totalShareholderYield * 100),
    signal
  };
}

/**
 * Ejecuta el motor DCF + Múltiplos parametrizado por régimen contable (Pasada 1 y Pasada 3).
 * @param {Object} rawAssetData - Datos fusionados del activo (overview + statements + price + metadata)
 * @param {Object|null} customAssumptions - Ajustes de la Pasada 2 LLM ({ apply_stress_test, suggested_growth_rate_5y_pct, suggested_wacc_penalty_bps })
 */
export function runIndustryDCF(rawAssetData, customAssumptions = null) {
  if (!rawAssetData || !(rawAssetData.current_price > 0)) return null;

  const classification = classifyValuationRegime(rawAssetData);
  const { regime, sub_mode, benchmarkKey, overrideReason, dcfApplicable } = classification;
  const benchmark = DAMODARAN_SECTOR_BENCHMARKS[benchmarkKey] || DAMODARAN_META.total_market_ex_financials;

  const price = Number(rawAssetData.current_price);
  const shares = Number(rawAssetData.shares_outstanding);

  if (!dcfApplicable || !(shares > 0)) {
    return {
      ticker: rawAssetData.ticker || null,
      current_price: price,
      dcf_applicable: false,
      regime,
      industry_model_used: sub_mode,
      override_reason: overrideReason,
      multiples_model: null,
      dcf_model: null,
      blended_fair_value: null,
      upside_pct: null,
      margin_of_safety_pct: null,
      entry_buy_zone_below: null,
      signal: 'N/A',
      deterministic_dcf_base: {
        industry_model_used: sub_mode,
        intrinsic_value_base: null,
        margin_of_safety_base_pct: null,
        math_verdict: 'N/A',
        assumptions_used: null,
        reverse_dcf: null,
        lenses: null
      }
    };
  }

  // 1. Cálculo de Ke y WACC con guardrails y respaldo Damodaran
  const rf = 0.041;
  const erp = 0.045;
  const country = String(rawAssetData.country || 'US').toUpperCase();
  const crp = ['AR', 'ARGENTINA'].includes(country)
    ? 0.055
    : ['BR', 'BRAZIL', 'MX', 'MEXICO', 'CL', 'CO', 'CN', 'CHINA'].includes(country)
    ? 0.025
    : 0.0;

  const rawBeta = numOrNull(rawAssetData.beta);
  let betaEff = clamp(
    rawBeta !== null && rawBeta > 0.15 && rawBeta <= 2.5
      ? rawBeta
      : benchmark.levered_beta ?? 1.0,
    0.45,
    1.90
  );

  const mcap = numOr(rawAssetData.market_cap, price * shares);
  const debt = Math.max(0, numOr(rawAssetData.total_debt, 0));
  const cash = Math.max(0, numOr(rawAssetData.total_cash, 0));
  const netDebt = debt - cash;

  // 2. Normalización de ROIC y Book Value (Edge Case C: negative book value by buybacks)
  const rev = Math.max(0, numOr(rawAssetData.revenue_ttm, 0));
  const nopat = numOr(rawAssetData.nopat_ttm, numOr(rawAssetData.ebitda_ttm, 0) * 0.72);
  const fcfRaw = numOr(rawAssetData.fcf_ttm, 0);
  const sbc = Math.max(0, numOr(rawAssetData.sbc_ttm, 0));
  const dep = Math.max(0, numOr(rawAssetData.depreciation_ttm, 0));
  const ocf = numOr(rawAssetData.operating_cashflow_ttm, fcfRaw + dep);
  const rawBv = numOrNull(rawAssetData.book_value_total);

  const excessCash = Math.max(0, cash - 0.02 * rev);
  const icFloor = Math.max(0.20 * rev, 0.05 * mcap, 1);
  const rawIc = debt + Math.max(0, rawBv || 0) - excessCash;
  const cleanRoic = clamp(
    numOr(rawAssetData.roic, 0) > 0 && rawBv > 0
      ? numOr(rawAssetData.roic, 0)
      : nopat > 0
      ? nopat / Math.max(rawIc, icFloor)
      : 0.12,
    0.06,
    0.45
  );

  // 3. Resolución del "Problema Costco / Apple" (§7.2): Condición de Wide Moat
  const opMargin = numOr(rawAssetData.operating_margin, rev > 0 ? nopat / rev : 0.15);
  const avgOpMargin5y = numOr(rawAssetData.avg_operating_margin_5y, opMargin);
  const marginStability = Math.abs(opMargin - avgOpMargin5y);
  const netDebtToEbitda = numOr(rawAssetData.ebitda_ttm, 0) > 0 ? netDebt / numOr(rawAssetData.ebitda_ttm, 1) : 0;
  const capitalTurnover = rawIc > 0 ? rev / rawIc : 0;

  const isWideMoatQuality = cleanRoic >= 0.18 && netDebtToEbitda <= 2.0 && marginStability <= 0.06;
  const isRetailClubMoat = cleanRoic >= 0.15 && capitalTurnover >= 2.5 && betaEff <= 0.90;
  const isHighGrossMarginMoat = cleanRoic >= 0.15 && numOr(rawAssetData.gross_margin, 0) >= 0.60 && netDebt <= 0;
  const isWideMoat = Boolean(isWideMoatQuality || isRetailClubMoat || isHighGrossMarginMoat);

  // Ajustes de Wide Moat:
  // a) Horizonte CAP: 10 años para Wide Moats (o ajustado en Pasada 3)
  const isStressed = Boolean(customAssumptions && customAssumptions.apply_stress_test !== false);
  const capHorizonYears = isStressed && customAssumptions?.cap_years != null
    ? (Number(customAssumptions.cap_years) === 10 ? 10 : 5)
    : (isWideMoat ? 10 : 5);
  // b) Bono de certidumbre en beta de -0.10 si tiene caja neta
  if (isWideMoat && netDebt <= 0) {
    betaEff = Math.max(0.45, betaEff - 0.10);
  }

  const keBase = clamp(rf + betaEff * erp + crp, 0.065, 0.150);
  const interest = Math.max(0, numOr(rawAssetData.interest_expense_ttm, 0));
  const taxRate = clamp(
    numOr(rawAssetData.effective_tax_rate, benchmark.effective_tax_rate ?? 0.21),
    0,
    0.35
  );
  const preTaxKd = debt > 0 && interest > 0 ? clamp(interest / debt, 0.03, 0.12) : 0.053;
  const afterTaxKd = preTaxKd * (1 - taxRate);
  const totalCap = mcap + debt;
  const waccBase = clamp(
    totalCap > 0 ? (mcap / totalCap) * keBase + (debt / totalCap) * afterTaxKd : keBase,
    0.060,
    0.140
  );

  // 4. Aplicación de ajustes de Pasada 3 (customAssumptions)
  const penaltyBps = customAssumptions?.delta_wacc_bps != null
    ? Number(customAssumptions.delta_wacc_bps)
    : (Number(customAssumptions?.suggested_wacc_penalty_bps) || 0);
  const penaltyDelta = isStressed
    ? clamp(penaltyBps / 10000, -0.020, 0.040)
    : 0;

  let wacc = clamp(waccBase + penaltyDelta, 0.060, 0.160);
  let ke = clamp(keBase + penaltyDelta, 0.065, 0.170);

  // 5. Selección de tasa de crecimiento g_5y (Pasada 1 vs Pasada 3) y g_n
  const gCapByRegime = {
    FINANCIAL_FINTECH: 0.20,
    CAPEX_GROWTH_TECH: 0.22,
    CAPITAL_LIGHT_COMPOUNDER: 0.22,
    CYCLICAL_HARDWARE: 0.14,
    DEFENSIVE_DIVIDEND: 0.10,
    REIT_OR_NON_DCF: 0.08
  }[regime] || 0.18;

  const revGrowth = Number(rawAssetData.revenue_growth_yoy);
  const epsGrowth = Number(rawAssetData.earnings_growth_yoy);

  // Filtro de ruido contable (§2.1 de Argon Web):
  // Si revenue_growth_yoy > 0.08 y earnings_growth_yoy es negativo o excede 2.5x el crecimiento en ventas,
  // se descarta el EPS trimestral puntual (partidas extraordinarias, impuestos diferidos o rebotes de base baja).
  const isEpsNoise = Number.isFinite(revGrowth) && revGrowth > 0.08 && (
    epsGrowth < -0.05 || (Number.isFinite(epsGrowth) && epsGrowth > 2.5 * Math.max(revGrowth, 0.10))
  );

  let rawGrowth = 0.07;
  if (isEpsNoise) {
    rawGrowth = revGrowth;
  } else if (Number.isFinite(revGrowth) && Number.isFinite(epsGrowth)) {
    rawGrowth = 0.6 * revGrowth + 0.4 * epsGrowth;
  } else if (Number.isFinite(revGrowth)) {
    rawGrowth = revGrowth;
  } else if (Number.isFinite(epsGrowth)) {
    rawGrowth = epsGrowth;
  }

  const g5yBase = clamp(rawGrowth, 0.02, gCapByRegime);
  const g5y = isStressed && (customAssumptions.suggested_growth_rate_5y_pct != null || customAssumptions.delta_g5y_bps != null)
    ? clamp(
        customAssumptions.suggested_growth_rate_5y_pct != null
          ? Number(customAssumptions.suggested_growth_rate_5y_pct) / 100
          : g5yBase + (Number(customAssumptions.delta_g5y_bps) / 10000),
        -0.05,
        gCapByRegime
      )
    : g5yBase;

  const gn = clamp(numOr(rawAssetData.perpetual_growth, 0.025), 0.020, Math.min(0.035, Math.max(0.045, wacc) - 0.025));
  const buybackYield = clamp(numOr(rawAssetData.buyback_yield, 0), -0.05, 0.06);
  const effectiveSharesYears = capHorizonYears;
  const effectiveShares = shares * ((1 - 0.5 * buybackYield) ** effectiveSharesYears);

  // 6. Cálculo Intrínseco según Régimen (incluyendo Edge Cases A y B)
  let intrinsicGordon = null;
  let intrinsicExitMultiple = null;
  let intrinsicBlended = null;
  let sumPvStage1 = 0;
  let fcfBaseUsed = 0;
  let weightIntrinsic = 0.50;
  let weightMultiples = 0.50;

  if (regime === 'FINANCIAL_FINTECH') {
    const bvPerShare0 = rawBv > 0 && rawBv / shares >= 0.15 * price
      ? rawBv / shares
      : Math.max(price * 0.25, (Math.max(Number(rawAssetData.eps_ttm) || 0, nopat / shares)) / 0.16);
    const roeRaw = clamp(Number(rawAssetData.roe) || (Number(rawAssetData.eps_ttm) || 0) / bvPerShare0 || 0.14, 0.04, 0.32);
    const roeStart = clamp(roeRaw * ((1 + g5y) / (1 + g5yBase)), 0.04, 0.32);
    const roeTerminal = clamp(0.60 * roeStart + 0.40 * ke, ke, 0.18);
    const divYield = clamp(Number(rawAssetData.dividend_yield) || 0, 0, 0.08);
    const retention = clamp(1 - (divYield * price) / Math.max(bvPerShare0 * roeStart, 0.01), 0.30, 0.85);

    let bvT = bvPerShare0;
    let pvExcessSum = 0;
    for (let t = 1; t <= capHorizonYears; t++) {
      const roeT = roeStart + ((t - 1) / capHorizonYears) * (roeTerminal - roeStart);
      const excessT = (roeT - ke) * bvT;
      pvExcessSum += excessT / ((1 + ke) ** t);
      bvT = bvT * (1 + roeT * retention);
    }
    const tvExcess = ((roeTerminal - ke) * bvT * (1 + gn)) / ((ke - gn) * ((1 + ke) ** capHorizonYears));
    const excessReturnVal = Math.max(0, bvPerShare0 + pvExcessSum + tvExcess);

    if (sub_mode === 'HYBRID_FINTECH_EXCESS_RETURN') {
      // E-commerce / Tech con float fintech (MELI, PYPL): FCFF Sintético limpio de depósitos (§2.3 de Argon Web)
      const capexTotal = Math.max(0, ocf - fcfRaw);
      const maintCapex = Math.min(capexTotal, 1.25 * dep);
      const synthFcf = Math.max(0.08 * rev, nopat + dep - sbc - maintCapex);
      let synthT = synthFcf;
      const pvSynthFcfs = [];
      for (let t = 1; t <= capHorizonYears; t++) {
        let gT = g5y * (1 - 0.15 * ((t - 1) / Math.max(1, capHorizonYears - 1)))
          + gn * (0.15 * ((t - 1) / Math.max(1, capHorizonYears - 1)));
        if (capHorizonYears === 10 && t > 5) {
          const fadeProgress = (t - 5) / 5;
          gT = g5y * (1 - fadeProgress) + gn * fadeProgress;
        }
        synthT *= (1 + gT);
        pvSynthFcfs.push(synthT / ((1 + wacc) ** t));
      }
      const sumPvSynth = pvSynthFcfs.reduce((a, b) => a + b, 0);
      const roicTerminal = Math.min(cleanRoic, 0.25);
      const exitM = clamp((1 - gn / roicTerminal) / (wacc - gn), 14, 25);
      const pvTvSynth = (synthT * exitM) / ((1 + wacc) ** capHorizonYears);
      const dcfSynth = Math.max(0, (sumPvSynth + pvTvSynth - netDebt) / effectiveShares);

      intrinsicGordon = dcfSynth;
      intrinsicExitMultiple = dcfSynth;
      intrinsicBlended = 0.65 * dcfSynth + 0.35 * excessReturnVal;
      sumPvStage1 = sumPvSynth;
      fcfBaseUsed = synthFcf;
      weightIntrinsic = 0.50;
      weightMultiples = 0.50;
    } else {
      intrinsicGordon = excessReturnVal;
      intrinsicExitMultiple = excessReturnVal;
      intrinsicBlended = excessReturnVal;
      sumPvStage1 = pvExcessSum * shares;
      fcfBaseUsed = Math.max(0.01 * price * shares, nopat - sbc);
      weightIntrinsic = 0.50;
      weightMultiples = 0.50;
    }
  } else if (regime === 'REIT_OR_NON_DCF' && sub_mode === 'REIT_FFO') {
    const netInc = (Number(rawAssetData.eps_ttm) || 0) * shares;
    const ffoTtm = Math.max(ocf, netInc + dep, 0.01 * mcap);
    const affoPerShare0 = (0.85 * ffoTtm) / shares;
    let affoT = affoPerShare0;
    let pvAffoSum = 0;
    for (let t = 1; t <= capHorizonYears; t++) {
      const gT = g5y * (1 - 0.25 * ((t - 1) / Math.max(1, capHorizonYears - 1)))
        + gn * (0.25 * ((t - 1) / Math.max(1, capHorizonYears - 1)));
      affoT *= (1 + gT);
      pvAffoSum += affoT / ((1 + ke) ** t);
    }
    const pvTvAffo = (affoT * (1 + gn)) / ((ke - gn) * ((1 + ke) ** capHorizonYears));
    const reitIntrinsic = Math.max(0, pvAffoSum + pvTvAffo);
    intrinsicGordon = reitIntrinsic;
    intrinsicExitMultiple = reitIntrinsic;
    intrinsicBlended = reitIntrinsic;
    sumPvStage1 = pvAffoSum * shares;
    fcfBaseUsed = affoPerShare0 * shares;
  } else {
    // Regímenes Basados en FCFF (2, 3, 4, 5) + Edge Cases A y B
    let fcfBase0 = fcfRaw - sbc;
    let lambda = 0.20;
    let exitMultBounds = [12, 24];

    if (nopat <= 0 && fcfRaw <= 0 && rev > 0) {
      // Edge Case B: Pérdidas operativas -> Convergencia de márgenes al sector Damodaran
      wacc = clamp(wacc + 0.015, 0.075, 0.160);
      const targetMargin = benchmark.operating_margin_pretax || 0.12;
      const m0 = clamp(nopat / rev, -0.25, 0);
      let revT = rev;
      const pvFcfs = [];
      for (let t = 1; t <= capHorizonYears; t++) {
        const gT = g5y * (1 - 0.30 * ((t - 1) / Math.max(1, capHorizonYears - 1)))
          + gn * (0.30 * ((t - 1) / Math.max(1, capHorizonYears - 1)));
        const nextRev = revT * (1 + gT);
        const mT = m0 + (t / capHorizonYears) * (targetMargin - m0);
        const nopatT = nextRev * mT * (mT > 0 ? 1 - taxRate : 1);
        const reinvT = Math.max(0, (nextRev - revT) / 1.80);
        const fcfT = nopatT - reinvT - sbc;
        pvFcfs.push(fcfT / ((1 + wacc) ** t));
        revT = nextRev;
      }
      sumPvStage1 = pvFcfs.reduce((a, b) => a + b, 0);
  const nopatFinal = revT * targetMargin * (1 - taxRate);
      const fcfSteady = Math.max(0, nopatFinal * (1 - gn / 0.15) - sbc);
      const exitM = clamp((1 - gn / 0.15) / (wacc - gn), 10, 20);
      const pvTvG = (fcfSteady * (1 + gn)) / ((wacc - gn) * ((1 + wacc) ** capHorizonYears));
      const pvTvM = (fcfSteady * exitM) / ((1 + wacc) ** capHorizonYears);

      intrinsicGordon = Math.max(0, (sumPvStage1 + pvTvG - netDebt) / effectiveShares);
intrinsicExitMultiple = Math.max(0, (sumPvStage1 + pvTvM - netDebt) / effectiveShares);
      intrinsicBlended = 0.5 * intrinsicGordon + 0.5 * intrinsicExitMultiple;
      fcfBaseUsed = fcfSteady;
    } else {
      if (regime === 'CAPEX_GROWTH_TECH') {
        const capexTotal = Math.max(0, ocf - fcfRaw);
        const maintCapex = Math.min(capexTotal, 1.15 * dep);
        const growthCapex = Math.max(0, capexTotal - maintCapex);
        fcfBase0 = Math.max(fcfRaw - sbc, Math.min(fcfRaw - sbc + 0.35 * growthCapex, 0.85 * (nopat - sbc)));
        lambda = 0.20;
        exitMultBounds = [12, isWideMoat && cleanRoic >= 0.22 ? 28 : 24];
        weightIntrinsic = 0.55;
        weightMultiples = 0.45;
      } else if (regime === 'CAPITAL_LIGHT_COMPOUNDER') {
        fcfBase0 = fcfRaw - sbc;
        if (nopat > sbc && fcfBase0 < 0.50 * (nopat - sbc)) {
          fcfBase0 = 0.50 * fcfBase0 + 0.50 * 0.85 * (nopat - sbc);
        }
        lambda = isWideMoat ? 0.10 : 0.15;
        exitMultBounds = [14, isWideMoat && cleanRoic >= 0.22 ? 38 : 26];
        weightIntrinsic = 0.55;
        weightMultiples = 0.45;
      } else if (regime === 'CYCLICAL_HARDWARE') {

    const mCurr = numOr(rawAssetData.operating_margin, rev > 0 ? nopat / (rev * (1 - taxRate)) : 0.12);
        const m5y = numOr(rawAssetData.avg_operating_margin_5y, mCurr);
        const mSec = benchmark.operating_margin_pretax ?? 0.12;
        const mNorm = 0.50 * m5y + 0.30 * mCurr + 0.20 * mSec;
        const nopatNorm = rev > 0 ? rev * mNorm * (1 - taxRate) : nopat;
        const rrCycle = clamp(g5y / clamp(cleanRoic, 0.08, 0.25), 0.15, 0.60);
        fcfBase0 = nopatNorm * (1 - rrCycle) - sbc;
        lambda = 0.40;
        exitMultBounds = [8, isWideMoat && cleanRoic >= 0.22 ? 38 : 18];
        weightIntrinsic = 0.45;
        weightMultiples = 0.55;
      } else if (regime === 'DEFENSIVE_DIVIDEND') {
        fcfBase0 = Math.max(fcfRaw - sbc, 0.80 * nopat);
        lambda = 0.25;
        exitMultBounds = [10, isWideMoat && cleanRoic >= 0.22 ? 38 : 18];
        weightIntrinsic = 0.50;
        weightMultiples = 0.50;
      }

      // Edge Case A: fcfBase0 <= 0 pero nopat > 0 (Pico de CapEx)
      if (fcfBase0 <= 0 && nopat > 0) {
        wacc = clamp(wacc + 0.005, 0.060, 0.160);
        const rrNorm = clamp(g5y / clamp(cleanRoic, 0.10, 0.30), 0.25, 0.60);
        fcfBase0 = Math.max(0.25 * nopat, nopat * (1 - rrNorm) - sbc);
      }

      fcfBaseUsed = fcfBase0;
      let fcfT = Math.max(0, fcfBase0);
      const pvFcfs = [];
      for (let t = 1; t <= capHorizonYears; t++) {
        let gT = g5y * (1 - lambda * ((t - 1) / Math.max(1, capHorizonYears - 1)))
          + gn * (lambda * ((t - 1) / Math.max(1, capHorizonYears - 1)));
        if (capHorizonYears === 10 && t > 5) {
          const fadeProgress = (t - 5) / 5;
          gT = g5y * (1 - fadeProgress) + gn * fadeProgress;
        }
        fcfT *= (1 + gT);
        pvFcfs.push(fcfT / ((1 + wacc) ** t));
      }
      sumPvStage1 = pvFcfs.reduce((a, b) => a + b, 0);

      const roicTerminal = Math.min(cleanRoic, 0.25);
      const theoreticalExitMult = (1 - gn / roicTerminal) / (wacc - gn);
      const maxExitMult = capHorizonYears === 10 ? Math.min(exitMultBounds[1], 24) : exitMultBounds[1];
      const exitMultiple = clamp(theoreticalExitMult, exitMultBounds[0], maxExitMult);

      const pvTvMultiple = (fcfT * exitMultiple) / ((1 + wacc) ** capHorizonYears);
      const pvTvGordon = (fcfT * (1 + gn)) / ((wacc - gn) * ((1 + wacc) ** capHorizonYears));

      intrinsicExitMultiple = Math.max(0, (sumPvStage1 + pvTvMultiple - netDebt) / effectiveShares);
      intrinsicGordon = Math.max(0, (sumPvStage1 + pvTvGordon - netDebt) / effectiveShares);
      intrinsicBlended = 0.50 * intrinsicExitMultiple + 0.50 * intrinsicGordon;
    }
  }

  // 7. Valuación por Múltiplos Corregida (Ancla de Mauboussin sin duplicar crecimiento)
  const gSust = clamp(0.50 * g5y + 0.50 * gn, 0.02, Math.min(0.14, wacc - 0.015));
  const peMauboussinCeiling = isWideMoat && cleanRoic >= 0.22 ? 34.0 : 28.0;
  let peMauboussin = clamp((1 - gSust / clamp(cleanRoic, 0.08, 0.35)) / (wacc - gSust), 10.0, peMauboussinCeiling);

  // Redes Financieras Cerradas con alto ROE (AXP): (§2.3 de Argon Web)
  const roe = numOr(rawAssetData.roe, 0.15);
  if (regime === 'FINANCIAL_FINTECH' && roe >= 0.20) {
    peMauboussin = clamp((1 - gSust / roe) / (ke - gSust), 12.0, 24.0);
  }

  const peTrailing = numOrNull(rawAssetData.pe_trailing);
  const peForward = numOrNull(rawAssetData.pe_forward);
  const peObs = peTrailing !== null && peTrailing > 0 && peForward !== null && peForward > 0
    ? clamp(Math.min(peTrailing, 0.5 * peTrailing + 0.5 * peForward), 8, 40)
    : peTrailing !== null && peTrailing > 0
    ? clamp(peTrailing, 8, 40)
    : peForward !== null && peForward > 0
    ? clamp(peForward, 8, 40)
    : peMauboussin;

  const targetPeCeiling = isWideMoat && cleanRoic >= 0.22 ? 38.0 : 32.0;
  const targetPe = clamp(0.60 * peMauboussin + 0.40 * peObs, 8.0, targetPeCeiling);
  const epsBase = numOr(rawAssetData.eps_ttm, 0) > 0
    ? numOr(rawAssetData.eps_ttm, 0)
    : Math.max(0.01, (nopat > 0 ? nopat : rev * (benchmark.operating_margin_aftertax || 0.10)) / shares);

  const effectiveEpsGrowth = clamp((1 + clamp(g5y, -0.05, 0.18)) / (1 - buybackYield) - 1, -0.05, 0.22);
  const forwardEps1y = round2(epsBase * (1 + effectiveEpsGrowth));
  const fairValueMultiples = round2((forwardEps1y * targetPe) / (1 + ke));

  const multiplesModel = {
    effective_eps_growth_pct: round2(effectiveEpsGrowth * 100),
    forward_eps_1y: forwardEps1y,
    pe_mauboussin_justified: round2(peMauboussin),
    target_pe_used: round2(targetPe),
    target_price_bear: round2(fairValueMultiples * 0.85),
    fair_value_multiples: fairValueMultiples,
    target_price_bull: round2(fairValueMultiples * 1.15)
  };

  const dcfModel = {
    sum_pv_fcf_5y: round2(sumPvStage1),
    net_debt: round2(netDebt),
    dcf_intrinsic_exit_multiple: round2(intrinsicExitMultiple),
    dcf_intrinsic_gordon: round2(intrinsicGordon),
    dcf_intrinsic_blended: round2(intrinsicBlended)
  };

  // 8. Consolidación Ponderada por Régimen
  const blendedFairValue = round2(
    weightMultiples * fairValueMultiples + weightIntrinsic * intrinsicBlended
  );
  const upsidePct = round2(((blendedFairValue - price) / price) * 100);
  const marginOfSafetyPct = blendedFairValue > 0
    ? round2(((blendedFairValue - price) / blendedFairValue) * 100)
    : null;

  // 9. Reverse DCF (§7.3)
  const reverseDcf = runReverseDCF({
    currentPrice: price,
    fcfBase0: Math.max(fcfBaseUsed, 0.01 * price * shares),
    effectiveShares,
    netDebt,
    wacc,
    gn,
    lambda: isWideMoat ? 0.10 : 0.20,
    horizonYears: capHorizonYears,
    expectedGrowth5y: g5y,
    cleanRoic
  });

  // 10. Lentes de Inversión y Señal Adaptada (§7.4)
  const lensResult = evaluateInvestmentLenses({
    regime,
    isWideMoat,
    cleanRoic,
    g5y,
    peObs,
    dividendYield: Number(rawAssetData.dividend_yield) || 0,
    buybackYield,
    betaEff,
    netDebtToEbitda,
    operatingMargin: opMargin,
    upsidePct,
    expectationsGapPct: reverseDcf.expectations_gap_pct
  });

  const signal = lensResult.signal;

  const assumptionsUsed = {
    wacc_pct: round2(wacc * 100),
    ke_pct: round2(ke * 100),
    growth_rate_5y_pct: round2(g5y * 100),
    terminal_growth_pct: round2(gn * 100),
    cap_horizon_years: capHorizonYears,
    is_wide_moat: isWideMoat,
    clean_roic_pct: round2(cleanRoic * 100),
    weight_intrinsic: weightIntrinsic,
    weight_multiples: weightMultiples,
    negative_equity_by_buybacks: Boolean(rawBv <= 0 && nopat > 0)
  };

  return {
    ticker: rawAssetData.ticker || null,
    current_price: price,
    dcf_applicable: true,
    regime,
    industry_model_used: sub_mode,
    override_reason: overrideReason,
    multiples_model: multiplesModel,
    dcf_model: dcfModel,
    blended_fair_value: blendedFairValue,
    upside_pct: upsidePct,
    margin_of_safety_pct: marginOfSafetyPct,
    entry_buy_zone_below: round2(blendedFairValue * 0.90),
    signal,
    inputs: {
      wacc: round2(wacc * 100) / 100,
      fcf_growth_5y: round2(g5y * 100) / 100,
      organic_eps_growth: round2(g5y * 100) / 100,
      buyback_yield: round2(buybackYield * 100) / 100,
      historical_pe: round2(targetPe),
      target_pe_bull: round2(targetPe * 1.15),
      exit_fcf_multiple: round2(peMauboussin),
      perpetual_growth: gn
    },
    deterministic_dcf_base: {
      industry_model_used: `${regime}:${sub_mode}`,
      intrinsic_value_base: blendedFairValue,
      margin_of_safety_base_pct: marginOfSafetyPct,
      math_verdict: signal,
      assumptions_used: assumptionsUsed,
      reverse_dcf: reverseDcf,
      lenses: {
        primary_lens: lensResult.primary_lens,
        matched_lenses: lensResult.matched_lenses,
        peg_effective: lensResult.peg_effective,
        total_shareholder_yield_pct: lensResult.total_shareholder_yield_pct
      }
    }
  };
}

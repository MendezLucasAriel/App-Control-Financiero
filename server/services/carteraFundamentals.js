import { runIndustryDCF } from './valuation/dcfEngine.js';
// Pure helpers for Cartera prices, fundamentals and DCF/Multiples valuation (no db, no network).
// Ratios (margins, ROE, ROIC, FCF yield, upside, growth rates) are fractions: 0.25 = 25 %.

export const PRICE_SOURCES = ['finnhub', 'alphavantage', 'manual', 'binance', 'yahoo'];
export const STATEMENTS_MAX_AGE_DAYS = 100;

export const OVERVIEW_COLUMNS = [
  'pe_trailing', 'pe_forward', 'peg', 'eps_ttm', 'shares_outstanding', 'beta', 'ev_to_ebitda',
  'roe', 'gross_margin', 'operating_margin', 'net_margin',
  'revenue_growth_yoy', 'earnings_growth_yoy', 'dividend_yield', 'week_52_high', 'week_52_low',
  'market_cap', 'analyst_target', 'target_currency', 'financial_currency',
  'rec_strong_buy', 'rec_buy', 'rec_hold', 'rec_sell', 'rec_strong_sell', 'latest_quarter',
  'description'
];

export const STATEMENTS_COLUMNS = [
  'roic', 'fcf_ttm', 'ebitda_ttm', 'total_cash', 'total_debt',
  'interest_expense_ttm', 'effective_tax_rate', 'buyback_yield', 'statements_period',
  'revenue_ttm', 'nopat_ttm', 'depreciation_ttm', 'sbc_ttm',
  'book_value_total', 'operating_cashflow_ttm', 'avg_operating_margin_5y',
  'financial_currency'
];

export const STATEMENT_MONETARY_FIELDS = [
  'revenue_ttm', 'nopat_ttm', 'fcf_ttm', 'ebitda_ttm',
  'operating_cashflow_ttm', 'depreciation_ttm', 'sbc_ttm',
  'total_cash', 'total_debt', 'interest_expense_ttm', 'book_value_total'
];

/**
 * Scales absolute monetary fields of a statements snapshot by fxRate (e.g. TWD -> USD)
 * while leaving ratios (ROIC, margins, tax rate, buyback yield) and share counts untouched.
 */
export function convertStatementsCurrency(statements, fxRate, targetCurrency = null) {
  if (!statements || typeof statements !== 'object') return statements;
  const rate = Number(fxRate);
  if (!Number.isFinite(rate) || rate <= 0 || rate === 1) return statements;

  const converted = { ...statements };
  for (const field of STATEMENT_MONETARY_FIELDS) {
    if (converted[field] !== null && converted[field] !== undefined) {
      const val = Number(converted[field]);
      if (Number.isFinite(val)) {
        converted[field] = val * rate;
      }
    }
  }
  if (targetCurrency) converted.converted_currency = String(targetCurrency).trim().toUpperCase();
  converted.fx_rate_applied = rate;
  return converted;
}

export const CRITICAL_OVERVIEW_FIELDS = [
  'market_cap',
  'pe_trailing',
  'pe_forward',
  'ev_to_ebitda',
  'roe',
  'operating_margin',
  'revenue_growth_yoy',
  'beta',
  'analyst_target'
];

export const CRITICAL_STATEMENTS_FIELDS = [
  'revenue_ttm',
  'nopat_ttm',
  'fcf_ttm',
  'ebitda_ttm',
  'total_debt',
  'total_cash',
  'book_value_total',
  'roic'
];

export function isOverviewIncomplete(snapshot, assetClass = 'stock') {
  if (!snapshot || typeof snapshot !== 'object') return true;

  if (assetClass === 'etf') {
    return snapshot.market_cap == null || snapshot.week_52_high == null || snapshot.week_52_low == null;
  }

  let missingCount = 0;
  for (const field of CRITICAL_OVERVIEW_FIELDS) {
    if (snapshot[field] == null) missingCount++;
  }

  const missingKeyMultiples = snapshot.pe_forward == null && snapshot.ev_to_ebitda == null;

  return missingCount >= 3 || missingKeyMultiples;
}

export function isStatementsIncomplete(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return true;

  for (const field of CRITICAL_STATEMENTS_FIELDS) {
    if (snapshot[field] == null) return true;
  }
  return false;
}

export function mergeOverviewSnapshots(feeder1, feeder2, feeder3, previous) {
  const sources = [feeder1, feeder2, feeder3, previous].filter(Boolean);
  if (sources.length === 0) return null;

  const merged = {};
  for (const col of OVERVIEW_COLUMNS) {
    let chosenVal = null;
    for (const src of sources) {
      if (src[col] !== null && src[col] !== undefined) {
        chosenVal = src[col];
        break;
      }
    }
    merged[col] = chosenVal;
  }

  for (const meta of ['sector', 'industry', 'description']) {
    let chosenMeta = null;
    for (const src of sources) {
      if (typeof src[meta] === 'string' && src[meta].trim()) {
        chosenMeta = src[meta].trim();
        break;
      }
    }
    merged[meta] = chosenMeta;
  }

  return merged;
}

export function mergeStatementsSnapshots(feeder1, feeder2, feeder3, feeder4, previous) {
  const sources = [feeder1, feeder2, feeder3, feeder4, previous].filter(Boolean);
  if (sources.length === 0) return null;

  const merged = {};
  for (const col of STATEMENTS_COLUMNS) {
    let chosenVal = null;
    for (const src of sources) {
      if (src[col] !== null && src[col] !== undefined) {
        chosenVal = src[col];
        break;
      }
    }
    merged[col] = chosenVal;
  }

  let shares = null;
  for (const src of sources) {
    if (src.shares_outstanding !== null && src.shares_outstanding !== undefined) {
      shares = src.shares_outstanding;
      break;
    }
  }
  merged.shares_outstanding = shares;

  return merged;
}

// Alpha Vantage sends numbers as strings and uses 'None', '-' or '' when a value is missing.
export function parseAvNumber(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (s === '' || s === 'None' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function cleanString(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return s === '' || s === 'None' ? null : s;
}

function ratio(num, den) {
  return num === null || num === undefined || den === null || den === undefined || den === 0 ? null : num / den;
}

const round2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

// SQLite 'YYYY-MM-DD HH:MM:SS' (UTC) or ISO string -> epoch ms.
export function parseDbDate(value) {
  if (!value) return NaN;
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  return new Date(iso).getTime();
}

// Snapshot columns from an OVERVIEW response, or null when it has no data (e.g. {}).
export function overviewToSnapshot(body) {
  if (!body || typeof body !== 'object' || !body.Symbol) return null;
  const n = (key) => parseAvNumber(body[key]);
  return {
    pe_trailing: n('PERatio'),
    pe_forward: n('ForwardPE'),
    peg: n('PEGRatio'),
    eps_ttm: n('DilutedEPSTTM') ?? n('EPS'),
    shares_outstanding: n('SharesOutstanding'),
    beta: n('Beta'),
    ev_to_ebitda: n('EVToEBITDA'),
    roe: n('ReturnOnEquityTTM'),
    gross_margin: ratio(n('GrossProfitTTM'), n('RevenueTTM')),
    operating_margin: n('OperatingMarginTTM'),
    net_margin: n('ProfitMargin'),
    revenue_growth_yoy: n('QuarterlyRevenueGrowthYOY'),
    earnings_growth_yoy: n('QuarterlyEarningsGrowthYOY'),
    dividend_yield: n('DividendYield'),
    week_52_high: n('52WeekHigh'),
    week_52_low: n('52WeekLow'),
    market_cap: n('MarketCapitalization'),
    analyst_target: n('AnalystTargetPrice'),
    target_currency: cleanString(body.Currency),
    financial_currency: cleanString(body.Currency),
    rec_strong_buy: n('AnalystRatingStrongBuy'),
    rec_buy: n('AnalystRatingBuy'),
    rec_hold: n('AnalystRatingHold'),
    rec_sell: n('AnalystRatingSell'),
    rec_strong_sell: n('AnalystRatingStrongSell'),
    latest_quarter: cleanString(body.LatestQuarter),
    sector: cleanString(body.Sector),
    industry: cleanString(body.Industry),
    description: cleanString(body.Description)
  };
}

// Converts Finnhub /stock/metric?metric=all, /stock/profile2 and /stock/recommendation
// into the same snapshot format as overviewToSnapshot.
export function finnhubMetricsToSnapshot(metricBody, profile = null, recommendations = null) {
  const m = metricBody && typeof metricBody === 'object' && metricBody.metric && typeof metricBody.metric === 'object'
    ? metricBody.metric
    : null;
  const p = profile && typeof profile === 'object' ? profile : null;

  if (!m && !p) return null;

  const hasNumericMetric = m !== null && Object.values(m).some((v) => parseAvNumber(v) !== null);
  const pMcap = p !== null ? parseAvNumber(p.marketCapitalization) : null;
  const hasMcap = pMcap !== null && pMcap > 0;

  if (!hasNumericMetric && !hasMcap) return null;

  const num = (v) => parseAvNumber(v);
  const pct = (v) => {
    const val = parseAvNumber(v);
    return val !== null ? val / 100 : null;
  };

  const rawShares = num(p?.shareOutstanding) ?? num(m?.sharesOutstanding);
  const sharesOutstanding = rawShares !== null && rawShares > 0 ? rawShares * 1e6 : null;

  const rawMcap = pMcap ?? num(m?.marketCapitalization);
  const marketCap = rawMcap !== null && rawMcap > 0 ? rawMcap * 1e6 : null;

  const rec = Array.isArray(recommendations) && recommendations.length > 0 && typeof recommendations[0] === 'object'
    ? recommendations[0]
    : null;

  const evToEbitda = m
    ? num(m['currentEv/freeCashFlowTTM']
        ? (m.evEbitdaTTM ?? m['enterpriseValue/ebitdaTTM'])
        : (m.evEbitdaTTM ?? m['enterpriseValue/ebitdaTTM']))
    : null;

  return {
    pe_trailing: m ? num(m.peTTM ?? m.peBasicExclExtraTTM ?? m.peExclExtraTTM) : null,
    pe_forward: m ? num(m.peNormalizedAnnual ?? m.forwardPE) : null,
    peg: m ? num(m.pegTTM ?? m.pegRatio) : null,
    eps_ttm: m ? num(m.epsTTM ?? m.epsBasicExclExtraItemsTTM ?? m.epsExclExtraItemsTTM) : null,
    shares_outstanding: sharesOutstanding,
    beta: m ? num(m.beta) : null,
    ev_to_ebitda: evToEbitda,
    roe: m ? pct(m.roeTTM ?? m.roeRfy) : null,
    gross_margin: m ? pct(m.grossMarginTTM ?? m.grossMarginAnnual) : null,
    operating_margin: m ? pct(m.operatingMarginTTM ?? m.operatingMarginAnnual) : null,
    net_margin: m ? pct(m.netProfitMarginTTM ?? m.netProfitMarginAnnual) : null,
    revenue_growth_yoy: m ? pct(m.revenueGrowthTTMYoy ?? m.revenueGrowthQuarterlyYoy) : null,
    earnings_growth_yoy: m ? pct(m.epsGrowthTTMYoy ?? m.epsGrowthQuarterlyYoy) : null,
    dividend_yield: m ? pct(m.currentDividendYieldTTM ?? m.dividendYieldIndicatedAnnual) : null,
    week_52_high: m ? num(m['52WeekHigh']) : null,
    week_52_low: m ? num(m['52WeekLow']) : null,
    market_cap: marketCap,
    analyst_target: m ? num(m.targetMedianPrice ?? m.targetMeanPrice) : null,
    target_currency: cleanString(p?.currency) || 'USD',
    financial_currency: cleanString(p?.currency) || null,
    rec_strong_buy: rec ? num(rec.strongBuy) : null,
    rec_buy: rec ? num(rec.buy) : null,
    rec_hold: rec ? num(rec.hold) : null,
    rec_sell: rec ? num(rec.sell) : null,
    rec_strong_sell: rec ? num(rec.strongSell) : null,
    latest_quarter: null,
    sector: cleanString(p?.industry ?? p?.finnhubIndustry),
    industry: cleanString(p?.industry ?? p?.finnhubIndustry),
    description: null,
    revenue_ttm: (num(m?.revenuePerShareTTM) !== null && sharesOutstanding) ? num(m.revenuePerShareTTM) * sharesOutstanding : null,
    operating_cashflow_ttm: (num(m?.operatingCashFlowPerShareTTM) !== null && sharesOutstanding) ? num(m.operatingCashFlowPerShareTTM) * sharesOutstanding : null,
    book_value_total: (num(m?.bookValuePerShareQuarterly) !== null && sharesOutstanding) ? num(m.bookValuePerShareQuarterly) * sharesOutstanding : null,
    avg_operating_margin_5y: pct(m?.operatingMargin5Y ?? m?.operatingMarginAnnual)
  };
}

function lastQuarters(body, count) {
  const list = Array.isArray(body?.quarterlyReports) ? body.quarterlyReports : [];
  return [...list]
    .filter((r) => r && typeof r.fiscalDateEnding === 'string')
    .sort((a, b) => (a.fiscalDateEnding < b.fiscalDateEnding ? 1 : -1))
    .slice(0, count);
}

function sumField(reports, field) {
  let total = 0;
  for (const r of reports) {
    const v = parseAvNumber(r[field]);
    if (v === null) return null;
    total += v;
  }
  return total;
}

// ROIC, trailing FCF, balance sheet debt/cash, EBITDA and buyback yield from the last 4-5 quarters.
// ROIC = EBIT_ttm * (1 - tax rate) / (debt + equity - excessCash).
export function statementsToMetrics(income, balance, cashFlow) {
  const inc20 = lastQuarters(income, 20);
  const inc = inc20.slice(0, 4);
  const cf = lastQuarters(cashFlow, 4);
  const balList = lastQuarters(balance, 5);
  const bal = balList[0] || null;
  const result = {
    roic: null,
    fcf_ttm: null,
    ebitda_ttm: null,
    total_cash: null,
    total_debt: null,
    interest_expense_ttm: null,
    effective_tax_rate: null,
    buyback_yield: null,
    statements_period: inc[0]?.fiscalDateEnding || bal?.fiscalDateEnding || cf[0]?.fiscalDateEnding || null,
    shares_outstanding: bal ? parseAvNumber(bal.commonStockSharesOutstanding) : null,
    revenue_ttm: null,
    nopat_ttm: null,
    depreciation_ttm: null,
    sbc_ttm: 0,
    book_value_total: null,
    operating_cashflow_ttm: null,
    avg_operating_margin_5y: null,
    financial_currency: cleanString(inc[0]?.reportedCurrency || bal?.reportedCurrency || cf[0]?.reportedCurrency) || null
  };

  if (cf.length === 4) {
    const ocf = sumField(cf, 'operatingCashflow');
    const capex = sumField(cf, 'capitalExpenditures');
    result.operating_cashflow_ttm = ocf;
    if (ocf !== null && capex !== null) result.fcf_ttm = ocf - Math.abs(capex);
    result.sbc_ttm = sumField(cf, 'stockBasedCompensation') ?? 0;
  }

  if (bal) {
    const cash = parseAvNumber(bal.cashAndShortTermInvestments) ?? parseAvNumber(bal.cashAndCashEquivalentsAtCarryingValue);
    const debt = parseAvNumber(bal.shortLongTermDebtTotal)
      ?? ((parseAvNumber(bal.shortTermDebt) ?? 0) + (parseAvNumber(bal.longTermDebt) ?? 0) || null);
    result.total_cash = cash;
    result.total_debt = debt;
    result.book_value_total = parseAvNumber(bal.totalShareholderEquity);

    // Annual share reduction rate (cannibalization effect) if we have 4 quarters of history.
    const oldestBal = balList.length >= 4 ? balList[balList.length - 1] : null;
    const sharesNow = parseAvNumber(bal.commonStockSharesOutstanding);
    const sharesOld = oldestBal ? parseAvNumber(oldestBal.commonStockSharesOutstanding) : null;
    if (sharesNow !== null && sharesOld !== null && sharesOld > 0) {
      result.buyback_yield = clamp((sharesOld - sharesNow) / sharesOld, -0.5, 0.25);
    }
  }

  if (inc.length === 4) {
    result.revenue_ttm = sumField(inc, 'totalRevenue');
    const ebit = sumField(inc, 'ebit');
    const ebitda = sumField(inc, 'ebitda') ?? ebit;
    const pretax = sumField(inc, 'incomeBeforeTax');
    const tax = sumField(inc, 'incomeTaxExpense');
    const interest = sumField(inc, 'interestExpense');
    result.ebitda_ttm = ebitda;
    result.depreciation_ttm = cf.length === 4
      ? (sumField(cf, 'depreciationDepletionAndAmortization') ?? sumField(inc, 'depreciationAndAmortization') ?? (ebitda !== null && ebit !== null ? Math.max(0, ebitda - ebit) : 0))
      : null;
    result.interest_expense_ttm = interest !== null ? Math.abs(interest) : null;
    const taxRate = pretax !== null && tax !== null && pretax > 0 ? clamp(tax / pretax, 0, 1) : 0;
    result.effective_tax_rate = pretax !== null && tax !== null && pretax > 0 ? taxRate : null;
    result.nopat_ttm = ebit !== null ? ebit * (1 - taxRate) : null;

    if (inc20.length >= 4) {
      let sumMargins = 0;
      let validCount = 0;
      for (const q of inc20) {
        const revQ = parseAvNumber(q.totalRevenue);
        const opQ = parseAvNumber(q.operatingIncome) ?? parseAvNumber(q.ebit);
        if (revQ !== null && revQ > 0 && opQ !== null) {
          sumMargins += clamp(opQ / revQ, -0.50, 0.75);
          validCount++;
        }
      }
      if (validCount >= 4) {
        result.avg_operating_margin_5y = sumMargins / validCount;
      }
    }

    if (bal && ebit !== null) {
      const equity = parseAvNumber(bal.totalShareholderEquity);
      const debt = parseAvNumber(bal.shortLongTermDebtTotal)
        ?? ((parseAvNumber(bal.shortTermDebt) ?? 0) + (parseAvNumber(bal.longTermDebt) ?? 0)) ?? 0;
      const cash = (parseAvNumber(bal.cashAndShortTermInvestments) ?? parseAvNumber(bal.cashAndCashEquivalentsAtCarryingValue)) ?? 0;
      const rev = result.revenue_ttm ?? 0;
      if (equity !== null) {
        const excessCash = Math.max(0, cash - 0.02 * rev);
        const invested = debt + Math.max(equity, 0) - excessCash;
        const icFloor = rev > 0 ? 0.10 * rev : 1;
        const finalIc = invested <= 0 ? icFloor : invested;
        if (finalIc > 0) result.roic = (ebit * (1 - taxRate)) / finalIc;
      }
    }
  }
  return result;
}

// True when the statements snapshot is missing, older than the latest reported quarter, or too old.
export function needsStatements(lastStatements, latestQuarter, now = Date.now()) {
  if (!lastStatements) return true;
  if (latestQuarter && lastStatements.statements_period && latestQuarter > lastStatements.statements_period) return true;
  const age = now - parseDbDate(lastStatements.fetched_at);
  return !Number.isFinite(age) || age > STATEMENTS_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

// Freshest price row ({ source, price, currency, as_of, fetched_at }); ties follow PRICE_SOURCES order.
export function pickBestPrice(rows) {
  const valid = (rows || []).filter((r) => r && PRICE_SOURCES.includes(r.source) && r.price > 0);
  if (valid.length === 0) return null;
  return [...valid].sort((a, b) => {
    if (a.as_of !== b.as_of) return a.as_of < b.as_of ? 1 : -1;
    return PRICE_SOURCES.indexOf(a.source) - PRICE_SOURCES.indexOf(b.source);
  })[0];
}

// ---------------- Quantitative Valuation Engine (ESPECIFICACION_VALUACION_DCF.md) ----------------

// CAPM WACC estimation (§5 of ESPECIFICACION_VALUACION_DCF.md): Ke = Rf + Beta * ERP; Kd = (Interest / Debt) * (1 - TaxRate).
export function estimateWacc({
  beta = null,
  market_cap = null,
  total_debt = null,
  interest_expense_ttm = null,
  effective_tax_rate = null,
  riskFreeRate = 0.041,
  equityRiskPremium = 0.047
} = {}) {
  const b = beta !== null && beta !== undefined && beta > 0 ? clamp(beta, 0.4, 2.5) : 1.0;
  const ke = riskFreeRate + b * equityRiskPremium;
  const debt = total_debt !== null && total_debt !== undefined && total_debt > 0 ? total_debt : 0;
  const mcap = market_cap !== null && market_cap !== undefined && market_cap > 0 ? market_cap : 0;
  if (debt === 0 || mcap === 0) return clamp(ke, 0.06, 0.18);
  const rawKd = interest_expense_ttm !== null && interest_expense_ttm !== undefined && interest_expense_ttm >= 0
    ? clamp(interest_expense_ttm / debt, 0.02, 0.15)
    : 0.055;
  const tax = effective_tax_rate !== null && effective_tax_rate !== undefined ? clamp(effective_tax_rate, 0, 0.4) : 0.21;
  const kd = rawKd * (1 - tax);
  const totalCap = mcap + debt;
  return clamp((mcap / totalCap) * ke + (debt / totalCap) * kd, 0.06, 0.18);
}

// Module 1: Relative Multiples Valuation (Fair Value Base, Bear and Bull Target Prices).
export function calculateMultiplesValuation(data) {
  const buyback = clamp(data.buyback_yield ?? 0, -0.5, 0.25);
  const effectiveEpsGrowth = (1 + data.organic_eps_growth) / (1 - buyback) - 1;
  const forwardEps1y = round2(data.eps_ttm * (1 + effectiveEpsGrowth));

  const fairValueBase = forwardEps1y * data.historical_pe;
  const targetPriceBear = forwardEps1y * (data.historical_pe * 0.85);
  const targetPriceBull = forwardEps1y * data.target_pe_bull;

  return {
    effective_eps_growth_pct: round2(effectiveEpsGrowth * 100),
    forward_eps_1y: forwardEps1y,
    target_price_bear: round2(targetPriceBear),
    fair_value_multiples: round2(fairValueBase),
    target_price_bull: round2(targetPriceBull)
  };
}

// Module 2: 2-Stage Discounted Cash Flow (5-Year Explicit Forecast + Exit Multiple & Gordon Terminal Value).
export function calculateDcfValuation(data, projectionYears = 5) {
  const projectedFcfs = [];
  const pvFcfs = [];

  for (let t = 1; t <= projectionYears; t++) {
    const fcfT = data.fcf_ttm * ((1 + data.fcf_growth_5y) ** t);
    const pvT = fcfT / ((1 + data.wacc) ** t);
    projectedFcfs.push(round2(fcfT));
    pvFcfs.push(pvT);
  }

  const sumPvFcf = pvFcfs.reduce((a, b) => a + b, 0);
  const fcfYearN = projectedFcfs[projectedFcfs.length - 1];

  const tvExitMultiple = fcfYearN * data.exit_fcf_multiple;
  const pvTvMultiple = tvExitMultiple / ((1 + data.wacc) ** projectionYears);

  const perpGrowth = data.perpetual_growth ?? 0.025;
  let pvTvGordon;
  if (data.wacc > perpGrowth) {
    const tvGordon = (fcfYearN * (1 + perpGrowth)) / (data.wacc - perpGrowth);
    pvTvGordon = tvGordon / ((1 + data.wacc) ** projectionYears);
  } else {
    pvTvGordon = pvTvMultiple;
  }

  const netDebt = (data.total_debt ?? 0) - (data.total_cash ?? 0);

  const evMultiple = sumPvFcf + pvTvMultiple;
  const equityMultiple = evMultiple - netDebt;
  const intrinsicPerShareMultiple = equityMultiple / data.diluted_shares;

  const evGordon = sumPvFcf + pvTvGordon;
  const equityGordon = evGordon - netDebt;
  const intrinsicPerShareGordon = equityGordon / data.diluted_shares;

  return {
    sum_pv_fcf_5y: round2(sumPvFcf),
    net_debt: round2(netDebt),
    dcf_intrinsic_exit_multiple: round2(intrinsicPerShareMultiple),
    dcf_intrinsic_gordon: round2(intrinsicPerShareGordon),
    dcf_intrinsic_blended: round2((intrinsicPerShareMultiple + intrinsicPerShareGordon) / 2)
  };
}

// Module 3: Blended Fair Value (50% Multiples + 50% DCF Exit Multiple), Margin of Safety, Buy Zone and Signal.
export function runFullValuationAnalysis(data) {
  const multRes = calculateMultiplesValuation(data);
  const dcfRes = calculateDcfValuation(data);

  const blendedFairValue = 0.5 * multRes.fair_value_multiples + 0.5 * dcfRes.dcf_intrinsic_exit_multiple;
  const upsidePct = ((blendedFairValue - data.current_price) / data.current_price) * 100;
  const marginOfSafetyPct = blendedFairValue > 0 ? ((blendedFairValue - data.current_price) / blendedFairValue) * 100 : null;

  let rating;
  if (upsidePct >= 20.0) rating = 'STRONG BUY';
  else if (upsidePct >= 12.0) rating = 'BUY';
  else if (upsidePct >= -8.0) rating = 'HOLD';
  else if (upsidePct >= -18.0) rating = 'REDUCE / TRIM';
  else rating = 'SELL';

  const buyZoneThreshold = blendedFairValue * 0.9;

  return {
    ticker: data.ticker || null,
    current_price: data.current_price,
    multiples_model: multRes,
    dcf_model: dcfRes,
    blended_fair_value: round2(blendedFairValue),
    upside_pct: round2(upsidePct),
    margin_of_safety_pct: round2(marginOfSafetyPct),
    entry_buy_zone_below: round2(buyZoneThreshold),
    signal: rating,
    inputs: {
      wacc: round2(data.wacc * 100) / 100,
      fcf_growth_5y: round2(data.fcf_growth_5y * 100) / 100,
      organic_eps_growth: round2(data.organic_eps_growth * 100) / 100,
      buyback_yield: round2((data.buyback_yield ?? 0) * 100) / 100,
      historical_pe: round2(data.historical_pe),
      target_pe_bull: round2(data.target_pe_bull),
      exit_fcf_multiple: round2(data.exit_fcf_multiple),
      perpetual_growth: data.perpetual_growth ?? 0.025
    }
  };
}

// Builds raw asset data structure consumed by runIndustryDCF and the LLM adapter.
export function buildRawAssetData(overview, statements, price, assetMetadata = {}) {
  if (!overview || !statements || !price || !(price.price > 0)) return null;
  if (overview.target_currency && price.currency !== overview.target_currency) return null;
  const shares = overview.shares_outstanding ?? statements.shares_outstanding ?? null;
  if (!(shares > 0)) return null;

  let effectiveStatements = statements;
  const finCur = statements.financial_currency ? String(statements.financial_currency).trim().toUpperCase() : null;
  const priceCur = price.currency ? String(price.currency).trim().toUpperCase() : null;
  const fxRate = assetMetadata.statement_fx_rate ?? statements.fx_rate_to_price_currency ?? null;
  if (finCur && priceCur && finCur !== priceCur && !statements.fx_rate_applied && Number(fxRate) > 0) {
    effectiveStatements = convertStatementsCurrency(statements, Number(fxRate), priceCur);
  }

  const rawAssetData = {
    ...overview,
    ...assetMetadata,
    sector: assetMetadata.sector || overview.sector || effectiveStatements.sector || null,
    industry: assetMetadata.industry || overview.industry || effectiveStatements.industry || null,
    country: assetMetadata.country || overview.country || null,
    description: assetMetadata.description || overview.description || null,
    current_price: price.price,
    shares_outstanding: shares
  };

  // Merge non-null statements values so they don't overwrite overview fields (like pe_forward, growth) with null
  for (const [k, v] of Object.entries(effectiveStatements)) {
    if (v !== null && v !== undefined) {
      rawAssetData[k] = v;
    }
  }

  return rawAssetData;
}

// Builds automated valuation from stored overview + statements + price using the 6-regime industry DCF engine.
export function buildAutoValuation(overview, statements, price, assetMetadata = {}) {
  const rawAssetData = buildRawAssetData(overview, statements, price, assetMetadata);
  if (!rawAssetData) return null;

  const val = runIndustryDCF(rawAssetData);
  if (!val || !val.dcf_applicable) return null;
  return val;
}

// Merged view of the latest overview and statements snapshots, plus price-dependent ratios and DCF valuation.
export function buildFundamentals(overview, statements, price, assetMetadata = {}) {
  if (!overview && !statements) return null;
  const o = overview || {};
  let s = statements || {};
  const finCur = s.financial_currency ? String(s.financial_currency).trim().toUpperCase() : null;
  const priceCur = price?.currency ? String(price.currency).trim().toUpperCase() : null;
  const fxRate = assetMetadata.statement_fx_rate ?? s.fx_rate_to_price_currency ?? null;
  if (statements && finCur && priceCur && finCur !== priceCur && !s.fx_rate_applied && Number(fxRate) > 0) {
    s = convertStatementsCurrency(s, Number(fxRate), priceCur);
  }
  const samePriceCurrency = price && price.price > 0 && o.target_currency && price.currency === o.target_currency;
  const hasRecs = [o.rec_strong_buy, o.rec_buy, o.rec_hold, o.rec_sell, o.rec_strong_sell].some((v) => v !== null && v !== undefined);
  const hasDebtOrCash = s.total_debt !== null && s.total_debt !== undefined || s.total_cash !== null && s.total_cash !== undefined;
  const netDebt = hasDebtOrCash ? (s.total_debt ?? 0) - (s.total_cash ?? 0) : null;
  const netDebtToEbitda = netDebt !== null && s.ebitda_ttm > 0 ? netDebt / s.ebitda_ttm : null;
  const valuation = buildAutoValuation(overview, statements ? s : null, price, assetMetadata);

  return {
    pe_trailing: o.pe_trailing ?? null,
    pe_forward: o.pe_forward ?? null,
    peg: o.peg ?? null,
    eps_ttm: o.eps_ttm ?? null,
    shares_outstanding: o.shares_outstanding ?? s.shares_outstanding ?? null,
    beta: o.beta ?? null,
    ev_to_ebitda: o.ev_to_ebitda ?? null,
    roe: o.roe ?? null,
    gross_margin: o.gross_margin ?? null,
    operating_margin: o.operating_margin ?? null,
    net_margin: o.net_margin ?? null,
    revenue_growth_yoy: o.revenue_growth_yoy ?? null,
    earnings_growth_yoy: o.earnings_growth_yoy ?? null,
    dividend_yield: o.dividend_yield ?? null,
    week_52_high: o.week_52_high ?? null,
    week_52_low: o.week_52_low ?? null,
    market_cap: o.market_cap ?? null,
    analyst_target: o.analyst_target ?? null,
    target_currency: o.target_currency ?? null,
    financial_currency: s.financial_currency ?? o.financial_currency ?? null,
    recommendations: hasRecs
      ? {
          strong_buy: o.rec_strong_buy ?? 0,
          buy: o.rec_buy ?? 0,
          hold: o.rec_hold ?? 0,
          sell: o.rec_sell ?? 0,
          strong_sell: o.rec_strong_sell ?? 0
        }
      : null,
    upside: samePriceCurrency && o.analyst_target !== null && o.analyst_target !== undefined
      ? o.analyst_target / price.price - 1
      : null,
    roic: s.roic ?? null,
    fcf_ttm: s.fcf_ttm ?? null,
    fcf_yield: ratio(s.fcf_ttm ?? null, o.market_cap ?? null),
    ebitda_ttm: s.ebitda_ttm ?? null,
    total_cash: s.total_cash ?? null,
    total_debt: s.total_debt ?? null,
    net_debt: netDebt,
    net_debt_to_ebitda: netDebtToEbitda,
    interest_expense_ttm: s.interest_expense_ttm ?? null,
    effective_tax_rate: s.effective_tax_rate ?? null,
    buyback_yield: s.buyback_yield ?? null,
    valuation,
    deterministic_dcf_base: valuation?.deterministic_dcf_base || null,
    statements_period: s.statements_period ?? null,
    overview_fetched_at: o.fetched_at ?? null,
    statements_fetched_at: s.fetched_at ?? null
  };
}

# C2 · Tarea T3: Lógica pura de fundamentales, elección de precio y motor DCF (`server/services/carteraFundamentals.js`)

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T3 cálculo de fundamentales y elección de precio`

---

## 1. Prerrequisitos
- [ ] Tarea T2 commiteada (`feat(cartera-c2): T2 tablas de precios, fundamentales y consumo de APIs`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/services/carteraFundamentals.js` | CREAR |
| `server/services/carteraFundamentals.test.js` | CREAR |

---

## 3. Instrucciones detalladas

### 3.1 Crear `server/services/carteraFundamentals.js`
Crear [`server/services/carteraFundamentals.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraFundamentals.js) con **exactamente** este contenido (implementa todas las funciones de `C2_precios_fundamentales.md` + los campos extendidos de Alpha Vantage + el motor cuantitativo completo de `ESPECIFICACION_VALUACION_DCF.md`):

```js
// Pure helpers for Cartera prices, fundamentals and DCF/Multiples valuation (no db, no network).
// Ratios (margins, ROE, ROIC, FCF yield, upside, growth rates) are fractions: 0.25 = 25 %.

export const PRICE_SOURCES = ['finnhub', 'alphavantage', 'manual'];
export const STATEMENTS_MAX_AGE_DAYS = 100;

export const OVERVIEW_COLUMNS = [
  'pe_trailing', 'pe_forward', 'peg', 'eps_ttm', 'shares_outstanding', 'beta', 'ev_to_ebitda',
  'roe', 'gross_margin', 'operating_margin', 'net_margin',
  'revenue_growth_yoy', 'earnings_growth_yoy', 'dividend_yield', 'week_52_high', 'week_52_low',
  'market_cap', 'analyst_target', 'target_currency',
  'rec_strong_buy', 'rec_buy', 'rec_hold', 'rec_sell', 'rec_strong_sell', 'latest_quarter'
];

export const STATEMENTS_COLUMNS = [
  'roic', 'fcf_ttm', 'ebitda_ttm', 'total_cash', 'total_debt',
  'interest_expense_ttm', 'effective_tax_rate', 'buyback_yield', 'statements_period'
];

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
// ROIC = EBIT_ttm * (1 - tax rate) / (debt + equity - cash).
export function statementsToMetrics(income, balance, cashFlow) {
  const inc = lastQuarters(income, 4);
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
    statements_period: inc[0]?.fiscalDateEnding || bal?.fiscalDateEnding || cf[0]?.fiscalDateEnding || null
  };

  if (cf.length === 4) {
    const ocf = sumField(cf, 'operatingCashflow');
    const capex = sumField(cf, 'capitalExpenditures');
    if (ocf !== null && capex !== null) result.fcf_ttm = ocf - Math.abs(capex);
  }

  if (bal) {
    const cash = parseAvNumber(bal.cashAndShortTermInvestments) ?? parseAvNumber(bal.cashAndCashEquivalentsAtCarryingValue);
    const debt = parseAvNumber(bal.shortLongTermDebtTotal)
      ?? ((parseAvNumber(bal.shortTermDebt) ?? 0) + (parseAvNumber(bal.longTermDebt) ?? 0) || null);
    result.total_cash = cash;
    result.total_debt = debt;

    // Annual share reduction rate (cannibalization effect) if we have 4 quarters of history.
    const oldestBal = balList.length >= 4 ? balList[balList.length - 1] : null;
    const sharesNow = parseAvNumber(bal.commonStockSharesOutstanding);
    const sharesOld = oldestBal ? parseAvNumber(oldestBal.commonStockSharesOutstanding) : null;
    if (sharesNow !== null && sharesOld !== null && sharesOld > 0) {
      result.buyback_yield = clamp((sharesOld - sharesNow) / sharesOld, -0.5, 0.25);
    }
  }

  if (inc.length === 4) {
    const ebit = sumField(inc, 'ebit');
    const ebitda = sumField(inc, 'ebitda') ?? ebit;
    const pretax = sumField(inc, 'incomeBeforeTax');
    const tax = sumField(inc, 'incomeTaxExpense');
    const interest = sumField(inc, 'interestExpense');
    result.ebitda_ttm = ebitda;
    result.interest_expense_ttm = interest !== null ? Math.abs(interest) : null;
    const taxRate = pretax !== null && tax !== null && pretax > 0 ? clamp(tax / pretax, 0, 1) : 0;
    result.effective_tax_rate = pretax !== null && tax !== null && pretax > 0 ? taxRate : null;

    if (bal && ebit !== null) {
      const equity = parseAvNumber(bal.totalShareholderEquity);
      const debt = parseAvNumber(bal.shortLongTermDebtTotal) ?? 0;
      const cash = parseAvNumber(bal.cashAndCashEquivalentsAtCarryingValue) ?? 0;
      if (equity !== null) {
        const invested = debt + equity - cash;
        if (invested > 0) result.roic = (ebit * (1 - taxRate)) / invested;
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
  const forwardEps1y = data.eps_ttm * (1 + effectiveEpsGrowth);

  const fairValueBase = forwardEps1y * data.historical_pe;
  const targetPriceBear = forwardEps1y * (data.historical_pe * 0.85);
  const targetPriceBull = forwardEps1y * data.target_pe_bull;

  return {
    effective_eps_growth_pct: round2(effectiveEpsGrowth * 100),
    forward_eps_1y: round2(forwardEps1y),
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

// Builds automated valuation from stored overview + statements + price when sufficient positive inputs exist.
export function buildAutoValuation(overview, statements, price) {
  if (!overview || !statements || !price || !(price.price > 0)) return null;
  if (overview.target_currency && price.currency !== overview.target_currency) return null;
  const eps = overview.eps_ttm;
  const shares = overview.shares_outstanding;
  const fcf = statements.fcf_ttm;
  if (!(eps > 0) || !(shares > 0) || !(fcf > 0)) return null;

  const wacc = estimateWacc({
    beta: overview.beta,
    market_cap: overview.market_cap,
    total_debt: statements.total_debt,
    interest_expense_ttm: statements.interest_expense_ttm,
    effective_tax_rate: statements.effective_tax_rate
  });
  const basePe = clamp(overview.pe_forward ?? overview.pe_trailing ?? 20, 8, 45);
  const bullPe = clamp(Math.max(overview.pe_trailing ?? basePe * 1.15, basePe * 1.15), basePe, 55);
  const rawGrowth = overview.earnings_growth_yoy ?? overview.revenue_growth_yoy ?? 0.08;
  const organicGrowth = clamp(rawGrowth, 0.02, 0.2);
  const fcfGrowth5y = clamp(overview.revenue_growth_yoy ?? organicGrowth, 0.02, 0.18);
  const currentEvFcf = overview.market_cap > 0 && fcf > 0
    ? (overview.market_cap + (statements.total_debt ?? 0) - (statements.total_cash ?? 0)) / fcf
    : basePe;
  const exitMultiple = clamp(currentEvFcf, 10, 30);

  return runFullValuationAnalysis({
    current_price: price.price,
    diluted_shares: shares,
    eps_ttm: eps,
    fcf_ttm: fcf,
    total_cash: statements.total_cash ?? 0,
    total_debt: statements.total_debt ?? 0,
    historical_pe: basePe,
    target_pe_bull: bullPe,
    organic_eps_growth: organicGrowth,
    buyback_yield: statements.buyback_yield ?? 0,
    fcf_growth_5y: fcfGrowth5y,
    wacc,
    exit_fcf_multiple: exitMultiple,
    perpetual_growth: 0.025
  });
}

// Merged view of the latest overview and statements snapshots, plus price-dependent ratios and DCF valuation.
export function buildFundamentals(overview, statements, price) {
  if (!overview && !statements) return null;
  const o = overview || {};
  const s = statements || {};
  const samePriceCurrency = price && price.price > 0 && o.target_currency && price.currency === o.target_currency;
  const hasRecs = [o.rec_strong_buy, o.rec_buy, o.rec_hold, o.rec_sell, o.rec_strong_sell].some((v) => v !== null && v !== undefined);
  const hasDebtOrCash = s.total_debt !== null && s.total_debt !== undefined || s.total_cash !== null && s.total_cash !== undefined;
  const netDebt = hasDebtOrCash ? (s.total_debt ?? 0) - (s.total_cash ?? 0) : null;
  const netDebtToEbitda = netDebt !== null && s.ebitda_ttm > 0 ? netDebt / s.ebitda_ttm : null;

  return {
    pe_trailing: o.pe_trailing ?? null,
    pe_forward: o.pe_forward ?? null,
    peg: o.peg ?? null,
    eps_ttm: o.eps_ttm ?? null,
    shares_outstanding: o.shares_outstanding ?? null,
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
    valuation: buildAutoValuation(overview, statements, price),
    statements_period: s.statements_period ?? null,
    overview_fetched_at: o.fetched_at ?? null,
    statements_fetched_at: s.fetched_at ?? null
  };
}
```

### 3.2 Crear `server/services/carteraFundamentals.test.js`
Crear [`server/services/carteraFundamentals.test.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/services/carteraFundamentals.test.js) con **exactamente** este contenido (incluye los 7 tests base de `C2` + el caso de prueba de Verisign `VRSN` de `ESPECIFICACION_VALUACION_DCF.md`):

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAvNumber,
  overviewToSnapshot,
  statementsToMetrics,
  needsStatements,
  pickBestPrice,
  buildFundamentals,
  runFullValuationAnalysis
} from './carteraFundamentals.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// Example payloads with made-up numbers (shape of Alpha Vantage responses).
const OVERVIEW = {
  Symbol: 'TEST', Currency: 'USD', PERatio: '28.0', ForwardPE: '25.5', PEGRatio: 'None',
  EPS: '4.0', SharesOutstanding: '96', Beta: '1.1', EVToEBITDA: '18.5',
  ReturnOnEquityTTM: '0.3', GrossProfitTTM: '400', RevenueTTM: '1000',
  OperatingMarginTTM: '0.25', ProfitMargin: '0.2',
  QuarterlyRevenueGrowthYOY: '0.10', QuarterlyEarningsGrowthYOY: '0.12',
  DividendYield: '0.015', '52WeekHigh': '130', '52WeekLow': '85',
  MarketCapitalization: '9600', AnalystTargetPrice: '120',
  AnalystRatingStrongBuy: '5', AnalystRatingBuy: '10', AnalystRatingHold: '3',
  AnalystRatingSell: '1', AnalystRatingStrongSell: '0', LatestQuarter: '2026-06-30',
  Sector: 'TECHNOLOGY', Industry: 'SOFTWARE', Description: 'Example company'
};
const quarter = (date, fields) => ({ fiscalDateEnding: date, ...fields });
const DATES = ['2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30'];
const INCOME = { quarterlyReports: [
  ...DATES.map((d) => quarter(d, { ebit: '100', ebitda: '125', interestExpense: '10', incomeBeforeTax: '90', incomeTaxExpense: '18' })),
  quarter('2025-06-30', { ebit: '9999', incomeBeforeTax: '1', incomeTaxExpense: '1' }) // older, ignored
] };
const BALANCE = { quarterlyReports: [
  quarter('2026-06-30', { totalShareholderEquity: '1500', shortLongTermDebtTotal: '700', cashAndCashEquivalentsAtCarryingValue: '200', commonStockSharesOutstanding: '96' }),
  quarter('2026-03-31', { commonStockSharesOutstanding: '97' }),
  quarter('2025-12-31', { commonStockSharesOutstanding: '98' }),
  quarter('2025-09-30', { commonStockSharesOutstanding: '100' })
] };
const CASH = { quarterlyReports: DATES.map((d) => quarter(d, { operatingCashflow: '150', capitalExpenditures: '30' })) };

test('parseAvNumber handles Alpha Vantage placeholders', () => {
  assert.equal(parseAvNumber('25.5'), 25.5);
  assert.equal(parseAvNumber('None'), null);
  assert.equal(parseAvNumber('-'), null);
  assert.equal(parseAvNumber(''), null);
  assert.equal(parseAvNumber(undefined), null);
});

test('overviewToSnapshot maps fields and computes gross margin', () => {
  const s = overviewToSnapshot(OVERVIEW);
  assert.equal(s.pe_trailing, 28);
  assert.equal(s.pe_forward, 25.5);
  assert.equal(s.peg, null);
  assert.equal(s.eps_ttm, 4);
  assert.equal(s.shares_outstanding, 96);
  close(s.gross_margin, 0.4);
  assert.equal(s.market_cap, 9600);
  assert.equal(s.rec_buy, 10);
  assert.equal(s.latest_quarter, '2026-06-30');
  assert.equal(s.sector, 'TECHNOLOGY');
  assert.equal(overviewToSnapshot({}), null);
});

test('statementsToMetrics computes ROIC, trailing FCF, debt/cash and buyback yield from the last 4 quarters', () => {
  const m = statementsToMetrics(INCOME, BALANCE, CASH);
  close(m.roic, 0.16);       // 400 * (1 - 0.2) / (700 + 1500 - 200)
  assert.equal(m.fcf_ttm, 480); // 4 * (150 - 30)
  assert.equal(m.ebitda_ttm, 500);
  assert.equal(m.total_debt, 700);
  assert.equal(m.total_cash, 200);
  close(m.buyback_yield, 0.04); // (100 - 96) / 100
  assert.equal(m.statements_period, '2026-06-30');
});

test('statementsToMetrics returns nulls with incomplete data', () => {
  const m = statementsToMetrics({ quarterlyReports: [] }, BALANCE, { quarterlyReports: [] });
  assert.equal(m.roic, null);
  assert.equal(m.fcf_ttm, null);
});

test('needsStatements: missing, new quarter, too old, fresh', () => {
  const now = Date.parse('2026-10-15T00:00:00Z');
  assert.equal(needsStatements(null, '2026-06-30', now), true);
  assert.equal(needsStatements({ statements_period: '2026-03-31', fetched_at: '2026-10-01 00:00:00' }, '2026-06-30', now), true);
  assert.equal(needsStatements({ statements_period: '2026-06-30', fetched_at: '2026-06-01 00:00:00' }, '2026-06-30', now), true);
  assert.equal(needsStatements({ statements_period: '2026-06-30', fetched_at: '2026-10-01 00:00:00' }, '2026-06-30', now), false);
});

test('pickBestPrice prefers the freshest quote, then the chain order', () => {
  const best = pickBestPrice([
    { source: 'manual', price: 10, currency: 'USD', as_of: '2026-10-10' },
    { source: 'finnhub', price: 11, currency: 'USD', as_of: '2026-10-14T20:00:00.000Z' }
  ]);
  assert.equal(best.source, 'finnhub');
  const tie = pickBestPrice([
    { source: 'alphavantage', price: 10, currency: 'USD', as_of: '2026-10-14' },
    { source: 'manual', price: 9, currency: 'USD', as_of: '2026-10-14' }
  ]);
  assert.equal(tie.source, 'alphavantage');
  assert.equal(pickBestPrice([]), null);
});

test('buildFundamentals merges snapshots and computes upside, FCF yield, net debt and valuation', () => {
  const overview = { ...overviewToSnapshot(OVERVIEW), fetched_at: '2026-10-14 10:00:00' };
  const statements = { ...statementsToMetrics(INCOME, BALANCE, CASH), fetched_at: '2026-10-14 10:01:00' };
  const f = buildFundamentals(overview, statements, { price: 100, currency: 'USD' });
  close(f.upside, 0.2);
  close(f.fcf_yield, 0.05);
  close(f.roic, 0.16);
  assert.equal(f.net_debt, 500);
  close(f.net_debt_to_ebitda, 1.0);
  assert.ok(f.valuation && f.valuation.blended_fair_value > 0);
  assert.deepEqual(f.recommendations, { strong_buy: 5, buy: 10, hold: 3, sell: 1, strong_sell: 0 });
  assert.equal(buildFundamentals(overview, null, { price: 100, currency: 'EUR' }).upside, null);
  assert.equal(buildFundamentals(null, null, null), null);
});

test('runFullValuationAnalysis matches Verisign (VRSN) reference case from ESPECIFICACION_VALUACION_DCF.md', () => {
  const vrsn = runFullValuationAnalysis({
    ticker: 'VRSN',
    current_price: 301.41,
    diluted_shares: 90.3,
    eps_ttm: 9.21,
    fcf_ttm: 920.0,
    total_cash: 1050.0,
    total_debt: 1800.0,
    historical_pe: 27.6,
    target_pe_bull: 32.5,
    organic_eps_growth: 0.071,
    buyback_yield: 0.035,
    fcf_growth_5y: 0.09,
    wacc: 0.078,
    exit_fcf_multiple: 24.0,
    perpetual_growth: 0.025
  });

  assert.equal(vrsn.multiples_model.forward_eps_1y, 10.22);
  assert.equal(vrsn.multiples_model.fair_value_multiples, 282.07);
  assert.equal(vrsn.multiples_model.target_price_bull, 332.15);
  assert.equal(vrsn.dcf_model.dcf_intrinsic_exit_multiple, 293.85);
  assert.equal(vrsn.blended_fair_value, 287.96);
  assert.equal(vrsn.upside_pct, -4.46);
  assert.equal(vrsn.entry_buy_zone_below, 259.16);
  assert.equal(vrsn.signal, 'HOLD');
});
```

---

## 4. Checks de verificación
```powershell
npm test
# Debe dar todo en verde con +8 tests nuevos.
```

---

## 5. Commit
```powershell
git add server/services/carteraFundamentals.js server/services/carteraFundamentals.test.js
git commit -m "feat(cartera-c2): T3 cálculo de fundamentales y elección de precio"
```

---

## 6. Hand-off Prompt para T4
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T3 ya está finalizada y commiteada con `feat(cartera-c2): T3 cálculo de fundamentales y elección de precio`.

Ahora implementá la tarea T4 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T4_clientes_quote_y_alphavantage.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T5.
```

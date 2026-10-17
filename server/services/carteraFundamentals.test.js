import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAvNumber,
  overviewToSnapshot,
  finnhubMetricsToSnapshot,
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
    // WACC derived via CAPM (§5 of ESPECIFICACION_VALUACION_DCF.md) for VRSN (~8.48%) yielding the exact $293.85 DCF reference price
    wacc: 0.08477,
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

test('finnhubMetricsToSnapshot maps metric, profile and recommendations into overview-compatible snapshot', () => {
  assert.equal(finnhubMetricsToSnapshot(null, null), null);
  assert.equal(finnhubMetricsToSnapshot({}, null), null);
  assert.equal(finnhubMetricsToSnapshot({ metric: {} }, { marketCapitalization: 0 }), null);

  const metricBody = {
    metric: {
      peTTM: 25.4,
      peNormalizedAnnual: 22.1,
      pegTTM: 1.8,
      epsTTM: 5.2,
      beta: 1.15,
      evEbitdaTTM: 16.2,
      roeTTM: 28.5,
      grossMarginTTM: 42.0,
      operatingMarginTTM: 18.5,
      netProfitMarginTTM: 14.2,
      revenueGrowthTTMYoy: 8.5,
      epsGrowthTTMYoy: 12.0,
      currentDividendYieldTTM: 1.5,
      '52WeekHigh': 180.5,
      '52WeekLow': 120.0,
      targetMedianPrice: 175.0
    }
  };

  const profile = {
    currency: 'USD',
    industry: 'Technology',
    marketCapitalization: 85000,
    shareOutstanding: 500
  };

  const recommendations = [
    { period: '2026-10-01', strongBuy: 8, buy: 12, hold: 4, sell: 1, strongSell: 0 },
    { period: '2026-09-01', strongBuy: 6, buy: 10, hold: 5, sell: 2, strongSell: 1 }
  ];

  const s = finnhubMetricsToSnapshot(metricBody, profile, recommendations);
  assert.ok(s);
  assert.equal(s.pe_trailing, 25.4);
  assert.equal(s.pe_forward, 22.1);
  assert.equal(s.peg, 1.8);
  assert.equal(s.eps_ttm, 5.2);
  assert.equal(s.shares_outstanding, 500e6);
  assert.equal(s.beta, 1.15);
  assert.equal(s.ev_to_ebitda, 16.2);
  close(s.roe, 0.285);
  close(s.gross_margin, 0.42);
  close(s.operating_margin, 0.185);
  close(s.net_margin, 0.142);
  close(s.revenue_growth_yoy, 0.085);
  close(s.earnings_growth_yoy, 0.12);
  close(s.dividend_yield, 0.015);
  assert.equal(s.week_52_high, 180.5);
  assert.equal(s.week_52_low, 120.0);
  assert.equal(s.market_cap, 85000e6);
  assert.equal(s.analyst_target, 175.0);
  assert.equal(s.target_currency, 'USD');
  assert.equal(s.rec_strong_buy, 8);
  assert.equal(s.rec_buy, 12);
  assert.equal(s.rec_hold, 4);
  assert.equal(s.rec_sell, 1);
  assert.equal(s.rec_strong_sell, 0);
  assert.equal(s.latest_quarter, null);
  assert.equal(s.sector, 'Technology');
  assert.equal(s.industry, 'Technology');
  assert.equal(s.description, null);
});

test('buildFundamentals uses statements.shares_outstanding as fallback for valuation when overview lacks it', () => {
  const overviewNoShares = { ...overviewToSnapshot(OVERVIEW), shares_outstanding: null, fetched_at: '2026-10-14 10:00:00' };
  const statements = { ...statementsToMetrics(INCOME, BALANCE, CASH), fetched_at: '2026-10-14 10:01:00' };
  const f = buildFundamentals(overviewNoShares, statements, { price: 100, currency: 'USD' });
  assert.equal(f.shares_outstanding, 96);
  assert.ok(f.valuation && f.valuation.blended_fair_value > 0);
});

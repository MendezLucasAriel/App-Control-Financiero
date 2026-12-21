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
  runFullValuationAnalysis,
  isOverviewIncomplete,
  isStatementsIncomplete,
  mergeOverviewSnapshots,
  mergeStatementsSnapshots,
  convertStatementsCurrency,
  buildRawAssetData
} from './carteraFundamentals.js';
import { resolveYahooSymbol } from './marketData/yahooFinance.js';
import { parseSecFactsToMetrics } from './marketData/secEdgar.js';
import {
  classifyValuationRegime,
  runReverseDCF,
  evaluateInvestmentLenses,
  runIndustryDCF
} from './valuation/dcfEngine.js';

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

test('resolveYahooSymbol resuelve bolsas internacionales y códigos IBKR', () => {
  assert.equal(resolveYahooSymbol({ ticker: 'VWRA', exchange: 'LSE' }), 'VWRA.L');
  assert.equal(resolveYahooSymbol({ ticker: 'CSPX', exchange: 'IBIS' }), 'CSPX.DE');
  assert.equal(resolveYahooSymbol({ ticker: 'IWDA', exchange: 'AEB' }), 'IWDA.AS');
  assert.equal(resolveYahooSymbol({ ticker: 'NESN', exchange: 'SWX' }), 'NESN.SW');
  assert.equal(resolveYahooSymbol({ ticker: 'MC', exchange: 'SBF' }), 'MC.PA');
  assert.equal(resolveYahooSymbol({ ticker: 'RACE', exchange: 'BVME' }), 'RACE.MI');
  assert.equal(resolveYahooSymbol({ ticker: 'SHOP', exchange: 'TSX' }), 'SHOP.TO');
  assert.equal(resolveYahooSymbol({ ticker: 'GGAL', exchange: 'BCBA' }), 'GGAL.BA');
  assert.equal(resolveYahooSymbol({ ticker: 'AAPL', asset_class: 'cedear' }), 'AAPL.BA');
  assert.equal(resolveYahooSymbol({ ticker: 'AAPL', exchange: 'NASDAQ' }), 'AAPL');
  assert.equal(resolveYahooSymbol({ ticker: 'BTC', asset_class: 'crypto' }), 'BTC-USD');
  assert.equal(resolveYahooSymbol({ ticker: 'ETHUSDT', exchange: 'BINANCE' }), 'ETH-USD');
});

test('isOverviewIncomplete detecta snapshots sin múltiplos o con campos vacíos', () => {
  assert.equal(isOverviewIncomplete(null), true);
  assert.equal(isOverviewIncomplete({}), true);
  // Falta pe_forward y ev_to_ebitda
  assert.equal(isOverviewIncomplete({
    market_cap: 1000, pe_trailing: 15, pe_forward: null, ev_to_ebitda: null
  }), true);
  // Completo
  assert.equal(isOverviewIncomplete({
    market_cap: 1000, pe_trailing: 15, pe_forward: 12, ev_to_ebitda: 10,
    roe: 0.20, operating_margin: 0.15, revenue_growth_yoy: 0.10, beta: 1.1, analyst_target: 150
  }), false);
});

test('isStatementsIncomplete verifica las variables esenciales del DCF', () => {
  assert.equal(isStatementsIncomplete(null), true);
  assert.equal(isStatementsIncomplete({ revenue_ttm: 500, fcf_ttm: null }), true);
  assert.equal(isStatementsIncomplete({
    revenue_ttm: 1000, nopat_ttm: 200, fcf_ttm: 180, ebitda_ttm: 250,
    total_debt: 300, total_cash: 150, book_value_total: 800, roic: 0.18
  }), false);
});

test('mergeOverviewSnapshots aplica COALESCE campo a campo sin pisar números válidos', () => {
  const primary = { pe_trailing: 20, pe_forward: null, beta: 1.2, market_cap: null };
  const secondary = { pe_trailing: 22, pe_forward: 18, beta: null, market_cap: 50000 };
  const prev = { pe_trailing: 19, market_cap: 48000 };

  const merged = mergeOverviewSnapshots(primary, secondary, null, prev);
  assert.equal(merged.pe_trailing, 20); // Conserva el primario
  assert.equal(merged.pe_forward, 18);  // Llena desde el secundario
  assert.equal(merged.beta, 1.2);       // Conserva el primario
  assert.equal(merged.market_cap, 50000);// Llena desde el secundario
});

test('mergeStatementsSnapshots respeta precedencia SEC EDGAR sobre Yahoo Finance', () => {
  const sec = { revenue_ttm: 100000, fcf_ttm: 25000, sbc_ttm: 3000, roic: 0.22, ebitda_ttm: null };
  const yahoo = { revenue_ttm: 99000, fcf_ttm: 24000, sbc_ttm: 0, roic: 0.20, ebitda_ttm: 35000 };

  const merged = mergeStatementsSnapshots(sec, yahoo, null, null, null);
  assert.equal(merged.revenue_ttm, 100000); // Prioridad SEC
  assert.equal(merged.fcf_ttm, 25000);      // Prioridad SEC
  assert.equal(merged.sbc_ttm, 3000);       // Prioridad SEC
  assert.equal(merged.roic, 0.22);          // Prioridad SEC
  assert.equal(merged.ebitda_ttm, 35000);   // Fallback completado por Yahoo
});

test('parseSecFactsToMetrics desacumula XBRL mock y extrae métricas de 16 columnas', () => {
  const mockFacts = {
    facts: {
      'us-gaap': {
        Revenues: {
          units: {
            USD: [
              { end: '2026-06-30', val: 25000, form: '10-Q', filed: '2026-07-20' },
              { end: '2026-03-31', val: 24000, form: '10-Q', filed: '2026-04-20' },
              { end: '2025-12-31', val: 26000, form: '10-K', filed: '2026-01-25' },
              { end: '2025-09-30', val: 23000, form: '10-Q', filed: '2025-10-20' }
            ]
          }
        },
        OperatingIncomeLoss: {
          units: {
            USD: [
              { end: '2026-06-30', val: 5000, form: '10-Q', filed: '2026-07-20' },
              { end: '2026-03-31', val: 4800, form: '10-Q', filed: '2026-04-20' },
              { end: '2025-12-31', val: 5200, form: '10-K', filed: '2026-01-25' },
              { end: '2025-09-30', val: 4600, form: '10-Q', filed: '2025-10-20' }
            ]
          }
        },
        NetCashProvidedByUsedInOperatingActivities: {
          units: {
            USD: [
              { end: '2026-06-30', val: 6000, form: '10-Q' },
              { end: '2026-03-31', val: 5800, form: '10-Q' },
              { end: '2025-12-31', val: 6200, form: '10-K' },
              { end: '2025-09-30', val: 5500, form: '10-Q' }
            ]
          }
        },
        PaymentsToAcquirePropertyPlantAndEquipment: {
          units: {
            USD: [
              { end: '2026-06-30', val: 1000, form: '10-Q' },
              { end: '2026-03-31', val: 900, form: '10-Q' },
              { end: '2025-12-31', val: 1100, form: '10-K' },
              { end: '2025-09-30', val: 950, form: '10-Q' }
            ]
          }
        },
        ShareBasedCompensation: {
          units: {
            USD: [
              { end: '2026-06-30', val: 200, form: '10-Q' },
              { end: '2026-03-31', val: 200, form: '10-Q' },
              { end: '2025-12-31', val: 200, form: '10-K' },
              { end: '2025-09-30', val: 200, form: '10-Q' }
            ]
          }
        },
        StockholdersEquity: {
          units: {
            USD: [
              { end: '2026-06-30', val: 40000, filed: '2026-07-20' }
            ]
          }
        },
        CashAndCashEquivalentsAtCarryingValue: {
          units: {
            USD: [
              { end: '2026-06-30', val: 12000, filed: '2026-07-20' }
            ]
          }
        },
        LongTermDebtNoncurrent: {
          units: {
            USD: [
              { end: '2026-06-30', val: 15000, filed: '2026-07-20' }
            ]
          }
        },
        CommonStockSharesOutstanding: {
          units: {
            shares: [
              { end: '2026-06-30', val: 1000 },
              { end: '2026-03-31', val: 1010 },
              { end: '2025-12-31', val: 1020 },
              { end: '2025-09-30', val: 1030 },
              { end: '2025-06-30', val: 1050 }
            ]
          }
        }
      }
    }
  };

  const metrics = parseSecFactsToMetrics(mockFacts);
  assert.ok(metrics !== null);
  assert.equal(metrics.revenue_ttm, 98000);
  assert.equal(metrics.operating_cashflow_ttm, 23500);
  assert.equal(metrics.fcf_ttm, 23500 - 3950);
  assert.equal(metrics.sbc_ttm, 800);
  assert.equal(metrics.total_cash, 12000);
  assert.equal(metrics.total_debt, 15000);
  assert.equal(metrics.book_value_total, 40000);
  assert.equal(metrics.shares_outstanding, 1000);
  assert.ok(metrics.buyback_yield > 0);
  assert.ok(metrics.roic > 0);
});

test('classifyValuationRegime classifies 6 regimes, non-DCF assets, and REITs accurately', () => {
  // 1. Financial (JPM)
  const jpm = classifyValuationRegime({ ticker: 'JPM', sector: 'Financials', industry: 'Banks - Diversified' });
  assert.equal(jpm.regime, 'FINANCIAL_FINTECH');
  assert.equal(jpm.sub_mode, 'EXCESS_RETURN');
  assert.equal(jpm.dcfApplicable, true);

  // 2. CapEx Growth Tech (GOOGL with CapEx supercycle)
  const googl = classifyValuationRegime({
    ticker: 'GOOGL',
    sector: 'Communication Services',
    industry: 'Interactive Media & Services',
    operating_cashflow_ttm: 100000,
    fcf_ttm: 60000,
    depreciation_ttm: 15000,
    revenue_ttm: 300000
  });
  assert.equal(googl.regime, 'CAPEX_GROWTH_TECH');
  assert.equal(googl.sub_mode, 'NORMALIZED_GROWTH_CAPEX_DCF');
  assert.equal(googl.dcfApplicable, true);

  // 3. Capital Light Compounder (MSFT)
  const msft = classifyValuationRegime({
    ticker: 'MSFT',
    sector: 'Information Technology',
    industry: 'Software - Infrastructure',
    operating_cashflow_ttm: 100000,
    fcf_ttm: 75000,
    depreciation_ttm: 20000,
    revenue_ttm: 240000
  });
  assert.equal(msft.regime, 'CAPITAL_LIGHT_COMPOUNDER');
  assert.equal(msft.sub_mode, 'SBC_ADJUSTED_DCF');
  assert.equal(msft.dcfApplicable, true);

  // 4. Cyclical Hardware / Semiconductors (NVDA)
  const nvda = classifyValuationRegime({ ticker: 'NVDA', sector: 'Information Technology', industry: 'Semiconductors' });
  assert.equal(nvda.regime, 'CYCLICAL_HARDWARE');
  assert.equal(nvda.sub_mode, 'FULL_CYCLE_MARGIN_DCF');
  assert.equal(nvda.dcfApplicable, true);

  // 5. Defensive Dividend / Consumer Staples (KO)
  const ko = classifyValuationRegime({ ticker: 'KO', sector: 'Consumer Staples', industry: 'Beverages - Non-Alcoholic' });
  assert.equal(ko.regime, 'DEFENSIVE_DIVIDEND');
  assert.equal(ko.sub_mode, 'GORDON_AND_TSY_DCF');
  assert.equal(ko.dcfApplicable, true);

  // 6. Non-DCF / ETF (SPY) and Crypto (BTC)
  const spy = classifyValuationRegime({ ticker: 'SPY', asset_class: 'etf' });
  assert.equal(spy.regime, 'REIT_OR_NON_DCF');
  assert.equal(spy.sub_mode, 'NON_CORPORATE_ASSET');
  assert.equal(spy.dcfApplicable, false);

  const btc = classifyValuationRegime({ ticker: 'BTC', asset_class: 'crypto' });
  assert.equal(btc.regime, 'REIT_OR_NON_DCF');
  assert.equal(btc.sub_mode, 'NON_CORPORATE_ASSET');
  assert.equal(btc.dcfApplicable, false);

  // 7. REIT Inmobiliario (O)
  const realtyIncome = classifyValuationRegime({ ticker: 'O', sector: 'Real Estate', industry: 'REIT - Retail' });
  assert.equal(realtyIncome.regime, 'REIT_OR_NON_DCF');
  assert.equal(realtyIncome.sub_mode, 'REIT_FFO');
  assert.equal(realtyIncome.dcfApplicable, true);
});

test('classifyValuationRegime handles quantitative overrides for MELI (float) and Visa (payment network)', () => {
  // MELI override: E-commerce with Mercado Pago fintech float distorts OCF/FCF
  const meli = classifyValuationRegime({
    ticker: 'MELI',
    sector: 'Consumer Discretionary',
    industry: 'Broadline Retail',
    description: 'Mercado Libre with Mercado Pago digital payments wallet and credit portfolio',
    nopat_ttm: 1200,
    operating_cashflow_ttm: 2500,
    ebitda_ttm: 1500,
    fcf_ttm: 2200,
    market_cap: 80000
  });
  assert.equal(meli.regime, 'FINANCIAL_FINTECH');
  assert.equal(meli.sub_mode, 'HYBRID_FINTECH_EXCESS_RETURN');
  assert.equal(meli.dcfApplicable, true);

  // Visa override: Data processing payment network with high operating margin and ROIC
  const visa = classifyValuationRegime({
    ticker: 'V',
    sector: 'Financials',
    industry: 'Data Processing & Outsourced Services',
    operating_margin: 0.65,
    roic: 0.35,
    nopat_ttm: 10000,
    operating_cashflow_ttm: 11000
  });
  assert.equal(visa.regime, 'CAPITAL_LIGHT_COMPOUNDER');
  assert.equal(visa.sub_mode, 'SBC_ADJUSTED_DCF');
  assert.equal(visa.dcfApplicable, true);
});

test('runReverseDCF computes implied growth, expectations gap, implied CAP years, and PVGO decomposition', () => {
  const result = runReverseDCF({
    currentPrice: 200,
    fcfBase0: 10,
    effectiveShares: 1,
    netDebt: 0,
    wacc: 0.09,
    gn: 0.025,
    expectedGrowth5y: 0.12,
    cleanRoic: 0.25
  });

  assert.ok(result.implied_growth_rate_pct !== null);
  assert.ok(result.implied_growth_rate_pct > 0 && result.implied_growth_rate_pct < 20);
  assert.ok(result.expectations_gap_pct !== null);
  assert.equal(result.expectations_gap_pct, Math.round((0.12 * 100 - result.implied_growth_rate_pct) * 100) / 100);
  assert.ok(result.implied_cap_years >= 1 && result.implied_cap_years <= 25);
  assert.ok(result.steady_state_value_per_share > 0);
  assert.ok(result.pvgo_pct_of_price > 0 && result.pvgo_pct_of_price < 100);
});

test('evaluateInvestmentLenses classifies Compounder QARP vs Deep Value with quality-adapted signal thresholds', () => {
  // Compounder QARP: Wide moat franchise with positive expectations gap triggers STRONG BUY even with moderate upside
  const qarp = evaluateInvestmentLenses({
    isWideMoat: true,
    cleanRoic: 0.28,
    g5y: 0.12,
    peObs: 30,
    dividendYield: 0.005,
    buybackYield: 0.025,
    betaEff: 0.95,
    netDebtToEbitda: 0.5,
    operatingMargin: 0.30,
    upsidePct: 5.0,
    expectationsGapPct: 4.0
  });
  assert.equal(qarp.primary_lens, 'COMPOUNDER_QARP');
  assert.ok(qarp.matched_lenses.includes('COMPOUNDER_QARP'));
  assert.equal(qarp.signal, 'STRONG BUY');

  // Deep Value: Lower ROIC / cyclical business requires higher margin of safety (+28% for STRONG BUY, +18% for BUY)
  const deepVal = evaluateInvestmentLenses({
    isWideMoat: false,
    cleanRoic: 0.10,
    g5y: 0.04,
    peObs: 10,
    dividendYield: 0.02,
    buybackYield: 0.01,
    betaEff: 1.2,
    netDebtToEbitda: 2.5,
    operatingMargin: 0.08,
    upsidePct: 20.0,
    expectationsGapPct: -2.0
  });
  assert.equal(deepVal.primary_lens, 'DEEP_VALUE');
  assert.equal(deepVal.signal, 'BUY');
});

test('runIndustryDCF handles Edge Case A (CapEx spike) and Edge Case C (negative equity by buybacks)', () => {
  // Edge Case A: CapEx spike where fcf_ttm <= 0 but nopat_ttm > 0
  const capexSpike = runIndustryDCF({
    ticker: 'SPIKE',
    asset_class: 'stock',
    sector: 'Technology',
    industry: 'Software - Application',
    current_price: 50,
    shares_outstanding: 100,
    fcf_ttm: -100,
    nopat_ttm: 500,
    ebitda_ttm: 600,
    revenue_ttm: 2000,
    total_debt: 200,
    total_cash: 300,
    market_cap: 5000,
    roic: 0.15
  });
  assert.ok(capexSpike !== null);
  assert.equal(capexSpike.dcf_applicable, true);
  assert.ok(capexSpike.blended_fair_value > 0);

  // Edge Case C: Negative book value due to continuous share buybacks (e.g. MCD, HLT, PM)
  const buybacks = runIndustryDCF({
    ticker: 'BUYBACK',
    asset_class: 'stock',
    sector: 'Consumer Discretionary',
    industry: 'Restaurants',
    current_price: 100,
    shares_outstanding: 50,
    book_value_total: -2000,
    fcf_ttm: 400,
    nopat_ttm: 450,
    ebitda_ttm: 550,
    revenue_ttm: 2500,
    total_debt: 1000,
    total_cash: 200,
    market_cap: 5000,
    buyback_yield: 0.03
  });
  assert.ok(buybacks !== null);
  assert.equal(buybacks.dcf_applicable, true);
  assert.ok(buybacks.blended_fair_value > 0);
  assert.equal(buybacks.deterministic_dcf_base.assumptions_used.negative_equity_by_buybacks, true);
});

test('runIndustryDCF supports Pasada 3 stress testing via customAssumptions', () => {
  const asset = {
    ticker: 'STRESS',
    asset_class: 'stock',
    sector: 'Technology',
    industry: 'Software - Infrastructure',
    current_price: 150,
    shares_outstanding: 100,
    eps_ttm: 5.0,
    fcf_ttm: 600,
    revenue_ttm: 2500,
    operating_cashflow_ttm: 750,
    depreciation_ttm: 100,
    ebitda_ttm: 800,
    nopat_ttm: 650,
    total_debt: 500,
    total_cash: 1200,
    operating_margin: 0.28,
    market_cap: 15000,
    roic: 0.22,
    beta: 1.05
  };

  const base = runIndustryDCF(asset);
  const stressed = runIndustryDCF(asset, {
    apply_stress_test: true,
    suggested_growth_rate_5y_pct: 5.0,
    suggested_wacc_penalty_bps: 150
  });

  assert.ok(base.blended_fair_value > 0);
  assert.ok(stressed.blended_fair_value > 0);
  assert.ok(stressed.blended_fair_value < base.blended_fair_value);
  assert.equal(stressed.deterministic_dcf_base.assumptions_used.growth_rate_5y_pct, 5.0);
  assert.ok(
    stressed.deterministic_dcf_base.assumptions_used.wacc_pct >
    base.deterministic_dcf_base.assumptions_used.wacc_pct
  );
});

test('buildFundamentals includes deterministic_dcf_base with reverse_dcf and lenses in valuation', () => {
  const overview = { ...overviewToSnapshot(OVERVIEW), fetched_at: '2026-10-14 10:00:00' };
  const statements = { ...statementsToMetrics(INCOME, BALANCE, CASH), fetched_at: '2026-10-14 10:01:00' };
  const metadata = { ticker: 'TEST', asset_class: 'stock', sector: 'Technology', industry: 'Software' };
  const f = buildFundamentals(overview, statements, { price: 100, currency: 'USD' }, metadata);

  assert.ok(f.valuation !== null);
  assert.ok(f.valuation.blended_fair_value > 0);
  assert.ok(f.deterministic_dcf_base !== null);
  assert.equal(f.deterministic_dcf_base.industry_model_used, 'CAPITAL_LIGHT_COMPOUNDER:SBC_ADJUSTED_DCF');
  assert.ok(f.deterministic_dcf_base.reverse_dcf !== null);
  assert.ok(f.deterministic_dcf_base.reverse_dcf.implied_growth_rate_pct !== null);
  assert.ok(f.deterministic_dcf_base.lenses !== null);
  assert.ok(f.deterministic_dcf_base.lenses.primary_lens !== null);
});

test('convertStatementsCurrency scales monetary fields and leaves ratios untouched', () => {
  const st = {
    financial_currency: 'TWD',
    revenue_ttm: 32000,
    fcf_ttm: 6400,
    ebitda_ttm: 16000,
    total_cash: 9600,
    total_debt: 3200,
    roic: 0.25,
    effective_tax_rate: 0.18,
    shares_outstanding: 100
  };
  const conv = convertStatementsCurrency(st, 1 / 32, 'USD');
  close(conv.revenue_ttm, 1000);
  close(conv.fcf_ttm, 200);
  close(conv.ebitda_ttm, 500);
  close(conv.total_cash, 300);
  close(conv.total_debt, 100);
  assert.equal(conv.roic, 0.25);
  assert.equal(conv.effective_tax_rate, 0.18);
  assert.equal(conv.shares_outstanding, 100);
  assert.equal(conv.financial_currency, 'TWD');
  assert.equal(conv.converted_currency, 'USD');
});

test('buildFundamentals normalizes ADR statements reported in TWD to USD for DCF valuation', () => {
  const overview = {
    ...overviewToSnapshot(OVERVIEW),
    target_currency: 'USD',
    financial_currency: 'TWD',
    fetched_at: '2026-10-14 10:00:00'
  };
  // Statements inflated 32x as if reported in TWD instead of USD
  const baseSt = statementsToMetrics(INCOME, BALANCE, CASH);
  const twdStatements = {
    ...baseSt,
    financial_currency: 'TWD',
    revenue_ttm: 1000 * 32,
    nopat_ttm: 320 * 32,
    fcf_ttm: baseSt.fcf_ttm * 32,
    ebitda_ttm: baseSt.ebitda_ttm * 32,
    operating_cashflow_ttm: baseSt.operating_cashflow_ttm * 32,
    total_debt: baseSt.total_debt * 32,
    total_cash: baseSt.total_cash * 32,
    book_value_total: baseSt.book_value_total * 32,
    fetched_at: '2026-10-14 10:01:00'
  };

  const price = { price: 100, currency: 'USD' };
  const f = buildFundamentals(overview, twdStatements, price, {
    ticker: 'TSM',
    asset_class: 'stock',
    sector: 'Technology',
    industry: 'Semiconductors',
    statement_fx_rate: 1 / 32
  });

  close(f.fcf_ttm, baseSt.fcf_ttm);
  close(f.fcf_yield, 0.05);
  close(f.net_debt, 500);
  assert.equal(f.financial_currency, 'TWD');
  assert.ok(f.valuation && f.valuation.blended_fair_value > 0 && f.valuation.blended_fair_value < 500);

  const raw = buildRawAssetData(overview, twdStatements, price, { statement_fx_rate: 1 / 32 });
  close(raw.fcf_ttm, baseSt.fcf_ttm);
});

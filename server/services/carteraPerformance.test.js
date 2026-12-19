import test from 'node:test';
import assert from 'node:assert/strict';
import { db, initDatabase } from '../db.js';
import { getMarketDb, upsertMarketPriceHistory, getMarketPriceHistory, getLatestHistoryMeta } from '../marketDb.js';
import {
  buildDailyPerformanceSeries,
  computeDrawdowns,
  downsamplePerformanceSeries,
  generateDailyDates,
  syncPerformanceHistory,
  PERFORMANCE_BENCHMARKS
} from './carteraPerformance.js';

initDatabase();

const close = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('buildDailyPerformanceSeries: TWR diario encadenado no se distorsiona con depósitos externos', () => {
  // Day 1 (2026-01-01): Deposit $1,000 -> buy 10 AAPL @ $100 (V1 = $1,000, CF1 = $1,000)
  // Day 2 (2026-01-02): AAPL closes @ $110 -> V2 = $1,100, CF2 = 0 -> r2 = +10%, TWR = +10%
  // Day 3 (2026-01-03): Deposit $1,000 -> V3 = $2,100, CF3 = $1,000 -> r3 = (2100-1000)/1100 - 1 = 0%, TWR = +10%
  // Day 4 (2026-01-04): AAPL closes @ $121 (still holding 10 AAPL + $1,000 cash -> V4 = $2,210, CF4 = 0)
  //   r4 = 2210 / 2100 - 1 = +5.238095% -> TWR = (1.10 * 2210/2100 - 1) * 100 = +15.7619%
  const priceHistory = new Map([
    ['AAPL', [
      { date: '2026-01-01', close: 100, currency: 'USD' },
      { date: '2026-01-02', close: 110, currency: 'USD' },
      { date: '2026-01-03', close: 110, currency: 'USD' },
      { date: '2026-01-04', close: 121, currency: 'USD' }
    ]]
  ]);

  const bench = [
    { date: '2026-01-01', close: 5000 },
    { date: '2026-01-02', close: 5050 },
    { date: '2026-01-03', close: 5050 },
    { date: '2026-01-04', close: 5250 }
  ];

  const res = buildDailyPerformanceSeries({
    trades: [
      {
        id: 1,
        listing_id: 10,
        account_id: 1,
        trade_type: 'buy',
        quantity: '10',
        price: 100,
        fee: 0,
        date: '2026-01-01',
        currency: 'USD',
        ticker: 'AAPL',
        yahoo_symbol: 'AAPL'
      }
    ],
    brokerMovements: [
      { id: 1, account_id: 1, currency: 'USD', amount: 1000, kind: 'opening', date: '2026-01-01' },
      { id: 2, account_id: 1, currency: 'USD', amount: -1000, kind: 'trade', date: '2026-01-01' },
      {
        id: 3,
        account_id: 1,
        currency: 'USD',
        amount: 1000,
        kind: 'transfer_in',
        counterpart_account_id: 99,
        counterpart_account_type: 'bank',
        date: '2026-01-03'
      }
    ],
    brokerAccountIds: [1],
    priceHistoryBySymbol: priceHistory,
    benchmarkPoints: bench,
    base: 'USD',
    range: 'Todo',
    granularity: 'daily',
    today: '2026-01-04'
  });

  assert.equal(res.series.length, 4);
  assert.equal(res.series[0].value, 1000);
  assert.equal(res.series[0].twr_pct, 0);

  assert.equal(res.series[1].value, 1100);
  close(res.series[1].twr_pct, 10.0);

  // Deposit of $1,000 on Day 3 increases Value to $2,100 but keeps TWR flat at +10.0%
  assert.equal(res.series[2].value, 2100);
  close(res.series[2].twr_pct, 10.0);

  assert.equal(res.series[3].value, 2210);
  assert.equal(res.series[3].pnl_value, 210);
  const expectedTwr4 = ((1.10 * (2210 / 2100)) - 1) * 100;
  close(res.series[3].twr_pct, expectedTwr4);
  close(res.metrics.twr_pct, expectedTwr4);

  // Benchmark: 5000 -> 5250 = +5.0%
  close(res.metrics.benchmark_pct, 5.0);
  close(res.metrics.excess_pct, expectedTwr4 - 5.0);
  assert.equal(res.coverage.coverage_pct, 100);
  assert.deepEqual(res.coverage.fallback_tickers, []);
});

test('buildDailyPerformanceSeries: compras sin depósito previo (fondeo parcial) no inflan TWR y breakeven es 0%', () => {
  // Reproduces real-world IBKR case: tiny $50 opening balance, then $4,000 buy with NO deposit movement
  // Price stays at $100 on buy day -> TWR must stay 0% and pnl_value = $0 (breakeven)
  // Next day price rises 10% to $110 -> TWR = +10%, pnl_value = +$400
  const priceHistory = new Map([
    ['NVDA', [
      { date: '2026-06-01', close: 100, currency: 'USD' },
      { date: '2026-06-02', close: 100, currency: 'USD' },
      { date: '2026-06-03', close: 110, currency: 'USD' }
    ]]
  ]);

  const res = buildDailyPerformanceSeries({
    trades: [
      {
        id: 1,
        listing_id: 10,
        account_id: 1,
        trade_type: 'buy',
        quantity: '40',
        price: 100,
        fee: 0,
        date: '2026-06-02',
        currency: 'USD',
        ticker: 'NVDA',
        yahoo_symbol: 'NVDA'
      }
    ],
    brokerMovements: [
      { id: 1, account_id: 1, currency: 'USD', amount: 50, kind: 'opening', date: '2026-06-01' }
      // Note: no -$4000 movement or deposit for the IBKR buy
    ],
    brokerAccountIds: [1],
    priceHistoryBySymbol: priceHistory,
    base: 'USD',
    range: 'Todo',
    granularity: 'daily',
    today: '2026-06-03'
  });

  // Day 1: $50 cash, 0% TWR, $0 PnL
  close(res.series[0].twr_pct, 0);
  assert.equal(res.series[0].pnl_value, 0);

  // Day 2: +$4,000 buy at $100 -> Valor jumps to $4,050, but TWR MUST stay 0% and PnL = $0
  assert.equal(res.series[1].value, 4050);
  close(res.series[1].twr_pct, 0);
  assert.equal(res.series[1].pnl_value, 0);

  // Day 3: NVDA rises to $110 -> +$400 gain on $4,050 total (4000 NVDA + 50 cash) = +9.8765%
  assert.equal(res.series[2].value, 4450);
  assert.equal(res.series[2].pnl_value, 400);
  close(res.series[2].twr_pct, (400 / 4050) * 100);
});

test('buildDailyPerformanceSeries: inflow grande sobre saldo inicial chico usa denominador start-of-day (sin caída -27%)', () => {
  // Reproduces exact bug from screenshot:
  // Day 1: $55.41 cash. Day 2: buy $500 of stock whose valuation is $485 (-$15, -3% on $500).
  // Correct return on Day 2 = -15 / (55.41 + 500) = -2.70%, NOT -15 / 55.41 = -27.07%!
  const priceHistory = new Map([
    ['AAPL', [
      { date: '2026-06-07', close: 100, currency: 'USD' },
      { date: '2026-06-08', close: 97, currency: 'USD' }
    ]]
  ]);

  const res = buildDailyPerformanceSeries({
    trades: [
      {
        id: 1,
        listing_id: 10,
        account_id: 1,
        trade_type: 'buy',
        quantity: '5',
        price: 100,
        fee: 0,
        date: '2026-06-08',
        currency: 'USD',
        ticker: 'AAPL',
        yahoo_symbol: 'AAPL'
      }
    ],
    brokerMovements: [
      { id: 1, account_id: 1, currency: 'USD', amount: 55.41, kind: 'opening', date: '2026-06-07' }
    ],
    brokerAccountIds: [1],
    priceHistoryBySymbol: priceHistory,
    base: 'USD',
    range: 'Todo',
    granularity: 'daily',
    today: '2026-06-08'
  });

  const expected = (-15 / (55.41 + 500)) * 100; // -2.7007%
  close(res.metrics.twr_pct, expected, 0.01);
  assert.equal(res.series[1].pnl_value, -15);
});

test('buildDailyPerformanceSeries: modo sin flujos externos usa posiciones y fallback transparente', () => {
  // No broker deposits recorded; user bought 2 MSFT @ $100 on Day 1, and 2 more @ $120 on Day 3
  // Also holds a manual asset MANUAL1 with no Yahoo history (triggers fallback_tickers & coverage < 100%)
  const priceHistory = new Map([
    ['MSFT', [
      { date: '2026-02-01', close: 100, currency: 'USD' },
      { date: '2026-02-02', close: 120, currency: 'USD' },
      { date: '2026-02-03', close: 120, currency: 'USD' }
    ]]
  ]);

  const latestPrices = new Map([
    [20, { price: 50, currency: 'USD', as_of: '2026-02-03' }]
  ]);

  const res = buildDailyPerformanceSeries({
    trades: [
      { id: 1, listing_id: 10, account_id: 1, trade_type: 'buy', quantity: '2', price: 100, fee: 0, date: '2026-02-01', currency: 'USD', ticker: 'MSFT', yahoo_symbol: 'MSFT' },
      { id: 2, listing_id: 10, account_id: 1, trade_type: 'buy', quantity: '2', price: 120, fee: 0, date: '2026-02-03', currency: 'USD', ticker: 'MSFT', yahoo_symbol: 'MSFT' },
      { id: 3, listing_id: 20, account_id: 1, trade_type: 'buy', quantity: '1', price: 50, fee: 0, date: '2026-02-02', currency: 'USD', ticker: 'MANUAL1', yahoo_symbol: 'MANUAL1' }
    ],
    brokerMovements: [],
    brokerAccountIds: [1],
    priceHistoryBySymbol: priceHistory,
    latestPricesByListing: latestPrices,
    base: 'USD',
    range: 'Todo',
    granularity: 'daily',
    today: '2026-02-03'
  });

  assert.equal(res.coverage.has_external_flows, false);
  assert.ok(res.coverage.fallback_tickers.includes('MANUAL1'));
  assert.ok(res.coverage.coverage_pct < 100);
  // Day 1: 2*100 = 200; Day 2: 2*120 + 50 = 290 (CF=50 -> start-of-day r2 = 290 / (200+50) - 1 = +16%)
  // Day 3: 4*120 + 50 = 530 (CF=240 -> r3 = 530 / (290+240) - 1 = 0%) -> TWR stays +16%
  assert.equal(res.series[2].value, 530);
  close(res.metrics.twr_pct, 16.0);
});

test('downsamplePerformanceSeries: Auto cambia a Semanal solo en Todo > 400 días y preserva último punto real', () => {
  const dates = generateDailyDates('2024-01-01', '2025-06-15'); // > 500 days
  const dailyPoints = dates.map((d, i) => ({
    date: d,
    value: 1000 + i,
    twr_pct: Number(((i / 10)).toFixed(4)),
    benchmark_pct: Number(((i / 20)).toFixed(4))
  }));

  const autoTodo = downsamplePerformanceSeries(dailyPoints, 'auto', 'Todo');
  assert.equal(autoTodo.effective_granularity, 'weekly');
  assert.ok(autoTodo.points.length < dailyPoints.length);
  assert.equal(autoTodo.points[0].date, dailyPoints[0].date);
  assert.equal(autoTodo.points[autoTodo.points.length - 1].date, '2025-06-15');
  assert.equal(autoTodo.points[autoTodo.points.length - 1].twr_pct, dailyPoints[dailyPoints.length - 1].twr_pct);

  const auto1a = downsamplePerformanceSeries(dailyPoints.slice(-365), 'auto', '1a');
  assert.equal(auto1a.effective_granularity, 'daily');
  assert.equal(auto1a.points.length, 365);

  const monthly = downsamplePerformanceSeries(dailyPoints, 'monthly', 'Todo');
  assert.equal(monthly.effective_granularity, 'monthly');
  assert.ok(monthly.points.length <= 20);
  assert.equal(monthly.points[monthly.points.length - 1].date, '2025-06-15');
});

test('market_price_history y syncPerformanceHistory: aislado en market_fundamentals.db e incremental (0 llamadas si ya está al día)', async () => {
  const mdb = getMarketDb();
  const sym = `ZZPERF${Date.now()}`;
  const benchSym = '^GDAXI';

  // Clean up test symbol if any
  mdb.prepare('DELETE FROM market_price_history WHERE symbol = ?').run(sym);

  // Test direct upsert & read in marketDb
  const saved = upsertMarketPriceHistory(sym, [
    { date: '2026-03-01', close: 100, currency: 'USD' },
    { date: '2026-03-02', close: 105.5, currency: 'USD' }
  ], 'yahoo');
  assert.equal(saved, 2);

  const histMap = getMarketPriceHistory([sym]);
  assert.equal(histMap.get(sym).length, 2);
  assert.equal(histMap.get(sym)[1].close, 105.5);

  const meta = getLatestHistoryMeta(sym);
  assert.equal(meta.max_date, '2026-03-02');

  // Verify incremental sync with mocked fetchHistoryFn (only public benchmark symbol)
  const calls = [];
  const fakeFetch = async (symbol, period1, period2) => {
    calls.push({ symbol, period1, period2 });
    return {
      symbol,
      currency: 'EUR',
      points: [
        { date: '2026-03-09', close: 18100, currency: 'EUR' },
        { date: '2026-03-10', close: 18250, currency: 'EUR' }
      ]
    };
  };

  // Clear benchmark history first so first sync fetches it
  mdb.prepare('DELETE FROM market_price_history WHERE symbol = ?').run(benchSym);

  const first = await syncPerformanceHistory({
    benchmarkId: 'DAX',
    today: '2026-03-10',
    fetchHistoryFn: fakeFetch
  });
  assert.ok(calls.some((c) => c.symbol === benchSym), 'Debe consultar el símbolo público del benchmark');
  assert.ok(first.points_saved >= 2);

  // Second run on same day: 0 network calls!
  const callsBefore = calls.length;
  const second = await syncPerformanceHistory({
    benchmarkId: 'DAX',
    today: '2026-03-10',
    fetchHistoryFn: fakeFetch
  });
  assert.equal(calls.length, callsBefore, 'No debe hacer llamadas de red cuando ya está al día');
  assert.ok(second.skipped_symbols.includes(benchSym));

  // Verify market_price_history does NOT exist in finanzas.db
  const tableInFinanzas = db.prepare(`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'market_price_history'
  `).get();
  assert.equal(tableInFinanzas, undefined, 'market_price_history debe vivir solo en market_fundamentals.db');

  // Verify all 9 benchmark IDs are present
  const benchIds = PERFORMANCE_BENCHMARKS.map((b) => b.id);
  for (const expected of ['NONE', 'SP500', 'NASDAQ', 'RUSSELL', 'VWRA', 'BTC', 'DAX', 'N225', 'HSI']) {
    assert.ok(benchIds.includes(expected), `Falta benchmark ${expected}`);
  }

  // Cleanup
  mdb.prepare('DELETE FROM market_price_history WHERE symbol IN (?, ?)').run(sym, benchSym);
});

test('computeDrawdowns: episodios recuperados y en curso, orden por severidad, umbral y benchmark_dd_pct positivo/negativo', () => {
  const daily = [
    { date: '2026-01-01', dd_pct: 0, bench_dd_pct: 0, peak_date: '2026-01-01', days_since_peak: 0, benchmark_close: 100 },
    // Episode 1: small -1.5% dip (filtered out when minThresholdPct = 2)
    { date: '2026-01-02', dd_pct: -1.5, bench_dd_pct: -1, peak_date: '2026-01-01', days_since_peak: 1, benchmark_close: 99 },
    { date: '2026-01-03', dd_pct: 0, bench_dd_pct: 0, peak_date: '2026-01-03', days_since_peak: 0, benchmark_close: 100 },
    // Episode 2: -10% drop while benchmark RISES +4% (positive benchmark_dd_pct!) -> recovers on Jan 07
    { date: '2026-01-04', dd_pct: -5, bench_dd_pct: 0, peak_date: '2026-01-03', days_since_peak: 1, benchmark_close: 102 },
    { date: '2026-01-05', dd_pct: -10, bench_dd_pct: 0, peak_date: '2026-01-03', days_since_peak: 2, benchmark_close: 104 },
    { date: '2026-01-06', dd_pct: -3, bench_dd_pct: -0.9615, peak_date: '2026-01-03', days_since_peak: 3, benchmark_close: 103 },
    { date: '2026-01-07', dd_pct: 0, bench_dd_pct: 0, peak_date: '2026-01-07', days_since_peak: 0, benchmark_close: 105 },
    // Episode 3: ongoing -15% drop while benchmark drops -4.7619% (105 -> 100)
    { date: '2026-01-08', dd_pct: -8, bench_dd_pct: -2.8571, peak_date: '2026-01-07', days_since_peak: 1, benchmark_close: 102 },
    { date: '2026-01-09', dd_pct: -15, bench_dd_pct: -4.7619, peak_date: '2026-01-07', days_since_peak: 2, benchmark_close: 100 },
    { date: '2026-01-12', dd_pct: -12, bench_dd_pct: -3.8095, peak_date: '2026-01-07', days_since_peak: 5, benchmark_close: 101 }
  ];

  const res = computeDrawdowns(daily, { minThresholdPct: 2 });
  assert.equal(res.episodes.length, 2, 'Episodio de -1.5% debe quedar filtrado con umbral 2%');
  assert.equal(res.kpis.episode_count, 2);

  // Worst first: Episode 3 (-15%, ongoing) then Episode 2 (-10%, recovered)
  const [ep1, ep2] = res.episodes;
  assert.equal(ep1.status, 'ongoing');
  assert.equal(ep1.peak_date, '2026-01-07');
  assert.equal(ep1.trough_date, '2026-01-09');
  assert.equal(ep1.recovery_date, null);
  assert.equal(ep1.max_dd_pct, -15);
  close(ep1.benchmark_dd_pct, ((100 / 105) - 1) * 100, 0.01);
  assert.equal(ep1.days_to_trough, 2);
  assert.equal(ep1.days_underwater, 5);

  assert.equal(ep2.status, 'recovered');
  assert.equal(ep2.peak_date, '2026-01-03');
  assert.equal(ep2.trough_date, '2026-01-05');
  assert.equal(ep2.recovery_date, '2026-01-07');
  assert.equal(ep2.max_dd_pct, -10);
  close(ep2.benchmark_dd_pct, 4.0, 0.01); // Benchmark rose +4% while portfolio fell -10%
  assert.equal(ep2.days_to_trough, 2);
  assert.equal(ep2.days_underwater, 4);

  // KPIs
  assert.equal(res.kpis.current_dd_pct, -12);
  assert.equal(res.kpis.current_days_since_peak, 5);
  assert.equal(res.kpis.current_peak_date, '2026-01-07');
  assert.equal(res.kpis.max_dd_pct, -15);
  assert.equal(res.kpis.max_dd_date, '2026-01-09');
  close(res.kpis.bench_max_dd_pct, -4.7619, 0.01);
  assert.equal(res.kpis.longest_underwater_days, 5);
  assert.equal(res.kpis.longest_underwater_status, 'ongoing');
  assert.equal(res.kpis.pct_days_underwater, 70); // 7 of 10 days underwater
  assert.equal(res.kpis.avg_recovery_days, 4); // Only ep2 recovered (4 days)
});

test('buildDailyPerformanceSeries: retiros externos no generan drawdown falso, peak_mode window vs all_time y downsampling preserva pisos', () => {
  // Timeline:
  // 2026-01-01: Buy 10 AAPL @ $100 with $1,500 opening cash ($1,000 AAPL + $500 cash = $1,500)
  // 2026-01-10: AAPL rises to $150 -> Portfolio = $2,000 (ATH peak, cum_index = 1.3333)
  // 2026-01-15: User withdraws $400 cash -> Value drops from $2,000 to $1,600, AAPL still $150 -> dd_pct MUST stay 0%!
  // 2026-02-01: AAPL falls to $120 -> Portfolio = $1,200 + $100 = $1,300 (underwater vs Jan 10 ATH)
  // 2026-02-15: AAPL at $120 (within 1s window: 2026-02-08..2026-02-15)
  const priceHistory = new Map([
    ['AAPL', [
      { date: '2026-01-01', close: 100, currency: 'USD' },
      { date: '2026-01-10', close: 150, currency: 'USD' },
      { date: '2026-01-15', close: 150, currency: 'USD' },
      { date: '2026-02-01', close: 120, currency: 'USD' },
      { date: '2026-02-15', close: 120, currency: 'USD' }
    ]]
  ]);
  const bench = [
    { date: '2026-01-01', close: 5000 },
    { date: '2026-01-10', close: 5500 },
    { date: '2026-02-01', close: 5200 },
    { date: '2026-02-15', close: 5300 }
  ];

  const baseArgs = {
    trades: [
      { id: 1, listing_id: 10, account_id: 1, trade_type: 'buy', quantity: '10', price: 100, fee: 0, date: '2026-01-01', currency: 'USD', ticker: 'AAPL', yahoo_symbol: 'AAPL' }
    ],
    brokerMovements: [
      { id: 1, account_id: 1, currency: 'USD', amount: 1500, kind: 'opening', date: '2026-01-01' },
      { id: 2, account_id: 1, currency: 'USD', amount: -1000, kind: 'trade', date: '2026-01-01' },
      { id: 3, account_id: 1, currency: 'USD', amount: -400, kind: 'transfer_out', counterpart_account_id: 99, counterpart_account_type: 'bank', date: '2026-01-15' }
    ],
    brokerAccountIds: [1],
    priceHistoryBySymbol: priceHistory,
    benchmarkPoints: bench,
    base: 'USD',
    granularity: 'daily',
    today: '2026-02-15'
  };

  // 1. Full window: withdrawal on Jan 15 must NOT create a drawdown!
  const full = buildDailyPerformanceSeries({ ...baseArgs, range: 'Todo', peakMode: 'window' });
  const jan15 = full.series.find((p) => p.date === '2026-01-15');
  assert.equal(jan15.value, 1600);
  assert.equal(jan15.dd_pct, 0, 'Retiro externo de cash no debe generar drawdown falso');

  // 2. Short range '1s' (Feb 08..Feb 15) where price is flat at $120:
  // - peak_mode='window': dd_pct stays 0%
  // - peak_mode='all_time': still underwater vs Jan 10 peak!
  const win1s = buildDailyPerformanceSeries({ ...baseArgs, range: '1s', peakMode: 'window' });
  assert.equal(win1s.drawdown.peak_mode, 'window');
  assert.equal(win1s.drawdown.kpis.current_dd_pct, 0);

  const ath1s = buildDailyPerformanceSeries({ ...baseArgs, range: '1s', peakMode: 'all_time' });
  assert.equal(ath1s.drawdown.peak_mode, 'all_time');
  assert.ok(ath1s.drawdown.kpis.current_dd_pct < -15, `Expected deep underwater in all_time, got ${ath1s.drawdown.kpis.current_dd_pct}`);
  assert.equal(ath1s.drawdown.episodes.length, 1);
  assert.equal(ath1s.drawdown.episodes[0].peak_date, '2026-01-10'); // Jan 10 ATH before window
  assert.equal(ath1s.drawdown.episodes[0].status, 'ongoing');

  // 3. Downsampling floor preservation (weekly & monthly) + auto > 400 days on '2a'
  const dates = generateDailyDates('2024-01-01', '2025-06-15');
  const synth = dates.map((d, i) => ({
    date: d,
    value: 1000,
    twr_pct: 0,
    benchmark_pct: 0,
    dd_pct: d === '2024-06-05' ? -22.5 : -2.0, // Mid-week trough!
    bench_dd_pct: d === '2024-06-05' ? -11.2 : -1.0
  }));
  const auto2a = downsamplePerformanceSeries(synth, 'auto', '2a');
  assert.equal(auto2a.effective_granularity, 'weekly', 'Auto debe pasar a weekly en 2a cuando > 400 días');
  const minSampledDd = Math.min(...auto2a.points.map((p) => p.dd_pct));
  const minSampledBenchDd = Math.min(...auto2a.points.map((p) => p.bench_dd_pct));
  assert.equal(minSampledDd, -22.5, 'Downsampling weekly debe preservar el piso exacto dd_pct');
  assert.equal(minSampledBenchDd, -11.2, 'Downsampling weekly debe preservar el piso exacto bench_dd_pct');
});

test('syncPerformanceHistory (E10): backfill incremental hacia atras segun range y activos custom/watchlist sin trades', async () => {
  const mdb = getMarketDb();
  const benchSym = '^N225';
  const watchTicker = `E10WL${Date.now().toString().slice(-4)}`;

  // Create an unheld catalog asset with a primary listing (no trades)
  const assetInfo = db.prepare(`
    INSERT INTO cartera_assets (name, asset_class) VALUES (?, 'stock')
  `).run(`Watchlist Asset ${watchTicker}`);
  const assetId = Number(assetInfo.lastInsertRowid);
  const listingInfo = db.prepare(`
    INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, is_primary)
    VALUES (?, ?, 'NASDAQ', 'USD', 1)
  `).run(assetId, watchTicker);
  const listingId = Number(listingInfo.lastInsertRowid);

  try {
    mdb.prepare('DELETE FROM market_price_history WHERE symbol IN (?, ?)').run(benchSym, watchTicker);

    // Seed recent-only history for benchmark (only 2026-01-01..2026-03-10)
    upsertMarketPriceHistory(benchSym, [
      { date: '2026-01-05', close: 38000, currency: 'JPY' },
      { date: '2026-03-10', close: 39000, currency: 'JPY' }
    ], 'yahoo');

    const calls = [];
    const fakeFetch = async (symbol, period1, period2) => {
      calls.push({ symbol, period1, period2 });
      return {
        symbol,
        currency: 'USD',
        points: [
          { date: period1, close: 100, currency: 'USD' },
          { date: period2 <= '2026-03-10' ? period2 : '2026-03-10', close: 110, currency: 'USD' }
        ]
      };
    };

    const res = await syncPerformanceHistory({
      benchmarkId: 'N225',
      range: '3a',
      assetIds: [assetId],
      today: '2026-03-10',
      fetchHistoryFn: fakeFetch
    });

    // 1. Benchmark should ONLY backfill backwards up to min_date - 1 ('2026-01-04'), NOT re-fetch recent delta
    const benchCall = calls.find((c) => c.symbol === benchSym);
    assert.ok(benchCall, 'Debe hacer backfill hacia atrás del benchmark para rango 3a');
    assert.equal(benchCall.period2, '2026-01-04', 'Backfill debe terminar exactamente en min_date - 1');
    assert.ok(benchCall.period1 <= '2023-02-01', `period1 debe cubrir 3a + margen, recibido ${benchCall.period1}`);

    // 2. Unheld watchlist/custom asset must also be fetched in full for the 3a window
    const watchCall = calls.find((c) => c.symbol === watchTicker);
    assert.ok(watchCall, 'Debe sincronizar también activos custom/watchlist sin trades');
    assert.ok(watchCall.period1 <= '2023-02-01');
    assert.ok(res.points_saved >= 4);
  } finally {
    db.prepare('DELETE FROM cartera_listings WHERE id = ?').run(listingId);
    db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    mdb.prepare('DELETE FROM market_price_history WHERE symbol IN (?, ?)').run(benchSym, watchTicker);
  }
});

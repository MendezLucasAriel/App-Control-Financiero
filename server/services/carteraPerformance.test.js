import test from 'node:test';
import assert from 'node:assert/strict';
import { db, initDatabase } from '../db.js';
import { getMarketDb, upsertMarketPriceHistory, getMarketPriceHistory, getLatestHistoryMeta } from '../marketDb.js';
import {
  buildDailyPerformanceSeries,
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

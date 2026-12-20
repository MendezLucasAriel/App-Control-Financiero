import test from 'node:test';
import assert from 'node:assert/strict';
import { initDatabase } from '../db.js';
import { getMarketDb, upsertMarketPriceHistory, getLatestHistoryMeta } from '../marketDb.js';
import {
  CORRELATION_WINDOWS,
  recommendedFrequencyForWindow,
  isMonthlyAllowed,
  resolveCorrelationFrequency,
  minObsForFrequency,
  computeObservedReturns,
  computePairwisePearson,
  buildWeightedBlockSeries,
  computeCorrelationMatrix,
  syncCorrelationHistory
} from './carteraCorrelations.js';
import { addDaysIso } from './carteraPerformance.js';

initDatabase();

function makeWeekdaySeries(startDate, count, startPrice, stepFn) {
  const pts = [];
  let cur = startDate;
  let price = startPrice;
  while (pts.length < count) {
    const [y, m, d] = cur.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow !== 0 && dow !== 6) {
      price = stepFn(pts.length, price);
      pts.push({ date: cur, close: Number(price.toFixed(6)), currency: 'USD' });
    }
    cur = addDaysIso(cur, 1);
  }
  return pts;
}

test('E9-B1: frecuencias recomendadas, bloqueo mensual < 1a y mínimos de observaciones', () => {
  assert.equal(CORRELATION_WINDOWS.length, 10);
  assert.equal(recommendedFrequencyForWindow('3m'), 'daily');
  for (const w of ['6m', 'YTD', '1a', '2a', '3a']) {
    assert.equal(recommendedFrequencyForWindow(w), 'weekly');
  }
  for (const w of ['5a', '7a', '10a', 'DTD']) {
    assert.equal(recommendedFrequencyForWindow(w), 'monthly');
  }

  // Monthly disabled in < 1a windows
  assert.equal(isMonthlyAllowed('3m'), false);
  assert.equal(isMonthlyAllowed('6m'), false);
  assert.equal(isMonthlyAllowed('YTD'), false);
  assert.equal(isMonthlyAllowed('1a'), true);
  assert.equal(isMonthlyAllowed('5a'), true);

  assert.equal(resolveCorrelationFrequency('monthly', '3m'), 'daily');
  assert.equal(resolveCorrelationFrequency('monthly', '6m'), 'weekly');
  assert.equal(resolveCorrelationFrequency('monthly', 'YTD'), 'weekly');
  assert.equal(resolveCorrelationFrequency('monthly', '1a'), 'monthly');
  assert.equal(resolveCorrelationFrequency('auto', '5a'), 'monthly');

  assert.equal(minObsForFrequency('daily'), 15);
  assert.equal(minObsForFrequency('weekly'), 10);
  assert.equal(minObsForFrequency('monthly'), 10);
});

test('E9-B1: computeObservedReturns sin forward-fill (diario, semanal ISO y mensual)', () => {
  // 25 weekdays starting 2026-01-05
  const pts = makeWeekdaySeries('2026-01-05', 25, 100, (idx, prev) => (idx === 0 ? 100 : prev * (idx % 2 === 0 ? 1.02 : 0.99)));

  const daily = computeObservedReturns(pts, 'daily', '2026-01-05', '2026-02-28');
  // 25 real points -> 24 consecutive real returns, ZERO weekend entries
  assert.equal(daily.size, 24);
  for (const d of daily.keys()) {
    const [y, m, day] = d.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    assert.notEqual(dow, 0);
    assert.notEqual(dow, 6);
  }

  // Weekly ISO returns: 25 weekdays = 5 ISO weeks -> 4 weekly returns
  const weekly = computeObservedReturns(pts, 'weekly', '2026-01-05', '2026-02-28');
  assert.equal(weekly.size, 4);
  for (const k of weekly.keys()) {
    assert.match(k, /^\d{4}-W\d{2}$/);
  }

  // Monthly returns across 13 months -> 12 monthly returns
  const monthlyPts = [];
  for (let m = 0; m < 13; m++) {
    const dt = new Date(Date.UTC(2025, m, 25));
    const iso = dt.toISOString().slice(0, 10);
    monthlyPts.push({ date: iso, close: 100 + m * 5 });
  }
  const monthly = computeObservedReturns(monthlyPts, 'monthly', '2025-01-01', '2026-02-01');
  assert.equal(monthly.size, 12);
  for (const k of monthly.keys()) {
    assert.match(k, /^\d{4}-\d{2}$/);
  }
});

test('E9-B1: computePairwisePearson exactitud (+1, -1, varianza cero y mínimo de obs)', () => {
  const mapA = new Map();
  const mapPos = new Map();
  const mapNeg = new Map();
  const mapFlat = new Map();

  for (let i = 1; i <= 20; i++) {
    const key = `2026-W${String(i).padStart(2, '0')}`;
    const r = ((i % 5) - 2) * 0.015 + 0.002;
    mapA.set(key, r);
    mapPos.set(key, r * 2);
    mapNeg.set(key, -r * 1.5);
    mapFlat.set(key, 0.01);
  }

  const pos = computePairwisePearson(mapA, mapPos, 10);
  assert.equal(pos.n, 20);
  assert.equal(pos.r, 1);

  const neg = computePairwisePearson(mapA, mapNeg, 10);
  assert.equal(neg.n, 20);
  assert.equal(neg.r, -1);

  // Zero variance -> null
  const flat = computePairwisePearson(mapA, mapFlat, 10);
  assert.equal(flat.n, 20);
  assert.equal(flat.r, null);

  // Insufficient observations (< 15 for daily) -> null
  const smallA = new Map([...mapA.entries()].slice(0, 14));
  const smallB = new Map([...mapPos.entries()].slice(0, 14));
  const insuff = computePairwisePearson(smallA, smallB, 15);
  assert.equal(insuff.n, 14);
  assert.equal(insuff.r, null);
});

test('E9-B1: computeCorrelationMatrix sin tope de 10 (12 activos + benchmark) y Top 3 excluye benchmark', () => {
  const entities = [];
  const returnsById = new Map();

  for (let idx = 0; idx < 12; idx++) {
    const id = `asset:${idx + 1}`;
    entities.push({
      id,
      asset_id: idx + 1,
      label: `A${idx + 1}`,
      full_name: `Asset ${idx + 1}`,
      subtitle: 'Equity',
      weight_pct: 8,
      is_benchmark: false,
      symbol: `A${idx + 1}`,
      obs_count: 15
    });
    const m = new Map();
    for (let w = 1; w <= 15; w++) {
      const key = `2026-W${String(w).padStart(2, '0')}`;
      const base = Math.sin(w * 0.7);
      // Make A1 and A2 nearly identical, A3 inverse of A1, others varied
      let val = Math.sin(w * 0.7 + idx * 0.6);
      if (idx === 0) val = base;
      if (idx === 1) val = base * 1.01 + 0.0001 * w;
      if (idx === 2) val = -base;
      m.set(key, val * 0.02);
    }
    returnsById.set(id, m);
  }

  // Add benchmark identical to A1 to verify it is excluded from top_correlated / top_diversifiers
  entities.push({
    id: 'benchmark:SP500',
    label: 'S&P 500',
    full_name: 'S&P 500 (^GSPC)',
    subtitle: 'Benchmark',
    weight_pct: null,
    is_benchmark: true,
    symbol: '^GSPC',
    obs_count: 15
  });
  returnsById.set('benchmark:SP500', new Map(returnsById.get('asset:1')));

  const res = computeCorrelationMatrix({
    entities,
    returnsById,
    mode: 'assets',
    window: '6m',
    from: '2026-01-01',
    to: '2026-06-30',
    frequency: 'weekly',
    recommendedFrequency: 'weekly',
    monthlyAllowed: false,
    missingHistory: []
  });

  // No cap of 10: all 12 assets + 1 benchmark = 13x13
  assert.equal(res.entities.length, 13);
  assert.equal(res.matrix.length, 13);
  assert.equal(res.matrix[0].length, 13);
  assert.equal(res.matrix[0][0].r, 1);

  assert.equal(res.top_correlated.length, 3);
  assert.equal(res.top_diversifiers.length, 3);

  // Benchmark must NEVER appear in top_correlated or top_diversifiers
  for (const pair of [...res.top_correlated, ...res.top_diversifiers]) {
    assert.notEqual(pair.a_id, 'benchmark:SP500');
    assert.notEqual(pair.b_id, 'benchmark:SP500');
  }
  assert.equal(res.top_correlated[0].a_label, 'A1');
  assert.equal(res.top_correlated[0].b_label, 'A2');
  assert.ok(res.top_diversifiers[0].r <= -0.99);
});

test('E9-B1: buildWeightedBlockSeries respeta retornos reales en días hábiles sin fines de semana', () => {
  const historyMap = new Map();
  const pts = makeWeekdaySeries('2026-01-05', 20, 100, (idx, prev) => (idx === 0 ? 100 : prev * (1 + ((idx % 3) - 1) * 0.01)));
  // Inject a Saturday close (e.g. crypto 24/7) that must be ignored in block series
  const withWeekend = [...pts, { date: '2026-01-10', close: 150, currency: 'USD' }];
  historyMap.set('TESTBLK', withWeekend);

  const blockSeries = buildWeightedBlockSeries(
    [{ symbol: 'TESTBLK', weightVal: 1000 }],
    historyMap,
    '2026-01-05',
    '2026-02-28'
  );
  assert.equal(blockSeries.length, 20);
  assert.ok(!blockSeries.some((p) => p.date === '2026-01-10'));

  const retAsset = computeObservedReturns(pts, 'daily', '2026-01-05', '2026-02-28');
  const retBlock = computeObservedReturns(blockSeries, 'daily', '2026-01-05', '2026-02-28');
  const corr = computePairwisePearson(retAsset, retBlock, 15);
  assert.equal(corr.r, 1);
});

test('E9-B1: getLatestHistoryMeta devuelve min_date y syncCorrelationHistory hace backfill solo del tramo faltante', async () => {
  const sym = 'E9B1TEST';
  const mdb = getMarketDb();
  try {
    mdb.prepare('DELETE FROM market_price_history WHERE symbol = ?').run(sym);

    // Seed only recent 2026-06-01 .. 2026-12-01
    upsertMarketPriceHistory(sym, [
      { date: '2026-06-01', close: 100, currency: 'USD' },
      { date: '2026-12-01', close: 115, currency: 'USD' }
    ], 'yahoo');

    const meta = getLatestHistoryMeta(sym);
    assert.equal(meta.min_date, '2026-06-01');
    assert.equal(meta.max_date, '2026-12-01');
    assert.ok(meta.last_fetched_at);

    // Insert a temporary asset + listing for sym to pass assetIds
    const { db } = await import('../db.js');
    const aInfo = db.prepare(`
      INSERT INTO cartera_assets (name, asset_class)
      VALUES ('E9 Backfill Test', 'stock')
    `).run();
    const assetId = Number(aInfo.lastInsertRowid);
    db.prepare(`
      INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, provider_symbol, is_primary)
      VALUES (?, ?, 'NASDAQ', 'USD', ?, 1)
    `).run(assetId, sym, sym);

    const calls = [];
    const mockFetch = async (symbol, period1, period2) => {
      calls.push({ symbol, period1, period2 });
      return {
        symbol,
        points: [
          { date: period1, close: 80, currency: 'USD' },
          { date: period2, close: 99, currency: 'USD' }
        ]
      };
    };

    try {
      // Request window '2a' with today = '2026-12-02' -> from = '2024-12-02', neededFrom = '2024-10-18'
      // Existing min_date is '2026-06-01' > '2024-12-16', so backfill MUST request ONLY ['2024-10-18' .. '2026-05-31']
      const syncRes = await syncCorrelationHistory({
        assetIds: [assetId],
        window: '2a',
        benchmarkId: 'NONE',
        today: '2026-12-02',
        fetchHistoryFn: mockFetch
      });

      assert.equal(calls.length, 1);
      assert.equal(calls[0].symbol, sym);
      assert.equal(calls[0].period1, '2024-10-18');
      assert.equal(calls[0].period2, '2026-05-31');
      assert.equal(syncRes.points_saved, 2);

      // Verify min_date updated to '2024-10-18'
      const updatedMeta = getLatestHistoryMeta(sym);
      assert.equal(updatedMeta.min_date, '2024-10-18');
      assert.equal(updatedMeta.max_date, '2026-12-01');

      // Second sync for same window -> 0 external calls (skipped)
      const calls2 = [];
      const syncRes2 = await syncCorrelationHistory({
        assetIds: [assetId],
        window: '2a',
        benchmarkId: 'NONE',
        today: '2026-12-02',
        fetchHistoryFn: async (s, p1, p2) => {
          calls2.push({ s, p1, p2 });
          return { symbol: s, points: [] };
        }
      });
      assert.equal(calls2.length, 0);
      assert.ok(syncRes2.skipped_symbols.includes(sym));
    } finally {
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
  } finally {
    mdb.prepare('DELETE FROM market_price_history WHERE symbol = ?').run(sym);
  }
});

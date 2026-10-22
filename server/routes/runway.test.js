import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import runwayRouter from './runway.js';

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/runway', runwayRouter);

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/runway`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /api/runway?mode=ars: returns 200 with default structure and 24 months projection', async () => {
  const res = await fetch(`${baseUrl}?mode=ars`);
  assert.equal(res.status, 200);

  const body = await res.json();
  assert.equal(body.success, true);
  assert.ok(body.data);

  const { mode, liquid_capital, runway_months, status, monthly_commitments } = body.data;

  assert.equal(mode, 'ars');
  assert.ok(typeof liquid_capital.ars === 'number');
  assert.ok(typeof liquid_capital.usd === 'number');
  assert.ok(typeof liquid_capital.usdt === 'number');
  assert.ok(typeof liquid_capital.ccl_rate === 'number');
  assert.equal(liquid_capital.total_effective, liquid_capital.ars);

  assert.ok(typeof runway_months === 'number');
  assert.ok(['danger', 'warning', 'healthy'].includes(status));
  assert.ok(Array.isArray(monthly_commitments));
  assert.equal(monthly_commitments.length, 24);

  const firstMonth = monthly_commitments[0];
  assert.ok(typeof firstMonth.month === 'string');
  assert.match(firstMonth.month, /^\d{4}-\d{2}$/);
  assert.ok(typeof firstMonth.fixed_expenses === 'number');
  assert.ok(typeof firstMonth.installments === 'number');
  assert.ok(typeof firstMonth.total === 'number');
  assert.ok(typeof firstMonth.remaining_liquidity === 'number');
});

test('GET /api/runway?mode=consolidated: consolidates foreign currencies into total_effective', async () => {
  const res = await fetch(`${baseUrl}?mode=consolidated`);
  assert.equal(res.status, 200);

  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.data.mode, 'consolidated');

  const { liquid_capital } = body.data;
  assert.ok(typeof liquid_capital.total_effective === 'number');
  assert.ok(liquid_capital.ccl_rate > 0);
});

test('GET /api/runway works when a manual CCL rate is in fx_rates (avoids object-to-primitive bug)', async () => {
  db.prepare(`
    INSERT INTO fx_rates (date, rate_type, ars_per_usd, source)
    VALUES ('2026-10-21', 'ccl', 1600, 'manual')
  `).run();

  const res = await fetch(`${baseUrl}?mode=consolidated`);
  assert.equal(res.status, 200);

  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.data.liquid_capital.ccl_rate, 1600);
});

test('GET /api/runway with custom horizon months_ahead and start_month', async () => {
  const res = await fetch(`${baseUrl}?mode=ars&months_ahead=6&start_month=2027-01`);
  assert.equal(res.status, 200);

  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.data.monthly_commitments.length, 6);
  assert.equal(body.data.monthly_commitments[0].month, '2027-01');
  assert.equal(body.data.monthly_commitments[5].month, '2027-06');
});

test('GET /api/runway handles clamping of months_ahead', async () => {
  // Test lower bound clamp (< 1 defaults to 24)
  const resLow = await fetch(`${baseUrl}?months_ahead=0`);
  const bodyLow = await resLow.json();
  assert.equal(bodyLow.data.monthly_commitments.length, 24);

  // Test upper bound clamp (> 60 clamped to 60)
  const resHigh = await fetch(`${baseUrl}?months_ahead=100`);
  const bodyHigh = await resHigh.json();
  assert.equal(bodyHigh.data.monthly_commitments.length, 60);
});

test('GET /api/runway edge cases: invalid start_month falls back to current month and validates structure', async () => {
  const res = await fetch(`${baseUrl}?start_month=invalid-date&months_ahead=3`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.data.monthly_commitments.length, 3);
  assert.match(body.data.monthly_commitments[0].month, /^\d{4}-\d{2}$/);

  // Validate commitments structure
  for (const m of body.data.monthly_commitments) {
    assert.ok(typeof m.fixed_expenses === 'number');
    assert.ok(typeof m.installments === 'number');
    assert.ok(typeof m.total === 'number');
    assert.equal(m.total, m.fixed_expenses + m.installments);
    assert.ok(typeof m.remaining_liquidity === 'number');
  }
});

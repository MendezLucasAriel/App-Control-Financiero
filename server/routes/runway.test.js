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

test('GET /api/runway excludes paid fixed expenses from monthly commitments and counts them in paid_fixed_expenses', async () => {
  const feRes = db.prepare(`
    INSERT INTO fixed_expenses (name, currency, is_active)
    VALUES ('Gimnasio Test Runway', 'ARS', 1)
  `).run();
  const feId = Number(feRes.lastInsertRowid);

  db.prepare(`
    INSERT INTO fixed_expense_versions (fixed_expense_id, amount, currency, effective_from)
    VALUES (?, 15000, 'ARS', '2028-01')
  `).run(feId);

  try {
    // 1. Without payment: pending should be 15000
    const res1 = await fetch(`${baseUrl}?mode=ars&start_month=2028-05&months_ahead=1`);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.data.monthly_commitments[0].fixed_expenses, 15000);
    assert.equal(body1.data.monthly_commitments[0].paid_fixed_expenses, 0);
    assert.equal(body1.data.monthly_commitments[0].total, 15000);

    // 2. Mark as paid in fixed_expense_payments
    db.prepare(`
      INSERT INTO fixed_expense_payments (fixed_expense_id, month, status)
      VALUES (?, '2028-05', 'paid')
    `).run(feId);

    // 3. With payment: pending should drop to 0, paid_fixed_expenses should be 15000
    const res2 = await fetch(`${baseUrl}?mode=ars&start_month=2028-05&months_ahead=1`);
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.data.monthly_commitments[0].fixed_expenses, 0);
    assert.equal(body2.data.monthly_commitments[0].paid_fixed_expenses, 15000);
    assert.equal(body2.data.monthly_commitments[0].total, 0);
  } finally {
    db.prepare('DELETE FROM fixed_expense_payments WHERE fixed_expense_id = ?').run(feId);
    db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(feId);
    db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(feId);
  }
});

test('GET /api/runway excludes paid installments from monthly commitments and counts them in paid_installments', async () => {
  const instRes = db.prepare(`
    INSERT INTO installments (description, total_amount, installment_amount, total_installments, start_month, end_month, is_active)
    VALUES ('Notebook Test Runway', 60000, 20000, 3, '2028-05', '2028-07', 1)
  `).run();
  const instId = Number(instRes.lastInsertRowid);

  try {
    // 1. Without payment: pending should be 20000
    const res1 = await fetch(`${baseUrl}?mode=ars&start_month=2028-06&months_ahead=1`);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.data.monthly_commitments[0].installments, 20000);
    assert.equal(body1.data.monthly_commitments[0].paid_installments, 0);
    assert.equal(body1.data.monthly_commitments[0].total, 20000);

    // 2. Mark as paid in installment_payments
    db.prepare(`
      INSERT INTO installment_payments (installment_id, month, installment_number, status)
      VALUES (?, '2028-06', 2, 'paid')
    `).run(instId);

    // 3. With payment: pending should drop to 0, paid_installments should be 20000
    const res2 = await fetch(`${baseUrl}?mode=ars&start_month=2028-06&months_ahead=1`);
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.data.monthly_commitments[0].installments, 0);
    assert.equal(body2.data.monthly_commitments[0].paid_installments, 20000);
    assert.equal(body2.data.monthly_commitments[0].total, 0);
  } finally {
    db.prepare('DELETE FROM installment_payments WHERE installment_id = ?').run(instId);
    db.prepare('DELETE FROM installments WHERE id = ?').run(instId);
  }
});

import test, { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import pacingRouter from './pacing.js';

describe('Pacing Router (/api/pacing)', () => {
  let app;
  let server;
  let baseUrl;

  // Track created IDs for strict cleanup
  const cleanups = {
    transactions: [],
    fixed_expenses: [],
    fixed_expense_versions: [],
    installments: [],
    installment_payments: [],
    fixed_expense_payments: []
  };

  before(async () => {
    initDatabase();
    app = express();
    app.use(express.json());
    app.use('/api/pacing', pacingRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}/api/pacing`;
        resolve();
      });
    });
  });

  after(async () => {
    // Clean up any test records created during test execution
    if (cleanups.fixed_expense_payments.length > 0) {
      const placeholders = cleanups.fixed_expense_payments.map(() => '?').join(',');
      db.prepare(`DELETE FROM fixed_expense_payments WHERE id IN (${placeholders})`).run(...cleanups.fixed_expense_payments);
    }
    if (cleanups.installment_payments.length > 0) {
      const placeholders = cleanups.installment_payments.map(() => '?').join(',');
      db.prepare(`DELETE FROM installment_payments WHERE id IN (${placeholders})`).run(...cleanups.installment_payments);
    }
    if (cleanups.transactions.length > 0) {
      const placeholders = cleanups.transactions.map(() => '?').join(',');
      db.prepare(`DELETE FROM transactions WHERE id IN (${placeholders})`).run(...cleanups.transactions);
    }
    if (cleanups.fixed_expense_versions.length > 0) {
      const placeholders = cleanups.fixed_expense_versions.map(() => '?').join(',');
      db.prepare(`DELETE FROM fixed_expense_versions WHERE id IN (${placeholders})`).run(...cleanups.fixed_expense_versions);
    }
    if (cleanups.fixed_expenses.length > 0) {
      const placeholders = cleanups.fixed_expenses.map(() => '?').join(',');
      db.prepare(`DELETE FROM fixed_expenses WHERE id IN (${placeholders})`).run(...cleanups.fixed_expenses);
    }
    if (cleanups.installments.length > 0) {
      const placeholders = cleanups.installments.map(() => '?').join(',');
      db.prepare(`DELETE FROM installments WHERE id IN (${placeholders})`).run(...cleanups.installments);
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  function trackTransaction(insertInfo) {
    const id = Number(insertInfo.lastInsertRowid);
    cleanups.transactions.push(id);
    return id;
  }

  function trackFixedExpense(insertInfo) {
    const id = Number(insertInfo.lastInsertRowid);
    cleanups.fixed_expenses.push(id);
    return id;
  }

  function trackFixedExpenseVersion(insertInfo) {
    const id = Number(insertInfo.lastInsertRowid);
    cleanups.fixed_expense_versions.push(id);
    return id;
  }

  function trackInstallment(insertInfo) {
    const id = Number(insertInfo.lastInsertRowid);
    cleanups.installments.push(id);
    return id;
  }

  function trackInstallmentPayment(insertInfo) {
    const id = Number(insertInfo.lastInsertRowid);
    cleanups.installment_payments.push(id);
    return id;
  }

  function trackFixedExpensePayment(insertInfo) {
    const id = Number(insertInfo.lastInsertRowid);
    cleanups.fixed_expense_payments.push(id);
    return id;
  }

  it('GET /api/pacing responde 200 con payload estructurado y defaults válidos', async () => {
    const res = await fetch(`${baseUrl}?currency=ARS`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.data);

    const { days, variable_expenses, fixed_commitments, total_monthly, pacing } = body.data;

    // Structure assertions
    assert.ok(days && typeof days.total === 'number' && typeof days.elapsed === 'number');
    assert.ok(variable_expenses && typeof variable_expenses.accumulated === 'number');
    assert.ok(fixed_commitments && typeof fixed_commitments.total === 'number');
    assert.ok(total_monthly && typeof total_monthly.projected_total === 'number');
    assert.ok(pacing && typeof pacing.status === 'string');
    assert.ok(['under_control', 'warning', 'danger'].includes(pacing.status));
  });

  it('GET /api/pacing?currency=INVALID responde 400 Bad Request', async () => {
    const res = await fetch(`${baseUrl}?currency=INVALID`);
    assert.equal(res.status, 400);

    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.error, 'Moneda no soportada');
  });

  it('GET /api/pacing maneja moneda USD y omisión de mes usando mes actual', async () => {
    const res = await fetch(`${baseUrl}?currency=USD`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.currency, 'USD');
    assert.equal(body.data.fixed_commitments.installments, 0); // USD cuotas must always be 0
  });

  it('Cálculo de días: mes cerrado pasado tiene days.elapsed === days.total y progress_pct === 100', async () => {
    // 2024-02 was a leap year (29 days)
    const res = await fetch(`${baseUrl}?month=2024-02&currency=ARS`);
    assert.equal(res.status, 200);

    const body = await res.json();
    const { days } = body.data;
    assert.equal(days.total, 29);
    assert.equal(days.elapsed, 29);
    assert.equal(days.remaining, 0);
    assert.equal(days.progress_pct, 100);
  });

  it('Cálculo de días: mes futuro tiene days.elapsed === 0 y progress_pct === 0', async () => {
    const res = await fetch(`${baseUrl}?month=2099-03&currency=ARS`);
    assert.equal(res.status, 200);

    const body = await res.json();
    const { days } = body.data;
    assert.equal(days.total, 31);
    assert.equal(days.elapsed, 0);
    assert.equal(days.remaining, 31);
    assert.equal(days.progress_pct, 0);
  });

  it('Exclusión de fijos y cuotas: variable_expenses.accumulated contiene únicamente variables puros', async () => {
    const testMonth = '2023-01';

    // 1. Pure variable expense
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 12500, 'ARS', '2023-01-10', 'Supermercado variable puro')
    `).run());

    // 2. Expense with fixed_expense_id
    const feId = trackFixedExpense(db.prepare(`
      INSERT INTO fixed_expenses (name, currency, is_active) VALUES ('Gasto Fijo Test', 'ARS', 1)
    `).run());
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description, fixed_expense_id)
      VALUES ('gasto', 40000, 'ARS', '2023-01-12', 'Alquiler con fixed_expense_id', ?)
    `).run(feId));

    // 3. Expense linked in installment_payments
    const instId = trackInstallment(db.prepare(`
      INSERT INTO installments (description, total_amount, installment_amount, total_installments, is_active, start_month, end_month)
      VALUES ('Cuota Test', 90000, 15000, 6, 1, '2023-01', '2023-06')
    `).run());
    const instTxId = trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 15000, 'ARS', '2023-01-15', 'Pago de cuota de tarjeta')
    `).run());
    trackInstallmentPayment(db.prepare(`
      INSERT INTO installment_payments (installment_id, month, installment_number, transaction_id)
      VALUES (?, '2023-01', 1, ?)
    `).run(instId, instTxId));

    // 4. Expense linked in fixed_expense_payments
    const feTxId = trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 8000, 'ARS', '2023-01-18', 'Pago directo en fixed_expense_payments')
    `).run());
    trackFixedExpensePayment(db.prepare(`
      INSERT INTO fixed_expense_payments (fixed_expense_id, month, transaction_id)
      VALUES (?, '2023-01', ?)
    `).run(feId, feTxId));

    // 5. Income transaction (should not be counted in expenses)
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('ingreso', 200000, 'ARS', '2023-01-05', 'Sueldo de prueba')
    `).run());

    // 6. Expense in USD (should not affect ARS)
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 100, 'USD', '2023-01-20', 'Servicio cloud USD')
    `).run());

    const res = await fetch(`${baseUrl}?month=${testMonth}&currency=ARS`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.data.variable_expenses.accumulated, 12500);
    // Closed month projection must match accumulated
    assert.equal(body.data.variable_expenses.projected, 12500);
  });

  it('Benchmark histórico B_3m calcula el promedio exacto de los 3 meses previos cerrados', async () => {
    const testMonth = '2023-06';
    // 3 prior months: 2023-03, 2023-04, 2023-05
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 30000, 'ARS', '2023-03-15', 'Marzo 2023')
    `).run());
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 45000, 'ARS', '2023-04-15', 'Abril 2023')
    `).run());
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 60000, 'ARS', '2023-05-15', 'Mayo 2023')
    `).run());

    const res = await fetch(`${baseUrl}?month=${testMonth}&currency=ARS`);
    assert.equal(res.status, 200);

    const body = await res.json();
    // (30000 + 45000 + 60000) / 3 = 45000
    assert.equal(body.data.variable_expenses.benchmark_3m, 45000);
  });

  it('Benchmark histórico B_3m promedia únicamente meses con transacciones', async () => {
    const testMonth = '2023-11';
    // 3 prior months: 2023-08 (has expense), 2023-09 (no expenses), 2023-10 (has expense)
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 50000, 'ARS', '2023-08-10', 'Agosto 2023')
    `).run());
    trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 70000, 'ARS', '2023-10-10', 'Octubre 2023')
    `).run());

    const res = await fetch(`${baseUrl}?month=${testMonth}&currency=ARS`);
    assert.equal(res.status, 200);

    const body = await res.json();
    // Only 2 months had expenses: (50000 + 70000) / 2 = 60000
    assert.equal(body.data.variable_expenses.benchmark_3m, 60000);
  });

  it('Compromisos fijos C_m: computa versiones activas de fijos y cuotas vigentes', async () => {
    const testMonth = '2023-08';

    // Fixed expense with version effective in 2023-08
    const feId = trackFixedExpense(db.prepare(`
      INSERT INTO fixed_expenses (name, currency, is_active) VALUES ('Internet Fibra', 'ARS', 1)
    `).run());
    trackFixedExpenseVersion(db.prepare(`
      INSERT INTO fixed_expense_versions (fixed_expense_id, amount, currency, effective_from, effective_to)
      VALUES (?, 18500, 'ARS', '2023-01', '2023-12')
    `).run(feId));

    // Installment active in 2023-08
    trackInstallment(db.prepare(`
      INSERT INTO installments (description, total_amount, installment_amount, total_installments, is_active, start_month, end_month)
      VALUES ('Celular Cuotas', 132000, 22000, 6, 1, '2023-05', '2023-10')
    `).run());

    const res = await fetch(`${baseUrl}?month=${testMonth}&currency=ARS`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.data.fixed_commitments.fixed_expenses, 18500);
    assert.equal(body.data.fixed_commitments.installments, 22000);
    assert.equal(body.data.fixed_commitments.total, 40500);
  });

  it('Semáforo y límites: evalúa under_control, warning y danger según el benchmark', async () => {
    const testMonth = '2022-04';
    // Benchmark setup: prior month 2022-03 with 100,000 variable expense
    const benchTxId = trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 100000, 'ARS', '2022-03-15', 'Benchmark Base')
    `).run());

    // Case 1: Variable <= benchmark -> under_control (e.g. 95,000 <= 100,000)
    const tx1 = trackTransaction(db.prepare(`
      INSERT INTO transactions (type, amount, currency, date, description)
      VALUES ('gasto', 95000, 'ARS', '2022-04-10', 'Caso Under Control')
    `).run());

    let res = await fetch(`${baseUrl}?month=${testMonth}&currency=ARS`);
    let body = await res.json();
    assert.equal(body.data.pacing.status, 'under_control');
    assert.equal(body.data.pacing.ratio_pct, 95.0);
    assert.equal(body.data.pacing.delta_pct, -5.0);

    // Case 2: Variable between 100% and 115% -> warning (e.g. 110,000)
    db.prepare('UPDATE transactions SET amount = 110000 WHERE id = ?').run(tx1);
    res = await fetch(`${baseUrl}?month=${testMonth}&currency=ARS`);
    body = await res.json();
    assert.equal(body.data.pacing.status, 'warning');
    assert.equal(body.data.pacing.ratio_pct, 110.0);
    assert.equal(body.data.pacing.delta_pct, 10.0);

    // Case 3: Variable > 115% -> danger (e.g. 125,000)
    db.prepare('UPDATE transactions SET amount = 125000 WHERE id = ?').run(tx1);
    res = await fetch(`${baseUrl}?month=${testMonth}&currency=ARS`);
    body = await res.json();
    assert.equal(body.data.pacing.status, 'danger');
    assert.equal(body.data.pacing.ratio_pct, 125.0);
    assert.equal(body.data.pacing.delta_pct, 25.0);
  });

  it('Suavizado de días 1 a 3 pondera con el benchmark en vez de extrapolación lineal pura', async () => {
    const RealDate = globalThis.Date;

    try {
      // Mock Date to 2035-04-02 (day 2 of 30 days in April 2035, isolated from any seed data)
      class MockDate extends RealDate {
        constructor(...args) {
          if (args.length === 0) {
            super('2035-04-02T14:00:00.000Z');
          } else {
            super(...args);
          }
        }
        static now() {
          return new MockDate().getTime();
        }
      }
      globalThis.Date = MockDate;

      // Benchmark setup in 2035-03 (one of the 3 prior months: 2035-01, 2035-02, 2035-03)
      trackTransaction(db.prepare(`
        INSERT INTO transactions (type, amount, currency, date, description)
        VALUES ('gasto', 310000, 'ARS', '2035-03-15', 'Benchmark Mes Anterior')
      `).run());

      // Spend in day 2: 40,000 ARS
      trackTransaction(db.prepare(`
        INSERT INTO transactions (type, amount, currency, date, description)
        VALUES ('gasto', 40000, 'ARS', '2035-04-02', 'Gasto dia 2')
      `).run());

      // April has D = 30 days.
      // Linear extrapolation: (40000 / 2) * 30 = 600000
      // Day 2 smoothing: 0.5 * V_lin + 0.5 * B_3m = 0.5 * 600000 + 0.5 * 310000 = 455000
      const res = await fetch(`${baseUrl}?month=2035-04&currency=ARS`);
      assert.equal(res.status, 200);

      const body = await res.json();
      assert.equal(body.data.days.total, 30);
      assert.equal(body.data.days.elapsed, 2);
      assert.equal(body.data.variable_expenses.benchmark_3m, 310000);
      assert.equal(body.data.variable_expenses.projected, 455000);
    } finally {
      globalThis.Date = RealDate;
    }
  });
});

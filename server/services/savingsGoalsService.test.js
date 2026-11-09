import test, { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db, initDatabase } from '../db.js';
import {
  diffDays,
  addDaysISO,
  computeGoalPacing,
  createSavingsGoal,
  getSavingsGoals,
  getSavingsGoalById,
  updateSavingsGoal,
  deleteSavingsGoal,
  contributeToGoal,
  withdrawFromGoal,
  spendFromGoal,
  cancelGoal,
  getGoalAccountBreakdown,
  getAccountReservedMap,
  getAccountReservedDetails,
  checkAndApplyReserveInvasion
} from './savingsGoalsService.js';
import { insertMovement } from '../utils/ledger.js';

initDatabase();

describe('savingsGoalsService Unit Tests', () => {
  beforeEach(() => {
    db.exec(`
      DELETE FROM savings_goal_movements;
      DELETE FROM savings_goals;
      DELETE FROM currency_conversions;
      DELETE FROM account_movements;
      DELETE FROM transactions;
      INSERT OR IGNORE INTO accounts (id, name, type, include_in_portfolio, is_active) VALUES
        (1, 'Efectivo', 'cash', 0, 1),
        (2, 'Mercado Pago', 'wallet', 0, 1),
        (3, 'Ualá', 'wallet', 0, 1),
        (4, 'Supervielle', 'bank', 0, 1);
    `);
  });

  describe('Date Helpers & computeGoalPacing', () => {
    it('diffDays & addDaysISO: correctly calculates UTC calendar day difference and addition', () => {
      assert.equal(diffDays('2026-01-01', '2026-01-11'), 10);
      assert.equal(diffDays('2026-01-11', '2026-01-01'), -10);
      assert.equal(addDaysISO('2026-01-01', 10), '2026-01-11');
      assert.equal(addDaysISO('2026-02-28', 1), '2026-03-01');
    });

    it('computeGoalPacing: returns completed status when saved_total >= target_amount', () => {
      const goal = {
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01',
        target_date: '2026-12-31',
        status: 'active'
      };
      const metrics = { reserved_current: 1000, spent_total: 0 };
      const pacing = computeGoalPacing(goal, metrics, [], '2026-06-01');

      assert.equal(pacing.saved_total, 1000);
      assert.equal(pacing.remaining_amount, 0);
      assert.equal(pacing.progress_pct, 100);
      assert.equal(pacing.pacing_status, 'completed');
      assert.ok(pacing.pacing_diagnosis.includes('100% de la meta'));
    });

    it('computeGoalPacing: returns overdue status when target_date passed and saved_total < target_amount', () => {
      const goal = {
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01',
        target_date: '2026-06-30',
        status: 'active'
      };
      const metrics = { reserved_current: 400, spent_total: 0 };
      const pacing = computeGoalPacing(goal, metrics, [], '2026-07-01');

      assert.equal(pacing.pacing_status, 'overdue');
      assert.ok(pacing.pacing_diagnosis.includes('Plazo cumplido con saldo pendiente'));
    });

    it('computeGoalPacing: detects ahead and behind based on schedule_diff 5% threshold', () => {
      const goal = {
        currency: 'ARS',
        target_amount: 100000,
        start_date: '2026-01-01',
        target_date: '2026-01-31', // 30 days
        status: 'active'
      };
      // Halfway (day 15), expected = 50,000
      // Ahead: saved 60,000 (diff +10,000 > 5,000)
      const aheadPacing = computeGoalPacing(goal, { reserved_current: 60000, spent_total: 0 }, [], '2026-01-16');
      assert.equal(aheadPacing.pacing_status, 'ahead');
      assert.ok(aheadPacing.pacing_diagnosis.includes('adelantado'));

      // Behind: saved 40,000 (diff -10,000 < -5,000)
      const behindPacing = computeGoalPacing(goal, { reserved_current: 40000, spent_total: 0 }, [], '2026-01-16');
      assert.equal(behindPacing.pacing_status, 'behind');
      assert.ok(behindPacing.pacing_diagnosis.includes('Ritmo insuficiente'));

      // On track: saved 49,000 (diff -1,000 within +/-5,000)
      const onTrackPacing = computeGoalPacing(goal, { reserved_current: 49000, spent_total: 0 }, [], '2026-01-16');
      assert.equal(onTrackPacing.pacing_status, 'on_track');
      assert.ok(onTrackPacing.pacing_diagnosis.includes('buen ritmo'));
    });

    it('computeGoalPacing: handles goal without target_date safely', () => {
      const goal = {
        currency: 'USD',
        target_amount: 2000,
        start_date: '2026-01-01',
        target_date: null,
        status: 'active'
      };
      const pacing = computeGoalPacing(goal, { reserved_current: 500, spent_total: 0 }, [], '2026-02-01');
      assert.equal(pacing.total_days, null);
      assert.equal(pacing.remaining_days, null);
      assert.equal(pacing.expected_by_today, null);
      assert.equal(pacing.pacing_status, 'on_track');
    });

    it('computeGoalPacing: isolates day 0 lump sum and computes run-rate without distortion', () => {
      const goal = {
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01',
        target_date: '2026-12-31',
        status: 'active'
      };
      // 1. If elapsed_days < 15, returns saved_total as actual_monthly_rate and estimated_completion_date null
      const earlyPacing = computeGoalPacing(goal, { reserved_current: 300, spent_total: 0 }, [], '2026-01-10');
      assert.equal(earlyPacing.actual_monthly_rate, 300);
      assert.equal(earlyPacing.estimated_completion_date, null);

      // 2. If elapsed_days >= 15 with subsequent contributions, run-rate is computed from subsequent contributions
      const movements = [
        { is_initial: 1, kind: 'contribute', amount: 300, date: '2026-01-01' },
        { is_initial: 0, kind: 'contribute', amount: 100, date: '2026-01-20' },
        { is_initial: 0, kind: 'contribute', amount: 100, date: '2026-02-15' }
      ];
      // On 2026-03-01 (approx 59 days elapsed ~ 1.938 months), subsequent contributed = 200.
      // 200 / 1.938 ~ 103.2 USD/month.
      const latePacing = computeGoalPacing(goal, { reserved_current: 500, spent_total: 0 }, movements, '2026-03-01');
      assert.ok(latePacing.actual_monthly_rate > 90 && latePacing.actual_monthly_rate < 120);
      assert.ok(latePacing.estimated_completion_date !== null);
    });

    it('computeGoalPacing: returns cancelled status for cancelled goal', () => {
      const goal = {
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01',
        target_date: '2026-12-31',
        status: 'cancelled'
      };
      const pacing = computeGoalPacing(goal, { reserved_current: 0, spent_total: 0 });
      assert.equal(pacing.pacing_status, 'cancelled');
      assert.equal(pacing.pacing_diagnosis, 'Objetivo cancelado.');
    });
  });

  describe('Goal CRUD & Initial Contribution', () => {
    it('createSavingsGoal: validates required fields and rejects invalid payload', () => {
      assert.throws(() => createSavingsGoal({ name: '', currency: 'USD', target_amount: 100, start_date: '2026-01-01' }), /nombre/);
      assert.throws(() => createSavingsGoal({ name: 'Viaje', currency: 'EUR', target_amount: 100, start_date: '2026-01-01' }), /Moneda/);
      assert.throws(() => createSavingsGoal({ name: 'Viaje', currency: 'USD', target_amount: 0, start_date: '2026-01-01' }), /mayor a cero/);
      assert.throws(() => createSavingsGoal({ name: 'Viaje', currency: 'USD', target_amount: 100, start_date: 'invalid-date' }), /Fecha/);
    });

    it('createSavingsGoal: creates goal without contribution', () => {
      const { goal, initial_contribution } = createSavingsGoal({
        name: 'Fondo de Emergencia',
        currency: 'USD',
        target_amount: 3000,
        start_date: '2026-01-01',
        target_date: '2026-12-31',
        color: '#10b981',
        icon: 'shield'
      });

      assert.ok(goal.id > 0);
      assert.equal(goal.name, 'Fondo de Emergencia');
      assert.equal(goal.currency, 'USD');
      assert.equal(goal.target_amount, 3000);
      assert.equal(goal.reserved_current, 0);
      assert.equal(goal.saved_total, 0);
      assert.equal(initial_contribution, null);
    });

    it('createSavingsGoal: creates goal with direct initial contribution', () => {
      insertMovement({
        account_id: 1,
        currency: 'USD',
        amount: 1000,
        kind: 'adjustment',
        date: '2026-01-01'
      });

      const { goal, initial_contribution } = createSavingsGoal({
        name: 'Vacaciones Japón',
        currency: 'USD',
        target_amount: 4000,
        start_date: '2026-01-01',
        target_date: '2026-12-31',
        initial_contribution: {
          account_id: 1,
          amount: 500,
          date: '2026-01-01'
        }
      });

      assert.ok(goal.id > 0);
      assert.equal(goal.reserved_current, 500);
      assert.equal(goal.saved_total, 500);
      assert.equal(goal.remaining_amount, 3500);
      assert.equal(goal.progress_pct, 12.5);
      assert.equal(initial_contribution.contributed_amount, 500);
      assert.equal(goal.movements.length, 1);
      assert.equal(goal.movements[0].is_initial, 1);
    });

    it('createSavingsGoal: creates goal with initial contribution via FX conversion', () => {
      insertMovement({
        account_id: 4,
        currency: 'ARS',
        amount: 1200000,
        kind: 'adjustment',
        date: '2026-01-01'
      });

      const { goal, initial_contribution } = createSavingsGoal({
        name: 'Auto Nuevo',
        currency: 'USD',
        target_amount: 10000,
        start_date: '2026-01-01',
        initial_contribution: {
          account_id: 4,
          source_currency: 'ARS',
          source_amount: 1200000,
          exchange_rate: 1200, // 1,200,000 / 1200 = 1000 USD
          date: '2026-01-01'
        }
      });

      assert.equal(goal.currency, 'USD');
      assert.equal(goal.reserved_current, 1000);
      assert.equal(initial_contribution.conversion_id !== null, true);
      assert.equal(initial_contribution.contributed_amount, 1000);
      assert.equal(initial_contribution.source_amount, 1200000);

      const conv = db.prepare('SELECT * FROM currency_conversions WHERE id = ?').get(initial_contribution.conversion_id);
      assert.equal(conv.from_amount, 1200000);
      assert.equal(conv.to_amount, 1000);
      assert.equal(conv.from_currency, 'ARS');
      assert.equal(conv.to_currency, 'USD');
    });

    it('updateSavingsGoal & deleteSavingsGoal: updates fields and enforces delete safety', () => {
      const { goal } = createSavingsGoal({
        name: 'Notebook',
        currency: 'USD',
        target_amount: 1500,
        start_date: '2026-01-01'
      });

      const updated = updateSavingsGoal(goal.id, {
        name: 'MacBook Pro',
        target_amount: 2000,
        color: '#f59e0b'
      });
      assert.equal(updated.name, 'MacBook Pro');
      assert.equal(updated.target_amount, 2000);
      assert.equal(updated.color, '#f59e0b');

      const delResult = deleteSavingsGoal(goal.id);
      assert.equal(delResult.success, true);
      assert.equal(getSavingsGoalById(goal.id), null);
    });

    it('deleteSavingsGoal: blocks deletion if active reserves exist', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 500, kind: 'adjustment', date: '2026-01-01' });
      const { goal } = createSavingsGoal({
        name: 'Casa',
        currency: 'USD',
        target_amount: 50000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 200, date: '2026-01-01' }
      });

      assert.throws(() => deleteSavingsGoal(goal.id), /fondos reservados/);
    });
  });

  describe('Account Reserves, Breakdown & Details', () => {
    it('getGoalAccountBreakdown, getAccountReservedMap and getAccountReservedDetails', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 2000, kind: 'adjustment', date: '2026-01-01' });
      insertMovement({ account_id: 2, currency: 'USD', amount: 2000, kind: 'adjustment', date: '2026-01-01' });

      // Goal 1: Target date 2026-12-31
      const { goal: g1 } = createSavingsGoal({
        name: 'Meta Lejana',
        currency: 'USD',
        target_amount: 5000,
        start_date: '2026-01-01',
        target_date: '2026-12-31',
        initial_contribution: { account_id: 1, amount: 600, date: '2026-01-01' }
      });

      // Goal 2: Target date 2026-06-30 (Closer)
      const { goal: g2 } = createSavingsGoal({
        name: 'Meta Cercana',
        currency: 'USD',
        target_amount: 2000,
        start_date: '2026-01-01',
        target_date: '2026-06-30',
        initial_contribution: { account_id: 1, amount: 400, date: '2026-01-01' }
      });

      const breakdown = getGoalAccountBreakdown(g1.id);
      assert.equal(breakdown.length, 1);
      assert.equal(breakdown[0].account_id, 1);
      assert.equal(breakdown[0].reserved_amount, 600);

      const reservedMap = getAccountReservedMap();
      assert.equal(reservedMap[1].USD, 1000); // 600 + 400
      assert.equal(reservedMap[2].USD, 0);

      const details = getAccountReservedDetails(1, 'USD');
      assert.equal(details.length, 2);
      assert.equal(details[0].id, g1.id); // 2026-12-31 comes first
      assert.equal(details[0].reserved_amount, 600);
      assert.equal(details[1].id, g2.id); // 2026-06-30 comes second
      assert.equal(details[1].reserved_amount, 400);
    });
  });

  describe('Withdraw & Spend Operations', () => {
    it('withdrawFromGoal: withdraws funds and blocks over-withdrawal', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 1000, kind: 'adjustment', date: '2026-01-01' });
      const { goal } = createSavingsGoal({
        name: 'Ahorro',
        currency: 'USD',
        target_amount: 2000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 500, date: '2026-01-01' }
      });

      assert.throws(() => withdrawFromGoal(goal.id, { account_id: 1, amount: 600 }), /solo tiene/);

      const res = withdrawFromGoal(goal.id, { account_id: 1, amount: 200, date: '2026-01-05' });
      assert.equal(res.withdrawn_amount, 200);

      const updated = getSavingsGoalById(goal.id);
      assert.equal(updated.reserved_current, 300);
      assert.equal(updated.saved_total, 300);
    });

    it('spendFromGoal: registers real transaction, updates spent, preserves saved_total and auto-completes', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 1000, kind: 'adjustment', date: '2026-01-01' });
      const { goal } = createSavingsGoal({
        name: 'Bicicleta',
        currency: 'USD',
        target_amount: 500,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 500, date: '2026-01-01' }
      });

      const spend1 = spendFromGoal(goal.id, {
        account_id: 1,
        amount: 300,
        description: 'Compra cuadro y ruedas',
        date: '2026-01-10'
      });

      assert.equal(spend1.spent_amount, 300);
      assert.equal(spend1.saved_total, 500);
      assert.equal(spend1.reserved_current, 200);
      assert.equal(spend1.is_completed, false);

      const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(spend1.transaction_id);
      assert.equal(tx.type, 'gasto');
      assert.equal(tx.amount, 300);
      assert.equal(tx.currency, 'USD');
      assert.equal(tx.account_id, 1);

      const spend2 = spendFromGoal(goal.id, {
        account_id: 1,
        amount: 200,
        description: 'Compra frenos y armado',
        date: '2026-01-15'
      });
      assert.equal(spend2.reserved_current, 0);
      assert.equal(spend2.saved_total, 500);
      assert.equal(spend2.is_completed, true);

      const finalGoal = getSavingsGoalById(goal.id);
      assert.equal(finalGoal.status, 'completed');
    });
  });

  describe('Cancel Goal & Spent Resolutions', () => {
    it('cancelGoal with no spent: releases all active reserves with cancel_release', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 1000, kind: 'adjustment', date: '2026-01-01' });
      const { goal } = createSavingsGoal({
        name: 'Meta a Cancelar',
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 400, date: '2026-01-01' }
      });

      const cancelled = cancelGoal(goal.id);
      assert.equal(cancelled.status, 'cancelled');
      assert.equal(cancelled.cancel_resolution, 'no_spent');

      const breakdown = getGoalAccountBreakdown(goal.id);
      assert.equal(breakdown[0].reserved_amount, 0);
      assert.equal(breakdown[0].cancel_released_amount, 400);

      const reservedMap = getAccountReservedMap();
      assert.equal(reservedMap[1].USD, 0);
    });

    it('cancelGoal with total_loss resolution: releases reserves and marks total_loss', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 1000, kind: 'adjustment', date: '2026-01-01' });
      const { goal } = createSavingsGoal({
        name: 'Meta con Gasto',
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 600, date: '2026-01-01' }
      });

      spendFromGoal(goal.id, { account_id: 1, amount: 200, date: '2026-01-05' });

      const cancelled = cancelGoal(goal.id, { spent_resolution: 'total_loss' });
      assert.equal(cancelled.status, 'cancelled');
      assert.equal(cancelled.cancel_resolution, 'total_loss');

      const breakdown = getGoalAccountBreakdown(goal.id);
      assert.equal(breakdown[0].reserved_amount, 0);
      assert.equal(breakdown[0].cancel_released_amount, 400);
      assert.equal(breakdown[0].spent_amount, 200);
    });

    it('cancelGoal with full_refund resolution: creates refund transaction and movement', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 1000, kind: 'adjustment', date: '2026-01-01' });
      const { goal } = createSavingsGoal({
        name: 'Meta Reembolsable',
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 600, date: '2026-01-01' }
      });

      spendFromGoal(goal.id, { account_id: 1, amount: 250, date: '2026-01-05' });

      const cancelled = cancelGoal(goal.id, { spent_resolution: 'full_refund' });
      assert.equal(cancelled.status, 'cancelled');
      assert.equal(cancelled.cancel_resolution, 'full_refund');

      const breakdown = getGoalAccountBreakdown(goal.id);
      assert.equal(breakdown[0].reserved_amount, 0);
      assert.equal(breakdown[0].cancel_released_amount, 350);
      assert.equal(breakdown[0].refunded_amount, 250);

      const refundTx = db.prepare("SELECT * FROM transactions WHERE type = 'ingreso' AND description LIKE '%Reembolso cancelación%'").get();
      assert.ok(refundTx);
      assert.equal(refundTx.amount, 250);
      assert.equal(refundTx.currency, 'USD');
      assert.equal(refundTx.account_id, 1);
    });

    it('cancelGoal with partial_refund resolution: validates and applies partial refunds', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 1000, kind: 'adjustment', date: '2026-01-01' });
      const { goal } = createSavingsGoal({
        name: 'Meta Parcial',
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 500, date: '2026-01-01' }
      });

      spendFromGoal(goal.id, { account_id: 1, amount: 300, date: '2026-01-05' });

      assert.throws(() => cancelGoal(goal.id, {
        spent_resolution: 'partial_refund',
        partial_refunds: [{ account_id: 1, amount: 400 }]
      }), /no puede superar los gastos/);

      const cancelled = cancelGoal(goal.id, {
        spent_resolution: 'partial_refund',
        partial_refunds: [{ account_id: 1, amount: 150 }]
      });
      assert.equal(cancelled.cancel_resolution, 'partial_refund');

      const breakdown = getGoalAccountBreakdown(goal.id);
      assert.equal(breakdown[0].refunded_amount, 150);
    });
  });

  describe('Reserve Invasion Check & Auto-Deductions', () => {
    it('checkAndApplyReserveInvasion: returns invaded = false when balance available is sufficient', () => {
      insertMovement({ account_id: 1, currency: 'ARS', amount: 100000, kind: 'adjustment', date: '2026-01-01' });
      createSavingsGoal({
        name: 'Colchón',
        currency: 'ARS',
        target_amount: 500000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 30000, date: '2026-01-01' }
      });

      const res = checkAndApplyReserveInvasion({
        account_id: 1,
        currency: 'ARS',
        amount_needed: 50000
      });
      assert.equal(res.invaded, false);
      assert.equal(res.requires_confirmation, false);
    });

    it('checkAndApplyReserveInvasion: returns requires_confirmation = true when invasion needed and not confirmed', () => {
      insertMovement({ account_id: 1, currency: 'ARS', amount: 100000, kind: 'adjustment', date: '2026-01-01' });
      const { goal } = createSavingsGoal({
        name: 'Objetivo A',
        currency: 'ARS',
        target_amount: 500000,
        start_date: '2026-01-01',
        initial_contribution: { account_id: 1, amount: 40000, date: '2026-01-01' }
      });

      const res = checkAndApplyReserveInvasion({
        account_id: 1,
        currency: 'ARS',
        amount_needed: 80000,
        allow_goal_deduction: false
      });

      assert.equal(res.invaded, true);
      assert.equal(res.requires_confirmation, true);
      assert.equal(res.invasion_amount, 20000);
      assert.equal(res.available_balance, 60000);
      assert.equal(res.total_balance, 100000);
      assert.equal(res.reserved_balance, 40000);
      assert.equal(res.affected_goals.length, 1);
      assert.equal(res.affected_goals[0].id, goal.id);
    });

    it('checkAndApplyReserveInvasion: applies deductions in cascade (farthest target_date first) when allow_goal_deduction = true', () => {
      insertMovement({ account_id: 1, currency: 'USD', amount: 1000, kind: 'adjustment', date: '2026-01-01' });

      const { goal: gFar } = createSavingsGoal({
        name: 'Meta Lejana',
        currency: 'USD',
        target_amount: 5000,
        start_date: '2026-01-01',
        target_date: '2026-12-31',
        initial_contribution: { account_id: 1, amount: 500, date: '2026-01-01' }
      });

      const { goal: gClose } = createSavingsGoal({
        name: 'Meta Cercana',
        currency: 'USD',
        target_amount: 2000,
        start_date: '2026-01-01',
        target_date: '2026-04-30',
        initial_contribution: { account_id: 1, amount: 300, date: '2026-01-01' }
      });

      const res = checkAndApplyReserveInvasion({
        account_id: 1,
        currency: 'USD',
        amount_needed: 500,
        allow_goal_deduction: true
      });

      assert.equal(res.invaded, true);
      assert.equal(res.requires_confirmation, false);
      assert.equal(res.invasion_amount, 300);
      assert.equal(res.deductions.length, 1);
      assert.equal(res.deductions[0].goal_id, gFar.id);
      assert.equal(res.deductions[0].amount, 300);
      assert.ok(res.warnings[0].includes('Se dedujeron 300 USD'));

      const breakdownFar = getGoalAccountBreakdown(gFar.id);
      assert.equal(breakdownFar[0].reserved_amount, 200);
      assert.equal(breakdownFar[0].auto_deducted_amount, 300);

      const breakdownClose = getGoalAccountBreakdown(gClose.id);
      assert.equal(breakdownClose[0].reserved_amount, 300);
    });
  });

  describe('Global getSavingsGoals listing', () => {
    it('returns goals list with summary', () => {
      createSavingsGoal({
        name: 'Meta 1',
        currency: 'USD',
        target_amount: 1000,
        start_date: '2026-01-01'
      });
      createSavingsGoal({
        name: 'Meta 2',
        currency: 'ARS',
        target_amount: 50000,
        start_date: '2026-01-01'
      });

      const res = getSavingsGoals({ status: 'all' });
      assert.equal(res.goals.length, 2);
      assert.equal(res.summary.total_goals, 2);
      assert.equal(res.summary.active_goals, 2);
      assert.equal(res.summary.totals_by_currency.USD.target, 1000);
      assert.equal(res.summary.totals_by_currency.ARS.target, 50000);
    });
  });
});

import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { db, initDatabase } from '../db.js';
import {
  getPreviousMonth,
  getDaysInMonth,
  formatMoney,
  calculatePacing,
  computeReachedMilestone,
  getPacingDiagnosis,
  formatPacingTelegramMessage,
  formatPacingMilestoneAlertMessage
} from './pacingService.js';

initDatabase();

describe('PacingService Unit & Logic Tests', () => {
  it('getPreviousMonth: computes previous YYYY-MM across year boundaries', () => {
    assert.equal(getPreviousMonth('2026-10'), '2026-09');
    assert.equal(getPreviousMonth('2026-01'), '2025-12');
    assert.equal(getPreviousMonth('2024-03'), '2024-02');
  });

  it('getDaysInMonth: returns correct days count including leap years', () => {
    assert.equal(getDaysInMonth('2024-02'), 29); // Leap year
    assert.equal(getDaysInMonth('2025-02'), 28);
    assert.equal(getDaysInMonth('2026-10'), 31);
    assert.equal(getDaysInMonth('2026-04'), 30);
  });

  it('formatMoney: formats ARS and USD correctly', () => {
    assert.ok(formatMoney(15000, 'ARS').includes('15.000'));
    assert.ok(formatMoney(250.5, 'USD').includes('US$'));
  });

  describe('computeReachedMilestone (Salto inteligente anti-spam)', () => {
    it('returns null for spent ratio < 50%', () => {
      assert.equal(computeReachedMilestone(null), null);
      assert.equal(computeReachedMilestone(undefined), null);
      assert.equal(computeReachedMilestone(0), null);
      assert.equal(computeReachedMilestone(49.9), null);
    });

    it('returns 50 for 50% <= spent ratio < 75%', () => {
      assert.equal(computeReachedMilestone(50.0), 50);
      assert.equal(computeReachedMilestone(62.5), 50);
      assert.equal(computeReachedMilestone(74.9), 50);
    });

    it('returns 75 for 75% <= spent ratio < 100%', () => {
      assert.equal(computeReachedMilestone(75.0), 75);
      assert.equal(computeReachedMilestone(89.0), 75);
      assert.equal(computeReachedMilestone(99.9), 75);
    });

    it('returns 100 for 100% <= spent ratio < 125%', () => {
      assert.equal(computeReachedMilestone(100.0), 100);
      assert.equal(computeReachedMilestone(102.0), 100);
      assert.equal(computeReachedMilestone(124.9), 100);
    });

    it('computes 25% steps above 100% and skips intermediate milestones on sudden jumps (e.g. 102% to 156%)', () => {
      assert.equal(computeReachedMilestone(125.0), 125);
      assert.equal(computeReachedMilestone(135.0), 125);
      assert.equal(computeReachedMilestone(150.0), 150);
      // Sudden leap from 102% to 156% resolves to 150 (omitting 125)
      assert.equal(computeReachedMilestone(156.0), 150);
      assert.equal(computeReachedMilestone(175.0), 175);
      assert.equal(computeReachedMilestone(205.0), 200);
    });
  });

  describe('getPacingDiagnosis (Cruce Gasto vs Tiempo)', () => {
    it('returns diagnosis for missing benchmark', () => {
      const diag = getPacingDiagnosis({
        variable_expenses: { benchmark_3m: null, accumulated: 5000 },
        days: { progress_pct: 30 },
        pacing: { status: 'under_control', delta_pct: null }
      });
      assert.ok(diag.includes('Sin histórico'));
    });

    it('detects early exhaustion (100% spent in first half of month)', () => {
      const diag = getPacingDiagnosis({
        variable_expenses: { benchmark_3m: 100000, accumulated: 105000 },
        days: { progress_pct: 25 },
        pacing: { status: 'danger', delta_pct: 80 }
      });
      assert.ok(diag.includes('Límite mensual agotado tempranamente'));
    });

    it('detects late arrival (100% spent near end of month)', () => {
      const diag = getPacingDiagnosis({
        variable_expenses: { benchmark_3m: 100000, accumulated: 101000 },
        days: { progress_pct: 95 },
        pacing: { status: 'under_control', delta_pct: 1 }
      });
      assert.ok(diag.includes('cierre del mes'));
    });

    it('detects accelerated consumption (e.g. 50% at day 5)', () => {
      const diag = getPacingDiagnosis({
        variable_expenses: { benchmark_3m: 100000, accumulated: 50000 },
        days: { progress_pct: 16 }, // day 5 of 31 ~ 16%
        pacing: { status: 'danger', delta_pct: 40 }
      });
      assert.ok(diag.includes('Consumo acelerado') || diag.includes('Riesgo alto'));
    });

    it('detects favorable rhythm near end of month', () => {
      const diag = getPacingDiagnosis({
        variable_expenses: { benchmark_3m: 100000, accumulated: 60000 },
        days: { progress_pct: 85 },
        pacing: { status: 'under_control', delta_pct: -20 }
      });
      assert.ok(diag.includes('Ritmo favorable'));
    });
  });

  describe('formatPacingTelegramMessage (/ritmo spec)', () => {
    it('formats 5 bullet points + diagnosis when within budget', () => {
      const sample = {
        month: '2026-10',
        currency: 'ARS',
        days: { total: 31, elapsed: 15, remaining: 16, progress_pct: 48 },
        variable_expenses: {
          accumulated: 120000,
          projected: 240000,
          daily_average: 8000,
          benchmark_3m: 250000
        },
        pacing: {
          ratio_pct: 96,
          delta_pct: -4.0,
          status: 'under_control'
        }
      };

      const msg = formatPacingTelegramMessage(sample);
      assert.ok(msg.includes('🎯 *Ritmo de Gasto de Variables* (2026-10)'));
      assert.ok(msg.includes('• 💸 *Gastado:*'));
      assert.ok(msg.includes('• 🛡️ *Margen restante:*'));
      assert.ok(msg.includes('• ⏳ *Mes restante:* *16 días*'));
      assert.ok(msg.includes('• 📅 *Promedio diario:*'));
      assert.ok(msg.includes('• 📈 *Proyección a fin de mes:*'));
      assert.ok(msg.includes('• 🎯 *Diagnóstico:*'));
      assert.ok(msg.includes('excluye gastos fijos y cuotas'));
    });

    it('displays Sobregiro actual when expenses exceed benchmark', () => {
      const sample = {
        month: '2026-10',
        currency: 'ARS',
        days: { total: 31, elapsed: 20, remaining: 11, progress_pct: 65 },
        variable_expenses: {
          accumulated: 320000,
          projected: 480000,
          daily_average: 16000,
          benchmark_3m: 250000
        },
        pacing: {
          ratio_pct: 192,
          delta_pct: 92.0,
          status: 'danger'
        }
      };

      const msg = formatPacingTelegramMessage(sample);
      assert.ok(msg.includes('• ⚠️ *Sobregiro actual:*'));
      assert.ok(!msg.includes('• 🛡️ *Margen restante:*'));
    });
  });

  describe('formatPacingMilestoneAlertMessage', () => {
    it('formats 50% milestone alert with yellow icon', () => {
      const sample = {
        month: '2026-10',
        currency: 'ARS',
        days: { total: 31, elapsed: 12, remaining: 19, progress_pct: 39 },
        variable_expenses: {
          accumulated: 125000,
          projected: 260000,
          daily_average: 10416,
          benchmark_3m: 250000
        },
        pacing: { ratio_pct: 104, delta_pct: 4.0, status: 'warning' }
      };

      const msg = formatPacingMilestoneAlertMessage(sample, 50);
      assert.ok(msg.startsWith('🟡 *Alerta de Ritmo: 50% del Presupuesto Variable*'));
      assert.ok(msg.includes('• 💸 *Gastado:*'));
      assert.ok(msg.includes('• 🛡️ *Margen restante:*'));
      assert.ok(msg.includes('/ritmo'));
    });

    it('formats 100% milestone alert with red icon', () => {
      const sample = {
        month: '2026-10',
        currency: 'ARS',
        days: { total: 31, elapsed: 22, remaining: 9, progress_pct: 71 },
        variable_expenses: {
          accumulated: 250000,
          projected: 350000,
          daily_average: 11363,
          benchmark_3m: 250000
        },
        pacing: { ratio_pct: 140, delta_pct: 40.0, status: 'danger' }
      };

      const msg = formatPacingMilestoneAlertMessage(sample, 100);
      assert.ok(msg.startsWith('🔴 *Alerta de Ritmo: 100% del Presupuesto Variable Alcanzado*'));
    });

    it('formats 150% overdraft milestone alert with siren icon', () => {
      const sample = {
        month: '2026-10',
        currency: 'ARS',
        days: { total: 31, elapsed: 24, remaining: 7, progress_pct: 77 },
        variable_expenses: {
          accumulated: 375000,
          projected: 480000,
          daily_average: 15625,
          benchmark_3m: 250000
        },
        pacing: { ratio_pct: 192, delta_pct: 92.0, status: 'danger' }
      };

      const msg = formatPacingMilestoneAlertMessage(sample, 150);
      assert.ok(msg.startsWith('🚨 *Alerta Crítica: Sobregiro del 150% en Variables*'));
      assert.ok(msg.includes('• ⚠️ *Sobregiro:*'));
    });
  });

  describe('calculatePacing engine verification', () => {
    it('throws on unsupported currency', () => {
      assert.throws(() => {
        calculatePacing(db, { currency: 'EUR' });
      }, /Moneda no soportada/);
    });

    it('returns complete structured object with defaults for current month', () => {
      const res = calculatePacing(db, { currency: 'ARS' });
      assert.ok(res.month);
      assert.equal(res.currency, 'ARS');
      assert.ok(res.days);
      assert.ok(res.variable_expenses);
      assert.ok(res.fixed_commitments);
      assert.ok(res.total_monthly);
      assert.ok(res.pacing);
    });
  });
});

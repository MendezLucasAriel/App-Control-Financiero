import React, { useState, useEffect } from 'react';
import { 
  Landmark, 
  TrendingUp,
  ChevronRight,
  ChevronDown,
  Sparkles,
  CheckCircle2,
  Edit3,
  Info,
  Target,
  AlertTriangle,
  RotateCcw,
  History
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  Tooltip, 
  CartesianGrid 
} from 'recharts';
import { fetchCapitalProjection, saveSettings } from '../services/api';
import { formatMoney } from '../utils/format';

export default function CapitalProjectionCard({ currentMonth, currency = 'ARS', onNavigateToTab, refreshKey }) {
  const formatCurrency = (val) => formatMoney(val, currency);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [horizon, setHorizon] = useState(6); // 3, 6, 12 months
  
  // 3 Projection Modes:
  // 'runway': Dinero Real Restante (cuánto dura la plata actual descontando fijos y cuotas)
  // 'with_salary': + Sumar Sueldo (Sueldo − Fijos − Cuotas, sin gastos variables)
  // 'realistic': Ahorro Real (Sueldo − Fijos − Cuotas − Gastos Variables Teóricos 3M)
  const [projectionMode, setProjectionMode] = useState('realistic');

  // Base income settings state
  const [baseIncomeInput, setBaseIncomeInput] = useState('');
  const [isEditingBaseIncome, setIsEditingBaseIncome] = useState(false);
  const [isSavingIncome, setIsSavingIncome] = useState(false);

  // Theoretical variable expenses settings state
  const [varExpenseInput, setVarExpenseInput] = useState('');
  const [isEditingVarExpense, setIsEditingVarExpense] = useState(false);
  const [isSavingVarExpense, setIsSavingVarExpense] = useState(false);

  // Target Savings Goal Calculator state
  const [targetGoalInput, setTargetGoalInput] = useState('3000000'); // Default $3.000.000 ARS

  const [expandedMonth, setExpandedMonth] = useState(null);

  const loadProjection = async (customIncome = null, customVarExpense = null, customMode = projectionMode) => {
    setLoading(true);
    try {
      const params = {
        month: currentMonth,
        currency,
        months_ahead: horizon,
        mode: customMode
      };
      
      const incVal = customIncome !== null ? customIncome : (baseIncomeInput && !isNaN(Number(baseIncomeInput)) ? baseIncomeInput : null);
      if (incVal !== null && incVal !== '') params.base_income = incVal;

      const varVal = customVarExpense !== null ? customVarExpense : (varExpenseInput && !isNaN(Number(varExpenseInput)) ? varExpenseInput : null);
      if (varVal !== null && varVal !== '') params.variable_expense = varVal;

      const res = await fetchCapitalProjection(params);
      if (res.success) {
        setData(res.data);
        if (!isEditingBaseIncome && res.data.base_income) {
          setBaseIncomeInput(String(res.data.base_income));
        }
        if (!isEditingVarExpense && res.data.theoretical_variable_expense !== undefined) {
          setVarExpenseInput(String(res.data.theoretical_variable_expense));
        }
      }
    } catch (err) {
      console.error('Error loading capital projection:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- data fetch on month, horizon or refresh change
    loadProjection(null, null, projectionMode);
    // eslint-disable-next-line react/exhaustive-deps -- reload only on month, horizon or refresh; input fields and mode are read at call time
  }, [currentMonth, currency, horizon, refreshKey]);

  const handleModeChange = (newMode) => {
    setProjectionMode(newMode);
    loadProjection(null, null, newMode);
  };

  const handleSaveBaseIncome = async () => {
    const val = parseFloat(baseIncomeInput);
    if (isNaN(val) || val < 0) return;
    setIsSavingIncome(true);
    try {
      await saveSettings({ projected_base_income: val });
      await loadProjection(val, null, projectionMode);
      setIsEditingBaseIncome(false);
    } catch (err) {
      console.error('Error saving base income:', err);
    } finally {
      setIsSavingIncome(false);
    }
  };

  const handleSaveVarExpense = async () => {
    const val = parseFloat(varExpenseInput);
    if (isNaN(val) || val < 0) return;
    setIsSavingVarExpense(true);
    try {
      await saveSettings({ projected_variable_expense: val });
      await loadProjection(null, val, projectionMode);
      setIsEditingVarExpense(false);
    } catch (err) {
      console.error('Error saving variable expense:', err);
    } finally {
      setIsSavingVarExpense(false);
    }
  };

  const handleResetTo3mAvg = async () => {
    if (data?.avg_variable_3m) {
      setVarExpenseInput(String(data.avg_variable_3m));
      setIsSavingVarExpense(true);
      try {
        await saveSettings({ projected_variable_expense: data.avg_variable_3m });
        await loadProjection(null, data.avg_variable_3m, projectionMode);
        setIsEditingVarExpense(false);
      } catch (err) {
        console.error('Error resetting variable expense:', err);
      } finally {
        setIsSavingVarExpense(false);
      }
    }
  };

  if (!data && loading) {
    return (
      <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 animate-pulse flex items-center justify-center min-h-[220px]">
        <div className="text-center">
          <Landmark className="w-8 h-8 text-indigo-400 mx-auto animate-bounce mb-2" />
          <p className="text-xs text-slate-400">Calculando proyección financiera y ritmo de ahorro...</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const currentBalance = data.current_balance || 0;
  const baseIncome = data.base_income || 0;
  const theoreticalVarExpense = data.theoretical_variable_expense || 0;
  const avgVar3m = data.avg_variable_3m || 0;
  const avgVar6m = data.avg_variable_6m || 0;
  const recentHistory = data.recent_variable_history || [];
  const projections = data.projections || [];
  
  const endOfCurMonthBalance = data.end_of_current_month_balance !== undefined 
    ? data.end_of_current_month_balance 
    : (currentBalance - (data.pending_current_month || 0));

  // Next month calculation (first month ahead, index 1)
  const nextMonthProj = projections.length > 1 ? projections[1] : projections[0];

  // Next month net savings and commitments
  const nextMonthCommitments = nextMonthProj?.total_commitments || 0;
  const nextMonthTotalExpenses = nextMonthCommitments + (projectionMode === 'realistic' ? theoreticalVarExpense : 0);
  const nextMonthNetSavings = projectionMode === 'runway'
    ? -nextMonthCommitments
    : projectionMode === 'with_salary'
      ? baseIncome - nextMonthCommitments
      : baseIncome - nextMonthCommitments - theoreticalVarExpense;

  // Calculate average net monthly savings across the future projected horizon (months 1 to N)
  const futureMonths = projections.slice(1);
  const avgMonthlySavings = futureMonths.length > 0 
    ? (futureMonths.reduce((acc, p) => acc + p.monthly_delta, 0) / futureMonths.length) 
    : nextMonthNetSavings;

  // Target Savings Goal Calculator calculations
  const targetGoal = parseFloat(targetGoalInput) || 0;
  const neededFromNow = Math.max(0, targetGoal - endOfCurMonthBalance);
  let monthsToReach = null;
  let estimatedReachMonth = null;

  if (targetGoal > 0) {
    if (endOfCurMonthBalance >= targetGoal) {
      monthsToReach = 0;
    } else if (avgMonthlySavings > 0) {
      monthsToReach = Math.ceil(neededFromNow / avgMonthlySavings);
      const [currY, currM] = currentMonth.split('-').map(Number);
      const targetDate = new Date(currY, currM - 1 + monthsToReach, 1);
      estimatedReachMonth = targetDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    }
  }

  // Chart data
  const chartData = projections.map(p => ({
    label: p.label,
    month: p.month,
    balance: Math.round(p.accumulated_balance),
    commitments: Math.round(p.total_commitments),
    theoretical_variable: Math.round(p.theoretical_variable_expense || 0),
    total_expenses: Math.round(p.total_commitments + (p.theoretical_variable_expense || 0)),
    installments: Math.round(p.installments_total),
    fixed: Math.round(p.fixed_expenses_total)
  }));

  return (
    <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900/95 to-indigo-950/40 border border-indigo-500/20 shadow-2xl p-5 sm:p-6 relative overflow-hidden">
      {/* Background ambient glow */}
      <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>
      <div className="absolute bottom-0 left-0 w-80 h-80 bg-emerald-500/5 rounded-full blur-3xl pointer-events-none -ml-20 -mb-20"></div>

      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-800/80 relative z-10">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 shadow-inner">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">
                Control de Capital: ¿Cuánto dinero deberías tener?
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                Proyección Dinámica
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Simula tu evolución financiera considerando dinero real en mano, sueldo mensual y tus gastos fijos y variables.
            </p>
          </div>
        </div>

        {/* Controls: 3 Modes Toggle & Horizon */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* 3 Modes selector */}
          <div className="flex items-center bg-slate-950/90 p-1 rounded-xl border border-slate-800 text-xs shadow-inner">
            <button
              onClick={() => handleModeChange('runway')}
              className={`px-3 py-1.5 font-semibold rounded-lg transition-all ${
                projectionMode === 'runway'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Solo dinero actual restando fijos y cuotas futuras (sin sueldo)"
            >
              Dinero Real Restante
            </button>

            <button
              onClick={() => handleModeChange('with_salary')}
              className={`px-3 py-1.5 font-semibold rounded-lg transition-all ${
                projectionMode === 'with_salary'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Plata actual + sueldos mensuales restando únicamente fijos y cuotas"
            >
              + Sumar Sueldo
            </button>

            <button
              onClick={() => handleModeChange('realistic')}
              className={`px-3 py-1.5 font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                projectionMode === 'realistic'
                  ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-600/30 ring-1 ring-purple-400/40'
                  : 'text-purple-300 hover:text-white hover:bg-purple-950/30'
              }`}
              title="Sueldo − Fijos − Cuotas − Promedio 3M de Gastos Variables (Ahorro Real)"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>Ahorro Real (Con Gastos Teóricos)</span>
            </button>
          </div>

          {/* Horizon selector buttons */}
          <div className="flex items-center gap-1 bg-slate-950/80 p-1 rounded-xl border border-slate-800 text-xs">
            {[3, 6, 12].map(num => (
              <button
                key={num}
                onClick={() => setHorizon(num)}
                className={`px-2.5 py-1 font-semibold rounded-lg transition-all ${
                  horizon === num
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                }`}
              >
                +{num}m
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mode 3 (Realistic) Configuration Banner: Sueldo + Gastos Teóricos 3M */}
      {projectionMode === 'realistic' && (
        <div className="my-4 p-4 rounded-xl bg-purple-950/25 border border-purple-500/30 shadow-lg relative overflow-hidden space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Sueldo Input */}
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-bold text-purple-200">Sueldo mensual base:</span>
              {!isEditingBaseIncome ? (
                <div className="flex items-center gap-2">
                  <span className="text-white font-black text-sm bg-slate-900/80 px-2 py-0.5 rounded border border-purple-500/30">
                    {formatCurrency(baseIncome)}
                  </span>
                  <button 
                    onClick={() => setIsEditingBaseIncome(true)}
                    className="text-purple-300 hover:text-white flex items-center gap-1 text-[11px] underline"
                  >
                    <Edit3 className="w-3 h-3" /> Modificar
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    value={baseIncomeInput}
                    onChange={(e) => setBaseIncomeInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSaveBaseIncome()}
                    className="w-28 bg-slate-900 border border-purple-500 rounded px-2 py-0.5 text-xs font-bold text-white focus:outline-none"
                    autoFocus
                  />
                  <button 
                    onClick={handleSaveBaseIncome}
                    disabled={isSavingIncome}
                    className="text-white bg-purple-600 hover:bg-purple-500 px-2 py-0.5 rounded font-bold text-[11px]"
                  >
                    Guardar
                  </button>
                </div>
              )}
            </div>

            {/* Gastos Teóricos Variables Input */}
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-bold text-amber-200 flex items-center gap-1">
                <span>Gastos Teóricos (Tendencia 3M):</span>
              </span>
              {!isEditingVarExpense ? (
                <div className="flex items-center gap-2">
                  <span className="text-amber-300 font-black text-sm bg-slate-900/80 px-2 py-0.5 rounded border border-amber-500/30">
                    {formatCurrency(theoreticalVarExpense)}
                  </span>
                  <button 
                    onClick={() => setIsEditingVarExpense(true)}
                    className="text-amber-300 hover:text-white flex items-center gap-1 text-[11px] underline"
                  >
                    <Edit3 className="w-3 h-3" /> Ajustar
                  </button>
                  {Math.round(theoreticalVarExpense) !== Math.round(avgVar3m) && (
                    <button
                      onClick={handleResetTo3mAvg}
                      disabled={isSavingVarExpense}
                      className="text-slate-400 hover:text-amber-300 flex items-center gap-1 text-[10px] bg-slate-800 px-1.5 py-0.5 rounded border border-slate-700"
                      title="Restablecer al promedio exacto de los últimos 3 meses"
                    >
                      <RotateCcw className="w-2.5 h-2.5" /> 3M: {formatCurrency(avgVar3m)}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    value={varExpenseInput}
                    onChange={(e) => setVarExpenseInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSaveVarExpense()}
                    className="w-28 bg-slate-900 border border-amber-500 rounded px-2 py-0.5 text-xs font-bold text-white focus:outline-none"
                    autoFocus
                  />
                  <button 
                    onClick={handleSaveVarExpense}
                    disabled={isSavingVarExpense}
                    className="text-white bg-amber-600 hover:bg-amber-500 px-2 py-0.5 rounded font-bold text-[11px]"
                  >
                    Guardar
                  </button>
                  <button 
                    onClick={handleResetTo3mAvg}
                    className="text-slate-400 hover:text-white text-[11px]"
                  >
                    Promedio 3M
                  </button>
                </div>
              )}
            </div>

            {/* Net monthly savings rate badge */}
            <div className="flex items-center gap-2 bg-slate-950/80 px-3 py-1.5 rounded-xl border border-slate-800">
              <span className="text-[11px] text-slate-400">Ritmo de Ahorro Neto Mensual:</span>
              <span className={`font-black text-xs ${nextMonthNetSavings >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {nextMonthNetSavings >= 0 ? `+${formatCurrency(nextMonthNetSavings)}` : formatCurrency(nextMonthNetSavings)}/mes
              </span>
            </div>
          </div>

          {/* Historical 3-month breakdown pills */}
          {recentHistory.length > 0 && (
            <div className="pt-2 border-t border-purple-500/20 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
              <span className="flex items-center gap-1 text-slate-300 font-semibold">
                <History className="w-3 h-3 text-purple-400" /> Base de cálculo (Últimos 3 meses sin fijos):
              </span>
              {recentHistory.map((h) => (
                <span key={h.month} className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-800 text-slate-300">
                  <strong className="capitalize text-slate-200">{h.label}</strong>: {formatCurrency(h.amount)}
                </span>
              ))}
              <span className="text-purple-300 font-semibold">
                (Promedio: {formatCurrency(avgVar3m)} • 6M: {formatCurrency(avgVar6m)})
              </span>
            </div>
          )}
        </div>
      )}

      {/* Mode 2 (+ Sueldo) Simple Salary Banner */}
      {projectionMode === 'with_salary' && (
        <div className="my-4 p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-emerald-300">Sueldo mensual base a simular:</span>
            {!isEditingBaseIncome ? (
              <span className="text-white font-bold text-sm">{formatCurrency(baseIncome)}</span>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400 font-bold">$</span>
                <input
                  type="number"
                  value={baseIncomeInput}
                  onChange={(e) => setBaseIncomeInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveBaseIncome()}
                  className="w-32 bg-slate-900 border border-emerald-500 rounded px-2 py-0.5 text-sm font-bold text-white focus:outline-none"
                  autoFocus
                />
              </div>
            )}
          </div>
          <div>
            {!isEditingBaseIncome ? (
              <button 
                onClick={() => setIsEditingBaseIncome(true)}
                className="text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-semibold"
              >
                <Edit3 className="w-3 h-3" /> Modificar
              </button>
            ) : (
              <button 
                onClick={handleSaveBaseIncome}
                disabled={isSavingIncome}
                className="text-white bg-emerald-600 hover:bg-emerald-500 px-2 py-0.5 rounded font-bold"
              >
                Guardar
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main KPI Cards Grid (Dinero Actual vs Proyección Inmediata) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 my-5 relative z-10">
        {/* 1. Dinero Disponible Hoy */}
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800/90 shadow-lg flex flex-col justify-between relative overflow-hidden group hover:border-indigo-500/30 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span className="font-semibold text-indigo-300">Dinero en Mano / Cuenta Hoy</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
              Saldo Real
            </span>
          </div>
          <div>
            <p className={`text-2xl font-black tracking-tight ${currentBalance >= 0 ? 'text-white' : 'text-rose-400'}`}>
              {formatCurrency(currentBalance)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              Plata total real disponible hoy
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] text-slate-400 flex items-center justify-between">
            <span>Ingresos − Gastos reales</span>
            <span className="text-emerald-400 font-semibold">Al día</span>
          </div>
        </div>

        {/* 2. Dinero para el Mes que Viene (Tras Fijos de este mes) */}
        <div className="p-4 rounded-xl bg-slate-950/70 border border-indigo-500/30 shadow-lg flex flex-col justify-between group hover:border-indigo-500/50 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span className="font-semibold text-indigo-200">Dinero para el Mes que Viene</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              Fin de Mes
            </span>
          </div>

          <div>
            <p className="text-2xl font-black text-emerald-400 tracking-tight">
              {formatCurrency(endOfCurMonthBalance)}
            </p>
            <p className="text-[11px] text-slate-300 mt-1">
              Hoy ({formatCurrency(currentBalance)}) − Fijos ({formatCurrency(data.pending_current_month || 0)})
            </p>
          </div>

          <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] text-slate-400 flex items-center justify-between">
            <span>Lo que te quedará</span>
            <span className="text-indigo-300 font-bold font-mono text-[10px]">Próx. Mes</span>
          </div>
        </div>

        {/* 3. Gastos del Mes Siguiente (Fijos + Cuotas + Variables Teóricos) */}
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800/90 shadow-lg flex flex-col justify-between group hover:border-amber-500/30 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span className="font-semibold text-amber-300">
              {projectionMode === 'realistic' ? 'Gastos Totales Mes +1' : 'Fijos + Cuotas Mes +1'}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
              {nextMonthProj?.label || 'Próximo'}
            </span>
          </div>
          <div>
            <p className="text-2xl font-black text-amber-400 tracking-tight">
              {formatCurrency(nextMonthTotalExpenses)}
            </p>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mt-1 flex-wrap">
              <span>Fijos: {formatCurrency(nextMonthProj?.fixed_expenses_total || 0)}</span>
              <span>•</span>
              <span className="text-purple-300">Cuotas: {formatCurrency(nextMonthProj?.installments_total || 0)}</span>
              {projectionMode === 'realistic' && (
                <>
                  <span>•</span>
                  <span className="text-amber-300 font-semibold">Teóricos: {formatCurrency(theoreticalVarExpense)}</span>
                </>
              )}
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] text-slate-400 flex items-center justify-between">
            <span>Compromisos futuros</span>
            <button 
              onClick={() => onNavigateToTab && onNavigateToTab('fixed_expenses')}
              className="text-amber-400 hover:text-amber-300 font-medium"
            >
              Ver fijos ›
            </button>
          </div>
        </div>

        {/* 4. Dinero que deberías tener en Mes +1 */}
        <div className="p-4 rounded-xl bg-gradient-to-br from-indigo-950/60 to-purple-950/40 border border-indigo-500/30 shadow-lg flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
            <span className="font-semibold text-indigo-200">En {nextMonthProj?.label || 'Mes +1'} deberías tener</span>
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          </div>
          <div>
            <p className="text-2xl font-black text-white tracking-tight">
              {formatCurrency(nextMonthProj?.accumulated_balance)}
            </p>
            <p className="text-[11px] text-indigo-300/80 mt-1">
              {projectionMode === 'realistic' ? (
                <>
                  Ahorro neto estimado:{' '}
                  <strong className={nextMonthNetSavings >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {nextMonthNetSavings >= 0 ? `+${formatCurrency(nextMonthNetSavings)}` : formatCurrency(nextMonthNetSavings)}
                  </strong>
                </>
              ) : projectionMode === 'with_salary' ? (
                <>Con sueldo de {formatCurrency(baseIncome)} incluido</>
              ) : (
                <>Descontando compromisos de {formatCurrency(nextMonthProj?.total_commitments)}</>
              )}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-indigo-500/20 text-[10px] text-indigo-300/70 flex items-center justify-between">
            <span>Saldo Proyectado</span>
            <span className="font-bold text-indigo-300">Mes +1</span>
          </div>
        </div>
      </div>

      {/* Target Savings Goal Calculator ("¿Cuánto tardaría en juntar X plata?") */}
      <div className="my-5 p-4 rounded-xl bg-slate-950/90 border border-purple-500/30 shadow-lg relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-purple-500/20 text-purple-300 border border-purple-500/30">
              <Target className="w-4 h-4 text-amber-300" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white flex items-center gap-2">
                Meta de Ahorro: ¿Cuánto tardarías en juntar X plata?
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 font-semibold">
                  Calculadora Inteligente
                </span>
              </h4>
              <p className="text-[11px] text-slate-400">
                Calcula automáticamente el tiempo necesario para alcanzar tu meta según tu ritmo de ahorro en el modo actual.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-300 whitespace-nowrap">Meta ({currency === 'USD' ? 'US$' : '$'}):</span>
            <input
              type="number"
              value={targetGoalInput}
              onChange={(e) => setTargetGoalInput(e.target.value)}
              placeholder="3000000"
              className="w-36 px-2.5 py-1 bg-slate-900 border border-purple-500/50 rounded-lg text-white font-bold text-xs focus:outline-none focus:ring-1 focus:ring-purple-400"
            />
          </div>
        </div>

        {/* Goal result banner */}
        <div className="mt-3 pt-3 border-t border-slate-800/80">
          {targetGoal <= 0 ? (
            <p className="text-xs text-slate-400">Ingresa un monto objetivo para calcular el tiempo de ahorro estimado.</p>
          ) : endOfCurMonthBalance >= targetGoal ? (
            <div className="flex items-center gap-2 text-xs text-emerald-300 font-semibold bg-emerald-950/30 p-2.5 rounded-lg border border-emerald-500/30">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>¡Objetivo superado! Tu saldo disponible ({formatCurrency(endOfCurMonthBalance)}) ya cubre o supera tu meta de {formatCurrency(targetGoal)}.</span>
            </div>
          ) : avgMonthlySavings > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                <span className="text-slate-300">
                  Ahorrando a un ritmo promedio de <strong className="text-emerald-400">+{formatCurrency(avgMonthlySavings)}/mes</strong>, tardarías aproximadamente:
                </span>
                <span className="font-extrabold text-sm text-purple-300 flex items-center gap-1">
                  ⏱️ {monthsToReach} mes{monthsToReach > 1 ? 'es' : ''} (aprox. {estimatedReachMonth})
                </span>
              </div>
              
              {/* Progress bar towards target */}
              <div className="w-full bg-slate-900 rounded-full h-2.5 border border-slate-800 overflow-hidden">
                <div 
                  className="bg-gradient-to-r from-indigo-500 via-purple-500 to-emerald-500 h-full transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, (endOfCurMonthBalance / targetGoal) * 100))}%` }}
                ></div>
              </div>
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>Hoy: {formatCurrency(endOfCurMonthBalance)} ({((endOfCurMonthBalance / targetGoal) * 100).toFixed(1)}%)</span>
                <span>Faltan: {formatCurrency(neededFromNow)}</span>
                <span>Meta: {formatCurrency(targetGoal)}</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-amber-300 bg-amber-950/30 p-2.5 rounded-lg border border-amber-500/30">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                Con el ritmo actual tus gastos superan o igualan tus ingresos ({formatCurrency(avgMonthlySavings)}/mes). Para alcanzar {formatCurrency(targetGoal)}, reduce gastos variables o incrementa tus ingresos.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Formula Explanation Bar */}
      <div className="my-4 p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-400 shrink-0">
            <Info className="w-4 h-4" />
          </div>
          <p className="text-slate-300">
            {projectionMode === 'runway' && (
              <>
                <span className="font-bold text-white">Modo Dinero Real Restante:</span>{' '}
                Hoy tienes <span className="text-emerald-400 font-semibold">{formatCurrency(currentBalance)}</span>. 
                Descontando fijos y cuotas de este mes (<span className="text-amber-300 font-semibold">−{formatCurrency(data.pending_current_month || 0)}</span>), 
                te quedan <span className="text-white font-bold">{formatCurrency(endOfCurMonthBalance)}</span>. 
                Al siguiente mes te quedarán <span className="text-indigo-300 font-semibold">{formatCurrency(nextMonthProj?.accumulated_balance)}</span> tras abonar los compromisos de {nextMonthProj?.label}.
              </>
            )}
            {projectionMode === 'with_salary' && (
              <>
                <span className="font-bold text-white">Modo Sueldo + Fijos/Cuotas:</span>{' '}
                Sueldo (<span className="text-emerald-400 font-semibold">{formatCurrency(baseIncome)}</span>) −{' '}
                Gastos Fijos (<span className="text-slate-300 font-semibold">{formatCurrency(nextMonthProj?.fixed_expenses_total || 0)}</span>) −{' '}
                Cuotas (<span className="text-purple-300 font-semibold">{formatCurrency(nextMonthProj?.installments_total || 0)}</span>) ={' '}
                Acumulación de capital sin considerar gastos variables de vida.
              </>
            )}
            {projectionMode === 'realistic' && (
              <>
                <span className="font-bold text-white">Fórmula de Ahorro Real:</span>{' '}
                Sueldo (<span className="text-emerald-400 font-semibold">+{formatCurrency(baseIncome)}</span>) −{' '}
                Compromisos Fijos/Cuotas (<span className="text-rose-300 font-semibold">−{formatCurrency(nextMonthCommitments)}</span>) −{' '}
                Gastos Variables Teóricos 3M (<span className="text-amber-300 font-semibold">−{formatCurrency(theoreticalVarExpense)}</span>) ={' '}
                Ahorro neto mensual real de <strong className={nextMonthNetSavings >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{formatCurrency(nextMonthNetSavings)}</strong>.
              </>
            )}
          </p>
        </div>
        <div className="text-[11px] text-slate-400 flex items-center gap-2 shrink-0">
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
          Las cuotas finalizadas dejan de restarse automáticamente al vencer.
        </div>
      </div>

      {/* Chart Section: Cumulative Curve */}
      <div className="mt-6 pt-5 border-t border-slate-800/80">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-400" />
              Proyección Mes a Mes de tu Dinero (Próximos {horizon} Meses)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {projectionMode === 'runway' 
                ? 'Muestra cuánto dinero tendrás mes a mes descontando únicamente fijos y cuotas de tu saldo actual.'
                : projectionMode === 'with_salary'
                  ? 'Muestra la acumulación de capital sumando el sueldo y restando fijos y cuotas.'
                  : 'Muestra tu capital proyectado con ahorro neto real (restando fijos, cuotas y gastos variables teóricos de 3M).'}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-indigo-500/70 inline-block"></span>
              <span className="text-slate-300">Dinero acumulado</span>
            </div>
            {projectionMode === 'realistic' ? (
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-amber-500/70 inline-block"></span>
                <span className="text-slate-300">Gastos Totales (Fijos + Teóricos)</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-rose-500/70 inline-block"></span>
                <span className="text-slate-300">Compromisos a pagar</span>
              </div>
            )}
          </div>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="balanceGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4}/>
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0}/>
                </linearGradient>
                <linearGradient id="commitGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={projectionMode === 'realistic' ? '#f59e0b' : '#f43f5e'} stopOpacity={0.25}/>
                  <stop offset="95%" stopColor={projectionMode === 'realistic' ? '#f59e0b' : '#f43f5e'} stopOpacity={0.0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
              <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
              <YAxis 
                stroke="#64748b" 
                fontSize={10} 
                tickLine={false}
                tickFormatter={(val) => currency === 'USD' ? `US$${(val / 1000).toFixed(0)}k` : `$${(val / 1000).toFixed(0)}k`} 
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#090d16',
                  borderColor: '#334155',
                  borderRadius: '0.75rem',
                  boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)',
                  fontSize: '12px'
                }}
                formatter={(val, name) => [
                  formatCurrency(val), 
                  name === 'balance' 
                    ? 'Dinero que tendrás' 
                    : name === 'total_expenses' 
                      ? 'Gastos Totales (Fijos + Teóricos)' 
                      : 'Compromisos (Fijos + Cuotas)'
                ]}
                labelFormatter={(label) => `Mes: ${label}`}
              />
              <Area 
                type="monotone" 
                dataKey="balance" 
                stroke="#6366f1" 
                strokeWidth={2.5} 
                fillOpacity={1} 
                fill="url(#balanceGrad)" 
              />
              <Area 
                type="monotone" 
                dataKey={projectionMode === 'realistic' ? 'total_expenses' : 'commitments'} 
                stroke={projectionMode === 'realistic' ? '#f59e0b' : '#f43f5e'} 
                strokeWidth={1.5} 
                fillOpacity={1} 
                fill="url(#commitGrad)" 
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Month-by-month expandable timeline cards */}
      <div className="mt-6 pt-5 border-t border-slate-800/80">
        <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-3 flex items-center justify-between">
          <span>Cronograma Detallado: Dinero por Mes</span>
          <span className="text-[11px] font-normal lowercase text-slate-400">
            Haz clic en un mes para ver el desglose completo
          </span>
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {projections.map((p) => {
            const isExpanded = expandedMonth === p.month;
            const hasCuotas = p.installments_items && p.installments_items.length > 0;

            return (
              <div
                key={p.month}
                onClick={() => setExpandedMonth(isExpanded ? null : p.month)}
                className={`p-3.5 rounded-xl border transition-all cursor-pointer select-none flex flex-col justify-between ${
                  p.is_current_month 
                    ? 'bg-indigo-950/40 border-indigo-500/40 shadow-md ring-1 ring-indigo-500/20' 
                    : isExpanded
                      ? 'bg-slate-900 border-indigo-500/40 shadow-lg'
                      : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700 hover:bg-slate-900/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-white capitalize">{p.label}</span>
                      {p.is_current_month && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                          Mes actual
                        </span>
                      )}
                    </div>
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-indigo-400" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                    )}
                  </div>

                  {/* Projected Balance */}
                  <div className="mt-1">
                    <span className="text-[10px] text-slate-400 block">
                      {p.is_current_month ? 'Para el mes que viene tendrás:' : 'Dinero que deberías tener:'}
                    </span>
                    <span className="text-base font-black text-emerald-400">
                      {formatCurrency(p.accumulated_balance)}
                    </span>
                  </div>

                  {/* Commitments & details */}
                  <div className="mt-2 text-[11px] space-y-0.5 border-t border-slate-800/60 pt-1.5">
                    {p.is_current_month ? (
                      <>
                        <div className="flex items-center justify-between text-slate-400">
                          <span>Hoy en mano:</span>
                          <span className="font-semibold text-white">{formatCurrency(currentBalance)}</span>
                        </div>
                        <div className="flex items-center justify-between text-slate-400">
                          <span>Fijos a pagar:</span>
                          <span className="font-medium text-amber-300">−{formatCurrency(p.pending_commitments_current_month)}</span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-slate-400">
                          <span>Fijos + Cuotas:</span>
                          <span className="font-medium text-rose-300">−{formatCurrency(p.total_commitments)}</span>
                        </div>
                        {projectionMode === 'realistic' && (
                          <div className="flex items-center justify-between text-slate-400">
                            <span>Gastos Teóricos 3M:</span>
                            <span className="font-medium text-amber-300">−{formatCurrency(p.theoretical_variable_expense)}</span>
                          </div>
                        )}
                        {projectionMode !== 'runway' && (
                          <div className="flex items-center justify-between text-slate-400">
                            <span>Sueldo sumado:</span>
                            <span className="font-semibold text-emerald-400">+{formatCurrency(p.base_income)}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-slate-400 font-semibold pt-0.5 border-t border-slate-800/40">
                          <span>Variación neta:</span>
                          <span className={p.monthly_delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {p.monthly_delta >= 0 ? `+${formatCurrency(p.monthly_delta)}` : formatCurrency(p.monthly_delta)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Badges */}
                  <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      {p.fixed_expenses_items.length} Fijos
                    </span>
                    {hasCuotas ? (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                        {p.installments_items.length} Cuota{p.installments_items.length > 1 ? 's' : ''}
                      </span>
                    ) : (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                        0 Cuotas 🎉
                      </span>
                    )}
                  </div>
                </div>

                {/* Expanded Details */}
                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-slate-800 space-y-2 text-[11px] animate-fadeIn">
                    {hasCuotas && (
                      <div>
                        <p className="font-bold text-purple-300 text-[10px] uppercase mb-1">Cuotas Activas:</p>
                        <ul className="space-y-1">
                          {p.installments_items.map((it) => (
                            <li key={it.id} className="flex items-center justify-between bg-purple-950/30 p-1.5 rounded border border-purple-900/30">
                              <span className="truncate pr-1 text-slate-200">
                                {it.description} <span className="text-purple-300 font-mono">({it.current_number}/{it.total_installments})</span>
                              </span>
                              <span className="font-bold text-purple-200 shrink-0">
                                {formatCurrency(it.amount)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div>
                      <p className="font-bold text-slate-400 text-[10px] uppercase mb-1">Gastos Fijos:</p>
                      <ul className="space-y-0.5 text-slate-300">
                        {p.fixed_expenses_items.map((fe) => (
                          <li key={fe.id} className="flex items-center justify-between py-0.5">
                            <span className="truncate pr-1">{fe.name}</span>
                            <span className="font-mono text-slate-400">{formatCurrency(fe.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {projectionMode === 'realistic' && (
                      <div className="pt-1 border-t border-slate-800/60">
                        <p className="font-bold text-amber-300 text-[10px] uppercase mb-0.5">Gasto Teórico de Vida:</p>
                        <p className="text-slate-400 text-[10px]">
                          Estimación basada en promedio de los últimos 3 meses: <strong className="text-amber-200">{formatCurrency(p.theoretical_variable_expense)}</strong>
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import { 
  Landmark, 
  TrendingUp, 
  Calendar, 
  ChevronRight, 
  ChevronDown, 
  Sparkles, 
  CreditCard, 
  Pin, 
  ArrowRight, 
  CheckCircle2, 
  Edit3, 
  Save, 
  Info,
  Layers,
  ArrowUpRight,
  ShieldCheck,
  TrendingDown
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
import { formatCurrency, formatMonthName } from '../utils/format';

export default function CapitalProjectionCard({ currentMonth, onNavigateToTab, refreshKey }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [horizon, setHorizon] = useState(6); // 3, 6, 12 months
  const [includeSalary, setIncludeSalary] = useState(false); // Default to runway mode (money user should have)
  const [baseIncomeInput, setBaseIncomeInput] = useState('');
  const [isEditingBaseIncome, setIsEditingBaseIncome] = useState(false);
  const [isSavingIncome, setIsSavingIncome] = useState(false);
  const [expandedMonth, setExpandedMonth] = useState(null);

  const loadProjection = async (customIncome = null, customIncludeSalary = includeSalary) => {
    setLoading(true);
    try {
      const params = {
        month: currentMonth,
        months_ahead: horizon,
        include_salary: customIncludeSalary
      };
      if (customIncome !== null && customIncome !== '') {
        params.base_income = customIncome;
      } else if (baseIncomeInput && !isNaN(Number(baseIncomeInput))) {
        params.base_income = baseIncomeInput;
      }

      const res = await fetchCapitalProjection(params);
      if (res.success) {
        setData(res.data);
        if (!isEditingBaseIncome && res.data.base_income) {
          setBaseIncomeInput(String(res.data.base_income));
        }
      }
    } catch (err) {
      console.error('Error loading capital projection:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjection(null, includeSalary);
  }, [currentMonth, horizon, refreshKey]);

  const handleToggleIncludeSalary = (newVal) => {
    setIncludeSalary(newVal);
    loadProjection(null, newVal);
  };

  const handleSaveBaseIncome = async () => {
    const val = parseFloat(baseIncomeInput);
    if (isNaN(val) || val < 0) return;
    setIsSavingIncome(true);
    try {
      await saveSettings({ projected_base_income: val });
      await loadProjection(val, includeSalary);
      setIsEditingBaseIncome(false);
    } catch (err) {
      console.error('Error saving base income:', err);
    } finally {
      setIsSavingIncome(false);
    }
  };

  if (!data && loading) {
    return (
      <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 animate-pulse flex items-center justify-center min-h-[220px]">
        <div className="text-center">
          <Landmark className="w-8 h-8 text-indigo-400 mx-auto animate-bounce mb-2" />
          <p className="text-xs text-slate-400">Calculando dinero que deberías tener y proyección de capital...</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const currentBalance = data.current_balance || 0;
  const baseIncome = data.base_income || 0;
  const projections = data.projections || [];
  const endOfCurMonthBalance = data.end_of_current_month_balance !== undefined 
    ? data.end_of_current_month_balance 
    : (currentBalance - (data.pending_current_month || 0));

  // Next month calculation (first month ahead, index 1)
  const nextMonthProj = projections.length > 1 ? projections[1] : projections[0];
  const curMonthProj = projections[0] || {};
  const currentMonthFixed = curMonthProj.fixed_expenses_total || 0;
  const currentMonthInst = curMonthProj.installments_total || 0;

  // Chart data
  const chartData = projections.map(p => ({
    label: p.label,
    month: p.month,
    balance: Math.round(p.accumulated_balance),
    commitments: Math.round(p.total_commitments),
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
                Fijos + Cuotas
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Visualiza el dinero que te queda hoy y lo que deberías tener en los próximos meses descontando fijos y cuotas.
            </p>
          </div>
        </div>

        {/* Controls: Mode toggle & Horizon */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Mode toggle */}
          <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-slate-800 text-xs">
            <button
              onClick={() => handleToggleIncludeSalary(false)}
              className={`px-3 py-1 font-semibold rounded-lg transition-all ${
                !includeSalary
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Dinero Real Restante
            </button>
            <button
              onClick={() => handleToggleIncludeSalary(true)}
              className={`px-3 py-1 font-semibold rounded-lg transition-all ${
                includeSalary
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              + Sumar Sueldo Mensual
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

        {/* 3. Compromisos del Mes (Fijos + Cuotas) */}
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800/90 shadow-lg flex flex-col justify-between group hover:border-amber-500/30 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span className="font-semibold text-amber-300">Fijos + Cuotas del Mes</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
              Mes actual
            </span>
          </div>
          <div>
            <p className="text-2xl font-black text-amber-400 tracking-tight">
              {formatCurrency(currentMonthFixed + currentMonthInst)}
            </p>
            <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
              <span>Fijos: {formatCurrency(currentMonthFixed)}</span>
              <span>•</span>
              <span className="text-purple-300">Cuotas: {formatCurrency(currentMonthInst)}</span>
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] text-slate-400 flex items-center justify-between">
            <span>Pendientes: {formatCurrency(data.pending_current_month || 0)}</span>
            <button 
              onClick={() => onNavigateToTab && onNavigateToTab('fixed-expenses')}
              className="text-amber-400 hover:text-amber-300 font-medium"
            >
              Ver pagos ›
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
              {includeSalary ? (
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

      {/* Dynamic salary input banner if includeSalary is true */}
      {includeSalary && (
        <div className="my-3 p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs">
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

      {/* Fórmula explicativa y didáctica según el pedido del usuario */}
      <div className="my-4 p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-400 shrink-0">
            <Info className="w-4 h-4" />
          </div>
          <p className="text-slate-300">
            {!includeSalary ? (
              <>
                <span className="font-bold text-white">Evolución de tu dinero:</span>{' '}
                Hoy tienes <span className="text-emerald-400 font-semibold">{formatCurrency(currentBalance)}</span>. 
                Descontando fijos y cuotas de este mes (<span className="text-amber-300 font-semibold">−{formatCurrency(data.pending_current_month || 0)}</span>), 
                te quedan <span className="text-white font-bold">{formatCurrency(endOfCurMonthBalance)}</span> para el mes que viene. 
                Al siguiente mes te quedarán <span className="text-indigo-300 font-semibold">{formatCurrency(nextMonthProj?.accumulated_balance)}</span>, y así sucesivamente.
              </>
            ) : (
              <>
                <span className="font-bold text-white">Simulación con sueldo:</span>{' '}
                Sueldo (<span className="text-emerald-400 font-semibold">{formatCurrency(baseIncome)}</span>) −{' '}
                Gastos Fijos (<span className="text-slate-300 font-semibold">{formatCurrency(currentMonthFixed)}</span>) −{' '}
                Cuotas (<span className="text-purple-300 font-semibold">{formatCurrency(currentMonthInst)}</span>) ={' '}
                Ahorro mensual acumulado mes a mes.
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
              {!includeSalary 
                ? 'Muestra cuánto dinero tendrás a lo largo de los meses considerando sólo tus gastos fijos y cuotas.'
                : 'Muestra la acumulación de capital sumando el sueldo y restando fijos y cuotas.'}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-indigo-500/70 inline-block"></span>
              <span className="text-slate-300">Dinero que tendrás</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-rose-500/70 inline-block"></span>
              <span className="text-slate-300">Compromisos a pagar</span>
            </div>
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
                  <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.25}/>
                  <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
              <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
              <YAxis 
                stroke="#64748b" 
                fontSize={10} 
                tickLine={false}
                tickFormatter={(val) => `$${(val / 1000).toFixed(0)}k`} 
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
                  name === 'balance' ? 'Dinero que tendrás' : 'Compromisos a pagar'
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
                dataKey="commitments" 
                stroke="#f43f5e" 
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
            Haz clic en un mes para ver el detalle de cuotas y fijos
          </span>
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {projections.map((p, idx) => {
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
                          <span>Compromisos mes:</span>
                          <span className="font-medium text-rose-300">−{formatCurrency(p.total_commitments)}</span>
                        </div>
                        {includeSalary && (
                          <div className="flex items-center justify-between text-slate-400">
                            <span>Sueldo sumado:</span>
                            <span className="font-semibold text-emerald-400">+{formatCurrency(p.base_income)}</span>
                          </div>
                        )}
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

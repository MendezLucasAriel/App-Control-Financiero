import React from 'react';
import { 
  TrendingUp, 
  TrendingDown, 
  Wallet, 
  Pin,
  Calendar,
  PieChart as PieChartIcon,
  BarChart3,
  Landmark,
  AlertTriangle
} from 'lucide-react';
import { 
  PieChart, 
  Pie, 
  Cell, 
  ResponsiveContainer, 
  Tooltip, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Legend,
  AreaChart,
  Area
} from 'recharts';
import AntExpenseRadar from './AntExpenseRadar';
import RunwayCard from './RunwayCard';
import NetWorthStrip from './accounts/NetWorthStrip';
import PacingCard from './PacingCard.jsx';
import { formatMoney, formatMonthName } from '../utils/format';

const COLORS = [
  '#6366f1', '#10b981', '#f59e0b', '#ef4444', 
  '#06b6d4', '#ec4899', '#8b5cf6', '#14b8a6', 
  '#f97316', '#3b82f6', '#84cc16'
];

export default function DashboardView({ 
  analytics, 
  currentMonth, 
  currency = 'ARS',
  onCurrencyChange,
  refreshKey,
  onOpenAntExpense,
  onNavigateToTab 
}) {
  if (!analytics) return null;

  const { summary = {}, counterpart_summary: counterpart = {}, ant_metrics = {}, breakdowns = {}, history = [] } = analytics;
  const otherCurrency = currency === 'USD' ? 'ARS' : 'USD';

  const netBalance = summary.net_balance || 0;
  const isPositiveBalance = netBalance >= 0;
  const currentBalance = summary.current_balance !== undefined ? summary.current_balance : 0;

  // Pie chart data for expenses by category
  const expensePieData = breakdowns.expenses_by_category || [];
  // Bar chart data for income by subdivision
  const incomeBarData = breakdowns.income_by_subdivision || [];

  return (
    <div className="space-y-6">
      {/* Discreet Currency Selector Toolbar */}
      <div className="flex items-center justify-between pb-1">
        <span className="text-xs text-slate-400">
          Vista en <strong className="text-slate-200">{currency === 'USD' ? 'Dólares (USD)' : 'Pesos Argentinos (ARS)'}</strong>
        </span>
        <div className="flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => onCurrencyChange && onCurrencyChange('ARS')}
            className={`px-3 py-1 rounded-lg font-bold transition-all ${
              currency === 'ARS'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            ARS
          </button>
          <button
            type="button"
            onClick={() => onCurrencyChange && onCurrencyChange('USD')}
            className={`px-3 py-1 rounded-lg font-bold transition-all ${
              currency === 'USD'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            USD
          </button>
        </div>
      </div>

      {/* Hero Financial Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {/* 1. Dinero para el mes que viene / Dinero que deberías tener */}
        <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-950/70 via-slate-900/90 to-purple-950/40 border border-indigo-500/40 shadow-xl relative overflow-hidden flex flex-col justify-between group">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-indigo-200">
              {summary.is_current_month 
                ? 'Dinero Mes que Viene' 
                : summary.is_future_month 
                  ? 'Dinero que Deberías Tener' 
                  : 'Saldo al Cierre del Mes'}
            </span>
            <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              <Landmark className="w-4 h-4" />
            </div>
          </div>

          <div className="my-2">
            <div className="flex items-baseline justify-between gap-1 flex-wrap">
              <p className={`text-2xl font-black tracking-tight ${
                (summary.projected_month_balance || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}>
                {formatMoney(summary.projected_month_balance !== undefined ? summary.projected_month_balance : currentBalance, currency)}
              </p>
              <span className="text-[11px] font-mono font-medium text-slate-400 bg-slate-950/60 px-1.5 py-0.5 rounded border border-slate-800/80" title={`Saldo en ${otherCurrency}`}>
                {formatMoney(counterpart.projected_month_balance !== undefined ? counterpart.projected_month_balance : (counterpart.current_balance || 0), otherCurrency)}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1">
              {summary.is_current_month ? (
                <>
                  Hoy: <span className="font-semibold text-white">{formatMoney(currentBalance, currency)}</span> − fijos: <span className="text-amber-300 font-semibold">{formatMoney(summary.pending_fixed_expenses, currency)}</span>
                </>
              ) : summary.is_future_month ? (
                <span>Descontando fijos y cuotas asumidas</span>
              ) : (
                <span>Saldo real acumulado a este mes</span>
              )}
            </p>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>
              {summary.is_current_month ? 'Te quedará al fin de mes' : 'Saldo estimado'}
            </span>
            <span className="text-indigo-300 font-semibold font-mono text-[10px]">
              {summary.is_current_month ? 'Próx. Mes' : 'Proyectado'}
            </span>
          </div>
        </div>
        {/* 1. Total Ingresos */}
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Ingresos Totales</span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>

          <div className="my-2">
            <div className="flex items-baseline justify-between gap-1 flex-wrap">
              <p className="text-2xl font-black text-emerald-400 tracking-tight">
                {formatMoney(summary.total_income, currency)}
              </p>
              <span className="text-[11px] font-mono font-medium text-slate-400 bg-slate-950/60 px-1.5 py-0.5 rounded border border-slate-800/80" title={`Ingresos en ${otherCurrency}`}>
                {formatMoney(counterpart.total_income || 0, otherCurrency)}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {formatMonthName(currentMonth)}
            </p>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Sueldo + Ganancias extras</span>
            <button
              onClick={() => onNavigateToTab('transactions')}
              className="text-indigo-400 hover:text-indigo-300 font-medium inline-flex items-center gap-0.5"
            >
              Ver detalle ›
            </button>
          </div>
        </div>

        {/* 2. Total Gastos */}
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Gastos Totales</span>
            <div className="p-2 rounded-xl bg-red-500/10 text-red-400 border border-red-500/20">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>

          <div className="my-2">
            <div className="flex items-baseline justify-between gap-1 flex-wrap">
              <p className="text-2xl font-black text-red-400 tracking-tight">
                {formatMoney(summary.total_expenses, currency)}
              </p>
              <span className="text-[11px] font-mono font-medium text-slate-400 bg-slate-950/60 px-1.5 py-0.5 rounded border border-slate-800/80" title={`Gastos en ${otherCurrency}`}>
                {formatMoney(counterpart.total_expenses || 0, otherCurrency)}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400 flex-wrap">
              <span>Fijos: {formatMoney(summary.total_fixed_expenses, currency)}</span>
              <span>•</span>
              <span>Var: {formatMoney(summary.total_variable_expenses, currency)}</span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Incluye gastos hormiga</span>
            <button
              onClick={() => onNavigateToTab('fixed-expenses')}
              className="text-indigo-400 hover:text-indigo-300 font-medium inline-flex items-center gap-0.5"
            >
              Gastos Fijos ›
            </button>
          </div>
        </div>

        {/* 3. Balance Neto */}
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Saldo Neto (Mes)</span>
            <div className={`p-2 rounded-xl border ${
              isPositiveBalance 
                ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' 
                : 'bg-orange-500/10 text-orange-400 border-orange-500/20'
            }`}>
              <Wallet className="w-4 h-4" />
            </div>
          </div>

          <div className="my-2">
            <div className="flex items-baseline justify-between gap-1 flex-wrap">
              <p className={`text-2xl font-black tracking-tight ${
                isPositiveBalance ? 'text-white' : 'text-orange-400'
              }`}>
                {isPositiveBalance ? '+' : ''}{formatMoney(netBalance, currency)}
              </p>
              <span className="text-[11px] font-mono font-medium text-slate-400 bg-slate-950/60 px-1.5 py-0.5 rounded border border-slate-800/80" title={`Saldo neto en ${otherCurrency}`}>
                {((counterpart.net_balance || 0) >= 0 ? '+' : '')}{formatMoney(counterpart.net_balance || 0, otherCurrency)}
              </span>
            </div>
            <div className="flex items-center gap-1.5 mt-1">
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                isPositiveBalance 
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' 
                  : 'bg-red-500/15 text-red-300 border-red-500/30'
              }`}>
                {isPositiveBalance ? `Ahorro del ${summary.savings_rate}%` : 'Déficit este mes'}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Ingresos - Gastos</span>
            <span className="text-slate-400 font-mono text-[10px]">{currentMonth}</span>
          </div>
        </div>

        {/* 4. Estado Gastos Fijos */}
        <div className={`p-5 rounded-2xl bg-slate-900/90 border shadow-xl relative overflow-hidden flex flex-col justify-between ${
          summary.overdue_fixed_expenses > 0 ? 'border-rose-800/60' : 'border-slate-800'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Gastos Fijos del Mes</span>
            <div className={`p-2 rounded-xl border ${
              summary.overdue_fixed_expenses > 0
                ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
            }`}>
              {summary.overdue_fixed_expenses > 0 ? <AlertTriangle className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
            </div>
          </div>

          <div className="my-2">
            <div className="flex items-baseline justify-between gap-1 flex-wrap">
              <p className="text-2xl font-black text-slate-100 tracking-tight">
                {formatMoney(summary.total_fixed_expenses, currency)}
              </p>
              <span className="text-[11px] font-mono font-medium text-slate-400 bg-slate-950/60 px-1.5 py-0.5 rounded border border-slate-800/80" title={`Fijos en ${otherCurrency}`}>
                {formatMoney(counterpart.total_fixed_expenses || 0, otherCurrency)}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1 text-[11px] flex-wrap">
              <span className="text-emerald-400 font-semibold">Pagados: {formatMoney(summary.paid_fixed_expenses, currency)}</span>
              <span className="text-slate-500">•</span>
              <span className="text-amber-400 font-semibold">Pend: {formatMoney(summary.pending_fixed_expenses, currency)}</span>
              {summary.overdue_fixed_expenses > 0 && (
                <>
                  <span className="text-slate-500">•</span>
                  <span className="text-rose-400 font-bold flex items-center gap-0.5">
                    ⚠️ {summary.overdue_fixed_expenses} vencida{summary.overdue_fixed_expenses > 1 ? 's' : ''}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
            {summary.overdue_fixed_expenses > 0 ? (
              <span className="text-rose-400 font-semibold flex items-center gap-1">
                Atención: Pagos vencidos
              </span>
            ) : (
              <span className="text-slate-400">Vigencia histórica activa</span>
            )}
            <button
              onClick={() => onNavigateToTab('fixed-expenses')}
              className={`${summary.overdue_fixed_expenses > 0 ? 'text-rose-400 hover:text-rose-300' : 'text-amber-400 hover:text-amber-300'} font-medium inline-flex items-center gap-0.5`}
            >
              Controlar pagos ›
            </button>
          </div>
        </div>
      </div>

      <NetWorthStrip refreshKey={refreshKey} onNavigate={() => onNavigateToTab('accounts')} />

      {/* Ritmo y Control de Gasto Mensual (Pacing) */}
      <PacingCard
        currentMonth={currentMonth}
        currency={currency}
        refreshKey={refreshKey}
      />

      {/* Runway de Emergencia y Desendeudamiento */}
      <RunwayCard refreshKey={refreshKey} />

      {/* Radar de Gastos Hormiga */}
      <AntExpenseRadar antMetrics={ant_metrics} currency={currency} onOpenAntModal={onOpenAntExpense} />

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Desglose de Gastos por Categoría */}
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-xl">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <PieChartIcon className="w-4 h-4 text-indigo-400" />
              <h3 className="font-bold text-sm text-white">Desglose de Gastos por Categoría</h3>
            </div>
            <span className="text-xs text-slate-500">{formatMonthName(currentMonth)}</span>
          </div>

          {expensePieData.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-xs">
              No hay gastos registrados en este mes para graficar.
            </div>
          ) : (
            <div className="pt-4 flex flex-col sm:flex-row items-center gap-4">
              <div className="w-full sm:w-1/2 h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expensePieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={4}
                    >
                      {expensePieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip 
                      formatter={(val) => formatMoney(val, currency)} 
                      contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Legend List */}
              <div className="w-full sm:w-1/2 space-y-2 max-h-56 overflow-y-auto pr-2">
                {expensePieData.map((item, idx) => {
                  const pct = summary.total_expenses > 0 ? ((item.value / summary.total_expenses) * 100).toFixed(0) : 0;
                  return (
                    <div key={idx} className="flex items-center justify-between text-xs py-1">
                      <div className="flex items-center gap-2">
                        <div 
                          className="w-2.5 h-2.5 rounded-full shrink-0" 
                          style={{ backgroundColor: COLORS[idx % COLORS.length] }} 
                        />
                        <span className="text-slate-300 truncate max-w-[120px]">{item.name}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-white">{formatMoney(item.value, currency)}</span>
                        <span className="text-[10px] text-slate-500 ml-1">({pct}%)</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Ingresos por Subdivisión (Sueldo vs Irregular vs Inversiones) */}
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-xl">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-400" />
              <h3 className="font-bold text-sm text-white">Ingresos por Subdivisión</h3>
            </div>
            <span className="text-xs text-slate-500">Sueldo, Freelance, etc.</span>
          </div>

          {incomeBarData.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-xs">
              No hay ingresos registrados en este mes para graficar.
            </div>
          ) : (
            <div className="pt-4 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={incomeBarData} layout="vertical" margin={{ top: 5, right: 30, left: 40, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis 
                    type="number" 
                    tickFormatter={(val) => currency === 'USD' ? `US$${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}` : `$${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`} 
                    stroke="#64748b" 
                    fontSize={11} 
                  />
                  <YAxis type="category" dataKey="name" stroke="#94a3b8" fontSize={11} width={100} />
                  <Tooltip 
                    formatter={(val) => formatMoney(val, currency)} 
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }}
                  />
                  <Bar dataKey="value" fill="#10b981" radius={[0, 8, 8, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Historial Flujo de Fondos (Últimos 6 meses) */}
      {history && history.length > 0 && (
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-xl">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-400" />
              <h3 className="font-bold text-sm text-white">Evolución Histórica (Últimos 6 Meses)</h3>
            </div>
            <span className="text-xs text-slate-500">Ingresos vs Gastos con versión de fijos</span>
          </div>

          <div className="pt-6 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorInc" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.4}/>
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorExp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.4}/>
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                <YAxis 
                  tickFormatter={(val) => currency === 'USD' ? `US$${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}` : `$${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`} 
                  stroke="#64748b" 
                  fontSize={11} 
                />
                <Tooltip 
                  formatter={(val) => formatMoney(val, currency)}
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Area type="monotone" dataKey="income" name="Ingresos" stroke="#10b981" fillOpacity={1} fill="url(#colorInc)" strokeWidth={2} />
                <Area type="monotone" dataKey="expenses" name="Gastos Totales" stroke="#ef4444" fillOpacity={1} fill="url(#colorExp)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}

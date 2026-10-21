import React, { useState, useEffect } from 'react';
import {
  Target,
  Check,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Loader2,
  RotateCcw,
  Info,
  Wallet,
  BarChart3,
  Calculator,
  Landmark
} from 'lucide-react';
import { fetchPacing } from '../services/api';
import { formatMoney } from '../utils/format';

export default function PacingCard({ currentMonth, currency = 'ARS', refreshKey }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadPacing() {
      setLoading(true);
      try {
        const res = await fetchPacing({ month: currentMonth, currency });
        if (!isMounted) return;
        if (res && res.success) {
          setData(res.data);
          setError(null);
        } else {
          setError(res?.error || 'Error al obtener datos de ritmo de gasto');
        }
      } catch (err) {
        if (!isMounted) return;
        setError(err.message || 'Error de conexión con el servidor');
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadPacing();

    return () => {
      isMounted = false;
    };
  }, [currentMonth, currency, refreshKey, retryCount]);

  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center justify-center py-10 gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
          <span className="text-sm">Calculando ritmo de gasto y predicción...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Ritmo de Gasto y Predicción</h3>
              <p className="text-xs text-slate-400">No se pudieron cargar los datos de ritmo</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reintentar
          </button>
        </div>
        <p className="mt-3 text-xs text-rose-400">{error}</p>
      </div>
    );
  }

  if (!data) return null;

  const status = data.pacing?.status || 'under_control';
  let badgeConfig = {
    label: 'Ritmo bajo control',
    classes: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    icon: Check
  };
  if (status === 'warning') {
    badgeConfig = {
      label: 'Ritmo acelerado',
      classes: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
      icon: AlertTriangle
    };
  } else if (status === 'danger') {
    badgeConfig = {
      label: 'Riesgo de sobregiro',
      classes: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
      icon: AlertTriangle
    };
  }
  const StatusIcon = badgeConfig.icon;

  const daysElapsed = data.days?.elapsed ?? 0;
  const daysTotal = data.days?.total ?? 30;
  const daysPct = data.days?.progress_pct ?? 0;

  const accumulatedVar = data.variable_expenses?.accumulated ?? 0;
  const benchmark3m = data.variable_expenses?.benchmark_3m ?? null;
  const projectedVar = data.variable_expenses?.projected ?? 0;
  const deltaPct = data.pacing?.delta_pct;

  const isSmoothed = daysElapsed > 0 && daysElapsed <= 3 && benchmark3m !== null && benchmark3m > 0;

  // Calculate variable consumption progress percentage relative to benchmark or projected
  let varProgressPct = 0;
  if (benchmark3m && benchmark3m > 0) {
    varProgressPct = Math.round((accumulatedVar / benchmark3m) * 1000) / 10;
  } else if (projectedVar > 0) {
    varProgressPct = Math.round((accumulatedVar / projectedVar) * 1000) / 10;
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-800">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              Ritmo de Gasto y Predicción
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Proyección de cierre mensual y control de gastos variables frente a tu histórico
            </p>
          </div>
        </div>

        <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${badgeConfig.classes} self-start sm:self-center`}>
          <StatusIcon className="w-3.5 h-3.5" />
          <span>{badgeConfig.label}</span>
        </div>
      </div>

      {/* Thermometer / Pacing Bar */}
      <div className="bg-slate-950/40 rounded-xl p-4 border border-slate-800/80 my-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs mb-2">
          <span className="text-slate-300 font-medium">
            Día {daysElapsed} de {daysTotal} ({daysPct}% del mes transcurrido)
          </span>
          <span className="text-slate-400">
            {isSmoothed ? (
              <span className="text-indigo-400 font-medium">
                Suavizado primeros 3 días activo
                {deltaPct !== null && deltaPct !== undefined && ` (${deltaPct > 0 ? '+' : ''}${deltaPct}% vs histórico 3M)`}
              </span>
            ) : deltaPct !== null && deltaPct !== undefined ? (
              <span>
                Proyección variable{' '}
                <strong
                  className={
                    deltaPct > 15
                      ? 'text-rose-400'
                      : deltaPct > 0
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }
                >
                  {deltaPct > 0 ? '+' : ''}{deltaPct}%
                </strong>{' '}
                vs histórico 3M
              </span>
            ) : (
              <span className="text-slate-400">Proyección lineal sin histórico</span>
            )}
          </span>
        </div>

        {/* Progress Bar Container */}
        <div className="relative bg-slate-800 rounded-full h-3 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              status === 'danger'
                ? 'bg-rose-500'
                : status === 'warning'
                ? 'bg-amber-500'
                : 'bg-emerald-500'
            }`}
            style={{ width: `${Math.min(100, Math.max(0, varProgressPct))}%` }}
          />
          {/* Vertical indicator of calendar elapsed days */}
          <div
            className="absolute top-0 bottom-0 w-1 bg-white shadow-sm z-10 -ml-0.5 rounded-full"
            style={{ left: `${Math.min(100, Math.max(0, daysPct))}%` }}
            title={`Día actual: ${daysPct}% del mes`}
          />
        </div>

        {/* Legend */}
        <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2">
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-white" />
            <span>Avance del mes: {daysPct}%</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div
              className={`w-2 h-2 rounded-full ${
                status === 'danger'
                  ? 'bg-rose-500'
                  : status === 'warning'
                  ? 'bg-amber-500'
                  : 'bg-emerald-500'
              }`}
            />
            <span>
              Consumo variable: {varProgressPct}% {benchmark3m ? 'del benchmark' : 'proyectado'}
            </span>
          </div>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* 1. Variables a la fecha */}
        <div className="bg-slate-800/40 border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-medium">Variables a la fecha</span>
              <Wallet className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-lg font-bold text-white tracking-tight">
              {formatMoney(data.variable_expenses?.accumulated ?? 0, currency)}
            </p>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-800/60">
            Promedio: <span className="text-slate-300 font-medium">{formatMoney(data.variable_expenses?.daily_average ?? 0, currency)}/día</span>
          </p>
        </div>

        {/* 2. Proyección Cierre Mes */}
        <div className="bg-slate-800/40 border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-medium">Proyección Cierre Mes</span>
              <BarChart3 className="w-4 h-4 text-indigo-400" />
            </div>
            <p className="text-lg font-bold text-white tracking-tight">
              {formatMoney(data.total_monthly?.projected_total ?? 0, currency)}
            </p>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-800/60 truncate">
            Variables: <span className="text-slate-300 font-medium">{formatMoney(data.variable_expenses?.projected ?? 0, currency)}</span>
          </p>
        </div>

        {/* 3. Benchmark Histórico (3M) */}
        <div className="bg-slate-800/40 border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-medium">Benchmark Histórico (3M)</span>
              <Calculator className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-lg font-bold text-white tracking-tight">
              {benchmark3m !== null && benchmark3m !== undefined
                ? formatMoney(benchmark3m, currency)
                : 'Sin datos previos'}
            </p>
          </div>
          <div className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-800/60 flex items-center gap-1">
            {deltaPct !== null && deltaPct !== undefined ? (
              <>
                {deltaPct > 0 ? (
                  <TrendingUp
                    className={`w-3.5 h-3.5 ${
                      deltaPct > 15 ? 'text-rose-400' : 'text-amber-400'
                    }`}
                  />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span
                  className={`font-medium ${
                    deltaPct > 15
                      ? 'text-rose-400'
                      : deltaPct > 0
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {deltaPct > 0 ? '+' : ''}{deltaPct}% vs promedio
                </span>
              </>
            ) : (
              <>
                <Info className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-slate-400">Proyección lineal</span>
              </>
            )}
          </div>
        </div>

        {/* 4. Compromisos Fijos */}
        <div className="bg-slate-800/40 border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-xs font-medium">Compromisos Fijos</span>
              <Landmark className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-lg font-bold text-white tracking-tight">
              {formatMoney(data.fixed_commitments?.total ?? 0, currency)}
            </p>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-800/60 truncate">
            Fijos: <span className="text-slate-300 font-medium">{formatMoney(data.fixed_commitments?.fixed_expenses ?? 0, currency)}</span> + Cuotas: <span className="text-slate-300 font-medium">{formatMoney(data.fixed_commitments?.installments ?? 0, currency)}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import {
  Wallet,
  TrendingDown,
  TrendingUp,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Loader2,
  Info,
  BarChart3
} from 'lucide-react';
import { fetchRunway } from '../services/api';
import { formatMoney, formatDate, formatMonthName } from '../utils/format';

export default function RunwayCard({ refreshKey }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [mode, setMode] = useState('ars');
  const [expanded, setExpanded] = useState(false);
  const [showAllMonths, setShowAllMonths] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadRunway() {
      try {
        const res = await fetchRunway({ mode });
        if (!isMounted) return;
        if (res && res.success) {
          setData(res.data);
          setError(null);
        } else {
          setError(res?.error || 'Error al calcular runway de emergencia');
        }
      } catch (err) {
        if (!isMounted) return;
        setError(err.message || 'Error de conexión con el servidor');
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadRunway();

    return () => {
      isMounted = false;
    };
  }, [mode, refreshKey]);

  const projections = data?.monthly_commitments || data?.projections || data?.monthly_projections || [];
  const visibleProjections = showAllMonths ? projections : projections.slice(0, 8);

  const getStatusBadge = (status) => {
    switch (status) {
      case 'danger':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-500/10 border border-rose-500/20 text-rose-400">
            <TrendingDown className="w-3.5 h-3.5" />
            Crítico (&lt; 3 meses)
          </span>
        );
      case 'warning':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5" />
            Alerta (3 - 6 meses)
          </span>
        );
      case 'healthy':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <TrendingUp className="w-3.5 h-3.5" />
            Saludable (&gt; 6 meses)
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-800">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              Runway de Emergencia
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Pista de supervivencia financiera sin nuevos ingresos
            </p>
          </div>
        </div>

        {/* Selector de modo */}
        <div className="inline-flex p-1 bg-slate-950/60 rounded-xl border border-slate-800/80 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMode('ars')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              mode === 'ars'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Solo ARS
          </button>
          <button
            type="button"
            onClick={() => setMode('consolidated')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              mode === 'consolidated'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Consolidado (ARS + USD/USDT)
          </button>
        </div>
      </div>

      {/* Estado de carga */}
      {loading && (
        <div className="flex flex-col items-center justify-center py-12 text-slate-400 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
          <p className="text-sm">Calculando pista de supervivencia...</p>
        </div>
      )}

      {/* Estado de error */}
      {!loading && error && (
        <div className="my-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setMode(mode === 'ars' ? 'ars' : 'consolidated')}
            className="px-3 py-1 rounded-lg text-xs font-medium bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 transition-colors"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Métricas Principales */}
      {!loading && !error && data && (
        <div className="space-y-6 pt-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Métrica de meses y estado */}
            <div className="p-4 rounded-xl bg-slate-950/40 border border-slate-800/80 flex flex-col justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-400 tracking-wider uppercase">
                  Supervivencia Estimada
                </span>
                <div className="flex items-baseline gap-2 mt-2">
                  <span className="text-4xl sm:text-5xl font-extrabold text-white">
                    {typeof data.runway_months === 'number'
                      ? data.runway_months.toFixed(1)
                      : (data.runway_months ?? '—')}
                  </span>
                  <span className="text-sm font-medium text-slate-400">meses</span>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-800/60 flex flex-wrap items-center gap-2">
                {getStatusBadge(data.status)}
                <span className="text-xs text-slate-400">
                  {data.break_date
                    ? `Fecha estimada de quiebre: ${formatDate(data.break_date)}`
                    : 'Supervivencia cubierta (+24 meses)'}
                </span>
              </div>
            </div>

            {/* Métrica de capital líquido */}
            <div className="p-4 rounded-xl bg-slate-950/40 border border-slate-800/80 flex flex-col justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-400 tracking-wider uppercase">
                  Capital Líquido Disponible
                </span>
                <div className="text-2xl sm:text-3xl font-bold text-slate-100 mt-2">
                  {formatMoney(data.liquid_capital?.total_effective || 0, 'ARS')}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-800/60">
                {mode === 'consolidated' ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>ARS: <strong className="text-slate-200">{formatMoney(data.liquid_capital?.ars || 0, 'ARS')}</strong></span>
                    <span>USD: <strong className="text-slate-200">{formatMoney(data.liquid_capital?.usd || 0, 'USD')}</strong></span>
                    <span>USDT: <strong className="text-slate-200">{formatMoney(data.liquid_capital?.usdt || 0, 'USDT')}</strong></span>
                    {data.liquid_capital?.ccl_rate ? (
                      <span className="text-slate-500">CCL: ${data.liquid_capital.ccl_rate}</span>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Caja operativa inmediata en pesos argentinos.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Sección colapsable de Desendeudamiento y Compromisos */}
          {projections.length > 0 && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setExpanded(!expanded)}
                className="w-full flex items-center justify-between p-3.5 rounded-xl bg-slate-950/40 hover:bg-slate-950/70 border border-slate-800/80 transition-colors text-left"
              >
                <div className="flex items-center gap-2.5">
                  <BarChart3 className="w-4 h-4 text-indigo-400" />
                  <span className="text-sm font-semibold text-slate-200">
                    Compromisos y Desendeudamiento
                  </span>
                  <span className="text-xs text-slate-500">
                    ({projections.length} meses proyectados)
                  </span>
                </div>
                {expanded ? (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                )}
              </button>

              {expanded && (
                <div className="p-4 rounded-xl bg-slate-950/30 border border-slate-800/60 space-y-3">
                  <div className="flex items-start gap-2 text-xs text-slate-400">
                    <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    <p>
                      A medida que vencen las cuotas de tarjeta de crédito, el compromiso obligatorio disminuye progresivamente hasta reducirse a los gastos fijos puros.
                    </p>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="text-slate-400 border-b border-slate-800 bg-slate-950/50">
                          <th className="py-2.5 px-3 font-medium">Mes</th>
                          <th className="py-2.5 px-3 font-medium text-right">Gastos Fijos</th>
                          <th className="py-2.5 px-3 font-medium text-right">Cuotas Tarjeta</th>
                          <th className="py-2.5 px-3 font-medium text-right">Total Obligatorio</th>
                          <th className="py-2.5 px-3 font-medium text-right">Liquidez Restante</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {visibleProjections.map((p, idx) => {
                          const remaining = p.remaining_liquidity ?? p.remaining_capital ?? p.projected_balance ?? 0;
                          const total = p.total ?? p.total_commitments ?? 0;
                          const fixed = p.fixed_expenses || 0;
                          const paidFixed = (p.paid_fixed_expenses || 0) > 0;
                          const installments = p.installments || 0;
                          const paidInstallments = (p.paid_installments || 0) > 0;
                          const hasInstallments = installments > 0;

                          return (
                            <tr key={p.month || idx} className="hover:bg-slate-800/20 transition-colors">
                              <td className="py-2.5 px-3 font-medium text-slate-200 whitespace-nowrap">
                                {formatMonthName ? formatMonthName(p.month) : p.month}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {fixed === 0 && paidFixed ? (
                                  <span className="text-emerald-400 font-medium" title={`Pagado por anticipado: ${formatMoney(p.paid_fixed_expenses, 'ARS')}`}>
                                    $ 0 (Cubierto)
                                  </span>
                                ) : (
                                  <span className="text-slate-400">
                                    {formatMoney(fixed, 'ARS')}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {installments === 0 && paidInstallments ? (
                                  <span className="text-emerald-400 font-medium" title={`Cuota adelantada: ${formatMoney(p.paid_installments, 'ARS')}`}>
                                    $ 0 (Cubierto)
                                  </span>
                                ) : hasInstallments ? (
                                  <span className="text-amber-400/90 font-medium">
                                    {formatMoney(installments, 'ARS')}
                                  </span>
                                ) : (
                                  <span className="text-emerald-400/80 font-medium">
                                    $ 0 (Extinguido)
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                                {total === 0 && (paidFixed || paidInstallments) ? (
                                  <span className="text-emerald-400 font-medium">
                                    $ 0 (Cubierto)
                                  </span>
                                ) : (
                                  <span className="text-slate-200">
                                    {formatMoney(total, 'ARS')}
                                  </span>
                                )}
                              </td>
                              <td className={`py-2.5 px-3 text-right font-semibold whitespace-nowrap ${
                                remaining <= 0 ? 'text-rose-400' : 'text-slate-300'
                              }`}>
                                {formatMoney(remaining, 'ARS')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {projections.length > 8 && (
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setShowAllMonths(!showAllMonths)}
                        className="text-xs text-indigo-400 hover:text-indigo-300 font-medium transition-colors"
                      >
                        {showAllMonths
                          ? 'Mostrar primeros 8 meses'
                          : `Ver todos los meses proyectados (${projections.length})`}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

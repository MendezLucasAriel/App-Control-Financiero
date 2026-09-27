import React, { useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import { Loader2 } from 'lucide-react';
import { compareStrategy } from '../../services/api';
import { formatMoney, formatPct } from '../../utils/format';
import { allocationTypeLabel, TYPE_COLORS } from './labels';
import { ErrorBox } from './ui';

export default function StrategyComparison({
  strategy,
  strategies = [],
  base = 'USD',
  rateType = 'ccl',
  reloadToken = 0
}) {
  const [against, setAgainst] = useState('portfolio');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const otherStrategies = strategies.filter((s) => s.id !== strategy?.id);

  // Derive effective comparison target
  const isAgainstValid = against === 'portfolio' || otherStrategies.some((s) => String(s.id) === String(against));
  const effectiveAgainst = isAgainstValid ? against : 'portfolio';

  useEffect(() => {
    let cancelled = false;
    if (!strategy?.id) return;

    Promise.resolve().then(() => {
      if (!cancelled) {
        setLoading(true);
        setError(null);
      }
    });

    compareStrategy(strategy.id, { against: effectiveAgainst, base, rate_type: rateType })
      .then((res) => {
        if (cancelled) return;
        setLoading(false);
        if (!res?.success) {
          setError(res?.error || 'Error al obtener la comparación.');
          setData(null);
        } else {
          setData(res.data);
          setError(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoading(false);
        setError(err.message || 'Error de conexión al comparar estrategia.');
        setData(null);
      });

    return () => {
      cancelled = true;
    };
  }, [strategy?.id, effectiveAgainst, base, rateType, reloadToken]);

  const rows = data?.rows || [];

  // Helper for difference formatting
  const formatDiffValue = (val) => {
    if (val === null || val === undefined || Math.abs(val) < 0.005) {
      return formatMoney(0, base);
    }
    const absStr = formatMoney(Math.abs(val), base);
    return val > 0 ? `Comprar ${absStr}` : `Reducir ${absStr}`;
  };

  const getDiffColor = (diffPct) => {
    const absD = Math.abs(diffPct || 0);
    if (absD <= 2) return 'text-slate-300';
    if (absD <= 5) return 'text-amber-300';
    return 'text-rose-400';
  };

  // Build donut data for strategy mode
  const donutDataA = Object.entries(data?.by_type?.a || {})
    .map(([type, weight]) => ({
      type,
      name: allocationTypeLabel(type),
      value: weight,
      fill: TYPE_COLORS[type] || '#64748b'
    }))
    .filter((x) => x.value > 0);

  const donutDataB = Object.entries(data?.by_type?.b || {})
    .map(([type, weight]) => ({
      type,
      name: allocationTypeLabel(type),
      value: weight,
      fill: TYPE_COLORS[type] || '#64748b'
    }))
    .filter((x) => x.value > 0);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5">
      {/* Selector de comparación */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div>
          <h3 className="text-base font-bold text-white">Comparación</h3>
          <p className="text-xs text-slate-400">
            Compará los pesos de la estrategia contra tu cartera real o contra otra estrategia modelo.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs text-slate-400 whitespace-nowrap">Comparar contra:</label>
          <select
            value={effectiveAgainst}
            onChange={(e) => setAgainst(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            <option value="portfolio">Mi cartera real</option>
            {otherStrategies.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <ErrorBox message={error} />}

      {loading ? (
        <div className="p-12 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
          <span className="text-sm">Comparando asignaciones...</span>
        </div>
      ) : data ? (
        effectiveAgainst === 'portfolio' ? (
          /* ==================== MODO PORTFOLIO ==================== */
          <div className="space-y-5">
            {/* Total considerado */}
            <p className="text-xs text-slate-400">
              Total considerado:{' '}
              <strong className="text-slate-200 font-mono text-sm">
                {formatMoney(data.total, base)}
              </strong>{' '}
              (posiciones + liquidez de cuentas marcadas como cartera)
            </p>

            {/* Gráfico recharts */}
            {rows.length > 0 && (
              <div className="w-full">
                <ResponsiveContainer width="100%" height={Math.max(160, rows.length * 44)}>
                  <BarChart
                    layout="vertical"
                    data={rows}
                    margin={{ top: 5, right: 30, left: 10, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                    <XAxis
                      type="number"
                      unit="%"
                      tick={{ fill: '#94a3b8', fontSize: 11 }}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={110}
                      tick={{ fill: '#cbd5e1', fontSize: 12 }}
                    />
                    <Tooltip
                      formatter={(val, name) => [formatPct(val, { signed: false }), name]}
                      contentStyle={{
                        backgroundColor: '#090d16',
                        borderColor: '#334155',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: '#f8fafc'
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                    <Bar
                      dataKey="target_pct"
                      name="Objetivo"
                      fill="#64748b"
                      radius={[0, 4, 4, 0]}
                    />
                    <Bar
                      dataKey="actual_pct"
                      name="Real"
                      fill="#10b981"
                      radius={[0, 4, 4, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Tabla detallada */}
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-950/60 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                  <tr>
                    <th className="px-3.5 py-2.5">Bucket</th>
                    <th className="px-3.5 py-2.5 text-right">Objetivo</th>
                    <th className="px-3.5 py-2.5 text-right">Real</th>
                    <th className="px-3.5 py-2.5 text-right">Desvío</th>
                    <th className="px-3.5 py-2.5 text-right">Valor real</th>
                    <th className="px-3.5 py-2.5 text-right">Diferencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {rows.map((r) => {
                    const isUnassigned = r.key === 'unassigned';

                    return (
                      <tr
                        key={r.key}
                        className={`hover:bg-slate-800/30 transition ${
                          isUnassigned ? 'bg-slate-950/30' : ''
                        }`}
                      >
                        <td className="px-3.5 py-2.5 font-medium text-slate-200">
                          {isUnassigned ? (
                            <span
                              className="italic text-slate-400 cursor-help"
                              title="Posiciones o liquidez que la estrategia no contempla"
                            >
                              {r.label}
                            </span>
                          ) : (
                            r.label
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-slate-300">
                          {formatPct(r.target_pct, { signed: false })}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-slate-200 font-bold">
                          {formatPct(r.actual_pct, { signed: false })}
                        </td>
                        <td className={`px-3.5 py-2.5 text-right font-mono font-semibold ${getDiffColor(r.diff_pct)}`}>
                          {formatPct(r.diff_pct, { signed: true })}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-slate-300">
                          {formatMoney(r.actual_value, base)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold">
                          <span
                            className={
                              r.diff_value > 0.005
                                ? 'text-emerald-400'
                                : r.diff_value < -0.005
                                ? 'text-rose-400'
                                : 'text-slate-400'
                            }
                          >
                            {formatDiffValue(r.diff_value)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* ==================== MODO ESTRATEGIA ==================== */
          <div className="space-y-6">
            {/* Overlap badge */}
            <div className="flex items-center gap-3">
              <div
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 cursor-help"
                title="Porcentaje del portafolio que ambas estrategias asignan igual"
              >
                <span className="text-xs font-semibold">Overlap:</span>
                <span className="text-lg font-black text-indigo-200 font-mono">
                  {formatPct(data.overlap_pct, { signed: false })}
                </span>
              </div>
              <span className="text-xs text-slate-400">
                Porcentaje del portafolio que ambas estrategias asignan igual.
              </span>
            </div>

            {/* Donuts de desglose por tipo */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Donut A */}
              <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 text-center space-y-2">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                  {data.a?.name}
                </h4>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutDataA}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={40}
                        outerRadius={70}
                        stroke="#0f172a"
                        strokeWidth={2}
                      >
                        {donutDataA.map((entry, index) => (
                          <Cell key={`cell-a-${index}`} fill={entry.fill} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val) => [formatPct(val, { signed: false }), 'Peso']}
                        contentStyle={{
                          backgroundColor: '#090d16',
                          borderColor: '#334155',
                          borderRadius: '12px',
                          fontSize: '12px',
                          color: '#f8fafc'
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Donut B */}
              <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 text-center space-y-2">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                  {data.b?.name}
                </h4>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutDataB}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={40}
                        outerRadius={70}
                        stroke="#0f172a"
                        strokeWidth={2}
                      >
                        {donutDataB.map((entry, index) => (
                          <Cell key={`cell-b-${index}`} fill={entry.fill} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val) => [formatPct(val, { signed: false }), 'Peso']}
                        contentStyle={{
                          backgroundColor: '#090d16',
                          borderColor: '#334155',
                          borderRadius: '12px',
                          fontSize: '12px',
                          color: '#f8fafc'
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Tabla comparativa A vs B */}
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-950/60 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                  <tr>
                    <th className="px-3.5 py-2.5">Bucket</th>
                    <th className="px-3.5 py-2.5 text-right">{data.a?.name}</th>
                    <th className="px-3.5 py-2.5 text-right">{data.b?.name}</th>
                    <th className="px-3.5 py-2.5 text-right">Diferencia (pp)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {rows.map((r) => (
                    <tr key={r.key} className="hover:bg-slate-800/30 transition">
                      <td className="px-3.5 py-2.5 font-medium text-slate-200">{r.label}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-slate-300">
                        {formatPct(r.a_pct, { signed: false })}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-slate-300">
                        {formatPct(r.b_pct, { signed: false })}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 text-right font-mono font-semibold ${
                          r.diff_pct > 0
                            ? 'text-emerald-400'
                            : r.diff_pct < 0
                            ? 'text-rose-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {formatPct(r.diff_pct, { signed: true })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}

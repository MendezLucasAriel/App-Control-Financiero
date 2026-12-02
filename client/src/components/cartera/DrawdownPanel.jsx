import React, { useState } from 'react';
import {
  TrendingDown,
  AlertTriangle,
  History,
  Check,
  Info,
  X
} from 'lucide-react';
import { formatPct, formatDate } from '../../utils/format';

const THRESHOLD_OPTIONS = [1, 2, 5];
const LIMIT_OPTIONS = [5, 10];

function formatPpDelta(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  }).format(Math.abs(n));
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${formatted} pp`;
}

function isSameEpisode(a, b) {
  if (!a || !b) return false;
  return a.peak_date === b.peak_date && a.trough_date === b.trough_date;
}

export default function DrawdownPanel({
  drawdown,
  benchmarkLabel = 'Benchmark',
  hasBenchmark = false,
  range = '1a',
  minDdPct = 2,
  onMinDdPctChange,
  selectedEpisode = null,
  onSelectEpisode
}) {
  const [limit, setLimit] = useState(5);

  const kpis = drawdown?.kpis || {};
  const episodes = drawdown?.episodes || [];
  const visibleEpisodes = episodes.slice(0, limit);

  const currentDd = kpis.current_dd_pct;
  const isAtPeak = currentDd === 0 || (currentDd != null && currentDd > -0.001);
  const maxDd = kpis.max_dd_pct;
  const benchMaxDd = kpis.bench_max_dd_pct;
  const maxDdResistance = (maxDd != null && benchMaxDd != null)
    ? maxDd - benchMaxDd
    : null;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <TrendingDown className="w-4 h-4 text-rose-400" />
          <h2 className="text-sm font-semibold text-white">
            Riesgo &amp; Drawdown (&ldquo;Estómago de Cartera&rdquo;)
          </h2>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700/80">
            {drawdown?.peak_mode === 'all_time' ? 'Pico Histórico' : `Pico ${range}`}
          </span>
        </div>
        <span className="text-[11px] text-slate-500 flex items-center gap-1">
          <Info className="w-3.5 h-3.5 text-slate-500" />
          Calculado sobre TWR diario (inmune a depósitos y retiros)
        </span>
      </div>

      {/* 4 Risk KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Drawdown Actual */}
        <div className="bg-slate-950/70 border border-slate-800/90 rounded-xl p-3.5 space-y-1.5">
          <div className="text-[11px] text-slate-400 font-medium">Drawdown Actual</div>
          <div className={`text-xl font-bold tabular-nums ${
            currentDd == null ? 'text-slate-400' : isAtPeak ? 'text-emerald-400' : 'text-rose-400'
          }`}>
            {currentDd != null ? formatPct(currentDd) : '—'}
          </div>
          <div className="text-[11px] text-slate-400">
            {currentDd == null ? (
              'Sin datos'
            ) : isAtPeak ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                <Check className="w-3 h-3" />
                En máximo
              </span>
            ) : (
              <span>
                {kpis.current_days_since_peak} d desde el pico
                {kpis.current_peak_date ? ` (${formatDate(kpis.current_peak_date)})` : ''}
              </span>
            )}
          </div>
        </div>

        {/* 2. Max Drawdown del período vs Benchmark */}
        <div className="bg-slate-950/70 border border-slate-800/90 rounded-xl p-3.5 space-y-1.5">
          <div className="text-[11px] text-slate-400 font-medium">Max Drawdown ({range})</div>
          <div className={`text-xl font-bold tabular-nums ${
            maxDd == null ? 'text-slate-400' : maxDd < -0.001 ? 'text-rose-400' : 'text-emerald-400'
          }`}>
            {maxDd != null ? formatPct(maxDd) : '—'}
          </div>
          <div className="text-[11px] text-slate-400 space-y-0.5">
            <div>
              {kpis.max_dd_date ? `Piso: ${formatDate(kpis.max_dd_date)}` : 'Sin caídas registradas'}
            </div>
            {hasBenchmark && benchMaxDd != null && (
              <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                <span className="text-violet-300 truncate">{benchmarkLabel}: {formatPct(benchMaxDd)}</span>
                {maxDdResistance != null && (
                  <span className={`font-medium tabular-nums shrink-0 ${maxDdResistance >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {formatPpDelta(maxDdResistance)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 3. Mayor tiempo bajo el agua */}
        <div className="bg-slate-950/70 border border-slate-800/90 rounded-xl p-3.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400 font-medium">Mayor tiempo bajo el agua</span>
            {kpis.longest_underwater_status === 'ongoing' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium">
                En curso
              </span>
            )}
          </div>
          <div className="text-xl font-bold text-white tabular-nums">
            {kpis.longest_underwater_days > 0 ? `${kpis.longest_underwater_days} días` : '0 días'}
          </div>
          <div className="text-[11px] text-slate-400">
            {kpis.longest_underwater_peak_date ? (
              <>
                {formatDate(kpis.longest_underwater_peak_date)} →{' '}
                {kpis.longest_underwater_status === 'ongoing'
                  ? 'Hoy'
                  : formatDate(kpis.longest_underwater_end_date)}
              </>
            ) : (
              'Siempre en máximos'
            )}
          </div>
        </div>

        {/* 4. % de días bajo el agua + Recuperación promedio */}
        <div className="bg-slate-950/70 border border-slate-800/90 rounded-xl p-3.5 space-y-1.5">
          <div className="text-[11px] text-slate-400 font-medium">% días bajo el agua</div>
          <div className="text-xl font-bold text-white tabular-nums">
            {kpis.pct_days_underwater != null
              ? formatPct(kpis.pct_days_underwater, { signed: false, decimals: 1 })
              : '—'}
          </div>
          <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
            <span>Recup. promedio:</span>
            <span className="text-slate-200 font-medium tabular-nums">
              {kpis.avg_recovery_days != null ? `${kpis.avg_recovery_days} días` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Episodes Table Section */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Episodios de Drawdown
            </h3>
            <span className="text-[11px] text-slate-500">
              ({episodes.length} {episodes.length === 1 ? 'episodio' : 'episodios'} ≥ {minDdPct}%)
            </span>
            {selectedEpisode && (
              <button
                type="button"
                onClick={() => onSelectEpisode?.(null)}
                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 transition"
              >
                <X className="w-3 h-3" />
                Quitar resalte
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Threshold control */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500">Umbral:</span>
              <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                {THRESHOLD_OPTIONS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onMinDdPctChange?.(t)}
                    className={`px-2 py-0.5 text-[11px] rounded-md font-medium transition ${
                      minDdPct === t
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    ≥ {t}%
                  </button>
                ))}
              </div>
            </div>

            {/* Limit control */}
            <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
              {LIMIT_OPTIONS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setLimit(n)}
                  className={`px-2 py-0.5 text-[11px] rounded-md font-medium transition ${
                    limit === n
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Top {n}
                </button>
              ))}
            </div>
          </div>
        </div>

        {visibleEpisodes.length === 0 ? (
          <div className="text-xs text-slate-400 bg-slate-950/60 border border-dashed border-slate-800 rounded-xl p-5 text-center">
            No se registraron episodios con caída ≥ {minDdPct}% en este período.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2.5 w-8">#</th>
                  <th className="px-3 py-2.5 text-right">Caída Máx.</th>
                  <th className="px-3 py-2.5 text-right">Vs. Benchmark</th>
                  <th className="px-3 py-2.5">Pico</th>
                  <th className="px-3 py-2.5">Piso</th>
                  <th className="px-3 py-2.5">Recuperación</th>
                  <th className="px-3 py-2.5 text-right">Días caída</th>
                  <th className="px-3 py-2.5 text-right">Bajo el agua</th>
                  <th className="px-3 py-2.5 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {visibleEpisodes.map((ep, idx) => {
                  const selected = isSameEpisode(selectedEpisode, ep);
                  const benchVal = ep.benchmark_dd_pct;
                  return (
                    <tr
                      key={`${ep.peak_date}-${ep.trough_date}`}
                      onClick={() => onSelectEpisode?.(selected ? null : ep)}
                      className={`cursor-pointer transition ${
                        selected
                          ? 'bg-rose-500/15 hover:bg-rose-500/20'
                          : 'hover:bg-slate-800/40'
                      }`}
                      title="Hacé clic para resaltar este episodio en el gráfico Drawdown"
                    >
                      <td className="px-3 py-2.5 text-slate-500 tabular-nums font-medium">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-rose-400 tabular-nums">
                        {formatPct(ep.max_dd_pct)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {benchVal != null ? (
                          <span className={benchVal >= 0 ? 'text-emerald-300' : 'text-violet-300'}>
                            {formatPct(benchVal)}
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-300 whitespace-nowrap tabular-nums">
                        {formatDate(ep.peak_date)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-300 whitespace-nowrap tabular-nums">
                        {formatDate(ep.trough_date)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-300 whitespace-nowrap tabular-nums">
                        {ep.recovery_date ? formatDate(ep.recovery_date) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums whitespace-nowrap">
                        {ep.days_to_trough} d
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-200 font-medium tabular-nums whitespace-nowrap">
                        {ep.days_underwater} d
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {ep.status === 'ongoing' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <AlertTriangle className="w-3 h-3" />
                            En curso
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            <Check className="w-3 h-3" />
                            Recuperado
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

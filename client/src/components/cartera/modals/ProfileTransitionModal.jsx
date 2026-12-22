import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Calculator, ArrowRight, Info } from 'lucide-react';
import {
  ModalShell,
  SegmentedControl,
  ErrorBox,
  WarningBox,
  secondaryButtonClass
} from '../../common/ui';
import { formatMoney, formatPct } from '../../../utils/format';
import { fetchCarteraProfileTransition } from '../../../services/api';

const STATUS_PILL = {
  underweight: { label: 'Subponderado', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  in_band: { label: 'En banda', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  overweight: { label: 'Sobreponderado', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' }
};

function ActionCell({ action, deltaAmount, base }) {
  if (action === 'buy') {
    return (
      <span className="font-mono font-semibold text-emerald-400">
        Comprar +{formatMoney(deltaAmount, base)}
      </span>
    );
  }
  if (action === 'sell') {
    return (
      <span className="font-mono font-semibold text-rose-400">
        Vender {formatMoney(deltaAmount, base)}
      </span>
    );
  }
  return <span className="text-slate-500">Mantener</span>;
}

export default function ProfileTransitionModal({
  profileId,
  profileName,
  base = 'USD',
  rateType = 'ccl',
  excludeTactical = false,
  includeDiscarded = false,
  onClose
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('blocks'); // 'blocks' | 'assets'

  const loadTransition = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCarteraProfileTransition(profileId, {
        base,
        rate_type: rateType,
        exclude_tactical: excludeTactical,
        include_discarded: includeDiscarded
      });
      if (res.success) {
        setData(res.data);
        setWarnings(res.warnings || []);
      } else {
        setError(res.error || 'No se pudo calcular la transición.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [profileId, base, rateType, excludeTactical, includeDiscarded]);

  useEffect(() => {
    loadTransition();
  }, [loadTransition]);

  const summary = data?.summary || null;
  const blocks = data?.blocks || [];
  const assetRows = data?.assets || [];

  return (
    <ModalShell
      title={`Simulador de Transición → ${profileName}`}
      onClose={onClose}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {error && <ErrorBox message={error} />}
        <WarningBox items={warnings} />

        <div className="rounded-xl bg-slate-800/40 border border-slate-800 px-3.5 py-2.5 text-xs text-slate-300 flex items-center gap-2">
          <Calculator className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            Compara tu <strong>cartera real hoy</strong> contra las bandas y pesos objetivo de <strong>{profileName}</strong> sin modificar ninguna operación ni tu perfil activo.
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
          </div>
        ) : summary ? (
          <>
            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">Cartera evaluada</div>
                <div className="text-base font-mono font-bold text-white mt-0.5">
                  {formatMoney(summary.total_value_base, summary.base)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">Total a Comprar</div>
                <div className="text-base font-mono font-bold text-emerald-400 mt-0.5">
                  +{formatMoney(summary.total_buy_base, summary.base)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">Total a Vender / Reducir</div>
                <div className="text-base font-mono font-bold text-rose-400 mt-0.5">
                  -{formatMoney(summary.total_sell_base, summary.base)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">Rotación estimada</div>
                <div className="text-base font-mono font-bold text-amber-300 mt-0.5">
                  {summary.turnover_pct != null ? `${summary.turnover_pct.toFixed(1)}%` : '—'}
                </div>
                <div className="text-[10px] font-mono text-slate-500">
                  {formatMoney(summary.turnover_base, summary.base)}
                </div>
              </div>
            </div>

            {summary.has_model_weights && (
              <div className="flex items-center justify-between gap-2">
                <SegmentedControl
                  value={tab}
                  onChange={setTab}
                  options={[
                    { value: 'blocks', label: `Por Bloque (${blocks.length})` },
                    { value: 'assets', label: `Por Activo Modelo (${assetRows.length})` }
                  ]}
                />
                <span className="text-[11px] text-slate-400 font-mono">
                  Suma pesos modelo: {summary.sum_model_weight_pct?.toFixed(1)}%
                </span>
              </div>
            )}

            {tab === 'blocks' ? (
              <div className="overflow-x-auto border border-slate-800 rounded-xl">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-900 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">Bloque</th>
                      <th className="px-3 py-2.5 text-right">Actual ({summary.base})</th>
                      <th className="px-3 py-2.5 text-right">Actual %</th>
                      <th className="px-3 py-2.5 text-right">Objetivo %</th>
                      <th className="px-3 py-2.5 text-right">Δ %</th>
                      <th className="px-3 py-2.5">Estado</th>
                      <th className="px-3 py-2.5 text-right">Acción sugerida</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {blocks.map((b) => {
                      const pill = STATUS_PILL[b.status] || STATUS_PILL.in_band;
                      return (
                        <tr key={b.id ?? 'unclassified'} className={b.is_unclassified ? 'bg-amber-500/5' : ''}>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: b.color || '#64748b' }}
                              />
                              <span className="font-semibold text-white">{b.name}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-200 whitespace-nowrap">
                            {formatMoney(b.actual_value_base, summary.base)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                            {formatPct(b.actual_pct, { signed: false })}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-200 whitespace-nowrap">
                            {formatPct(b.target_pct, { signed: false })}
                          </td>
                          <td className={`px-3 py-2.5 text-right font-mono whitespace-nowrap ${b.delta_pct_to_target > 0 ? 'text-emerald-400' : b.delta_pct_to_target < 0 ? 'text-rose-400' : 'text-slate-500'}`}>
                            {b.delta_pct_to_target > 0 ? '+' : ''}{b.delta_pct_to_target?.toFixed(1)}%
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${pill.cls}`}>
                              {pill.label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <ActionCell action={b.action} deltaAmount={b.delta_amount_base} base={summary.base} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-800 rounded-xl">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-900 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">Activo</th>
                      <th className="px-3 py-2.5">Bloque</th>
                      <th className="px-3 py-2.5 text-right">Actual %</th>
                      <th className="px-3 py-2.5 text-right">Modelo %</th>
                      <th className="px-3 py-2.5 text-right">Δ %</th>
                      <th className="px-3 py-2.5 text-right">Acción sugerida</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {assetRows.map((a) => (
                      <tr key={a.asset_id}>
                        <td className="px-3 py-2">
                          <div className="font-mono font-bold text-white">{a.ticker}</div>
                          <div className="text-[11px] text-slate-400 truncate max-w-[180px]">{a.name}</div>
                        </td>
                        <td className="px-3 py-2 text-slate-400">{a.category_name}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatPct(a.actual_pct, { signed: false })}</td>
                        <td className="px-3 py-2 text-right font-mono text-white font-semibold">
                          {formatPct(a.model_weight_pct, { signed: false })}
                        </td>
                        <td className={`px-3 py-2 text-right font-mono ${a.delta_pct_to_target > 0 ? 'text-emerald-400' : a.delta_pct_to_target < 0 ? 'text-rose-400' : 'text-slate-500'}`}>
                          {a.delta_pct_to_target > 0 ? '+' : ''}{a.delta_pct_to_target?.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <ActionCell action={a.action} deltaAmount={a.delta_amount_base} base={summary.base} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!summary.has_model_weights && (
              <div className="rounded-xl bg-slate-800/40 border border-slate-800 px-3 py-2 text-[11px] text-slate-400 flex items-center gap-2">
                <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>
                  Tip: si cargás pesos modelo (%) en <strong>Activos y Modelo</strong>, también vas a ver el detalle de compra/venta activo por activo.
                </span>
              </div>
            )}
          </>
        ) : null}

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            <ArrowRight className="w-3.5 h-3.5" />
            Cerrar
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

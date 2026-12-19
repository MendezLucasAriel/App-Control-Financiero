import React, { useEffect, useState } from 'react';
import { X, Loader2, History, Landmark, Layers, AlertTriangle } from 'lucide-react';
import {
  formatMoney,
  formatQuantity,
  formatPct,
  formatDate
} from '../../utils/format';
import { amountColor, ErrorBox, inputClass, secondaryButtonClass } from '../common/ui';
import { assetClassLabel, convictionMeta, DEFAULT_CATEGORY_COLOR } from './labels';
import { CallBadge, PriceCell } from './MetricCells';
import {
  fetchCarteraTrades,
  upsertCustodyExclusion,
  deleteCustodyExclusion
} from '../../services/api';

export default function PositionDrawer({
  row,
  base,
  custodyGroups = [],
  onClose,
  onCustodyChanged
}) {
  const [trades, setTrades] = useState([]);
  const [loadingTrades, setLoadingTrades] = useState(true);
  const [savingKey, setSavingKey] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingTrades(true);
      try {
        const res = await fetchCarteraTrades({ asset_id: row.asset_id });
        if (active && res.success) {
          setTrades(res.data || []);
        }
      } catch {
        // Ignore transient trade fetch error
      } finally {
        if (active) setLoadingTrades(false);
      }
    }
    if (row?.asset_id) load();
    return () => { active = false; };
  }, [row?.asset_id]);

  if (!row) return null;

  const handleAssignCustody = async (sp, groupIdStr) => {
    const key = `${sp.listing_id}:${sp.account_id}`;
    setSavingKey(key);
    setError(null);
    try {
      let res;
      if (!groupIdStr) {
        res = await deleteCustodyExclusion(sp.listing_id, sp.account_id);
      } else {
        res = await upsertCustodyExclusion({
          listing_id: sp.listing_id,
          account_id: sp.account_id,
          custody_group_id: Number(groupIdStr)
        });
      }
      if (res.success) {
        if (onCustodyChanged) await onCustodyChanged();
      } else {
        setError(res.error || 'No se pudo actualizar la custodia.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-2xl h-full bg-slate-900 border-l border-slate-800 shadow-2xl overflow-y-auto flex flex-col">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-6 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono text-lg font-bold text-white">{row.ticker}</span>
              <span className="text-xs px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700">
                {assetClassLabel(row.asset_class)}
              </span>
              {row.category && (
                <span className="inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-md bg-slate-800/80 text-slate-200 border border-slate-700/70">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: row.category.color || DEFAULT_CATEGORY_COLOR }}
                  />
                  {row.category.name}
                </span>
              )}
              {(() => {
                const cm = convictionMeta(row.conviction_tier);
                return cm ? (
                  <span className={`text-xs px-2 py-0.5 rounded-md font-semibold border ${cm.badgeClass}`}>
                    {cm.label}
                  </span>
                ) : null;
              })()}
            </div>
            <p className="text-sm text-slate-400 mt-1 truncate">{row.name}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <CallBadge myCall={row.my_call} suggestion={row.llm_suggestion} />
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
              title="Cerrar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {error && <ErrorBox message={error} />}

          {/* Consolidated KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Valor actual</div>
              <div className="text-base font-bold font-mono text-white mt-0.5">
                {formatMoney(row.value_base, base)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Peso {row.weight !== null ? formatPct(row.weight * 100, { signed: false }) : '—'}
              </div>
            </div>

            <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">PPP unitario</div>
              <div className="text-base font-bold font-mono text-slate-100 mt-0.5">
                {formatMoney(row.avg_price_base, base, { maxDecimals: row.avg_price_base < 1 ? 6 : 2 })}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Costo {formatMoney(row.cost_base, base)}
              </div>
            </div>

            <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Tenencia total</div>
              <div className="text-base font-bold font-mono text-slate-100 mt-0.5">
                {formatQuantity(row.quantity)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {row.positions?.length || 0} {row.positions?.length === 1 ? 'cuenta' : 'cuentas'}
              </div>
            </div>

            <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Resultado</div>
              <div className={`text-base font-bold font-mono mt-0.5 ${amountColor(row.unrealized_pnl_base)}`}>
                {formatMoney(row.unrealized_pnl_base, base)}
              </div>
              <div className={`text-[11px] font-mono mt-0.5 ${amountColor(row.unrealized_return)}`}>
                {row.unrealized_return !== null ? formatPct(row.unrealized_return * 100) : '—'}
              </div>
            </div>
          </div>

          {row.price && (
            <div className="flex items-center justify-between bg-slate-800/40 border border-slate-800 rounded-xl px-4 py-2.5">
              <span className="text-xs text-slate-400">Cotización vigente</span>
              <PriceCell price={row.price} />
            </div>
          )}

          {row.my_thesis && (
            <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-3.5 space-y-1">
              <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-emerald-400" />
                Tesis de inversión
              </div>
              <p className="text-xs text-slate-400 whitespace-pre-line leading-relaxed">{row.my_thesis}</p>
            </div>
          )}

          {row.exit_rule && (
            <div className="bg-amber-500/5 border border-amber-500/25 rounded-xl p-3.5 space-y-1">
              <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                Regla de salida / recorte
              </div>
              <p className="text-xs text-amber-100/80 whitespace-pre-line leading-relaxed">{row.exit_rule}</p>
            </div>
          )}

          {/* Breakdown by Broker + DCA Cycle */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5 text-emerald-400" />
              Desglose por broker y ciclo DCA actual
            </h4>
            <div className="space-y-3">
              {(row.positions || []).map((sp) => {
                const key = `${sp.listing_id}:${sp.account_id}`;
                const isSaving = savingKey === key;
                return (
                  <div key={key} className="bg-slate-800/40 border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-white">{sp.account_name}</span>
                        <span className="ml-2 text-xs font-mono text-slate-400">
                          {sp.ticker} · {sp.currency}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700/60">
                          Broker: {sp.weight_account !== null ? formatPct(sp.weight_account * 100, { signed: false }) : '—'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700/60">
                          Cartera: {sp.weight_total !== null ? formatPct(sp.weight_total * 100, { signed: false }) : '—'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 block">Cantidad</span>
                        <span className="font-mono text-slate-200">{formatQuantity(sp.quantity)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">PPP ({sp.currency})</span>
                        <span className="font-mono font-semibold text-slate-100">
                          {formatMoney(sp.avg_price, sp.currency, { maxDecimals: sp.avg_price < 1 ? 6 : 2 })}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Costo ({base})</span>
                        <span className="font-mono text-slate-300">{formatMoney(sp.cost_base, base)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Valor ({base})</span>
                        <span className="font-mono font-semibold text-white">{formatMoney(sp.value_base, base)}</span>
                      </div>
                    </div>

                    {/* DCA Cycle strip */}
                    {sp.buy_count > 0 && (
                      <div className="bg-slate-900/70 border border-slate-800 rounded-lg px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                        <span className="text-slate-300 font-medium">
                          Ciclo DCA actual: <strong className="text-emerald-400">{sp.buy_count}</strong> {sp.buy_count === 1 ? 'compra' : 'compras'}
                        </span>
                        <span className="font-mono text-slate-400">
                          Mín {formatMoney(sp.min_buy_price, sp.currency, { maxDecimals: sp.min_buy_price < 1 ? 6 : 2 })} – Máx {formatMoney(sp.max_buy_price, sp.currency, { maxDecimals: sp.max_buy_price < 1 ? 6 : 2 })}
                        </span>
                        {sp.first_buy_date && (
                          <span className="text-[11px] text-slate-500">
                            {formatDate(sp.first_buy_date)}
                            {sp.last_buy_date && sp.last_buy_date !== sp.first_buy_date ? ` → ${formatDate(sp.last_buy_date)}` : ''}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Custody assignment */}
                    {custodyGroups.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                        <span className="text-[11px] text-slate-400 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                          ¿Esta posición es de un tercero en custodia?
                        </span>
                        <div className="flex items-center gap-2">
                          <select
                            defaultValue=""
                            disabled={isSaving}
                            onChange={(e) => {
                              if (e.target.value) handleAssignCustody(sp, e.target.value);
                            }}
                            className={`${inputClass} !py-1 !text-xs !w-44`}
                          >
                            <option value="">Asignar a custodia…</option>
                            {custodyGroups.map((g) => (
                              <option key={g.id} value={g.id}>{g.name}</option>
                            ))}
                          </select>
                          {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Recent Trades */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-emerald-400" />
              Operaciones del activo ({trades.length})
            </h4>
            {loadingTrades ? (
              <div className="flex justify-center py-6">
                <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
              </div>
            ) : trades.length === 0 ? (
              <p className="text-xs text-slate-500">Sin operaciones registradas.</p>
            ) : (
              <div className="border border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-xs text-left text-slate-300">
                  <thead className="bg-slate-800/60 text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Fecha</th>
                      <th className="px-3 py-2">Tipo</th>
                      <th className="px-3 py-2">Cuenta</th>
                      <th className="px-3 py-2 text-right">Cant.</th>
                      <th className="px-3 py-2 text-right">Precio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {trades.slice(0, 15).map((t) => (
                      <tr key={t.id} className="hover:bg-slate-800/30">
                        <td className="px-3 py-2 font-mono text-slate-400">{formatDate(t.date)}</td>
                        <td className="px-3 py-2">
                          <span className={`font-semibold ${t.trade_type === 'buy' ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {t.trade_type === 'buy' ? 'Compra' : 'Venta'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-300">{t.account_name}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatQuantity(t.quantity)}</td>
                        <td className="px-3 py-2 text-right font-mono">
                          {formatMoney(t.price, t.currency, { maxDecimals: t.price < 1 ? 6 : 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 bg-slate-900/95 border-t border-slate-800 px-6 py-3 flex justify-end">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

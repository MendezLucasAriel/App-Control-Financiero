import React from 'react';
import {
  X,
  Landmark,
  Layers
} from 'lucide-react';
import { amountColor } from '../common/ui';
import { formatMoney, formatPct, formatQuantity } from '../../utils/format';
import {
  DEFAULT_CATEGORY_COLOR,
  assetClassLabel,
  LLM_DISCLAIMER
} from './labels';
import { CallBadge, ConsensusBar } from './MetricCells';

export default function PositionDrawer({
  isOpen = false,
  onClose,
  row,
  base = 'USD',
  accountTotals = new Map()
}) {
  if (!isOpen || !row) return null;

  const positions = row.positions || [];
  const fundamentals = row.fundamentals || {};
  const weightPct = row.weight !== null && row.weight !== undefined ? row.weight * 100 : null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
        <div className="w-screen max-w-lg bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col justify-between overflow-y-auto">
          {/* Header */}
          <div className="p-6 border-b border-slate-800 bg-slate-900/90 sticky top-0 z-10 backdrop-blur-md">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                {row.category && (
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 shadow-sm"
                    style={{
                      backgroundColor: row.category.color || DEFAULT_CATEGORY_COLOR
                    }}
                    title={row.category.name}
                  />
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl font-bold font-mono text-white tracking-tight">
                      {row.ticker}
                    </h3>
                    <span className="text-[11px] font-medium bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full border border-slate-700">
                      {assetClassLabel(row.asset_class)}
                    </span>
                  </div>
                  <p className="text-sm text-slate-400 mt-0.5" title={row.name}>
                    {row.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                title="Cerrar panel"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Body Content */}
          <div className="p-6 space-y-6 flex-1">
            {/* 1. Tarjeta Resumen Financiero */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Rendimiento en Cartera
                </span>
                {weightPct !== null && (
                  <span className="text-xs font-mono font-medium text-slate-300 bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-700/60">
                    {formatPct(weightPct, { signed: false, decimals: 1 })} del total
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="text-[11px] text-slate-400">Valor de Mercado</div>
                  <div className="text-xl font-bold font-mono text-white mt-0.5">
                    {formatMoney(row.value_base, base)}
                    {row.price_missing && (
                      <span className="ml-1 text-[10px] text-amber-300 font-sans font-medium">
                        (a costo)
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400">P&L No Realizado</div>
                  <div className="text-xl font-bold font-mono mt-0.5 flex items-baseline gap-1.5">
                    {row.unrealized_pnl_base !== null && row.unrealized_pnl_base !== undefined ? (
                      <>
                        <span className={amountColor(row.unrealized_pnl_base)}>
                          {formatMoney(row.unrealized_pnl_base, base)}
                        </span>
                        <span className={`text-xs font-semibold ${amountColor(row.unrealized_pnl_base)}`}>
                          {formatPct(row.unrealized_return * 100)}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400">Costo Histórico Total</div>
                  <div className="text-sm font-mono font-medium text-slate-300 mt-0.5">
                    {row.cost_base !== null && row.cost_base !== undefined
                      ? formatMoney(row.cost_base, base)
                      : '—'}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400">Cantidad Total</div>
                  <div className="text-sm font-mono font-medium text-slate-300 mt-0.5">
                    {formatQuantity(row.quantity)}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Desglose por Cuenta / Broker */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider">
                <Landmark className="w-4 h-4 text-emerald-400" />
                <span>Desglose por Cuenta ({positions.length})</span>
              </div>

              {positions.length === 0 ? (
                <p className="text-xs text-slate-500">Sin cuentas registradas para esta posición.</p>
              ) : (
                <div className="space-y-2.5">
                  {positions.map((pos, idx) => {
                    const accTotal = accountTotals.get(pos.account_id) || 0;
                    const posVal = pos.value !== null && pos.value !== undefined ? pos.value : pos.cost_basis;
                    const platformWeight = accTotal > 0 && posVal !== null ? posVal / accTotal : null;

                    return (
                      <div
                        key={idx}
                        className="bg-slate-800/40 border border-slate-800 rounded-xl p-3.5 space-y-2 hover:border-slate-700 transition"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-slate-100">
                              {pos.account_name}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 bg-slate-900/60 px-1.5 py-0.5 rounded border border-slate-750">
                              {pos.currency}
                            </span>
                          </div>
                          {platformWeight !== null && (
                            <span className="text-[11px] font-mono text-slate-400">
                              {formatPct(platformWeight * 100, { signed: false, decimals: 1 })} de la cuenta
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t border-slate-800/60">
                          <div>
                            <span className="text-[10px] text-slate-400 block">Cantidad</span>
                            <span className="font-mono text-slate-200">
                              {formatQuantity(pos.quantity)}
                            </span>
                          </div>

                          <div>
                            <span className="text-[10px] text-slate-400 block">PPP (Costo medio)</span>
                            <span className="font-mono text-slate-200">
                              {pos.avg_price !== null ? formatMoney(pos.avg_price, pos.currency) : '—'}
                            </span>
                          </div>

                          <div>
                            <span className="text-[10px] text-slate-400 block">Valor Actual</span>
                            <span className="font-mono text-slate-200">
                              {formatMoney(pos.value, pos.currency)}
                              {pos.price_missing && (
                                <span className="ml-1 text-[9px] text-amber-300 font-sans">a costo</span>
                              )}
                            </span>
                          </div>
                        </div>

                        {pos.unrealized_pnl !== null && (
                          <div className="flex items-center justify-between pt-1 border-t border-slate-800/40 text-[11px]">
                            <span className="text-slate-400">P&L en cuenta:</span>
                            <span className={`font-mono font-medium ${amountColor(pos.unrealized_pnl)}`}>
                              {formatMoney(pos.unrealized_pnl, pos.currency)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. Métricas Fundamentales & Consenso */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider">
                <Layers className="w-4 h-4 text-emerald-400" />
                <span>Métricas Fundamentales</span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 uppercase">Upside</div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-1">
                    {fundamentals.upside !== null && fundamentals.upside !== undefined
                      ? formatPct(fundamentals.upside * 100)
                      : '—'}
                  </div>
                </div>

                <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 uppercase">PE Forward</div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-1">
                    {fundamentals.pe_forward !== null && fundamentals.pe_forward !== undefined
                      ? `${fundamentals.pe_forward.toFixed(1)}x`
                      : '—'}
                  </div>
                </div>

                <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 uppercase">ROIC</div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-1">
                    {fundamentals.roic !== null && fundamentals.roic !== undefined
                      ? formatPct(fundamentals.roic * 100)
                      : '—'}
                  </div>
                </div>

                <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 uppercase">FCF Yield</div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-1">
                    {fundamentals.fcf_yield !== null && fundamentals.fcf_yield !== undefined
                      ? formatPct(fundamentals.fcf_yield * 100)
                      : '—'}
                  </div>
                </div>

                <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 uppercase">Margen Op.</div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-1">
                    {fundamentals.operating_margin !== null && fundamentals.operating_margin !== undefined
                      ? formatPct(fundamentals.operating_margin * 100)
                      : '—'}
                  </div>
                </div>

                <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 uppercase">PEG</div>
                  <div className="text-sm font-mono font-bold text-slate-100 mt-1">
                    {fundamentals.peg !== null && fundamentals.peg !== undefined
                      ? fundamentals.peg.toFixed(2)
                      : '—'}
                  </div>
                </div>
              </div>

              {fundamentals.consensus && (
                <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-3 flex items-center justify-between">
                  <span className="text-xs text-slate-400">Consenso Analistas</span>
                  <ConsensusBar recommendations={fundamentals.consensus} />
                </div>
              )}
            </div>

            {/* 4. Tesis y Call */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Tesis & Sugerencia
                </span>
                <CallBadge myCall={row.my_call} suggestion={row.llm_suggestion} />
              </div>

              <div className="bg-slate-950/40 border border-slate-800 rounded-xl p-4 text-xs text-slate-300 leading-relaxed">
                {row.my_thesis ? (
                  <p className="whitespace-pre-wrap">{row.my_thesis}</p>
                ) : (
                  <p className="text-slate-500 italic">
                    Sin tesis registrada para este activo. Podés redactarla en Catálogo o Watchlists.
                  </p>
                )}
              </div>

              {row.llm_suggestion && (
                <p className="text-[10px] text-slate-500 mt-2">
                  {LLM_DISCLAIMER}
                </p>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-slate-800 bg-slate-900/90 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold px-4 py-2 rounded-xl border border-slate-700 transition"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

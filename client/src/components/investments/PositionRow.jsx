import React, { useState, useEffect } from 'react';
import { ChevronDown, ChevronRight, Edit3, Trash2, Loader2 } from 'lucide-react';
import { formatMoney, formatQuantity, formatDate, formatPct } from '../../utils/format';
import { assetTypeLabel, priceDecimals } from './labels';
import { amountColor, ErrorBox } from './ui';
import { fetchTrades, deleteTrade } from '../../services/api';

export default function PositionRow({
  position,
  onBuy,
  onSell,
  onPrice,
  onYield,
  onEditAsset,
  onChanged
}) {
  const [expanded, setExpanded] = useState(false);
  const [trades, setTrades] = useState([]);
  const [loadingTrades, setLoadingTrades] = useState(false);
  const [tradesError, setTradesError] = useState(null);
  const [deletingTradeId, setDeletingTradeId] = useState(null);

  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setLoadingTrades(true);
    });
    fetchTrades({ asset_id: position.asset_id, account_id: position.account_id })
      .then((res) => {
        if (cancelled) return;
        setLoadingTrades(false);
        if (res?.success) {
          setTrades(res.data || []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadingTrades(false);
          setTradesError(err.message || 'Error al cargar operaciones.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, position.asset_id, position.account_id]);

  const handleDeleteTrade = async (tradeId) => {
    if (!window.confirm('¿Eliminar esta operación? Se recalculan PPP y resultados.')) return;

    setTradesError(null);
    setDeletingTradeId(tradeId);
    try {
      const res = await deleteTrade(tradeId);
      setDeletingTradeId(null);
      if (!res.success) {
        setTradesError(res.error || 'No se pudo eliminar la operación.');
        return;
      }
      // Reload trades for this position
      const tradesRes = await fetchTrades({
        asset_id: position.asset_id,
        account_id: position.account_id
      });
      if (tradesRes?.success) {
        setTrades(tradesRes.data || []);
      }
      onChanged();
    } catch (err) {
      setDeletingTradeId(null);
      setTradesError(err.message || 'Error de conexión.');
    }
  };

  const isClosed = Boolean(position.is_closed);
  const isBond = position.asset_type === 'bond';
  const currency = position.currency;

  return (
    <>
      <tr className={`border-t border-slate-800 hover:bg-slate-800/40 transition-colors ${isClosed ? 'opacity-60' : ''}`}>
        {/* Activo */}
        <td className="px-4 py-3 whitespace-nowrap">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
              title={expanded ? 'Ocultar operaciones' : 'Ver operaciones'}
            >
              {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-white text-sm">{position.ticker}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700/60 font-medium">
                  {assetTypeLabel(position.asset_type)}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                {position.asset_name ? `${position.asset_name} · ` : ''}
                {position.exchange || 'Bolsa'}
              </div>
            </div>
          </div>
        </td>

        {/* Cuenta */}
        <td className="px-4 py-3 whitespace-nowrap text-sm text-slate-300">
          {position.account_name}
        </td>

        {/* Cantidad */}
        <td className="px-4 py-3 whitespace-nowrap text-sm text-right font-medium text-slate-100">
          {formatQuantity(position.quantity)}
          {isBond ? ' VN' : ''}
        </td>

        {/* PPP */}
        <td className="px-4 py-3 whitespace-nowrap text-sm text-right text-slate-300">
          {position.avg_price !== null && position.avg_price !== undefined
            ? formatMoney(position.avg_price, currency, {
                maxDecimals: priceDecimals(position.avg_price)
              })
            : '—'}
        </td>

        {/* Precio */}
        <td className="px-4 py-3 whitespace-nowrap text-sm text-right">
          {position.current_price !== null && position.current_price !== undefined ? (
            <div>
              <div
                className={`font-medium ${
                  position.price_is_stale ? 'text-amber-300' : 'text-slate-100'
                }`}
                title={position.price_is_stale ? 'Cotización con más de 7 días' : undefined}
              >
                {formatMoney(position.current_price, currency, {
                  maxDecimals: priceDecimals(position.current_price)
                })}
              </div>
              {position.last_price_date && (
                <div className="text-[11px] text-slate-500">
                  {formatDate(position.last_price_date)}
                </div>
              )}
            </div>
          ) : position.asset_type !== 'plazo_fijo' ? (
            <span className="text-xs text-slate-400">Sin cotización</span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          )}
        </td>

        {/* Costo */}
        <td className="px-4 py-3 whitespace-nowrap text-sm text-right text-slate-300">
          {formatMoney(position.cost_basis, currency)}
        </td>

        {/* Valor */}
        <td className="px-4 py-3 whitespace-nowrap text-sm text-right font-medium text-slate-100">
          <div className="flex items-center justify-end gap-1.5">
            <span>{formatMoney(position.value, currency)}</span>
            {position.valued_at_cost && (
              <span className="text-[10px] px-1 py-0.2 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 font-normal">
                al costo
              </span>
            )}
          </div>
        </td>

        {/* PnL latente */}
        <td className="px-4 py-3 whitespace-nowrap text-sm text-right font-medium">
          <div className={amountColor(position.unrealized_pnl)}>
            {formatMoney(position.unrealized_pnl, currency)}
            {position.unrealized_pnl_pct !== null && position.unrealized_pnl_pct !== undefined && (
              <span className="text-xs ml-1 font-normal">
                ({formatPct(position.unrealized_pnl_pct)})
              </span>
            )}
          </div>
        </td>

        {/* Realizado */}
        <td className="px-4 py-3 whitespace-nowrap text-sm text-right font-medium">
          <span className={amountColor(position.realized_pnl)}>
            {formatMoney(position.realized_pnl, currency)}
          </span>
        </td>

        {/* Acciones */}
        <td className="px-4 py-3 whitespace-nowrap text-right text-xs">
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => onBuy(position)}
              className="px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 font-medium transition text-[11px]"
            >
              Comprar
            </button>
            {!isClosed && (
              <button
                type="button"
                onClick={() => onSell(position)}
                className="px-2 py-1 rounded bg-rose-600/20 hover:bg-rose-600/30 text-rose-400 font-medium transition text-[11px]"
              >
                Vender
              </button>
            )}
            <button
              type="button"
              onClick={() => onPrice(position)}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition text-[11px]"
            >
              Precio
            </button>
            <button
              type="button"
              onClick={() => onYield(position)}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition text-[11px]"
            >
              Renta
            </button>
            <button
              type="button"
              onClick={() => onEditAsset(position)}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
              title="Editar activo"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      </tr>

      {/* Sub-tabla expandida con historial de operaciones del activo */}
      {expanded && (
        <tr className="bg-slate-950/70 border-t border-slate-800">
          <td colSpan={10} className="px-6 py-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Historial de operaciones · {position.ticker} en {position.account_name}
                </h4>
              </div>

              {tradesError && <ErrorBox message={tradesError} />}

              {loadingTrades ? (
                <div className="flex items-center gap-2 text-xs text-slate-400 py-3">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Cargando operaciones...</span>
                </div>
              ) : trades.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No hay operaciones registradas para esta posición.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-800/80">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px]">
                      <tr>
                        <th className="px-3 py-2">Fecha</th>
                        <th className="px-3 py-2">Tipo</th>
                        <th className="px-3 py-2 text-right">Cantidad</th>
                        <th className="px-3 py-2 text-right">Precio</th>
                        <th className="px-3 py-2 text-right">Comisión</th>
                        <th className="px-3 py-2 text-right">Monto</th>
                        <th className="px-3 py-2 text-right">PnL realizado</th>
                        <th className="px-3 py-2 text-center"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {trades.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-800/30">
                          <td className="px-3 py-2 whitespace-nowrap text-slate-300">
                            {formatDate(t.date)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {t.trade_type === 'buy' ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-medium">
                                Compra
                              </span>
                            ) : (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/30 font-medium">
                                Venta
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-right font-medium text-slate-200">
                            {formatQuantity(t.quantity)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-right text-slate-300">
                            {formatMoney(t.price, currency, {
                              maxDecimals: priceDecimals(t.price)
                            })}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-right text-slate-400">
                            {t.fee > 0 ? formatMoney(t.fee, currency) : '—'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-right font-medium">
                            <span className={amountColor(t.cash_amount)}>
                              {formatMoney(t.cash_amount, currency)}
                            </span>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-right font-medium">
                            {t.realized_pnl !== null && t.realized_pnl !== undefined ? (
                              <span className={amountColor(t.realized_pnl)}>
                                {formatMoney(t.realized_pnl, currency)}
                              </span>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteTrade(t.id)}
                              disabled={deletingTradeId === t.id}
                              className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition disabled:opacity-50"
                              title="Eliminar operación"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

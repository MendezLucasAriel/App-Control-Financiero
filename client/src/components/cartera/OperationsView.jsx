import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Edit3,
  Trash2,
  Loader2,
  Info,
  ArrowDownLeft,
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  History,
  Landmark,
  Layers,
  BarChart3
} from 'lucide-react';
import {
  ErrorBox,
  primaryButtonClass,
  secondaryButtonClass,
  inputClass,
  amountColor
} from '../common/ui';
import { formatDate, formatQuantity, formatMoney } from '../../utils/format';
import { assetClassLabel } from './labels';
import {
  fetchCarteraTrades,
  fetchCarteraAssets,
  fetchAccounts,
  deleteCarteraTrade
} from '../../services/api';
import TradeModal from './modals/TradeModal.jsx';
import IbkrImportModal from './modals/IbkrImportModal.jsx';

function formatMonthName(monthKey) {
  if (!monthKey || monthKey.length < 7) return monthKey;
  const [year, month] = monthKey.split('-');
  const date = new Date(Number(year), Number(month) - 1, 1);
  const name = date.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export default function OperationsView({ reloadToken = 0 }) {
  const [trades, setTrades] = useState([]);
  const [assets, setAssets] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedType, setSelectedType] = useState('all'); // 'all' | 'buy' | 'sell'
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  // Modales
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Cuentas broker y exchange activas
  const brokerAccounts = useMemo(() => {
    return accounts.filter(
      (a) => Boolean(a.is_active) && (a.type === 'broker' || a.type === 'exchange')
    );
  }, [accounts]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const filters = {};
      if (selectedAssetId) filters.asset_id = selectedAssetId;
      if (selectedAccountId) filters.account_id = selectedAccountId;

      const [tradesRes, assetsRes, accountsRes] = await Promise.all([
        fetchCarteraTrades(filters),
        fetchCarteraAssets(),
        fetchAccounts()
      ]);

      if (tradesRes?.success) {
        setTrades(tradesRes.data || []);
      } else {
        setError(tradesRes?.error || 'Error al cargar las operaciones.');
      }

      if (assetsRes?.success) {
        setAssets(assetsRes.data || []);
      }

      if (accountsRes?.success) {
        setAccounts(accountsRes.data || []);
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [selectedAssetId, selectedAccountId]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadToken]);

  const handleDelete = async (tradeId) => {
    if (!window.confirm('¿Borrar esta operación? Se revierte su movimiento en el saldo de la cuenta.')) {
      return;
    }
    setError(null);
    setDeletingId(tradeId);
    try {
      const res = await deleteCarteraTrade(tradeId);
      if (res?.success) {
        await loadData();
      } else {
        setError(res?.error || 'Error al borrar la operación.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setDeletingId(null);
    }
  };

  // Filtrado en memoria por tipo y búsqueda de texto
  const filteredTrades = useMemo(() => {
    return trades.filter((t) => {
      if (selectedType !== 'all' && t.trade_type !== selectedType) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchTicker = t.ticker?.toLowerCase().includes(q);
        const matchName = t.asset_name?.toLowerCase().includes(q);
        const matchAccount = t.account_name?.toLowerCase().includes(q);
        if (!matchTicker && !matchName && !matchAccount) return false;
      }
      return true;
    });
  }, [trades, selectedType, searchQuery]);

  // Métricas agregadas de actividad (flujo general de las operaciones visibles)
  const activitySummary = useMemo(() => {
    let buyCount = 0;
    let sellCount = 0;
    let totalRealizedPnl = 0;
    let totalFees = 0;

    for (const t of filteredTrades) {
      if (t.trade_type === 'buy') {
        buyCount++;
      } else if (t.trade_type === 'sell') {
        sellCount++;
        if (typeof t.realized_pnl === 'number') {
          totalRealizedPnl += t.realized_pnl;
        }
      }
      if (typeof t.fee === 'number') {
        totalFees += t.fee;
      }
    }

    return {
      totalTrades: filteredTrades.length,
      buyCount,
      sellCount,
      totalRealizedPnl,
      totalFees
    };
  }, [filteredTrades]);

  // Agrupación cronológica por mes
  const groupedTrades = useMemo(() => {
    const groups = new Map();
    for (const t of filteredTrades) {
      const monthKey = t.date ? t.date.slice(0, 7) : 'Sin fecha';
      if (!groups.has(monthKey)) {
        groups.set(monthKey, []);
      }
      groups.get(monthKey).push(t);
    }
    return Array.from(groups.entries()).map(([monthKey, items]) => {
      let buys = 0;
      let sells = 0;
      for (const item of items) {
        if (item.trade_type === 'buy') buys++;
        if (item.trade_type === 'sell') sells++;
      }
      return {
        monthKey,
        items,
        buys,
        sells
      };
    });
  }, [filteredTrades]);

  const isNewDisabled = brokerAccounts.length === 0 || assets.length === 0;

  return (
    <div className="space-y-6">
      {/* Cabecera y Botonera Principal */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <History className="w-5 h-5 text-emerald-400" />
            Libro de Operaciones
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Registro cronológico de compras, ventas y conciliación de movimientos.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setEditingTrade(null);
              setTradeModalOpen(true);
            }}
            disabled={isNewDisabled}
            className={primaryButtonClass}
          >
            <Plus className="w-4 h-4" />
            Nueva operación
          </button>
          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className={secondaryButtonClass}
          >
            <ArrowDownLeft className="w-4 h-4" />
            Importar de IBKR
          </button>
        </div>
      </div>

      {/* Avisos si faltan requisitos */}
      {brokerAccounts.length === 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl p-3 text-xs flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" />
          <span>Creá una cuenta de tipo Broker o Exchange en la pestaña Cuentas para registrar operaciones.</span>
        </div>
      )}
      {assets.length === 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl p-3 text-xs flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" />
          <span>Primero registrá activos en el Catálogo para crear operaciones manuales, o importalos desde IBKR.</span>
        </div>
      )}

      {/* Tarjetas de Resumen de Actividad / Flujo de Operaciones */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-emerald-400" />
            Operaciones
          </div>
          <div className="text-2xl font-bold font-mono text-white mt-1">
            {activitySummary.totalTrades}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {activitySummary.buyCount} compras · {activitySummary.sellCount} ventas
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            Compras
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-400 mt-1">
            {activitySummary.buyCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Inyecciones de capital
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
            Ventas
          </div>
          <div className="text-2xl font-bold font-mono text-slate-200 mt-1">
            {activitySummary.sellCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Desinversiones o rebalanceos
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-emerald-400" />
            P&L Realizado
          </div>
          <div className={`text-2xl font-bold font-mono mt-1 ${amountColor(activitySummary.totalRealizedPnl)}`}>
            {activitySummary.sellCount > 0 ? formatMoney(activitySummary.totalRealizedPnl, 'USD') : '—'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Ganancia/pérdida consolidada
          </div>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          {/* Input de Búsqueda Rápida */}
          <div className="w-full sm:w-56">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar ticker o activo…"
              className={inputClass}
            />
          </div>

          {/* Selector de Activo */}
          <div className="w-full sm:w-48">
            <select
              value={selectedAssetId}
              onChange={(e) => setSelectedAssetId(e.target.value)}
              className={inputClass}
            >
              <option value="">Todos los activos</option>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name}
                </option>
              ))}
            </select>
          </div>

          {/* Selector de Cuenta */}
          <div className="w-full sm:w-48">
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className={inputClass}
            >
              <option value="">Todas las cuentas</option>
              {brokerAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Toggle de Tipo: Todos, Compras, Ventas */}
        <div className="inline-flex bg-slate-800/80 p-1 rounded-xl border border-slate-700/60 self-end sm:self-auto">
          {[
            { value: 'all', label: 'Todos' },
            { value: 'buy', label: 'Compras' },
            { value: 'sell', label: 'Ventas' }
          ].map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setSelectedType(tab.value)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                selectedType === tab.value
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Error al borrar o cargar */}
      <ErrorBox message={error} />

      {/* Timeline Cronológico Agrupado */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
        </div>
      ) : filteredTrades.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-3">
          <History className="w-10 h-10 text-slate-600 mx-auto" />
          <h3 className="text-base font-semibold text-slate-300">
            No se encontraron operaciones
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {trades.length === 0
              ? 'Todavía no registraste compras ni ventas. Hacé clic en «Nueva operación» o importalas de IBKR.'
              : 'No hay operaciones que coincidan con los filtros seleccionados.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedTrades.map(({ monthKey, items, buys, sells }) => (
            <div key={monthKey} className="space-y-3">
              {/* Encabezado del Mes */}
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-200 tracking-wide">
                    {formatMonthName(monthKey)}
                  </h3>
                  <span className="text-[11px] font-mono text-slate-500">
                    ({items.length} {items.length === 1 ? 'operación' : 'operaciones'})
                  </span>
                </div>
                <div className="text-xs text-slate-400 font-mono space-x-3">
                  {buys > 0 && (
                    <span className="text-emerald-400">
                      {buys} {buys === 1 ? 'compra' : 'compras'}
                    </span>
                  )}
                  {sells > 0 && (
                    <span className="text-rose-400">
                      {sells} {sells === 1 ? 'venta' : 'ventas'}
                    </span>
                  )}
                </div>
              </div>

              {/* Tabla del Mes */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm text-slate-300">
                    <thead className="text-[11px] uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Fecha</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Tipo</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Activo</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Cuenta</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Cantidad</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Precio Unit.</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Comisión</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Monto Neto</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">P&L Realizado</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-20">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {items.map((trade) => {
                        const isBuy = trade.trade_type === 'buy';

                        return (
                          <tr key={trade.id} className="transition hover:bg-slate-800/40">
                            {/* Fecha + Hora */}
                            <td className="px-4 py-3 whitespace-nowrap text-slate-300 font-mono text-xs">
                              <span>{formatDate(trade.date)}</span>
                              {trade.time && (
                                <span className="text-slate-500 text-[10px] ml-1.5">{trade.time}</span>
                              )}
                            </td>

                            {/* Badge de Tipo */}
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                {isBuy ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                                    <ArrowDownLeft className="w-3 h-3" />
                                    Compra
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/30">
                                    <ArrowUpRight className="w-3 h-3" />
                                    Venta
                                  </span>
                                )}
                                {trade.source === 'ibkr' && (
                                  <span
                                    className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700"
                                    title={trade.batch_id ? `Importado de IBKR (Lote #${trade.batch_id})` : 'Importado de IBKR'}
                                  >
                                    IBKR
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Activo (Ticker + Nombre + Clase) */}
                            <td className="px-4 py-3 min-w-[150px]">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-white">
                                  {trade.ticker}
                                </span>
                                {trade.asset_class && (
                                  <span className="text-[10px] text-slate-400 bg-slate-800 px-1 rounded border border-slate-700/60">
                                    {assetClassLabel(trade.asset_class)}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 truncate max-w-[180px]" title={trade.asset_name}>
                                {trade.asset_name}
                              </div>
                            </td>

                            {/* Cuenta Depositaria */}
                            <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-300">
                              <div className="flex items-center gap-1.5">
                                <Landmark className="w-3.5 h-3.5 text-slate-500" />
                                <span>{trade.account_name}</span>
                              </div>
                            </td>

                            {/* Cantidad de Títulos */}
                            <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-200">
                              {formatQuantity(trade.quantity)}
                            </td>

                            {/* Precio Unitario */}
                            <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-200">
                              {formatMoney(trade.price, trade.currency, {
                                maxDecimals: Number(trade.price) < 1 ? 6 : 2
                              })}
                            </td>

                            {/* Comisión */}
                            <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-400">
                              {trade.fee > 0 ? formatMoney(trade.fee, trade.currency) : '—'}
                            </td>

                            {/* Monto Neto de Caja */}
                            <td
                              className={`px-4 py-3 whitespace-nowrap text-right font-mono text-xs font-semibold ${amountColor(
                                trade.cash_amount
                              )}`}
                            >
                              {formatMoney(trade.cash_amount, trade.currency)}
                            </td>

                            {/* P&L Realizado */}
                            <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs">
                              {!isBuy && trade.realized_pnl !== null && trade.realized_pnl !== undefined ? (
                                <span className={`font-semibold ${amountColor(trade.realized_pnl)}`}>
                                  {formatMoney(trade.realized_pnl, trade.currency)}
                                </span>
                              ) : (
                                <span className="text-slate-500">—</span>
                              )}
                            </td>

                            {/* Acciones */}
                            <td className="px-4 py-3 whitespace-nowrap text-right">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTrade(trade);
                                    setTradeModalOpen(true);
                                  }}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                                  title="Editar operación"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(trade.id)}
                                  disabled={deletingId === trade.id}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition disabled:opacity-50"
                                  title="Borrar operación"
                                >
                                  {deletingId === trade.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal de alta y edición de trade */}
      {tradeModalOpen && (
        <TradeModal
          isOpen={tradeModalOpen}
          onClose={() => {
            setTradeModalOpen(false);
            setEditingTrade(null);
          }}
          onSaved={() => {
            setTradeModalOpen(false);
            setEditingTrade(null);
            loadData();
          }}
          initialTrade={editingTrade}
          accounts={brokerAccounts}
          assets={assets}
        />
      )}

      {/* Modal de importación IBKR */}
      <IbkrImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onSuccess={() => {
          setIsImportModalOpen(false);
          loadData();
        }}
        accounts={accounts}
      />
    </div>
  );
}

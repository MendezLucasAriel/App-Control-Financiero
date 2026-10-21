import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Edit3, Trash2, Loader2, Info, ArrowDownLeft } from 'lucide-react';
import {
  ErrorBox,
  primaryButtonClass,
  secondaryButtonClass,
  inputClass,
  amountColor
} from '../common/ui';
import { formatDate, formatQuantity, formatMoney } from '../../utils/format';
import {
  fetchCarteraTrades,
  fetchCarteraAssets,
  fetchAccounts,
  deleteCarteraTrade
} from '../../services/api';
import TradeModal from './modals/TradeModal.jsx';
import IbkrImportModal from './modals/IbkrImportModal.jsx';

/**
 * Operations view for Cartera (Phase C3).
 * Lists trades, provides filtering by asset and account, and allows creating, editing and deleting operations.
 */
export default function OperationsView({ reloadToken = 0 }) {
  const [trades, setTrades] = useState([]);
  const [assets, setAssets] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  // Modal state
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Active broker and exchange accounts
  const brokerAccounts = accounts.filter(
    (a) => Boolean(a.is_active) && (a.type === 'broker' || a.type === 'exchange')
  );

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
    if (!window.confirm('¿Borrar esta operación? Se revierte su movimiento en la cuenta.')) {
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

  const isNewDisabled = brokerAccounts.length === 0 || assets.length === 0;

  return (
    <div className="space-y-4">
      {/* Botonera superior y filtros */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          {/* Filtros */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="w-full sm:w-56">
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

            <div className="w-full sm:w-56">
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

          {/* Botón Nueva operación */}
          <div className="flex items-center gap-2">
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

        {/* Avisos cuando faltan requisitos */}
        {brokerAccounts.length === 0 && (
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0" />
            Creá una cuenta de tipo Broker o Exchange en la pestaña Cuentas para registrar operaciones.
          </p>
        )}
        {assets.length === 0 && (
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0" />
            Primero registrá activos en el Catálogo para crear operaciones manuales, o importalos desde IBKR.
          </p>
        )}
      </div>

      {/* Error al borrar o cargar */}
      <ErrorBox message={error} />

      {/* Tabla de operaciones */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : trades.length === 0 ? (
          <div className="text-center py-12 px-4 space-y-2">
            <p className="text-slate-400 text-sm">
              Todavía no registraste operaciones. Usá «Nueva operación».
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="text-xs uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Tipo</th>
                <th className="px-4 py-3 font-semibold">Activo</th>
                <th className="px-4 py-3 font-semibold">Cuenta</th>
                <th className="px-4 py-3 font-semibold text-right">Cantidad</th>
                <th className="px-4 py-3 font-semibold text-right">Precio</th>
                <th className="px-4 py-3 font-semibold text-right">Comisión</th>
                <th className="px-4 py-3 font-semibold text-right">Total</th>
                <th className="px-4 py-3 font-semibold text-right">Resultado</th>
                <th className="px-4 py-3 font-semibold text-right w-24">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {trades.map((trade) => {
                const isBuy = trade.trade_type === 'buy';
                return (
                  <tr key={trade.id} className="transition hover:bg-slate-800/40">
                    {/* Fecha + hora */}
                    <td className="px-4 py-3 whitespace-nowrap text-slate-300">
                      <span>{formatDate(trade.date)}</span>
                      {trade.time && (
                        <span className="text-slate-500 text-xs ml-1.5">{trade.time}</span>
                      )}
                    </td>

                    {/* Tipo */}
                    <td className="px-4 py-3 whitespace-nowrap font-medium">
                      {isBuy ? (
                        <span className="text-emerald-400">Compra</span>
                      ) : (
                        <span className="text-rose-400">Venta</span>
                      )}
                      {trade.source === 'ibkr' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-medium ml-1.5">
                          IBKR
                        </span>
                      )}
                    </td>

                    {/* Activo */}
                    <td className="px-4 py-3 min-w-[140px]">
                      <div className="font-bold text-white">{trade.ticker}</div>
                      <div className="text-xs text-slate-500">{trade.asset_name}</div>
                    </td>

                    {/* Cuenta */}
                    <td className="px-4 py-3 whitespace-nowrap text-slate-300">
                      {trade.account_name}
                    </td>

                    {/* Cantidad */}
                    <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-slate-200">
                      {formatQuantity(trade.quantity)}
                    </td>

                    {/* Precio */}
                    <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-slate-200">
                      {formatMoney(trade.price, trade.currency, {
                        maxDecimals: Number(trade.price) < 1 ? 6 : 2
                      })}
                    </td>

                    {/* Comisión */}
                    <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-slate-400">
                      {formatMoney(trade.fee, trade.currency)}
                    </td>

                    {/* Total */}
                    <td
                      className={`px-4 py-3 whitespace-nowrap text-right font-mono font-medium ${amountColor(
                        trade.cash_amount
                      )}`}
                    >
                      {formatMoney(trade.cash_amount, trade.currency)}
                    </td>

                    {/* Resultado */}
                    <td className="px-4 py-3 whitespace-nowrap text-right font-mono">
                      {!isBuy && trade.realized_pnl !== null && trade.realized_pnl !== undefined ? (
                        <span className={amountColor(trade.realized_pnl)}>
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
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(trade.id)}
                          disabled={deletingId === trade.id}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition disabled:opacity-50"
                          title="Borrar operación"
                        >
                          {deletingId === trade.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal de alta y edición */}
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

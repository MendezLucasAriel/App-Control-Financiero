import React, { useState, useEffect } from 'react';
import { Trash2, Loader2, Check } from 'lucide-react';
import {
  fetchAccounts,
  fetchTrades,
  deleteTrade,
  fetchYields,
  deleteYield,
  fetchTransfers,
  deleteTransfer,
  fetchConversions,
  deleteConversion,
  fetchAccountMovements,
  deleteAccountMovement
} from '../../services/api';
import { formatMoney, formatDate, formatQuantity } from '../../utils/format';
import { MOVEMENT_KIND_LABELS, yieldTypeLabel, priceDecimals } from './labels';
import { SegmentedControl, amountColor, inputClass, ErrorBox } from './ui';
import UsdAveragePanel from '../accounts/UsdAveragePanel';

const HISTORY_TABS = [
  { value: 'trades', label: 'Trades' },
  { value: 'yields', label: 'Rentas' },
  { value: 'transfers', label: 'Transferencias' },
  { value: 'fx', label: 'Conversiones FX' },
  { value: 'movements', label: 'Movimientos' }
];

export default function OperationsHistory({ rateType, reloadToken, onChanged, onRefreshNeeded }) {
  const [activeTab, setActiveTab] = useState('trades');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [deleteError, setDeleteError] = useState(null);

  // Load accounts for filter dropdown
  useEffect(() => {
    fetchAccounts(true)
      .then((res) => {
        if (res?.success) setAccounts(res.data || []);
      })
      .catch((err) => console.error('Error fetching accounts for filter:', err));
  }, [reloadToken]);

  const handleTabChange = (newTab) => {
    if (newTab === activeTab) return;
    setActiveTab(newTab);
    setItems([]);
    setLoading(true);
    setLoadError(null);
    setDeleteError(null);
  };

  const handleAccountChange = (newAccountId) => {
    if (newAccountId === selectedAccountId) return;
    setSelectedAccountId(newAccountId);
    setItems([]);
    setLoading(true);
    setLoadError(null);
    setDeleteError(null);
  };

  useEffect(() => {
    let ignore = false;
    Promise.resolve().then(() => {
      if (!ignore) {
        setLoading(true);
        setLoadError(null);
      }
    });

    const filters = selectedAccountId ? { account_id: selectedAccountId } : {};
    let fetchPromise;
    if (activeTab === 'trades') {
      fetchPromise = fetchTrades(filters);
    } else if (activeTab === 'yields') {
      fetchPromise = fetchYields(filters);
    } else if (activeTab === 'transfers') {
      fetchPromise = fetchTransfers(filters);
    } else if (activeTab === 'fx') {
      fetchPromise = fetchConversions(filters);
    } else if (activeTab === 'movements') {
      fetchPromise = fetchAccountMovements({ ...filters, limit: 300 });
    }

    fetchPromise
      .then((res) => {
        if (!ignore) {
          if (res?.success) {
            setItems(res.data || []);
          } else {
            setLoadError(res?.error || 'Error al cargar las operaciones.');
          }
        }
      })
      .catch((err) => {
        if (!ignore) {
          console.error('Error fetching operations:', err);
          setLoadError(err.message || 'Error de conexión.');
        }
      })
      .finally(() => {
        if (!ignore) {
          setLoading(false);
        }
      });

    return () => {
      ignore = true;
    };
  }, [activeTab, selectedAccountId, reloadToken]);

  const handleDeleteTrade = async (id) => {
    if (!window.confirm('¿Eliminar esta operación? Se recalculan PPP y resultados.')) return;
    setDeleteError(null);
    try {
      const res = await deleteTrade(id);
      if (res?.success) {
        onChanged();
      } else {
        setDeleteError(res?.error || 'No se pudo eliminar la operación.');
      }
    } catch (err) {
      setDeleteError(err.message || 'Error de conexión.');
    }
  };

  const handleDeleteYield = async (id) => {
    if (!window.confirm('¿Eliminar esta renta? También se borra su ingreso asociado.')) return;
    setDeleteError(null);
    try {
      const res = await deleteYield(id);
      if (res?.success) {
        onChanged();
        onRefreshNeeded?.();
      } else {
        setDeleteError(res?.error || 'No se pudo eliminar la renta.');
      }
    } catch (err) {
      setDeleteError(err.message || 'Error de conexión.');
    }
  };

  const handleDeleteTransfer = async (id) => {
    if (!window.confirm('¿Eliminar esta transferencia? Se revierten sus movimientos.')) return;
    setDeleteError(null);
    try {
      const res = await deleteTransfer(id);
      if (res?.success) {
        onChanged();
      } else {
        setDeleteError(res?.error || 'No se pudo eliminar la transferencia.');
      }
    } catch (err) {
      setDeleteError(err.message || 'Error de conexión.');
    }
  };

  const handleDeleteConversion = async (id) => {
    if (!window.confirm('¿Eliminar esta conversión? Se revierten sus movimientos.')) return;
    setDeleteError(null);
    try {
      const res = await deleteConversion(id);
      if (res?.success) {
        onChanged();
      } else {
        setDeleteError(res?.error || 'No se pudo eliminar la conversión.');
      }
    } catch (err) {
      setDeleteError(err.message || 'Error de conexión.');
    }
  };

  const handleDeleteMovement = async (id) => {
    if (!window.confirm('¿Eliminar este ajuste?')) return;
    setDeleteError(null);
    try {
      const res = await deleteAccountMovement(id);
      if (res?.success) {
        onChanged();
      } else {
        setDeleteError(res?.error || 'No se pudo eliminar el movimiento.');
      }
    } catch (err) {
      setDeleteError(err.message || 'Error de conexión.');
    }
  };

  const renderTableContent = () => {
    if (loading) {
      return (
        <div className="flex items-center justify-center p-12 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
        </div>
      );
    }

    if (loadError) {
      return null;
    }

    if (items.length === 0) {
      return (
        <div className="p-8 text-center text-sm text-slate-500">
          No hay operaciones registradas.
        </div>
      );
    }

    if (activeTab === 'trades') {
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 bg-slate-900/60 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Activo</th>
                <th className="px-4 py-3">Cuenta</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3 text-right">Cantidad</th>
                <th className="px-4 py-3 text-right">Precio</th>
                <th className="px-4 py-3 text-right">Comisión</th>
                <th className="px-4 py-3 text-right">Monto</th>
                <th className="px-4 py-3 text-right">PnL realizado</th>
                <th className="px-4 py-3 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {items.map((t) => (
                <tr key={t.id} className="hover:bg-slate-800/30 transition">
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {formatDate(t.date)}
                  </td>
                  <td className="px-4 py-3 text-white font-medium whitespace-nowrap">
                    <span className="font-bold">{t.ticker}</span>
                    <span className="text-[11px] text-slate-500 block">
                      {t.exchange || 'Bolsa'} ({t.currency})
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {t.account_name}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {t.trade_type === 'buy' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-medium">
                        Compra
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/30 font-medium">
                        Venta
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-slate-200 whitespace-nowrap">
                    {formatQuantity(t.quantity)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300 whitespace-nowrap">
                    {formatMoney(t.price, t.currency, {
                      maxDecimals: priceDecimals(t.price)
                    })}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400 whitespace-nowrap">
                    {t.fee > 0 ? formatMoney(t.fee, t.currency) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-medium whitespace-nowrap">
                    <span className={amountColor(t.cash_amount)}>
                      {formatMoney(t.cash_amount, t.currency)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-medium whitespace-nowrap">
                    {t.realized_pnl !== null && t.realized_pnl !== undefined ? (
                      <span className={amountColor(t.realized_pnl)}>
                        {formatMoney(t.realized_pnl, t.currency)}
                      </span>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleDeleteTrade(t.id)}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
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
      );
    }

    if (activeTab === 'yields') {
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 bg-slate-900/60 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Activo</th>
                <th className="px-4 py-3">Cuenta</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3 text-right">Bruto</th>
                <th className="px-4 py-3 text-right">Retención</th>
                <th className="px-4 py-3 text-right">Neto</th>
                <th className="px-4 py-3 text-center">Ingreso</th>
                <th className="px-4 py-3 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {items.map((y) => (
                <tr key={y.id} className="hover:bg-slate-800/30 transition">
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {formatDate(y.date)}
                  </td>
                  <td className="px-4 py-3 text-white font-medium whitespace-nowrap">
                    <span className="font-bold">{y.ticker}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {y.account_name}
                  </td>
                  <td className="px-4 py-3 text-slate-400 text-xs whitespace-nowrap">
                    {yieldTypeLabel(y.yield_type)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-slate-200 whitespace-nowrap">
                    {formatMoney(y.gross_amount, y.currency)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400 whitespace-nowrap">
                    {y.withholding_tax > 0 ? formatMoney(y.withholding_tax, y.currency) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-emerald-400 whitespace-nowrap">
                    {formatMoney(y.net_amount ?? y.gross_amount - y.withholding_tax, y.currency)}
                  </td>
                  <td className="px-4 py-3 text-center whitespace-nowrap">
                    {y.transaction_id ? (
                      <Check className="w-4 h-4 text-emerald-400 mx-auto" title="Ingreso registrado en Transacciones" />
                    ) : (
                      <span className="text-slate-600 block text-center">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleDeleteYield(y.id)}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
                      title="Eliminar renta"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'transfers') {
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 bg-slate-900/60 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Origen → Destino</th>
                <th className="px-4 py-3">Moneda</th>
                <th className="px-4 py-3 text-right">Acreditado</th>
                <th className="px-4 py-3 text-right">Comisión</th>
                <th className="px-4 py-3">Notas</th>
                <th className="px-4 py-3 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {items.map((t) => (
                <tr key={t.id} className="hover:bg-slate-800/30 transition">
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {formatDate(t.date)}
                  </td>
                  <td className="px-4 py-3 text-white font-medium">
                    {t.source_account_name} <span className="text-slate-500">→</span> {t.target_account_name}
                  </td>
                  <td className="px-4 py-3 text-slate-400 font-mono text-xs">{t.currency}</td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-200">
                    {formatMoney(t.amount_credited, t.currency)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400">
                    {t.fee > 0 ? formatMoney(t.fee, t.currency) : '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-400 text-xs max-w-xs truncate" title={t.notes}>
                    {t.notes || '—'}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleDeleteTransfer(t.id)}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
                      title="Eliminar transferencia"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'fx') {
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 bg-slate-900/60 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Cuenta</th>
                <th className="px-4 py-3 text-right">Entregó</th>
                <th className="px-4 py-3 text-right">Recibió</th>
                <th className="px-4 py-3 text-right">TC</th>
                <th className="px-4 py-3 text-right">Comisión</th>
                <th className="px-4 py-3">Notas</th>
                <th className="px-4 py-3 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {items.map((c) => (
                <tr key={c.id} className="hover:bg-slate-800/30 transition">
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {formatDate(c.date)}
                  </td>
                  <td className="px-4 py-3 text-white font-medium">{c.account_name}</td>
                  <td className="px-4 py-3 text-right font-medium text-rose-400">
                    {formatMoney(c.from_amount, c.from_currency)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-emerald-400">
                    {formatMoney(c.to_amount, c.to_currency)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300 font-mono text-xs">
                    {c.rate_ars_per_usd ? formatMoney(c.rate_ars_per_usd, 'ARS') : '—'}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-400 text-xs">
                    {c.fee > 0 ? formatMoney(c.fee, c.fee_currency || c.from_currency) : '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-400 text-xs max-w-xs truncate" title={c.notes}>
                    {c.notes || '—'}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleDeleteConversion(c.id)}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
                      title="Eliminar conversión"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'movements') {
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 bg-slate-900/60 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Cuenta</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Moneda</th>
                <th className="px-4 py-3 text-right">Monto</th>
                <th className="px-4 py-3">Notas</th>
                <th className="px-4 py-3 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {items.map((m) => (
                <tr key={m.id} className="hover:bg-slate-800/30 transition">
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {formatDate(m.date)}
                  </td>
                  <td className="px-4 py-3 text-white font-medium">{m.account_name}</td>
                  <td className="px-4 py-3 text-slate-400 text-xs">
                    {MOVEMENT_KIND_LABELS[m.kind] || m.kind}
                  </td>
                  <td className="px-4 py-3 text-slate-400 font-mono text-xs">{m.currency}</td>
                  <td className="px-4 py-3 text-right font-semibold">
                    <span className={amountColor(m.amount)}>
                      {formatMoney(m.amount, m.currency, { maxDecimals: m.currency === 'USDT' ? 6 : 2 })}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-400 text-xs max-w-xs truncate" title={m.notes}>
                    {m.notes || '—'}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {m.ref_type === null && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMovement(m.id)}
                        className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
                        title="Eliminar ajuste"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-6">
      {/* Barra superior de controles */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <SegmentedControl
          options={HISTORY_TABS}
          value={activeTab}
          onChange={handleTabChange}
        />

        <div className="flex items-center gap-2">
          <label htmlFor="history-account-filter" className="text-xs text-slate-400 font-medium">
            Cuenta:
          </label>
          <select
            id="history-account-filter"
            value={selectedAccountId}
            onChange={(e) => handleAccountChange(e.target.value)}
            className={`${inputClass} !w-auto !py-1 text-xs`}
          >
            <option value="">Todas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ErrorBox message={loadError} />
      <ErrorBox message={deleteError} />

      {/* Contenido de la tabla */}
      {activeTab === 'fx' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            {renderTableContent()}
          </div>
          <div className="lg:col-span-1">
            <UsdAveragePanel rateType={rateType} reloadToken={reloadToken} />
          </div>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          {renderTableContent()}
        </div>
      )}
    </div>
  );
}

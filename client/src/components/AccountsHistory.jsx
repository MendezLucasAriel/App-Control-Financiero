import React, { useState, useEffect } from 'react';
import { Trash2, Loader2, History } from 'lucide-react';
import {
  fetchAccounts,
  fetchTransfers,
  deleteTransfer,
  fetchConversions,
  deleteConversion,
  fetchAccountMovements,
  deleteAccountMovement
} from '../services/api';
import { formatMoney, formatDate } from '../utils/format';
import { MOVEMENT_KIND_LABELS } from './accounts/labels';
import { SegmentedControl, amountColor, inputClass, ErrorBox } from './common/ui';
import UsdAveragePanel from './accounts/UsdAveragePanel';

const HISTORY_TABS = [
  { value: 'fx', label: 'Conversiones FX' },
  { value: 'transfers', label: 'Transferencias' },
  { value: 'movements', label: 'Movimientos' }
];

export default function AccountsHistory({ reloadToken, onChanged, rateType = 'ccl' }) {
  const [activeTab, setActiveTab] = useState('fx');
  const [renderedTab, setRenderedTab] = useState('fx');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [includeTransactions, setIncludeTransactions] = useState(true);
  const [accounts, setAccounts] = useState([]);
  const [items, setItems] = useState([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [deleteError, setDeleteError] = useState(null);

  // Load accounts for filter dropdown
  useEffect(() => {
    fetchAccounts(true)
      .then((res) => {
        if (res?.success) setAccounts(res.data || []);
      })
      .catch((err) => console.error('Error fetching accounts for history filter:', err));
  }, [reloadToken]);

  const handleTabChange = (newTab) => {
    if (newTab === activeTab) return;
    setActiveTab(newTab);
    setLoadError(null);
    setDeleteError(null);
  };

  const handleAccountChange = (newAccountId) => {
    if (newAccountId === selectedAccountId) return;
    setSelectedAccountId(newAccountId);
    setLoadError(null);
    setDeleteError(null);
  };

  const handleToggleTransactions = (checked) => {
    setIncludeTransactions(checked);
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
    if (activeTab === 'transfers') {
      fetchPromise = fetchTransfers(filters);
    } else if (activeTab === 'fx') {
      fetchPromise = fetchConversions(filters);
    } else if (activeTab === 'movements') {
      fetchPromise = fetchAccountMovements({
        ...filters,
        limit: 300,
        ...(includeTransactions ? { include_transactions: 1 } : {})
      });
    }

    fetchPromise
      ?.then((res) => {
        if (!ignore) {
          if (res?.success) {
            setItems(res.data || []);
            setRenderedTab(activeTab);
            setHasLoaded(true);
          } else {
            setLoadError(res?.error || 'Error al cargar las operaciones.');
          }
        }
      })
      .catch((err) => {
        if (!ignore) {
          console.error('Error fetching accounts history:', err);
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
  }, [activeTab, selectedAccountId, includeTransactions, reloadToken]);

  const handleDeleteTransfer = async (id) => {
    if (!window.confirm('¿Eliminar esta transferencia? Se revertirán sus movimientos.')) return;
    setDeleteError(null);
    try {
      const res = await deleteTransfer(id);
      if (res?.success) {
        onChanged?.();
      } else {
        setDeleteError(res?.error || 'No se pudo eliminar la transferencia.');
      }
    } catch (err) {
      setDeleteError(err.message || 'Error de conexión.');
    }
  };

  const handleDeleteConversion = async (id) => {
    if (!window.confirm('¿Eliminar esta conversión? Se revertirán sus movimientos.')) return;
    setDeleteError(null);
    try {
      const res = await deleteConversion(id);
      if (res?.success) {
        onChanged?.();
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
        onChanged?.();
      } else {
        setDeleteError(res?.error || 'No se pudo eliminar el movimiento.');
      }
    } catch (err) {
      setDeleteError(err.message || 'Error de conexión.');
    }
  };

  const renderTableContent = () => {
    if (!hasLoaded && loading) {
      return (
        <div className="flex items-center justify-center p-12 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        </div>
      );
    }

    if (loadError) return null;

    if (items.length === 0) {
      return (
        <div className="p-8 text-center text-sm text-slate-500">
          No hay operaciones registradas para este filtro.
        </div>
      );
    }

    if (renderedTab === 'transfers') {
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

    if (renderedTab === 'fx') {
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-slate-500 bg-slate-900/60 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Cuenta</th>
                <th className="px-4 py-3 text-right">Entregó</th>
                <th className="px-4 py-3 text-right">Recibió</th>
                <th className="px-4 py-3 text-right">TC Implícito</th>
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

    if (renderedTab === 'movements') {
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
    <div className="space-y-4 pt-6 border-t border-slate-800">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-indigo-400" />
          <h2 className="text-lg font-bold text-white">Historial de Operaciones</h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            options={HISTORY_TABS}
            value={activeTab}
            onChange={handleTabChange}
          />

          {activeTab === 'movements' && (
            <label className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300 cursor-pointer select-none hover:border-slate-700 transition">
              <input
                type="checkbox"
                checked={includeTransactions}
                onChange={(e) => handleToggleTransactions(e.target.checked)}
                className="rounded accent-emerald-500 cursor-pointer"
              />
              <span>Incluir transacciones</span>
            </label>
          )}

          <div className="flex items-center gap-2">
            <label htmlFor="accounts-history-filter" className="text-xs text-slate-400 font-medium">
              Cuenta:
            </label>
            <select
              id="accounts-history-filter"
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
      </div>

      <ErrorBox message={loadError} />
      <ErrorBox message={deleteError} />

      {renderedTab === 'fx' ? (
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

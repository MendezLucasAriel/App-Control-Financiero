import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Edit3,
  Trash2,
  Loader2,
  Info,
  ArrowDownLeft,
  ChevronDown,
  ChevronRight,
  Wallet,
  TrendingUp,
  PieChart,
  BarChart3
} from 'lucide-react';
import {
  ErrorBox,
  WarningBox,
  SegmentedControl,
  primaryButtonClass,
  secondaryButtonClass,
  inputClass,
  amountColor
} from '../common/ui';
import { formatDate, formatQuantity, formatMoney } from '../../utils/format';
import {
  fetchCarteraTrades,
  fetchCarteraTradesSummary,
  fetchCarteraAssets,
  fetchAccounts,
  deleteCarteraTrade,
  bulkDeleteCarteraTrades
} from '../../services/api';
import TradeModal from './modals/TradeModal.jsx';
import IbkrImportModal from './modals/IbkrImportModal.jsx';

const SHORT_RANGE_OPTIONS = ['1s', '2s', 'MTD', '1m', '3m', '6m', 'YTD', '1a'];
const LONG_RANGE_OPTIONS = ['2a', '3a', '5a', '7a', '10a', 'DTD', 'Todo'];

const GROUPING_OPTIONS = [
  { value: 'flat', label: 'Plana' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'monthly', label: 'Mensual' },
  { value: 'quarterly', label: 'Trimestral' }
];

const SHORT_RANGES = new Set(['1s', '2s', 'MTD', '1m']);

const MONTH_NAMES_ES = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
  'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'
];

function defaultGroupingForRange(rangeKey) {
  return SHORT_RANGES.has(rangeKey) ? 'weekly' : 'monthly';
}

function getMondayIso(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getGroupMeta(dateStr, grouping) {
  const [y, m] = dateStr.split('-').map(Number);
  if (grouping === 'weekly') {
    const monday = getMondayIso(dateStr);
    return {
      key: monday,
      label: `Semana del ${formatDate(monday)}`
    };
  }
  if (grouping === 'quarterly') {
    const q = Math.floor((m - 1) / 3) + 1;
    return {
      key: `${y}-Q${q}`,
      label: `T${q} ${y}`
    };
  }
  // monthly
  const mm = String(m).padStart(2, '0');
  return {
    key: `${y}-${mm}`,
    label: `${MONTH_NAMES_ES[m - 1] || mm} ${y}`
  };
}

/**
 * Operations view for Cartera (C3 + C6-E5).
 * Features 9 IBKR ranges, customizable grouping, 4 real KPIs (no gross buy/sell totals),
 * Capital Origin (Own vs. Gains) bar, filters and atomic bulk delete.
 */
export default function OperationsView({ reloadToken = 0 }) {
  const [trades, setTrades] = useState([]);
  const [summary, setSummary] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [assets, setAssets] = useState([]);
  const [accounts, setAccounts] = useState([]);

  // View controls
  const [base, setBase] = useState('USD');
  const [rateType, setRateType] = useState('ccl');
  const [rangeKey, setRangeKey] = useState('Todo');
  const [grouping, setGrouping] = useState('monthly');

  // Filters
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [tradeTypeFilter, setTradeTypeFilter] = useState(''); // '' | 'buy' | 'sell'
  const [sourceFilter, setSourceFilter] = useState(''); // '' | 'manual' | 'ibkr'
  const [searchQuery, setSearchQuery] = useState('');

  // Selection & collapse
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  // Modals
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  const brokerAccounts = useMemo(
    () => accounts.filter((a) => Boolean(a.is_active) && (a.type === 'broker' || a.type === 'exchange')),
    [accounts]
  );

  const handleRangeChange = (nextRange) => {
    setRangeKey(nextRange);
    setGrouping(defaultGroupingForRange(nextRange));
    setSelectedIds(new Set());
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const tradeFilters = {};
      if (selectedAssetId) tradeFilters.asset_id = selectedAssetId;
      if (selectedAccountId) tradeFilters.account_id = selectedAccountId;

      const summaryFilters = {
        base,
        rate_type: rateType,
        range: rangeKey,
        ...tradeFilters
      };
      if (tradeTypeFilter) summaryFilters.trade_type = tradeTypeFilter;
      if (sourceFilter) summaryFilters.source = sourceFilter;
      if (searchQuery.trim()) summaryFilters.q = searchQuery.trim();

      const [tradesRes, summaryRes, assetsRes, accountsRes] = await Promise.all([
        fetchCarteraTrades(tradeFilters),
        fetchCarteraTradesSummary(summaryFilters),
        fetchCarteraAssets(),
        fetchAccounts()
      ]);

      if (tradesRes?.success) {
        setTrades(tradesRes.data || []);
      } else {
        setError(tradesRes?.error || 'Error al cargar las operaciones.');
      }

      if (summaryRes?.success) {
        setSummary(summaryRes.data || null);
        setWarnings(summaryRes.warnings || []);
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
  }, [base, rateType, rangeKey, selectedAssetId, selectedAccountId, tradeTypeFilter, sourceFilter, searchQuery]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadToken]);

  // Filter trades locally using the exact range bounds returned by backend summary
  const visibleTrades = useMemo(() => {
    const fromDate = summary?.range?.from || null;
    const toDate = summary?.range?.to || null;
    const q = searchQuery.trim().toLowerCase();

    return trades.filter((t) => {
      if (fromDate && t.date < fromDate) return false;
      if (toDate && t.date > toDate) return false;
      if (tradeTypeFilter && t.trade_type !== tradeTypeFilter) return false;
      if (sourceFilter) {
        const src = (t.source || 'manual').toLowerCase();
        if (sourceFilter === 'ibkr' && !src.includes('ibkr')) return false;
        if (sourceFilter === 'manual' && src !== 'manual') return false;
      }
      if (q) {
        const hay = `${t.ticker || ''} ${t.asset_name || ''} ${t.account_name || ''} ${t.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [trades, summary, tradeTypeFilter, sourceFilter, searchQuery]);

  // Group visible trades when grouping !== 'flat'
  const groupedTrades = useMemo(() => {
    if (grouping === 'flat') return null;
    const map = new Map();
    for (const t of visibleTrades) {
      const meta = getGroupMeta(t.date, grouping);
      if (!map.has(meta.key)) {
        map.set(meta.key, {
          key: meta.key,
          label: meta.label,
          trades: [],
          buyCount: 0,
          sellCount: 0
        });
      }
      const g = map.get(meta.key);
      g.trades.push(t);
      if (t.trade_type === 'buy') g.buyCount += 1;
      else g.sellCount += 1;
    }
    return [...map.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
  }, [visibleTrades, grouping]);

  const allVisibleSelected =
    visibleTrades.length > 0 && visibleTrades.every((t) => selectedIds.has(t.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleTrades.map((t) => t.id)));
    }
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDelete = async (tradeId) => {
    if (!window.confirm('¿Borrar esta operación? Se revierte su movimiento en la cuenta.')) {
      return;
    }
    setError(null);
    setDeletingId(tradeId);
    try {
      const res = await deleteCarteraTrade(tradeId);
      if (res?.success) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(tradeId);
          return next;
        });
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

  const handleBulkDelete = async () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    if (
      !window.confirm(
        `¿Eliminar las ${ids.length} operaciones seleccionadas? Se revertirán sus movimientos en las cuentas (operación atómica).`
      )
    ) {
      return;
    }
    setError(null);
    setBulkDeleting(true);
    try {
      const res = await bulkDeleteCarteraTrades(ids);
      if (res?.success) {
        setSelectedIds(new Set());
        await loadData();
      } else {
        setError(res?.error || 'No se pudieron eliminar las operaciones seleccionadas.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setBulkDeleting(false);
    }
  };

  const toggleGroup = (key) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isNewDisabled = brokerAccounts.length === 0 || assets.length === 0;
  const capitalOrigin = summary?.capital_origin || null;
  const activity = summary?.activity || null;

  const renderTradeRow = (trade) => {
    const isBuy = trade.trade_type === 'buy';
    const isChecked = selectedIds.has(trade.id);
    return (
      <tr
        key={trade.id}
        className={`transition hover:bg-slate-800/40 ${isChecked ? 'bg-emerald-500/5' : ''}`}
      >
        <td className="px-3 py-3 w-10">
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => toggleSelectOne(trade.id)}
            className="rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500/40"
            aria-label={`Seleccionar operación ${trade.ticker} ${trade.date}`}
          />
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-slate-300">
          <span>{formatDate(trade.date)}</span>
          {trade.time && (
            <span className="text-slate-500 text-xs ml-1.5">{trade.time}</span>
          )}
        </td>
        <td className="px-3 py-3 whitespace-nowrap font-medium">
          {isBuy ? (
            <span className="text-emerald-400">Compra</span>
          ) : (
            <span className="text-rose-400">Venta</span>
          )}
          {trade.source && trade.source !== 'manual' && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-medium ml-1.5 uppercase">
              {trade.source}
            </span>
          )}
        </td>
        <td className="px-3 py-3 min-w-[140px]">
          <div className="font-bold text-white">{trade.ticker}</div>
          <div className="text-xs text-slate-500">{trade.asset_name}</div>
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-slate-300">
          {trade.account_name}
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-right font-mono text-slate-200">
          {formatQuantity(trade.quantity)}
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-right font-mono text-slate-200">
          {formatMoney(trade.price, trade.currency, {
            maxDecimals: Number(trade.price) < 1 ? 6 : 2
          })}
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-right font-mono text-slate-400">
          {formatMoney(trade.fee, trade.currency)}
        </td>
        <td
          className={`px-3 py-3 whitespace-nowrap text-right font-mono font-medium ${amountColor(
            trade.cash_amount
          )}`}
        >
          {formatMoney(trade.cash_amount, trade.currency)}
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-right font-mono">
          {!isBuy && trade.realized_pnl !== null && trade.realized_pnl !== undefined ? (
            <span className={amountColor(trade.realized_pnl)}>
              {formatMoney(trade.realized_pnl, trade.currency)}
            </span>
          ) : (
            <span className="text-slate-500">—</span>
          )}
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-right">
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
  };

  return (
    <div className="space-y-4">
      {/* Top Range Bar + Grouping + Base/Rate + Primary Actions */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        {/* 15 Extended Range Pills */}
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-xl p-1">
          {SHORT_RANGE_OPTIONS.map((rk) => (
            <button
              key={rk}
              type="button"
              onClick={() => handleRangeChange(rk)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                rangeKey === rk
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              {rk}
            </button>
          ))}
          <span className="h-4 w-px bg-slate-800 mx-0.5 hidden sm:inline-block" aria-hidden="true" />
          {LONG_RANGE_OPTIONS.map((rk) => (
            <button
              key={rk}
              type="button"
              onClick={() => handleRangeChange(rk)}
              title={rk === 'DTD' ? 'Década hasta la fecha (desde 01/01/2020)' : undefined}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                rangeKey === rk
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              {rk}
            </button>
          ))}
        </div>

        {/* Grouping + Base + Rate + Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            value={grouping}
            onChange={setGrouping}
            options={GROUPING_OPTIONS}
          />
          <SegmentedControl
            value={base}
            onChange={setBase}
            options={[
              { value: 'USD', label: 'USD' },
              { value: 'ARS', label: 'ARS' }
            ]}
          />
          <SegmentedControl
            value={rateType}
            onChange={setRateType}
            options={[
              { value: 'ccl', label: 'CCL' },
              { value: 'cripto', label: 'Cripto' }
            ]}
          />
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
            Importar IBKR
          </button>
        </div>
      </div>

      {/* 4 Real KPIs (no gross Total Compras / Total Ventas) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Aporte Neto Propio */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Aporte Neto Propio</span>
            <Wallet className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-white mt-1">
            {summary?.net_contributions_base != null
              ? formatMoney(summary.net_contributions_base, base)
              : '—'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between gap-2">
            <span>
              {rangeKey !== 'Todo' && summary?.net_contributions_range_base != null
                ? `En ${rangeKey}: ${formatMoney(summary.net_contributions_range_base, base)}`
                : 'Depósitos y aperturas netos'}
            </span>
            {capitalOrigin?.is_estimated && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
                Estimado
              </span>
            )}
          </div>
        </div>

        {/* 2. PyG Realizada Neta (rango) */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>PyG Realizada Neta ({rangeKey})</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div
            className={`text-2xl font-bold font-mono mt-1 ${
              summary?.realized_pnl_range_base != null
                ? amountColor(summary.realized_pnl_range_base)
                : 'text-white'
            }`}
          >
            {summary?.realized_pnl_range_base != null
              ? formatMoney(summary.realized_pnl_range_base, base)
              : '—'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {rangeKey !== 'Todo' && summary?.realized_pnl_total_base != null
              ? `Histórico total: ${formatMoney(summary.realized_pnl_total_base, base)}`
              : 'Ganancia o pérdida realizada en ventas'}
          </div>
        </div>

        {/* 3. Origen del Capital (Propio vs. Ganancias) */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Origen del Capital</span>
            <PieChart className="w-4 h-4 text-emerald-400" />
          </div>
          {capitalOrigin && capitalOrigin.own_capital_pct !== null ? (
            <div className="mt-1.5 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-lg font-bold font-mono text-sky-300">
                    {capitalOrigin.own_capital_pct.toFixed(1)}%
                  </span>
                  <span className="text-[11px] text-slate-400 ml-1">Propio</span>
                </div>
                <div className="text-right">
                  <span className="text-lg font-bold font-mono text-emerald-400">
                    {capitalOrigin.gain_capital_pct.toFixed(1)}%
                  </span>
                  <span className="text-[11px] text-slate-400 ml-1">Ganancias</span>
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden flex">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${Math.max(0, Math.min(100, capitalOrigin.own_capital_pct))}%` }}
                />
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.max(0, Math.min(100, capitalOrigin.gain_capital_pct))}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono">
                <span>{formatMoney(capitalOrigin.own_capital_base, base)}</span>
                <span>{formatMoney(capitalOrigin.gain_capital_base, base)}</span>
              </div>
            </div>
          ) : (
            <div className="text-sm text-slate-500 mt-2">Sin datos suficientes</div>
          )}
        </div>

        {/* 4. Comisiones & Actividad */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Comisiones & Actividad</span>
            <BarChart3 className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-white mt-1">
            {activity?.total_fees_base != null
              ? formatMoney(activity.total_fees_base, base)
              : '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-x-2">
            <span>{activity?.buy_count ?? 0} compras</span>
            <span>·</span>
            <span>{activity?.sell_count ?? 0} ventas</span>
            {activity?.win_rate_pct != null && (
              <>
                <span>·</span>
                <span className="text-emerald-400 font-medium">
                  {activity.win_rate_pct.toFixed(0)}% ganadoras
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar ticker, activo o nota…"
          className={inputClass}
        />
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
        <select
          value={selectedAccountId}
          onChange={(e) => setSelectedAccountId(e.target.value)}
          className={inputClass}
        >
          <option value="">Todas las cuentas</option>
          {brokerAccounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </select>
        <select
          value={tradeTypeFilter}
          onChange={(e) => setTradeTypeFilter(e.target.value)}
          className={inputClass}
        >
          <option value="">Compras y Ventas</option>
          <option value="buy">Solo Compras</option>
          <option value="sell">Solo Ventas</option>
        </select>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className={inputClass}
        >
          <option value="">Todos los orígenes</option>
          <option value="manual">Manual</option>
          <option value="ibkr">IBKR</option>
        </select>
      </div>

      {/* Prerequisite notices */}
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

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-emerald-500/40 rounded-xl px-4 py-2.5">
          <span className="text-xs font-semibold text-emerald-300">
            {selectedIds.size} {selectedIds.size === 1 ? 'operación seleccionada' : 'operaciones seleccionadas'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-xs text-slate-400 hover:text-white px-2.5 py-1.5 rounded-lg transition"
            >
              Deseleccionar
            </button>
            <button
              type="button"
              onClick={handleBulkDelete}
              disabled={bulkDeleting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 transition disabled:opacity-50"
            >
              {bulkDeleting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              Eliminar seleccionadas
            </button>
          </div>
        </div>
      )}

      <WarningBox items={warnings} />
      <ErrorBox message={error} />

      {/* Operations Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : visibleTrades.length === 0 ? (
          <div className="text-center py-12 px-4 space-y-2">
            <p className="text-slate-400 text-sm">
              {trades.length === 0
                ? 'Todavía no registraste operaciones. Usá «Nueva operación».'
                : 'No hay operaciones en el rango o filtros seleccionados.'}
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="text-xs uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-3 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500/40"
                    aria-label="Seleccionar todas las operaciones visibles"
                  />
                </th>
                <th className="px-3 py-3 font-semibold">Fecha</th>
                <th className="px-3 py-3 font-semibold">Tipo</th>
                <th className="px-3 py-3 font-semibold">Activo</th>
                <th className="px-3 py-3 font-semibold">Cuenta</th>
                <th className="px-3 py-3 font-semibold text-right">Cantidad</th>
                <th className="px-3 py-3 font-semibold text-right">Precio</th>
                <th className="px-3 py-3 font-semibold text-right">Comisión</th>
                <th className="px-3 py-3 font-semibold text-right">Total</th>
                <th className="px-3 py-3 font-semibold text-right">Resultado</th>
                <th className="px-3 py-3 font-semibold text-right w-24">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {grouping === 'flat'
                ? visibleTrades.map(renderTradeRow)
                : groupedTrades.map((group) => {
                    const isCollapsed = Boolean(collapsedGroups[group.key]);
                    return (
                      <React.Fragment key={group.key}>
                        <tr
                          onClick={() => toggleGroup(group.key)}
                          className="bg-slate-800/40 hover:bg-slate-800/70 cursor-pointer transition"
                        >
                          <td colSpan={11} className="px-3 py-2">
                            <div className="flex items-center justify-between gap-3 text-xs">
                              <div className="flex items-center gap-2 font-semibold text-slate-200">
                                {isCollapsed ? (
                                  <ChevronRight className="w-4 h-4 text-slate-400" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-slate-400" />
                                )}
                                <span>{group.label}</span>
                                <span className="text-slate-400 font-normal">
                                  ({group.trades.length} {group.trades.length === 1 ? 'op' : 'ops'} · {group.buyCount}C / {group.sellCount}V)
                                </span>
                              </div>
                            </div>
                          </td>
                        </tr>
                        {!isCollapsed && group.trades.map(renderTradeRow)}
                      </React.Fragment>
                    );
                  })}
            </tbody>
          </table>
        )}
      </div>

      {/* Create/Edit Trade Modal */}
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

      {/* IBKR Import Modal */}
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

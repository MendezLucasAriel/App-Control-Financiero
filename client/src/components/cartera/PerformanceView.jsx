import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Check,
  Info,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet
} from 'lucide-react';
import {
  SegmentedControl,
  WarningBox,
  ErrorBox,
  primaryButtonClass,
  secondaryButtonClass
} from '../common/ui';
import { formatMoney, formatPct, formatDate } from '../../utils/format';
import {
  fetchCarteraPerformance,
  syncCarteraPerformance,
  fetchAccounts,
  fetchCarteraAssets,
  fetchCorrelationSets,
  createCorrelationSet,
  updateCorrelationSet,
  deleteCorrelationSet,
  fetchWatchlists
} from '../../services/api';
import TradeModal from './modals/TradeModal';
import IbkrImportModal from './modals/IbkrImportModal';
import SnapshotExportModal from './modals/SnapshotExportModal';
import DrawdownPanel from './DrawdownPanel';
import CorrelationMatrixPanel from './CorrelationMatrixPanel';
import AssetSelectionDrawer from './AssetSelectionDrawer';

const SHORT_RANGE_OPTIONS = ['1s', '2s', 'MTD', '1m', '3m', '6m', 'YTD', '1a'];
const LONG_RANGE_OPTIONS = ['2a', '3a', '5a', '7a', '10a', 'DTD', 'Todo'];

const RANGE_SPAN_RANK = {
  '1s': 1,
  '2s': 2,
  MTD: 3,
  '1m': 4,
  '3m': 5,
  '6m': 6,
  YTD: 7,
  '1a': 8,
  '2a': 9,
  '3a': 10,
  '5a': 11,
  '7a': 12,
  DTD: 13,
  '10a': 14,
  Todo: 15
};

function widestRange(a, b) {
  const ra = RANGE_SPAN_RANK[a] || 0;
  const rb = RANGE_SPAN_RANK[b] || 0;
  return rb > ra ? b : a;
}

function formatPpDelta(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Math.abs(n));
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${formatted} pp`;
}

const GRANULARITY_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'daily', label: 'Diario' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'monthly', label: 'Mensual' }
];

const GRANULARITY_LABELS = {
  daily: 'Diario',
  weekly: 'Semanal',
  monthly: 'Mensual'
};

function formatAxisDate(isoDate, range) {
  if (!isoDate || isoDate.length < 10) return isoDate || '';
  const [y, m, d] = isoDate.split('-');
  if (range === '1s' || range === '2s' || range === 'MTD' || range === '1m') {
    return `${d}/${m}`;
  }
  return `${d}/${m}/${y.slice(2)}`;
}

function formatCompactMoney(val, base) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  const prefix = base === 'ARS' ? '$' : 'US$';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${prefix}${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${prefix}${(n / 1_000).toFixed(1)}k`;
  return `${prefix}${n.toFixed(0)}`;
}

function PerformanceTooltip({ active, payload, label, chartMode, valueSubMode, base, benchmarkLabel }) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const alpha = (pt.twr_pct != null && pt.benchmark_pct != null)
    ? pt.twr_pct - pt.benchmark_pct
    : null;
  const ddResistance = (pt.dd_pct != null && pt.bench_dd_pct != null)
    ? pt.dd_pct - pt.bench_dd_pct
    : null;

  return (
    <div className="bg-slate-950/95 border border-slate-700 rounded-xl p-3 shadow-xl text-xs space-y-1.5 min-w-[220px]">
      <div className="text-slate-400 font-medium border-b border-slate-800 pb-1">
        {formatDate(label)}
      </div>

      {chartMode === 'drawdown' ? (
        <>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Tu Drawdown</span>
            <span className={`font-semibold tabular-nums ${(pt.dd_pct ?? 0) < -0.001 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {formatPct(pt.dd_pct)}
            </span>
          </div>
          {pt.bench_dd_pct != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-violet-300">{benchmarkLabel} DD</span>
              <span className="text-violet-300 font-medium tabular-nums">
                {formatPct(pt.bench_dd_pct)}
              </span>
            </div>
          )}
          {ddResistance != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500">Resistencia (pp)</span>
              <span className={`tabular-nums font-medium ${ddResistance >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {formatPpDelta(ddResistance)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Días desde pico</span>
            <span className="text-slate-200 tabular-nums">
              {pt.days_since_peak > 0 ? `${pt.days_since_peak} días` : 'En máximo'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800/80">
            <span className="text-slate-500">TWR acumulado</span>
            <span className={`tabular-nums ${(pt.twr_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {formatPct(pt.twr_pct)}
            </span>
          </div>
        </>
      ) : chartMode === 'value' && valueSubMode === 'pnl' ? (
        <>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Ganancia / Pérdida</span>
            <span className={`font-semibold tabular-nums ${(pt.pnl_value ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {pt.pnl_value != null && pt.pnl_value > 0 ? '+' : ''}
              {formatMoney(pt.pnl_value, base)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Rendimiento (TWR)</span>
            <span className={`tabular-nums ${(pt.twr_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {formatPct(pt.twr_pct)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800/80">
            <span className="text-slate-500">Valor total</span>
            <span className="text-slate-200 tabular-nums">
              {formatMoney(pt.value, base)}
            </span>
          </div>
        </>
      ) : chartMode === 'value' ? (
        <>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Valor total</span>
            <span className="text-white font-semibold tabular-nums">
              {formatMoney(pt.value, base)}
            </span>
          </div>
          {pt.pnl_value != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500">PyG vs. invertido</span>
              <span className={`tabular-nums ${pt.pnl_value >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {pt.pnl_value > 0 ? '+' : ''}{formatMoney(pt.pnl_value, base)}
              </span>
            </div>
          )}
          {pt.positions_value != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500">Posiciones</span>
              <span className="text-slate-200 tabular-nums">
                {formatMoney(pt.positions_value, base)}
              </span>
            </div>
          )}
          {pt.cash_value != null && pt.cash_value !== 0 && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500">Efectivo</span>
              <span className="text-slate-300 tabular-nums">
                {formatMoney(pt.cash_value, base)}
              </span>
            </div>
          )}
          {pt.cash_flow != null && Math.abs(pt.cash_flow) > 0.001 && (
            <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800/80">
              <span className="text-slate-400">Flujo externo</span>
              <span className={pt.cash_flow > 0 ? 'text-emerald-400 tabular-nums' : 'text-rose-400 tabular-nums'}>
                {pt.cash_flow > 0 ? '+' : ''}{formatMoney(pt.cash_flow, base)}
              </span>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Tu cartera (TWR)</span>
            <span className={`font-semibold tabular-nums ${pt.twr_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {formatPct(pt.twr_pct)}
            </span>
          </div>
          {pt.benchmark_pct != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-violet-300">{benchmarkLabel}</span>
              <span className="text-violet-300 font-medium tabular-nums">
                {formatPct(pt.benchmark_pct)}
              </span>
            </div>
          )}
          {alpha != null && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500">Diferencia</span>
              <span className={`tabular-nums ${alpha >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {formatPct(alpha)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800/80">
            <span className="text-slate-500">Valor total</span>
            <span className="text-slate-200 tabular-nums">
              {formatMoney(pt.value, base)}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

export default function PerformanceView({ reloadToken = 0 }) {
  const [base, setBase] = useState('USD');
  const [rateType, setRateType] = useState('ccl');
  const [chartMode, setChartMode] = useState('twr');
  const [valueSubMode, setValueSubMode] = useState('total');
  const [range, setRange] = useState('1a');
  const [granularity, setGranularity] = useState('auto');
  const [benchmark, setBenchmark] = useState('SP500');
  const [peakMode, setPeakMode] = useState('window');
  const [minDdPct, setMinDdPct] = useState(2);
  const [selectedEpisode, setSelectedEpisode] = useState(null);
  const [accountFilter, setAccountFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [data, setData] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState(null);
  const [syncVersion, setSyncVersion] = useState(0);

  // Global universe selection ('all' | 'wl:<id>' | 'set:<id>' | 'custom')
  const [globalSourceKey, setGlobalSourceKey] = useState('all');
  const [globalCustomAssetIds, setGlobalCustomAssetIds] = useState([]);
  const [showGlobalCustomizer, setShowGlobalCustomizer] = useState(false);
  const [globalSaveName, setGlobalSaveName] = useState('');
  const [savingGlobalSet, setSavingGlobalSet] = useState(false);
  const [globalSaveFeedback, setGlobalSaveFeedback] = useState(null);

  // Shared metadata (saved sets, watchlists, catalog, open weights)
  const [savedSets, setSavedSets] = useState([]);
  const [watchlists, setWatchlists] = useState([]);
  const [openWeightsByAssetId, setOpenWeightsByAssetId] = useState({});
  const [corrSyncState, setCorrSyncState] = useState({ missingCount: 0, decoupledTarget: null, windowKey: '1a' });

  // Quick-action modals state
  const [accounts, setAccounts] = useState([]);
  const [assets, setAssets] = useState([]);
  const [showTradeModal, setShowTradeModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSnapshotModal, setShowSnapshotModal] = useState(false);

  const globalActiveSetId = useMemo(() => {
    if (!globalSourceKey.startsWith('set:')) return null;
    const id = Number(globalSourceKey.slice(4));
    return Number.isInteger(id) && id > 0 ? id : null;
  }, [globalSourceKey]);

  const globalActiveWatchlistId = useMemo(() => {
    if (!globalSourceKey.startsWith('wl:')) return null;
    const id = Number(globalSourceKey.slice(3));
    return Number.isInteger(id) && id > 0 ? id : null;
  }, [globalSourceKey]);

  const activeGlobalSavedSet = useMemo(
    () => (globalActiveSetId ? savedSets.find((s) => s.id === globalActiveSetId) || null : null),
    [globalActiveSetId, savedSets]
  );

  const loadSharedMetadata = useCallback(async () => {
    try {
      const [setsRes, wlRes, astRes] = await Promise.all([
        fetchCorrelationSets(),
        fetchWatchlists(),
        fetchCarteraAssets()
      ]);
      if (setsRes?.success) setSavedSets(setsRes.data || []);
      if (wlRes?.success) setWatchlists(wlRes.data || []);
      if (astRes?.success) setAssets(astRes.data || []);
    } catch {
      // Non-fatal metadata load errors
    }
  }, []);

  useEffect(() => {
    loadSharedMetadata();
  }, [loadSharedMetadata, reloadToken]);

  const refreshSavedSets = useCallback(async () => {
    try {
      const setsRes = await fetchCorrelationSets();
      if (setsRes?.success) setSavedSets(setsRes.data || []);
    } catch {
      // Non-fatal
    }
  }, []);

  const handleOpenWeightsDetected = useCallback((weights) => {
    setOpenWeightsByAssetId((prev) => ({ ...prev, ...weights }));
  }, []);

  const handleCorrSyncStateChange = useCallback((nextState) => {
    setCorrSyncState(nextState);
  }, []);

  const loadPerformance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {
        base,
        rate_type: rateType,
        range,
        granularity,
        benchmark,
        peak_mode: peakMode,
        min_dd_pct: minDdPct,
        account_id: accountFilter || undefined,
        category_id: categoryFilter || undefined
      };
      if (globalSourceKey === 'custom' && globalCustomAssetIds.length > 0) {
        params.asset_ids = globalCustomAssetIds;
      } else if (globalActiveSetId) {
        params.set_id = globalActiveSetId;
      } else if (globalActiveWatchlistId) {
        params.watchlist_id = globalActiveWatchlistId;
      }

      const res = await fetchCarteraPerformance(params);
      if (res?.success) {
        setData(res.data);
        setWarnings(res.warnings || []);
        // Seed open weights from top_holdings when available
        const holdings = res.data?.top_holdings || [];
        if (holdings.length > 0) {
          setOpenWeightsByAssetId((prev) => {
            const next = { ...prev };
            for (const h of holdings) {
              if (h.asset_id && h.weight != null && next[h.asset_id] === undefined) {
                next[h.asset_id] = Number((h.weight * 100).toFixed(1));
              }
            }
            return next;
          });
        }
      } else {
        setError(res?.error || 'No se pudo cargar el rendimiento histórico.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión al cargar rendimiento.');
    } finally {
      setLoading(false);
    }
  }, [
    base,
    rateType,
    range,
    granularity,
    benchmark,
    peakMode,
    minDdPct,
    accountFilter,
    categoryFilter,
    globalSourceKey,
    globalCustomAssetIds,
    globalActiveSetId,
    globalActiveWatchlistId
  ]);

  useEffect(() => {
    loadPerformance();
  }, [loadPerformance, reloadToken]);

  const loadModalDependencies = useCallback(async () => {
    try {
      const [accRes, astRes] = await Promise.all([
        fetchAccounts(false),
        fetchCarteraAssets()
      ]);
      if (accRes?.success) setAccounts(accRes.data || []);
      if (astRes?.success) setAssets(astRes.data || []);
    } catch {
      // Ignore secondary modal preload errors
    }
  }, []);

  const handleOpenTrade = () => {
    loadModalDependencies();
    setShowTradeModal(true);
  };

  const handleOpenImport = () => {
    loadModalDependencies();
    setShowImportModal(true);
  };

  const handleGlobalSourceChange = (nextKey) => {
    setGlobalSourceKey(nextKey);
    setGlobalSaveFeedback(null);
    if (nextKey === 'all') {
      setGlobalSaveName('');
    } else if (nextKey.startsWith('set:')) {
      const id = Number(nextKey.slice(4));
      const found = savedSets.find((s) => s.id === id);
      if (found) {
        setGlobalCustomAssetIds(found.asset_ids || []);
        setGlobalSaveName(found.name || '');
      }
    }
  };

  const handleToggleGlobalAsset = (assetId) => {
    setGlobalSaveFeedback(null);
    setGlobalCustomAssetIds((prev) => (
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId]
    ));
    setGlobalSourceKey('custom');
  };

  const handleGlobalSelectAllOpen = () => {
    const openIds = Object.keys(openWeightsByAssetId).map(Number).filter((id) => id > 0);
    if (openIds.length > 0) {
      setGlobalCustomAssetIds(openIds);
      setGlobalSourceKey('custom');
    } else {
      setGlobalSourceKey('all');
      setGlobalCustomAssetIds([]);
    }
    setGlobalSaveFeedback(null);
  };

  const handleGlobalClearSelection = () => {
    setGlobalCustomAssetIds([]);
    setGlobalSourceKey('all');
    setGlobalSaveFeedback(null);
  };

  const handleSaveGlobalSet = async (e) => {
    e.preventDefault();
    const cleanName = globalSaveName.trim();
    if (!cleanName) {
      setGlobalSaveFeedback({ type: 'error', text: 'Ingresá un nombre para guardar la selección.' });
      return;
    }
    if (globalCustomAssetIds.length < 2) {
      setGlobalSaveFeedback({ type: 'error', text: 'Elegí al menos 2 activos para guardar la selección.' });
      return;
    }

    setSavingGlobalSet(true);
    setGlobalSaveFeedback(null);
    try {
      const matchExisting = savedSets.find(
        (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      const corrWin = ['1s', '2s', 'MTD', '1m'].includes(range) ? '3m' : range === 'Todo' ? '10a' : range;
      const defaultFreq = granularity === 'auto' ? 'weekly' : granularity;
      const payload = {
        name: cleanName,
        asset_ids: globalCustomAssetIds,
        include_benchmark: benchmark !== 'NONE',
        default_window: corrWin,
        default_frequency: defaultFreq
      };

      const res = matchExisting
        ? await updateCorrelationSet(matchExisting.id, payload)
        : await createCorrelationSet(payload);

      if (res?.success && res.data) {
        await refreshSavedSets();
        setGlobalSourceKey(`set:${res.data.id}`);
        setGlobalSaveFeedback({
          type: 'ok',
          text: matchExisting ? `Selección "${res.data.name}" actualizada.` : `Selección "${res.data.name}" guardada.`
        });
      } else {
        setGlobalSaveFeedback({ type: 'error', text: res?.error || 'No se pudo guardar la selección.' });
      }
    } catch (err) {
      setGlobalSaveFeedback({ type: 'error', text: err.message || 'Error al guardar la selección.' });
    } finally {
      setSavingGlobalSet(false);
    }
  };

  const handleDeleteGlobalSavedSet = async () => {
    if (!activeGlobalSavedSet) return;
    if (!window.confirm(`¿Eliminar la selección guardada "${activeGlobalSavedSet.name}"?`)) return;

    try {
      const res = await deleteCorrelationSet(activeGlobalSavedSet.id);
      if (res?.success) {
        await refreshSavedSets();
        setGlobalSourceKey('all');
        setGlobalCustomAssetIds([]);
        setGlobalSaveName('');
        setGlobalSaveFeedback(null);
      } else {
        setError(res?.error || 'No se pudo eliminar la selección.');
      }
    } catch (err) {
      setError(err.message || 'Error al eliminar la selección.');
    }
  };

  const handleSyncHistory = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const mergedAssetIds = new Set();
      let setIdToSync = null;
      let watchlistIdToSync = null;

      // Global selection
      if (globalSourceKey === 'custom' && globalCustomAssetIds.length > 0) {
        for (const id of globalCustomAssetIds) mergedAssetIds.add(id);
      } else if (globalActiveSetId) {
        setIdToSync = globalActiveSetId;
      } else if (globalActiveWatchlistId) {
        watchlistIdToSync = globalActiveWatchlistId;
      }

      // Also include any decoupled correlation matrix selection
      const dec = corrSyncState.decoupledTarget;
      if (dec) {
        if (Array.isArray(dec.asset_ids)) {
          for (const id of dec.asset_ids) mergedAssetIds.add(id);
        }
        if (dec.set_id) {
          if (!setIdToSync) {
            setIdToSync = dec.set_id;
          } else if (setIdToSync !== dec.set_id) {
            const extraSet = savedSets.find((s) => s.id === dec.set_id);
            for (const id of extraSet?.asset_ids || []) mergedAssetIds.add(id);
          }
        }
        if (dec.watchlist_id && !watchlistIdToSync) {
          watchlistIdToSync = dec.watchlist_id;
        }
      }

      const syncRange = widestRange(range, corrSyncState.windowKey || '1a');
      const payload = {
        benchmark,
        range: syncRange
      };
      if (mergedAssetIds.size > 0) payload.asset_ids = [...mergedAssetIds];
      if (setIdToSync) payload.set_id = setIdToSync;
      if (watchlistIdToSync) payload.watchlist_id = watchlistIdToSync;

      const res = await syncCarteraPerformance(payload);
      if (res?.success && res.data) {
        const d = res.data;
        const syncedCount = d.synced_symbols?.length || 0;
        const skippedCount = d.skipped_symbols?.length || 0;
        const failedCount = d.failed_symbols?.length || 0;
        if (syncedCount === 0 && failedCount === 0) {
          setSyncNotice({
            type: 'ok',
            text: `Histórico ya al día para ${syncRange} (${skippedCount} símbolos verificados, 0 llamadas de red).`
          });
        } else {
          setSyncNotice({
            type: failedCount > 0 ? 'warn' : 'ok',
            text: `Sincronizados ${syncedCount} símbolos (${d.points_saved} cierres diarios guardados)${skippedCount > 0 ? `, ${skippedCount} al día` : ''}${failedCount > 0 ? `, ${failedCount} sin serie en Yahoo` : ''}.`
          });
        }
        await loadPerformance();
        setSyncVersion((v) => v + 1);
      } else {
        setSyncNotice({ type: 'warn', text: res?.error || 'No se pudo sincronizar el histórico.' });
      }
    } catch (err) {
      setSyncNotice({ type: 'warn', text: err.message || 'Error de red al sincronizar histórico.' });
    } finally {
      setSyncing(false);
    }
  };

  const series = useMemo(() => data?.series || [], [data]);
  const metrics = data?.metrics || {};
  const drawdown = data?.drawdown || null;
  const ddKpis = drawdown?.kpis || {};
  const coverage = data?.coverage || {};
  const summary = data?.portfolio_summary || {};
  const cashBreakdown = data?.cash_breakdown || {};
  const topHoldings = data?.top_holdings || [];
  const thirdParty = data?.third_party || null;
  const benchmarks = data?.benchmarks || [];
  const filterAccounts = data?.filter_options?.accounts || [];
  const filterCategories = data?.filter_options?.categories || [];
  const activeBenchmark = data?.benchmark || { id: benchmark, label: benchmark };
  const capitalOrigin = summary?.capital_origin || null;

  const handleSelectEpisode = useCallback((ep) => {
    setSelectedEpisode(ep);
    if (ep) {
      setChartMode('drawdown');
    }
  }, []);

  const activeEpisode = useMemo(() => {
    if (!selectedEpisode) return null;
    const list = drawdown?.episodes || [];
    return list.find(
      (ep) => ep.peak_date === selectedEpisode.peak_date && ep.trough_date === selectedEpisode.trough_date
    ) || null;
  }, [selectedEpisode, drawdown]);

  // Snap selected episode dates to actual x-axis points present in `series`
  const highlightedRange = useMemo(() => {
    if (!activeEpisode || !series.length) return null;
    const startTarget = activeEpisode.peak_date;
    const endTarget = activeEpisode.recovery_date || series[series.length - 1].date;
    const x1Pt = series.find((p) => p.date >= startTarget) || series[0];
    let x2Pt = series[series.length - 1];
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i].date <= endTarget) {
        x2Pt = series[i];
        break;
      }
    }
    if (!x1Pt || !x2Pt) return null;
    return { x1: x1Pt.date, x2: x2Pt.date };
  }, [activeEpisode, series]);

  // Dynamic gradient offset for green (> 0%) / red (< 0%) split in TWR chart
  const twrZeroOffset = useMemo(() => {
    if (!series.length) return 0.5;
    const vals = series.map((p) => p.twr_pct).filter((v) => v != null && Number.isFinite(v));
    if (!vals.length) return 0.5;
    const max = Math.max(...vals);
    const min = Math.min(...vals);
    if (max <= 0) return 0;
    if (min >= 0) return 1;
    return max / (max - min);
  }, [series]);

  // Dynamic gradient offset for green (> $0) / red (< $0) split in PnL ($) chart
  const pnlZeroOffset = useMemo(() => {
    if (!series.length) return 0.5;
    const vals = series.map((p) => p.pnl_value).filter((v) => v != null && Number.isFinite(v));
    if (!vals.length) return 0.5;
    const max = Math.max(...vals);
    const min = Math.min(...vals);
    if (max <= 0) return 0;
    if (min >= 0) return 1;
    return max / (max - min);
  }, [series]);

  const hasBenchmarkSeries = useMemo(
    () => benchmark !== 'NONE' && series.some((p) => p.benchmark_pct !== null && p.benchmark_pct !== undefined),
    [benchmark, series]
  );

  const hasBenchDdSeries = useMemo(
    () => benchmark !== 'NONE' && series.some((p) => p.bench_dd_pct !== null && p.bench_dd_pct !== undefined),
    [benchmark, series]
  );

  const dayChangePositive = (summary.day_change_base ?? 0) >= 0;
  const unrealizedPositive = (summary.unrealized_pnl ?? 0) >= 0;
  const realizedPositive = (summary.realized_pnl_total ?? 0) >= 0;

  const selectionInfo = data?.selection_info || null;
  const needsSyncHighlight = corrSyncState.missingCount > 0 || (coverage.coverage_pct != null && coverage.coverage_pct < 100);

  return (
    <div className="space-y-5">
      {/* Unified Global Filter Bar (Opción B — 2 compact rows) */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        {/* Row 1: Currency, Broker, Block, Universe/Selection, Benchmark & Single Sync */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              value={base}
              onChange={setBase}
              options={[
                { value: 'USD', label: 'USD' },
                { value: 'ARS', label: 'ARS' }
              ]}
            />
            {base === 'ARS' && (
              <SegmentedControl
                value={rateType}
                onChange={setRateType}
                options={[
                  { value: 'ccl', label: 'CCL' },
                  { value: 'cripto', label: 'Cripto' }
                ]}
              />
            )}

            {filterAccounts.length > 0 && (
              <select
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500"
                aria-label="Filtrar por broker"
              >
                <option value="">Todos los brokers</option>
                {filterAccounts.map((acc) => (
                  <option key={acc.id} value={String(acc.id)}>
                    {acc.name}
                  </option>
                ))}
              </select>
            )}

            {filterCategories.length > 0 && (
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500"
                aria-label="Filtrar por bloque estratégico"
              >
                <option value="">Todos los bloques</option>
                {filterCategories.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {cat.parent_id ? `↳ ${cat.name}` : cat.name}
                  </option>
                ))}
              </select>
            )}

            {/* Global Universe / Selection */}
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={globalSourceKey}
                onChange={(e) => handleGlobalSourceChange(e.target.value)}
                aria-label="Universo o selección de activos"
                className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 max-w-[240px]"
              >
                <option value="all">Toda la cartera (según Broker/Bloque)</option>
                {watchlists.length > 0 && (
                  <optgroup label="Watchlists">
                    {watchlists.map((wl) => (
                      <option key={wl.id} value={`wl:${wl.id}`}>
                        Watchlist: {wl.name} ({wl.item_count ?? 0})
                      </option>
                    ))}
                  </optgroup>
                )}
                {savedSets.length > 0 && (
                  <optgroup label="Mis selecciones guardadas">
                    {savedSets.map((s) => (
                      <option key={s.id} value={`set:${s.id}`}>
                        {s.name} ({s.asset_ids?.length || 0} activos)
                      </option>
                    ))}
                  </optgroup>
                )}
                {globalSourceKey === 'custom' && (
                  <optgroup label="Personalizada">
                    <option value="custom">
                      Personalizada ({globalCustomAssetIds.length} activos)
                    </option>
                  </optgroup>
                )}
              </select>

              <button
                type="button"
                onClick={() => {
                  setShowGlobalCustomizer((prev) => !prev);
                  setGlobalSaveFeedback(null);
                }}
                className={`${secondaryButtonClass} inline-flex items-center gap-1 text-xs px-2.5 py-1.5`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showGlobalCustomizer ? 'Cerrar' : 'Personalizar'}</span>
              </button>

              {activeGlobalSavedSet && (
                <button
                  type="button"
                  onClick={handleDeleteGlobalSavedSet}
                  className="inline-flex items-center gap-1 text-xs px-2 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 transition"
                  title="Eliminar esta selección guardada"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Global Benchmark */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400">Benchmark:</span>
              <select
                value={benchmark}
                onChange={(e) => setBenchmark(e.target.value)}
                aria-label="Benchmark de comparación"
                className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500"
              >
                {(benchmarks.length > 0 ? benchmarks : [{ id: 'SP500', label: 'S&P 500' }]).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {data?.last_sync_at && (
              <span className="text-[11px] text-slate-500 hidden lg:inline">
                Histórico: {formatDate(data.last_sync_at.slice(0, 10))}
              </span>
            )}
            <button
              type="button"
              onClick={handleSyncHistory}
              disabled={syncing}
              className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition font-medium ${
                needsSyncHighlight
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 hover:bg-amber-500/25'
                  : 'bg-slate-950 border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
              title="Sincroniza cierres diarios, backfill del rango activo y activos de tu selección"
            >
              {syncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              ) : (
                <RotateCcw className={`w-3.5 h-3.5 ${needsSyncHighlight ? 'text-amber-300' : 'text-emerald-400'}`} />
              )}
              <span>Sincronizar histórico</span>
              {corrSyncState.missingCount > 0 && !syncing && (
                <span className="px-1.5 rounded-full bg-amber-500/30 text-amber-100 text-[10px] tabular-nums">
                  {corrSyncState.missingCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Global Asset Customizer Drawer */}
        {showGlobalCustomizer && (
          <AssetSelectionDrawer
            title="Personalizar universo global"
            catalogAssets={assets}
            openWeightsByAssetId={openWeightsByAssetId}
            selectedAssetIds={globalCustomAssetIds}
            onToggleAsset={handleToggleGlobalAsset}
            onSelectAllOpen={handleGlobalSelectAllOpen}
            onClearSelection={handleGlobalClearSelection}
            onClose={() => setShowGlobalCustomizer(false)}
            savedSets={savedSets}
            saveName={globalSaveName}
            onSaveNameChange={(val) => {
              setGlobalSaveName(val);
              setGlobalSaveFeedback(null);
            }}
            onSaveSet={handleSaveGlobalSet}
            savingSet={savingGlobalSet}
            saveFeedback={globalSaveFeedback}
          />
        )}

        {/* Transparent notice when selection includes unheld/watchlist assets */}
        {selectionInfo && selectionInfo.unheld_tickers?.length > 0 && (
          <div className="flex items-start gap-2 text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3.5 py-2">
            <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong>{selectionInfo.unheld_tickers.length}</strong> activo{selectionInfo.unheld_tickers.length === 1 ? '' : 's'} de la selección sin operaciones en este ámbito ({selectionInfo.unheld_tickers.join(', ')}): TWR y Drawdown se calculan sobre las <strong>{selectionInfo.held_count}</strong> posiciones reales; la Matriz de Correlación incluye todos los activos.
            </span>
          </div>
        )}
      </div>

      {syncNotice && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs flex items-center gap-2 border ${
            syncNotice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          }`}
        >
          {syncNotice.type === 'ok' ? (
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
          )}
          <span>{syncNotice.text}</span>
        </div>
      )}

      <ErrorBox message={error} />
      <WarningBox items={warnings} />

      {/* Main IBKR-style Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Compact Rail */}
        <aside className="xl:col-span-3 space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            {/* Total Value + Today Change */}
            <div>
              <div className="text-xs uppercase tracking-wider text-slate-400 font-medium">
                Valor Consolidado
              </div>
              <div className="text-2xl font-bold text-white tabular-nums mt-1">
                {loading && !data ? '…' : formatMoney(summary.total_value, base)}
              </div>
              {summary.day_change_base != null && (
                <div className={`flex items-center gap-1.5 text-xs font-medium mt-1 tabular-nums ${dayChangePositive ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {dayChangePositive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                  <span>
                    Hoy: {dayChangePositive ? '+' : ''}{formatMoney(summary.day_change_base, base)}
                    {summary.day_change_pct != null ? ` (${formatPct(summary.day_change_pct)})` : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Capital Origin Micro-Bar */}
            {capitalOrigin && capitalOrigin.own_capital_pct != null && (
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Propio vs. Ganancias</span>
                  {capitalOrigin.is_estimated && (
                    <span className="text-[10px] text-amber-400/90" title="Sin depósitos registrados en brokers: estimado desde costo y PyG realizada">
                      estimado
                    </span>
                  )}
                </div>
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden flex">
                  <div
                    className="h-full bg-sky-500 transition-all"
                    style={{ width: `${Math.max(0, Math.min(100, capitalOrigin.own_capital_pct))}%` }}
                  />
                  <div
                    className="h-full bg-emerald-400 transition-all"
                    style={{ width: `${Math.max(0, Math.min(100, capitalOrigin.gain_capital_pct))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-sky-300">
                    Propio {formatPct(capitalOrigin.own_capital_pct, { signed: false, decimals: 1 })}
                  </span>
                  <span className="text-emerald-400">
                    Gan. {formatPct(capitalOrigin.gain_capital_pct, { signed: false, decimals: 1 })}
                  </span>
                </div>
              </div>
            )}

            {/* Cash Free / Reserved */}
            <div className="pt-3 border-t border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-slate-500" />
                  Efectivo en brokers
                </span>
                <span className="text-slate-200 font-medium tabular-nums">
                  {formatMoney(cashBreakdown.total_cash_base, base)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] pl-5">
                <span className="text-slate-500">Libre</span>
                <span className="text-slate-300 tabular-nums">
                  {formatMoney(cashBreakdown.free_cash_base, base)}
                </span>
              </div>
              {cashBreakdown.reserved_cash_base > 0 && (
                <div className="flex items-center justify-between text-[11px] pl-5">
                  <span className="text-amber-400/90">Reservado</span>
                  <span className="text-amber-300 tabular-nums">
                    {formatMoney(cashBreakdown.reserved_cash_base, base)}
                  </span>
                </div>
              )}
            </div>

            {/* Unrealized & Realized PnL */}
            <div className="pt-3 border-t border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">PyG No Realizada</span>
                <span className={`font-semibold tabular-nums ${unrealizedPositive ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {summary.unrealized_pnl != null ? (
                    <>
                      {summary.unrealized_pnl > 0 ? '+' : ''}
                      {formatMoney(summary.unrealized_pnl, base)}
                    </>
                  ) : '—'}
                </span>
              </div>
              {summary.unrealized_return != null && (
                <div className="flex items-center justify-end text-[11px] tabular-nums">
                  <span className={unrealizedPositive ? 'text-emerald-400/90' : 'text-rose-400/90'}>
                    {formatPct(summary.unrealized_return * 100)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="text-slate-400">PyG Realizada</span>
                <span className={`font-medium tabular-nums ${realizedPositive ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {summary.realized_pnl_total != null ? (
                    <>
                      {summary.realized_pnl_total > 0 ? '+' : ''}
                      {formatMoney(summary.realized_pnl_total, base)}
                    </>
                  ) : '—'}
                </span>
              </div>
            </div>

            {/* Drawdown Micro-Summary */}
            {ddKpis.current_dd_pct != null && (
              <div className="pt-3 border-t border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">DD Actual</span>
                  <span className={`font-semibold tabular-nums ${ddKpis.current_dd_pct < -0.001 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {formatPct(ddKpis.current_dd_pct)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Max DD ({range})</span>
                  <span className={`font-medium tabular-nums ${(ddKpis.max_dd_pct ?? 0) < -0.001 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {formatPct(ddKpis.max_dd_pct)}
                  </span>
                </div>
              </div>
            )}

            {/* Third Party Custody */}
            {thirdParty && thirdParty.total_value_base > 0 && (
              <div className="pt-3 border-t border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-amber-300/90">Custodia terceros</span>
                  <span className="text-amber-200 font-medium tabular-nums">
                    {formatMoney(thirdParty.total_value_base, base)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(thirdParty.groups || []).map((g) => (
                    <span
                      key={g.id}
                      className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 tabular-nums"
                    >
                      {g.name}: {formatMoney(g.total_value_base, base, { maxDecimals: 0 })}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Action Shortcuts */}
            <div className="pt-3 border-t border-slate-800 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleOpenTrade}
                className={`${primaryButtonClass} w-full flex items-center justify-center gap-1.5 text-xs`}
              >
                <Plus className="w-3.5 h-3.5" />
                Operación
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleOpenImport}
                  className={`${secondaryButtonClass} flex items-center justify-center gap-1 text-xs px-2`}
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  IBKR
                </button>
                <button
                  type="button"
                  onClick={() => setShowSnapshotModal(true)}
                  className={`${secondaryButtonClass} flex items-center justify-center gap-1 text-xs px-2`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Exportar .md
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Right Main Column */}
        <div className="xl:col-span-9 min-w-0 space-y-6">
          {/* Primary Chart Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            {/* Chart Mode & Chart-specific Sub-Controls Only */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <SegmentedControl
                  value={chartMode}
                  onChange={setChartMode}
                  options={[
                    { value: 'value', label: 'Valor' },
                    { value: 'twr', label: 'Rendimiento (TWR)' },
                    { value: 'drawdown', label: 'Drawdown' }
                  ]}
                />

                {chartMode === 'value' && (
                  <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                    <button
                      type="button"
                      onClick={() => setValueSubMode('total')}
                      className={`px-2.5 py-1 text-xs rounded-md transition font-medium ${
                        valueSubMode === 'total'
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Monto total
                    </button>
                    <button
                      type="button"
                      onClick={() => setValueSubMode('pnl')}
                      className={`px-2.5 py-1 text-xs rounded-md transition font-medium ${
                        valueSubMode === 'pnl'
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Ganancia / Pérdida ($)
                    </button>
                  </div>
                )}

                {chartMode === 'drawdown' && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Referencia pico:</span>
                    <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => setPeakMode('window')}
                        className={`px-2.5 py-1 text-xs rounded-md transition font-medium ${
                          peakMode === 'window'
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Período
                      </button>
                      <button
                        type="button"
                        onClick={() => setPeakMode('all_time')}
                        className={`px-2.5 py-1 text-xs rounded-md transition font-medium ${
                          peakMode === 'all_time'
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Histórico
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 hidden sm:inline">Granularidad:</span>
                  <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                    {GRANULARITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setGranularity(opt.value)}
                        className={`px-2.5 py-1 text-xs rounded-md transition font-medium ${
                          granularity === opt.value
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {data?.effective_granularity && (
                  <span className="text-[11px] text-slate-500 hidden xl:inline">
                    {GRANULARITY_LABELS[data.effective_granularity] || data.effective_granularity}
                    {granularity === 'auto' ? ' (Auto)' : ''} · TWR diario
                  </span>
                )}
              </div>
            </div>

            {/* Chart 15 Extended Range Pills (independent from Correlation Matrix) */}
            <div className="flex flex-wrap items-center gap-1 pt-1">
              {SHORT_RANGE_OPTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition border ${
                    range === r
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
                  }`}
                >
                  {r}
                </button>
              ))}
              <span className="h-4 w-px bg-slate-800 mx-0.5 hidden sm:inline-block" aria-hidden="true" />
              {LONG_RANGE_OPTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  title={r === 'DTD' ? 'Década hasta la fecha (desde 01/01/2020)' : undefined}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition border ${
                    range === r
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            {/* Period Summary Strip */}
            {series.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
                {chartMode === 'drawdown' ? (
                  <>
                    <div>
                      <div className="text-[11px] text-slate-400">Drawdown Actual</div>
                      <div className={`text-lg font-bold tabular-nums ${(ddKpis.current_dd_pct ?? 0) < -0.001 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {ddKpis.current_dd_pct != null ? formatPct(ddKpis.current_dd_pct) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Max Drawdown ({range})</div>
                      <div className={`text-lg font-bold tabular-nums ${(ddKpis.max_dd_pct ?? 0) < -0.001 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {ddKpis.max_dd_pct != null ? formatPct(ddKpis.max_dd_pct) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Max DD ({activeBenchmark.label})</div>
                      <div className="text-lg font-bold tabular-nums text-violet-300">
                        {ddKpis.bench_max_dd_pct != null ? formatPct(ddKpis.bench_max_dd_pct) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Bajo el agua ({range})</div>
                      <div className="text-lg font-semibold tabular-nums text-slate-200">
                        {ddKpis.pct_days_underwater != null
                          ? formatPct(ddKpis.pct_days_underwater, { signed: false, decimals: 1 })
                          : '—'}
                      </div>
                    </div>
                  </>
                ) : chartMode === 'twr' ? (
                  <>
                    <div>
                      <div className="text-[11px] text-slate-400">Tu Cartera (TWR)</div>
                      <div className={`text-lg font-bold tabular-nums ${(metrics.twr_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {formatPct(metrics.twr_pct)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">
                        {activeBenchmark.label}
                      </div>
                      <div className="text-lg font-bold tabular-nums text-violet-300">
                        {metrics.benchmark_pct != null ? formatPct(metrics.benchmark_pct) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Diferencia (Alpha)</div>
                      <div className={`text-lg font-bold tabular-nums ${(metrics.excess_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {metrics.excess_pct != null ? formatPct(metrics.excess_pct) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Flujos netos ({range})</div>
                      <div className="text-lg font-semibold tabular-nums text-slate-200">
                        {formatMoney(metrics.net_flows_range, base)}
                      </div>
                    </div>
                  </>
                ) : valueSubMode === 'pnl' ? (
                  <>
                    <div>
                      <div className="text-[11px] text-slate-400">PyG al inicio ({range})</div>
                      <div className={`text-lg font-semibold tabular-nums ${(metrics.start_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {metrics.start_pnl != null ? (
                          <>
                            {metrics.start_pnl > 0 ? '+' : ''}
                            {formatMoney(metrics.start_pnl, base)}
                          </>
                        ) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">PyG acumulada actual</div>
                      <div className={`text-lg font-bold tabular-nums ${(metrics.end_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {metrics.end_pnl != null ? (
                          <>
                            {metrics.end_pnl > 0 ? '+' : ''}
                            {formatMoney(metrics.end_pnl, base)}
                          </>
                        ) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Variación PyG ({range})</div>
                      <div className={`text-lg font-bold tabular-nums ${(metrics.pnl_change ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {metrics.pnl_change != null ? (
                          <>
                            {metrics.pnl_change > 0 ? '+' : ''}
                            {formatMoney(metrics.pnl_change, base)}
                          </>
                        ) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Flujos netos ({range})</div>
                      <div className="text-lg font-semibold tabular-nums text-slate-200">
                        {formatMoney(metrics.net_flows_range, base)}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-[11px] text-slate-400">Valor inicial ({range})</div>
                      <div className="text-lg font-semibold tabular-nums text-slate-200">
                        {formatMoney(metrics.start_value, base)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Valor actual</div>
                      <div className="text-lg font-bold tabular-nums text-white">
                        {formatMoney(metrics.end_value, base)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Variación ({range})</div>
                      <div className={`text-lg font-bold tabular-nums ${(metrics.value_change ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {metrics.value_change != null ? (
                          <>
                            {metrics.value_change > 0 ? '+' : ''}
                            {formatMoney(metrics.value_change, base)}
                          </>
                        ) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Flujos netos ({range})</div>
                      <div className="text-lg font-semibold tabular-nums text-slate-200">
                        {formatMoney(metrics.net_flows_range, base)}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Chart Body */}
            <div className="h-[340px] w-full">
              {loading && !data ? (
                <div className="h-full flex items-center justify-center text-slate-400 text-sm gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  Calculando serie histórica…
                </div>
              ) : series.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 gap-2 border border-dashed border-slate-800 rounded-xl p-6">
                  <BarChart3 className="w-8 h-8 text-slate-600" />
                  <p className="text-sm text-slate-300 font-medium">
                    Todavía no hay historial operativo suficiente para graficar.
                  </p>
                  <p className="text-xs text-slate-500 max-w-md">
                    Registrá operaciones o importá tu extracto de IBKR y presioná &ldquo;Sincronizar histórico&rdquo; para descargar cierres diarios.
                  </p>
                </div>
              ) : chartMode === 'value' && valueSubMode === 'pnl' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="pnlSplitStroke" x1="0" y1="0" x2="0" y2="1">
                        <stop offset={pnlZeroOffset} stopColor="#10b981" stopOpacity={1} />
                        <stop offset={pnlZeroOffset} stopColor="#f43f5e" stopOpacity={1} />
                      </linearGradient>
                      <linearGradient id="pnlSplitFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset={0} stopColor="#10b981" stopOpacity={0.28} />
                        <stop offset={pnlZeroOffset} stopColor="#10b981" stopOpacity={0.03} />
                        <stop offset={pnlZeroOffset} stopColor="#f43f5e" stopOpacity={0.03} />
                        <stop offset={1} stopColor="#f43f5e" stopOpacity={0.28} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d) => formatAxisDate(d, range)}
                      stroke="#64748b"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      minTickGap={28}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactMoney(v, base)}
                      stroke="#64748b"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      width={68}
                    />
                    <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                    <Tooltip
                      content={
                        <PerformanceTooltip
                          chartMode="value"
                          valueSubMode="pnl"
                          base={base}
                          benchmarkLabel={activeBenchmark.label}
                        />
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="pnl_value"
                      stroke="url(#pnlSplitStroke)"
                      strokeWidth={2.2}
                      fill="url(#pnlSplitFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : chartMode === 'value' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="carteraValFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d) => formatAxisDate(d, range)}
                      stroke="#64748b"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      minTickGap={28}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactMoney(v, base)}
                      stroke="#64748b"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      width={68}
                    />
                    <Tooltip
                      content={
                        <PerformanceTooltip
                          chartMode="value"
                          valueSubMode="total"
                          base={base}
                          benchmarkLabel={activeBenchmark.label}
                        />
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#carteraValFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : chartMode === 'drawdown' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={series} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="ddUnderwaterFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.08} />
                        <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.42} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d) => formatAxisDate(d, range)}
                      stroke="#64748b"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      minTickGap={28}
                    />
                    <YAxis
                      domain={['auto', 0]}
                      tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                      stroke="#64748b"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      width={54}
                    />
                    <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                    {highlightedRange && (
                      <ReferenceArea
                        x1={highlightedRange.x1}
                        x2={highlightedRange.x2}
                        fill="#f43f5e"
                        fillOpacity={0.14}
                        stroke="#f43f5e"
                        strokeOpacity={0.45}
                        strokeDasharray="3 3"
                      />
                    )}
                    <Tooltip
                      content={
                        <PerformanceTooltip
                          chartMode="drawdown"
                          base={base}
                          benchmarkLabel={activeBenchmark.label}
                        />
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="dd_pct"
                      name="Tu Drawdown"
                      stroke="#f43f5e"
                      strokeWidth={2}
                      fill="url(#ddUnderwaterFill)"
                      baseValue={0}
                      isAnimationActive={false}
                    />
                    {hasBenchDdSeries && (
                      <Line
                        type="monotone"
                        dataKey="bench_dd_pct"
                        name={`${activeBenchmark.label} DD`}
                        stroke="#a78bfa"
                        strokeWidth={1.7}
                        strokeDasharray="5 4"
                        dot={false}
                        isAnimationActive={false}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={series} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="twrSplitStroke" x1="0" y1="0" x2="0" y2="1">
                        <stop offset={twrZeroOffset} stopColor="#10b981" stopOpacity={1} />
                        <stop offset={twrZeroOffset} stopColor="#f43f5e" stopOpacity={1} />
                      </linearGradient>
                      <linearGradient id="twrSplitFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset={0} stopColor="#10b981" stopOpacity={0.28} />
                        <stop offset={twrZeroOffset} stopColor="#10b981" stopOpacity={0.03} />
                        <stop offset={twrZeroOffset} stopColor="#f43f5e" stopOpacity={0.03} />
                        <stop offset={1} stopColor="#f43f5e" stopOpacity={0.28} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d) => formatAxisDate(d, range)}
                      stroke="#64748b"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      minTickGap={28}
                    />
                    <YAxis
                      tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                      stroke="#64748b"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      width={54}
                    />
                    <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                    <Tooltip
                      content={
                        <PerformanceTooltip
                          chartMode="twr"
                          base={base}
                          benchmarkLabel={activeBenchmark.label}
                        />
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="twr_pct"
                      name="Tu cartera (TWR)"
                      stroke="url(#twrSplitStroke)"
                      strokeWidth={2.2}
                      fill="url(#twrSplitFill)"
                      isAnimationActive={false}
                    />
                    {hasBenchmarkSeries && (
                      <Line
                        type="monotone"
                        dataKey="benchmark_pct"
                        name={activeBenchmark.label}
                        stroke="#a78bfa"
                        strokeWidth={1.8}
                        dot={false}
                        isAnimationActive={false}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Coverage / Benchmark Hint */}
            {(coverage.coverage_pct < 100 || (benchmark !== 'NONE' && !hasBenchmarkSeries && series.length > 0)) && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 bg-slate-950/70 border border-slate-800 rounded-xl px-3.5 py-2">
                <Info className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  {coverage.coverage_pct < 100 && (
                    <>
                      Cobertura de cierres históricos: <strong className="text-slate-200">{coverage.coverage_pct}%</strong>
                      {coverage.fallback_tickers?.length > 0 && (
                        <> (respaldo con último precio en: {coverage.fallback_tickers.join(', ')})</>
                      )}
                      .{' '}
                    </>
                  )}
                  {benchmark !== 'NONE' && !hasBenchmarkSeries && (
                    <>
                      Sin cierres cacheados para <strong className="text-violet-300">{activeBenchmark.label}</strong>.{' '}
                    </>
                  )}
                  Presioná <strong className="text-emerald-300">Sincronizar histórico</strong> para actualizar los cierres diarios.
                </span>
              </div>
            )}
          </div>

          {/* Drawdown Risk & Episodes Panel */}
          {drawdown && (
            <DrawdownPanel
              drawdown={drawdown}
              benchmarkLabel={activeBenchmark.label}
              hasBenchmark={hasBenchDdSeries}
              range={range}
              minDdPct={minDdPct}
              onMinDdPctChange={setMinDdPct}
              selectedEpisode={activeEpisode}
              onSelectEpisode={handleSelectEpisode}
            />
          )}

          {/* Multi-Market Correlation Matrix Panel */}
          <CorrelationMatrixPanel
            base={base}
            rateType={rateType}
            benchmark={benchmark}
            accountFilter={accountFilter}
            categoryFilter={categoryFilter}
            globalSourceKey={globalSourceKey}
            globalCustomAssetIds={globalCustomAssetIds}
            globalActiveSetId={globalActiveSetId}
            globalActiveWatchlistId={globalActiveWatchlistId}
            savedSets={savedSets}
            watchlists={watchlists}
            catalogAssets={assets}
            openWeightsByAssetId={openWeightsByAssetId}
            onSavedSetsChanged={refreshSavedSets}
            onOpenWeightsDetected={handleOpenWeightsDetected}
            onSyncStateChange={handleCorrSyncStateChange}
            reloadToken={reloadToken + syncVersion}
          />

          {/* Top Holdings Card (IBKR style with green vertical bar) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-emerald-400" />
                Posiciones Principales
              </h2>
              <span className="text-xs text-slate-500">Top {topHoldings.length} por valor</span>
            </div>

            {topHoldings.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No hay posiciones abiertas en cartera propia.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {topHoldings.map((h) => {
                  const posDay = (h.day_change_pct ?? 0) >= 0;
                  return (
                    <div
                      key={h.asset_id}
                      className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-1 h-9 rounded-full bg-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-white">{h.ticker}</span>
                            {h.weight != null && (
                              <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 tabular-nums">
                                {formatPct(h.weight * 100, { signed: false, decimals: 1 })}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400 truncate max-w-[260px] sm:max-w-sm">
                            {h.name}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-6 shrink-0 text-right tabular-nums">
                        <div className="hidden sm:block">
                          <div className="text-xs text-slate-300">
                            {h.price != null ? formatMoney(h.price, h.price_currency || 'USD') : '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">Último</div>
                        </div>

                        <div className="min-w-[72px]">
                          <div className={`text-xs font-medium ${h.day_change_pct == null ? 'text-slate-500' : posDay ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {h.day_change_pct != null ? formatPct(h.day_change_pct) : '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">Hoy</div>
                        </div>

                        <div className="min-w-[100px]">
                          <div className="text-sm font-semibold text-white">
                            {formatMoney(h.value_base, base)}
                          </div>
                          {h.unrealized_return != null && (
                            <div className={`text-[11px] ${h.unrealized_return >= 0 ? 'text-emerald-400/90' : 'text-rose-400/90'}`}>
                              {formatPct(h.unrealized_return * 100)}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quick Action Modals */}
      {showTradeModal && (
        <TradeModal
          isOpen={showTradeModal}
          onClose={() => setShowTradeModal(false)}
          onSaved={() => {
            setShowTradeModal(false);
            loadPerformance();
          }}
          accounts={accounts}
          assets={assets}
        />
      )}

      {showImportModal && (
        <IbkrImportModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          onSuccess={() => {
            setShowImportModal(false);
            loadPerformance();
          }}
          accounts={accounts}
        />
      )}

      {showSnapshotModal && (
        <SnapshotExportModal
          base={base}
          rateType={rateType}
          onClose={() => setShowSnapshotModal(false)}
        />
      )}
    </div>
  );
}

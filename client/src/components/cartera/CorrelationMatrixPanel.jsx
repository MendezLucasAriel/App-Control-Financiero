import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Info,
  Layers,
  Loader2,
  PieChart,
  Plus,
  RotateCcw,
  Trash2
} from 'lucide-react';
import {
  SegmentedControl,
  ErrorBox,
  secondaryButtonClass
} from '../common/ui';
import { formatPct, formatDate } from '../../utils/format';
import {
  fetchCarteraCorrelations,
  createCorrelationSet,
  updateCorrelationSet,
  deleteCorrelationSet
} from '../../services/api';
import AssetSelectionDrawer from './AssetSelectionDrawer';

const SHORT_WINDOWS = ['3m', '6m', 'YTD', '1a'];
const LONG_WINDOWS = ['2a', '3a', '5a', '7a', '10a', 'DTD'];
const MONTHLY_DISALLOWED_WINDOWS = new Set(['3m', '6m', 'YTD']);

const FREQUENCY_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'daily', label: 'Diario' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'monthly', label: 'Mensual' }
];

const FREQUENCY_LABELS = {
  daily: 'Diario',
  weekly: 'Semanal',
  monthly: 'Mensual'
};

function recommendedFreqForWindow(win) {
  if (win === '3m') return 'daily';
  if (win === '6m' || win === 'YTD' || win === '1a' || win === '2a' || win === '3a') return 'weekly';
  return 'monthly';
}

function formatCorr(r) {
  if (r === null || r === undefined || !Number.isFinite(Number(r))) return '—';
  const n = Number(r);
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Math.abs(n));
  if (n > 0) return `+${formatted}`;
  if (n < 0) return `−${formatted}`;
  return '0,00';
}

function formatCorrPlain(r) {
  if (r === null || r === undefined || !Number.isFinite(Number(r))) return '—';
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(r));
}

function cellToneClass(r, isDiag) {
  if (isDiag) {
    return r === null
      ? 'bg-slate-950/70 text-slate-600 border-slate-800/60'
      : 'bg-slate-800/90 text-slate-400 border-slate-700/70';
  }
  if (r === null || r === undefined) {
    return 'bg-slate-950/70 text-slate-600 border-slate-800/60';
  }
  if (r < -0.35) return 'bg-emerald-500/35 text-emerald-100 border-emerald-500/40 font-semibold';
  if (r < -0.15) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/25';
  if (r < 0.40) return 'bg-slate-800/50 text-slate-300 border-slate-700/40';
  if (r < 0.70) return 'bg-amber-500/20 text-amber-200 border-amber-500/30';
  if (r < 0.85) return 'bg-rose-500/25 text-rose-200 border-rose-500/35 font-medium';
  return 'bg-rose-500/40 text-rose-100 border-rose-500/50 font-semibold';
}

function describeCorrelation(r) {
  if (r === null || r === undefined) {
    return {
      label: 'Sin datos suficientes',
      tone: 'text-slate-400',
      detail: 'Faltan observaciones comunes en esta ventana para estimar Pearson con confianza.'
    };
  }
  if (r >= 0.85) {
    return {
      label: 'Solapamiento muy alto',
      tone: 'text-rose-400',
      detail: 'Se mueven casi en tándem; aportan muy poca diversificación entre sí.'
    };
  }
  if (r >= 0.70) {
    return {
      label: 'Correlación positiva alta',
      tone: 'text-rose-300',
      detail: 'Comparten un factor de riesgo dominante en caídas y subas.'
    };
  }
  if (r >= 0.40) {
    return {
      label: 'Correlación moderada',
      tone: 'text-amber-300',
      detail: 'Dirección similar en tendencia general con margen parcial de desacoplamiento.'
    };
  }
  if (r >= -0.15) {
    return {
      label: 'Baja / independiente',
      tone: 'text-slate-200',
      detail: 'Comportamiento mayormente independiente: buena contribución a diversificación.'
    };
  }
  if (r >= -0.35) {
    return {
      label: 'Diversificador inverso moderado',
      tone: 'text-emerald-300',
      detail: 'Tiende a amortiguar caídas del otro activo en esta ventana.'
    };
  }
  return {
    label: 'Cobertura / inverso fuerte',
    tone: 'text-emerald-400',
    detail: 'Fuerte movimiento opuesto: amortigua drawdowns cuando el par cae.'
  };
}

function methodologyNoteForFrequency(freq) {
  if (freq === 'daily') {
    return 'Retornos diarios observados entre cierres hábiles reales (sin forward-fill de feriados ni fines de semana). Mínimo 15 observaciones comunes por par.';
  }
  if (freq === 'monthly') {
    return 'Retornos mensuales al último cierre real de cada mes (estándar institucional de largo plazo, sin forward-fill). Mínimo 10 observaciones comunes por par.';
  }
  return 'Retornos semanales al último cierre real de cada semana ISO (sin forward-fill). Elimina el desfase horario LSE↔NASDAQ y el calendario 24/7 de cripto. Mínimo 10 observaciones comunes por par.';
}

export default function CorrelationMatrixPanel({
  base = 'USD',
  rateType = 'ccl',
  benchmark = 'SP500',
  accountFilter = '',
  categoryFilter = '',
  globalSourceKey = 'all',
  globalCustomAssetIds = [],
  globalActiveSetId = null,
  globalActiveWatchlistId = null,
  savedSets = [],
  watchlists = [],
  catalogAssets = [],
  openWeightsByAssetId = {},
  onSavedSetsChanged,
  onOpenWeightsDetected,
  onSyncStateChange,
  reloadToken = 0
}) {
  // E10: Default to 'assets' so users immediately see asset-level correlation even without strategic blocks assigned
  const [mode, setMode] = useState('assets'); // 'assets' | 'blocks'
  const [windowKey, setWindowKey] = useState('1a');
  const [frequency, setFrequency] = useState('auto'); // 'auto' | 'daily' | 'weekly' | 'monthly'
  const [includeBenchmark, setIncludeBenchmark] = useState(true);

  // Optional universe decoupling (only in mode === 'assets'):
  // 'global' (default: inherits Global Bar) | 'open' | 'wl:<id>' | 'set:<id>' | 'custom'
  const [localSourceKey, setLocalSourceKey] = useState('global');
  const [customAssetIds, setCustomAssetIds] = useState([]);
  const [showCustomizer, setShowCustomizer] = useState(false);

  // Save set form state (for matrix-only customizer)
  const [saveName, setSaveName] = useState('');
  const [savingSet, setSavingSet] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState(null);

  // Matrix data & status
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Interactive hover / inspector state
  const [hoveredCell, setHoveredCell] = useState(null);
  const [pinnedPair, setPinnedPair] = useState(null);

  const effectiveWindow = windowKey;
  const isDecoupled = mode === 'assets' && localSourceKey !== 'global';

  const localSetId = useMemo(() => {
    if (!localSourceKey.startsWith('set:')) return null;
    const id = Number(localSourceKey.slice(4));
    return Number.isInteger(id) && id > 0 ? id : null;
  }, [localSourceKey]);

  const localWatchlistId = useMemo(() => {
    if (!localSourceKey.startsWith('wl:')) return null;
    const id = Number(localSourceKey.slice(3));
    return Number.isInteger(id) && id > 0 ? id : null;
  }, [localSourceKey]);

  const activeLocalSavedSet = useMemo(
    () => (localSetId ? savedSets.find((s) => s.id === localSetId) || null : null),
    [localSetId, savedSets]
  );

  // Reset decoupled local set if it was deleted externally
  useEffect(() => {
    if (localSetId && !savedSets.some((s) => s.id === localSetId)) {
      setLocalSourceKey('global');
    }
  }, [localSetId, savedSets]);

  const loadCorrelations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {
        base,
        rate_type: rateType,
        mode,
        window: effectiveWindow,
        frequency,
        benchmark,
        include_benchmark: includeBenchmark
      };

      if (mode === 'blocks') {
        if (accountFilter) params.account_id = accountFilter;
        if (categoryFilter) params.category_id = categoryFilter;
      } else if (localSourceKey === 'global') {
        // Inherit Global Bar filters & universe
        if (accountFilter) params.account_id = accountFilter;
        if (categoryFilter) params.category_id = categoryFilter;
        if (globalSourceKey === 'custom' && globalCustomAssetIds.length > 0) {
          params.asset_ids = globalCustomAssetIds;
        } else if (globalActiveSetId) {
          params.set_id = globalActiveSetId;
        } else if (globalActiveWatchlistId) {
          params.watchlist_id = globalActiveWatchlistId;
        }
      } else if (localSourceKey === 'custom' && customAssetIds.length > 0) {
        params.asset_ids = customAssetIds;
      } else if (localSetId) {
        params.set_id = localSetId;
      } else if (localWatchlistId) {
        params.watchlist_id = localWatchlistId;
      }
      // Note: when localSourceKey === 'open', omit account_id/category_id/asset_ids so it loads ALL open positions

      const res = await fetchCarteraCorrelations(params);
      if (res?.success) {
        setData(res.data);
        setPinnedPair(null);
        // Share full open holdings weights with parent whenever loading unfiltered open positions
        const isUnfilteredOpen =
          mode === 'assets' &&
          (localSourceKey === 'open' || (localSourceKey === 'global' && globalSourceKey === 'all' && !accountFilter && !categoryFilter));
        if (isUnfilteredOpen && Array.isArray(res.data?.entities) && onOpenWeightsDetected) {
          const weights = {};
          for (const ent of res.data.entities) {
            if (!ent.is_benchmark && ent.asset_id && ent.weight_pct != null) {
              weights[ent.asset_id] = ent.weight_pct;
            }
          }
          if (Object.keys(weights).length > 0) {
            onOpenWeightsDetected(weights);
          }
        }
      } else {
        setError(res?.error || 'No se pudo calcular la matriz de correlación.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión al calcular correlaciones.');
    } finally {
      setLoading(false);
    }
  }, [
    base,
    rateType,
    mode,
    effectiveWindow,
    frequency,
    benchmark,
    includeBenchmark,
    accountFilter,
    categoryFilter,
    localSourceKey,
    globalSourceKey,
    globalCustomAssetIds,
    globalActiveSetId,
    globalActiveWatchlistId,
    customAssetIds,
    localSetId,
    localWatchlistId,
    onOpenWeightsDetected
  ]);

  useEffect(() => {
    loadCorrelations();
  }, [loadCorrelations, reloadToken]);

  const missingHistory = useMemo(() => data?.missing_history || [], [data]);

  // Notify parent about missing history & any decoupled universe so the single global Sync button covers it
  useEffect(() => {
    if (!onSyncStateChange) return;
    let decoupledTarget = null;
    if (mode === 'assets' && localSourceKey !== 'global') {
      if (localSourceKey === 'custom' && customAssetIds.length > 0) {
        decoupledTarget = { asset_ids: customAssetIds };
      } else if (localSetId) {
        decoupledTarget = { set_id: localSetId };
      } else if (localWatchlistId) {
        decoupledTarget = { watchlist_id: localWatchlistId };
      }
    }
    onSyncStateChange({
      missingCount: missingHistory.length,
      decoupledTarget,
      windowKey
    });
  }, [onSyncStateChange, missingHistory.length, mode, localSourceKey, customAssetIds, localSetId, localWatchlistId, windowKey]);

  const handleLocalSourceChange = (nextKey) => {
    setLocalSourceKey(nextKey);
    setSaveFeedback(null);
    if (nextKey === 'global') {
      setShowCustomizer(false);
      setSaveName('');
    } else if (nextKey.startsWith('set:')) {
      const id = Number(nextKey.slice(4));
      const found = savedSets.find((s) => s.id === id);
      if (found) {
        setCustomAssetIds(found.asset_ids || []);
        setSaveName(found.name || '');
        setIncludeBenchmark(Boolean(found.include_benchmark));
      }
    } else if (nextKey === 'open') {
      setSaveName('');
    }
  };

  const handleResetToGlobal = () => {
    setLocalSourceKey('global');
    setShowCustomizer(false);
    setSaveName('');
    setSaveFeedback(null);
  };

  const handleOpenCustomizer = () => {
    const nextOpen = !showCustomizer;
    setShowCustomizer(nextOpen);
    setSaveFeedback(null);
    if (nextOpen && customAssetIds.length === 0 && Array.isArray(data?.entities)) {
      const currentIds = data.entities
        .filter((e) => !e.is_benchmark && e.asset_id)
        .map((e) => e.asset_id);
      if (currentIds.length > 0) {
        setCustomAssetIds(currentIds);
      }
    }
  };

  const handleToggleAsset = (assetId) => {
    setSaveFeedback(null);
    setCustomAssetIds((prev) => (
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId]
    ));
    setLocalSourceKey('custom');
  };

  const handleSelectAllOpen = () => {
    const openIds = Object.keys(openWeightsByAssetId).map(Number).filter((id) => id > 0);
    if (openIds.length > 0) {
      setCustomAssetIds(openIds);
      setLocalSourceKey('custom');
    } else {
      setLocalSourceKey('open');
      setCustomAssetIds([]);
    }
    setSaveFeedback(null);
  };

  const handleClearSelection = () => {
    setCustomAssetIds([]);
    setSaveFeedback(null);
  };

  const handleSaveSet = async (e) => {
    e.preventDefault();
    const cleanName = saveName.trim();
    if (!cleanName) {
      setSaveFeedback({ type: 'error', text: 'Ingresá un nombre para guardar la selección.' });
      return;
    }
    if (customAssetIds.length < 2) {
      setSaveFeedback({ type: 'error', text: 'Elegí al menos 2 activos para guardar la selección.' });
      return;
    }

    setSavingSet(true);
    setSaveFeedback(null);
    try {
      const matchExisting = savedSets.find(
        (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      const effectiveFreq = data?.frequency || (frequency === 'auto' ? recommendedFreqForWindow(effectiveWindow) : frequency);
      const payload = {
        name: cleanName,
        asset_ids: customAssetIds,
        include_benchmark: includeBenchmark,
        default_window: effectiveWindow,
        default_frequency: effectiveFreq
      };

      const res = matchExisting
        ? await updateCorrelationSet(matchExisting.id, payload)
        : await createCorrelationSet(payload);

      if (res?.success && res.data) {
        if (onSavedSetsChanged) await onSavedSetsChanged();
        setLocalSourceKey(`set:${res.data.id}`);
        setSaveFeedback({
          type: 'ok',
          text: matchExisting ? `Selección "${res.data.name}" actualizada.` : `Selección "${res.data.name}" guardada.`
        });
      } else {
        setSaveFeedback({ type: 'error', text: res?.error || 'No se pudo guardar la selección.' });
      }
    } catch (err) {
      setSaveFeedback({ type: 'error', text: err.message || 'Error al guardar la selección.' });
    } finally {
      setSavingSet(false);
    }
  };

  const handleDeleteLocalSavedSet = async () => {
    if (!activeLocalSavedSet) return;
    if (!window.confirm(`¿Eliminar la selección guardada "${activeLocalSavedSet.name}"?`)) return;

    try {
      const res = await deleteCorrelationSet(activeLocalSavedSet.id);
      if (res?.success) {
        if (onSavedSetsChanged) await onSavedSetsChanged();
        setLocalSourceKey('global');
        setCustomAssetIds([]);
        setSaveName('');
        setSaveFeedback(null);
      } else {
        setError(res?.error || 'No se pudo eliminar la selección.');
      }
    } catch (err) {
      setError(err.message || 'Error al eliminar la selección.');
    }
  };

  const entities = useMemo(() => data?.entities || [], [data]);
  const nonBenchmarkEntities = useMemo(() => entities.filter((e) => !e.is_benchmark), [entities]);
  const matrix = useMemo(() => data?.matrix || [], [data]);
  const topCorrelated = data?.top_correlated || [];
  const topDiversifiers = data?.top_diversifiers || [];
  const compactMode = entities.length > 10;
  const monthlyAllowed = !MONTHLY_DISALLOWED_WINDOWS.has(effectiveWindow);
  const effectiveFreqLabel = FREQUENCY_LABELS[data?.frequency] || FREQUENCY_LABELS[frequency === 'auto' ? recommendedFreqForWindow(effectiveWindow) : frequency] || 'Semanal';
  const monthlyClamped = frequency === 'monthly' && !monthlyAllowed;

  // Active inspected pair (hover takes precedence over pinned, else first top_correlated)
  const inspectedPair = useMemo(() => {
    const target = hoveredCell || pinnedPair;
    if (target && entities[target.i] && entities[target.j] && matrix[target.i]?.[target.j]) {
      return {
        a: entities[target.i],
        b: entities[target.j],
        cell: matrix[target.i][target.j],
        isDiag: target.i === target.j
      };
    }
    if (topCorrelated.length > 0) {
      const first = topCorrelated[0];
      const idxA = entities.findIndex((e) => e.id === first.a_id);
      const idxB = entities.findIndex((e) => e.id === first.b_id);
      if (idxA >= 0 && idxB >= 0 && matrix[idxA]?.[idxB]) {
        return {
          a: entities[idxA],
          b: entities[idxB],
          cell: matrix[idxA][idxB],
          isDiag: false
        };
      }
    }
    return null;
  }, [hoveredCell, pinnedPair, entities, matrix, topCorrelated]);

  const handleInspectByIds = (aId, bId) => {
    const idxA = entities.findIndex((e) => e.id === aId);
    const idxB = entities.findIndex((e) => e.id === bId);
    if (idxA >= 0 && idxB >= 0) {
      setPinnedPair({ i: idxA, j: idxB });
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white flex flex-wrap items-center gap-2">
              <span>Matriz de Correlación</span>
              {compactMode && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-normal">
                  Modo compacto ({entities.length}×{entities.length})
                </span>
              )}
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800/80 border border-slate-700/80 text-slate-300 font-normal">
                {effectiveFreqLabel}
                {frequency === 'auto' ? ' (Auto)' : monthlyClamped ? ' (ajustada <1a)' : ''}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Pearson sobre retornos observados · {data?.from && data?.to ? `${formatDate(data.from)} → ${formatDate(data.to)}` : `Ventana ${effectiveWindow}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5" title="Frecuencia de retornos para la matriz de correlación">
            {FREQUENCY_OPTIONS.map((opt) => {
              const disabled = opt.value === 'monthly' && !monthlyAllowed;
              const active = frequency === opt.value;
              const recLabel = FREQUENCY_LABELS[recommendedFreqForWindow(effectiveWindow)] || 'Semanal';
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => !disabled && setFrequency(opt.value)}
                  title={
                    disabled
                      ? 'Mensual requiere una ventana de al menos 1 año (1a..DTD)'
                      : opt.value === 'auto'
                        ? `Auto (usa ${recLabel} para ${effectiveWindow})`
                        : opt.label
                  }
                  className={`px-2 py-1 text-xs rounded-md transition font-medium ${
                    active
                      ? 'bg-slate-800 text-white'
                      : disabled
                        ? 'text-slate-600 cursor-not-allowed'
                        : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <SegmentedControl
            value={mode}
            onChange={(nextMode) => {
              setMode(nextMode);
              setPinnedPair(null);
              setHoveredCell(null);
            }}
            options={[
              { value: 'assets', label: 'Por Activo' },
              { value: 'blocks', label: 'Por Bloque' }
            ]}
          />

          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
            <input
              type="checkbox"
              checked={includeBenchmark}
              onChange={(e) => setIncludeBenchmark(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0"
            />
            <span>+ Benchmark</span>
          </label>
        </div>
      </div>

      {/* Correlation Independent 10-Window Bar */}
      <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-slate-800/80">
        {SHORT_WINDOWS.map((w) => (
          <button
            key={w}
            type="button"
            onClick={() => setWindowKey(w)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition border ${
              windowKey === w
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
            }`}
          >
            {w}
          </button>
        ))}
        <span className="h-4 w-px bg-slate-800 mx-0.5 hidden sm:inline-block" aria-hidden="true" />
        {LONG_WINDOWS.map((w) => (
          <button
            key={w}
            type="button"
            onClick={() => setWindowKey(w)}
            title={w === 'DTD' ? 'Década hasta la fecha (desde 01/01/2020)' : undefined}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition border ${
              windowKey === w
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
            }`}
          >
            {w}
          </button>
        ))}
      </div>

      {/* Mode === 'assets': Optional Universe Decoupling Bar */}
      {mode === 'assets' && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Universo:</span>
            <select
              value={localSourceKey}
              onChange={(e) => handleLocalSourceChange(e.target.value)}
              aria-label="Universo de la matriz de correlación"
              className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 min-w-[210px]"
            >
              <option value="global">Seguir filtro global</option>
              <optgroup label="Desacoplar solo matriz">
                <option value="open">Todas las posiciones abiertas</option>
                {watchlists.map((wl) => (
                  <option key={wl.id} value={`wl:${wl.id}`}>
                    Watchlist: {wl.name} ({wl.item_count ?? 0})
                  </option>
                ))}
                {savedSets.map((s) => (
                  <option key={s.id} value={`set:${s.id}`}>
                    Guardada: {s.name} ({s.asset_ids?.length || 0} activos)
                  </option>
                ))}
                {localSourceKey === 'custom' && (
                  <option value="custom">
                    Personalizada solo matriz ({customAssetIds.length} activos)
                  </option>
                )}
              </optgroup>
            </select>

            <button
              type="button"
              onClick={handleOpenCustomizer}
              className={`${secondaryButtonClass} inline-flex items-center gap-1.5 text-xs px-3 py-1.5`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showCustomizer ? 'Cerrar personalizador' : 'Personalizar solo matriz'}</span>
            </button>

            {activeLocalSavedSet && (
              <button
                type="button"
                onClick={handleDeleteLocalSavedSet}
                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 transition"
                title="Eliminar esta selección guardada"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar</span>
              </button>
            )}
          </div>

          {isDecoupled && (
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
              <span>Desacoplada del filtro global</span>
              <button
                type="button"
                onClick={handleResetToGlobal}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 transition"
              >
                <RotateCcw className="w-3 h-3" />
                Volver al global
              </button>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Reusable Asset Customizer (Matrix-only) */}
      {mode === 'assets' && showCustomizer && (
        <AssetSelectionDrawer
          title="Personalizar solo matriz"
          catalogAssets={catalogAssets}
          openWeightsByAssetId={openWeightsByAssetId}
          selectedAssetIds={customAssetIds}
          onToggleAsset={handleToggleAsset}
          onSelectAllOpen={handleSelectAllOpen}
          onClearSelection={handleClearSelection}
          onClose={() => setShowCustomizer(false)}
          savedSets={savedSets}
          saveName={saveName}
          onSaveNameChange={(val) => {
            setSaveName(val);
            setSaveFeedback(null);
          }}
          onSaveSet={handleSaveSet}
          savingSet={savingSet}
          saveFeedback={saveFeedback}
        />
      )}

      <ErrorBox message={error} />

      {/* Missing history hint pointing to the single Global Sync button */}
      {missingHistory.length > 0 && !loading && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3.5 py-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>
            Hay <strong>{missingHistory.length}</strong> símbolo{missingHistory.length === 1 ? '' : 's'} sin histórico completo para <strong>{effectiveWindow}</strong> ({missingHistory.slice(0, 6).map((m) => m.label).join(', ')}{missingHistory.length > 6 ? '…' : ''}). Presioná <strong>Sincronizar histórico</strong> en la barra superior para descargar solo el tramo faltante.
          </span>
        </div>
      )}

      {/* Heatmap Table */}
      {loading && !data ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          <span>Calculando correlaciones…</span>
        </div>
      ) : mode === 'blocks' && nonBenchmarkEntities.length < 2 ? (
        <div className="py-8 px-4 text-center space-y-2.5 bg-amber-500/5 border border-amber-500/25 rounded-xl">
          <div className="flex items-center justify-center gap-2 text-amber-300 text-xs font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Menos de 2 bloques estratégicos clasificados con posición abierta</span>
          </div>
          <p className="text-xs text-slate-400 max-w-lg mx-auto">
            Para comparar correlaciones entre bloques necesitás al menos 2 bloques estratégicos con activos asignados. Podés clasificar tus activos desde <strong>Estrategia</strong> o <strong>Catálogo</strong>, o analizar tus activos directamente.
          </p>
          <div>
            <button
              type="button"
              onClick={() => setMode('assets')}
              className={`${secondaryButtonClass} text-xs px-3 py-1.5`}
            >
              Ver matriz Por Activo
            </button>
          </div>
        </div>
      ) : entities.length < 2 ? (
        <div className="py-10 text-center text-xs text-slate-400 bg-slate-950/60 border border-slate-800 rounded-xl">
          Se necesitan al menos 2 activos seleccionados para construir la matriz de correlación.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative overflow-auto max-h-[540px] rounded-xl border border-slate-800 bg-slate-950/70">
            <table className="border-separate border-spacing-1 text-xs w-max min-w-full">
              <thead>
                <tr>
                  <th className="sticky top-0 left-0 z-30 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-2 text-left text-[11px] font-medium text-slate-400 min-w-[130px]">
                    {mode === 'blocks' ? 'Bloque' : 'Activo'}
                  </th>
                  {entities.map((col, j) => {
                    const isColHover = hoveredCell?.j === j;
                    return (
                      <th
                        key={col.id}
                        title={`${col.full_name}${col.symbol ? ` · ${col.symbol}` : ''}`}
                        className={`sticky top-0 z-20 rounded-lg border text-center font-semibold transition ${
                          compactMode ? 'px-1.5 py-1.5 min-w-[54px] text-[11px]' : 'px-2.5 py-2 min-w-[74px] text-xs'
                        } ${
                          isColHover
                            ? 'bg-slate-800 border-indigo-500/50 text-white'
                            : col.is_benchmark
                              ? 'bg-violet-950/80 border-violet-500/30 text-violet-200'
                              : 'bg-slate-900 border-slate-800 text-slate-200'
                        }`}
                      >
                        <div className="truncate max-w-[84px] mx-auto">{col.label}</div>
                        {col.weight_pct != null && !compactMode && (
                          <div className="text-[10px] font-normal text-slate-400 tabular-nums">
                            {formatPct(col.weight_pct, { signed: false, decimals: 1 })}
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {entities.map((row, i) => {
                  const isRowHover = hoveredCell?.i === i;
                  return (
                    <tr key={row.id}>
                      <th
                        title={`${row.full_name}${row.symbol ? ` · ${row.symbol}` : ''}`}
                        className={`sticky left-0 z-10 rounded-lg border text-left transition ${
                          compactMode ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
                        } ${
                          isRowHover
                            ? 'bg-slate-800 border-indigo-500/50 text-white'
                            : row.is_benchmark
                              ? 'bg-violet-950/80 border-violet-500/30 text-violet-200'
                              : 'bg-slate-900 border-slate-800 text-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate max-w-[110px]">{row.label}</span>
                          {row.weight_pct != null && (
                            <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                              {formatPct(row.weight_pct, { signed: false, decimals: 1 })}
                            </span>
                          )}
                        </div>
                      </th>
                      {entities.map((col, j) => {
                        const cell = matrix[i]?.[j] || { r: null, n: 0 };
                        const isDiag = i === j;
                        const isCrosshair = hoveredCell && (hoveredCell.i === i || hoveredCell.j === j);
                        const isPinned = pinnedPair && ((pinnedPair.i === i && pinnedPair.j === j) || (pinnedPair.i === j && pinnedPair.j === i));

                        return (
                          <td
                            key={`${row.id}-${col.id}`}
                            onMouseEnter={() => setHoveredCell({ i, j })}
                            onMouseLeave={() => setHoveredCell(null)}
                            onClick={() => !isDiag && setPinnedPair({ i, j })}
                            title={
                              cell.r === null
                                ? `${row.label} vs ${col.label}: observaciones insuficientes (${cell.n} < ${data?.min_obs || 10})`
                                : `${row.label} vs ${col.label}: r = ${formatCorr(cell.r)} (n = ${cell.n})`
                            }
                            className={`rounded-lg border text-center tabular-nums select-none transition ${
                              compactMode ? 'px-1 py-1 text-[11px]' : 'px-2 py-2 text-xs'
                            } ${isDiag ? 'cursor-default' : 'cursor-pointer'} ${cellToneClass(cell.r, isDiag)} ${
                              isPinned
                                ? 'ring-2 ring-indigo-400'
                                : isCrosshair && !isDiag
                                  ? 'ring-1 ring-slate-400/50 brightness-110'
                                  : ''
                            }`}
                          >
                            {isDiag ? formatCorrPlain(cell.r) : formatCorr(cell.r)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Color Scale Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <span>Escala:</span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/35 text-emerald-100">&lt; −0,35</span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">−0,35 a −0,15</span>
              <span className="px-1.5 py-0.5 rounded bg-slate-800/70 text-slate-300">−0,15 a +0,39</span>
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">+0,40 a +0,69</span>
              <span className="px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-200">+0,70 a +0,84</span>
              <span className="px-1.5 py-0.5 rounded bg-rose-500/40 text-rose-100">≥ +0,85</span>
            </div>
            <span className="text-slate-500">Hacé clic en una celda para fijar el par en el inspector.</span>
          </div>

          {/* Insights Grid: Pair Inspector + Top 3 Overlap + Top 3 Diversifiers */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Inspector de Par */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium flex items-center gap-1.5">
                <PieChart className="w-3.5 h-3.5 text-indigo-400" />
                Inspector de Par
              </div>
              {inspectedPair ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-sm font-semibold text-white truncate">
                      {inspectedPair.a.label} <span className="text-slate-500 font-normal">vs</span> {inspectedPair.b.label}
                    </div>
                    <div className={`text-lg font-bold tabular-nums ${describeCorrelation(inspectedPair.cell.r).tone}`}>
                      {inspectedPair.isDiag ? formatCorrPlain(inspectedPair.cell.r) : formatCorr(inspectedPair.cell.r)}
                    </div>
                  </div>
                  <div className={`text-xs font-medium ${describeCorrelation(inspectedPair.cell.r).tone}`}>
                    {inspectedPair.isDiag ? 'Autocorrelación (diagonal)' : describeCorrelation(inspectedPair.cell.r).label}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {inspectedPair.isDiag
                      ? `${inspectedPair.a.full_name} · ${inspectedPair.cell.n} observaciones en ${effectiveWindow}.`
                      : describeCorrelation(inspectedPair.cell.r).detail}
                  </p>
                  <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-800/80 flex items-center justify-between tabular-nums">
                    <span>n = {inspectedPair.cell.n} obs. comunes</span>
                    <span>mín. {data?.min_obs || 10}</span>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-500 py-3">
                  Pasá el cursor o hacé clic sobre cualquier celda para inspeccionar el par.
                </p>
              )}
            </div>

            {/* Top 3 Mayor Solapamiento */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-rose-300/90 font-medium flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                Mayor solapamiento (Top 3)
              </div>
              {topCorrelated.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">Sin pares con suficientes observaciones.</p>
              ) : (
                <div className="space-y-1.5">
                  {topCorrelated.map((p) => (
                    <button
                      key={`${p.a_id}-${p.b_id}`}
                      type="button"
                      onClick={() => handleInspectByIds(p.a_id, p.b_id)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-xs transition text-left"
                    >
                      <span className="text-slate-200 font-medium truncate">
                        {p.a_label} <span className="text-slate-500">↔</span> {p.b_label}
                      </span>
                      <span className="text-rose-300 font-semibold tabular-nums shrink-0">
                        {formatCorr(p.r)} <span className="text-[10px] text-slate-500 font-normal">(n={p.n})</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Top 3 Mejores Diversificadores */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-emerald-300/90 font-medium flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-emerald-400" />
                Mejores diversificadores (Top 3)
              </div>
              {topDiversifiers.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">Sin pares con suficientes observaciones.</p>
              ) : (
                <div className="space-y-1.5">
                  {topDiversifiers.map((p) => (
                    <button
                      key={`${p.a_id}-${p.b_id}`}
                      type="button"
                      onClick={() => handleInspectByIds(p.a_id, p.b_id)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-xs transition text-left"
                    >
                      <span className="text-slate-200 font-medium truncate">
                        {p.a_label} <span className="text-slate-500">↔</span> {p.b_label}
                      </span>
                      <span className="text-emerald-300 font-semibold tabular-nums shrink-0">
                        {formatCorr(p.r)} <span className="text-[10px] text-slate-500 font-normal">(n={p.n})</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Contextual Methodology Note */}
      <div className="flex items-start gap-2 text-[11px] text-slate-400 bg-slate-950/60 border border-slate-800/80 rounded-xl px-3.5 py-2">
        <Info className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
        <span>{methodologyNoteForFrequency(data?.frequency || (frequency === 'auto' ? recommendedFreqForWindow(effectiveWindow) : frequency))}</span>
      </div>
    </div>
  );
}

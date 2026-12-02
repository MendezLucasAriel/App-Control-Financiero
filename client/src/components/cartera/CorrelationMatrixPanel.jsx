import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Info,
  Layers,
  Loader2,
  PieChart,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X
} from 'lucide-react';
import {
  SegmentedControl,
  ErrorBox,
  primaryButtonClass,
  secondaryButtonClass
} from '../common/ui';
import { formatPct, formatDate } from '../../utils/format';
import {
  fetchCarteraCorrelations,
  syncCarteraCorrelations,
  fetchCorrelationSets,
  createCorrelationSet,
  updateCorrelationSet,
  deleteCorrelationSet,
  fetchWatchlists,
  fetchCarteraAssets
} from '../../services/api';

const SHORT_WINDOWS = ['3m', '6m', 'YTD', '1a'];
const LONG_WINDOWS = ['2a', '3a', '5a', '7a', '10a', 'DTD'];
const MONTHLY_DISALLOWED = new Set(['3m', '6m', 'YTD']);

const FREQUENCY_OPTIONS = [
  { value: 'daily', label: 'Diario' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'monthly', label: 'Mensual' }
];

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
  assets = [],
  openHoldings = [],
  reloadToken = 0
}) {
  const [mode, setMode] = useState('blocks'); // 'blocks' | 'assets'
  const [windowKey, setWindowKey] = useState('6m');
  const [frequency, setFrequency] = useState('weekly');
  const [includeBenchmark, setIncludeBenchmark] = useState(true);

  // Asset source selector (only used in mode === 'assets')
  // 'open' | 'wl:<id>' | 'set:<id>' | 'custom'
  const [sourceKey, setSourceKey] = useState('open');
  const [customAssetIds, setCustomAssetIds] = useState([]);
  const [showCustomizer, setShowCustomizer] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');

  // Saved sets & watchlists & catalog assets
  const [savedSets, setSavedSets] = useState([]);
  const [watchlists, setWatchlists] = useState([]);
  const [catalogAssets, setCatalogAssets] = useState(assets || []);
  const [openWeightsByAssetId, setOpenWeightsByAssetId] = useState({});

  // Save set form state
  const [saveName, setSaveName] = useState('');
  const [savingSet, setSavingSet] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState(null);

  // Matrix data & status
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState(null);

  // Interactive hover / inspector state
  const [hoveredCell, setHoveredCell] = useState(null); // { i, j }
  const [pinnedPair, setPinnedPair] = useState(null); // { i, j }

  useEffect(() => {
    if (Array.isArray(assets) && assets.length > 0) {
      setCatalogAssets(assets);
    }
  }, [assets]);

  // Seed initial open weights from openHoldings prop if provided
  useEffect(() => {
    if (!Array.isArray(openHoldings) || openHoldings.length === 0) return;
    setOpenWeightsByAssetId((prev) => {
      const next = { ...prev };
      for (const h of openHoldings) {
        if (h.asset_id && h.weight != null && next[h.asset_id] === undefined) {
          next[h.asset_id] = Number((h.weight * 100).toFixed(1));
        }
      }
      return next;
    });
  }, [openHoldings]);

  const loadMetadata = useCallback(async () => {
    try {
      const calls = [fetchCorrelationSets(), fetchWatchlists()];
      if (!Array.isArray(assets) || assets.length === 0) {
        calls.push(fetchCarteraAssets());
      }
      const results = await Promise.all(calls);
      if (results[0]?.success) setSavedSets(results[0].data || []);
      if (results[1]?.success) setWatchlists(results[1].data || []);
      if (results[2]?.success) setCatalogAssets(results[2].data || []);
    } catch {
      // Secondary metadata load errors are non-fatal
    }
  }, [assets]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata, reloadToken]);

  const activeSetId = useMemo(() => {
    if (!sourceKey.startsWith('set:')) return null;
    const id = Number(sourceKey.slice(4));
    return Number.isInteger(id) && id > 0 ? id : null;
  }, [sourceKey]);

  const activeWatchlistId = useMemo(() => {
    if (!sourceKey.startsWith('wl:')) return null;
    const id = Number(sourceKey.slice(3));
    return Number.isInteger(id) && id > 0 ? id : null;
  }, [sourceKey]);

  const activeSavedSet = useMemo(
    () => (activeSetId ? savedSets.find((s) => s.id === activeSetId) || null : null),
    [activeSetId, savedSets]
  );

  const loadCorrelations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {
        base,
        rate_type: rateType,
        mode,
        window: windowKey,
        frequency,
        benchmark,
        include_benchmark: includeBenchmark,
        account_id: accountFilter || undefined,
        category_id: categoryFilter || undefined
      };
      if (mode === 'assets') {
        if (sourceKey === 'custom' && customAssetIds.length > 0) {
          params.asset_ids = customAssetIds;
        } else if (activeSetId) {
          params.set_id = activeSetId;
        } else if (activeWatchlistId) {
          params.watchlist_id = activeWatchlistId;
        }
      }

      const res = await fetchCarteraCorrelations(params);
      if (res?.success) {
        setData(res.data);
        setPinnedPair(null);
        // Capture full open holdings weights whenever we load default open positions
        if (mode === 'assets' && sourceKey === 'open' && Array.isArray(res.data?.entities)) {
          const weights = {};
          for (const ent of res.data.entities) {
            if (!ent.is_benchmark && ent.asset_id && ent.weight_pct != null) {
              weights[ent.asset_id] = ent.weight_pct;
            }
          }
          if (Object.keys(weights).length > 0) {
            setOpenWeightsByAssetId(weights);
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
    windowKey,
    frequency,
    benchmark,
    includeBenchmark,
    accountFilter,
    categoryFilter,
    sourceKey,
    customAssetIds,
    activeSetId,
    activeWatchlistId
  ]);

  useEffect(() => {
    loadCorrelations();
  }, [loadCorrelations, reloadToken]);

  const handleWindowChange = (nextWin) => {
    setWindowKey(nextWin);
    setFrequency(recommendedFreqForWindow(nextWin));
    setSyncNotice(null);
  };

  const handleSourceChange = (nextKey) => {
    setSourceKey(nextKey);
    setSaveFeedback(null);
    setSyncNotice(null);
    if (nextKey.startsWith('set:')) {
      const id = Number(nextKey.slice(4));
      const found = savedSets.find((s) => s.id === id);
      if (found) {
        setCustomAssetIds(found.asset_ids || []);
        setSaveName(found.name || '');
        setIncludeBenchmark(Boolean(found.include_benchmark));
        if (found.default_window) setWindowKey(found.default_window);
        if (found.default_frequency) {
          const allowed = !MONTHLY_DISALLOWED.has(found.default_window || windowKey);
          setFrequency(
            found.default_frequency === 'monthly' && !allowed
              ? recommendedFreqForWindow(found.default_window || windowKey)
              : found.default_frequency
          );
        }
      }
    } else if (nextKey === 'open') {
      setSaveName('');
    }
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
    setCustomAssetIds((prev) => {
      const exists = prev.includes(assetId);
      const next = exists ? prev.filter((id) => id !== assetId) : [...prev, assetId];
      return next;
    });
    setSourceKey('custom');
  };

  const handleSelectAllOpen = () => {
    const openIds = Object.keys(openWeightsByAssetId).map(Number).filter((id) => id > 0);
    if (openIds.length > 0) {
      setCustomAssetIds(openIds);
      setSourceKey('custom');
    } else {
      setSourceKey('open');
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
      const payload = {
        name: cleanName,
        asset_ids: customAssetIds,
        include_benchmark: includeBenchmark,
        default_window: windowKey,
        default_frequency: frequency
      };

      const res = matchExisting
        ? await updateCorrelationSet(matchExisting.id, payload)
        : await createCorrelationSet(payload);

      if (res?.success && res.data) {
        const setsRes = await fetchCorrelationSets();
        if (setsRes?.success) setSavedSets(setsRes.data || []);
        setSourceKey(`set:${res.data.id}`);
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

  const handleDeleteSavedSet = async () => {
    if (!activeSavedSet) return;
    if (!window.confirm(`¿Eliminar la selección guardada "${activeSavedSet.name}"?`)) return;

    try {
      const res = await deleteCorrelationSet(activeSavedSet.id);
      if (res?.success) {
        setSavedSets((prev) => prev.filter((s) => s.id !== activeSavedSet.id));
        setSourceKey('open');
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

  const handleSyncWindowHistory = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const body = {
        window: windowKey,
        benchmark: includeBenchmark ? benchmark : 'NONE'
      };
      if (mode === 'assets') {
        if (sourceKey === 'custom' && customAssetIds.length > 0) {
          body.asset_ids = customAssetIds;
        } else if (activeSetId) {
          body.set_id = activeSetId;
        } else if (activeWatchlistId) {
          body.watchlist_id = activeWatchlistId;
        }
      }
      const res = await syncCarteraCorrelations(body);
      if (res?.success && res.data) {
        const d = res.data;
        const syncedCount = d.synced_symbols?.length || 0;
        const skippedCount = d.skipped_symbols?.length || 0;
        const failedCount = d.failed_symbols?.length || 0;
        if (syncedCount === 0 && failedCount === 0) {
          setSyncNotice({
            type: 'ok',
            text: `Ventana ${windowKey} ya cubierta (${skippedCount} símbolos al día, 0 llamadas externas).`
          });
        } else {
          setSyncNotice({
            type: failedCount > 0 ? 'warn' : 'ok',
            text: `Backfill ${windowKey}: ${syncedCount} símbolos sincronizados (${d.points_saved} cierres)${skippedCount > 0 ? `, ${skippedCount} al día` : ''}${failedCount > 0 ? `, ${failedCount} sin serie` : ''}.`
          });
        }
        await loadCorrelations();
      } else {
        setSyncNotice({ type: 'warn', text: res?.error || 'No se pudo sincronizar el histórico de la ventana.' });
      }
    } catch (err) {
      setSyncNotice({ type: 'warn', text: err.message || 'Error de red al sincronizar histórico.' });
    } finally {
      setSyncing(false);
    }
  };

  const entities = useMemo(() => data?.entities || [], [data]);
  const matrix = useMemo(() => data?.matrix || [], [data]);
  const topCorrelated = data?.top_correlated || [];
  const topDiversifiers = data?.top_diversifiers || [];
  const missingHistory = data?.missing_history || [];
  const monthlyAllowed = !MONTHLY_DISALLOWED.has(windowKey);
  const compactMode = entities.length > 10;

  // Filtered catalog assets for the customizer drawer
  const filteredCatalogAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    const list = (catalogAssets || []).map((a) => {
      const primaryListing = (a.listings || []).find((l) => l.is_primary) || (a.listings || [])[0];
      const ticker = a.ticker || primaryListing?.ticker || '';
      const openWeight = openWeightsByAssetId[a.id] ?? null;
      return {
        id: a.id,
        ticker,
        name: a.name || ticker,
        asset_class: a.asset_class,
        openWeight
      };
    });

    const matched = q
      ? list.filter((a) => a.ticker.toLowerCase().includes(q) || a.name.toLowerCase().includes(q))
      : list;

    // Sort: selected first, then open holdings by weight desc, then ticker asc
    const selectedSet = new Set(customAssetIds);
    return matched.sort((a, b) => {
      const selA = selectedSet.has(a.id) ? 1 : 0;
      const selB = selectedSet.has(b.id) ? 1 : 0;
      if (selA !== selB) return selB - selA;
      const openA = a.openWeight !== null ? a.openWeight : -1;
      const openB = b.openWeight !== null ? b.openWeight : -1;
      if (openA !== openB) return openB - openA;
      return a.ticker.localeCompare(b.ticker);
    });
  }, [catalogAssets, assetSearch, openWeightsByAssetId, customAssetIds]);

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

  const existingNameMatch = useMemo(() => {
    const clean = saveName.trim().toLowerCase();
    if (!clean) return null;
    return savedSets.find((s) => s.name.trim().toLowerCase() === clean) || null;
  }, [saveName, savedSets]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              Matriz de Correlación
              {compactMode && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-normal">
                  Modo compacto ({entities.length}×{entities.length})
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400">
              Pearson sobre retornos observados · {data?.from && data?.to ? `${formatDate(data.from)} → ${formatDate(data.to)}` : `Ventana ${windowKey}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            value={mode}
            onChange={(nextMode) => {
              setMode(nextMode);
              setPinnedPair(null);
              setHoveredCell(null);
            }}
            options={[
              { value: 'blocks', label: 'Por Bloque' },
              { value: 'assets', label: 'Por Activo' }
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

          <button
            type="button"
            onClick={handleSyncWindowHistory}
            disabled={syncing}
            className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition font-medium ${
              missingHistory.length > 0
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 hover:bg-amber-500/25'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
            title="Descarga solo el tramo histórico faltante hacia atrás para esta ventana"
          >
            {syncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>Sincronizar histórico ventana</span>
            {missingHistory.length > 0 && !syncing && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-500/30 text-amber-100 text-[10px] tabular-nums">
                {missingHistory.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Mode === 'assets' Source Bar */}
      {mode === 'assets' && (
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800/80">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Selección:</span>
            <select
              value={sourceKey}
              onChange={(e) => handleSourceChange(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 min-w-[220px]"
            >
              <optgroup label="Automáticos">
                <option value="open">Todas las posiciones abiertas</option>
                {watchlists.map((wl) => (
                  <option key={wl.id} value={`wl:${wl.id}`}>
                    Watchlist: {wl.name} ({wl.item_count ?? 0})
                  </option>
                ))}
              </optgroup>
              {savedSets.length > 0 && (
                <optgroup label="Mis selecciones guardadas">
                  {savedSets.map((s) => (
                    <option key={s.id} value={`set:${s.id}`}>
                      {s.name} ({s.asset_ids?.length || 0} activos)
                    </option>
                  ))}
                </optgroup>
              )}
              {sourceKey === 'custom' && (
                <optgroup label="Personalizada">
                  <option value="custom">
                    Selección personalizada ({customAssetIds.length} activos)
                  </option>
                </optgroup>
              )}
            </select>
          </div>

          <button
            type="button"
            onClick={handleOpenCustomizer}
            className={`${secondaryButtonClass} inline-flex items-center gap-1.5 text-xs px-3 py-1.5`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showCustomizer ? 'Cerrar personalizador' : 'Personalizar activos'}</span>
          </button>

          {activeSavedSet && (
            <button
              type="button"
              onClick={handleDeleteSavedSet}
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 transition"
              title="Eliminar esta selección guardada"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar</span>
            </button>
          )}
        </div>
      )}

      {/* Collapsible Asset Customizer Panel */}
      {mode === 'assets' && showCustomizer && (
        <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <input
                type="text"
                value={assetSearch}
                onChange={(e) => setAssetSearch(e.target.value)}
                placeholder="Buscar por ticker o nombre en el catálogo..."
                className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <span className="text-xs text-slate-400 tabular-nums shrink-0">
                {customAssetIds.length} seleccionados
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllOpen}
                className="text-xs px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white hover:border-slate-600 transition"
              >
                Todos en cartera
              </button>
              <button
                type="button"
                onClick={handleClearSelection}
                className="text-xs px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 transition"
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => setShowCustomizer(false)}
                className="p-1 text-slate-400 hover:text-white"
                title="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-52 overflow-y-auto pr-1">
            {filteredCatalogAssets.length === 0 ? (
              <p className="text-xs text-slate-500 col-span-full py-3 text-center">
                No se encontraron activos con ese filtro.
              </p>
            ) : (
              filteredCatalogAssets.map((a) => {
                const checked = customAssetIds.includes(a.id);
                return (
                  <label
                    key={a.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition ${
                      checked
                        ? 'bg-emerald-500/10 border-emerald-500/40 text-white'
                        : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleAsset(a.id)}
                        className="rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-0 shrink-0"
                      />
                      <span className="font-semibold text-white shrink-0">{a.ticker}</span>
                      <span className="text-slate-400 truncate">{a.name}</span>
                    </div>
                    {a.openWeight !== null ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 tabular-nums shrink-0">
                        {formatPct(a.openWeight, { signed: false, decimals: 1 })}
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                        Catálogo
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>

          {/* Save selection bar */}
          <form onSubmit={handleSaveSet} className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
            <input
              type="text"
              value={saveName}
              onChange={(e) => {
                setSaveName(e.target.value);
                setSaveFeedback(null);
              }}
              placeholder="Nombre de selección (ej. Core + Tech + Oro)"
              className="flex-1 min-w-[200px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={savingSet || customAssetIds.length < 2}
              className={`${primaryButtonClass} inline-flex items-center gap-1.5 text-xs px-3 py-1.5 disabled:opacity-50`}
            >
              {savingSet ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{existingNameMatch ? 'Actualizar selección' : 'Guardar selección'}</span>
            </button>
          </form>

          {saveFeedback && (
            <div
              className={`text-xs flex items-center gap-1.5 ${
                saveFeedback.type === 'ok' ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {saveFeedback.type === 'ok' ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{saveFeedback.text}</span>
            </div>
          )}
        </div>
      )}

      {/* Temporal Bar: 10 Windows + Frequency Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
        <div className="flex flex-wrap items-center gap-1">
          {SHORT_WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => handleWindowChange(w)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                windowKey === w
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 border border-transparent'
              }`}
            >
              {w}
            </button>
          ))}
          <span className="h-4 w-px bg-slate-800 mx-1" aria-hidden="true" />
          {LONG_WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => handleWindowChange(w)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                windowKey === w
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 border border-transparent'
              }`}
            >
              {w}
            </button>
          ))}
        </div>

        <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
          {FREQUENCY_OPTIONS.map((opt) => {
            const disabled = opt.value === 'monthly' && !monthlyAllowed;
            const active = frequency === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => !disabled && setFrequency(opt.value)}
                title={
                  disabled
                    ? 'Mensual requiere una ventana de al menos 1 año (1a..DTD)'
                    : opt.value === recommendedFreqForWindow(windowKey)
                      ? `${opt.label} (recomendada para ${windowKey})`
                      : opt.label
                }
                className={`px-2.5 py-1 text-xs rounded-md transition font-medium ${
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
      </div>

      {/* Sync Notice & Errors */}
      {syncNotice && (
        <div
          className={`flex items-center gap-2 text-xs rounded-xl px-3.5 py-2 border ${
            syncNotice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          }`}
        >
          {syncNotice.type === 'ok' ? (
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          )}
          <span>{syncNotice.text}</span>
        </div>
      )}

      <ErrorBox message={error} />

      {/* Missing history hint */}
      {missingHistory.length > 0 && !loading && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3.5 py-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>
            Hay <strong>{missingHistory.length}</strong> símbolo{missingHistory.length === 1 ? '' : 's'} sin histórico completo para <strong>{windowKey}</strong> ({missingHistory.slice(0, 6).map((m) => m.label).join(', ')}{missingHistory.length > 6 ? '…' : ''}). Presioná <strong>Sincronizar histórico ventana</strong> para descargar solo el tramo faltante.
          </span>
        </div>
      )}

      {/* Heatmap Table */}
      {loading && !data ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          <span>Calculando correlaciones…</span>
        </div>
      ) : entities.length < 2 ? (
        <div className="py-10 text-center text-xs text-slate-400 bg-slate-950/60 border border-slate-800 rounded-xl">
          Se necesitan al menos 2 {mode === 'blocks' ? 'bloques estratégicos con posición abierta' : 'activos seleccionados'} para construir la matriz de correlación.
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
                      ? `${inspectedPair.a.full_name} · ${inspectedPair.cell.n} observaciones en ${windowKey}.`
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
        <span>{methodologyNoteForFrequency(data?.frequency || frequency)}</span>
      </div>
    </div>
  );
}

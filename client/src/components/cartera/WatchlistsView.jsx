import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Loader2, Plus, Edit3, Trash2, X, Check, Target } from 'lucide-react';
import {
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../common/ui';
import {
  assetClassLabel,
  DEFAULT_CATEGORY_COLOR
} from './labels';
import {
  PriceCell,
  CallBadge,
  MarketMetricsHeader,
  MarketMetricsCells
} from './MetricCells';
import { formatMoney, normalizeDecimalInput } from '../../utils/format';
import {
  fetchWatchlists,
  fetchWatchlistItems,
  fetchCarteraStrategyOverview,
  fetchCarteraAssets,
  fetchAccounts,
  deleteWatchlist,
  updateWatchlistItem,
  removeWatchlistItem
} from '../../services/api';
import WatchlistModal from './modals/WatchlistModal';
import AddToWatchlistModal from './modals/AddToWatchlistModal';
import TradeModal from './modals/TradeModal.jsx';

const GAP_STATUSES = new Set(['SIN_IMPLEMENTAR', 'EN_CONSTRUCCION']);

const GAP_LABEL = {
  SIN_IMPLEMENTAR: 'Sin implementar',
  EN_CONSTRUCCION: 'En construcción'
};

export default function WatchlistsView({ reloadToken = 0 }) {
  const [watchlists, setWatchlists] = useState([]);
  const [selectedWatchlistId, setSelectedWatchlistId] = useState(null); // null = "Todas"
  const [items, setItems] = useState([]);
  const [strategyBlocks, setStrategyBlocks] = useState([]);
  const [allAssets, setAllAssets] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [radarFilter, setRadarFilter] = useState('all'); // 'all' | 'in_zone' | 'fills_gap' | 'ai_buy'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Inline note editing
  const [editingNoteAssetId, setEditingNoteAssetId] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Inline target_buy_price editing
  const [editingTargetAssetId, setEditingTargetAssetId] = useState(null);
  const [targetDraft, setTargetDraft] = useState('');
  const [savingTarget, setSavingTarget] = useState(false);

  // Modals
  const [watchlistModalOpen, setWatchlistModalOpen] = useState(false);
  const [editingWatchlist, setEditingWatchlist] = useState(null);
  const [addToWatchlistModalOpen, setAddToWatchlistModalOpen] = useState(false);
  const [tradeModalInitial, setTradeModalInitial] = useState(null);

  const brokerAccounts = useMemo(
    () => accounts.filter((a) => Boolean(a.is_active) && (a.type === 'broker' || a.type === 'exchange')),
    [accounts]
  );

  const loadData = useCallback(async (currentSelectedId = selectedWatchlistId) => {
    setLoading(true);
    setError(null);
    try {
      const [wlRes, itemsRes, stratRes, assetsRes, accRes] = await Promise.all([
        fetchWatchlists(),
        fetchWatchlistItems(currentSelectedId),
        fetchCarteraStrategyOverview().catch(() => null),
        fetchCarteraAssets().catch(() => null),
        fetchAccounts().catch(() => null)
      ]);

      let loadedWatchlists = [];
      if (wlRes.success) {
        loadedWatchlists = wlRes.data || [];
        setWatchlists(loadedWatchlists);
      } else {
        setError(wlRes.error || 'Error al cargar las watchlists.');
      }

      if (itemsRes.success) {
        setItems(itemsRes.data || []);
      } else {
        setError(itemsRes.error || 'Error al cargar los activos de la watchlist.');
      }

      if (stratRes?.success) {
        setStrategyBlocks(stratRes.data?.overview?.blocks || []);
      }
      if (assetsRes?.success) {
        setAllAssets(assetsRes.data || []);
      }
      if (accRes?.success) {
        setAccounts(accRes.data || []);
      }

      if (
        currentSelectedId !== null &&
        !loadedWatchlists.some((w) => w.id === currentSelectedId)
      ) {
        setSelectedWatchlistId(null);
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [selectedWatchlistId]);

  useEffect(() => {
    loadData(selectedWatchlistId);
  }, [selectedWatchlistId, loadData, reloadToken]);

  // Map category_id -> strategic block status (both parent blocks and sub-blocks)
  const blockStatusByCategoryId = useMemo(() => {
    const map = new Map();
    for (const block of strategyBlocks || []) {
      map.set(block.category_id, {
        name: block.name,
        status: block.status,
        color: block.color
      });
      for (const sub of block.sub_blocks || []) {
        map.set(sub.category_id, {
          name: `${block.name} › ${sub.name}`,
          status: GAP_STATUSES.has(block.status) ? block.status : sub.status,
          color: sub.color || block.color
        });
      }
    }
    return map;
  }, [strategyBlocks]);

  const selectedWatchlist =
    selectedWatchlistId !== null
      ? watchlists.find((w) => w.id === selectedWatchlistId) || null
      : null;

  const resolveEditableWatchlistId = (asset) => {
    if (selectedWatchlistId) return selectedWatchlistId;
    if (asset.watchlists?.length === 1) return asset.watchlists[0].id;
    return null;
  };

  // Evaluate radar flags per item
  const enrichedItems = useMemo(() => {
    return items.map((asset) => {
      const wlItem = selectedWatchlistId
        ? (asset.watchlists?.find((w) => w.id === selectedWatchlistId) || null)
        : (asset.watchlists?.find((w) => w.target_buy_price != null) || asset.watchlists?.[0] || null);
      const targetPrice = wlItem?.target_buy_price ?? null;
      const currPrice = asset.price?.price != null ? Number(asset.price.price) : null;
      let diffPct = null;
      let isInZone = false;
      if (targetPrice != null && targetPrice > 0 && currPrice != null && currPrice > 0) {
        diffPct = ((currPrice - targetPrice) / targetPrice) * 100;
        isInZone = currPrice <= targetPrice;
      }

      const catId = asset.category?.id || null;
      const parentCatId = asset.category?.parent?.id || null;
      const stratInfo =
        (catId && blockStatusByCategoryId.get(catId)) ||
        (parentCatId && blockStatusByCategoryId.get(parentCatId)) ||
        null;
      const fillsGap = Boolean(stratInfo && GAP_STATUSES.has(stratInfo.status));
      const isAiBuy = asset.llm_suggestion?.verdict === 'BUY' || asset.my_call === 'BUY';

      return {
        asset,
        wlItem,
        targetPrice,
        currPrice,
        diffPct,
        isInZone,
        stratInfo,
        fillsGap,
        isAiBuy
      };
    });
  }, [items, selectedWatchlistId, blockStatusByCategoryId]);

  const counts = useMemo(() => ({
    all: enrichedItems.length,
    in_zone: enrichedItems.filter((x) => x.isInZone).length,
    fills_gap: enrichedItems.filter((x) => x.fillsGap).length,
    ai_buy: enrichedItems.filter((x) => x.isAiBuy).length
  }), [enrichedItems]);

  const visibleItems = useMemo(() => {
    if (radarFilter === 'in_zone') return enrichedItems.filter((x) => x.isInZone);
    if (radarFilter === 'fills_gap') return enrichedItems.filter((x) => x.fillsGap);
    if (radarFilter === 'ai_buy') return enrichedItems.filter((x) => x.isAiBuy);
    return enrichedItems;
  }, [enrichedItems, radarFilter]);

  const handleDeleteSelectedWatchlist = async () => {
    if (!selectedWatchlist) return;
    if (
      !window.confirm(
        `¿Eliminar la watchlist «${selectedWatchlist.name}»? Esta acción no se puede deshacer.`
      )
    ) {
      return;
    }
    try {
      const res = await deleteWatchlist(selectedWatchlist.id);
      if (res.success) {
        setSelectedWatchlistId(null);
        await loadData(null);
      } else {
        setError(res.error || 'Error al eliminar la watchlist.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    }
  };

  const handleSaveNote = async (asset) => {
    const wlId = resolveEditableWatchlistId(asset);
    if (!wlId) return;
    setSavingNote(true);
    setError(null);
    try {
      const trimmed = noteDraft.trim() || null;
      const res = await updateWatchlistItem(wlId, asset.id, { note: trimmed });
      if (res.success) {
        setItems((prev) =>
          prev.map((a) => {
            if (a.id !== asset.id) return a;
            return {
              ...a,
              watchlists: (a.watchlists || []).map((w) =>
                w.id === wlId ? { ...w, note: trimmed } : w
              )
            };
          })
        );
        setEditingNoteAssetId(null);
      } else {
        setError(res.error || 'Error al actualizar la nota.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleSaveTarget = async (asset) => {
    const wlId = resolveEditableWatchlistId(asset);
    if (!wlId) return;
    setSavingTarget(true);
    setError(null);
    try {
      const normalized = normalizeDecimalInput(targetDraft).trim();
      const parsed = normalized === '' ? null : Number(normalized);
      if (parsed !== null && (!Number.isFinite(parsed) || parsed <= 0)) {
        setError('El precio objetivo debe ser un número mayor a cero.');
        setSavingTarget(false);
        return;
      }

      const res = await updateWatchlistItem(wlId, asset.id, { target_buy_price: parsed });
      if (res.success) {
        setItems((prev) =>
          prev.map((a) => {
            if (a.id !== asset.id) return a;
            return {
              ...a,
              watchlists: (a.watchlists || []).map((w) =>
                w.id === wlId ? { ...w, target_buy_price: parsed } : w
              )
            };
          })
        );
        setEditingTargetAssetId(null);
      } else {
        setError(res.error || 'Error al guardar el precio objetivo.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSavingTarget(false);
    }
  };

  const handleRemoveAsset = async (asset, wlId) => {
    const targetWl = watchlists.find((w) => w.id === wlId);
    const wlName = targetWl?.name || 'la watchlist';
    if (!window.confirm(`¿Quitar «${asset.name}» de «${wlName}»?`)) {
      return;
    }
    try {
      const res = await removeWatchlistItem(wlId, asset.id);
      if (res.success) {
        await loadData(selectedWatchlistId);
      } else {
        setError(res.error || 'Error al quitar el activo de la watchlist.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    }
  };

  const handleOpenOperate = (asset) => {
    const primaryListing = asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
    if (!primaryListing) return;
    setTradeModalInitial({
      listing_id: primaryListing.id,
      account_id: primaryListing.default_account_id || brokerAccounts[0]?.id || '',
      trade_type: 'buy'
    });
  };

  return (
    <div className="space-y-4">
      {/* Watchlist selector chips & top actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <button
            type="button"
            onClick={() => setSelectedWatchlistId(null)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition ${
              selectedWatchlistId === null
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Todas
          </button>
          {watchlists.map((wl) => (
            <button
              key={wl.id}
              type="button"
              onClick={() => setSelectedWatchlistId(wl.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                selectedWatchlistId === wl.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {wl.name} ({wl.item_count})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          {selectedWatchlist && (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditingWatchlist(selectedWatchlist);
                  setWatchlistModalOpen(true);
                }}
                className={secondaryButtonClass}
                title="Renombrar watchlist seleccionada"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Renombrar
              </button>
              <button
                type="button"
                onClick={handleDeleteSelectedWatchlist}
                className="inline-flex items-center gap-1.5 bg-slate-800 hover:bg-rose-950/50 hover:text-rose-400 hover:border-rose-800/60 border border-slate-700 text-slate-200 rounded-xl px-3 py-2 text-xs transition"
                title="Eliminar watchlist seleccionada"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Eliminar
              </button>
            </>
          )}

          <button
            type="button"
            disabled={watchlists.length === 0}
            onClick={() => setAddToWatchlistModalOpen(true)}
            className={secondaryButtonClass}
          >
            Agregar activo
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingWatchlist(null);
              setWatchlistModalOpen(true);
            }}
            className={primaryButtonClass}
          >
            <Plus className="w-4 h-4" />
            Nueva watchlist
          </button>
        </div>
      </div>

      {/* Radar quick filters */}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400 mr-1 flex items-center gap-1">
            <Target className="w-3.5 h-3.5 text-emerald-400" />
            Radar:
          </span>
          {[
            { key: 'all', label: `Todos (${counts.all})` },
            { key: 'in_zone', label: `En zona de compra (${counts.in_zone})` },
            { key: 'fills_gap', label: `Cubre hueco estrategia (${counts.fills_gap})` },
            { key: 'ai_buy', label: `Call IA / Propio BUY (${counts.ai_buy})` }
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setRadarFilter(f.key)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                radarFilter === f.key
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                  : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {error && <ErrorBox message={error} />}

      {/* Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
          </div>
        ) : watchlists.length === 0 ? (
          <div className="text-center py-12 px-4 space-y-3">
            <p className="text-slate-400 text-sm">
              Todavía no creaste watchlists. Creá una, por ejemplo «Considerables» o «En el radar».
            </p>
            <button
              type="button"
              onClick={() => {
                setEditingWatchlist(null);
                setWatchlistModalOpen(true);
              }}
              className={primaryButtonClass}
            >
              <Plus className="w-4 h-4" />
              Nueva watchlist
            </button>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="text-center py-12 px-4 space-y-3">
            <p className="text-slate-400 text-sm">
              {items.length === 0
                ? 'Esta watchlist está vacía. Agregá activos desde el catálogo.'
                : 'Ningún activo coincide con el filtro de radar seleccionado.'}
            </p>
            {items.length === 0 ? (
              <button
                type="button"
                onClick={() => setAddToWatchlistModalOpen(true)}
                className={secondaryButtonClass}
              >
                <Plus className="w-4 h-4" />
                Agregar activo
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setRadarFilter('all')}
                className={secondaryButtonClass}
              >
                Ver todos
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="text-xs uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3 font-semibold">Ticker</th>
                <th className="px-4 py-3 font-semibold">Nombre</th>
                <th className="px-4 py-3 font-semibold text-right">Precio</th>
                <th className="px-4 py-3 font-semibold min-w-[175px]">Buy Target & Proximidad</th>
                <th className="px-4 py-3 font-semibold min-w-[170px]">Bloque Estratégico</th>
                <th className="px-4 py-3 font-semibold">Call</th>
                <MarketMetricsHeader />
                <th className="px-4 py-3 font-semibold">Watchlists</th>
                <th className="px-4 py-3 font-semibold min-w-[180px]">Nota</th>
                <th className="px-3 py-3 font-semibold text-right sticky right-0 bg-slate-800/95 backdrop-blur-xs">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {visibleItems.map(({ asset, wlItem, targetPrice, diffPct, isInZone, stratInfo, fillsGap }) => {
                const primaryListing =
                  asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
                const ticker = primaryListing?.ticker || '—';
                const currency = asset.price?.currency || primaryListing?.currency || 'USD';
                const hasMultipleListings = (asset.listings?.length || 0) > 1;
                const editableWlId = resolveEditableWatchlistId(asset);

                const currentNote = wlItem?.note || '';
                const isEditingThisNote = editingNoteAssetId === asset.id;
                const isEditingThisTarget = editingTargetAssetId === asset.id;

                // Proximity bar fill: 100% when in zone, scales down as price is further above target
                const proximityFillPct =
                  diffPct === null
                    ? 0
                    : isInZone
                      ? 100
                      : Math.max(8, Math.min(95, 100 - diffPct * 2.5));

                return (
                  <tr key={asset.id} className="transition hover:bg-slate-800/40">
                    {/* Ticker */}
                    <td className="px-4 py-3 font-mono font-bold text-white whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{ticker}</span>
                        {hasMultipleListings && (
                          <span
                            className="text-[11px] font-sans font-medium bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded border border-slate-700/60"
                            title={`${asset.listings.length} cotizaciones`}
                          >
                            +{asset.listings.length - 1}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-sans font-normal text-slate-500">
                        {assetClassLabel(asset.asset_class)}
                      </div>
                    </td>

                    {/* Name */}
                    <td className="px-4 py-3 font-medium text-slate-100 min-w-[150px]">
                      {asset.name}
                    </td>

                    {/* Price + Daily Change */}
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <PriceCell price={asset.price} />
                    </td>

                    {/* Buy Target & Proximity */}
                    <td className="px-4 py-3 min-w-[175px]">
                      {isEditingThisTarget ? (
                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            inputMode="decimal"
                            value={targetDraft}
                            onChange={(e) => setTargetDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveTarget(asset);
                              if (e.key === 'Escape') setEditingTargetAssetId(null);
                            }}
                            autoFocus
                            placeholder="Ej: 150.00"
                            className="w-24 bg-slate-800 border border-emerald-500/50 rounded-lg px-2 py-1 text-xs font-mono text-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveTarget(asset)}
                            disabled={savingTarget}
                            className="p-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white transition shrink-0"
                            title="Guardar Buy Target"
                          >
                            {savingTarget ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTargetAssetId(null)}
                            disabled={savingTarget}
                            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition shrink-0"
                            title="Cancelar"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div
                          onClick={() => {
                            if (editableWlId) {
                              setEditingTargetAssetId(asset.id);
                              setTargetDraft(targetPrice != null ? String(targetPrice) : '');
                            }
                          }}
                          className={`group rounded-lg py-1 px-1.5 transition ${
                            editableWlId ? 'cursor-pointer hover:bg-slate-800/70' : ''
                          }`}
                          title={
                            editableWlId
                              ? 'Clic para definir o editar el Buy Target'
                              : 'Seleccioná una watchlist específica para editar el Buy Target'
                          }
                        >
                          {targetPrice != null ? (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs font-semibold text-white">
                                  {formatMoney(targetPrice, currency, {
                                    maxDecimals: targetPrice < 1 ? 4 : 2
                                  })}
                                </span>
                                {diffPct !== null && (
                                  isInZone ? (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap">
                                      En zona{diffPct < -0.05 ? ` (${diffPct.toFixed(1)}%)` : ''}
                                    </span>
                                  ) : (
                                    <span
                                      className={`text-[11px] font-mono whitespace-nowrap ${
                                        diffPct <= 5 ? 'text-amber-300' : 'text-slate-400'
                                      }`}
                                    >
                                      +{diffPct.toFixed(1)}% arriba
                                    </span>
                                  )
                                )}
                              </div>
                              {diffPct !== null && (
                                <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      isInZone
                                        ? 'bg-emerald-500'
                                        : diffPct <= 5
                                          ? 'bg-amber-400'
                                          : 'bg-slate-600'
                                    }`}
                                    style={{ width: `${proximityFillPct}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-1 text-xs text-slate-500 italic">
                              <span>{editableWlId ? 'Definir target…' : '—'}</span>
                              {editableWlId && (
                                <Edit3 className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 transition shrink-0" />
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Strategic Block destination */}
                    <td className="px-4 py-3 whitespace-nowrap">
                      {asset.category ? (
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                              style={{
                                backgroundColor: asset.category.color || DEFAULT_CATEGORY_COLOR
                              }}
                            />
                            <span className="text-xs text-slate-200 font-medium">
                              {asset.category.parent
                                ? `${asset.category.parent.name} › ${asset.category.name}`
                                : asset.category.name}
                            </span>
                          </div>
                          {fillsGap && stratInfo && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                              Hueco: {GAP_LABEL[stratInfo.status] || stratInfo.status}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500 text-xs">Sin bloque</span>
                      )}
                    </td>

                    {/* Call */}
                    <td className="px-4 py-3 whitespace-nowrap">
                      <CallBadge myCall={asset.my_call} suggestion={asset.llm_suggestion} />
                    </td>

                    {/* Market Metrics */}
                    <MarketMetricsCells fundamentals={asset.fundamentals} />

                    {/* Watchlists chips */}
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {asset.watchlists && asset.watchlists.length > 0 ? (
                          asset.watchlists.map((w) => (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => setSelectedWatchlistId(w.id)}
                              className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition ${
                                selectedWatchlistId === w.id
                                  ? 'bg-emerald-600/30 text-emerald-300 border-emerald-500/50'
                                  : 'bg-slate-800 text-slate-300 border-slate-700/60 hover:border-emerald-500/50 hover:text-emerald-400'
                              }`}
                              title={`Filtrar por ${w.name}`}
                            >
                              {w.name}
                            </button>
                          ))
                        ) : (
                          <span className="text-slate-500 text-xs">—</span>
                        )}
                      </div>
                    </td>

                    {/* Inline note */}
                    <td className="px-4 py-3 min-w-[180px]">
                      {isEditingThisNote ? (
                        <div
                          className="flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveNote(asset);
                              if (e.key === 'Escape') setEditingNoteAssetId(null);
                            }}
                            autoFocus
                            maxLength={300}
                            placeholder="Escribí una nota..."
                            className="w-full bg-slate-800 border border-emerald-500/50 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveNote(asset)}
                            disabled={savingNote}
                            className="p-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white transition shrink-0"
                            title="Guardar nota"
                          >
                            {savingNote ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingNoteAssetId(null)}
                            disabled={savingNote}
                            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition shrink-0"
                            title="Cancelar"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div
                          onClick={() => {
                            if (editableWlId) {
                              setEditingNoteAssetId(asset.id);
                              setNoteDraft(currentNote);
                            }
                          }}
                          className={`group flex items-center justify-between gap-1 py-1 px-1.5 rounded-lg transition ${
                            editableWlId ? 'cursor-pointer hover:bg-slate-800/70' : ''
                          }`}
                          title={
                            editableWlId
                              ? 'Clic para editar la nota'
                              : 'Seleccioná una watchlist para editar la nota'
                          }
                        >
                          <span
                            className={`text-xs truncate max-w-xs ${
                              currentNote ? 'text-slate-200' : 'text-slate-500 italic'
                            }`}
                          >
                            {currentNote || (editableWlId ? 'Agregar nota...' : '—')}
                          </span>
                          {editableWlId && (
                            <Edit3 className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 transition shrink-0" />
                          )}
                        </div>
                      )}
                    </td>

                    {/* Actions: + Operar & Remove */}
                    <td className="px-3 py-3 text-right whitespace-nowrap sticky right-0 bg-slate-900/95 backdrop-blur-xs">
                      <div className="flex items-center justify-end gap-1">
                        {primaryListing && brokerAccounts.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleOpenOperate(asset)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 transition"
                            title={`Registrar operación de ${ticker}`}
                          >
                            <Plus className="w-3 h-3" />
                            Operar
                          </button>
                        )}
                        {editableWlId ? (
                          <button
                            type="button"
                            onClick={() => handleRemoveAsset(asset, editableWlId)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                            title="Remover de la watchlist"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        ) : (
                          <span
                            className="text-slate-600 text-xs px-1.5"
                            title="Seleccioná una watchlist para remover el activo"
                          >
                            —
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modals */}
      {watchlistModalOpen && (
        <WatchlistModal
          watchlist={editingWatchlist}
          onClose={() => {
            setWatchlistModalOpen(false);
            setEditingWatchlist(null);
          }}
          onSaved={async (savedWl) => {
            if (savedWl?.id) {
              setSelectedWatchlistId(savedWl.id);
            }
            await loadData(savedWl?.id || selectedWatchlistId);
          }}
        />
      )}

      {addToWatchlistModalOpen && (
        <AddToWatchlistModal
          watchlists={watchlists}
          initialWatchlistId={selectedWatchlistId}
          onClose={() => setAddToWatchlistModalOpen(false)}
          onSaved={async () => {
            await loadData(selectedWatchlistId);
          }}
        />
      )}

      {tradeModalInitial && (
        <TradeModal
          isOpen={Boolean(tradeModalInitial)}
          onClose={() => setTradeModalInitial(null)}
          onSaved={() => {
            setTradeModalInitial(null);
            loadData(selectedWatchlistId);
          }}
          initialTrade={tradeModalInitial}
          accounts={brokerAccounts}
          assets={allAssets.length > 0 ? allAssets : items}
        />
      )}
    </div>
  );
}

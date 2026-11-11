import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Loader2,
  Plus,
  Edit3,
  Trash2,
  X,
  Check,
  Target,
  Layers
} from 'lucide-react';
import {
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../common/ui';
import {
  assetClassLabel,
  DEFAULT_CATEGORY_COLOR,
  LLM_DISCLAIMER
} from './labels';
import {
  PriceCell,
  CallBadge,
  MarketMetricsHeader,
  MarketMetricsCells
} from './MetricCells';
import {
  fetchWatchlists,
  fetchWatchlistItems,
  deleteWatchlist,
  updateWatchlistItem,
  removeWatchlistItem,
  fetchAccounts,
  fetchCarteraAssets
} from '../../services/api';
import WatchlistModal from './modals/WatchlistModal';
import AddToWatchlistModal from './modals/AddToWatchlistModal';
import TradeModal from './modals/TradeModal';

export default function WatchlistsView({ reloadToken = 0 }) {
  const [watchlists, setWatchlists] = useState([]);
  const [selectedWatchlistId, setSelectedWatchlistId] = useState(null); // null = "Todas"
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Edición inline de nota / bitácora
  const [editingNoteAssetId, setEditingNoteAssetId] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Modales
  const [watchlistModalOpen, setWatchlistModalOpen] = useState(false);
  const [editingWatchlist, setEditingWatchlist] = useState(null);
  const [addToWatchlistModalOpen, setAddToWatchlistModalOpen] = useState(false);

  // Modal para operar directamente desde la Watchlist
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [tradeModalInitial, setTradeModalInitial] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [allAssets, setAllAssets] = useState([]);

  // Cuentas broker/exchange activas
  const brokerAccounts = useMemo(() => {
    return accounts.filter(
      (a) => Boolean(a.is_active) && (a.type === 'broker' || a.type === 'exchange')
    );
  }, [accounts]);

  const loadData = useCallback(async (currentSelectedId = selectedWatchlistId) => {
    setLoading(true);
    setError(null);
    try {
      const [wlRes, itemsRes, accRes, astRes] = await Promise.all([
        fetchWatchlists(),
        fetchWatchlistItems(currentSelectedId),
        fetchAccounts(),
        fetchCarteraAssets()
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

      if (accRes?.success && Array.isArray(accRes.data)) {
        setAccounts(accRes.data);
      }

      if (astRes?.success && Array.isArray(astRes.data)) {
        setAllAssets(astRes.data);
      }

      // Si la watchlist seleccionada ya no existe, volver a "Todas"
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

  const selectedWatchlist =
    selectedWatchlistId !== null
      ? watchlists.find((w) => w.id === selectedWatchlistId) || null
      : null;

  // Eliminar watchlist seleccionada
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

  // Guardar nota inline
  const handleSaveNote = async (assetId) => {
    if (!selectedWatchlistId) return;
    setSavingNote(true);
    setError(null);
    try {
      const trimmed = noteDraft.trim() || null;
      const res = await updateWatchlistItem(selectedWatchlistId, assetId, {
        note: trimmed
      });
      if (res.success) {
        setItems((prev) =>
          prev.map((a) => {
            if (a.id === assetId) {
              const updatedWls = (a.watchlists || []).map((w) =>
                w.id === selectedWatchlistId ? { ...w, note: trimmed } : w
              );
              return { ...a, watchlists: updatedWls };
            }
            return a;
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

  // Remover activo de watchlist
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

  // Acción rápida para operar directamente un activo de la watchlist
  const handleOpenTradeForAsset = (asset) => {
    const primaryListing = asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
    setTradeModalInitial(primaryListing ? { listing_id: primaryListing.id } : null);
    setTradeModalOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Selector de listas (Pestañas) y Botonera Superior */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        {/* Pestañas de Watchlists */}
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <button
            type="button"
            onClick={() => setSelectedWatchlistId(null)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
              selectedWatchlistId === null
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Todas ({items.length})
          </button>
          {watchlists.map((wl) => (
            <button
              key={wl.id}
              type="button"
              onClick={() => setSelectedWatchlistId(wl.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                selectedWatchlistId === wl.id
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {wl.name} ({wl.item_count})
            </button>
          ))}
        </div>

        {/* Botonera de acciones */}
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
            <Plus className="w-3.5 h-3.5" />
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

      {error && <ErrorBox message={error} />}

      {/* Tabla de Seguimiento / Radar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
          </div>
        ) : watchlists.length === 0 ? (
          <div className="text-center py-16 px-4 space-y-3">
            <Target className="w-10 h-10 text-slate-600 mx-auto" />
            <h3 className="text-base font-semibold text-slate-300">
              Todavía no creaste listas de seguimiento
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Las watchlists te permiten monitorear oportunidades de compra, seguir tesis y fijar puntos de entrada.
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
              Crear mi primera watchlist
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16 px-4 space-y-3">
            <Layers className="w-10 h-10 text-slate-600 mx-auto" />
            <h3 className="text-base font-semibold text-slate-300">
              Esta lista está vacía
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Agregá activos desde el catálogo para hacerles seguimiento periódico.
            </p>
            <button
              type="button"
              onClick={() => setAddToWatchlistModalOpen(true)}
              className={primaryButtonClass}
            >
              <Plus className="w-4 h-4" />
              Agregar activo a esta lista
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="text-[11px] uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Activo</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Precio Mercado</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Call</th>
                  <MarketMetricsHeader />
                  <th className="px-4 py-3 font-semibold whitespace-nowrap min-w-[220px]">
                    Bitácora / Tesis
                  </th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-24">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {items.map((asset) => {
                  const primaryListing =
                    asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
                  const ticker = primaryListing?.ticker || '—';
                  const hasMultipleListings = (asset.listings?.length || 0) > 1;

                  // Nota de la watchlist actual
                  const currentWlItem = selectedWatchlistId
                    ? asset.watchlists?.find((w) => w.id === selectedWatchlistId)
                    : asset.watchlists?.[0];
                  const currentNote = currentWlItem?.note || '';
                  const isEditingThisNote = editingNoteAssetId === asset.id;

                  // Watchlist para remover con botón X
                  const removeWlId =
                    selectedWatchlistId ||
                    (asset.watchlists?.length === 1 ? asset.watchlists[0].id : null);

                  return (
                    <tr
                      key={asset.id}
                      className="transition hover:bg-slate-800/40"
                    >
                      {/* Activo (Ticker + Nombre + Dot Categoría + Clase) */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          {asset.category && (
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm"
                              style={{
                                backgroundColor: asset.category.color || DEFAULT_CATEGORY_COLOR
                              }}
                              title={asset.category.name}
                            />
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-100">
                                {ticker}
                              </span>
                              {hasMultipleListings && (
                                <span
                                  className="text-[10px] font-sans font-medium bg-slate-800 text-slate-400 px-1 py-0.2 rounded border border-slate-700/60"
                                  title={`${asset.listings.length} cotizaciones`}
                                >
                                  +{asset.listings.length - 1}
                                </span>
                              )}
                              <span className="text-[10px] text-slate-400 bg-slate-800 px-1 py-0.2 rounded border border-slate-700/60">
                                {assetClassLabel(asset.asset_class)}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 truncate max-w-[170px]" title={asset.name}>
                              {asset.name}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Precio Mercado en Vivo */}
                      <td className="px-4 py-3.5 whitespace-nowrap text-right">
                        <PriceCell price={asset.price} />
                      </td>

                      {/* Call & Sugerencia IA */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <CallBadge myCall={asset.my_call} suggestion={asset.llm_suggestion} />
                      </td>

                      {/* Métricas Fundamentales Compartidas */}
                      <MarketMetricsCells fundamentals={asset.fundamentals} />

                      {/* Bitácora / Nota Personal Inline */}
                      <td className="px-4 py-3.5 min-w-[220px]">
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
                                if (e.key === 'Enter') handleSaveNote(asset.id);
                                if (e.key === 'Escape') setEditingNoteAssetId(null);
                              }}
                              autoFocus
                              maxLength={300}
                              placeholder="Escribí tu tesis o precio de entrada..."
                              className="w-full bg-slate-800 border border-emerald-500/50 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveNote(asset.id)}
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
                              if (selectedWatchlistId) {
                                setEditingNoteAssetId(asset.id);
                                setNoteDraft(currentNote);
                              }
                            }}
                            className={`group flex items-center justify-between gap-1.5 py-1 px-2 rounded-lg transition ${
                              selectedWatchlistId
                                ? 'cursor-pointer hover:bg-slate-800/70 border border-transparent hover:border-slate-700/60'
                                : ''
                            }`}
                            title={
                              selectedWatchlistId
                                ? 'Clic para editar la nota o target de compra'
                                : 'Seleccioná una watchlist específica para editar la nota'
                            }
                          >
                            <span
                              className={`text-xs truncate max-w-xs ${
                                currentNote
                                  ? 'text-slate-200'
                                  : 'text-slate-500 italic'
                              }`}
                            >
                              {currentNote || (selectedWatchlistId ? 'Fijar target o nota...' : '—')}
                            </span>
                            {selectedWatchlistId && (
                              <Edit3 className="w-3.5 h-3.5 text-slate-500 opacity-0 group-hover:opacity-100 transition shrink-0" />
                            )}
                          </div>
                        )}
                      </td>

                      {/* Acciones: Botón Operar + Quitar */}
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenTradeForAsset(asset)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-1 rounded-lg transition"
                            title={`Cargar operación de compra/venta para ${ticker}`}
                          >
                            <Plus className="w-3 h-3" />
                            Operar
                          </button>

                          {removeWlId && (
                            <button
                              type="button"
                              onClick={() => handleRemoveAsset(asset, removeWlId)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                              title="Quitar de esta watchlist"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {items.some((a) => a.llm_suggestion) && (
        <p className="text-[10px] text-slate-500">
          {LLM_DISCLAIMER}
        </p>
      )}

      {/* Modal de Crear / Renombrar Watchlist */}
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

      {/* Modal de Agregar Activo a Watchlist */}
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

      {/* Modal de Trade precargado desde Watchlist */}
      {tradeModalOpen && (
        <TradeModal
          isOpen={tradeModalOpen}
          onClose={() => {
            setTradeModalOpen(false);
            setTradeModalInitial(null);
          }}
          onSaved={() => {
            setTradeModalOpen(false);
            setTradeModalInitial(null);
            loadData(selectedWatchlistId);
          }}
          initialTrade={tradeModalInitial}
          accounts={brokerAccounts}
          assets={allAssets}
        />
      )}
    </div>
  );
}

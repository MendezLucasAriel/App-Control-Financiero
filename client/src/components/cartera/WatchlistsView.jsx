import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Plus, Edit3, Trash2, X, Check } from 'lucide-react';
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
  removeWatchlistItem
} from '../../services/api';
import WatchlistModal from './modals/WatchlistModal';
import AddToWatchlistModal from './modals/AddToWatchlistModal';

export default function WatchlistsView({ reloadToken = 0 }) {
  const [watchlists, setWatchlists] = useState([]);
  const [selectedWatchlistId, setSelectedWatchlistId] = useState(null); // null = "Todas"
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Edición inline de nota
  const [editingNoteAssetId, setEditingNoteAssetId] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Modales
  const [watchlistModalOpen, setWatchlistModalOpen] = useState(false);
  const [editingWatchlist, setEditingWatchlist] = useState(null); // null = nueva, object = renombrar
  const [addToWatchlistModalOpen, setAddToWatchlistModalOpen] = useState(false);

  const loadData = useCallback(async (currentSelectedId = selectedWatchlistId) => {
    setLoading(true);
    setError(null);
    try {
      const [wlRes, itemsRes] = await Promise.all([
        fetchWatchlists(),
        fetchWatchlistItems(currentSelectedId)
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

  return (
    <div className="space-y-4">
      {/* Selector de listas (chips) y botonera de acciones */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        {/* Chips de listas */}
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

      {/* Tabla de ítems / estados vacíos */}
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
        ) : items.length === 0 ? (
          <div className="text-center py-12 px-4 space-y-3">
            <p className="text-slate-400 text-sm">
              Esta watchlist está vacía. Agregá activos desde el catálogo.
            </p>
            <button
              type="button"
              onClick={() => setAddToWatchlistModalOpen(true)}
              className={secondaryButtonClass}
            >
              <Plus className="w-4 h-4" />
              Agregar activo
            </button>
          </div>
        ) : (
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="text-xs uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3 font-semibold">Ticker</th>
                <th className="px-4 py-3 font-semibold">Nombre</th>
                <th className="px-4 py-3 font-semibold">Clase</th>
                <th className="px-4 py-3 font-semibold">Categoría</th>
                <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Precio</th>
                <th className="px-4 py-3 font-semibold whitespace-nowrap">Call</th>
                <MarketMetricsHeader />
                <th className="px-4 py-3 font-semibold">Watchlists</th>
                <th className="px-4 py-3 font-semibold min-w-[200px]">Nota</th>
                <th className="px-4 py-3 font-semibold text-right w-16">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {items.map((asset) => {
                const primaryListing =
                  asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
                const ticker = primaryListing?.ticker || '—';
                const hasMultipleListings = (asset.listings?.length || 0) > 1;

                // Nota a mostrar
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
                    </td>

                    {/* Nombre */}
                    <td className="px-4 py-3 font-medium text-slate-100 min-w-[160px]">
                      {asset.name}
                    </td>

                    {/* Clase */}
                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                      {assetClassLabel(asset.asset_class)}
                    </td>

                    {/* Categoría */}
                    <td className="px-4 py-3 whitespace-nowrap">
                      {asset.category ? (
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                            style={{
                              backgroundColor:
                                asset.category.color || DEFAULT_CATEGORY_COLOR
                            }}
                          />
                          <span className="text-slate-200">
                            {asset.category.name}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>

                    {/* Precio */}
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <PriceCell price={asset.price} />
                    </td>

                    {/* Call */}
                    <td className="px-4 py-3 whitespace-nowrap">
                      <CallBadge myCall={asset.my_call} suggestion={asset.llm_suggestion} />
                    </td>

                    {/* Métricas compartidas */}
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

                    {/* Nota (editable al hacer clic en la celda) */}
                    <td className="px-4 py-3 min-w-[200px]">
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
                            placeholder="Escribí una nota..."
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
                          className={`group flex items-center justify-between gap-1 py-1 px-1.5 rounded-lg transition ${
                            selectedWatchlistId
                              ? 'cursor-pointer hover:bg-slate-800/70'
                              : ''
                          }`}
                          title={
                            selectedWatchlistId
                              ? 'Clic para editar la nota'
                              : 'Seleccioná una watchlist para editar la nota'
                          }
                        >
                          <span
                            className={`text-xs truncate max-w-xs ${
                              currentNote
                                ? 'text-slate-200'
                                : 'text-slate-500 italic'
                            }`}
                          >
                            {currentNote ||
                              (selectedWatchlistId
                                ? 'Agregar nota...'
                                : '—')}
                          </span>
                          {selectedWatchlistId && (
                            <Edit3 className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 transition shrink-0" />
                          )}
                        </div>
                      )}
                    </td>

                    {/* Botón X para remover */}
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {removeWlId ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveAsset(asset, removeWlId)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                          title="Remover de la watchlist"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      ) : (
                        <span
                          className="text-slate-600 text-xs px-2"
                          title="Seleccioná una watchlist para remover el activo"
                        >
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {items.some((a) => a.llm_suggestion) && (
        <p className="text-[10px] text-slate-500">
          {LLM_DISCLAIMER}
        </p>
      )}

      {/* Modales */}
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
    </div>
  );
}

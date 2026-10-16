import React, { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import {
  ModalShell,
  Field,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../../common/ui';
import { assetClassLabel } from '../labels';
import { fetchCarteraAssets, addWatchlistItem } from '../../../services/api';

export default function AddToWatchlistModal({
  watchlists = [],
  initialWatchlistId = null,
  onClose,
  onSaved
}) {
  const [selectedWatchlistId, setSelectedWatchlistId] = useState(
    initialWatchlistId || (watchlists[0]?.id ? String(watchlists[0].id) : '')
  );
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [assets, setAssets] = useState([]);
  const [loadingAssets, setLoadingAssets] = useState(true);
  const [addingAssetId, setAddingAssetId] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let isMounted = true;
    async function load() {
      setLoadingAssets(true);
      setError(null);
      try {
        const res = await fetchCarteraAssets();
        if (isMounted) {
          if (res.success) {
            setAssets(res.data || []);
          } else {
            setError(res.error || 'Error al cargar los activos del catálogo.');
          }
        }
      } catch (err) {
        if (isMounted) setError(err.message || 'Error de conexión.');
      } finally {
        if (isMounted) setLoadingAssets(false);
      }
    }
    load();
    return () => {
      isMounted = false;
    };
  }, []);

  const currentWlId = Number(selectedWatchlistId);

  const filteredAssets = assets.filter((asset) => {
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    const primaryListing =
      asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
    const ticker = primaryListing?.ticker?.toLowerCase() || '';
    const name = asset.name?.toLowerCase() || '';
    const isin = asset.isin?.toLowerCase() || '';
    const anyListing = asset.listings?.some((l) =>
      l.ticker?.toLowerCase().includes(q)
    );
    return ticker.includes(q) || name.includes(q) || isin.includes(q) || anyListing;
  });

  const handleAdd = async (asset) => {
    if (!currentWlId) {
      setError('Seleccioná una watchlist.');
      return;
    }
    setAddingAssetId(asset.id);
    setError(null);
    try {
      const payload = {
        asset_id: asset.id,
        note: note.trim() || null
      };
      const res = await addWatchlistItem(currentWlId, payload);
      if (res.success) {
        const currentWl = watchlists.find((w) => w.id === currentWlId);
        setAssets((prev) =>
          prev.map((a) => {
            if (a.id === asset.id) {
              const updatedWls = [
                ...(a.watchlists || []),
                { id: currentWlId, name: currentWl?.name || '', note: payload.note }
              ];
              return { ...a, watchlists: updatedWls };
            }
            return a;
          })
        );
        if (onSaved) onSaved();
      } else {
        setError(res.error || 'Error al agregar el activo a la watchlist.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setAddingAssetId(null);
    }
  };

  return (
    <ModalShell
      title="Agregar a watchlist"
      onClose={onClose}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {error && <ErrorBox message={error} />}

        {/* Selector de Watchlist */}
        <Field label="Watchlist">
          <select
            value={selectedWatchlistId}
            onChange={(e) => setSelectedWatchlistId(e.target.value)}
            className={inputClass}
          >
            {watchlists.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.item_count})
              </option>
            ))}
          </select>
        </Field>

        {/* Campo de texto opcional Nota */}
        <Field label="Nota (opcional)" hint="Podés agregar una nota inicial (máx. 300 caracteres)">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder="Ej: Comprar si baja de $100"
            className={inputClass}
          />
        </Field>

        {/* Buscador de activos */}
        <Field label="Buscar activo">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar por nombre, ticker o ISIN..."
            className={inputClass}
          />
        </Field>

        {/* Lista de activos disponibles */}
        <div className="space-y-1">
          <span className="text-xs font-medium text-slate-300">Activos disponibles</span>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 p-2">
            {loadingAssets ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
              </div>
            ) : filteredAssets.length === 0 ? (
              <p className="text-slate-400 text-xs text-center py-6">
                {assets.length === 0
                  ? 'No hay activos registrados en el catálogo.'
                  : 'Ningún activo coincide con la búsqueda.'}
              </p>
            ) : (
              filteredAssets.map((asset) => {
                const primaryListing =
                  asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
                const ticker = primaryListing?.ticker || '—';
                const isAlreadyIn = asset.watchlists?.some(
                  (w) => w.id === currentWlId
                );

                return (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between py-2 px-2.5 hover:bg-slate-800/40 rounded-lg transition gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-white text-sm">
                          {ticker}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {assetClassLabel(asset.asset_class)}
                        </span>
                        {asset.category && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700/60 text-slate-300">
                            {asset.category.name}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300 truncate">
                        {asset.name}
                      </p>
                    </div>

                    <div>
                      {isAlreadyIn ? (
                        <span className="text-xs font-medium text-slate-500 bg-slate-800/80 px-2.5 py-1.5 rounded-lg border border-slate-700/40 select-none">
                          Ya está
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={addingAssetId === asset.id}
                          onClick={() => handleAdd(asset)}
                          className={primaryButtonClass}
                        >
                          {addingAssetId === asset.id && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          Agregar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Listo
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

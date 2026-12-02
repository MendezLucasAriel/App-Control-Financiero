import React, { useState, useMemo } from 'react';
import { AlertTriangle, Check, Loader2, Save, X } from 'lucide-react';
import { primaryButtonClass } from '../common/ui';
import { formatPct } from '../../utils/format';

/**
 * Reusable asset selection & saved-set drawer.
 * Consumed by both the Global Filter Bar in PerformanceView and the decoupled universe selector in CorrelationMatrixPanel.
 */
export default function AssetSelectionDrawer({
  title = 'Personalizar selección de activos',
  catalogAssets = [],
  openWeightsByAssetId = {},
  selectedAssetIds = [],
  onToggleAsset,
  onSelectAllOpen,
  onClearSelection,
  onClose,
  savedSets = [],
  saveName = '',
  onSaveNameChange,
  onSaveSet,
  savingSet = false,
  saveFeedback = null
}) {
  const [assetSearch, setAssetSearch] = useState('');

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

    const selectedSet = new Set(selectedAssetIds);
    return matched.sort((a, b) => {
      const selA = selectedSet.has(a.id) ? 1 : 0;
      const selB = selectedSet.has(b.id) ? 1 : 0;
      if (selA !== selB) return selB - selA;
      const openA = a.openWeight !== null ? a.openWeight : -1;
      const openB = b.openWeight !== null ? b.openWeight : -1;
      if (openA !== openB) return openB - openA;
      return a.ticker.localeCompare(b.ticker);
    });
  }, [catalogAssets, assetSearch, openWeightsByAssetId, selectedAssetIds]);

  const existingNameMatch = useMemo(() => {
    const clean = saveName.trim().toLowerCase();
    if (!clean) return null;
    return savedSets.find((s) => s.name.trim().toLowerCase() === clean) || null;
  }, [saveName, savedSets]);

  return (
    <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
          <span className="text-xs font-semibold text-slate-200 shrink-0">{title}</span>
          <input
            type="text"
            value={assetSearch}
            onChange={(e) => setAssetSearch(e.target.value)}
            placeholder="Buscar por ticker o nombre en el catálogo..."
            className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
          />
          <span className="text-xs text-slate-400 tabular-nums shrink-0">
            {selectedAssetIds.length} seleccionados
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSelectAllOpen}
            className="text-xs px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white hover:border-slate-600 transition"
          >
            Todos en cartera
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            className="text-xs px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 transition"
          >
            Limpiar
          </button>
          <button
            type="button"
            onClick={onClose}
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
            const checked = selectedAssetIds.includes(a.id);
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
                    onChange={() => onToggleAsset(a.id)}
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
                    Watchlist / Catálogo
                  </span>
                )}
              </label>
            );
          })
        )}
      </div>

      {/* Save selection bar */}
      <form onSubmit={onSaveSet} className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
        <input
          type="text"
          value={saveName}
          onChange={(e) => onSaveNameChange(e.target.value)}
          placeholder="Nombre de selección (ej. Core + Tech + Oro)"
          className="flex-1 min-w-[200px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={savingSet || selectedAssetIds.length < 2}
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
  );
}

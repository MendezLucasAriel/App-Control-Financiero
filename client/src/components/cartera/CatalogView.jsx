import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Loader2,
  Plus,
  Tags,
  Edit3,
  Layers,
  Info,
  Target
} from 'lucide-react';
import {
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../common/ui';
import { formatMoney, formatPct, formatDecimal } from '../../utils/format';
import {
  ASSET_CLASSES,
  DEFAULT_CATEGORY_COLOR,
  PRICE_SOURCE_LABELS,
  STALE_PRICE_MS,
  VALUATION_SIGNAL_LABELS,
  COMBINED_RECOMMENDATION_LABELS,
  LLM_DISCLAIMER,
  assetClassLabel,
  callLabel,
  callClass,
  ageLabel,
  valuationSignalClass
} from './labels';
import {
  fetchCarteraAssets,
  fetchCarteraCategories,
  fetchAccounts,
  fetchWatchlists
} from '../../services/api';
import AssetSearchModal from './modals/AssetSearchModal';
import AssetModal from './modals/AssetModal';
import CategoriesModal from './modals/CategoriesModal';
import LlmFrameworkModal from './modals/LlmFrameworkModal';
import AddToWatchlistModal from './modals/AddToWatchlistModal';
import TradeModal from './modals/TradeModal';

function isPriceStale(fetchedAt) {
  if (!fetchedAt) return false;
  const iso = fetchedAt.includes('T') ? fetchedAt : `${fetchedAt.replace(' ', 'T')}Z`;
  const ms = Date.now() - new Date(iso).getTime();
  return Number.isFinite(ms) && ms > STALE_PRICE_MS;
}

export default function CatalogView({ reloadToken = 0 }) {
  const [assets, setAssets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [watchlists, setWatchlists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filtros
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);

  // Modales
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);
  const [frameworkModalOpen, setFrameworkModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState(null);

  // Modales de acción directa
  const [addToWatchlistAsset, setAddToWatchlistAsset] = useState(null);
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [tradeModalInitial, setTradeModalInitial] = useState(null);

  // Cuentas broker activas
  const brokerAccounts = useMemo(() => {
    return accounts.filter(
      (a) => Boolean(a.is_active) && (a.type === 'broker' || a.type === 'exchange')
    );
  }, [accounts]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const filters = {};
      if (appliedSearch.trim()) filters.q = appliedSearch.trim();
      if (selectedCategory) filters.category_id = selectedCategory;
      if (selectedClass) filters.asset_class = selectedClass;
      if (includeInactive) filters.include_inactive = '1';

      const [assetsRes, catRes, accRes, wlRes] = await Promise.all([
        fetchCarteraAssets(filters),
        fetchCarteraCategories(),
        fetchAccounts(),
        fetchWatchlists()
      ]);

      if (assetsRes.success) {
        setAssets(assetsRes.data || []);
      } else {
        setError(assetsRes.error || 'Error al cargar los activos.');
      }

      if (catRes.success) {
        setCategories(catRes.data || []);
      }

      if (accRes?.success && Array.isArray(accRes.data)) {
        setAccounts(accRes.data);
      }

      if (wlRes?.success && Array.isArray(wlRes.data)) {
        setWatchlists(wlRes.data);
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, selectedCategory, selectedClass, includeInactive]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadToken]);

  // Manejo de acción Operar
  const handleOpenTradeForAsset = (asset) => {
    const primaryListing = asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
    setTradeModalInitial(primaryListing ? { listing_id: primaryListing.id } : null);
    setTradeModalOpen(true);
  };

  const hasActiveFilters = Boolean(
    appliedSearch.trim() || selectedCategory || selectedClass || includeInactive
  );

  return (
    <div className="space-y-6">
      {/* Cabecera y Botonera Superior */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Layers className="w-5 h-5 text-emerald-400" />
            Catálogo de Activos
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Universo de activos registrados, cotizaciones de mercado y análisis de valuación.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setFrameworkModalOpen(true)}
            className={secondaryButtonClass}
            title="Configurar principios rectores de inversión y proveedor LLM"
          >
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            Marco IA
          </button>

          <button
            type="button"
            onClick={() => setCategoriesModalOpen(true)}
            className={secondaryButtonClass}
          >
            <Tags className="w-3.5 h-3.5" />
            Categorías
          </button>

          <button
            type="button"
            onClick={() => setSearchModalOpen(true)}
            className={primaryButtonClass}
          >
            <Plus className="w-4 h-4" />
            Agregar activo
          </button>
        </div>
      </div>

      {/* Barra de Filtros por Chips de Clase */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedClass('')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
            selectedClass === ''
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          Todas las clases
        </button>
        {ASSET_CLASSES.map((cls) => (
          <button
            key={cls.value}
            type="button"
            onClick={() => setSelectedClass(cls.value)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
              selectedClass === cls.value
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {cls.label}
          </button>
        ))}
      </div>

      {/* Barra de Búsqueda y Filtros Secundarios */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          {/* Input de búsqueda con Enter o Blur */}
          <div className="w-full sm:w-72">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setAppliedSearch(searchQuery);
              }}
              onBlur={() => {
                if (searchQuery !== appliedSearch) setAppliedSearch(searchQuery);
              }}
              placeholder="Buscar por nombre, ticker o ISIN…"
              className={inputClass}
            />
          </div>

          {/* Selector de categorías */}
          <div className="w-full sm:w-48">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className={inputClass}
            >
              <option value="">Todas las categorías</option>
              <option value="none">Sin categoría</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Toggle Mostrar inactivos */}
          <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300 select-none py-1.5 px-2">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="rounded border-slate-700 bg-slate-800 text-emerald-500 focus:ring-emerald-500/50"
            />
            <span>Mostrar inactivos</span>
          </label>
        </div>

        <div className="text-xs text-slate-400 font-mono self-end sm:self-auto">
          {assets.length} {assets.length === 1 ? 'activo registrado' : 'activos registrados'}
        </div>
      </div>

      {error && <ErrorBox message={error} />}

      {/* Tabla del Catálogo */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
          </div>
        ) : assets.length === 0 ? (
          <div className="text-center py-16 px-4 space-y-3">
            <Layers className="w-10 h-10 text-slate-600 mx-auto" />
            <h3 className="text-base font-semibold text-slate-300">
              {hasActiveFilters
                ? 'Ningún activo coincide con los filtros aplicados.'
                : 'Todavía no hay activos registrados en el catálogo.'}
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Buscá activos en Finnhub/Binance o cargalos manualmente para comenzar a operar.
            </p>
            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              className={primaryButtonClass}
            >
              <Plus className="w-4 h-4" />
              Agregar activo ahora
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="text-[11px] uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Activo</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Clase & ISIN</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Precio Mercado</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Call</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Call IA</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Señal DCF</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">Upside</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">PE fwd</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">ROIC</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">FCF yield</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Watchlists</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-28">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {assets.map((asset) => {
                  const primaryListing =
                    asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
                  const ticker = primaryListing?.ticker || '—';
                  const hasMultipleListings = (asset.listings?.length || 0) > 1;
                  const isInactive = !asset.is_active;

                  return (
                    <tr
                      key={asset.id}
                      className={`transition hover:bg-slate-800/40 ${
                        isInactive ? 'opacity-50' : ''
                      }`}
                    >
                      {/* Activo (Ticker + Nombre + Dot Categoría) */}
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
                              {primaryListing?.exchange && (
                                <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700">
                                  {primaryListing.exchange}
                                </span>
                              )}
                              {hasMultipleListings && (
                                <span
                                  className="text-[10px] font-sans font-medium bg-slate-800 text-slate-400 px-1 py-0.2 rounded border border-slate-700/60"
                                  title={`${asset.listings.length} cotizaciones`}
                                >
                                  +{asset.listings.length - 1}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 truncate max-w-[170px]" title={asset.name}>
                              {asset.name}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Clase e ISIN */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <span className="text-[11px] font-medium text-slate-300 bg-slate-800/80 px-2 py-0.5 rounded-md border border-slate-700/60">
                            {assetClassLabel(asset.asset_class)}
                          </span>
                          {asset.isin && (
                            <div className="font-mono text-[10px] text-slate-500">
                              {asset.isin}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Precio Mercado */}
                      <td className="px-4 py-3.5 whitespace-nowrap text-right">
                        {asset.price ? (
                          <div>
                            <div className="font-mono font-semibold text-slate-100">
                              {formatMoney(asset.price.price, asset.price.currency, {
                                maxDecimals: asset.price.price < 1 ? 6 : 2
                              })}
                            </div>
                            <div
                              className={`text-[10px] ${
                                isPriceStale(asset.price.fetched_at)
                                  ? 'text-amber-300'
                                  : 'text-slate-500'
                              }`}
                            >
                              {PRICE_SOURCE_LABELS[asset.price.source] || asset.price.source},{' '}
                              {ageLabel(asset.price.fetched_at)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>

                      {/* Mi Call */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className={`text-xs font-semibold ${callClass(asset.my_call)}`}>
                          {callLabel(asset.my_call)}
                        </span>
                      </td>

                      {/* Call IA */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {asset.llm_suggestion ? (
                          <div>
                            {(() => {
                              const recKey =
                                asset.llm_suggestion.final_recommendation ||
                                asset.llm_suggestion.verdict;
                              const recInfo = COMBINED_RECOMMENDATION_LABELS[recKey] || {
                                label: recKey,
                                badgeClass: 'text-slate-300 bg-slate-800 border-slate-700'
                              };
                              const isDismissed = asset.llm_suggestion.status === 'dismissed';
                              const isAdopted = asset.llm_suggestion.status === 'adopted_call';
                              return (
                                <div className="space-y-0.5">
                                  <span
                                    className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                      isDismissed
                                        ? 'text-slate-500 bg-slate-900 border-slate-800 line-through'
                                        : recInfo.badgeClass
                                    }`}
                                    title={
                                      asset.llm_suggestion.adjustment_rationale ||
                                      asset.llm_suggestion.bull_case ||
                                      recInfo.description ||
                                      ''
                                    }
                                  >
                                    {recInfo.label}
                                  </span>
                                  {isAdopted && (
                                    <span className="ml-1 text-[9px] font-bold text-emerald-400">
                                      [Adoptada]
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>

                      {/* Señal DCF */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {asset.fundamentals?.valuation ? (
                          <div>
                            <div
                              className={`text-xs font-semibold ${valuationSignalClass(
                                asset.fundamentals.valuation.signal
                              )}`}
                            >
                              {VALUATION_SIGNAL_LABELS[asset.fundamentals.valuation.signal] ||
                                asset.fundamentals.valuation.signal}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              VJ: {formatMoney(
                                asset.fundamentals.valuation.blended_fair_value,
                                asset.fundamentals.target_currency || 'USD'
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>

                      {/* Upside a Target */}
                      <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-xs">
                        {asset.fundamentals?.upside !== null &&
                        asset.fundamentals?.upside !== undefined ? (
                          <span
                            className={`font-semibold ${
                              asset.fundamentals.upside > 0
                                ? 'text-emerald-400'
                                : asset.fundamentals.upside < 0
                                ? 'text-rose-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {formatPct(asset.fundamentals.upside * 100)}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>

                      {/* PE Forward */}
                      <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-xs text-slate-300">
                        {formatDecimal(asset.fundamentals?.pe_forward, 1)}
                      </td>

                      {/* ROIC */}
                      <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-xs text-slate-300">
                        {asset.fundamentals?.roic !== null &&
                        asset.fundamentals?.roic !== undefined
                          ? formatPct(asset.fundamentals.roic * 100, {
                              signed: false,
                              decimals: 1
                            })
                          : '—'}
                      </td>

                      {/* FCF Yield */}
                      <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-xs text-slate-300">
                        {asset.fundamentals?.fcf_yield !== null &&
                        asset.fundamentals?.fcf_yield !== undefined
                          ? formatPct(asset.fundamentals.fcf_yield * 100, {
                              signed: false,
                              decimals: 1
                            })
                          : '—'}
                      </td>

                      {/* Watchlists en las que está */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex flex-wrap gap-1">
                          {asset.watchlists && asset.watchlists.length > 0 ? (
                            asset.watchlists.map((w) => (
                              <span
                                key={w.id}
                                className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-300 border border-slate-700/60"
                              >
                                {w.name}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-600 text-xs">—</span>
                          )}
                        </div>
                      </td>

                      {/* Acciones: Operar + Watchlist + Editar */}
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

                          <button
                            type="button"
                            onClick={() => setAddToWatchlistAsset(asset)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                            title="Agregar a watchlist"
                          >
                            <Target className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setEditingAsset(asset)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                            title="Editar ficha del activo"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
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

      {/* Modales */}
      {searchModalOpen && (
        <AssetSearchModal
          categories={categories}
          onClose={() => setSearchModalOpen(false)}
          onSaved={() => {
            loadData();
          }}
        />
      )}

      {categoriesModalOpen && (
        <CategoriesModal
          onClose={() => setCategoriesModalOpen(false)}
          onSaved={() => {
            loadData();
          }}
        />
      )}

      {editingAsset && (
        <AssetModal
          asset={editingAsset}
          categories={categories}
          onClose={() => setEditingAsset(null)}
          onSaved={() => {
            loadData();
          }}
        />
      )}

      {frameworkModalOpen && (
        <LlmFrameworkModal
          isOpen={frameworkModalOpen}
          onClose={() => setFrameworkModalOpen(false)}
        />
      )}

      {addToWatchlistAsset && (
        <AddToWatchlistModal
          asset={addToWatchlistAsset}
          watchlists={watchlists}
          onClose={() => setAddToWatchlistAsset(null)}
          onSaved={() => {
            setAddToWatchlistAsset(null);
            loadData();
          }}
        />
      )}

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
            loadData();
          }}
          initialTrade={tradeModalInitial}
          accounts={brokerAccounts}
          assets={assets}
        />
      )}

      {assets.some((a) => a.llm_suggestion) && (
        <div className="mt-4 p-3 bg-slate-900/40 border border-slate-800 rounded-xl text-xs text-slate-400 flex items-center gap-2">
          <Info className="w-4 h-4 text-slate-500 shrink-0" />
          <span>{LLM_DISCLAIMER}</span>
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Plus, Tags, Edit3, Layers, Info } from 'lucide-react';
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
  LENS_LABELS,
  COMBINED_RECOMMENDATION_LABELS,
  LLM_DISCLAIMER,
  assetClassLabel,
  callLabel,
  callClass,
  ageLabel,
  valuationSignalClass
} from './labels';
import { fetchCarteraAssets, fetchCarteraCategories } from '../../services/api';
import AssetSearchModal from './modals/AssetSearchModal';
import AssetModal from './modals/AssetModal';
import CategoriesModal from './modals/CategoriesModal';
import LlmFrameworkModal from './modals/LlmFrameworkModal';

function isPriceStale(fetchedAt) {
  if (!fetchedAt) return false;
  const iso = fetchedAt.includes('T') ? fetchedAt : `${fetchedAt.replace(' ', 'T')}Z`;
  const ms = Date.now() - new Date(iso).getTime();
  return Number.isFinite(ms) && ms > STALE_PRICE_MS;
}

export default function CatalogView({ reloadToken = 0 }) {
  const [assets, setAssets] = useState([]);
  const [categories, setCategories] = useState([]);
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

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const filters = {};
      if (appliedSearch.trim()) filters.q = appliedSearch.trim();
      if (selectedCategory) filters.category_id = selectedCategory;
      if (selectedClass) filters.asset_class = selectedClass;
      if (includeInactive) filters.include_inactive = '1';

      const [assetsRes, catRes] = await Promise.all([
        fetchCarteraAssets(filters),
        fetchCarteraCategories()
      ]);

      if (assetsRes.success) {
        setAssets(assetsRes.data || []);
      } else {
        setError(assetsRes.error || 'Error al cargar los activos.');
      }

      if (catRes.success) {
        setCategories(catRes.data || []);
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

  const hasActiveFilters = Boolean(
    appliedSearch.trim() || selectedCategory || selectedClass || includeInactive
  );

  return (
    <div className="space-y-4">
      {/* Barra de filtros y botonera */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          {/* Input de búsqueda */}
          <div className="w-full sm:w-64">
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
              placeholder="Buscar por nombre, ticker o ISIN"
              className={inputClass}
            />
          </div>

          {/* Select de categorías */}
          <div className="w-full sm:w-44">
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

          {/* Select de clases */}
          <div className="w-full sm:w-40">
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className={inputClass}
            >
              <option value="">Todas las clases</option>
              {ASSET_CLASSES.map((cls) => (
                <option key={cls.value} value={cls.value}>
                  {cls.label}
                </option>
              ))}
            </select>
          </div>

          {/* Checkbox Mostrar inactivos */}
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

        {/* Botonera */}
        <div className="flex items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setFrameworkModalOpen(true)}
            className={`${secondaryButtonClass} text-xs flex items-center gap-1.5`}
            title="Configurar principios rectores de inversión y proveedor LLM"
          >
            <Layers className="w-4 h-4 text-sky-400" />
            Marco IA
          </button>
          <button
            type="button"
            onClick={() => setCategoriesModalOpen(true)}
            className={secondaryButtonClass}
          >
            <Tags className="w-4 h-4" />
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

      {error && <ErrorBox message={error} />}

      {/* Tabla principal */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
          </div>
        ) : assets.length === 0 ? (
          <div className="text-center py-12 px-4">
            <p className="text-slate-400 text-sm">
              {hasActiveFilters
                ? 'Ningún activo coincide con los filtros aplicados.'
                : 'Todavía no hay activos registrados en el catálogo.'}
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="text-xs uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3 font-semibold">Ticker</th>
                <th className="px-4 py-3 font-semibold">Nombre</th>
                <th className="px-4 py-3 font-semibold">Clase</th>
                <th className="px-4 py-3 font-semibold text-right">Precio</th>
                <th className="px-4 py-3 font-semibold text-right">Upside</th>
                <th className="px-4 py-3 font-semibold">Categoría</th>
                <th className="px-4 py-3 font-semibold">ISIN</th>
                <th className="px-4 py-3 font-semibold">Call</th>
                <th className="px-4 py-3 font-semibold">Call IA</th>
                <th className="px-4 py-3 font-semibold">Señal DCF</th>
                <th className="px-4 py-3 font-semibold text-right">PE fwd</th>
                <th className="px-4 py-3 font-semibold text-right">ROIC</th>
                <th className="px-4 py-3 font-semibold text-right">FCF yield</th>
                <th className="px-4 py-3 font-semibold text-center">Watchlists</th>
                <th className="px-3 py-3 font-semibold text-right sticky right-0 bg-slate-800/95 backdrop-blur-xs">Acciones</th>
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
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-100">{ticker}</span>
                        {primaryListing?.exchange && (
                          <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                            {primaryListing.exchange}
                          </span>
                        )}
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

                    <td className="px-4 py-3 font-medium text-slate-100 min-w-[180px]">
                      {asset.name}
                    </td>

                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                      {assetClassLabel(asset.asset_class)}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      {asset.price ? (
                        <div>
                          <div className="font-mono font-medium text-slate-100">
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

                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      {asset.fundamentals?.upside !== null &&
                      asset.fundamentals?.upside !== undefined ? (
                        <span
                          className={`font-mono text-xs font-semibold ${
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
                          <span className="text-slate-200">{asset.category.name}</span>
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>

                    <td className="px-4 py-3 font-mono text-xs text-slate-400 whitespace-nowrap">
                      {asset.isin || '—'}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`text-xs font-semibold ${callClass(asset.my_call)}`}>
                        {callLabel(asset.my_call)}
                      </span>
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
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
                                {asset.llm_suggestion.stressed_intrinsic_value && !isDismissed && (
                                  <div className="text-[10px] text-slate-500">
                                    Estrés:{' '}
                                    {formatMoney(
                                      asset.llm_suggestion.stressed_intrinsic_value,
                                      asset.fundamentals?.target_currency || 'USD'
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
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
                          <div className="text-[10px] text-slate-500">
                            VJ:{' '}
                            {formatMoney(
                              asset.fundamentals.valuation.blended_fair_value,
                              asset.fundamentals.target_currency || 'USD'
                            )}
                          </div>
                          {asset.fundamentals.valuation.primary_lens && (
                            <span className="inline-block mt-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/80">
                              {LENS_LABELS[asset.fundamentals.valuation.primary_lens]?.label ||
                                asset.fundamentals.valuation.primary_lens}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-300">
                      {formatDecimal(asset.fundamentals?.pe_forward, 1)}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-300">
                      {asset.fundamentals?.roic !== null &&
                      asset.fundamentals?.roic !== undefined
                        ? formatPct(asset.fundamentals.roic * 100, {
                            signed: false,
                            decimals: 1
                          })
                        : '—'}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-300">
                      {asset.fundamentals?.fcf_yield !== null &&
                      asset.fundamentals?.fcf_yield !== undefined
                        ? formatPct(asset.fundamentals.fcf_yield * 100, {
                            signed: false,
                            decimals: 1
                          })
                        : '—'}
                    </td>

                    <td className="px-4 py-3 text-center whitespace-nowrap text-xs text-slate-300">
                      {asset.watchlists?.length ?? 0}
                    </td>

                    <td className="px-3 py-3 text-right whitespace-nowrap sticky right-0 bg-slate-900/95 backdrop-blur-xs">
                      <button
                        type="button"
                        onClick={() => setEditingAsset(asset)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                        title="Editar activo"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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

      {assets.some((a) => a.llm_suggestion) && (
        <div className="mt-4 p-3 bg-slate-900/40 border border-slate-800 rounded-xl text-xs text-slate-400 flex items-center gap-2">
          <Info className="w-4 h-4 text-slate-500 shrink-0" />
          <span>{LLM_DISCLAIMER}</span>
        </div>
      )}
    </div>
  );
}

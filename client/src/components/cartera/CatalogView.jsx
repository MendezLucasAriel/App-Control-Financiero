import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Loader2,
  Plus,
  Tags,
  Edit3,
  Layers,
  Info,
  Trash2,
  Check,
  X,
  AlertTriangle,
  RotateCcw
} from 'lucide-react';
import {
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  SegmentedControl,
  ErrorBox
} from '../common/ui';
import { formatMoney, formatPct, formatDecimal } from '../../utils/format';
import {
  ASSET_CLASSES,
  CONVICTION_TIERS,
  RISK_LEVELS,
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
  convictionMeta,
  riskLevelMeta,
  ageLabel,
  valuationSignalClass
} from './labels';
import { DayChangeBadge } from './MetricCells';
import {
  fetchCarteraAssets,
  fetchCarteraCategories,
  fetchCarteraPortfolio,
  fetchAccounts,
  bulkUpdateCarteraAssets,
  bulkDeleteCarteraAssets,
  bulkRepairCarteraAssets
} from '../../services/api';
import AssetSearchModal from './modals/AssetSearchModal';
import AssetModal from './modals/AssetModal';
import CategoriesModal from './modals/CategoriesModal';
import LlmFrameworkModal from './modals/LlmFrameworkModal';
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
  const [openPositionsByAsset, setOpenPositionsByAsset] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filtros & Vista
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'portfolio' | 'watchlist' | 'untracked'
  const [riskFilter, setRiskFilter] = useState('all'); // 'all' | 'low' | 'moderate' | 'high' | 'very_high' | 'unclassified'
  const [includeInactive, setIncludeInactive] = useState(false);
  const [viewMode, setViewMode] = useState('operative'); // 'operative' | 'analysis'
  const [density, setDensity] = useState('comfortable'); // 'compact' | 'comfortable'

  // Selección y acciones en lote
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkCategoryId, setBulkCategoryId] = useState('');
  const [bulkConviction, setBulkConviction] = useState('');
  const [bulkRiskLevel, setBulkRiskLevel] = useState('');
  const [bulkWorking, setBulkWorking] = useState(false);
  const [protectedSkipped, setProtectedSkipped] = useState([]);
  const [bulkFeedback, setBulkFeedback] = useState(null);

  // Modales
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);
  const [frameworkModalOpen, setFrameworkModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState(null);
  const [tradeModalInitial, setTradeModalInitial] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const filters = {};
      if (appliedSearch.trim()) filters.q = appliedSearch.trim();
      if (selectedCategory) filters.category_id = selectedCategory;
      if (selectedClass) filters.asset_class = selectedClass;
      if (includeInactive) filters.include_inactive = '1';

      const [assetsRes, catRes, portRes, accRes] = await Promise.all([
        fetchCarteraAssets(filters),
        fetchCarteraCategories(),
        fetchCarteraPortfolio({ base: 'USD' }).catch(() => ({ success: false })),
        fetchAccounts().catch(() => ({ success: false }))
      ]);

      if (assetsRes.success) {
        setAssets(assetsRes.data || []);
      } else {
        setError(assetsRes.error || 'Error al cargar los activos.');
      }

      if (catRes.success) {
        setCategories(catRes.data || []);
      }

      if (portRes?.success && portRes.data) {
        const posMap = {};
        for (const row of portRes.data.rows || []) {
          posMap[row.asset_id] = (row.positions || []).length || 1;
        }
        for (const grp of portRes.data.third_party?.groups || []) {
          for (const p of grp.positions || []) {
            posMap[p.asset_id] = (posMap[p.asset_id] || 0) + 1;
          }
        }
        setOpenPositionsByAsset(posMap);
      }

      if (accRes?.success) {
        setAccounts(accRes.data || []);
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

  // Helper for hierarchical category options
  const categoryOptions = useMemo(() => {
    const tops = categories.filter((c) => !c.parent_id);
    const byParent = new Map();
    for (const c of categories) {
      if (c.parent_id) {
        if (!byParent.has(c.parent_id)) byParent.set(c.parent_id, []);
        byParent.get(c.parent_id).push(c);
      }
    }
    const list = [];
    for (const t of tops) {
      list.push({ id: t.id, label: t.name });
      for (const ch of byParent.get(t.id) || []) {
        list.push({ id: ch.id, label: `↳ ${t.name} / ${ch.name}` });
      }
    }
    return list;
  }, [categories]);

  const getAssetStatus = useCallback(
    (asset) => {
      const posCount = openPositionsByAsset[asset.id] || 0;
      if (posCount > 0) return { key: 'portfolio', count: posCount };
      if ((asset.watchlists?.length || 0) > 0) return { key: 'watchlist', count: asset.watchlists.length };
      return { key: 'untracked', count: 0 };
    },
    [openPositionsByAsset]
  );

  const visibleAssets = useMemo(() => {
    return assets.filter((a) => {
      if (statusFilter !== 'all' && getAssetStatus(a).key !== statusFilter) return false;
      if (riskFilter !== 'all') {
        if (riskFilter === 'unclassified') {
          if (a.effective_risk_level) return false;
        } else if (a.effective_risk_level !== riskFilter) {
          return false;
        }
      }
      return true;
    });
  }, [assets, statusFilter, riskFilter, getAssetStatus]);

  // Keep selectedIds pruned to visibleAssets
  const visibleIdSet = useMemo(() => new Set(visibleAssets.map((a) => a.id)), [visibleAssets]);
  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => visibleIdSet.has(id)),
    [selectedIds, visibleIdSet]
  );
  const allVisibleSelected =
    visibleAssets.length > 0 && activeSelectedIds.length === visibleAssets.length;

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleAssets.map((a) => a.id));
    }
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkAssignCategory = async () => {
    if (activeSelectedIds.length === 0 || bulkCategoryId === '') return;
    setBulkWorking(true);
    setError(null);
    setBulkFeedback(null);
    try {
      const catVal = bulkCategoryId === '__none__' ? null : Number(bulkCategoryId);
      const res = await bulkUpdateCarteraAssets({
        asset_ids: activeSelectedIds,
        category_id: catVal
      });
      if (res.success) {
        setBulkFeedback(`Bloque actualizado en ${res.data.updated_count} activo(s).`);
        setBulkCategoryId('');
        setSelectedIds([]);
        await loadData();
      } else {
        setError(res.error || 'Error al asignar bloque en lote.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setBulkWorking(false);
    }
  };

  const handleBulkAssignConviction = async () => {
    if (activeSelectedIds.length === 0 || bulkConviction === '') return;
    setBulkWorking(true);
    setError(null);
    setBulkFeedback(null);
    try {
      const val = bulkConviction === '__none__' ? null : bulkConviction;
      const res = await bulkUpdateCarteraAssets({
        asset_ids: activeSelectedIds,
        conviction_tier: val
      });
      if (res.success) {
        setBulkFeedback(`Convicción actualizada en ${res.data.updated_count} activo(s).`);
        setBulkConviction('');
        setSelectedIds([]);
        await loadData();
      } else {
        setError(res.error || 'Error al asignar convicción en lote.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setBulkWorking(false);
    }
  };

  const handleBulkAssignRisk = async () => {
    if (activeSelectedIds.length === 0 || bulkRiskLevel === '') return;
    setBulkWorking(true);
    setError(null);
    setBulkFeedback(null);
    try {
      const val = bulkRiskLevel === '__inherit__' ? null : bulkRiskLevel;
      const res = await bulkUpdateCarteraAssets({
        asset_ids: activeSelectedIds,
        risk_level: val
      });
      if (res.success) {
        setBulkFeedback(`Nivel de riesgo actualizado en ${res.data.updated_count} activo(s).`);
        setBulkRiskLevel('');
        setSelectedIds([]);
        await loadData();
      } else {
        setError(res.error || 'Error al asignar riesgo en lote.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setBulkWorking(false);
    }
  };

  const handleBulkRepair = async (idsToRepair = null) => {
    const targetIds = Array.isArray(idsToRepair) && idsToRepair.length > 0 ? idsToRepair : undefined;
    setBulkWorking(true);
    setError(null);
    setBulkFeedback(null);
    try {
      const res = await bulkRepairCarteraAssets(targetIds ? { asset_ids: targetIds } : {});
      if (res.success) {
        const count = res.data?.repaired_count ?? 0;
        const warnCount = res.warnings?.length || 0;
        setBulkFeedback(
          count > 0
            ? `Se repararon ${count} ficha(s) con Yahoo Finance${warnCount > 0 ? ` (${warnCount} aviso(s))` : ''}.`
            : 'No había fichas pendientes de reparación.'
        );
        if (targetIds) setSelectedIds([]);
        await loadData();
      } else {
        setError(res.error || 'Error al reparar fichas en lote.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setBulkWorking(false);
    }
  };

  const handleBulkDelete = async () => {
    if (activeSelectedIds.length === 0) return;
    if (
      !window.confirm(
        `¿Eliminar ${activeSelectedIds.length} activo(s) seleccionado(s)? Los activos con historial de operaciones quedarán protegidos automáticamente.`
      )
    ) {
      return;
    }
    setBulkWorking(true);
    setError(null);
    setBulkFeedback(null);
    setProtectedSkipped([]);
    try {
      const res = await bulkDeleteCarteraAssets(activeSelectedIds);
      if (res.success) {
        const deleted = res.data?.deleted_ids || [];
        const skipped = res.data?.skipped_with_trades || [];
        if (deleted.length > 0) {
          setBulkFeedback(`Se eliminaron ${deleted.length} activo(s) sin historial de operaciones.`);
        }
        if (skipped.length > 0) {
          setProtectedSkipped(skipped);
        }
        setSelectedIds([]);
        await loadData();
      } else {
        setError(res.error || 'Error al eliminar activos en lote.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setBulkWorking(false);
    }
  };

  const handleDeactivateProtected = async () => {
    if (protectedSkipped.length === 0) return;
    setBulkWorking(true);
    setError(null);
    try {
      const ids = protectedSkipped.map((s) => s.id);
      const res = await bulkUpdateCarteraAssets({ asset_ids: ids, is_active: 0 });
      if (res.success) {
        setBulkFeedback(`Se desactivaron ${res.data.updated_count} activo(s) con historial de operaciones.`);
        setProtectedSkipped([]);
        await loadData();
      } else {
        setError(res.error || 'Error al desactivar los activos protegidos.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setBulkWorking(false);
    }
  };

  const handleOpenTrade = (asset) => {
    const primary = asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
    if (!primary) return;
    setTradeModalInitial({
      listing_id: primary.id,
      account_id: primary.default_account_id || '',
      trade_type: 'buy'
    });
  };

  const hasActiveFilters = Boolean(
    appliedSearch.trim() || selectedCategory || selectedClass || statusFilter !== 'all' || riskFilter !== 'all' || includeInactive
  );

  const cellPad = density === 'compact' ? 'px-3 py-1.5' : 'px-4 py-3';
  const headPad = density === 'compact' ? 'px-3 py-2' : 'px-4 py-3';

  return (
    <div className="space-y-4">
      {/* Barra de filtros y botonera */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="w-full sm:w-56">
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

          <div className="w-full sm:w-44">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className={inputClass}
            >
              <option value="">Todos los bloques</option>
              <option value="none">Sin bloque</option>
              {categoryOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full sm:w-36">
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

          <div className="w-full sm:w-40">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={inputClass}
              title="Filtrar por estado en cartera"
            >
              <option value="all">Todos los estados</option>
              <option value="portfolio">En Cartera</option>
              <option value="watchlist">En Watchlist</option>
              <option value="untracked">Sin seguimiento</option>
            </select>
          </div>

          <div className="w-full sm:w-36">
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className={inputClass}
              title="Filtrar por nivel de riesgo efectivo"
            >
              <option value="all">Todos los riesgos</option>
              {RISK_LEVELS.map((rl) => (
                <option key={rl.value} value={rl.value}>
                  Riesgo: {rl.label}
                </option>
              ))}
              <option value="unclassified">Sin clasificar</option>
            </select>
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300 select-none py-1.5 px-2">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="rounded border-slate-700 bg-slate-800 text-emerald-500 focus:ring-emerald-500/50"
            />
            <span>Inactivos</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start xl:self-auto">
          <SegmentedControl
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'operative', label: 'Operativa' },
              { value: 'analysis', label: 'Análisis DCF/IA' }
            ]}
          />
          <button
            type="button"
            onClick={() => setDensity((d) => (d === 'compact' ? 'comfortable' : 'compact'))}
            className={`${secondaryButtonClass} text-xs font-mono`}
            title={density === 'compact' ? 'Cambiar a densidad cómoda' : 'Cambiar a densidad compacta'}
          >
            ≡ {density === 'compact' ? 'Compacta' : 'Cómoda'}
          </button>
          <button
            type="button"
            onClick={() => handleBulkRepair(null)}
            disabled={bulkWorking}
            className={`${secondaryButtonClass} text-xs flex items-center gap-1.5`}
            title="Reparar fichas con bolsa genérica US o metadata incompleta usando Yahoo Finance"
          >
            {bulkWorking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />}
            Reparar fichas
          </button>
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
            Bloques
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

      {bulkFeedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            {bulkFeedback}
          </span>
          <button
            type="button"
            onClick={() => setBulkFeedback(null)}
            className="text-emerald-300 hover:text-white p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {protectedSkipped.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-amber-100">
                {protectedSkipped.length} activo(s) protegido(s) por tener historial de operaciones:
              </div>
              <div className="text-amber-200/80 mt-0.5">
                {protectedSkipped
                  .map((s) => `${s.ticker || s.name} (${s.trade_count} ops)`)
                  .join(' · ')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDeactivateProtected}
              disabled={bulkWorking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border border-amber-400/40 transition disabled:opacity-50"
            >
              {bulkWorking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              Desactivar protegidos
            </button>
            <button
              type="button"
              onClick={() => setProtectedSkipped([])}
              className="text-amber-300 hover:text-white p-1"
              title="Cerrar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Barra flotante de acciones en lote */}
      {activeSelectedIds.length > 0 && (
        <div className="sticky top-2 z-20 rounded-2xl border border-emerald-500/40 bg-slate-900/95 backdrop-blur-md px-4 py-2.5 shadow-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              {activeSelectedIds.length} seleccionado{activeSelectedIds.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs text-slate-400 hover:text-white transition"
            >
              Limpiar
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Asignar Bloque */}
            <div className="flex items-center gap-1">
              <select
                value={bulkCategoryId}
                onChange={(e) => setBulkCategoryId(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              >
                <option value="">Asignar bloque…</option>
                <option value="__none__">Quitar bloque</option>
                {categoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleBulkAssignCategory}
                disabled={bulkWorking || bulkCategoryId === ''}
                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/30 transition disabled:opacity-40"
              >
                Aplicar
              </button>
            </div>

            {/* Asignar Convicción */}
            <div className="flex items-center gap-1">
              <select
                value={bulkConviction}
                onChange={(e) => setBulkConviction(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              >
                <option value="">Asignar convicción…</option>
                <option value="__none__">Quitar convicción</option>
                {CONVICTION_TIERS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.shortLabel} · {t.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleBulkAssignConviction}
                disabled={bulkWorking || bulkConviction === ''}
                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/30 transition disabled:opacity-40"
              >
                Aplicar
              </button>
            </div>

            {/* Asignar Riesgo */}
            <div className="flex items-center gap-1">
              <select
                value={bulkRiskLevel}
                onChange={(e) => setBulkRiskLevel(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              >
                <option value="">Asignar riesgo…</option>
                <option value="__inherit__">Heredar del bloque</option>
                {RISK_LEVELS.map((rl) => (
                  <option key={rl.value} value={rl.value}>
                    {rl.label} (override)
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleBulkAssignRisk}
                disabled={bulkWorking || bulkRiskLevel === ''}
                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 transition disabled:opacity-40"
              >
                Aplicar
              </button>
            </div>

            {/* Reparar fichas en lote */}
            <button
              type="button"
              onClick={() => handleBulkRepair(activeSelectedIds)}
              disabled={bulkWorking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-500/30 transition disabled:opacity-40"
            >
              {bulkWorking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              Reparar fichas
            </button>

            {/* Eliminar en lote */}
            <button
              type="button"
              onClick={handleBulkDelete}
              disabled={bulkWorking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition disabled:opacity-40"
            >
              {bulkWorking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Eliminar
            </button>
          </div>
        </div>
      )}

      {/* Tabla principal */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
          </div>
        ) : visibleAssets.length === 0 ? (
          <div className="text-center py-12 px-4">
            <p className="text-slate-400 text-sm">
              {hasActiveFilters
                ? 'Ningún activo coincide con los filtros aplicados.'
                : 'Todavía no hay activos registrados en el catálogo.'}
            </p>
          </div>
        ) : (
          <table className={`w-full text-left text-slate-300 ${density === 'compact' ? 'text-xs' : 'text-sm'}`}>
            <thead className="text-xs uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
              <tr>
                <th className={`${headPad} w-9`}>
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    aria-label="Seleccionar todos"
                    className="rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500/40"
                  />
                </th>
                <th className={`${headPad} font-semibold`}>Ticker</th>
                <th className={`${headPad} font-semibold`}>Nombre</th>
                {viewMode === 'operative' ? (
                  <>
                    <th className={`${headPad} font-semibold`}>Estado</th>
                    <th className={`${headPad} font-semibold`}>Clase</th>
                    <th className={`${headPad} font-semibold`}>Bloque</th>
                    <th className={`${headPad} font-semibold`}>Convicción</th>
                    <th className={`${headPad} font-semibold text-right`}>Precio / Día</th>
                    <th className={`${headPad} font-semibold`}>Call</th>
                  </>
                ) : (
                  <>
                    <th className={`${headPad} font-semibold text-right`}>Precio / Día</th>
                    <th className={`${headPad} font-semibold text-right`}>Upside</th>
                    <th className={`${headPad} font-semibold`}>Call IA</th>
                    <th className={`${headPad} font-semibold`}>Señal DCF</th>
                    <th className={`${headPad} font-semibold text-right`}>PE fwd</th>
                    <th className={`${headPad} font-semibold text-right`}>ROIC</th>
                    <th className={`${headPad} font-semibold text-right`}>FCF yield</th>
                  </>
                )}
                <th className={`${headPad} font-semibold text-right sticky right-0 bg-slate-800/95 backdrop-blur-xs`}>
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {visibleAssets.map((asset) => {
                const primaryListing =
                  asset.listings?.find((l) => l.is_primary) || asset.listings?.[0];
                const ticker = primaryListing?.ticker || '—';
                const hasMultipleListings = (asset.listings?.length || 0) > 1;
                const isInactive = !asset.is_active;
                const isSelected = activeSelectedIds.includes(asset.id);
                const status = getAssetStatus(asset);
                const conv = convictionMeta(asset.conviction_tier);
                const riskMeta = riskLevelMeta(asset.effective_risk_level);
                const isRiskOverride = asset.risk_source === 'asset';

                return (
                  <tr
                    key={asset.id}
                    className={`transition hover:bg-slate-800/40 ${
                      isInactive ? 'opacity-50' : ''
                    } ${isSelected ? 'bg-emerald-500/5' : ''}`}
                  >
                    <td className={`${cellPad} whitespace-nowrap`}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOne(asset.id)}
                        aria-label={`Seleccionar ${ticker}`}
                        className="rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500/40"
                      />
                    </td>

                    <td className={`${cellPad} whitespace-nowrap`}>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-100">{ticker}</span>
                        {primaryListing?.exchange && (
                          <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                            {primaryListing.exchange}
                          </span>
                        )}
                        {hasMultipleListings && (
                          <span
                            className="text-[10px] font-sans font-medium bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded border border-slate-700/60"
                            title={`${asset.listings.length} cotizaciones`}
                          >
                            +{asset.listings.length - 1}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className={`${cellPad} font-medium text-slate-100 min-w-[170px]`}>
                      <div className="truncate max-w-[240px]" title={asset.name}>
                        {asset.name}
                      </div>
                    </td>

                    {viewMode === 'operative' ? (
                      <>
                        <td className={`${cellPad} whitespace-nowrap`}>
                          {status.key === 'portfolio' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              En Cartera ({status.count})
                            </span>
                          ) : status.key === 'watchlist' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                              En Watchlist ({status.count})
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-400 border border-slate-700/70">
                              Sin seguimiento
                            </span>
                          )}
                        </td>

                        <td className={`${cellPad} text-slate-300 whitespace-nowrap`}>
                          {assetClassLabel(asset.asset_class)}
                        </td>

                        <td className={`${cellPad} whitespace-nowrap`}>
                          {asset.category ? (
                            <div className="flex items-center gap-1.5">
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor:
                                    asset.category.color || DEFAULT_CATEGORY_COLOR
                                }}
                              />
                              <span className="text-slate-200">
                                {asset.category.parent
                                  ? `${asset.category.parent.name} · ${asset.category.name}`
                                  : asset.category.name}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>

                        <td className={`${cellPad} whitespace-nowrap`}>
                          <div className="flex items-center gap-1.5">
                            {conv ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${conv.badgeClass}`}
                                title={conv.label}
                              >
                                {conv.shortLabel}
                              </span>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                            {riskMeta && (
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${
                                  isRiskOverride ? riskMeta.badgeClass : riskMeta.inheritedBadgeClass
                                }`}
                                title={`Riesgo ${riskMeta.label} (${isRiskOverride ? 'override propio' : 'heredado del bloque'})`}
                              >
                                {riskMeta.shortLabel}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className={`${cellPad} whitespace-nowrap text-right`}>
                          {asset.price ? (
                            <div>
                              <div className="flex items-center justify-end gap-1.5">
                                <span className="font-mono font-medium text-slate-100">
                                  {formatMoney(asset.price.price, asset.price.currency, {
                                    maxDecimals: asset.price.price < 1 ? 6 : 2
                                  })}
                                </span>
                                <DayChangeBadge changePct={asset.price.change_pct} compact />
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

                        <td className={`${cellPad} whitespace-nowrap`}>
                          <span className={`text-xs font-semibold ${callClass(asset.my_call)}`}>
                            {callLabel(asset.my_call)}
                          </span>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className={`${cellPad} whitespace-nowrap text-right`}>
                          {asset.price ? (
                            <div>
                              <div className="flex items-center justify-end gap-1.5">
                                <span className="font-mono font-medium text-slate-100">
                                  {formatMoney(asset.price.price, asset.price.currency, {
                                    maxDecimals: asset.price.price < 1 ? 6 : 2
                                  })}
                                </span>
                                <DayChangeBadge changePct={asset.price.change_pct} compact />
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

                        <td className={`${cellPad} whitespace-nowrap text-right`}>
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

                        <td className={`${cellPad} whitespace-nowrap`}>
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

                        <td className={`${cellPad} whitespace-nowrap`}>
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

                        <td className={`${cellPad} whitespace-nowrap text-right font-mono text-xs text-slate-300`}>
                          {formatDecimal(asset.fundamentals?.pe_forward, 1)}
                        </td>

                        <td className={`${cellPad} whitespace-nowrap text-right font-mono text-xs text-slate-300`}>
                          {asset.fundamentals?.roic !== null &&
                          asset.fundamentals?.roic !== undefined
                            ? formatPct(asset.fundamentals.roic * 100, {
                                signed: false,
                                decimals: 1
                              })
                            : '—'}
                        </td>

                        <td className={`${cellPad} whitespace-nowrap text-right font-mono text-xs text-slate-300`}>
                          {asset.fundamentals?.fcf_yield !== null &&
                          asset.fundamentals?.fcf_yield !== undefined
                            ? formatPct(asset.fundamentals.fcf_yield * 100, {
                                signed: false,
                                decimals: 1
                              })
                            : '—'}
                        </td>
                      </>
                    )}

                    <td className={`${cellPad} text-right whitespace-nowrap sticky right-0 bg-slate-900/95 backdrop-blur-xs`}>
                      <div className="inline-flex items-center gap-1">
                        {!isInactive && primaryListing && (
                          <button
                            type="button"
                            onClick={() => handleOpenTrade(asset)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition"
                            title={`Cargar operación para ${ticker}`}
                          >
                            <Plus className="w-3 h-3" />
                            Operar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingAsset(asset)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                          title="Editar activo"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      </div>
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

      {tradeModalInitial && (
        <TradeModal
          isOpen={Boolean(tradeModalInitial)}
          initialTrade={tradeModalInitial}
          accounts={accounts}
          assets={assets}
          onClose={() => setTradeModalInitial(null)}
          onSaved={() => {
            setTradeModalInitial(null);
            loadData();
          }}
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

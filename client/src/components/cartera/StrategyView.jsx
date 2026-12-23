import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Loader2,
  Target,
  Layers,
  Wallet,
  AlertTriangle,
  Plus,
  Edit3,
  Trash2,
  Check,
  ChevronDown,
  ChevronRight,
  PieChart,
  BarChart3,
  Info,
  ArrowDownLeft,
  Tags,
  Calculator
} from 'lucide-react';
import {
  SegmentedControl,
  WarningBox,
  ErrorBox,
  primaryButtonClass,
  secondaryButtonClass
} from '../common/ui';
import { formatMoney, formatPct } from '../../utils/format';
import {
  fetchCarteraStrategyOverview,
  fetchCarteraPortfolio,
  fetchCarteraCategories,
  fetchCarteraAssets,
  initCarteraStrategyTemplate,
  activateCarteraStrategyProfile,
  deleteCarteraStrategyProfile,
  deleteCarteraCashReservation
} from '../../services/api';
import CategoriesModal from './modals/CategoriesModal';
import StrategyProfileModal from './modals/StrategyProfileModal';
import CashReservationModal from './modals/CashReservationModal';
import PlaybookModal from './modals/PlaybookModal';
import SnapshotExportModal from './modals/SnapshotExportModal';
import ProfileAssetsModal from './modals/ProfileAssetsModal';
import ProfileTransitionModal from './modals/ProfileTransitionModal';
import { roadmapStatusMeta, riskLevelMeta } from './labels';

const STATUS_META = {
  SIN_IMPLEMENTAR: { label: 'Sin implementar', cls: 'bg-slate-800 text-slate-300 border-slate-700' },
  EN_CONSTRUCCION: { label: 'En construcción', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  EN_PISO: { label: 'En Piso', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  EN_RANGO_IDEAL: { label: 'En rango ideal', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  EN_TECHO: { label: 'En Techo', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  SOBREPONDERADO: { label: 'Sobreponderado', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  TEMPORAL: { label: 'Temporal', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  CERRADO: { label: 'Cerrado', cls: 'bg-slate-800 text-slate-400 border-slate-700' },
  DESCARTADO: { label: 'Descartado', cls: 'bg-slate-800 text-slate-500 border-slate-700' },
  INFORMATIVO: { label: 'Informativo', cls: 'bg-slate-800/80 text-slate-300 border-slate-700/70' }
};

function StatusBadge({ status }) {
  const meta = STATUS_META[status] || { label: status || '—', cls: 'bg-slate-800 text-slate-300 border-slate-700' };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${meta.cls}`}>
      {meta.label}
    </span>
  );
}

function BandBar({ actualPct, minPct, maxPct }) {
  const maxScale = Math.max(100, (maxPct || 0) + 10, (actualPct || 0) + 5);
  const clamp = (v) => Math.max(0, Math.min(100, (v / maxScale) * 100));
  const minLeft = clamp(minPct || 0);
  const maxLeft = clamp(maxPct || 0);
  const actLeft = clamp(actualPct || 0);
  return (
    <div className="relative h-2 w-28 sm:w-36 bg-slate-800 rounded-full overflow-hidden">
      {(maxPct || 0) > 0 && (
        <div
          className="absolute top-0 bottom-0 bg-emerald-500/25 border-x border-emerald-400/50"
          style={{ left: `${minLeft}%`, width: `${Math.max(1.5, maxLeft - minLeft)}%` }}
        />
      )}
      <div
        className="absolute top-0 bottom-0 w-1.5 -ml-[3px] rounded-full bg-white shadow"
        style={{ left: `${actLeft}%` }}
      />
    </div>
  );
}

export default function StrategyView({ reloadToken = 0, onActiveProfileChanged = null }) {
  const [base, setBase] = useState('USD');
  const [rateType, setRateType] = useState('ccl');
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('core_satellite');
  const [excludeTactical, setExcludeTactical] = useState(false);
  const [includeDiscarded, setIncludeDiscarded] = useState(false);

  const [data, setData] = useState(null);
  const [capitalOrigin, setCapitalOrigin] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [actionWarnings, setActionWarnings] = useState([]);
  const [categories, setCategories] = useState([]);
  const [assets, setAssets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [expandedBlocks, setExpandedBlocks] = useState({});
  const [expandedRiskLevels, setExpandedRiskLevels] = useState({});
  const [cashExpanded, setCashExpanded] = useState(true);
  const [initLoading, setInitLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [deletingProfile, setDeletingProfile] = useState(false);
  const [configMenuOpen, setConfigMenuOpen] = useState(false);
  const configMenuRef = useRef(null);

  const [categoriesModalTab, setCategoriesModalTab] = useState('blocks');
  const [showCategoriesModal, setShowCategoriesModal] = useState(false);
  const [profileModalState, setProfileModalState] = useState(null); // null | { profile, createMode? }
  const [reservationModalState, setReservationModalState] = useState(null); // null | { reservation }
  const [showPlaybookModal, setShowPlaybookModal] = useState(false);
  const [showSnapshotModal, setShowSnapshotModal] = useState(false);
  const [showAssetsModal, setShowAssetsModal] = useState(false);
  const [showTransitionModal, setShowTransitionModal] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, portRes, assetRes] = await Promise.all([
        fetchCarteraStrategyOverview({
          base,
          rate_type: rateType,
          profile_id: selectedProfileId || undefined,
          template_id: selectedTemplateId,
          exclude_tactical: excludeTactical,
          include_discarded: includeDiscarded
        }),
        fetchCarteraPortfolio({ base, rate_type: rateType }),
        fetchCarteraAssets()
      ]);

      let resolvedProfId = selectedProfileId ? Number(selectedProfileId) : null;
      if (ovRes.success) {
        setData(ovRes.data);
        setWarnings(ovRes.warnings || []);
        if (!ovRes.data?.is_virtual_template && ovRes.data?.profile?.id > 0) {
          resolvedProfId = ovRes.data.profile.id;
        }
      } else {
        setError(ovRes.error || 'Error al cargar la estrategia.');
      }

      const catRes = await fetchCarteraCategories(resolvedProfId);
      if (catRes.success) setCategories(catRes.data || []);
      if (portRes?.success) {
        setCapitalOrigin(portRes.data?.summary?.capital_origin || null);
      }
      if (assetRes.success) setAssets(assetRes.data || []);
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [base, rateType, selectedProfileId, selectedTemplateId, excludeTactical, includeDiscarded]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadToken]);

  useEffect(() => {
    if (!configMenuOpen) return undefined;
    const handleClickOutside = (e) => {
      if (configMenuRef.current && !configMenuRef.current.contains(e.target)) {
        setConfigMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setConfigMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [configMenuOpen]);

  const handleInitTemplate = async (tplId = selectedTemplateId) => {
    setInitLoading(true);
    setError(null);
    try {
      const res = await initCarteraStrategyTemplate(tplId);
      if (res.success) {
        setSelectedProfileId('');
        await loadData();
      } else {
        setError(res.error || 'No se pudo adoptar la plantilla de estrategia.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setInitLoading(false);
    }
  };

  const handleActivateProfile = async (profileId) => {
    setActivating(true);
    setError(null);
    setActionWarnings([]);
    try {
      const res = await activateCarteraStrategyProfile(profileId);
      if (res.success) {
        if (Array.isArray(res.warnings) && res.warnings.length > 0) {
          setActionWarnings(res.warnings);
        }
        onActiveProfileChanged?.();
        await loadData();
      } else {
        setError(res.error || 'No se pudo activar el perfil.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setActivating(false);
    }
  };

  const handleDeleteProfile = async (targetProfile) => {
    if (!targetProfile || targetProfile.id <= 0) return;
    const isAct = Boolean(targetProfile.is_active);
    const msg = isAct
      ? `¿Eliminar tu perfil ACTIVO «${targetProfile.name}» junto con sus bloques, bandas y Playbook? Si tenés otro perfil, pasará a ser el activo automáticamente.`
      : `¿Eliminar el borrador «${targetProfile.name}» junto con sus bloques, pesos modelo y Playbook? Tu perfil activo no se verá afectado.`;
    if (!window.confirm(msg)) return;

    setDeletingProfile(true);
    setError(null);
    setActionWarnings([]);
    setConfigMenuOpen(false);
    try {
      const res = await deleteCarteraStrategyProfile(targetProfile.id);
      if (res.success) {
        setSelectedProfileId('');
        if (isAct) onActiveProfileChanged?.();
        await loadData();
      } else {
        setError(res.error || 'No se pudo eliminar el perfil.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setDeletingProfile(false);
    }
  };

  const handleDeleteReservation = async (r) => {
    if (!window.confirm(`¿Eliminar la reserva de ${formatMoney(r.amount, r.currency)} en ${r.account_name}?`)) return;
    try {
      const res = await deleteCarteraCashReservation(r.id);
      if (res.success) {
        await loadData();
      } else {
        setError(res.error || 'No se pudo eliminar la reserva.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    }
  };

  const toggleBlock = (id) => {
    setExpandedBlocks((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isVirtualTemplate = Boolean(data?.is_virtual_template);
  const templates = data?.templates || [];
  const roles = data?.roles || [];
  const profile = data?.profile || null;
  const profiles = data?.profiles || [];
  const overview = data?.overview || null;
  const totals = overview?.totals || null;
  const roleSummary = overview?.role_summary || [];
  const blocks = overview?.blocks || [];
  const unclassified = overview?.unclassified || null;
  const cashRow = overview?.cash_row || null;
  const singleAssetConc = overview?.concentrations?.single_asset || null;
  const sectorConc = overview?.concentrations?.sectors || null;
  const riskConc = overview?.concentrations?.risk || null;
  const playbook = data?.playbook || { principles: '', rules: [], roadmap: [] };

  const viewedProfileId = !isVirtualTemplate && profile?.id > 0 ? profile.id : null;
  const isComparingInactive = Boolean(!isVirtualTemplate && profile && !profile.is_active);
  const alertsCount =
    (singleAssetConc?.alerts?.length || 0)
    + (riskConc?.alerts?.length || 0)
    + (cashRow?.reservations?.filter((r) => r.exceeds_balance).length || 0);
  const combinedWarnings = [...actionWarnings, ...warnings];

  return (
    <div className="space-y-5">
      {/* Compact 2-Row Controls Bar */}
      <div className="space-y-2.5">
        {/* Row 1: Profile Identity & Primary Actions | Base & FX Rate */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {profiles.length > 0 && (
              <>
                <select
                  value={profile?.id ? String(profile.id) : ''}
                  onChange={(e) => {
                    setActionWarnings([]);
                    setSelectedProfileId(e.target.value);
                  }}
                  className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  title="Perfil de estrategia a visualizar o editar"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.is_active ? `★ ${p.name} (Activo)` : `Borrador: ${p.name}`}
                    </option>
                  ))}
                </select>

                {!isVirtualTemplate && profile && (
                  profile.is_active ? (
                    <span
                      className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                      title="Este perfil rige Posiciones, Catálogo y Watchlists"
                    >
                      ★ Activo
                    </span>
                  ) : (
                    <span
                      className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      title="Borrador aislado: no modifica tu perfil activo real"
                    >
                      Borrador
                    </span>
                  )
                )}

                {isComparingInactive && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleActivateProfile(profile.id)}
                      disabled={activating || deletingProfile}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition disabled:opacity-50"
                      title="Activar este perfil como estrategia principal"
                    >
                      {activating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      Activar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProfile(profile)}
                      disabled={deletingProfile || activating}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 transition disabled:opacity-50"
                      title="Eliminar este perfil borrador"
                    >
                      {deletingProfile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    </button>
                  </>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => setProfileModalState({ profile: null, createMode: 'template' })}
              className={secondaryButtonClass}
              title="Crear perfil desde plantilla, clonar uno existente o empezar en blanco"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo perfil
            </button>
          </div>

          <div className="flex items-center gap-2">
            <SegmentedControl
              value={base}
              onChange={setBase}
              options={[
                { value: 'USD', label: 'USD' },
                { value: 'ARS', label: 'ARS' }
              ]}
            />
            <SegmentedControl
              value={rateType}
              onChange={setRateType}
              options={[
                { value: 'ccl', label: 'CCL' },
                { value: 'cripto', label: 'Cripto' }
              ]}
            />
          </div>
        </div>

        {/* Row 2: Grouped Config Menu + Key Tools | View Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative" ref={configMenuRef}>
              <button
                type="button"
                onClick={() => setConfigMenuOpen((v) => !v)}
                className={secondaryButtonClass}
                aria-expanded={configMenuOpen}
              >
                <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                Configurar perfil
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {configMenuOpen && (
                <div className="absolute left-0 mt-1.5 w-60 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl py-1.5 z-30 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setConfigMenuOpen(false);
                      setCategoriesModalTab('blocks');
                      setShowCategoriesModal(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2.5 transition"
                  >
                    <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Bloques y Roles</span>
                  </button>

                  {profile && !isVirtualTemplate && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setConfigMenuOpen(false);
                          setProfileModalState({ profile });
                        }}
                        className="w-full px-3.5 py-2 text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2.5 transition"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Editar bandas y topes</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setConfigMenuOpen(false);
                          setShowAssetsModal(true);
                        }}
                        className="w-full px-3.5 py-2 text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2.5 transition"
                      >
                        <Tags className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>Activos y Cartera Modelo</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setConfigMenuOpen(false);
                      setShowPlaybookModal(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2.5 transition"
                  >
                    <Target className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span>Playbook y Hoja de Ruta</span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    type="button"
                    onClick={() => {
                      setConfigMenuOpen(false);
                      setReservationModalState({ reservation: null });
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2.5 transition"
                  >
                    <Wallet className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Reservar Cash</span>
                  </button>

                  {profile && !isVirtualTemplate && (
                    <>
                      <div className="my-1 border-t border-slate-800" />
                      <button
                        type="button"
                        onClick={() => handleDeleteProfile(profile)}
                        disabled={deletingProfile}
                        className="w-full px-3.5 py-2 text-left text-rose-400 hover:bg-rose-500/10 flex items-center gap-2.5 transition disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Eliminar «{profile.name}»</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {profile && !isVirtualTemplate && (
              <button
                type="button"
                onClick={() => setShowTransitionModal(true)}
                className={secondaryButtonClass}
                title="Simular compras y ventas necesarias desde tu cartera real hacia este perfil"
              >
                <Calculator className="w-3.5 h-3.5 text-sky-400" />
                Simular transición
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowSnapshotModal(true)}
              className={secondaryButtonClass}
              title="Exportar Snapshot Markdown (Cartera Real o Estrategia Modelo)"
            >
              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-400" />
              Exportar .md
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800">
              <input
                type="checkbox"
                checked={excludeTactical}
                onChange={(e) => setExcludeTactical(e.target.checked)}
                className="rounded border-slate-700 bg-slate-800 text-indigo-500 focus:ring-indigo-500/50"
              />
              <span>Sin tácticos</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800">
              <input
                type="checkbox"
                checked={includeDiscarded}
                onChange={(e) => setIncludeDiscarded(e.target.checked)}
                className="rounded border-slate-700 bg-slate-800 text-slate-400"
              />
              <span>Descartados</span>
              {(totals?.discarded_hidden_count || 0) > 0 && !includeDiscarded && (
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-800 text-slate-400">
                  {totals.discarded_hidden_count}
                </span>
              )}
            </label>
          </div>
        </div>
      </div>

      {error && <ErrorBox message={error} />}
      <WarningBox items={combinedWarnings} />

      {loading && !data ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl flex items-center justify-center py-16">
          <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
        </div>
      ) : (
        <>
          {isVirtualTemplate && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Target className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-amber-200">
                    Plantilla de referencia (no guardada)
                  </div>
                  <p className="text-xs text-amber-100/80">
                    Estás previsualizando una estrategia en memoria sin modificar tu base de datos. Elegí la plantilla que mejor se adapte a tu perfil y hacé clic en <strong>Adoptar y Personalizar</strong> para guardarla.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  value={selectedTemplateId}
                  onChange={(e) => {
                    setSelectedTemplateId(e.target.value);
                    setSelectedProfileId('');
                  }}
                  className="bg-slate-950 border border-amber-500/40 rounded-xl px-3 py-1.5 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-amber-400/50"
                  title="Previsualizar otra plantilla de referencia"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleInitTemplate(selectedTemplateId)}
                  disabled={initLoading}
                  className={primaryButtonClass}
                >
                  {initLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Adoptar y Personalizar
                </button>
              </div>
            </div>
          )}

          {isComparingInactive && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Info className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  Editando borrador <strong>{profile.name}</strong> (aislado de tu perfil activo).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProfileId('')}
                className="text-amber-300 hover:text-white underline shrink-0"
              >
                Volver al activo
              </button>
            </div>
          )}

          {/* KPI Strip */}
          {totals && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Base 100% Estratégica</span>
                  <PieChart className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-2xl font-bold font-mono text-white mt-1">
                  {formatMoney(totals.denominator_base, base)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {totals.exclude_tactical && totals.tactical_excluded_base > 0
                    ? `Sin tácticos (-${formatMoney(totals.tactical_excluded_base, base)})`
                    : 'Cartera propia (terceros excluidos)'}
                </div>
                {capitalOrigin && capitalOrigin.own_capital_pct !== null && (
                  <div
                    className="mt-2.5 pt-2 border-t border-slate-800/80 space-y-1"
                    title={`Capital propio: ${formatMoney(capitalOrigin.own_capital_base, base)} · Ganancias: ${formatMoney(capitalOrigin.gain_capital_base, base)}${capitalOrigin.is_estimated ? ' (estimado)' : ''}`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-sky-300 font-medium">
                        Propio {capitalOrigin.own_capital_pct.toFixed(0)}%
                        {capitalOrigin.is_estimated ? ' (est.)' : ''}
                      </span>
                      <span className="text-emerald-400 font-medium">
                        Ganancias {capitalOrigin.gain_capital_pct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden flex">
                      <div
                        className="h-full bg-sky-500 transition-all"
                        style={{ width: `${Math.max(0, Math.min(100, capitalOrigin.own_capital_pct))}%` }}
                      />
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${Math.max(0, Math.min(100, capitalOrigin.gain_capital_pct))}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Banda Plan ({profile?.name})</span>
                  <Target className="w-4 h-4 text-sky-400" />
                </div>
                <div className="text-2xl font-bold font-mono text-slate-100 mt-1">
                  {totals.sum_target_pct?.toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Rango {totals.sum_min_pct?.toFixed(1)}% – {totals.sum_max_pct?.toFixed(1)}% · Margen ±{totals.band_margin_pct}%
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Efectivo / Liquidez</span>
                  <Wallet className="w-4 h-4 text-amber-400" />
                </div>
                <div className="text-2xl font-bold font-mono text-slate-100 mt-1">
                  {formatMoney(cashRow?.total_cash_base, base)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Libre {formatMoney(cashRow?.free_cash_base, base)} · Reservado {formatMoney(cashRow?.reserved_cash_base, base)}
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Alertas de Concentración</span>
                  <AlertTriangle className={`w-4 h-4 ${alertsCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`} />
                </div>
                <div className={`text-2xl font-bold font-mono mt-1 ${alertsCount > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
                  {alertsCount}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Topes: {singleAssetConc?.max_block_pct ?? '—'}% bloque / {singleAssetConc?.max_portfolio_pct ?? '—'}% total
                </div>
              </div>
            </div>
          )}

          {/* Dynamic Role Summary Strip */}
          {roleSummary.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Distribución por Rol Estratégico
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCategoriesModalTab('roles');
                    setShowCategoriesModal(true);
                  }}
                  className="text-[11px] text-sky-400 hover:text-sky-300 transition"
                >
                  Gestionar roles
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {roleSummary.map((rs) => (
                  <div
                    key={rs.slug}
                    className="rounded-xl bg-slate-950/60 border border-slate-800/80 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: rs.color || '#3b82f6' }}
                        />
                        <span className="text-xs font-semibold text-slate-200 truncate">{rs.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        {formatMoney(rs.value_base, base)} · {rs.blocks_count} {rs.blocks_count === 1 ? 'bloque' : 'bloques'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-mono font-bold text-white">
                        {rs.actual_pct != null ? `${rs.actual_pct.toFixed(1)}%` : '—'}
                      </div>
                      {rs.max_pct > 0 && (
                        <div className="text-[10px] font-mono text-slate-400">
                          Obj {rs.target_pct?.toFixed(1)}%
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Master Core-Satellite Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-800/40 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Tabla Maestra Core-Satellite</h3>
                <span className="text-xs text-slate-400">
                  (Nivel 1 · margen simétrico ±{totals?.band_margin_pct ?? 0.5}%)
                </span>
              </div>
              {data?.rate && (
                <span className="text-xs font-mono text-slate-400">
                  {data.rate_type.toUpperCase()} {formatMoney(data.rate.ars_per_usd, 'ARS')}
                </span>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="text-xs uppercase bg-slate-800/30 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Bloque</th>
                    <th className="px-4 py-3 font-semibold text-right">Valor ({base})</th>
                    <th className="px-4 py-3 font-semibold text-right">% Actual</th>
                    <th className="px-4 py-3 font-semibold text-right">Banda (Mín–Máx)</th>
                    <th className="px-4 py-3 font-semibold">Posición en Banda</th>
                    <th className="px-4 py-3 font-semibold">Estado</th>
                    <th className="px-4 py-3 font-semibold text-right">Δ Objetivo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {blocks.map((b) => {
                    const isOpen = Boolean(expandedBlocks[b.id]);
                    const hasDetail = b.assets.length > 0 || b.sub_blocks.length > 0;
                    return (
                      <React.Fragment key={b.id}>
                        <tr
                          onClick={() => hasDetail && toggleBlock(b.id)}
                          className={`${hasDetail ? 'cursor-pointer hover:bg-slate-800/40' : ''} transition`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              {hasDetail ? (
                                isOpen ? (
                                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                                )
                              ) : (
                                <span className="w-4 shrink-0" />
                              )}
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: b.color || '#6366f1' }}
                              />
                              <span className="font-semibold text-white">{b.name}</span>
                              <span className="text-[11px] text-slate-500">
                                ({b.assets.length})
                              </span>
                              {b.reserved_cash_base > 0 && (
                                <span
                                  className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono"
                                  title="Cash reservado virtualmente para este bloque (no altera el % invertido real)"
                                >
                                  + {formatMoney(b.reserved_cash_base, base)} reservado
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-white whitespace-nowrap">
                            {formatMoney(b.value_base, base)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-slate-100 whitespace-nowrap">
                            {b.actual_pct !== null ? formatPct(b.actual_pct, { signed: false }) : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                            {b.max_pct > 0 ? `${b.min_pct}% – ${b.max_pct}%` : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <BandBar actualPct={b.actual_pct} minPct={b.min_pct} maxPct={b.max_pct} />
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={b.status} />
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs whitespace-nowrap">
                            {b.delta_to_target_base !== null && b.target_pct > 0 ? (
                              <span className={b.delta_to_target_base >= 0 ? 'text-sky-300' : 'text-rose-300'}>
                                {b.delta_to_target_base >= 0 ? '+' : ''}
                                {formatMoney(b.delta_to_target_base, base)}
                              </span>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                        </tr>

                        {/* Expanded detail: Sub-distribution base 100% + Assets */}
                        {isOpen && (
                          <tr className="bg-slate-950/60">
                            <td colSpan={7} className="px-6 py-4 space-y-4">
                              {b.sub_blocks.length > 0 && (
                                <div className="space-y-2">
                                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                    Sub-distribución interna de {b.name} (base 100% del bloque)
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                    {b.sub_blocks.map((sb) => (
                                      <div
                                        key={sb.id}
                                        className="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-1.5"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <span
                                              className="w-2 h-2 rounded-full shrink-0"
                                              style={{ backgroundColor: sb.color }}
                                            />
                                            <span className="text-xs font-semibold text-white truncate">{sb.name}</span>
                                          </div>
                                          <StatusBadge status={sb.status} />
                                        </div>
                                        <div className="flex items-center justify-between text-xs font-mono">
                                          <span className="text-slate-200 font-bold">
                                            {formatPct(sb.internal_pct, { signed: false })}
                                          </span>
                                          <span className="text-slate-400">
                                            Obj {sb.min_pct}–{sb.max_pct}%
                                          </span>
                                          <span className="text-slate-300">
                                            {formatMoney(sb.value_base, base)}
                                          </span>
                                        </div>
                                        {sb.assets.length > 0 && (
                                          <div className="text-[11px] text-slate-400 truncate">
                                            {sb.assets.map((a) => a.ticker).join(' · ')}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {b.assets.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                    Activos en {b.name}
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    {b.assets.map((a) => (
                                      <div
                                        key={a.asset_id}
                                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs"
                                      >
                                        <span className="font-mono font-bold text-white">{a.ticker}</span>
                                        {a.sub_block_name && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                                            {a.sub_block_name}
                                          </span>
                                        )}
                                        <span className="font-mono text-slate-300">{formatMoney(a.value_base, base)}</span>
                                        <span className="font-mono text-emerald-400">
                                          {formatPct(a.weight_total_pct, { signed: false })}
                                        </span>
                                        {a.reserved_cash_base > 0 && (
                                          <span className="font-mono text-[10px] text-amber-300">
                                            (+{formatMoney(a.reserved_cash_base, base)} res.)
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}

                  {/* Amber row: Unclassified own holdings */}
                  {unclassified && (
                    <tr className="bg-amber-500/10 border-t border-amber-500/30">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 text-amber-300">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span className="font-semibold">Sin clasificar</span>
                          <span className="text-xs text-amber-200/80">
                            ({unclassified.assets.map((a) => a.ticker).join(', ')})
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-amber-200 whitespace-nowrap">
                        {formatMoney(unclassified.value_base, base)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-amber-300 whitespace-nowrap">
                        {unclassified.actual_pct !== null ? formatPct(unclassified.actual_pct, { signed: false }) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-amber-300/70">Asignar bloque</td>
                      <td className="px-4 py-3" />
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          Sin bloque
                        </span>
                      </td>
                      <td className="px-4 py-3" />
                    </tr>
                  )}

                  {/* Separate Cash / Liquidity Row */}
                  {cashRow && (
                    <>
                      <tr
                        onClick={() => setCashExpanded((v) => !v)}
                        className="bg-slate-800/40 border-t-2 border-slate-700 cursor-pointer hover:bg-slate-800/60 transition"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 text-amber-300">
                            {cashExpanded ? (
                              <ChevronDown className="w-4 h-4 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 shrink-0" />
                            )}
                            <Wallet className="w-4 h-4 shrink-0" />
                            <span className="font-bold">Efectivo / Liquidez</span>
                            <span className="text-xs text-slate-400 font-normal">
                              (Libre {formatMoney(cashRow.free_cash_base, base)} · Reservado {formatMoney(cashRow.reserved_cash_base, base)})
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-amber-200 whitespace-nowrap">
                          {formatMoney(cashRow.total_cash_base, base)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-amber-300 whitespace-nowrap">
                          {cashRow.actual_pct !== null ? formatPct(cashRow.actual_pct, { signed: false }) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                          {cashRow.max_pct > 0 ? `${cashRow.min_pct}% – ${cashRow.max_pct}%` : 'Informativo'}
                        </td>
                        <td className="px-4 py-3">
                          {cashRow.max_pct > 0 && (
                            <BandBar actualPct={cashRow.actual_pct} minPct={cashRow.min_pct} maxPct={cashRow.max_pct} />
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={cashRow.status} />
                        </td>
                        <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setReservationModalState({ reservation: null })}
                            className="text-xs text-amber-300 hover:text-amber-200 underline"
                          >
                            + Reservar
                          </button>
                        </td>
                      </tr>

                      {cashExpanded && (
                        <tr className="bg-slate-950/60">
                          <td colSpan={7} className="px-6 py-4">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                              {/* Sub-row 1: Cash Libre by broker */}
                              <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-semibold text-slate-200">Cash Libre por Broker</span>
                                  <span className="font-mono text-emerald-300 font-semibold">
                                    {formatMoney(cashRow.free_cash_base, base)}
                                  </span>
                                </div>
                                {cashRow.by_account.length === 0 ? (
                                  <p className="text-xs text-slate-500">Sin cuentas de broker activas.</p>
                                ) : (
                                  <div className="divide-y divide-slate-800/70 text-xs">
                                    {cashRow.by_account.map((acc) => (
                                      <div key={acc.account_id} className="py-1.5 flex items-center justify-between gap-2">
                                        <div>
                                          <span className="font-medium text-white">{acc.account_name}</span>
                                          <div className="text-[11px] font-mono text-slate-500">
                                            {[
                                              acc.USD ? formatMoney(acc.USD, 'USD') : null,
                                              acc.USDT ? formatMoney(acc.USDT, 'USDT') : null,
                                              acc.ARS ? formatMoney(acc.ARS, 'ARS') : null
                                            ]
                                              .filter(Boolean)
                                              .join(' · ') || 'Sin saldo'}
                                          </div>
                                        </div>
                                        <div className="text-right font-mono">
                                          <div className={acc.free_base < 0 ? 'text-amber-300 font-semibold' : 'text-slate-200'}>
                                            Libre {formatMoney(acc.free_base, base)}
                                          </div>
                                          {acc.reserved_base > 0 && (
                                            <div className="text-[11px] text-amber-400/80">
                                              Res. {formatMoney(acc.reserved_base, base)}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {/* Sub-row 2: Cash Reservado */}
                              <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-semibold text-slate-200">Cash Reservado (virtual)</span>
                                  <span className="font-mono text-amber-300 font-semibold">
                                    {formatMoney(cashRow.reserved_cash_base, base)}
                                  </span>
                                </div>
                                {cashRow.reservations.length === 0 ? (
                                  <p className="text-xs text-slate-500">
                                    No tenés reservas activas. Usá «+ Reservar» para asignar efectivo a un activo o bloque futuro.
                                  </p>
                                ) : (
                                  <div className="divide-y divide-slate-800/70 text-xs">
                                    {cashRow.reservations.map((r) => (
                                      <div key={r.id} className="py-2 flex items-start justify-between gap-2">
                                        <div className="space-y-0.5 min-w-0">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-mono font-bold text-amber-200">
                                              {formatMoney(r.amount, r.currency)}
                                            </span>
                                            <span className="text-slate-400">en {r.account_name}</span>
                                            {(r.target_asset_ticker || r.target_category_name) && (
                                              <span className="text-emerald-300">
                                                → {[r.target_asset_ticker, r.target_category_name].filter(Boolean).join(' · ')}
                                              </span>
                                            )}
                                          </div>
                                          {r.note && <div className="text-[11px] text-slate-400">{r.note}</div>}
                                          {r.exceeds_balance && (
                                            <div className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                                              <AlertTriangle className="w-3 h-3" />
                                              Supera saldo real ({formatMoney(r.account_balance, r.currency)})
                                            </div>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => setReservationModalState({ reservation: r })}
                                            className="p-1 text-slate-400 hover:text-white rounded"
                                            title="Editar reserva"
                                          >
                                            <Edit3 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteReservation(r)}
                                            className="p-1 text-slate-400 hover:text-rose-400 rounded"
                                            title="Eliminar reserva"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Transverse Concentrations: Double Single-Asset Cap + Double Sector Exposure */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* 1. Single-asset double cap */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-800/40 border-b border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <h3 className="text-sm font-bold text-white">Tope por Activo Individual</h3>
                </div>
                <span className="text-[11px] text-slate-400">
                  Acciones/CEDEARs (ETFs exentos)
                </span>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 border border-slate-700/70">
                    Tope en bloque: <strong className="font-mono text-white">{singleAssetConc?.max_block_pct ?? 'Sin tope'}%</strong>
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 border border-slate-700/70">
                    Tope en cartera total: <strong className="font-mono text-white">{singleAssetConc?.max_portfolio_pct ?? 'Sin tope'}%</strong>
                  </span>
                </div>

                {(singleAssetConc?.top_assets?.length || 0) === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No tenés acciones individuales o CEDEARs abiertos.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-300">
                      <thead className="text-[11px] uppercase text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-2 pr-2">Activo</th>
                          <th className="py-2 px-2">Bloque</th>
                          <th className="py-2 px-2 text-right">% Bloque</th>
                          <th className="py-2 px-2 text-right">% Cartera</th>
                          <th className="py-2 pl-2 text-right">Alerta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {singleAssetConc.top_assets.slice(0, 10).map((a) => (
                          <tr key={a.asset_id}>
                            <td className="py-2 pr-2 font-mono font-bold text-white">{a.ticker}</td>
                            <td className="py-2 px-2 text-slate-400 truncate max-w-[120px]">{a.block_name}</td>
                            <td className={`py-2 px-2 text-right font-mono ${a.exceeds_block_cap ? 'text-rose-400 font-bold' : 'text-slate-300'}`}>
                              {formatPct(a.weight_block_pct, { signed: false })}
                            </td>
                            <td className={`py-2 px-2 text-right font-mono ${a.exceeds_portfolio_cap ? 'text-rose-400 font-bold' : 'text-slate-300'}`}>
                              {formatPct(a.weight_portfolio_pct, { signed: false })}
                            </td>
                            <td className="py-2 pl-2 text-right">
                              {a.exceeds_block_cap || a.exceeds_portfolio_cap ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-semibold">
                                  {a.exceeds_block_cap && a.exceeds_portfolio_cap
                                    ? 'Bloque + Total'
                                    : a.exceeds_block_cap
                                      ? 'Tope Bloque'
                                      : 'Tope Total'}
                                </span>
                              ) : (
                                <span className="text-emerald-400 text-[11px]">OK</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* 2. Double sector exposure */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-800/40 border-b border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-bold text-white">Exposición Sectorial (Directa + ETFs)</h3>
                </div>
                <span className="text-[11px] text-slate-400">Look-through estimado</span>
              </div>
              <div className="p-4 space-y-3">
                {(sectorConc?.rows?.length || 0) === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Sin exposición sectorial calculada todavía.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-300">
                      <thead className="text-[11px] uppercase text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-2 pr-2">Sector</th>
                          <th className="py-2 px-2 text-right">Directa (Acciones)</th>
                          <th className="py-2 px-2 text-right">Look-through ETFs</th>
                          <th className="py-2 pl-2 text-right">Real Estimada</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {sectorConc.rows.slice(0, 10).map((s) => (
                          <tr key={s.sector}>
                            <td className="py-2 pr-2 font-medium text-white">{s.sector}</td>
                            <td className="py-2 px-2 text-right font-mono text-slate-300">
                              {formatPct(s.direct_pct, { signed: false })}
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-sky-300">
                              {formatPct(s.etf_lookthrough_pct, { signed: false })}
                            </td>
                            <td className="py-2 pl-2 text-right font-mono font-bold text-white">
                              {formatPct(s.estimated_total_pct, { signed: false })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {(sectorConc?.etfs_missing_lookthrough?.length || 0) > 0 && (
                  <div className="rounded-xl bg-slate-800/60 border border-slate-700/70 p-2.5 text-[11px] text-slate-400 flex items-start gap-2">
                    <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                    <span>
                      ETFs sin look-through sectorial cargado:{' '}
                      <strong className="text-slate-200">
                        {sectorConc.etfs_missing_lookthrough.map((e) => `${e.ticker} (${e.weight_portfolio_pct}%)`).join(', ')}
                      </strong>
                      . Podés cargar sus % sectoriales desde Catálogo → Editar activo.
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Transverse Risk Exposure Card (Plan 02b) */}
          {riskConc && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-800/40 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PieChart className="w-4 h-4 text-amber-400" />
                  <h3 className="text-sm font-bold text-white">Exposición por Nivel de Riesgo</h3>
                  {(riskConc.alerts?.length || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                      <AlertTriangle className="w-3 h-3" />
                      {riskConc.alerts.length} {riskConc.alerts.length === 1 ? 'alerta' : 'alertas'}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-400">
                  Herencia de bloque + overrides por activo · Cash separado al pie
                </span>
              </div>

              <div className="p-4 space-y-4">
                {/* Stacked horizontal bar (4 levels + unclassified + cash) */}
                {(() => {
                  const segments = [
                    ...(riskConc.rows || []).map((r) => ({
                      key: r.level,
                      label: r.label,
                      pct: r.actual_pct || 0,
                      cls: riskLevelMeta(r.level)?.barClass || 'bg-slate-500'
                    })),
                    ...(riskConc.unclassified?.actual_pct > 0
                      ? [{ key: 'unclassified', label: 'Sin clasificar', pct: riskConc.unclassified.actual_pct, cls: 'bg-slate-600' }]
                      : []),
                    ...(riskConc.cash_row?.actual_pct > 0
                      ? [{ key: 'cash', label: 'Efectivo / Liquidez', pct: riskConc.cash_row.actual_pct, cls: 'bg-slate-400/70' }]
                      : [])
                  ].filter((s) => s.pct > 0);
                  const totalBar = segments.reduce((acc, s) => acc + s.pct, 0) || 100;

                  return (
                    <div className="space-y-1.5">
                      <div className="h-3 w-full rounded-full bg-slate-800 overflow-hidden flex">
                        {segments.map((s) => (
                          <div
                            key={s.key}
                            className={`${s.cls} h-full transition-all`}
                            style={{ width: `${(s.pct / totalBar) * 100}%` }}
                            title={`${s.label}: ${s.pct.toFixed(2)}%`}
                          />
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                        {segments.map((s) => (
                          <span key={s.key} className="inline-flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${s.cls}`} />
                            <span>{s.label}:</span>
                            <strong className="font-mono text-slate-200">{formatPct(s.pct, { signed: false })}</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Combined High + Very High Summary Banner */}
                {riskConc.combined_high && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                      riskConc.combined_high.exceeds_cap
                        ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                        : 'bg-slate-800/40 border-slate-800 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {riskConc.combined_high.exceeds_cap ? (
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      ) : (
                        <Info className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                      <span>
                        <strong>Acumulado Alto + Muy Alto:</strong>{' '}
                        <span className="font-mono font-bold">
                          {formatPct(riskConc.combined_high.actual_pct, { signed: false })}
                        </span>
                        {riskConc.combined_high.value_base != null && (
                          <span className="text-slate-400 font-mono ml-1.5">
                            ({formatMoney(riskConc.combined_high.value_base, base)})
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="font-mono text-xs">
                      {riskConc.combined_high.max_pct != null ? (
                        riskConc.combined_high.exceeds_cap ? (
                          <span className="text-rose-300 font-semibold">
                            Supera tope máx {formatPct(riskConc.combined_high.max_pct, { signed: false })} (+
                            {formatPct((riskConc.combined_high.actual_pct || 0) - riskConc.combined_high.max_pct, { signed: false })})
                          </span>
                        ) : (
                          <span className="text-emerald-300">
                            Tope {formatPct(riskConc.combined_high.max_pct, { signed: false })} · Margen disponible:{' '}
                            <strong>
                              {formatPct(Math.max(0, riskConc.combined_high.max_pct - (riskConc.combined_high.actual_pct || 0)), { signed: false })}
                            </strong>
                          </span>
                        )
                      ) : (
                        <span className="text-slate-500">Sin tope acumulado configurado</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Risk breakdown table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="text-[11px] uppercase text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-2 pr-2">Nivel de Riesgo</th>
                        <th className="py-2 px-2 text-right">Actual %</th>
                        <th className="py-2 px-2 text-right">Tope Máx</th>
                        <th className="py-2 px-2 text-right">Valuación ({base})</th>
                        <th className="py-2 px-2 text-right">Activos</th>
                        <th className="py-2 pl-2 text-right">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {(riskConc.rows || []).map((row) => {
                        const meta = riskLevelMeta(row.level);
                        const isOpen = Boolean(expandedRiskLevels[row.level]);
                        const hasAssets = (row.assets?.length || 0) > 0;
                        return (
                          <React.Fragment key={row.level}>
                            <tr
                              onClick={() => hasAssets && setExpandedRiskLevels((prev) => ({ ...prev, [row.level]: !prev[row.level] }))}
                              className={hasAssets ? 'cursor-pointer hover:bg-slate-800/40 transition' : ''}
                            >
                              <td className="py-2.5 pr-2 font-medium text-white">
                                <div className="flex items-center gap-2">
                                  {hasAssets ? (
                                    isOpen ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                  ) : (
                                    <span className="w-3.5" />
                                  )}
                                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${meta?.dotClass || 'bg-slate-500'}`} />
                                  <span>{row.label}</span>
                                </div>
                              </td>
                              <td className={`py-2.5 px-2 text-right font-mono font-bold ${row.exceeds_cap ? 'text-rose-400' : 'text-white'}`}>
                                {formatPct(row.actual_pct, { signed: false })}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono text-slate-400">
                                {row.max_pct != null ? formatPct(row.max_pct, { signed: false }) : '—'}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono text-slate-300">
                                {formatMoney(row.value_base, base)}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono text-slate-400">
                                {row.assets_count}
                              </td>
                              <td className="py-2.5 pl-2 text-right">
                                {row.exceeds_cap ? (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-semibold">
                                    Supera tope
                                  </span>
                                ) : row.max_pct != null ? (
                                  <span className="text-emerald-400 text-[11px] font-medium">OK</span>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                            </tr>
                            {isOpen && hasAssets && (
                              <tr className="bg-slate-950/60">
                                <td colSpan={6} className="px-4 py-2.5">
                                  <div className="flex flex-wrap gap-1.5">
                                    {row.assets.map((a) => {
                                      const isOv = a.risk_source === 'asset';
                                      return (
                                        <span
                                          key={a.asset_id}
                                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] border ${
                                            isOv
                                              ? (meta?.badgeClass || 'bg-slate-800 text-white border-slate-700')
                                              : 'bg-slate-900 text-slate-300 border-slate-800'
                                          }`}
                                          title={`${a.name} · Bloque: ${a.block_name} · ${isOv ? 'Override propio del activo' : 'Heredado del bloque'}`}
                                        >
                                          <strong className="font-mono">{a.ticker}</strong>
                                          <span className="font-mono opacity-85">{formatPct(a.weight_portfolio_pct, { signed: false })}</span>
                                          {isOv && (
                                            <span className="text-[9px] uppercase tracking-wider px-1 rounded bg-slate-950/50">
                                              override
                                            </span>
                                          )}
                                        </span>
                                      );
                                    })}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}

                      {riskConc.unclassified && riskConc.unclassified.assets_count > 0 && (
                        <>
                          <tr
                            onClick={() => setExpandedRiskLevels((prev) => ({ ...prev, unclassified: !prev.unclassified }))}
                            className="cursor-pointer hover:bg-slate-800/40 transition bg-slate-900/50"
                          >
                            <td className="py-2.5 pr-2 font-medium text-slate-400">
                              <div className="flex items-center gap-2">
                                {expandedRiskLevels.unclassified
                                  ? <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                                  : <ChevronRight className="w-3.5 h-3.5 text-slate-500" />}
                                <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-slate-600" />
                                <span>Sin clasificar</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono text-slate-300">
                              {formatPct(riskConc.unclassified.actual_pct, { signed: false })}
                            </td>
                            <td className="py-2.5 px-2 text-right text-slate-500">—</td>
                            <td className="py-2.5 px-2 text-right font-mono text-slate-400">
                              {formatMoney(riskConc.unclassified.value_base, base)}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono text-slate-400">
                              {riskConc.unclassified.assets_count}
                            </td>
                            <td className="py-2.5 pl-2 text-right">
                              <span className="text-[10px] text-amber-300">Asignar riesgo</span>
                            </td>
                          </tr>
                          {expandedRiskLevels.unclassified && (
                            <tr className="bg-slate-950/60">
                              <td colSpan={6} className="px-4 py-2.5">
                                <div className="flex flex-wrap gap-1.5">
                                  {(riskConc.unclassified.assets || []).map((a) => (
                                    <span
                                      key={a.asset_id}
                                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] bg-slate-900 text-slate-300 border border-slate-800"
                                      title={`${a.name} · Bloque: ${a.block_name}`}
                                    >
                                      <strong className="font-mono">{a.ticker}</strong>
                                      <span className="font-mono text-slate-400">{formatPct(a.weight_portfolio_pct, { signed: false })}</span>
                                    </span>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      )}

                      {/* Separate Cash / Liquidity footer row */}
                      {riskConc.cash_row && (
                        <tr className="bg-slate-800/30 border-t border-slate-700/80">
                          <td className="py-2.5 pr-2 font-medium text-slate-200">
                            <div className="flex items-center gap-2 pl-5">
                              <Wallet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>Efectivo / Liquidez</span>
                              <span className="text-[10px] text-slate-400 font-normal">
                                (Sin riesgo de mercado)
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-200">
                            {formatPct(riskConc.cash_row.actual_pct, { signed: false })}
                          </td>
                          <td className="py-2.5 px-2 text-right text-slate-500">—</td>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-300">
                            {formatMoney(riskConc.cash_row.value_base, base)}
                          </td>
                          <td className="py-2.5 px-2 text-right text-slate-500">—</td>
                          <td className="py-2.5 pl-2 text-right text-[11px] text-slate-400">
                            Separado
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Playbook & Roadmap Panel (C6-E3) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-800/40 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-indigo-400" />
                <h3 className="text-sm font-bold text-white">Playbook, Reglas Operativas y Hoja de Ruta</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPlaybookModal(true)}
                className={secondaryButtonClass}
              >
                <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                Editar Playbook
              </button>
            </div>

            <div className="p-5 space-y-5">
              {!playbook.principles && playbook.rules.length === 0 && playbook.roadmap.length === 0 ? (
                <div className="text-center py-6 space-y-2">
                  <p className="text-xs text-slate-400">
                    Todavía no definiste tus principios rectores, reglas operativas ni hoja de ruta de cartera.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowPlaybookModal(true)}
                    className={secondaryButtonClass}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Crear Playbook estratégico
                  </button>
                </div>
              ) : (
                <>
                  {playbook.principles && (
                    <div className="rounded-xl bg-slate-800/40 border border-slate-800 p-3.5 space-y-1">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Principios Rectores
                      </div>
                      <p className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">
                        {playbook.principles}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Operating Rules */}
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Reglas Operativas ({playbook.rules.length})
                      </div>
                      {playbook.rules.length === 0 ? (
                        <p className="text-xs text-slate-500 italic">Sin reglas cargadas.</p>
                      ) : (
                        <div className="space-y-2">
                          {playbook.rules.map((r) => (
                            <div key={r.id || r.title} className="rounded-xl bg-slate-800/30 border border-slate-800 p-3">
                              <div className="text-xs font-semibold text-white">{r.title}</div>
                              {r.detail && (
                                <p className="text-xs text-slate-400 mt-1 whitespace-pre-line leading-relaxed">
                                  {r.detail}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Roadmap */}
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Hoja de Ruta ({playbook.roadmap.length})
                      </div>
                      {playbook.roadmap.length === 0 ? (
                        <p className="text-xs text-slate-500 italic">Sin hitos cargados.</p>
                      ) : (
                        <div className="space-y-2">
                          {playbook.roadmap.map((m) => {
                            const st = roadmapStatusMeta(m.status);
                            return (
                              <div
                                key={m.id || m.title}
                                className="rounded-xl bg-slate-800/30 border border-slate-800 p-3 flex items-start justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <div className={`text-xs font-semibold ${m.status === 'done' ? 'text-slate-400 line-through' : 'text-white'}`}>
                                    {m.title}
                                  </div>
                                  {m.notes && (
                                    <p className="text-[11px] text-slate-400 mt-0.5">{m.notes}</p>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {m.target_date && (
                                    <span className="text-[11px] font-mono text-slate-400">{m.target_date}</span>
                                  )}
                                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${st.badgeClass}`}>
                                    {st.label}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* Modals */}
      {showCategoriesModal && (
        <CategoriesModal
          initialTab={categoriesModalTab}
          profileId={viewedProfileId}
          profileName={profile?.name || null}
          onClose={() => setShowCategoriesModal(false)}
          onSaved={loadData}
        />
      )}

      {profileModalState && (
        <StrategyProfileModal
          profile={profileModalState.profile}
          categories={categories}
          roles={roles}
          templates={templates}
          profiles={profiles}
          initialCreateMode={profileModalState.createMode || 'template'}
          onClose={() => setProfileModalState(null)}
          onSaved={(savedId, savedWarnings = []) => {
            if (Array.isArray(savedWarnings) && savedWarnings.length > 0) {
              setActionWarnings(savedWarnings);
            }
            if (savedId) setSelectedProfileId(String(savedId));
            else setSelectedProfileId('');
            loadData();
          }}
        />
      )}

      {reservationModalState && (
        <CashReservationModal
          reservation={reservationModalState.reservation}
          accounts={cashRow?.by_account || []}
          categories={categories}
          assets={assets}
          onClose={() => setReservationModalState(null)}
          onSaved={loadData}
        />
      )}

      {showPlaybookModal && (
        <PlaybookModal
          playbook={playbook}
          profileId={viewedProfileId}
          profileName={profile?.name || null}
          onClose={() => setShowPlaybookModal(false)}
          onSaved={loadData}
        />
      )}

      {showSnapshotModal && (
        <SnapshotExportModal
          base={base}
          rateType={rateType}
          profileId={viewedProfileId}
          profileName={profile?.name || null}
          excludeTactical={excludeTactical}
          includeDiscarded={includeDiscarded}
          onClose={() => setShowSnapshotModal(false)}
        />
      )}

      {showAssetsModal && viewedProfileId && (
        <ProfileAssetsModal
          profileId={viewedProfileId}
          profileName={profile?.name || ''}
          isActive={Boolean(profile?.is_active)}
          profiles={profiles}
          base={base}
          rateType={rateType}
          onClose={() => setShowAssetsModal(false)}
          onSaved={loadData}
        />
      )}

      {showTransitionModal && viewedProfileId && (
        <ProfileTransitionModal
          profileId={viewedProfileId}
          profileName={profile?.name || ''}
          base={base}
          rateType={rateType}
          excludeTactical={excludeTactical}
          includeDiscarded={includeDiscarded}
          onClose={() => setShowTransitionModal(false)}
        />
      )}
    </div>
  );
}

import React, { useState, useMemo } from 'react';
import { Loader2, Save, Trash2, ChevronDown, ChevronRight, Layers, Plus } from 'lucide-react';
import {
  ModalShell,
  Field,
  SegmentedControl,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../../common/ui';
import { normalizeDecimalInput } from '../../../utils/format';
import {
  createCarteraStrategyProfile,
  createCarteraStrategyProfileFromTemplate,
  cloneCarteraStrategyProfile,
  updateCarteraStrategyProfile,
  deleteCarteraStrategyProfile,
  updateCarteraStrategyTargets
} from '../../../services/api';

const toNum = (v) => {
  const n = Number(normalizeDecimalInput(String(v ?? '')));
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n) => Math.round(n * 100) / 100;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

const compactNumInputClass =
  'w-16 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-right font-mono text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500/60';

function deriveBand(targetStr, tolStr) {
  const hasTarget = String(targetStr ?? '').trim() !== '';
  const target = hasTarget ? clamp(round2(toNum(targetStr)), 0, 100) : 0;
  const tol = clamp(round2(Math.abs(toNum(tolStr))), 0, 50);
  if (target <= 0 && tol <= 0) {
    return { min: 0, target: 0, max: 0 };
  }
  const min = round2(clamp(target - tol, 0, 100));
  const max = round2(clamp(target + tol, 0, 100));
  return { min, target, max };
}

function MiniBandBar({ min, target, max, color, marginPct }) {
  const maxScale = Math.max(60, max + 10);
  const pos = (v) => clamp((v / maxScale) * 100, 0, 100);
  const minL = pos(min);
  const maxL = pos(max);
  const tgtL = pos(target);
  const effM = Math.min(Math.max(0, marginPct), Math.max(0, (max - min) / 2 - 0.01));
  const mW = pos(effM * 2);

  return (
    <div
      className="relative h-2 w-28 sm:w-32 rounded-full bg-slate-800 overflow-hidden"
      title={`Mín ${min}% · Obj ${target}% · Máx ${max}% (margen ±${marginPct}%)`}
    >
      {max > 0 && (
        <>
          <div
            className="absolute top-0 bottom-0 opacity-45"
            style={{
              left: `${minL}%`,
              width: `${Math.max(2, maxL - minL)}%`,
              backgroundColor: color || '#6366f1'
            }}
          />
          {effM > 0 && (
            <>
              <div
                className="absolute top-0 bottom-0 bg-amber-400/55"
                style={{ left: `${Math.max(0, minL - mW / 2)}%`, width: `${Math.max(1, mW)}%` }}
              />
              <div
                className="absolute top-0 bottom-0 bg-amber-400/55"
                style={{ left: `${Math.max(0, maxL - mW / 2)}%`, width: `${Math.max(1, mW)}%` }}
              />
            </>
          )}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-white/90"
            style={{ left: `${tgtL}%` }}
          />
        </>
      )}
    </div>
  );
}

export default function StrategyProfileModal({
  profile = null,
  categories = [],
  roles = [],
  templates = [],
  profiles = [],
  initialCreateMode = 'template',
  onClose,
  onSaved
}) {
  const isEdit = Boolean(profile?.id && profile.id > 0);
  const existingRealProfiles = useMemo(
    () => (profiles || []).filter((p) => p.id > 0),
    [profiles]
  );

  const [createMode, setCreateMode] = useState(
    !isEdit
      ? (initialCreateMode === 'clone' && existingRealProfiles.length > 0 ? 'clone' : initialCreateMode)
      : 'manual'
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState(templates?.[0]?.id || 'all_weather');
  const [templateName, setTemplateName] = useState('');
  const [templateActivate, setTemplateActivate] = useState(false);
  const [templateAutoAssign, setTemplateAutoAssign] = useState(true);
  const [cloneSourceId, setCloneSourceId] = useState(
    existingRealProfiles.find((p) => p.is_active)?.id
      ? String(existingRealProfiles.find((p) => p.is_active).id)
      : (existingRealProfiles[0]?.id ? String(existingRealProfiles[0].id) : '')
  );
  const [cloneName, setCloneName] = useState('');

  const [name, setName] = useState(profile?.name || '');
  const [bandMarginPct, setBandMarginPct] = useState(String(profile?.band_margin_pct ?? 0.5));
  const [globalTol, setGlobalTol] = useState('2.5');
  const [maxBlockPct, setMaxBlockPct] = useState(
    profile?.max_single_asset_block_pct != null ? String(profile.max_single_asset_block_pct) : '40'
  );
  const [maxPortfolioPct, setMaxPortfolioPct] = useState(
    profile?.max_single_asset_portfolio_pct != null ? String(profile.max_single_asset_portfolio_pct) : '15'
  );
  const [cashMinPct, setCashMinPct] = useState(String(profile?.cash_min_pct ?? 0));
  const [cashMaxPct, setCashMaxPct] = useState(String(profile?.cash_max_pct ?? 0));
  const [riskLowMax, setRiskLowMax] = useState(
    profile?.risk_caps?.low_max_pct != null ? String(profile.risk_caps.low_max_pct) : ''
  );
  const [riskModerateMax, setRiskModerateMax] = useState(
    profile?.risk_caps?.moderate_max_pct != null ? String(profile.risk_caps.moderate_max_pct) : ''
  );
  const [riskHighMax, setRiskHighMax] = useState(
    profile?.risk_caps?.high_max_pct != null ? String(profile.risk_caps.high_max_pct) : ''
  );
  const [riskVeryHighMax, setRiskVeryHighMax] = useState(
    profile?.risk_caps?.very_high_max_pct != null ? String(profile.risk_caps.very_high_max_pct) : ''
  );
  const [riskCombinedHighMax, setRiskCombinedHighMax] = useState(
    profile?.risk_caps?.high_and_very_high_max_pct != null ? String(profile.risk_caps.high_and_very_high_max_pct) : ''
  );
  const [notes, setNotes] = useState(profile?.notes || '');

  const initialTargetsMap = useMemo(() => {
    const map = {};
    for (const t of profile?.targets || []) {
      const minV = Number(t.min_pct) || 0;
      const maxV = Number(t.max_pct) || 0;
      const tgtV = Number(t.target_pct) || round2((minV + maxV) / 2);
      const tolV = round2(Math.max(maxV - tgtV, tgtV - minV, 0));
      map[t.category_id] = {
        target_pct: tgtV > 0 ? String(tgtV) : '',
        tol_pct: tolV > 0 ? String(tolV) : (tgtV > 0 ? '0' : '2.5')
      };
    }
    return map;
  }, [profile]);

  const [targetsState, setTargetsState] = useState(initialTargetsMap);
  const [expandedParents, setExpandedParents] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  const roleBySlug = useMemo(() => {
    const map = new Map();
    for (const r of roles || []) {
      if (r?.slug) map.set(String(r.slug).toLowerCase(), r);
    }
    return map;
  }, [roles]);

  const getRoleBehavior = (roleGroup) => {
    const slug = String(roleGroup || 'risk').toLowerCase();
    return roleBySlug.get(slug)?.behavior
      || (slug === 'tactical' ? 'tactical' : slug === 'discarded' ? 'discarded' : 'structural');
  };

  const { topBlocks, childrenByParent } = useMemo(() => {
    const tops = [];
    const byParent = new Map();
    for (const c of categories) {
      if (c.parent_id) {
        if (!byParent.has(c.parent_id)) byParent.set(c.parent_id, []);
        byParent.get(c.parent_id).push(c);
      } else {
        tops.push(c);
      }
    }
    const behaviorOrder = { structural: 0, tactical: 1, discarded: 2 };
    tops.sort((a, b) => {
      const ba = behaviorOrder[getRoleBehavior(a.role_group)] ?? 0;
      const bb = behaviorOrder[getRoleBehavior(b.role_group)] ?? 0;
      if (ba !== bb) return ba - bb;
      return (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, 'es');
    });
    return { topBlocks: tops, childrenByParent: byParent };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, roleBySlug]);

  const getEntry = (catId, isChild = false) => {
    return targetsState[catId] || { target_pct: '', tol_pct: isChild ? '5' : globalTol };
  };

  const setEntryField = (catId, field, value, isChild = false) => {
    setTargetsState((prev) => {
      const cur = prev[catId] || { target_pct: '', tol_pct: isChild ? '5' : globalTol };
      return {
        ...prev,
        [catId]: { ...cur, [field]: value }
      };
    });
  };

  const handleApplyGlobalTol = () => {
    const cleanTol = String(clamp(round2(Math.abs(toNum(globalTol))), 0, 50));
    setGlobalTol(cleanTol);
    setTargetsState((prev) => {
      const next = { ...prev };
      for (const b of topBlocks) {
        if (getRoleBehavior(b.role_group) !== 'structural') continue;
        const cur = next[b.id] || { target_pct: '', tol_pct: cleanTol };
        next[b.id] = { ...cur, tol_pct: cleanTol };
      }
      return next;
    });
  };

  const handleAutoNormalize = () => {
    const structuralBlocks = topBlocks.filter((b) => getRoleBehavior(b.role_group) === 'structural');
    if (structuralBlocks.length === 0) return;

    const cashMin = toNum(cashMinPct);
    const cashMax = toNum(cashMaxPct);
    const cashMid = round2((cashMin + cashMax) / 2);
    const remaining = Math.max(0, round2(100 - cashMid));

    const currentSum = structuralBlocks.reduce((acc, b) => acc + toNum(targetsState[b.id]?.target_pct), 0);

    setTargetsState((prev) => {
      const next = { ...prev };
      if (currentSum <= 0) {
        const each = round2(remaining / structuralBlocks.length);
        for (const b of structuralBlocks) {
          const cur = next[b.id] || { target_pct: '', tol_pct: globalTol };
          next[b.id] = { ...cur, target_pct: String(each) };
        }
      } else {
        let allocated = 0;
        structuralBlocks.forEach((b, idx) => {
          const cur = next[b.id] || { target_pct: '', tol_pct: globalTol };
          const raw = toNum(cur.target_pct);
          const scaled = idx === structuralBlocks.length - 1
            ? round2(Math.max(0, remaining - allocated))
            : round2((raw / currentSum) * remaining);
          allocated = round2(allocated + scaled);
          next[b.id] = { ...cur, target_pct: scaled > 0 ? String(scaled) : '' };
        });
      }
      return next;
    });
  };

  const sumTopTargets = useMemo(() => {
    let minS = 0;
    let tgtS = 0;
    let maxS = 0;
    const segments = [];
    for (const b of topBlocks) {
      if (getRoleBehavior(b.role_group) !== 'structural') continue;
      const entry = targetsState[b.id] || { target_pct: '', tol_pct: globalTol };
      const band = deriveBand(entry.target_pct, entry.tol_pct);
      minS += band.min;
      tgtS += band.target;
      maxS += band.max;
      if (band.target > 0) {
        segments.push({ id: b.id, name: b.name, val: band.target, color: b.color || '#6366f1' });
      }
    }
    const cashMin = toNum(cashMinPct);
    const cashMax = toNum(cashMaxPct);
    const cashMid = round2((cashMin + cashMax) / 2);
    if (cashMid > 0) {
      segments.push({ id: 'cash', name: 'Cash', val: cashMid, color: '#94a3b8' });
    }
    return {
      minS: round2(minS),
      tgtS: round2(tgtS),
      maxS: round2(maxS),
      cashMid,
      totalWithCash: round2(tgtS + cashMid),
      segments
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topBlocks, targetsState, roleBySlug, cashMinPct, cashMaxPct, globalTol]);

  const handleCreateFromTemplate = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await createCarteraStrategyProfileFromTemplate({
        template_id: selectedTemplateId,
        name: templateName.trim() || undefined,
        activate: templateActivate,
        auto_assign_open_positions: templateAutoAssign
      });
      if (!res.success) {
        setError(res.error || 'No se pudo crear el perfil desde plantilla.');
        setSaving(false);
        return;
      }
      onSaved?.(res.data?.profile?.id || null, res.warnings || []);
      onClose();
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleCloneSubmit = async (e) => {
    e.preventDefault();
    if (!cloneSourceId) {
      setError('Elegí un perfil origen para clonar.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await cloneCarteraStrategyProfile(Number(cloneSourceId), {
        name: cloneName.trim() || undefined
      });
      if (!res.success) {
        setError(res.error || 'No se pudo clonar el perfil.');
        setSaving(false);
        return;
      }
      onSaved?.(res.data?.id || null);
      onClose();
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('El nombre del perfil es obligatorio.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const optCap = (raw) => (String(raw ?? '').trim() === '' ? null : toNum(raw));
      const payload = {
        name: name.trim(),
        band_margin_pct: toNum(bandMarginPct),
        max_single_asset_block_pct: maxBlockPct.trim() === '' ? null : toNum(maxBlockPct),
        max_single_asset_portfolio_pct: maxPortfolioPct.trim() === '' ? null : toNum(maxPortfolioPct),
        cash_min_pct: toNum(cashMinPct),
        cash_max_pct: toNum(cashMaxPct),
        risk_caps: {
          low_max_pct: optCap(riskLowMax),
          moderate_max_pct: optCap(riskModerateMax),
          high_max_pct: optCap(riskHighMax),
          very_high_max_pct: optCap(riskVeryHighMax),
          high_and_very_high_max_pct: optCap(riskCombinedHighMax)
        },
        notes: notes.trim() || null
      };

      const profRes = isEdit
        ? await updateCarteraStrategyProfile(profile.id, payload)
        : await createCarteraStrategyProfile(payload);

      if (!profRes.success) {
        setError(profRes.error || 'Error al guardar el perfil.');
        setSaving(false);
        return;
      }

      const savedId = profRes.data.id;
      const targetsPayload = [];
      for (const c of categories) {
        const entry = targetsState[c.id];
        if (!entry) continue;
        const band = deriveBand(entry.target_pct, entry.tol_pct);
        if (band.min > 0 || band.target > 0 || band.max > 0) {
          targetsPayload.push({
            category_id: c.id,
            min_pct: band.min,
            target_pct: band.target,
            max_pct: band.max
          });
        }
      }

      const tgtRes = await updateCarteraStrategyTargets(savedId, targetsPayload);
      if (!tgtRes.success) {
        setError(tgtRes.error || 'El perfil se guardó, pero hubo un error en las bandas.');
        setSaving(false);
        return;
      }

      onSaved?.(savedId);
      onClose();
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!isEdit) return;
    if (!window.confirm(`¿Eliminar el perfil «${profile.name}»?`)) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await deleteCarteraStrategyProfile(profile.id);
      if (res.success) {
        onSaved?.(null);
        onClose();
      } else {
        setError(res.error || 'No se pudo eliminar el perfil.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSelectAllOnFocus = (e) => e.target.select();
  const toggleParent = (id) => setExpandedParents((prev) => ({ ...prev, [id]: !prev[id] }));

  const marginNum = toNum(bandMarginPct);
  const effectiveObjTotal = sumTopTargets.cashMid > 0 ? sumTopTargets.totalWithCash : sumTopTargets.tgtS;
  const barDenom = Math.max(100, effectiveObjTotal);
  const sumBadgeClass = Math.abs(effectiveObjTotal - 100) <= 0.1
    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
    : effectiveObjTotal > 100.1
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
      : 'bg-amber-500/15 text-amber-300 border-amber-500/30';

  const selectedTplObj = templates.find((t) => t.id === selectedTemplateId) || null;

  return (
    <ModalShell
      title={isEdit ? `Editar perfil: ${profile.name}` : 'Nuevo perfil de estrategia'}
      onClose={onClose}
      maxWidth={isEdit ? 'max-w-4xl' : 'max-w-2xl'}
    >
      {!isEdit && (
        <div className="mb-4">
          <SegmentedControl
            value={createMode}
            onChange={(next) => {
              setCreateMode(next);
              setError(null);
            }}
            options={[
              { value: 'template', label: 'Desde plantilla' },
              ...(existingRealProfiles.length > 0 ? [{ value: 'clone', label: 'Clonar existente' }] : []),
              { value: 'manual', label: 'Manual (en blanco)' }
            ]}
          />
        </div>
      )}

      {!isEdit && createMode === 'template' ? (
        <form onSubmit={handleCreateFromTemplate} className="space-y-4">
          {error && <ErrorBox message={error} />}
          <p className="text-xs text-slate-400">
            Cada perfil tiene sus <strong>propios bloques, roles, asignaciones de activos y Playbook</strong>. Podés probar cualquier plantilla sin alterar tu Perfil Activo.
          </p>

          <Field label="Elegí una plantilla">
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className={inputClass}
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.blocks_count} bloques)
                </option>
              ))}
              <option value="blank">En blanco (sin bloques iniciales)</option>
            </select>
          </Field>

          {selectedTplObj && (
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 space-y-1.5 text-xs">
              <div className="font-semibold text-white">{selectedTplObj.name}</div>
              <p className="text-slate-400">{selectedTplObj.description}</p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(selectedTplObj.categories || []).map((c) => (
                  <span
                    key={c.name}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: c.color }} />
                    {c.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          <Field label="Nombre del nuevo perfil (opcional)" hint="Si lo dejás vacío se genera automáticamente">
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              className={inputClass}
              placeholder={selectedTplObj ? `Ej. ${selectedTplObj.name} 2027` : 'Ej. Mi Estrategia'}
              maxLength={50}
            />
          </Field>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={templateAutoAssign}
                onChange={(e) => setTemplateAutoAssign(e.target.checked)}
                className="rounded border-slate-600 bg-slate-800 text-emerald-500"
              />
              <span>Mapear automáticamente activos del perfil activo si coincide el nombre del bloque</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={templateActivate}
                onChange={(e) => setTemplateActivate(e.target.checked)}
                className="rounded border-slate-600 bg-slate-800 text-emerald-500"
              />
              <span>Activar inmediatamente como mi perfil principal</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Crear desde plantilla
            </button>
          </div>
        </form>
      ) : !isEdit && createMode === 'clone' ? (
        <form onSubmit={handleCloneSubmit} className="space-y-4">
          {error && <ErrorBox message={error} />}
          <p className="text-xs text-slate-400">
            Duplica atómicamente roles, bloques (Nivel 1 y 2), bandas, asignación de activos, pesos modelo y Playbook en un borrador aislado (<code>is_active = 0</code>).
          </p>

          <Field label="Perfil origen a clonar">
            <select
              value={cloneSourceId}
              onChange={(e) => setCloneSourceId(e.target.value)}
              className={inputClass}
              required
            >
              {existingRealProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.is_active ? `★ ${p.name} (Activo)` : p.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Nombre de la copia" hint="Si lo dejás vacío agrega «(Copia)»">
            <input
              type="text"
              value={cloneName}
              onChange={(e) => setCloneName(e.target.value)}
              className={inputClass}
              placeholder="Ej. Experimento 2027"
              maxLength={50}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}
              Clonar perfil
            </button>
          </div>
        </form>
      ) : (
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Nombre del perfil">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              placeholder="Ej. Plan Base, Agresivo..."
              maxLength={50}
              required
            />
          </Field>
          <Field label="Margen de límite ±m (%)" hint="Zona ámbar para En Piso / En Techo">
            <input
              type="text"
              inputMode="decimal"
              value={bandMarginPct}
              onChange={(e) => setBandMarginPct(e.target.value)}
              onFocus={handleSelectAllOnFocus}
              className={`${inputClass} font-mono`}
              placeholder="0.5"
            />
          </Field>
          <Field label="Cash banda (% Mín – Máx)" hint="0–0 = informativo">
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={cashMinPct}
                onChange={(e) => setCashMinPct(e.target.value)}
                onFocus={handleSelectAllOnFocus}
                className={`${inputClass} font-mono`}
                placeholder="0"
              />
              <span className="text-slate-500">–</span>
              <input
                type="text"
                inputMode="decimal"
                value={cashMaxPct}
                onChange={(e) => setCashMaxPct(e.target.value)}
                onFocus={handleSelectAllOnFocus}
                className={`${inputClass} font-mono`}
                placeholder="0"
              />
            </div>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Tope individual en bloque (%)" hint="Solo acciones / CEDEARs (ETFs exentos)">
            <input
              type="text"
              inputMode="decimal"
              value={maxBlockPct}
              onChange={(e) => setMaxBlockPct(e.target.value)}
              onFocus={handleSelectAllOnFocus}
              className={`${inputClass} font-mono`}
              placeholder="40"
            />
          </Field>
          <Field label="Tope individual en cartera total (%)" hint="Solo acciones / CEDEARs">
            <input
              type="text"
              inputMode="decimal"
              value={maxPortfolioPct}
              onChange={(e) => setMaxPortfolioPct(e.target.value)}
              onFocus={handleSelectAllOnFocus}
              className={`${inputClass} font-mono`}
              placeholder="15"
            />
          </Field>
        </div>

        {/* Topes de Riesgo (opcionales) */}
        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Topes de Riesgo (opcionales)
            </span>
            <span className="text-[11px] text-slate-500">
              Dejá vacío si no querés limitar ese nivel
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <Field label="Muy Alto máx %">
              <input
                type="text"
                inputMode="decimal"
                value={riskVeryHighMax}
                onChange={(e) => setRiskVeryHighMax(e.target.value)}
                onFocus={handleSelectAllOnFocus}
                className={`${inputClass} font-mono text-xs`}
                placeholder="Ej. 5"
              />
            </Field>
            <Field label="Alto máx %">
              <input
                type="text"
                inputMode="decimal"
                value={riskHighMax}
                onChange={(e) => setRiskHighMax(e.target.value)}
                onFocus={handleSelectAllOnFocus}
                className={`${inputClass} font-mono text-xs`}
                placeholder="Ej. 15"
              />
            </Field>
            <Field label="Alto + Muy Alto %" hint="Tope acumulado">
              <input
                type="text"
                inputMode="decimal"
                value={riskCombinedHighMax}
                onChange={(e) => setRiskCombinedHighMax(e.target.value)}
                onFocus={handleSelectAllOnFocus}
                className={`${inputClass} font-mono text-xs`}
                placeholder="Ej. 15"
              />
            </Field>
            <Field label="Moderado máx %">
              <input
                type="text"
                inputMode="decimal"
                value={riskModerateMax}
                onChange={(e) => setRiskModerateMax(e.target.value)}
                onFocus={handleSelectAllOnFocus}
                className={`${inputClass} font-mono text-xs`}
                placeholder="Sin tope"
              />
            </Field>
            <Field label="Bajo máx %">
              <input
                type="text"
                inputMode="decimal"
                value={riskLowMax}
                onChange={(e) => setRiskLowMax(e.target.value)}
                onFocus={handleSelectAllOnFocus}
                className={`${inputClass} font-mono text-xs`}
                placeholder="Sin tope"
              />
            </Field>
          </div>
        </div>

        {/* Stacked Allocation Bar + Global Tolerance Controls (Variant A) */}
        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold uppercase tracking-wider text-slate-300">
                Objetivo + Tolerancia (±%)
              </span>
              <span className={`px-2 py-0.5 rounded-full border font-mono font-semibold ${sumBadgeClass}`}>
                Total{sumTopTargets.cashMid > 0 ? ` (+ Cash ${sumTopTargets.cashMid}%)` : ''}: {effectiveObjTotal.toFixed(1)}%
                {Math.abs(effectiveObjTotal - 100) > 0.1 && (
                  <span className="ml-1 font-normal">
                    ({effectiveObjTotal < 100 ? `faltan ${round2(100 - effectiveObjTotal)}%` : `sobran ${round2(effectiveObjTotal - 100)}%`})
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={handleAutoNormalize}
                className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition"
                title="Ajusta proporcionalmente los objetivos Nivel 1 para sumar 100%"
              >
                Auto-ajustar a 100%
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400">± global:</span>
              <input
                type="text"
                inputMode="decimal"
                value={globalTol}
                onChange={(e) => setGlobalTol(e.target.value)}
                onFocus={handleSelectAllOnFocus}
                className="w-12 bg-slate-900 border border-slate-700 rounded-lg px-1.5 py-0.5 text-right font-mono text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={handleApplyGlobalTol}
                className="px-2 py-0.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
              >
                Aplicar a todos
              </button>
            </div>
          </div>

          {/* Visual 100% bar */}
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-800">
            {sumTopTargets.segments.map((seg) => (
              <div
                key={seg.id}
                style={{ width: `${(seg.val / barDenom) * 100}%`, backgroundColor: seg.color }}
                title={`${seg.name}: ${seg.val}%`}
              />
            ))}
          </div>
        </div>

        {/* Variant A Bands Table */}
        <div className="max-h-[380px] overflow-y-auto border border-slate-800 rounded-xl divide-y divide-slate-800/70">
          <div className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 bg-slate-900/95 backdrop-blur-xs border-b border-slate-800 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <span className="flex-1 min-w-[160px]">Bloque / Sub-bloque</span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-16 text-right text-emerald-400">Objetivo %</span>
              <span className="w-16 text-right">Rango ±%</span>
              <span className="w-24 text-right hidden sm:inline">Banda</span>
              <span className="w-28 sm:w-32 text-left hidden md:inline">Visual (±{marginNum}%)</span>
            </div>
          </div>

          {topBlocks.length === 0 ? (
            <p className="p-4 text-xs text-slate-400 text-center">
              Creá bloques primero para asignar bandas.
            </p>
          ) : (
            topBlocks.map((b) => {
              const entry = getEntry(b.id, false);
              const band = deriveBand(entry.target_pct, entry.tol_pct);
              const kids = childrenByParent.get(b.id) || [];
              const hasKids = kids.length > 0;
              const isOpen = Boolean(expandedParents[b.id]);
              const behavior = getRoleBehavior(b.role_group);
              const isNonStructural = behavior !== 'structural';
              const roleLabel = roleBySlug.get(String(b.role_group || 'risk').toLowerCase())?.name || b.role_group;

              const subObjSum = hasKids
                ? round2(kids.reduce((acc, ch) => acc + toNum(targetsState[ch.id]?.target_pct), 0))
                : 0;
              const subSumOk = subObjSum === 0 || Math.abs(subObjSum - 100) <= 0.1;

              return (
                <React.Fragment key={b.id}>
                  <div
                    className={`flex flex-wrap items-center gap-2 px-3 py-2 ${
                      isNonStructural ? 'bg-slate-950/60 opacity-65' : 'bg-slate-900/70'
                    }`}
                  >
                    <div className="flex-1 min-w-[160px] flex flex-wrap items-center gap-1.5">
                      {hasKids ? (
                        <button
                          type="button"
                          onClick={() => toggleParent(b.id)}
                          className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
                          title={isOpen ? 'Ocultar sub-bloques' : 'Configurar sub-bloques (base 100% interno)'}
                        >
                          {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </button>
                      ) : (
                        <span className="w-4 shrink-0" />
                      )}
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: b.color || '#6366f1' }}
                      />
                      <span className="text-xs font-semibold text-white">{b.name}</span>
                      <span className="text-[10px] font-normal text-slate-400">({roleLabel})</span>
                      {hasKids && (
                        <button
                          type="button"
                          onClick={() => toggleParent(b.id)}
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full border transition ${
                            subObjSum === 0
                              ? 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
                              : subSumOk
                                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {kids.length} sub{subObjSum > 0 ? ` · ${subObjSum}%` : ''}
                        </button>
                      )}
                    </div>

                    {behavior === 'discarded' ? (
                      <span className="text-[11px] text-slate-500 italic px-2">Oculto del plan</span>
                    ) : (
                      <div className="flex items-center gap-2 text-xs shrink-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={entry.target_pct}
                          onChange={(e) => setEntryField(b.id, 'target_pct', e.target.value, false)}
                          onFocus={handleSelectAllOnFocus}
                          className={`${compactNumInputClass} border-emerald-500/30 text-emerald-200 font-semibold`}
                          placeholder="0"
                          title="Objetivo %"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={entry.tol_pct}
                          onChange={(e) => setEntryField(b.id, 'tol_pct', e.target.value, false)}
                          onFocus={handleSelectAllOnFocus}
                          className={compactNumInputClass}
                          placeholder={globalTol}
                          title="Tolerancia ±%"
                        />
                        <span className="w-24 text-right font-mono text-[11px] text-slate-400 hidden sm:inline whitespace-nowrap">
                          {band.max > 0 ? `${band.min}% – ${band.max}%` : '—'}
                        </span>
                        <div className="hidden md:block">
                          <MiniBandBar
                            min={band.min}
                            target={band.target}
                            max={band.max}
                            color={b.color}
                            marginPct={marginNum}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {hasKids && isOpen && kids.map((ch) => {
                    const chEntry = getEntry(ch.id, true);
                    const chBand = deriveBand(chEntry.target_pct, chEntry.tol_pct);
                    return (
                      <div key={ch.id} className="flex flex-wrap items-center gap-2 pl-9 pr-3 py-1.5 bg-slate-950/50">
                        <div className="flex-1 min-w-[140px] flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: ch.color || '#8b5cf6' }}
                          />
                          <span className="text-xs text-slate-300">
                            {ch.name}{' '}
                            <span className="text-[10px] text-slate-500">(base 100%)</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-xs shrink-0">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={chEntry.target_pct}
                            onChange={(e) => setEntryField(ch.id, 'target_pct', e.target.value, true)}
                            onFocus={handleSelectAllOnFocus}
                            className={`${compactNumInputClass} border-emerald-500/20 text-emerald-200/90`}
                            placeholder="0"
                            title="Objetivo % interno"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            value={chEntry.tol_pct}
                            onChange={(e) => setEntryField(ch.id, 'tol_pct', e.target.value, true)}
                            onFocus={handleSelectAllOnFocus}
                            className={compactNumInputClass}
                            placeholder="5"
                            title="Tolerancia ±% interna"
                          />
                          <span className="w-24 text-right font-mono text-[11px] text-slate-400 hidden sm:inline whitespace-nowrap">
                            {chBand.max > 0 ? `${chBand.min}% – ${chBand.max}%` : '—'}
                          </span>
                          <div className="hidden md:block">
                            <MiniBandBar
                              min={chBand.min}
                              target={chBand.target}
                              max={chBand.max}
                              color={ch.color}
                              marginPct={marginNum}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            })
          )}
        </div>

        <Field label="Notas (opcional)">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClass}
            placeholder="Criterio o perfil de riesgo..."
            maxLength={500}
          />
        </Field>

        <div className="flex items-center justify-between pt-3 border-t border-slate-800">
          {isEdit ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-400 hover:bg-rose-500/10 border border-rose-500/30 transition disabled:opacity-50"
            >
              {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Eliminar perfil
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar perfil
            </button>
          </div>
        </div>
      </form>
      )}
    </ModalShell>
  );
}
